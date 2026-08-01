"""
Launches and tracks app processes.
Web apps open in a new pywebview window.
Native apps are spawned as subprocesses.
"""
import logging
import subprocess
import threading
from typing import Optional

log = logging.getLogger("process_mgr")


class ProcessManager:
    def __init__(self, on_exit=None):
        self._procs: dict[str, subprocess.Popen] = {}
        self._on_exit = on_exit  # optional callback(app_id) when a process dies

    def launch(self, app: dict, screen: int = 0) -> bool:
        app_id = app["id"]
        if self.is_running(app_id):
            log.info("App %s already running", app_id)
            return False

        if app["type"] == "native":
            cmd = app.get("launch_command")
            if not cmd:
                log.error("App %s has no launch_command", app_id)
                return False
            try:
                env = self._screen_env(screen)
                proc = subprocess.Popen(
                    cmd, shell=True, env=env,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                )
                self._procs[app_id] = proc
                self._watch(app_id, proc)
                log.info("Launched native app %s (pid %d)", app_id, proc.pid)
                return True
            except Exception as e:
                log.error("Failed to launch %s: %s", app_id, e)
                return False

        # Web apps are opened by the frontend via window.rove.open_url —
        # we just mark them as "running" so the UI reflects the state.
        self._procs[app_id] = None
        log.info("Opened web app %s", app_id)
        return True

    def kill(self, app_id: str) -> bool:
        proc = self._procs.get(app_id)
        if proc is None and app_id not in self._procs:
            return False
        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=3)
            except Exception:
                proc.kill()
        del self._procs[app_id]
        log.info("Killed app %s", app_id)
        return True

    def is_running(self, app_id: str) -> bool:
        if app_id not in self._procs:
            return False
        proc = self._procs[app_id]
        if proc is None:
            return True  # web app — tracked without a process
        if proc.poll() is not None:
            del self._procs[app_id]
            return False
        return True

    def running_ids(self) -> list[str]:
        return [aid for aid in list(self._procs) if self.is_running(aid)]

    def _watch(self, app_id: str, proc: subprocess.Popen):
        def _wait():
            proc.wait()
            self._procs.pop(app_id, None)
            log.info("App %s exited", app_id)
            if self._on_exit:
                self._on_exit(app_id)
        threading.Thread(target=_wait, daemon=True).start()

    @staticmethod
    def _screen_env(screen: int) -> Optional[dict]:
        import os
        env = os.environ.copy()
        env["DISPLAY"] = f":0.{screen}"
        return env
