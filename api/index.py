"""Vercel Serverless entrypoint routing HTTP requests to BroadcasterHandler."""

import os
import sys

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from app.db import DB_PATH, init_db
from server import BroadcasterHandler

init_db()


class handler(BroadcasterHandler):
    """Vercel Python runtime requires a BaseHTTPRequestHandler subclass named 'handler'."""

    def setup(self) -> None:
        if not os.path.exists(DB_PATH):
            init_db()
        super().setup()
