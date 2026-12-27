"""Smart Bot engine: queue processing, scheduler, caption assistant, and Telegram polling."""

from __future__ import annotations

import json
import mimetypes
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Optional

from app.auth import utc_now_iso
from app.db import (
    UPLOAD_DIR,
    add_smart_log,
    get_conn,
    get_settings_dict,
)
from app.telegram_api import (
    TelegramAPIError,
    download_telegram_file,
    extract_photo_file_id,
    get_updates,
    send_media_group,
    send_media_group_by_ids,
    send_message,
    send_photo,
    send_photo_by_id,
)


SMART_TEMPLATES: list[dict[str, str]] = [
    {
        "id": "promo",
        "label": "ប្រូម៉ូសិនពិសេស (Promo)",
        "caption": (
            "🔥 ប្រូម៉ូសិនពិសេសសម្រាប់ {target_name}!\n"
            "✨ ទំនិញថ្មីទើបមកដល់ តម្លៃសមរម្យ និងគុណភាពខ្ពស់។\n"
            "📅 កាលបរិច្ឆេទ៖ {date}\n"
            "📩 ទាក់ទងមកឥឡូវនេះដើម្បីទទួលបានការបញ្ចុះតម្លៃ!"
        ),
    },
    {
        "id": "announcement",
        "label": "សេចក្តីជូនដំណឹង (Announcement)",
        "caption": (
            "📢 សេចក្តីជូនដំណឹងទៅកាន់ {target_name}\n"
            "សូមអរគុណដល់អតិថិជន និងសមាជិកទាំងអស់ដែលតែងតែគាំទ្រ។\n"
            "🕒 ផ្សាយនៅថ្ងៃទី {date} ម៉ោង {time}\n"
            "👤 ផ្ញើដោយ៖ {sender}"
        ),
    },
    {
        "id": "flash_sale",
        "label": "Flash Sale ប្រញាប់ឡើង",
        "caption": (
            "⚡ FLASH SALE! ឱកាសមានកំណត់ ⚡\n"
            "🎁 បញ្ចុះតម្លៃពិសេសសម្រាប់សមាជិក {target_name} ថ្ងៃនេះប៉ុណ្ណោះ ({date})!\n"
            "👇 ចុចប៊ូតុងខាងក្រោម ឬឆាតមកកាន់ Admin ឥឡូវនេះ!"
        ),
    },
    {
        "id": "product",
        "label": "ណែនាំផលិតផល (Product Showcase)",
        "caption": (
            "🌟 ផលិតផលថ្មីប្រចាំថ្ងៃ ({date})\n"
            "✅ គុណភាពលេខ ១\n"
            "✅ ដឹកជញ្ជូនរហ័សទាន់ចិត្ត\n"
            "📌 សម្រាប់ {target_name} — សួរព័ត៌មានបន្ថែមបានភ្លាមៗ!"
        ),
    },
]


def resolve_caption(
    raw_caption: str,
    target_name: str,
    sender_name: str,
    settings: dict[str, str],
) -> str:
    """Replace smart placeholders and optionally append Smart Bot signature."""
    now_local = datetime.now()
    text = (
        raw_caption.replace("{target_name}", target_name)
        .replace("{date}", now_local.strftime("%Y-%m-%d"))
        .replace("{time}", now_local.strftime("%H:%M"))
        .replace("{sender}", sender_name)
    ).strip()

    if settings.get("auto_signature", "false").lower() == "true":
        sig = settings.get("signature_text", "").strip()
        if sig and sig not in text:
            text = f"{text}\n\n{sig}" if text else sig
    return text


