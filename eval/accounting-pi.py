"""Exercise bounded accounting through actual pi and its child pi, without inference.

Run from Peanut with node_modules, python, and git. Uses a loopback provider only.
"""

import http.server
import json
import os
import shlex
import subprocess
import tempfile
import threading
from pathlib import Path

repo = Path.cwd()
pi = repo / "node_modules/.bin/pi"
script = [
    (None, "Unrelated before.", (101, 0, 1)),
    (
        "dispatch",
        {
            "role": "investigator",
            "objective": "Read fixture",
            "boundary": "fixture.txt only",
            "result": "Cited evidence",
        },
        (10, 2, 3),
    ),
    (
        "finish",
        {
            "status": "done",
            "summary": "Evidence: fixture.txt:1 observed. Unverified: context.",
        },
        (11, 1, 4),
    ),
    (
        "finish",
        {
            "status": "done",
            "summary": "1 FAIL fixture.txt:1 Missing detail.\n2 PASS fixture.txt:1 Limitation.\n3 PASS fixture.txt:1 Agreed purpose.",
        },
        (12, 0, 4),
    ),
    (
        "finish",
        {
            "status": "done",
            "summary": "Evidence: fixture.txt:1 observed. Unverified: no other file inspected.",
        },
        (13, 0, 4),
    ),
    (
        "finish",
        {
            "status": "done",
            "summary": "1 PASS fixture.txt:1 Evidence.\n2 PASS fixture.txt:1 Limitation.\n3 PASS fixture.txt:1 Agreed purpose.",
        },
        None,
    ),
    (None, "Investigation returned.", (14, 3, 5)),
    (None, "Unrelated after.", (201, 0, 1)),
]
requests = []


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        except (TypeError, ValueError):
            self.send_error(400)
            return
        name, value, usage = script[len(requests)]
        requests.append(name)
        if name:
            assert name in [item["function"]["name"] for item in body["tools"]]
            delta = {
                "role": "assistant",
                "tool_calls": [
                    {
                        "index": 0,
                        "type": "function",
                        "id": f"call_{len(requests)}",
                        "function": {"name": name, "arguments": json.dumps(value)},
                    }
                ],
            }
        else:
            delta = {"role": "assistant", "content": value}
        base = {
            "id": f"fixture_{len(requests)}",
            "object": "chat.completion.chunk",
            "created": 1,
            "model": "simulation",
        }
        chunks: list[dict[str, object]] = [
            dict(base, choices=[{"index": 0, "delta": delta, "finish_reason": None}]),
            dict(
                base,
                choices=[
                    {
                        "index": 0,
                        "delta": {},
                        "finish_reason": "tool_calls" if name else "stop",
                    }
                ],
            ),
        ]
        if usage:
            prompt, cache, output = usage
            chunks.append(
                dict(
                    base,
                    choices=[],
                    usage={
                        "prompt_tokens": prompt,
                        "completion_tokens": output,
                        "total_tokens": prompt + output,
                        "prompt_tokens_details": {"cached_tokens": cache},
                    },
                )
            )
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for chunk in chunks:
            self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
        self.wfile.write(b"data: [DONE]\n\n")


class Client:
    def __init__(self, proc):
        self.proc = proc
        self.number = 0

    def request(self, kind, *, settles=False, **fields):
        self.number += 1
        rid = str(self.number)
        self.proc.stdin.write(json.dumps({"id": rid, "type": kind, **fields}) + "\n")
        self.proc.stdin.flush()
        events = []
        for line in self.proc.stdout:
            try:
                event = json.loads(line)
            except ValueError as exc:
                raise AssertionError(f"Invalid RPC event for request {rid}") from exc
            events.append(event)
            if event.get("id") == rid and event["type"] == "response":
                assert event["success"], events
                if not settles:
                    return event.get("data"), events
            if settles and event["type"] == "agent_settled":
                return None, events
        raise AssertionError((rid, fields, events, self.proc.stderr.read()))

    def prompt(self, message, settles=False):
        _, events = self.request("prompt", message=message, settles=settles)
        return events


