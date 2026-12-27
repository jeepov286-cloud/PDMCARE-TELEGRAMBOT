"""Main HTTP server and REST API for Telegram Smart Broadcaster."""

from __future__ import annotations

import gzip
import json
import mimetypes
import os
import re
import secrets
import signal
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Optional
from urllib.parse import parse_qs, urlparse

from app.auth import (
    extract_session_token,
    format_clear_session_cookie,
    format_session_cookie,
    generate_session_token,
    hash_password,
    sanitize_user,
    session_expiry_iso,
    utc_now_iso,
    verify_password,
)
from app.db import (
    BASE_DIR,
    IS_VERCEL,
    UPLOAD_DIR,
    DEMO_TARGET_CHAT_IDS,
    add_smart_log,
    get_conn,
    get_settings_dict,
    init_db,
    serialize_broadcast,
    serialize_broadcasts_batch,
)
from app.smart_bot import SMART_TEMPLATES, engine, generate_smart_suggestion
from app.telegram_api import TelegramAPIError, get_chat, get_me

STATIC_DIR = os.path.join(BASE_DIR, "static")
MAX_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
HOST = os.environ.get("TSB_HOST", "127.0.0.1")
PORT = int(os.environ.get("TSB_PORT", "8080"))


def validate_live_targets(bot_token: str, targets: list[Any]) -> Optional[str]:
    """Ensure every selected live chat can be resolved by the selected bot."""
    for target in targets:
        name = str(target["name"])
        chat_id = str(target["chat_id"])
        if chat_id in DEMO_TARGET_CHAT_IDS:
            return (
                f'"{name}" is a sample/demo destination and cannot be used in Live Mode. '
                "Replace it with a real Telegram chat ID or choose Demo Mode."
            )

        try:
            get_chat(bot_token, chat_id)
        except TelegramAPIError as exc:
            guidance = (
                "Check the chat ID and make sure this bot has access: add it to the group, "
                "or make it a channel administrator with posting permission."
            )
            return f'Cannot reach "{name}" ({chat_id}): {exc.description}. {guidance}'

    return None


def parse_multipart(content_type: str, body: bytes) -> tuple[dict[str, str], list[dict[str, Any]]]:
    """Parse multipart/form-data body without deprecated stdlib cgi."""
    match = re.search(r'boundary=(?:"([^"]+)"|([^;\s]+))', content_type, re.IGNORECASE)
    if not match:
        raise ValueError("Missing multipart boundary.")
    boundary = (match.group(1) or match.group(2)).encode("latin-1")
    delim = b"--" + boundary
    parts = body.split(delim)

    fields: dict[str, str] = {}
    files: list[dict[str, Any]] = []

    for part in parts[1:]:
        if part.startswith(b"--"):
            break
        if part.startswith(b"\r\n"):
            part = part[2:]
        if part.endswith(b"\r\n"):
            part = part[:-2]
        sep = part.find(b"\r\n\r\n")
        if sep == -1:
            continue
        raw_headers = part[:sep].decode("utf-8", errors="replace")
        content = part[sep + 4 :]

        disp_line = ""
        part_ct = "application/octet-stream"
        for line in raw_headers.split("\r\n"):
            lower = line.lower()
            if lower.startswith("content-disposition:"):
                disp_line = line
            elif lower.startswith("content-type:"):
                part_ct = line.split(":", 1)[1].strip()

        name_match = re.search(r'name="([^"]+)"', disp_line)
        if not name_match:
            continue
        field_name = name_match.group(1)
        filename_match = re.search(r'filename="([^"]*)"', disp_line)

        if filename_match and filename_match.group(1):
            files.append(
                {
                    "field": field_name,
                    "filename": os.path.basename(filename_match.group(1)),
                    "content_type": part_ct,
                    "data": content,
                }
            )
        else:
            fields[field_name] = content.decode("utf-8", errors="replace")

    return fields, files


def mask_token(token: str) -> str:
    """Return a masked token string safe to display in UI lists."""
    t = token.strip()
    if len(t) <= 12:
        return "***"
    return f"{t[:6]}...{t[-4:]}"


def safe_resolve(base_dir: str, rel_path: str) -> Optional[str]:
    """Resolve rel_path safely inside base_dir, preventing path traversal."""
    clean = rel_path.lstrip("/").replace("\\", "/")
    candidate = os.path.realpath(os.path.join(base_dir, clean))
    base_real = os.path.realpath(base_dir)
    if candidate == base_real or not candidate.startswith(base_real + os.sep):
        return None
    return candidate