def generate_smart_suggestion(topic: str, tone: str = "friendly") -> str:
    """Generate a ready-to-use Khmer/English caption from a short topic or product name."""
    clean_topic = topic.strip() or "ផលិតផល និងសេវាកម្មថ្មី"
    if tone == "urgent":
        return (
            f"🚨 កុំឱ្យរំលង! {clean_topic}\n"
            f"⚡ ចំនួនមានកំណត់សម្រាប់ថ្ងៃទី {{date}} នេះប៉ុណ្ណោះ!\n"
            f"👉 សម្រាប់សមាជិក {{target_name}} សូមទាក់ទងឥឡូវនេះ!"
        )
    if tone == "formal":
        return (
            f"📢 សេចក្តីជូនដំណឹង៖ {clean_topic}\n"
            f"ជូនចំពោះសមាជិក {{target_name}} ទាំងអស់ ថ្ងៃទី {{date}} ម៉ោង {{time}}។\n"
            f"សូមអរគុណសម្រាប់ការទុកចិត្ត។"
        )
    return (
        f"✨ {clean_topic} ✨\n"
        f"🎉 មានជូនពិសេសសម្រាប់ {{target_name}} ថ្ងៃនេះ ({{date}})!\n"
        f"💬 ឆាតមកកាន់ក្រុមការងាររបស់យើងដើម្បីទទួលបានព័ត៌មានលម្អិត។"
    )


