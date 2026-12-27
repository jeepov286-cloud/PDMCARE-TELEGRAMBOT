"""SQLite database schema, thread-safe connection helper, and initial seed data."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from contextlib import contextmanager
from typing import Any, Iterator

from app.auth import hash_password, utc_now_iso

IS_VERCEL = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = (
    os.environ.get("TSB_DATA_DIR", "/tmp/tsb_data")
    if IS_VERCEL
    else os.path.join(BASE_DIR, "data")
)
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
DB_PATH = os.path.join(DATA_DIR, "broadcaster.db")

DEMO_TARGETS = (
    ("VIP Customers Group (Demo)", "-1001000000001", "group", "VIP"),
    ("Main Sales Channel (Demo)", "@demo_sales_channel", "channel", "Sales"),
    ("Resellers Network Group (Demo)", "-1001000000002", "group", "Resellers"),
)
DEMO_TARGET_CHAT_IDS = frozenset(target[1] for target in DEMO_TARGETS)

_DB_LOCK = threading.RLock()


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    """Yield a SQLite connection guarded by a re-entrant lock."""
    os.makedirs(DATA_DIR, exist_ok=True)
    with _DB_LOCK:
        conn = sqlite3.connect(DB_PATH, timeout=20.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        conn.execute("PRAGMA temp_store = MEMORY;")
        conn.execute("PRAGMA cache_size = -8000;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def init_db() -> None:
    """Create database tables if needed and seed initial demo/multi-user records."""
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    with get_conn() as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
                is_active INTEGER NOT NULL DEFAULT 1,
                telegram_user_id TEXT DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS bots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                bot_username TEXT DEFAULT '',
                token TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                polling_enabled INTEGER NOT NULL DEFAULT 0,
                last_update_id INTEGER NOT NULL DEFAULT 0,
                created_by INTEGER,
                created_at TEXT NOT NULL,
                FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS targets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                target_type TEXT NOT NULL DEFAULT 'group' CHECK (target_type IN ('group', 'channel')),
                category TEXT NOT NULL DEFAULT 'General',
                is_active INTEGER NOT NULL DEFAULT 1,
                bot_id INTEGER,
                created_by INTEGER,
                created_at TEXT NOT NULL,
                FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE SET NULL,
                FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS broadcasts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                bot_id INTEGER,
                caption TEXT NOT NULL DEFAULT '',
                button_text TEXT NOT NULL DEFAULT '',
                button_url TEXT NOT NULL DEFAULT '',
                image_paths_json TEXT NOT NULL DEFAULT '[]',
                status TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued', 'scheduled', 'sending', 'completed', 'partial', 'failed')),
                mode TEXT NOT NULL DEFAULT 'demo' CHECK (mode IN ('live', 'demo')),
                delay_seconds REAL NOT NULL DEFAULT 1.5,
                max_retries INTEGER NOT NULL DEFAULT 2,
                scheduled_at TEXT DEFAULT '',
                total_targets INTEGER NOT NULL DEFAULT 0,
                sent_count INTEGER NOT NULL DEFAULT 0,
                failed_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                completed_at TEXT DEFAULT '',
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS broadcast_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                broadcast_id INTEGER NOT NULL,
                target_id INTEGER,
                target_name TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
                attempts INTEGER NOT NULL DEFAULT 0,
                error_message TEXT NOT NULL DEFAULT '',
                telegram_message_id TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (broadcast_id) REFERENCES broadcasts(id) ON DELETE CASCADE,
                FOREIGN KEY (target_id) REFERENCES targets(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS smart_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS smart_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                level TEXT NOT NULL DEFAULT 'info',
                source TEXT NOT NULL DEFAULT 'system',
                message TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
            CREATE INDEX IF NOT EXISTS idx_targets_active ON targets(is_active);
            CREATE INDEX IF NOT EXISTS idx_broadcasts_status_id ON broadcasts(status, id);
            CREATE INDEX IF NOT EXISTS idx_broadcast_items_bid ON broadcast_items(broadcast_id, id);
            """
        )

        # Safe schema migration for concurrency column on existing databases
        b_cols = {row["name"] for row in conn.execute("PRAGMA table_info(broadcasts)").fetchall()}
        if "concurrency" not in b_cols:
            conn.execute("ALTER TABLE broadcasts ADD COLUMN concurrency INTEGER NOT NULL DEFAULT 3;")

        now = utc_now_iso()
        user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if user_count == 0:
            conn.execute(
                """
                INSERT INTO users (username, display_name, password_hash, role, is_active, created_at)
                VALUES (?, ?, ?, 'admin', 1, ?)
                """,
                ("admin", "Admin Manager", hash_password("admin123"), now),
            )
            conn.execute(
                """
                INSERT INTO users (username, display_name, password_hash, role, is_active, created_at)
                VALUES (?, ?, ?, 'member', 1, ?)
                """,
                ("staff", "Staff Operator (User 2)", hash_password("staff123"), now),
            )

        target_count = conn.execute("SELECT COUNT(*) FROM targets").fetchone()[0]
        if target_count == 0:
            admin_row = conn.execute("SELECT id FROM users ORDER BY id ASC LIMIT 1").fetchone()
            admin_id = admin_row["id"] if admin_row else None
            for name, chat_id, ttype, cat in DEMO_TARGETS:
                conn.execute(
                    """
                    INSERT INTO targets (name, chat_id, target_type, category, is_active, created_by, created_at)
                    VALUES (?, ?, ?, ?, 1, ?, ?)
                    """,
                    (name, chat_id, ttype, cat, admin_id, now),
                )

        default_settings = {
            "default_delay_seconds": "0.3",
            "default_concurrency": "3",
            "default_max_retries": "2",
            "auto_signature": "false",
            "signature_text": "🤖 ផ្ញើដោយ Smart Broadcaster",
            "allow_remote_bot_broadcast": "true",
            "smart_caption_tone": "friendly",
        }
        for k, v in default_settings.items():
            conn.execute(
                "INSERT OR IGNORE INTO smart_settings (key, value, updated_at) VALUES (?, ?, ?)",
                (k, v, now),
            )


