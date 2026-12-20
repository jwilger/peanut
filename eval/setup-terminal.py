"""Run from checkout with python, tmux and node_modules. No real provider or settings."""

import http.server
import json
import os
import shlex
import subprocess as sp
import sys
import tempfile
import threading
import time
from pathlib import Path

model = "long-" + "x" * 110 + "-FINAL"
route = ["mock/" + model]
turns = []
script = [
    ("setup_inspect", {"scope": "personal"}),
    ("setup_inspect", {"scope": "project"}),
    (
        "setup_personal",
        {
            "message": "Sole model",
            "light": route,
            "standard": route,
            "strong": route,
            "low": "low",
            "medium": "medium",
            "high": "high",
            "assignments": [],
        },
    ),
    (
        "setup_project",
        {"test": "cargo test", "static": "cargo check", "tests": ["tests/**"]},
    ),
    (None, "Both drafts ready."),
    ("setup_personal", {"message": "Duplicate", "standard": route + route}),
    (None, "Duplicate revision attempted."),
    ("setup_personal", {"message": "Corrected", "standard": route}),
    (None, "Valid correction ready."),
    (None, "No, nothing was written."),
    (
        "setup_project",
        {"test": "cargo test --lib"},
    ),
    (None, "Project draft revised."),
    ("setup_project", {"restore": ["static"]}),
    (None, "Static check withdrawn."),
    ("setup_personal", {"message": "Covered", "preferences": {"subscriptions": route}}),
    (None, "Coverage only."),
]


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_POST(self):
        try:
            request = json.loads(self.rfile.read(int(self.headers["content-length"])))
        except (TypeError, ValueError):
            self.send_error(400)
            return
        messages = [msg["content"] for msg in request["messages"] if msg["role"] == "user"]
        probe = "Probe reload while reviewing" in json.dumps(messages[-1])
        if probe:
            name, result = "peanut_reload", {"action": "request"}
        else:
            name, result = script[len(turns)]
            turns.append(name)
        if name:
            assert name in [t["function"]["name"] for t in request["tools"]]
            fn = {"name": name, "arguments": json.dumps(result)}
            delta = {
                "role": "assistant",
                "tool_calls": [
                    {
                        "index": 0,
                        "type": "function",
                        "id": "call_" + str(len(turns)),
                        "function": fn,
                    }
                ],
            }
        else:
            delta = {"role": "assistant", "content": result}
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for d, finish in [(delta, None), ({}, "tool_calls" if name else "stop")]:
            chunk = {
                "id": "fixture",
                "object": "chat.completion.chunk",
                "created": 1,
                "model": model,
                "choices": [{"index": 0, "delta": d, "finish_reason": finish}],
            }
            self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
        self.wfile.write(b"data: [DONE]\n\n")


server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
repo = Path.cwd()
socket = "peanut-" + str(os.getpid())


def tm(*args):
    return sp.check_output(["tmux", "-L", socket, *args], text=True)


def send(*keys):
    tm("send-keys", *keys)
    time.sleep(0.35)


def resize(cols, rows):
    tm("resize-window", "-x", str(cols), "-y", str(rows))
    time.sleep(0.45)


