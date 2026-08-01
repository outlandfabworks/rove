#!/usr/bin/env python3
"""
Rove — entry point.

Starts the aiohttp backend, then opens the hub UI in a pywebview window.
On multi-monitor setups, each screen can run its own app.
"""
import asyncio
import logging
import sys
import threading
from pathlib import Path

import webview

from backend.server import run_server
from backend.process_mgr import ProcessManager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(name)-18s  %(levelname)s  %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("rove")

ROOT = Path(__file__).parent
HOST = "127.0.0.1"
PORT = 3000
HUB_URL = f"http://{HOST}:{PORT}"


class RoveAPI:
    """Exposed to the frontend via window.pywebview.api"""

    def __init__(self, windows: dict):
        self._windows = windows  # screen_index → webview.Window

    def open_url(self, url: str, title: str = "App", screen: int = 0):
        """Open a URL on the given screen. Creates a new window if needed."""
        win = self._windows.get(screen)
        if win:
            win.load_url(url)
            win.set_title(title)
        else:
            new_win = webview.create_window(
                title, url,
                fullscreen=True,
                background_color="#0a0a0f",
            )
            self._windows[screen] = new_win
        log.info("Opened %s on screen %d", url, screen)

    def get_screens(self) -> list:
        return list(self._windows.keys())


def _start_backend():
    proc_mgr = ProcessManager()
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    loop.run_until_complete(run_server(ROOT, proc_mgr, HOST, PORT))


def main():
    # Start backend in a background thread
    backend_thread = threading.Thread(target=_start_backend, daemon=True)
    backend_thread.start()

    # Give the server a moment to bind before opening the window
    import time
    time.sleep(0.8)

    windows = {}
    hub_window = webview.create_window(
        "Rove",
        HUB_URL,
        fullscreen=True,
        background_color="#0a0a0f",
        min_size=(480, 320),
    )
    windows[0] = hub_window

    api = RoveAPI(windows)
    webview.start(debug="--debug" in sys.argv, http_server=False)


if __name__ == "__main__":
    main()
