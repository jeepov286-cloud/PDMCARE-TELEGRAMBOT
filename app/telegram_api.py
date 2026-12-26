"""Pure Python stdlib client for the Telegram Bot API."""

from __future__ import annotations

import json
import mimetypes
import os
import secrets
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Optional


class TelegramAPIError(Exception):
    """Represents an error returned by the Telegram Bot API or network layer."""

    def __init__(self, description: str, status_code: int = 0, retry_after: float = 0.0):
        super().__init__(description)
        self.description = description
        self.status_code = status_code
        self.retry_after = retry_after


def _encode_multipart(
    fields: dict[str, str],
    files: list[tuple[str, str, bytes, str]],
) -> tuple[bytes, str]:
    """Build a multipart/form-data request body and its Content-Type header."""
    boundary = f"----TSBBoundary{secrets.token_hex(12)}"
    chunks: list[bytes] = []

    for name, value in fields.items():
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        chunks.append(value.encode("utf-8"))
        chunks.append(b"\r\n")

    for field_name, filename, data, content_type in files:
        safe_name = os.path.basename(filename).replace('"', "")
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(
            f'Content-Disposition: form-data; name="{field_name}"; filename="{safe_name}"\r\n'.encode("utf-8")
        )
        chunks.append(f"Content-Type: {content_type}\r\n\r\n".encode("utf-8"))
        chunks.append(data)
        chunks.append(b"\r\n")

    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(chunks)
    return body, f"multipart/form-data; boundary={boundary}"


def _request_json(
    token: str,
    method: str,
    payload: Optional[dict[str, Any]] = None,
    files: Optional[list[tuple[str, str, bytes, str]]] = None,
    timeout: float = 30.0,
) -> Any:
    """Execute a Telegram Bot API request and return the parsed 'result' object."""
    url = f"https://api.telegram.org/bot{token.strip()}/{method}"

    if files:
        str_fields = {
            k: (v if isinstance(v, str) else json.dumps(v))
            for k, v in (payload or {}).items()
            if v is not None
        }
        body, content_type = _encode_multipart(str_fields, files)
        headers = {"Content-Type": content_type}
    else:
        body = json.dumps(payload or {}).encode("utf-8")
        headers = {"Content-Type": "application/json"}

    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw)
    except urllib.error.HTTPError as exc:
        raw_err = exc.read().decode("utf-8", errors="replace")
        retry_after = 0.0
        desc = f"HTTP {exc.code}"
        try:
            err_json = json.loads(raw_err)
            desc = err_json.get("description", desc)
            retry_after = float(err_json.get("parameters", {}).get("retry_after", 0) or 0)
        except Exception:
            if raw_err:
                desc = f"{desc}: {raw_err[:200]}"
        raise TelegramAPIError(desc, status_code=exc.code, retry_after=retry_after) from exc
    except urllib.error.URLError as exc:
        raise TelegramAPIError(f"Network error: {exc.reason}", status_code=0) from exc
    except Exception as exc:
        raise TelegramAPIError(f"Request failed: {exc}", status_code=0) from exc

    if not parsed.get("ok"):
        retry_after = float(parsed.get("parameters", {}).get("retry_after", 0) or 0)
        raise TelegramAPIError(
            parsed.get("description", "Telegram API returned ok=false"),
            status_code=int(parsed.get("error_code", 0) or 0),
            retry_after=retry_after,
        )
    return parsed.get("result")


def get_me(token: str) -> dict[str, Any]:
    """Verify a bot token via Telegram getMe."""
    return _request_json(token, "getMe", timeout=15.0)


def get_chat(token: str, chat_id: str) -> dict[str, Any]:
    """Fetch metadata for a Telegram group or channel."""
    return _request_json(token, "getChat", {"chat_id": chat_id}, timeout=15.0)


def send_message(
    token: str,
    chat_id: str,
    text: str,
    parse_mode: Optional[str] = None,
    reply_markup: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Send a text message to a Telegram chat."""
    payload: dict[str, Any] = {"chat_id": chat_id, "text": text}
    if parse_mode:
        payload["parse_mode"] = parse_mode
    if reply_markup:
        payload["reply_markup"] = reply_markup
    return _request_json(token, "sendMessage", payload, timeout=20.0)


def send_photo(
    token: str,
    chat_id: str,
    image_path: str,
    caption: str = "",
    reply_markup: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Upload and send a single photo with optional caption and inline button."""
    if not os.path.isfile(image_path):
        raise TelegramAPIError(f"Image file not found: {image_path}")

    with open(image_path, "rb") as fh:
        data = fh.read()
    mime, _ = mimetypes.guess_type(image_path)
    mime = mime or "image/jpeg"

    payload: dict[str, Any] = {"chat_id": chat_id}
    if caption:
        payload["caption"] = caption[:1024]
    if reply_markup:
        payload["reply_markup"] = json.dumps(reply_markup)

    return _request_json(
        token,
        "sendPhoto",
        payload=payload,
        files=[("photo", os.path.basename(image_path), data, mime)],
        timeout=45.0,
    )


def send_media_group(
    token: str,
    chat_id: str,
    image_paths: list[str],
    caption: str = "",
) -> list[dict[str, Any]]:
    """Upload and send 2-10 photos together as a Telegram media album."""
    valid_paths = [p for p in image_paths if os.path.isfile(p)][:10]
    if not valid_paths:
        raise TelegramAPIError("No valid image files found for media group.")
    if len(valid_paths) == 1:
        res = send_photo(token, chat_id, valid_paths[0], caption=caption)
        return [res]

    media_items: list[dict[str, Any]] = []
    files: list[tuple[str, str, bytes, str]] = []
    for idx, path in enumerate(valid_paths):
        attach_key = f"photo_{idx}"
        with open(path, "rb") as fh:
            data = fh.read()
        mime, _ = mimetypes.guess_type(path)
        mime = mime or "image/jpeg"
        files.append((attach_key, os.path.basename(path), data, mime))
        item: dict[str, Any] = {"type": "photo", "media": f"attach://{attach_key}"}
        if idx == 0 and caption:
            item["caption"] = caption[:1024]
        media_items.append(item)

    return _request_json(
        token,
        "sendMediaGroup",
        payload={"chat_id": chat_id, "media": json.dumps(media_items)},
        files=files,
        timeout=60.0,
    )


def get_updates(token: str, offset: int = 0, timeout: int = 10) -> list[dict[str, Any]]:
    """Long-poll Telegram getUpdates."""
    res = _request_json(
        token,
        "getUpdates",
        payload={"offset": offset, "timeout": timeout, "allowed_updates": ["message", "channel_post"]},
        timeout=float(timeout + 10),
    )
    return res if isinstance(res, list) else []


def download_telegram_file(token: str, file_id: str, dest_dir: str, prefix: str = "tg") -> str:
    """Download a file from Telegram servers by file_id into dest_dir."""
    file_info = _request_json(token, "getFile", {"file_id": file_id}, timeout=15.0)
    file_path = file_info.get("file_path")
    if not file_path:
        raise TelegramAPIError("Telegram getFile did not return a file_path.")

    ext = os.path.splitext(file_path)[1] or ".jpg"
    local_name = f"{prefix}_{secrets.token_hex(6)}{ext}"
    local_path = os.path.join(dest_dir, local_name)
    os.makedirs(dest_dir, exist_ok=True)

    url = f"https://api.telegram.org/file/bot{token.strip()}/{file_path}"
    with urllib.request.urlopen(url, timeout=30.0) as resp:
        with open(local_path, "wb") as out:
            out.write(resp.read())
    return local_name