class SmartBotEngine:
    """Background engine running Smart Queue, Scheduler, and Telegram Polling."""

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._wake_event = threading.Event()
        self._queue_thread: Optional[threading.Thread] = None
        self._polling_thread: Optional[threading.Thread] = None

    def start(self) -> None:
        """Launch background daemon threads."""
        if self._queue_thread and self._queue_thread.is_alive():
            return
        self._recover_interrupted_broadcasts()
        self._stop_event.clear()
        self._queue_thread = threading.Thread(target=self._queue_loop, name="SmartQueueWorker", daemon=True)
        self._polling_thread = threading.Thread(target=self._polling_loop, name="SmartPollingWorker", daemon=True)
        self._queue_thread.start()
        self._polling_thread.start()
        add_smart_log("info", "system", "Smart Bot Engine started (Queue + Scheduler + Polling ready).")

    def _recover_interrupted_broadcasts(self) -> None:
        """Re-queue any broadcast that was interrupted mid-send by a server restart."""
        with get_conn() as conn:
            cur = conn.execute(
                "UPDATE broadcasts SET status = 'queued' WHERE status = 'sending'"
            )
            if cur.rowcount:
                conn.execute(
                    "UPDATE broadcast_items SET status = 'pending' WHERE status = 'sending'"
                )
                add_smart_log(
                    "warn",
                    "system",
                    f"Recovered {cur.rowcount} interrupted broadcast(s) back to queue.",
                )

    def stop(self) -> None:
        """Signal background threads to stop."""
        self._stop_event.set()
        self._wake_event.set()

    def wake(self) -> None:
        """Wake the queue worker immediately when a new broadcast is added."""
        self._wake_event.set()

    def process_broadcast_now(self, broadcast_id: int) -> None:
        """Run a broadcast synchronously inside the request (used on serverless platforms)."""
        with get_conn() as conn:
            conn.execute(
                "UPDATE broadcasts SET status = 'sending' WHERE id = ? AND status = 'queued'",
                (broadcast_id,),
            )
        self._process_broadcast(broadcast_id)

    def _promote_scheduled_broadcasts(self) -> None:
        """Move due scheduled broadcasts into the queued state."""
        now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
        with get_conn() as conn:
            due_rows = conn.execute(
                """
                SELECT id, scheduled_at FROM broadcasts
                WHERE status = 'scheduled' AND scheduled_at != ''
                """
            ).fetchall()
            promoted = 0
            for row in due_rows:
                sched = row["scheduled_at"]
                try:
                    sched_dt = datetime.fromisoformat(sched.replace("Z", "+00:00"))
                    if sched_dt.tzinfo is None:
                        # Interpret naive local datetime string against local clock
                        if sched_dt <= datetime.now():
                            conn.execute("UPDATE broadcasts SET status = 'queued' WHERE id = ?", (row["id"],))
                            promoted += 1
                    else:
                        if sched_dt <= datetime.now(timezone.utc):
                            conn.execute("UPDATE broadcasts SET status = 'queued' WHERE id = ?", (row["id"],))
                            promoted += 1
                except ValueError:
                    if sched <= now_iso:
                        conn.execute("UPDATE broadcasts SET status = 'queued' WHERE id = ?", (row["id"],))
                        promoted += 1
            if promoted:
                add_smart_log("info", "scheduler", f"Smart Scheduler queued {promoted} scheduled broadcast(s).")

    def _queue_loop(self) -> None:
        """Process queued broadcasts one by one with smart anti-flood delay and retries."""
        while not self._stop_event.is_set():
            try:
                self._promote_scheduled_broadcasts()
                broadcast_id = self._claim_next_broadcast()
                if broadcast_id is not None:
                    self._process_broadcast(broadcast_id)
                    continue
            except Exception as exc:
                add_smart_log("error", "queue", f"Queue loop error: {exc}")

            self._wake_event.wait(timeout=0.75)
            self._wake_event.clear()

    def _claim_next_broadcast(self) -> Optional[int]:
        """Claim the oldest queued broadcast and mark it as sending."""
        with get_conn() as conn:
            row = conn.execute(
                "SELECT id FROM broadcasts WHERE status = 'queued' ORDER BY id ASC LIMIT 1"
            ).fetchone()
            if not row:
                return None
            conn.execute("UPDATE broadcasts SET status = 'sending' WHERE id = ?", (row["id"],))
            return int(row["id"])

    def _process_broadcast(self, broadcast_id: int) -> None:
        """Send a broadcast concurrently with Telegram file_id caching & auto-retry."""
        with get_conn() as conn:
            b = conn.execute(
                """
                SELECT b.*, u.display_name AS sender_display_name, u.username AS sender_username,
                       bot.token AS bot_token, bot.name AS bot_name
                FROM broadcasts b
                JOIN users u ON u.id = b.user_id
                LEFT JOIN bots bot ON bot.id = b.bot_id
                WHERE b.id = ?
                """,
                (broadcast_id,),
            ).fetchone()
            if not b:
                return
            items = conn.execute(
                "SELECT * FROM broadcast_items WHERE broadcast_id = ? ORDER BY id ASC",
                (broadcast_id,),
            ).fetchall()

        settings = get_settings_dict()
        image_files = [
            os.path.join(UPLOAD_DIR, os.path.basename(p))
            for p in json.loads(b["image_paths_json"] or "[]")
        ]
        cached_files: list[tuple[str, bytes, str]] = []
        for path in image_files[:10]:
            if os.path.isfile(path):
                with open(path, "rb") as fh:
                    data = fh.read()
                mime, _ = mimetypes.guess_type(path)
                cached_files.append((os.path.basename(path), data, mime or "image/jpeg"))

        mode = b["mode"]
        bot_token = (b["bot_token"] or "").strip() if "bot_token" in b.keys() else ""
        sender_name = b["sender_display_name"] or b["sender_username"]
        delay_seconds = max(0.05, float(b["delay_seconds"] if b["delay_seconds"] is not None else 0.3))
        concurrency = int(b["concurrency"]) if "concurrency" in b.keys() and b["concurrency"] else 3
        concurrency = max(1, min(5, concurrency))
        max_retries = max(0, int(b["max_retries"] or 0))
        button_text = (b["button_text"] or "").strip()
        button_url = (b["button_url"] or "").strip()

        reply_markup: Optional[dict[str, Any]] = None
        if button_text and button_url and (button_url.startswith("http://") or button_url.startswith("https://")):
            reply_markup = {"inline_keyboard": [[{"text": button_text, "url": button_url}]]}

        add_smart_log(
            "info",
            "queue",
            f"Broadcast #{broadcast_id} started by {sender_name} ({len(items)} target(s), mode={mode}, workers={concurrency}).",
        )

        state_lock = threading.Lock()
        cached_file_ids: list[str] = []
        counts = {"sent": 0, "failed": 0}

        def send_single_target(item: Any) -> None:
            if self._stop_event.is_set():
                return

            item_id = item["id"]
            target_name = item["target_name"]
            chat_id = item["chat_id"]
            caption = resolve_caption(b["caption"], target_name, sender_name, settings)

            with get_conn() as conn:
                conn.execute(
                    "UPDATE broadcast_items SET status = 'sending', updated_at = ? WHERE id = ?",
                    (utc_now_iso(), item_id),
                )

            success = False
            last_error = ""
            tg_msg_id = ""
            attempts = 0

            for attempt in range(1, max_retries + 2):
                attempts = attempt
                try:
                    if mode == "demo" or not bot_token:
                        time.sleep(0.06)
                        tg_msg_id = f"demo_{broadcast_id}_{item_id}"
                        success = True
                        break

                    with state_lock:
                        reuse_ids = list(cached_file_ids) if cached_file_ids else []

                    if len(cached_files) > 1:
                        if len(reuse_ids) == len(cached_files):
                            try:
                                res_list = send_media_group_by_ids(bot_token, chat_id, reuse_ids, caption=caption)
                            except TelegramAPIError as fid_err:
                                if "file_id" in fid_err.description.lower() or "wrong file identifier" in fid_err.description.lower():
                                    res_list = send_media_group(bot_token, chat_id, [], caption=caption, cached_files=cached_files)
                                else:
                                    raise
                        else:
                            res_list = send_media_group(bot_token, chat_id, [], caption=caption, cached_files=cached_files)
                            extracted = [fid for fid in (extract_photo_file_id(m) for m in (res_list or [])) if fid]
                            if len(extracted) == len(cached_files):
                                with state_lock:
                                    if not cached_file_ids:
                                        cached_file_ids.extend(extracted)
                        tg_msg_id = str(res_list[0].get("message_id", "")) if res_list else ""
                    elif len(cached_files) == 1:
                        if reuse_ids:
                            try:
                                res = send_photo_by_id(
                                    bot_token,
                                    chat_id,
                                    reuse_ids[0],
                                    caption=caption,
                                    reply_markup=reply_markup,
                                )
                            except TelegramAPIError as fid_err:
                                if "file_id" in fid_err.description.lower() or "wrong file identifier" in fid_err.description.lower():
                                    res = send_photo(
                                        bot_token,
                                        chat_id,
                                        "",
                                        caption=caption,
                                        reply_markup=reply_markup,
                                        cached_bytes=cached_files[0],
                                    )
                                else:
                                    raise
                        else:
                            res = send_photo(
                                bot_token,
                                chat_id,
                                "",
                                caption=caption,
                                reply_markup=reply_markup,
                                cached_bytes=cached_files[0],
                            )
                            fid = extract_photo_file_id(res)
                            if fid:
                                with state_lock:
                                    if not cached_file_ids:
                                        cached_file_ids.append(fid)
                        tg_msg_id = str(res.get("message_id", ""))
                    else:
                        res = send_message(
                            bot_token,
                            chat_id,
                            caption or "(No caption)",
                            reply_markup=reply_markup,
                        )
                        tg_msg_id = str(res.get("message_id", ""))
                    success = True
                    break
                except TelegramAPIError as exc:
                    last_error = exc.description
                    should_retry = attempt <= max_retries and (
                        exc.retry_after > 0 or exc.status_code in (0, 429, 500, 502, 503, 504)
                    )
                    if should_retry:
                        wait_s = exc.retry_after + 0.5 if exc.retry_after > 0 else min(6.0, 1.0 * attempt)
                        add_smart_log(
                            "warn",
                            "queue",
                            f"Broadcast #{broadcast_id} -> {target_name}: {last_error}. Retrying in {wait_s:.1f}s.",
                        )
                        time.sleep(wait_s)
                    else:
                        break
                except Exception as exc:
                    last_error = str(exc)
                    if attempt <= max_retries:
                        time.sleep(1.0)
                    else:
                        break

            with state_lock:
                if success:
                    counts["sent"] += 1
                    new_status = "sent"
                else:
                    counts["failed"] += 1
                    new_status = "failed"
                cur_sent = counts["sent"]
                cur_failed = counts["failed"]

            with get_conn() as conn:
                conn.execute(
                    """
                    UPDATE broadcast_items
                    SET status = ?, attempts = ?, error_message = ?, telegram_message_id = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (new_status, attempts, last_error, tg_msg_id, utc_now_iso(), item_id),
                )
                conn.execute(
                    "UPDATE broadcasts SET sent_count = ?, failed_count = ? WHERE id = ?",
                    (cur_sent, cur_failed, broadcast_id),
                )

            if delay_seconds > 0 and not self._stop_event.is_set():
                time.sleep(delay_seconds if mode == "live" else min(0.06, delay_seconds))

        # Send first item first when uploading images in live mode so remaining items reuse Telegram file_id
        items_list = list(items)
        if items_list and mode == "live" and cached_files and len(items_list) > 1 and concurrency > 1:
            send_single_target(items_list[0])
            remaining = items_list[1:]
        else:
            remaining = items_list

        if remaining and not self._stop_event.is_set():
            worker_count = min(concurrency, len(remaining))
            if worker_count <= 1:
                for it in remaining:
                    if self._stop_event.is_set():
                        break
                    send_single_target(it)
            else:
                with ThreadPoolExecutor(max_workers=worker_count) as pool:
                    futures = [pool.submit(send_single_target, it) for it in remaining]
                    for fut in futures:
                        fut.result()

        sent_count = counts["sent"]
        failed_count = counts["failed"]

        if sent_count > 0 and failed_count == 0:
            final_status = "completed"
        elif sent_count > 0 and failed_count > 0:
            final_status = "partial"
        else:
            final_status = "failed"

        with get_conn() as conn:
            conn.execute(
                """
                UPDATE broadcasts
                SET status = ?, sent_count = ?, failed_count = ?, completed_at = ?
                WHERE id = ?
                """,
                (final_status, sent_count, failed_count, utc_now_iso(), broadcast_id),
            )

        log_level = "success" if final_status == "completed" else ("warn" if final_status == "partial" else "error")
        add_smart_log(
            log_level,
            "queue",
            f"Broadcast #{broadcast_id} finished ({final_status}): {sent_count} sent, {failed_count} failed.",
        )

    def _polling_loop(self) -> None:
        """Poll active Telegram bots that have polling_enabled=1."""
        while not self._stop_event.is_set():
            try:
                with get_conn() as conn:
                    bots = conn.execute(
                        "SELECT * FROM bots WHERE is_active = 1 AND polling_enabled = 1"
                    ).fetchall()
                if not bots:
                    self._stop_event.wait(3.0)
                    continue

                for bot in bots:
                    if self._stop_event.is_set():
                        break
                    self._poll_single_bot(dict(bot))
            except Exception as exc:
                add_smart_log("error", "polling", f"Polling worker error: {exc}")
                self._stop_event.wait(4.0)

    def _poll_single_bot(self, bot: dict[str, Any]) -> None:
        """Fetch and handle new Telegram updates for one bot."""
        token = bot["token"]
        bot_id = bot["id"]
        offset = int(bot["last_update_id"] or 0)

        try:
            updates = get_updates(token, offset=offset, timeout=5)
        except TelegramAPIError as exc:
            add_smart_log("warn", "polling", f"Bot '{bot['name']}' polling warning: {exc.description}")
            time.sleep(3.0)
            return

        if not updates:
            return

        max_update_id = offset
        for upd in updates:
            uid = int(upd.get("update_id", 0))
            if uid >= max_update_id:
                max_update_id = uid + 1
            msg = upd.get("message") or upd.get("channel_post")
            if msg:
                self._handle_telegram_message(bot, msg)

        with get_conn() as conn:
            conn.execute("UPDATE bots SET last_update_id = ? WHERE id = ?", (max_update_id, bot_id))

    def _handle_telegram_message(self, bot: dict[str, Any], msg: dict[str, Any]) -> None:
        """Respond to Telegram bot commands (/start, /getid, /status) and remote photo broadcasts."""
        token = bot["token"]
        chat = msg.get("chat") or {}
        chat_id = str(chat.get("id", ""))
        chat_title = chat.get("title") or chat.get("username") or chat.get("first_name") or chat_id
        chat_type = chat.get("type", "unknown")
        text = (msg.get("text") or msg.get("caption") or "").strip()
        from_user = msg.get("from") or {}
        tg_user_id = str(from_user.get("id", ""))

        if text.startswith("/getid"):
            try:
                send_message(
                    token,
                    chat_id,
                    (
                        f"🆔 <b>Chat Info</b>\n"
                        f"• Name: {chat_title}\n"
                        f"• Type: {chat_type}\n"
                        f"• Chat ID: <code>{chat_id}</code>\n\n"
                        f"សូម Copy លេខ Chat ID ខាងលើដាក់ក្នុង Dashboard!"
                    ),
                    parse_mode="HTML",
                )
            except TelegramAPIError:
                pass
            return

        if text.startswith("/start") or text.startswith("/help"):
            try:
                send_message(
                    token,
                    chat_id,
                    (
                        "🤖 <b>Smart Broadcaster Bot</b>\n"
                        "• <code>/getid</code> — មើល Chat ID របស់ Group/Channel នេះ\n"
                        "• <code>/status</code> — មើលស្ថានភាពគោលដៅផ្ញើ\n"
                        "• ផ្ញើរូបភាពមក Bot ផ្ទាល់ (សម្រាប់ User ដែលបានភ្ជាប់ Telegram ID) "
                        "ដើម្បីឱ្យ Smart Bot ចែកចាយទៅគ្រប់ Group/Channel!"
                    ),
                    parse_mode="HTML",
                )
            except TelegramAPIError:
                pass
            return

        if text.startswith("/status"):
            with get_conn() as conn:
                t_count = conn.execute("SELECT COUNT(*) FROM targets WHERE is_active = 1").fetchone()[0]
                b_count = conn.execute("SELECT COUNT(*) FROM broadcasts").fetchone()[0]
            try:
                send_message(
                    token,
                    chat_id,
                    f"📊 Active Targets: <b>{t_count}</b>\n📨 Total Broadcasts: <b>{b_count}</b>",
                    parse_mode="HTML",
                )
            except TelegramAPIError:
                pass
            return

        # Remote photo broadcast via Telegram DM from authorized user
        photos = msg.get("photo")
        if photos and chat_type == "private" and tg_user_id:
            settings = get_settings_dict()
            if settings.get("allow_remote_bot_broadcast", "true").lower() != "true":
                return

            with get_conn() as conn:
                user_row = conn.execute(
                    "SELECT * FROM users WHERE telegram_user_id = ? AND is_active = 1 LIMIT 1",
                    (tg_user_id,),
                ).fetchone()
                if not user_row:
                    try:
                        send_message(
                            token,
                            chat_id,
                            (
                                f"⛔ គណនី Telegram ID <code>{tg_user_id}</code> មិនទាន់ភ្ជាប់ជាមួយ Web User ទេ។\n"
                                "សូមបញ្ចូល Telegram User ID នេះក្នុងផ្ទាំង Users នៅលើ Website ជាមុនសិន។"
                            ),
                            parse_mode="HTML",
                        )
                    except TelegramAPIError:
                        pass
                    return

                targets = conn.execute(
                    """
                    SELECT * FROM targets
                    WHERE is_active = 1 AND (bot_id IS NULL OR bot_id = ?)
                    ORDER BY id ASC
                    """,
                    (bot["id"],),
                ).fetchall()

            if not targets:
                try:
                    send_message(token, chat_id, "⚠️ មិនទាន់មាន Group/Channel សកម្មសម្រាប់ផ្ញើទេ។")
                except TelegramAPIError:
                    pass
                return

            largest_photo = photos[-1]
            try:
                saved_filename = download_telegram_file(token, largest_photo["file_id"], UPLOAD_DIR, prefix="bot")
            except TelegramAPIError as exc:
                add_smart_log("error", "polling", f"Failed to download remote Telegram photo: {exc.description}")
                return

            delay_s = float(settings.get("default_delay_seconds", "0.3") or 0.3)
            concurrency_val = max(1, min(5, int(settings.get("default_concurrency", "3") or 3)))
            retries = int(settings.get("default_max_retries", "2") or 2)
            now = utc_now_iso()

            with get_conn() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO broadcasts (
                        user_id, bot_id, caption, button_text, button_url,
                        image_paths_json, status, mode, delay_seconds, concurrency, max_retries,
                        scheduled_at, total_targets, created_at
                    ) VALUES (?, ?, ?, '', '', ?, 'queued', 'live', ?, ?, ?, '', ?, ?)
                    """,
                    (
                        user_row["id"],
                        bot["id"],
                        text,
                        json.dumps([saved_filename]),
                        delay_s,
                        concurrency_val,
                        retries,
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

            self.wake()
            add_smart_log(
                "info",
                "polling",
                f"Remote photo broadcast #{broadcast_id} queued via Telegram by {user_row['username']}.",
            )
            try:
                send_message(
                    token,
                    chat_id,
                    f"🚀 Smart Bot បានទទួលរូបភាព! កំពុងចែកចាយទៅកាន់ {len(targets)} គោលដៅ (Broadcast #{broadcast_id})។",
                )
            except TelegramAPIError:
                pass


engine = SmartBotEngine()
