"""
aiohttp backend for Rove.

Routes
------
  GET  /                      → hub frontend
  GET  /api/apps              → list all installed apps
  GET  /api/running           → list running app IDs
  POST /api/launch/{id}       → launch an app  (body: {"screen": 0})
  POST /api/kill/{id}         → kill a running app
  GET  /api/settings          → current hub settings
  PUT  /api/settings          → save hub settings
  POST /api/apps/install      → install app from URL manifest
"""
import asyncio
import json
import logging
import socket
from pathlib import Path

from aiohttp import web, ClientSession

from .app_registry import load_apps
from .process_mgr import ProcessManager

log = logging.getLogger("rove.server")


def create_app(project_root: Path, process_mgr: ProcessManager) -> web.Application:
    apps_dir    = project_root / "apps"
    configs_dir = project_root / "configs"
    frontend    = project_root / "frontend"

    app = web.Application()
    app["root"]        = project_root
    app["apps_dir"]    = apps_dir
    app["configs_dir"] = configs_dir
    app["proc_mgr"]    = process_mgr

    app.router.add_get ("/api/apps",            lambda r: _get_apps(r))
    app.router.add_get ("/api/running",         lambda r: _get_running(r))
    app.router.add_post("/api/launch/{id}",     lambda r: _post_launch(r))
    app.router.add_post("/api/kill/{id}",       lambda r: _post_kill(r))
    app.router.add_get ("/api/settings",        lambda r: _get_settings(r))
    app.router.add_put ("/api/settings",        lambda r: _put_settings(r))
    app.router.add_post("/api/apps/install",    lambda r: _post_install(r))
    app.router.add_get ("/api/status",          lambda r: _get_status(r))

    app.router.add_get ("/", lambda r: web.FileResponse(frontend / "index.html"))
    app.router.add_static("/", frontend, show_index=False)

    return app


async def run_server(project_root: Path, process_mgr: ProcessManager,
                     host: str = "127.0.0.1", port: int = 3000) -> None:
    app  = create_app(project_root, process_mgr)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, host, port)
    await site.start()
    log.info("Rove server on http://%s:%d", host, port)
    await asyncio.Future()


# ── Handlers ──────────────────────────────────────────────────────────────────

async def _get_apps(request: web.Request) -> web.Response:
    apps = load_apps(request.app["apps_dir"])
    mgr  = request.app["proc_mgr"]
    for a in apps:
        a["running"] = mgr.is_running(a["id"])
    return web.json_response(apps)


async def _get_running(request: web.Request) -> web.Response:
    return web.json_response(request.app["proc_mgr"].running_ids())


async def _post_launch(request: web.Request) -> web.Response:
    app_id = request.match_info["id"]
    body   = {}
    try:
        body = await request.json()
    except Exception:
        pass
    screen = int(body.get("screen", 0))

    apps = load_apps(request.app["apps_dir"])
    app  = next((a for a in apps if a["id"] == app_id), None)
    if not app:
        raise web.HTTPNotFound(reason=f"No app with id '{app_id}'")

    mgr = request.app["proc_mgr"]
    ok  = mgr.launch(app, screen=screen)
    return web.json_response({"launched": ok, "id": app_id})


async def _post_kill(request: web.Request) -> web.Response:
    app_id = request.match_info["id"]
    ok = request.app["proc_mgr"].kill(app_id)
    return web.json_response({"killed": ok, "id": app_id})


async def _get_settings(request: web.Request) -> web.Response:
    path = request.app["configs_dir"] / "settings.json"
    if not path.exists():
        return web.json_response({})
    return web.Response(text=path.read_text(), content_type="application/json")


async def _put_settings(request: web.Request) -> web.Response:
    try:
        data = await request.json()
    except Exception:
        raise web.HTTPBadRequest(reason="Invalid JSON")
    path = request.app["configs_dir"] / "settings.json"
    path.write_text(json.dumps(data, indent=2))
    return web.json_response({"status": "ok"})


async def _get_status(request: web.Request) -> web.Response:
    return web.json_response({
        "wifi":     _check_wifi(),
        "bt":       _check_bt(),
        "internet": _check_internet(),
    })


def _check_wifi() -> bool:
    try:
        for iface in Path("/sys/class/net").iterdir():
            if iface.name.startswith(("wlan", "wlp", "wlx")):
                return (iface / "operstate").read_text().strip() == "up"
    except Exception:
        pass
    return False


def _check_bt() -> bool:
    try:
        return any(Path("/sys/class/bluetooth").iterdir())
    except Exception:
        return False


def _check_internet() -> bool:
    try:
        with socket.create_connection(("8.8.8.8", 53), timeout=1):
            return True
    except Exception:
        return False


async def _post_install(request: web.Request) -> web.Response:
    try:
        body = await request.json()
        url  = body["url"]
    except Exception:
        raise web.HTTPBadRequest(reason='Expected {"url": "..."}')

    try:
        async with ClientSession() as session:
            async with session.get(url, timeout=10) as resp:
                if not resp.ok:
                    raise web.HTTPBadGateway(reason="Failed to fetch manifest")
                manifest = await resp.json(content_type=None)
    except web.HTTPException:
        raise
    except Exception as e:
        raise web.HTTPBadGateway(reason=f"Could not fetch manifest: {e}")

    required = {"id", "name", "type"}
    if missing := required - manifest.keys():
        raise web.HTTPBadRequest(reason=f"Manifest missing fields: {missing}")

    apps_dir = request.app["apps_dir"]
    dest     = apps_dir / f"{manifest['id']}.json"
    dest.write_text(json.dumps(manifest, indent=2))
    log.info("Installed app: %s", manifest["id"])
    return web.json_response({"status": "ok", "id": manifest["id"]})