def screen(*required):
    frame = ""
    for _ in range(50):
        frame = tm("capture-pane", "-p")
        if all(word in frame for word in required):
            print(
                tm("display-message", "-p", "#{window_width}x#{window_height}").strip(),
                *required,
            )
            return frame
        time.sleep(0.1)
    raise AssertionError((required, frame, turns))


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    agent = root / "agent"
    agent.mkdir()
    sp.run(["git", "init", "-q", tmp], check=True)
    (root / "Cargo.toml").write_text("[workspace]\n")
    personal = agent / "peanut.json"
    project = root / ".pi/peanut.json"
    provider = {
        "baseUrl": f"http://127.0.0.1:{server.server_port}/v1",
        "api": "openai-completions",
        "apiKey": "fixture",
        "models": [
            {
                "id": model,
                "name": model,
                "reasoning": True,
                "contextWindow": 64000,
                "maxTokens": 8192,
            }
        ],
    }
    (agent / "models.json").write_text(json.dumps({"providers": {"mock": provider}}))
    trace = root / "review-probe.jsonl"
    hook = root / "review-probe.ts"
    hook.write_text(f'''import {{ appendFileSync }} from "node:fs";
export default function(pi) {{
  function log(row) {{ appendFileSync({json.dumps(str(trace))}, JSON.stringify(row) + "\\n"); }}
  pi.on("session_start", (event, ctx) => {{
    log({{started: event.reason}});
    ctx.ui.onTerminalInput((data) => {{
      if (data !== "!") return;
      pi.sendUserMessage("Probe reload while reviewing");
      return {{consume: true}};
    }});
  }});
  pi.on("tool_result", (event) => {{
    if (event.toolName === "peanut_reload") log({{error: event.isError, content: event.content}});
  }});
}}
''')
    cmd = [
        "env",
        "-i",
        "TERM=xterm-256color",
        "LANG=C.UTF-8",
        "HOME=" + tmp,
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
        "-e",
        str(hook),
        "--model",
        route[0],
        "--tui-mode",
        sys.argv[1] if len(sys.argv) > 1 else "fullscreen",
    ]
    tm("new-session", "-d", "-x", "80", "-y", "24", "-c", tmp, shlex.join(cmd))
    try:
        screen("peanut")
        send("/peanut setup Configure both scopes", "Enter")
        screen("Both drafts ready.")
        send("Revise with a duplicate model", "Enter")
        screen("Duplicate revision attempted.")
        send("/peanut review personal", "Enter")
        screen("Correct the rejected revision")
        assert not personal.exists()
        send("Keep just one copy instead", "Enter")
        screen("Valid correction ready.")
        send("/peanut review personal", "Enter")
        screen("personal file", "Home/End", "Esc: discuss")
        send("!")
        records = []
        for _ in range(50):
            records = [json.loads(line) for line in trace.read_text().splitlines()]
            if len(records) > 1:
                break
            time.sleep(0.1)
        assert len(records) == 2 and records[0] == {"started": "startup"}, records
        assert records[1]["error"] and "Use /peanut done" in json.dumps(records[1]), records
        screen("personal file", "Home/End", "Esc: discuss")
        assert not personal.exists() and not project.exists()
        print("PASS: model reload request refused inside the open setup review; no reload or write")
        send("Down")
        screen("file  2-")
        send("Up")
        screen("file  1-")
        send("PageDown")
        screen("file  21-")
        send("PageUp")
        screen("file  1-")
        resize(44, 10)
        send("End")
        screen("personal file", "}", "Esc: discuss")
        send("Home")
        screen("file  1-", "Home/End")
        send("d")
        screen("personal diff", "+ {")
        send("End")
        screen("+ }", "Esc: discuss")
        send("r")
        screen("Enter / Esc: No", "Y: Yes")
        resize(32, 6)
        screen("Resize")
        send("y")
        assert not personal.exists()
        resize(64, 16)
        send("Escape")
        send("Did that save?", "Enter")
        screen("No, nothing was written.")
        send("/peanut review personal", "Enter")
        send("End")
        screen("FINAL", "Esc: discuss")
        send("r")
        screen("Enter / Esc: No", "Y: Yes")
        send("Enter")
        assert not personal.exists()
        send("/peanut review personal", "Enter")
        send("r")
        screen("Enter / Esc: No", "Y: Yes")
        send("y")
        assert json.loads(personal.read_text())["capability"]["strong"] == route
        assert not project.exists()
        saved = personal.read_bytes()
        send("Revise test to cargo test --lib", "Enter")
        screen("Project draft revised.")
        resize(150, 72)
        send("/peanut review project", "Enter")
        for key, title, action in [
            (None, "project file", "Esc: discuss"),
            ("d", "project diff", "Esc: discuss"),
            ("r", "Write reviewed project settings?", "Y: Yes"),
        ]:
            if key:
                send(key)
            required = () if key == "r" else ("cargo test --lib", "cargo check")
            frame = screen(title, action, *required).splitlines()
            assert title in frame[0] and action in frame[-1], frame
            assert not any(line.strip() for line in frame[len(frame) // 2 : -2]), frame
        send("Escape")
        screen("Nothing written.")
        assert not project.exists()
        resize(64, 16)
        send("Keep tests and paths, leave static unconfigured", "Enter")
        screen("Static check withdrawn.")
        send("/peanut review project", "Enter")
        screen("cargo test --lib", "Esc: discuss")
        send("r")
        screen("Enter / Esc: No", "Y: Yes")
        send("y")
        assert json.loads(project.read_text()) == {
            "checks": {"test": "cargo test --lib"},
            "paths": {"tests": ["tests/**"]},
        }
        assert personal.read_bytes() == saved
        saved_project = project.read_bytes()
        send("Change only subscription coverage", "Enter")
        screen("Coverage only.")
        send("/peanut review personal", "Enter")
        screen("personal file", "Esc: discuss")
        send("End")
        coverage = screen('"subscriptions": [', "Esc: discuss")
        assert route[0] in coverage.replace("\n", "")
        send("r")
        screen("Enter / Esc: No", "Y: Yes")
        send("y")
        assert json.loads(personal.read_text()) == {**json.loads(saved), "subscriptions": route}
        assert project.read_bytes() == saved_project
        send("/peanut done", "Enter")
        assert [json.loads(line) for line in trace.read_text().splitlines()] == records
        assert len(turns) == len(script)
        print(
            "PASS: first setup, no-write defaults, discussion, revision, independent exact saves"
        )
    finally:
        tm("kill-server")
        server.shutdown()