def notice(events):
    return "\n".join(
        event["message"]
        for event in events
        if event["type"] == "extension_ui_request" and event.get("method") == "notify"
    )


with (
    http.server.HTTPServer(("127.0.0.1", 0), Provider) as server,
    tempfile.TemporaryDirectory() as tmp,
):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = Path(tmp)
    agent = root / "agent"
    agent.mkdir()
    subprocess.run(["git", "init", "-q", tmp], check=True)
    (root / "fixture.txt").write_text("Fixture evidence\n")
    model = {
        "id": "simulation",
        "name": "Scripted provider",
        "contextWindow": 64000,
        "maxTokens": 8192,
        "cost": {"input": 100, "cacheRead": 50, "cacheWrite": 0, "output": 200},
    }
    provider = {
        "baseUrl": f"http://127.0.0.1:{server.server_port}/v1",
        "api": "openai-completions",
        "apiKey": "fixture",
        "models": [model],
    }
    (agent / "models.json").write_text(json.dumps({"providers": {"fixture": provider}}))
    # A child-only fixture emits a native extra Usage entry with zero catalog price.
    # It runs once per launch so the token subtotal should include four copies.
    extras = root / "extras.ts"
    extras.write_text(
        'export default function(pi) {\n  pi.on("before_agent_start", () => {\n    pi.appendUsage({kind:"fixture-nested", provider:"fixture", model:"unpriced", usage:{input:2,output:1,cacheRead:1,cacheWrite:0,totalTokens:4,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}});\n  });\n}\n'
    )
    child_pi = root / "pi"
    child_pi.write_text(
        f'#!/bin/sh\nexec {shlex.quote(str(pi))} -e {shlex.quote(str(extras))} "$@"\n'
    )
    child_pi.chmod(0o700)
    proc = subprocess.Popen(
        [
            str(pi),
            "--mode",
            "rpc",
            "--no-session",
            "--offline",
            "--no-extensions",
            "--no-skills",
            "--no-mcp",
            "--no-context-files",
            "-e",
            str(repo),
            "--model",
            "fixture/simulation",
        ],
        cwd=root,
        env={
            "HOME": tmp,
            "PI_CODING_AGENT_DIR": str(agent),
            "PATH": f"{tmp}:{os.environ['PATH']}",
            "LANG": "C.UTF-8",
        },
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        client = Client(proc)
        client.prompt("Before interval", settles=True)
        assert "started" in notice(client.prompt("/peanut report start"))
        work = client.prompt("Investigate fixture.txt, using dispatch.", settles=True)
        assert any(
            e.get("toolName") == "dispatch" and e.get("isError") is False for e in work
        ), work
        report = notice(client.prompt("/peanut report end"))
        assert (
            "Coordinator: 32 tokens (19 input, 5 cache read, 0 cache write, 8 output)"
            in report
        ), report
        assert "Nested investigator: 40 tokens" in report, report
        assert "Nested verifier: 24 tokens" in report, report
        assert (
            "Total: 96 tokens (62 input, 10 cache read, 0 cache write, 24 output)"
            in report
        ), report
        assert "1 missing token reading(s)" in report, report
        assert "price unknown for 5 reading(s)" in report, report
        assert "dispatch investigator: done" in report, report
        assert (
            "Verification: rejected" in report and "Verification: accepted" in report
        ), report
        assert report.count("  investigator fixture/simulation") == 2, report
        assert report.count("  verifier fixture/simulation") == 2, report
        stats, _ = client.request("get_session_stats")
        assert stats is not None and stats["tokens"]["total"] == 134, stats
        client.prompt("After interval", settles=True)
        assert notice(client.prompt("/peanut report")) == report
        assert "investigator" in notice(client.prompt("/peanut report history"))
        assert requests == [name for name, _, _ in script], requests
        print(report)
        print(
            f"Native parent session: {stats['tokens']['total']} tokens before the trailing unrelated turn."
        )
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        server.shutdown()