def add_smart_log(level: str, source: str, message: str) -> None:
    """Persist a Smart Bot activity log entry and trim old rows."""
    now = utc_now_iso()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO smart_logs (level, source, message, created_at) VALUES (?, ?, ?, ?)",
            (level, source, message, now),
        )
        conn.execute(
            """
            DELETE FROM smart_logs
            WHERE id NOT IN (SELECT id FROM smart_logs ORDER BY id DESC LIMIT 200)
            """
        )


def get_settings_dict() -> dict[str, Any]:
    """Fetch all smart settings as a dictionary."""
    with get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM smart_settings").fetchall()
        return {row["key"]: row["value"] for row in rows}


def serialize_broadcast(conn: sqlite3.Connection, row: sqlite3.Row, include_items: bool = True) -> dict[str, Any]:
    """Convert a broadcast row and optional target items into a JSON-ready dict."""
    try:
        images = json.loads(row["image_paths_json"] or "[]")
    except json.JSONDecodeError:
        images = []
    sender_name = row["sender_display_name"] if "sender_display_name" in row.keys() else ""
    sender_username = row["sender_username"] if "sender_username" in row.keys() else ""
    bot_name = row["bot_name"] if "bot_name" in row.keys() else ""

    delay_val = row["delay_seconds"]
    concurrency_val = row["concurrency"] if "concurrency" in row.keys() else 3

    data: dict[str, Any] = {
        "id": row["id"],
        "user_id": row["user_id"],
        "sender_name": sender_name or sender_username or f"User #{row['user_id']}",
        "sender_username": sender_username,
        "bot_id": row["bot_id"],
        "bot_name": bot_name or ("Demo Simulator" if row["mode"] == "demo" else "Default Bot"),
        "caption": row["caption"],
        "button_text": row["button_text"],
        "button_url": row["button_url"],
        "images": images,
        "status": row["status"],
        "mode": row["mode"],
        "delay_seconds": delay_val,
        "concurrency": concurrency_val,
        "max_retries": row["max_retries"],
        "scheduled_at": row["scheduled_at"],
        "total_targets": row["total_targets"],
        "sent_count": row["sent_count"],
        "failed_count": row["failed_count"],
        "created_at": row["created_at"],
        "completed_at": row["completed_at"],
    }
    if include_items:
        items = conn.execute(
            """
            SELECT id, target_id, target_name, chat_id, status, attempts,
                   error_message, telegram_message_id, updated_at
            FROM broadcast_items
            WHERE broadcast_id = ?
            ORDER BY id ASC
            """,
            (row["id"],),
        ).fetchall()
        data["items"] = [dict(item) for item in items]
    return data


def serialize_broadcasts_batch(conn: sqlite3.Connection, rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    """Serialize many broadcasts with a single batched query for broadcast_items."""
    if not rows:
        return []
    result = [serialize_broadcast(conn, r, include_items=False) for r in rows]
    by_id = {b["id"]: b for b in result}
    for b in result:
        b["items"] = []

    placeholders = ",".join("?" for _ in by_id)
    item_rows = conn.execute(
        f"""
        SELECT broadcast_id, id, target_id, target_name, chat_id, status, attempts,
               error_message, telegram_message_id, updated_at
        FROM broadcast_items
        WHERE broadcast_id IN ({placeholders})
        ORDER BY id ASC
        """,
        list(by_id.keys()),
    ).fetchall()
    for it in item_rows:
        item_dict = dict(it)
        bid = item_dict.pop("broadcast_id")
        if bid in by_id:
            by_id[bid]["items"].append(item_dict)
    return result
