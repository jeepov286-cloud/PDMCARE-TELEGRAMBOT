"""Authentication and password hashing helpers using Python stdlib."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone
from http.cookies import SimpleCookie
from typing import Any, Optional

SESSION_COOKIE_NAME = "tsb_session"
SESSION_TTL_HOURS = 24 * 7


def utc_now_iso() -> str:
    """Return the current UTC timestamp formatted as ISO-8601."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def hash_password(password: str) -> str:
    """Hash a password with scrypt and a random 16-byte salt."""
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored scrypt hash."""
    try:
        scheme, salt_hex, digest_hex = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def generate_session_token() -> str:
    """Generate a cryptographically secure session token."""
    return secrets.token_urlsafe(32)


def session_expiry_iso() -> str:
    """Return an ISO-8601 UTC expiry timestamp for a new session."""
    return (datetime.now(timezone.utc) + timedelta(hours=SESSION_TTL_HOURS)).replace(microsecond=0).isoformat()


def extract_session_token(cookie_header: Optional[str]) -> Optional[str]:
    """Read the session cookie token from a Cookie request header."""
    if not cookie_header:
        return None
    cookie = SimpleCookie()
    try:
        cookie.load(cookie_header)
    except Exception:
        return None
    morsel = cookie.get(SESSION_COOKIE_NAME)
    return morsel.value if morsel else None


def format_session_cookie(token: str, max_age_seconds: int = SESSION_TTL_HOURS * 3600) -> str:
    """Format an HttpOnly SameSite=Lax Set-Cookie header value."""
    return (
        f"{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; "
        f"Max-Age={max_age_seconds}"
    )


def format_clear_session_cookie() -> str:
    """Format a Set-Cookie header value that clears the session cookie."""
    return f"{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"


def sanitize_user(row: Any) -> dict[str, Any]:
    """Return a safe public representation of a user database row."""
    return {
        "id": row["id"],
        "username": row["username"],
        "display_name": row["display_name"],
        "role": row["role"],
        "is_active": bool(row["is_active"]),
        "telegram_user_id": row["telegram_user_id"] or "",
        "created_at": row["created_at"],
    }
