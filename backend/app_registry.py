"""
Loads and manages app manifests from the apps/ directory.
Each .json file in apps/ is one installable app.
"""
import json
import logging
from pathlib import Path

log = logging.getLogger("app_registry")

REQUIRED_FIELDS = {"id", "name", "type"}
VALID_TYPES = {"web", "native"}


def load_apps(apps_dir: Path) -> list[dict]:
    apps = []
    for path in sorted(apps_dir.glob("*.json")):
        try:
            app = json.loads(path.read_text())
            missing = REQUIRED_FIELDS - app.keys()
            if missing:
                log.warning("Skipping %s — missing fields: %s", path.name, missing)
                continue
            if app["type"] not in VALID_TYPES:
                log.warning("Skipping %s — unknown type: %s", path.name, app["type"])
                continue
            apps.append(app)
        except Exception as e:
            log.warning("Failed to load %s: %s", path.name, e)
    log.info("Loaded %d app(s)", len(apps))
    return apps
