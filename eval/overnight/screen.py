"""Drive actual pi; capture observations, never infer layout from RPC."""

import json
import os
import pathlib
import shlex
import subprocess as sp
import tempfile
import time


def capture(repo, command):
    with tempfile.TemporaryDirectory(prefix="screen-") as name:
        root = pathlib.Path(name)
        agent = root / "agent"
        agent.mkdir()
        sp.run(["git", "init", "-q", root], check=True)
        (root / "test").mkdir()
        (root / "package.json").write_text(
            json.dumps({"scripts": {"test": "true", "check": "true"}})
        )
        (root / ".pi").mkdir()
        target = root / ".pi/peanut.json"
        before = json.dumps(
            {
                "paths": {
                    "tests": ["test/" + str(i) + "/**" for i in range(60)]
                    + ["end-marker" + "x" * 120 + "FINAL"]
                }
            },
            indent=2,
        )
        target.write_text(before)
        (agent / "models.json").write_text(
            json.dumps(
                {
                    "providers": {
                        "mock": {
                            "baseUrl": "http://127.0.0.1:1/v1",
                            "api": "openai-completions",
                            "apiKey": "fixture",
                            "models": [
                                {
                                    "id": "fixture",
                                    "name": "fixture",
                                    "reasoning": True,
                                    "contextWindow": 64000,
                                    "maxTokens": 8192,
                                }
                            ],
                        }
                    }
                }
            )
        )

        def tm(*args):
            return sp.check_output(
                ["tmux", "-S", name + "/sock", *args], text=True, timeout=8
            )

        def send(*keys):
            tm("send-keys", *keys)
            time.sleep(0.55)

        def pane():
            return tm("capture-pane", "-p").replace(name, "<temp>")

        cmd = [
            "env",
            "-i",
            "TERM=xterm-256color",
            "LANG=C.UTF-8",
            "HOME=" + name,
            "PI_CODING_AGENT_DIR=" + str(agent),
            "PATH=" + os.environ["PATH"],
            str(repo / "node_modules/.bin/pi"),
            "--offline",
            "--no-session",
            "--no-mcp",
            "--no-extensions",
            "--no-skills",
            "--no-context-files",
            "-e",
            str(repo),
            "--model",
            "mock/fixture",
            "--tui-mode",
            "fullscreen",
        ]
        tm("new-session", "-d", "-x", "64", "-y", "16", "-c", name, shlex.join(cmd))
        try:
            time.sleep(2.5)
            send("Enter")
            send("/peanut " + command, "Enter")
            time.sleep(0.8)
            first = pane()
            assert "project file" in first or "Write project settings?" in first, first
            send("End")
            last = pane()
            if "R: review write" in last:
                send("r")
            confirm = pane()
            send("Enter")
            return {
                "initial": first,
                "End": last,
                "before Enter": confirm,
                "bytes changed": target.read_text() != before,
            }
        finally:
            tm("kill-server")