class BroadcasterHandler(BaseHTTPRequestHandler):
    """HTTP request handler serving the SPA frontend and JSON API."""

    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        """Keep console output concise."""
        sys.stdout.write(f"[HTTP] {self.address_string()} - {fmt % args}\n")

    def _accepts_gzip(self) -> bool:
        if IS_VERCEL:
            return False
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    def _send_json(
        self,
        data: Any,
        status: int = HTTPStatus.OK,
        headers: Optional[dict[str, str]] = None,
    ) -> None:
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        use_gzip = len(payload) > 512 and self._accepts_gzip()
        if use_gzip:
            payload = gzip.compress(payload, compresslevel=5)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(payload)

    def _send_error_json(self, message: str, status: int = HTTPStatus.BAD_REQUEST) -> None:
        self._send_json({"ok": False, "error": message}, status=status)

    def _send_file(self, filepath: str, cache_seconds: int = 0) -> None:
        if not os.path.isfile(filepath):
            self._send_error_json("File not found", HTTPStatus.NOT_FOUND)
            return
        mime, _ = mimetypes.guess_type(filepath)
        mime = mime or "application/octet-stream"
        is_text = mime.startswith("text/") or mime in ("application/javascript", "application/json")
        if is_text:
            mime = f"{mime}; charset=utf-8"
        with open(filepath, "rb") as fh:
            data = fh.read()
        use_gzip = is_text and len(data) > 512 and self._accepts_gzip()
        if use_gzip:
            data = gzip.compress(data, compresslevel=5)
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(data)))
        if cache_seconds > 0:
            self.send_header("Cache-Control", f"public, max-age={cache_seconds}")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self) -> bytes:
        length_str = self.headers.get("Content-Length", "0")
        try:
            length = int(length_str)
        except ValueError:
            raise ValueError("Invalid Content-Length")
        if length < 0 or length > MAX_UPLOAD_BYTES:
            raise OverflowError("Request payload exceeds 25 MB limit.")
        return self.rfile.read(length) if length > 0 else b""

    def _read_json_body(self) -> dict[str, Any]:
        raw = self._read_body()
        if not raw:
            return {}
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise ValueError(f"Invalid JSON body: {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object.")
        return parsed

    def _current_user(self) -> Optional[dict[str, Any]]:
        token = extract_session_token(self.headers.get("Cookie"))
        if not token:
            return None
        now = utc_now_iso()
        with get_conn() as conn:
            row = conn.execute(
                """
                SELECT u.*, s.expires_at
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token = ?
                """,
                (token,),
            ).fetchone()
            if not row:
                return None
            if row["expires_at"] <= now or not row["is_active"]:
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                return None
            return sanitize_user(row)

    def _require_user(self) -> Optional[dict[str, Any]]:
        user = self._current_user()
        if not user:
            self._send_error_json("Authentication required.", HTTPStatus.UNAUTHORIZED)
            return None
        return user

    def _require_admin(self) -> Optional[dict[str, Any]]:
        user = self._require_user()
        if not user:
            return None
        if user["role"] != "admin":
            self._send_error_json("Admin permission required.", HTTPStatus.FORBIDDEN)
            return None
        return user

    # ------------------------- HTTP Verbs -------------------------

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        if path == "/" or path == "/index.html":
            self._send_file(os.path.join(STATIC_DIR, "index.html"))
            return

        if path.startswith("/static/"):
            resolved = safe_resolve(STATIC_DIR, path[len("/static/") :])
            if not resolved:
                self._send_error_json("Forbidden", HTTPStatus.FORBIDDEN)
                return
            self._send_file(resolved)
            return

        if path.startswith("/uploads/"):
            if not self._require_user():
                return
            resolved = safe_resolve(UPLOAD_DIR, path[len("/uploads/") :])
            if not resolved:
                self._send_error_json("Forbidden", HTTPStatus.FORBIDDEN)
                return
            self._send_file(resolved, cache_seconds=3600)
            return

        if path == "/api/auth/me":
            user = self._current_user()
            if not user:
                self._send_error_json("Not signed in", HTTPStatus.UNAUTHORIZED)
                return
            self._send_json({"ok": True, "user": user})
            return

        if path == "/api/users":
            user = self._require_user()
            if not user:
                return
            with get_conn() as conn:
                rows = conn.execute("SELECT * FROM users ORDER BY id ASC").fetchall()
            self._send_json({"ok": True, "users": [sanitize_user(r) for r in rows]})
            return

        if path == "/api/bots":
            if not self._require_user():
                return
            with get_conn() as conn:
                rows = conn.execute("SELECT * FROM bots ORDER BY id ASC").fetchall()
            bots = [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "bot_username": r["bot_username"],
                    "token_masked": mask_token(r["token"]),
                    "is_active": bool(r["is_active"]),
                    "polling_enabled": bool(r["polling_enabled"]),
                    "created_at": r["created_at"],
                }
                for r in rows
            ]
            self._send_json({"ok": True, "bots": bots})
            return

        if path == "/api/targets":
            if not self._require_user():
                return
            with get_conn() as conn:
                rows = conn.execute(
                    """
                    SELECT t.*, u.display_name AS creator_name, b.name AS bot_name
                    FROM targets t
                    LEFT JOIN users u ON u.id = t.created_by
                    LEFT JOIN bots b ON b.id = t.bot_id
                    ORDER BY t.id DESC
                    """
                ).fetchall()
            targets = [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "chat_id": r["chat_id"],
                    "target_type": r["target_type"],
                    "category": r["category"],
                    "is_active": bool(r["is_active"]),
                    "bot_id": r["bot_id"],
                    "bot_name": r["bot_name"] or "Any Active Bot",
                    "creator_name": r["creator_name"] or "System",
                    "created_at": r["created_at"],
                }
                for r in rows
            ]
            self._send_json({"ok": True, "targets": targets})
            return

        if path == "/api/smart/templates":
            if not self._require_user():
                return
            with get_conn() as conn:
                logs = conn.execute(
                    "SELECT id, level, source, message, created_at FROM smart_logs ORDER BY id DESC LIMIT 40"
                ).fetchall()
            self._send_json(
                {
                    "ok": True,
                    "templates": SMART_TEMPLATES,
                    "settings": get_settings_dict(),
                    "logs": [dict(l) for l in logs],
                }
            )
            return

        if path == "/api/broadcasts":
            if not self._require_user():
                return
            user_filter = query.get("user_id", [""])[0].strip()
            status_filter = query.get("status", [""])[0].strip()
            where_clauses = []
            params: list[Any] = []
            if user_filter.isdigit():
                where_clauses.append("b.user_id = ?")
                params.append(int(user_filter))
            if status_filter:
                where_clauses.append("b.status = ?")
                params.append(status_filter)

            where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
            with get_conn() as conn:
                rows = conn.execute(
                    f"""
                    SELECT b.*, u.display_name AS sender_display_name, u.username AS sender_username,
                           bot.name AS bot_name
                    FROM broadcasts b
                    JOIN users u ON u.id = b.user_id
                    LEFT JOIN bots bot ON bot.id = b.bot_id
                    {where_sql}
                    ORDER BY b.id DESC
                    LIMIT 50
                    """,
                    params,
                ).fetchall()
                broadcasts = serialize_broadcasts_batch(conn, rows)

                stats_row = conn.execute(
                    """
                    SELECT
                        COUNT(*) AS total_broadcasts,
                        COALESCE(SUM(sent_count), 0) AS total_sent,
                        COALESCE(SUM(failed_count), 0) AS total_failed,
                        (SELECT COUNT(*) FROM targets WHERE is_active = 1) AS active_targets,
                        (SELECT COUNT(*) FROM users WHERE is_active = 1) AS active_users
                    FROM broadcasts
                    """
                ).fetchone()

            self._send_json(
                {
                    "ok": True,
                    "broadcasts": broadcasts,
                    "stats": dict(stats_row) if stats_row else {},
                }
            )
            return

        match = re.fullmatch(r"/api/broadcasts/(\d+)", path)
        if match:
            if not self._require_user():
                return
            bid = int(match.group(1))
            with get_conn() as conn:
                row = conn.execute(
                    """
                    SELECT b.*, u.display_name AS sender_display_name, u.username AS sender_username,
                           bot.name AS bot_name
                    FROM broadcasts b
                    JOIN users u ON u.id = b.user_id
                    LEFT JOIN bots bot ON bot.id = b.bot_id
                    WHERE b.id = ?
                    """,
                    (bid,),
                ).fetchone()
                if not row:
                    self._send_error_json("Broadcast not found", HTTPStatus.NOT_FOUND)
                    return
                data = serialize_broadcast(conn, row, include_items=True)
            self._send_json({"ok": True, "broadcast": data})
            return

        self._send_error_json("Endpoint not found", HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            if path == "/api/auth/login":
                self._handle_login()
                return
            if path == "/api/auth/register":
                self._handle_register()
                return
            if path == "/api/auth/logout":
                self._handle_logout()
                return
            if path == "/api/auth/password":
                self._handle_profile_update()
                return
            if path == "/api/users":
                self._handle_create_user()
                return
            if path == "/api/bots":
                self._handle_create_bot()
                return
            m_bot_test = re.fullmatch(r"/api/bots/(\d+)/test", path)
            if m_bot_test:
                self._handle_test_bot(int(m_bot_test.group(1)))
                return
            if path == "/api/targets":
                self._handle_create_target()
                return
            if path == "/api/targets/bulk":
                self._handle_bulk_targets()
                return
            m_target_verify = re.fullmatch(r"/api/targets/(\d+)/verify", path)
            if m_target_verify:
                self._handle_verify_target(int(m_target_verify.group(1)))
                return
            if path == "/api/smart/suggest":
                self._handle_smart_suggest()
                return
            if path == "/api/broadcasts":
                self._handle_create_broadcast()
                return
            m_retry = re.fullmatch(r"/api/broadcasts/(\d+)/retry-failed", path)
            if m_retry:
                self._handle_retry_failed(int(m_retry.group(1)))
                return
            m_send_now = re.fullmatch(r"/api/broadcasts/(\d+)/send-now", path)
            if m_send_now:
                self._handle_send_now(int(m_send_now.group(1)))
                return

            self._send_error_json("Endpoint not found", HTTPStatus.NOT_FOUND)
        except OverflowError as exc:
            self._send_error_json(str(exc), HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
        except ValueError as exc:
            self._send_error_json(str(exc), HTTPStatus.BAD_REQUEST)
        except Exception as exc:
            self._send_error_json(f"Server error: {exc}", HTTPStatus.INTERNAL_SERVER_ERROR)

    def do_PATCH(self) -> None:
        path = urlparse(self.path).path
        try:
            m_user = re.fullmatch(r"/api/users/(\d+)", path)
            if m_user:
                self._handle_update_user(int(m_user.group(1)))
                return
            m_bot = re.fullmatch(r"/api/bots/(\d+)", path)
            if m_bot:
                self._handle_update_bot(int(m_bot.group(1)))
                return
            m_target = re.fullmatch(r"/api/targets/(\d+)", path)
            if m_target:
                self._handle_update_target(int(m_target.group(1)))
                return
            self._send_error_json("Endpoint not found", HTTPStatus.NOT_FOUND)
        except ValueError as exc:
            self._send_error_json(str(exc), HTTPStatus.BAD_REQUEST)

    def do_PUT(self) -> None:
        path = urlparse(self.path).path
        try:
            if path == "/api/smart/settings":
                self._handle_update_smart_settings()
                return
            self._send_error_json("Endpoint not found", HTTPStatus.NOT_FOUND)
        except ValueError as exc:
            self._send_error_json(str(exc), HTTPStatus.BAD_REQUEST)

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path
        m_user = re.fullmatch(r"/api/users/(\d+)", path)
        if m_user:
            self._handle_delete_user(int(m_user.group(1)))
            return
        m_bot = re.fullmatch(r"/api/bots/(\d+)", path)
        if m_bot:
            self._handle_delete_bot(int(m_bot.group(1)))
            return
        m_target = re.fullmatch(r"/api/targets/(\d+)", path)
        if m_target:
            self._handle_delete_target(int(m_target.group(1)))
            return
        self._send_error_json("Endpoint not found", HTTPStatus.NOT_FOUND)

    # ------------------------- Handlers -------------------------

    def _create_session_for_user(self, user_id: int) -> str:
        token = generate_session_token()
        with get_conn() as conn:
            conn.execute(
                "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
                (token, user_id, session_expiry_iso(), utc_now_iso()),
            )
        return token

    def _handle_login(self) -> None:
        body = self._read_json_body()
        username = str(body.get("username", "")).strip()
        password = str(body.get("password", ""))
        if not username or not password:
            self._send_error_json("Username and password are required.")
            return

        with get_conn() as conn:
            row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        if not row or not verify_password(password, row["password_hash"]):
            self._send_error_json("Invalid username or password.", HTTPStatus.UNAUTHORIZED)
            return
        if not row["is_active"]:
            self._send_error_json("This user account has been disabled.", HTTPStatus.FORBIDDEN)
            return

        token = self._create_session_for_user(row["id"])
        add_smart_log("info", "auth", f"User '{row['username']}' logged in.")
        self._send_json(
            {"ok": True, "user": sanitize_user(row)},
            headers={"Set-Cookie": format_session_cookie(token)},
        )

    def _handle_register(self) -> None:
        body = self._read_json_body()
        username = str(body.get("username", "")).strip()
        display_name = str(body.get("display_name", "")).strip() or username
        password = str(body.get("password", ""))
        tg_id = str(body.get("telegram_user_id", "")).strip()

        if not re.fullmatch(r"[a-zA-Z0-9_.-]{3,32}", username):
            self._send_error_json("Username must be 3-32 characters (letters, numbers, _, ., -).")
            return
        if len(password) < 6:
            self._send_error_json("Password must be at least 6 characters.")
            return

        with get_conn() as conn:
            existing = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
            if existing:
                self._send_error_json("Username already exists.", HTTPStatus.CONFLICT)
                return
            cur = conn.execute(
                """
                INSERT INTO users (username, display_name, password_hash, role, is_active, telegram_user_id, created_at)
                VALUES (?, ?, ?, 'member', 1, ?, ?)
                """,
                (username, display_name, hash_password(password), tg_id, utc_now_iso()),
            )
            user_row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()

        token = self._create_session_for_user(user_row["id"])
        add_smart_log("info", "auth", f"New user registered: '{username}'.")
        self._send_json(
            {"ok": True, "user": sanitize_user(user_row)},
            status=HTTPStatus.CREATED,
            headers={"Set-Cookie": format_session_cookie(token)},
        )

    def _handle_logout(self) -> None:
        token = extract_session_token(self.headers.get("Cookie"))
        if token:
            with get_conn() as conn:
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        self._send_json({"ok": True}, headers={"Set-Cookie": format_clear_session_cookie()})

    def _handle_profile_update(self) -> None:
        user = self._require_user()
        if not user:
            return
        body = self._read_json_body()
        display_name = str(body.get("display_name", user["display_name"])).strip() or user["display_name"]
        tg_id = str(body.get("telegram_user_id", user["telegram_user_id"])).strip()
        new_pw = str(body.get("new_password", ""))

        with get_conn() as conn:
            if new_pw:
                if len(new_pw) < 6:
                    self._send_error_json("New password must be at least 6 characters.")
                    return
                conn.execute(
                    "UPDATE users SET display_name = ?, telegram_user_id = ?, password_hash = ? WHERE id = ?",
                    (display_name, tg_id, hash_password(new_pw), user["id"]),
                )
            else:
                conn.execute(
                    "UPDATE users SET display_name = ?, telegram_user_id = ? WHERE id = ?",
                    (display_name, tg_id, user["id"]),
                )
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        self._send_json({"ok": True, "user": sanitize_user(updated)})

    def _handle_create_user(self) -> None:
        admin = self._require_admin()
        if not admin:
            return
        body = self._read_json_body()
        username = str(body.get("username", "")).strip()
        display_name = str(body.get("display_name", "")).strip() or username
        password = str(body.get("password", ""))
        role = str(body.get("role", "member")).strip()
        tg_id = str(body.get("telegram_user_id", "")).strip()

        if role not in ("admin", "member"):
            self._send_error_json("Role must be 'admin' or 'member'.")
            return
        if not re.fullmatch(r"[a-zA-Z0-9_.-]{3,32}", username):
            self._send_error_json("Username must be 3-32 characters (letters, numbers, _, ., -).")
            return
        if len(password) < 6:
            self._send_error_json("Password must be at least 6 characters.")
            return

        with get_conn() as conn:
            if conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone():
                self._send_error_json("Username already exists.", HTTPStatus.CONFLICT)
                return
            cur = conn.execute(
                """
                INSERT INTO users (username, display_name, password_hash, role, is_active, telegram_user_id, created_at)
                VALUES (?, ?, ?, ?, 1, ?, ?)
                """,
                (username, display_name, hash_password(password), role, tg_id, utc_now_iso()),
            )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
        add_smart_log("info", "auth", f"Admin '{admin['username']}' created user '{username}' ({role}).")
        self._send_json({"ok": True, "user": sanitize_user(row)}, status=HTTPStatus.CREATED)

    def _handle_update_user(self, user_id: int) -> None:
        admin = self._require_admin()
        if not admin:
            return
        body = self._read_json_body()
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                self._send_error_json("User not found.", HTTPStatus.NOT_FOUND)
                return

            display_name = str(body.get("display_name", row["display_name"])).strip() or row["display_name"]
            role = str(body.get("role", row["role"])).strip()
            is_active = int(bool(body.get("is_active", row["is_active"])))
            tg_id = str(body.get("telegram_user_id", row["telegram_user_id"] or "")).strip()
            new_pw = str(body.get("password", ""))

            if role not in ("admin", "member"):
                self._send_error_json("Invalid role.")
                return
            if user_id == admin["id"] and (not is_active or role != "admin"):
                self._send_error_json("You cannot disable or demote your own admin account.")
                return

            if new_pw:
                if len(new_pw) < 6:
                    self._send_error_json("Password must be at least 6 characters.")
                    return
                conn.execute(
                    """
                    UPDATE users
                    SET display_name = ?, role = ?, is_active = ?, telegram_user_id = ?, password_hash = ?
                    WHERE id = ?
                    """,
                    (display_name, role, is_active, tg_id, hash_password(new_pw), user_id),
                )
            else:
                conn.execute(
                    """
                    UPDATE users
                    SET display_name = ?, role = ?, is_active = ?, telegram_user_id = ?
                    WHERE id = ?
                    """,
                    (display_name, role, is_active, tg_id, user_id),
                )
            updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        self._send_json({"ok": True, "user": sanitize_user(updated)})

    def _handle_delete_user(self, user_id: int) -> None:
        admin = self._require_admin()
        if not admin:
            return
        if user_id == admin["id"]:
            self._send_error_json("You cannot delete your own active account.")
            return
        with get_conn() as conn:
            cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
            if cur.rowcount == 0:
                self._send_error_json("User not found.", HTTPStatus.NOT_FOUND)
                return
        self._send_json({"ok": True})

    def _handle_create_bot(self) -> None:
        user = self._require_user()
        if not user:
            return
        body = self._read_json_body()
        name = str(body.get("name", "")).strip()
        token = str(body.get("token", "")).strip()
        polling_enabled = int(bool(body.get("polling_enabled", False)))
        skip_verify = bool(body.get("skip_verify", False))

        if not token or ":" not in token:
            self._send_error_json("Valid Telegram Bot Token is required (format: 123456:ABC...).")
            return

        bot_username = ""
        if not skip_verify:
            try:
                info = get_me(token)
                bot_username = info.get("username", "")
                if not name:
                    name = info.get("first_name", "") or f"@{bot_username}"
            except TelegramAPIError as exc:
                self._send_error_json(f"Telegram rejected token: {exc.description}")
                return
        elif not name:
            name = "Telegram Bot"

        with get_conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO bots (name, bot_username, token, is_active, polling_enabled, created_by, created_at)
                VALUES (?, ?, ?, 1, ?, ?, ?)
                """,
                (name, bot_username, token, polling_enabled, user["id"], utc_now_iso()),
            )
            row = conn.execute("SELECT * FROM bots WHERE id = ?", (cur.lastrowid,)).fetchone()

        add_smart_log("success", "system", f"Bot '{row['name']}' (@{bot_username}) added by {user['username']}.")
        self._send_json(
            {
                "ok": True,
                "bot": {
                    "id": row["id"],
                    "name": row["name"],
                    "bot_username": row["bot_username"],
                    "token_masked": mask_token(row["token"]),
                    "is_active": bool(row["is_active"]),
                    "polling_enabled": bool(row["polling_enabled"]),
                    "created_at": row["created_at"],
                },
            },
            status=HTTPStatus.CREATED,
        )

    def _handle_update_bot(self, bot_id: int) -> None:
        if not self._require_user():
            return
        body = self._read_json_body()
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM bots WHERE id = ?", (bot_id,)).fetchone()
            if not row:
                self._send_error_json("Bot not found.", HTTPStatus.NOT_FOUND)
                return
            name = str(body.get("name", row["name"])).strip() or row["name"]
            is_active = int(bool(body.get("is_active", row["is_active"])))
            polling_enabled = int(bool(body.get("polling_enabled", row["polling_enabled"])))
            conn.execute(
                "UPDATE bots SET name = ?, is_active = ?, polling_enabled = ? WHERE id = ?",
                (name, is_active, polling_enabled, bot_id),
            )
            updated = conn.execute("SELECT * FROM bots WHERE id = ?", (bot_id,)).fetchone()
        self._send_json(
            {
                "ok": True,
                "bot": {
                    "id": updated["id"],
                    "name": updated["name"],
                    "bot_username": updated["bot_username"],
                    "token_masked": mask_token(updated["token"]),
                    "is_active": bool(updated["is_active"]),
                    "polling_enabled": bool(updated["polling_enabled"]),
                    "created_at": updated["created_at"],
                },
            }
        )

    def _handle_test_bot(self, bot_id: int) -> None:
        if not self._require_user():
            return
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM bots WHERE id = ?", (bot_id,)).fetchone()
        if not row:
            self._send_error_json("Bot not found.", HTTPStatus.NOT_FOUND)
            return
        try:
            info = get_me(row["token"])
        except TelegramAPIError as exc:
            self._send_error_json(f"Telegram connection failed: {exc.description}")
            return
        with get_conn() as conn:
            conn.execute(
                "UPDATE bots SET bot_username = ? WHERE id = ?",
                (info.get("username", ""), bot_id),
            )
        self._send_json({"ok": True, "telegram_bot": info})

    def _handle_delete_bot(self, bot_id: int) -> None:
        if not self._require_user():
            return
        with get_conn() as conn:
            cur = conn.execute("DELETE FROM bots WHERE id = ?", (bot_id,))
            if cur.rowcount == 0:
                self._send_error_json("Bot not found.", HTTPStatus.NOT_FOUND)
                return
        self._send_json({"ok": True})

    def _handle_create_target(self) -> None:
        user = self._require_user()
        if not user:
            return
        body = self._read_json_body()
        name = str(body.get("name", "")).strip()
        chat_id = str(body.get("chat_id", "")).strip()
        target_type = str(body.get("target_type", "group")).strip()
        category = str(body.get("category", "General")).strip() or "General"
        bot_id = body.get("bot_id")
        bot_id_val = int(bot_id) if bot_id else None

        if not name or not chat_id:
            self._send_error_json("Target name and Telegram Chat ID are required.")
            return
        if target_type not in ("group", "channel"):
            self._send_error_json("target_type must be 'group' or 'channel'.")
            return

        with get_conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO targets (name, chat_id, target_type, category, is_active, bot_id, created_by, created_at)
                VALUES (?, ?, ?, ?, 1, ?, ?, ?)
                """,
                (name, chat_id, target_type, category, bot_id_val, user["id"], utc_now_iso()),
            )
            tid = cur.lastrowid
        self._send_json({"ok": True, "id": tid}, status=HTTPStatus.CREATED)

    def _handle_bulk_targets(self) -> None:
        user = self._require_user()
        if not user:
            return
        body = self._read_json_body()
        lines_raw = str(body.get("lines", "")).strip()
        default_type = str(body.get("target_type", "group")).strip()
        default_cat = str(body.get("category", "General")).strip() or "General"
        if default_type not in ("group", "channel"):
            default_type = "group"

        if not lines_raw:
            self._send_error_json("Provide one target per line: ChatID | Name | group/channel | Category")
            return

        added = 0
        now = utc_now_iso()
        with get_conn() as conn:
            for line in lines_raw.splitlines():
                clean = line.strip()
                if not clean:
                    continue
                parts = [p.strip() for p in clean.split("|")]
                chat_id = parts[0]
                if not chat_id:
                    continue
                name = parts[1] if len(parts) > 1 and parts[1] else f"Target {chat_id}"
                ttype = parts[2].lower() if len(parts) > 2 and parts[2].lower() in ("group", "channel") else default_type
                cat = parts[3] if len(parts) > 3 and parts[3] else default_cat
                conn.execute(
                    """
                    INSERT INTO targets (name, chat_id, target_type, category, is_active, created_by, created_at)
                    VALUES (?, ?, ?, ?, 1, ?, ?)
                    """,
                    (name, chat_id, ttype, cat, user["id"], now),
                )
                added += 1

        self._send_json({"ok": True, "added": added}, status=HTTPStatus.CREATED)

    def _handle_update_target(self, target_id: int) -> None:
        if not self._require_user():
            return
        body = self._read_json_body()
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM targets WHERE id = ?", (target_id,)).fetchone()
            if not row:
                self._send_error_json("Target not found.", HTTPStatus.NOT_FOUND)
                return
            name = str(body.get("name", row["name"])).strip() or row["name"]
            chat_id = str(body.get("chat_id", row["chat_id"])).strip() or row["chat_id"]
            target_type = str(body.get("target_type", row["target_type"])).strip()
            category = str(body.get("category", row["category"])).strip() or "General"
            is_active = int(bool(body.get("is_active", row["is_active"])))
            if target_type not in ("group", "channel"):
                self._send_error_json("Invalid target_type.")
                return
            conn.execute(
                """
                UPDATE targets
                SET name = ?, chat_id = ?, target_type = ?, category = ?, is_active = ?
                WHERE id = ?
                """,
                (name, chat_id, target_type, category, is_active, target_id),
            )
        self._send_json({"ok": True})

    def _handle_verify_target(self, target_id: int) -> None:
        if not self._require_user():
            return
        with get_conn() as conn:
            target = conn.execute("SELECT * FROM targets WHERE id = ?", (target_id,)).fetchone()
            if not target:
                self._send_error_json("Target not found.", HTTPStatus.NOT_FOUND)
                return
            if target["bot_id"]:
                bot = conn.execute("SELECT * FROM bots WHERE id = ?", (target["bot_id"],)).fetchone()
            else:
                bot = conn.execute("SELECT * FROM bots WHERE is_active = 1 ORDER BY id ASC LIMIT 1").fetchone()
        if not bot:
            self._send_error_json("Please add an active Telegram Bot Token first to verify this chat.")
            return
        try:
            chat_info = get_chat(bot["token"], target["chat_id"])
        except TelegramAPIError as exc:
            self._send_error_json(f"Telegram verification failed: {exc.description}")
            return
        self._send_json({"ok": True, "chat": chat_info})

    def _handle_delete_target(self, target_id: int) -> None:
        if not self._require_user():
            return
        with get_conn() as conn:
            cur = conn.execute("DELETE FROM targets WHERE id = ?", (target_id,))
            if cur.rowcount == 0:
                self._send_error_json("Target not found.", HTTPStatus.NOT_FOUND)
                return
        self._send_json({"ok": True})

    def _handle_smart_suggest(self) -> None:
        if not self._require_user():
            return
        body = self._read_json_body()
        topic = str(body.get("topic", ""))
        tone = str(body.get("tone", "friendly"))
        suggestion = generate_smart_suggestion(topic, tone)
        self._send_json({"ok": True, "caption": suggestion})

    def _handle_update_smart_settings(self) -> None:
        admin = self._require_admin()
        if not admin:
            return
        body = self._read_json_body()
        allowed_keys = {
            "default_delay_seconds",
            "default_concurrency",
            "default_max_retries",
            "auto_signature",
            "signature_text",
            "allow_remote_bot_broadcast",
            "smart_caption_tone",
        }
        now = utc_now_iso()
        with get_conn() as conn:
            for key, val in body.items():
                if key in allowed_keys:
                    conn.execute(
                        """
                        INSERT INTO smart_settings (key, value, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                        """,
                        (key, str(val), now),
                    )
        add_smart_log("info", "system", f"Smart settings updated by {admin['username']}.")
        self._send_json({"ok": True, "settings": get_settings_dict()})

    def _handle_create_broadcast(self) -> None:
        user = self._require_user()
        if not user:
            return

        content_type = self.headers.get("Content-Type", "")
        saved_filenames: list[str] = []

        if content_type.lower().startswith("multipart/form-data"):
            raw_body = self._read_body()
            fields, files = parse_multipart(content_type, raw_body)
            os.makedirs(UPLOAD_DIR, exist_ok=True)
            for f in files[:10]:
                ext = os.path.splitext(f["filename"])[1].lower()
                if ext not in ALLOWED_IMAGE_EXTS:
                    self._send_error_json(f"Unsupported image format '{ext}'. Use JPG, PNG, WEBP, or GIF.")
                    return
                stored_name = f"img_{secrets.token_hex(8)}{ext}"
                with open(os.path.join(UPLOAD_DIR, stored_name), "wb") as out:
                    out.write(f["data"])
                saved_filenames.append(stored_name)
        else:
            fields = {k: (json.dumps(v) if isinstance(v, list) else str(v)) for k, v in self._read_json_body().items()}
            if "existing_images" in fields:
                try:
                    existing = json.loads(fields["existing_images"])
                    for name in existing:
                        clean = os.path.basename(str(name))
                        if os.path.isfile(os.path.join(UPLOAD_DIR, clean)):
                            saved_filenames.append(clean)
                except Exception:
                    pass

        caption = fields.get("caption", "").strip()
        button_text = fields.get("button_text", "").strip()
        button_url = fields.get("button_url", "").strip()
        mode = fields.get("mode", "demo").strip()
        if mode not in ("live", "demo"):
            mode = "demo"

        if not saved_filenames and not caption:
            self._send_error_json("Please upload at least one image or write a caption.")
            return

        try:
            target_ids = json.loads(fields.get("target_ids", "[]"))
            target_ids = [int(tid) for tid in target_ids]
        except Exception:
            self._send_error_json("Invalid target_ids list.")
            return

        if not target_ids:
            self._send_error_json("Please select at least one Telegram Group or Channel.")
            return

        settings = get_settings_dict()
        try:
            delay_seconds = float(fields.get("delay_seconds", settings.get("default_delay_seconds", "0.3")))
        except ValueError:
            delay_seconds = 0.3
        delay_seconds = max(0.05, min(30.0, delay_seconds))

        try:
            concurrency = int(fields.get("concurrency", settings.get("default_concurrency", "3")))
        except ValueError:
            concurrency = 3
        concurrency = max(1, min(5, concurrency))

        try:
            max_retries = int(fields.get("max_retries", settings.get("default_max_retries", "2")))
        except ValueError:
            max_retries = 2
        max_retries = max(0, min(5, max_retries))

        scheduled_at = fields.get("scheduled_at", "").strip()
        bot_id_raw = fields.get("bot_id", "").strip()
        bot_id = int(bot_id_raw) if bot_id_raw.isdigit() else None

        bot_token = ""
        with get_conn() as conn:
            if mode == "live":
                if bot_id:
                    bot_row = conn.execute(
                        "SELECT id, token FROM bots WHERE id = ? AND is_active = 1",
                        (bot_id,),
                    ).fetchone()
                else:
                    bot_row = conn.execute(
                        "SELECT id, token FROM bots WHERE is_active = 1 ORDER BY id ASC LIMIT 1"
                    ).fetchone()
                if not bot_row:
                    self._send_error_json(
                        "No active Telegram Bot Token configured. Add a Bot in the 'Smart Bot' tab or use Demo Mode."
                    )
                    return
                bot_id = bot_row["id"]
                bot_token = bot_row["token"]

            placeholders = ",".join("?" for _ in target_ids)
            targets = conn.execute(
                f"SELECT * FROM targets WHERE id IN ({placeholders}) ORDER BY id ASC",
                target_ids,
            ).fetchall()
            if not targets:
                self._send_error_json("Selected targets were not found.")
                return

        if mode == "live":
            validation_error = validate_live_targets(bot_token, targets)
            if validation_error:
                self._send_error_json(validation_error)
                return

        with get_conn() as conn:
            status = "scheduled" if scheduled_at else "queued"
            now = utc_now_iso()
            cur = conn.execute(
                """
                INSERT INTO broadcasts (
                    user_id, bot_id, caption, button_text, button_url,
                    image_paths_json, status, mode, delay_seconds, concurrency, max_retries,
                    scheduled_at, total_targets, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    user["id"],
                    bot_id,
                    caption,
                    button_text,
                    button_url,
                    json.dumps(saved_filenames),
                    status,
                    mode,
                    delay_seconds,
                    concurrency,
                    max_retries,
                    scheduled_at,
                    len(targets),
                    now,
                ),
            )
            broadcast_id = cur.lastrowid
            for t in targets:
                conn.execute(
                    """
                    INSERT INTO broadcast_items (
                        broadcast_id, target_id, target_name, chat_id, status, updated_at
                    ) VALUES (?, ?, ?, ?, 'pending', ?)
                    """,
                    (broadcast_id, t["id"], t["name"], t["chat_id"], now),
                )

            created_row = conn.execute(
                """
                SELECT b.*, u.display_name AS sender_display_name, u.username AS sender_username,
                       bot.name AS bot_name
                FROM broadcasts b
                JOIN users u ON u.id = b.user_id
                LEFT JOIN bots bot ON bot.id = b.bot_id
                WHERE b.id = ?
                """,
                (broadcast_id,),
            ).fetchone()
            payload = serialize_broadcast(conn, created_row, include_items=True)

        if IS_VERCEL and status == "queued":
            engine.process_broadcast_now(broadcast_id)
            with get_conn() as conn:
                updated_row = conn.execute(
                    """
                    SELECT b.*, u.display_name AS sender_display_name, u.username AS sender_username,
                           bot.name AS bot_name
                    FROM broadcasts b
                    JOIN users u ON u.id = b.user_id
                    LEFT JOIN bots bot ON bot.id = b.bot_id
                    WHERE b.id = ?
                    """,
                    (broadcast_id,),
                ).fetchone()
                if updated_row:
                    payload = serialize_broadcast(conn, updated_row, include_items=True)
        else:
            engine.wake()
        self._send_json({"ok": True, "broadcast": payload}, status=HTTPStatus.CREATED)

    def _handle_retry_failed(self, broadcast_id: int) -> None:
        user = self._require_user()
        if not user:
            return
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM broadcasts WHERE id = ?", (broadcast_id,)).fetchone()
            if not row:
                self._send_error_json("Broadcast not found.", HTTPStatus.NOT_FOUND)
                return
            failed_items = conn.execute(
                """
                SELECT bi.id, bi.target_name, bi.target_id,
                       COALESCE(t.chat_id, bi.chat_id) AS chat_id
                FROM broadcast_items bi
                LEFT JOIN targets t ON t.id = bi.target_id
                WHERE bi.broadcast_id = ? AND bi.status = 'failed'
                """,
                (broadcast_id,),
            ).fetchall()
            if not failed_items:
                self._send_error_json("No failed items to retry.")
                return
            bot_token = ""
            if row["mode"] == "live":
                bot = conn.execute("SELECT token FROM bots WHERE id = ?", (row["bot_id"],)).fetchone()
                if not bot:
                    self._send_error_json("The Telegram bot for this broadcast no longer exists.")
                    return
                bot_token = bot["token"]

        if row["mode"] == "live":
            validation_error = validate_live_targets(bot_token, failed_items)
            if validation_error:
                self._send_error_json(validation_error)
                return

        now = utc_now_iso()
        with get_conn() as conn:
            for item in failed_items:
                conn.execute(
                    """
                    UPDATE broadcast_items
                    SET chat_id = ?, status = 'pending', error_message = '', updated_at = ?
                    WHERE id = ?
                    """,
                    (item["chat_id"], now, item["id"]),
                )
            conn.execute(
                "UPDATE broadcasts SET status = 'queued', failed_count = 0, completed_at = '' WHERE id = ?",
                (broadcast_id,),
            )
        add_smart_log("info", "queue", f"Broadcast #{broadcast_id} failed items queued for retry by {user['username']}.")
        if IS_VERCEL:
            engine.process_broadcast_now(broadcast_id)
        else:
            engine.wake()
        self._send_json({"ok": True})

    def _handle_send_now(self, broadcast_id: int) -> None:
        user = self._require_user()
        if not user:
            return
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM broadcasts WHERE id = ?", (broadcast_id,)).fetchone()
            if not row:
                self._send_error_json("Broadcast not found.", HTTPStatus.NOT_FOUND)
                return
            if row["status"] != "scheduled":
                self._send_error_json("Only scheduled broadcasts can be triggered immediately.")
                return
            conn.execute(
                "UPDATE broadcasts SET status = 'queued', scheduled_at = '' WHERE id = ?",
                (broadcast_id,),
            )
        add_smart_log("info", "scheduler", f"Scheduled Broadcast #{broadcast_id} triggered immediately by {user['username']}.")
        if IS_VERCEL:
            engine.process_broadcast_now(broadcast_id)
        else:
            engine.wake()
        self._send_json({"ok": True})


def run_server() -> None:
    """Initialize SQLite DB, launch Smart Bot Engine, and serve HTTP requests."""
    init_db()
    engine.start()
    server = ThreadingHTTPServer((HOST, PORT), BroadcasterHandler)
    print(f"Telegram Smart Broadcaster running at http://{HOST}:{PORT}")
    print("Seeded accounts: admin / admin123  |  staff / staff123")

    def handle_sig(*_args: Any) -> None:
        print("\nShutting down...")
        engine.stop()
        server.shutdown()

    signal.signal(signal.SIGINT, handle_sig)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, handle_sig)

    try:
        server.serve_forever()
    finally:
        engine.stop()
        server.server_close()


if __name__ == "__main__":
    run_server()
