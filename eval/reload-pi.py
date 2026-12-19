"""Probe native in-session reload with two disposable local Peanut snapshots.

Uses pi RPC and scripted loopback completions. Run from the checkout root.
Pass the path to a local pi-goal-x extension entry to probe goal continuity.
"""

import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from typing import ClassVar

ROOT = Path.cwd()
TOOL = "peanut_reload"
OBJECTIVE = "Continue the synthetic reload receipt assignment."
GOAL = Path(sys.argv[1]).resolve(strict=True) if len(sys.argv) == 2 else None


class Provider(http.server.BaseHTTPRequestHandler):
    calls: ClassVar[list[str]] = []

    def log_message(self, format, *args):
        pass

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        except (TypeError, ValueError):
            self.send_error(400)
            return
        user_text = [
            part.get("text", "")
            for msg in body["messages"]
            if msg["role"] == "user"
            for part in (
                [{"text": msg["content"]}]
                if isinstance(msg["content"], str)
                else msg["content"]
            )
        ]
        command = next(
            (
                s
                for s in reversed(user_text)
                if s.startswith(
                    (
                        "Probe ",
                        "Peanut setup:",
                        "Create fixture goal",
                        "<pi_goal_continuation ",
                    )
                )
            ),
            "",
        )
        self.calls.append(command)
        if not command or len(self.calls) > 24:
            self.send_error(400, "Unexpected fixture turn")
            return
        if GOAL is not None and command.startswith("Create fixture goal"):
            name, args = "create_goal", {"objective": OBJECTIVE}
        elif GOAL is not None and command.startswith("<pi_goal_continuation "):
            assert any(
                "Fixture runtime snapshot-b" in json.dumps(msg["content"])
                for msg in body["messages"]
                if msg["role"] in ("system", "developer")
            ), "Goal continuation did not use snapshot B"
            answers = [msg for msg in body["messages"] if msg["role"] == "tool"]
            if answers and OBJECTIVE in json.dumps(answers[-1]):
                name, args = (
                    "update_goal",
                    {"status": "paused", "reason": "Fixture continuation observed"},
                )
            else:
                name, args = "get_goal", {"section": "objective"}
        else:
            name, args = (
                TOOL,
                {
                    "action": "request"
                    if command.startswith("Peanut setup:")
                    else command.split()[1]
                },
            )
        setup = command.startswith("Peanut setup:")
        assert GOAL is not None or setup or command.startswith("Probe "), command
        tools = [item["function"]["name"] for item in body.get("tools", [])]
        assert len(set(tools)) == len(tools), tools
        assert ("conclude" in tools) == ("role" in command), tools
        assert ("setup_inspect" in tools) == setup, tools
        if name not in tools:
            delta = {"content": "Reload tool unavailable."}
        else:
            delta = {
                "tool_calls": [
                    {
                        "index": 0,
                        "type": "function",
                        "id": f"call_probe_{len(self.calls)}",
                        "function": {
                            "name": name,
                            "arguments": json.dumps(args),
                        },
                    }
                ]
            }
        base = {
            "id": "fixture",
            "object": "chat.completion.chunk",
            "model": "simulation",
            "created": 1,
        }
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for part in [dict(delta, role="assistant"), None]:
            choice = {
                "index": 0,
                "delta": part or {},
                "finish_reason": None
                if part
                else ("tool_calls" if name in tools else "stop"),
            }
            self.wfile.write(
                f"data: {json.dumps(dict(base, choices=[choice]))}\n\n".encode()
            )
        self.wfile.write(b"data: [DONE]\n\n")


class Rpc:
    def __init__(self, process):
        self.process = process
        self.request_id = 0

    def send(self, event):
        self.process.stdin.write(json.dumps(event) + "\n")
        self.process.stdin.flush()

    def until(self, predicate, decide=None):
        events = []
        for line in self.process.stdout:
            try:
                event = json.loads(line)
            except ValueError as exc:
                raise AssertionError(f"Invalid RPC event: {line!r}") from exc
            events.append(event)
            assert event["type"] != "extension_error", event
            if event.get("method") == "select":
                assert decide is not None, event
                value = decide(event)
                if value is not None:
                    self.send(
                        {
                            "type": "extension_ui_response",
                            "id": event["id"],
                            "value": value,
                        }
                    )
            if predicate(event):
                return events
        raise AssertionError((events, self.process.stderr.read()))

    def request(self, kind, **fields):
        self.request_id += 1
        rid = str(self.request_id)
        self.send(dict(fields, id=rid, type=kind))
        outcome = self.until(lambda e: e["type"] == "response" and e.get("id") == rid)[
            -1
        ]
        assert outcome["success"], outcome
        return outcome.get("data")

    def prompt(self, message):
        self.request("prompt", message=message)
        return self.until(lambda e: e["type"] == "agent_settled")


def text(events):
    return json.dumps(events)


def notice(rpc, phrase, decide=None):
    return rpc.until(
        lambda e: e.get("method") == "notify" and phrase in e.get("message", ""), decide
    )


def pick(target, yes):
    def decide(event):
        assert str(target) in event["title"], event
        assert len(event["options"]) == 2 and event["options"][0].startswith("No"), (
            event
        )
        return event["options"][int(yes)]

    return decide


def goal_continuity(rpc, b, select):
    before = rpc.request("get_state")
    created = rpc.prompt("Create fixture goal for the synthetic assignment")
    receipt = goal_result(created, "create_goal")
    goal_id = receipt["id"]
    assert receipt["status"] == "active", receipt
    select(b)
    request = rpc.prompt("Probe request active goal")
    assert "Reload approval requested after settlement" in text(request), request
    assert Provider.calls == [
        "Create fixture goal for the synthetic assignment",
        "Probe request active goal",
    ], Provider.calls
    notice(rpc, "Reloading pi.", pick(b, True))
    notice(rpc, "fixture snapshot-b reload")
    resumed = rpc.until(lambda e: e["type"] == "agent_settled")
    observed = goal_result(resumed, "get_goal")
    assert observed["id"] == goal_id and observed["status"] == "active", observed
    assert OBJECTIVE in text(resumed)
    assert goal_result(resumed, "update_goal")["status"] == "paused", resumed
    assert len(Provider.calls) == 4 and all(
        f'goal_id="{goal_id}"' in call for call in Provider.calls[2:]
    ), Provider.calls
    after = rpc.request("get_state")
    assert after["sessionId"] == before["sessionId"]
    assert str(b) in text(rpc.prompt("Probe status new snapshot"))
    print(
        json.dumps(
            {
                "result": "pass",
                "before": {
                    "sessionId": before["sessionId"],
                    "goalId": goal_id,
                    "status": receipt["status"],
                    "snapshot": "A",
                },
                "firstAutomaticTurn": {
                    "sessionId": after["sessionId"],
                    "goalId": observed["id"],
                    "status": observed["status"],
                    "snapshot": "B",
                    "checkpoint": Provider.calls[2],
                    "objective": OBJECTIVE,
                },
                "scriptedRequests": len(Provider.calls),
            },
            sort_keys=True,
        )
    )


def goal_result(events, name):
    for event in events:
        if event["type"] == "tool_execution_end" and event.get("toolName") == name:
            assert not event["isError"], event
            return event["result"]["details"]["goal"]
    raise AssertionError((name, text(events)[-3000:]))


with (
    tempfile.TemporaryDirectory() as tmp,
    http.server.HTTPServer(("127.0.0.1", 0), Provider) as server,
):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = Path(tmp)
    home, agent, work = (root / d for d in ("home", "agent", "work"))
    for folder in (home, agent, work):
        folder.mkdir()
    for name in ("snapshot-a", "snapshot-b"):
        folder = root / name
        folder.mkdir()
        for entry in (
            "index.ts",
            "package.json",
            "src",
            "agents",
            "knowledge",
            "vendor",
        ):
            if (ROOT / entry).is_dir():
                shutil.copytree(ROOT / entry, folder / entry)
            else:
                shutil.copy2(ROOT / entry, folder / entry)
        # Unique loaded code marker, not a lookup of the currently pointed-to file.
        entry = folder / "index.ts"
        entry.write_text(
            entry.read_text().replace(
                "  return register(pi, getAgentDir());",
                f'  pi.on("session_start", (e, ctx) => ctx.ui.notify("fixture {name} " + e.reason));\n'
                f'  pi.on("before_agent_start", (e) => ({{ systemPrompt: e.systemPrompt + "\\nFixture runtime {name}" }}));\n'
                "  return register(pi, getAgentDir());",
            )
        )
    (root / "node_modules").symlink_to(ROOT / "node_modules", target_is_directory=True)
    alias, a, b = (root / d for d in ("selected", "snapshot-a", "snapshot-b"))

    def select(path):
        replacement = root / "next"
        replacement.symlink_to(path, target_is_directory=True)
        replacement.replace(alias)

    select(a)
    settings = agent / "settings.json"
    settings.write_text(json.dumps({"enableAnalytics": False}))
    model = {
        "id": "simulation",
        "name": "Scripted provider",
        "contextWindow": 64000,
        "maxTokens": 8192,
    }
    provider = {
        "baseUrl": f"http://127.0.0.1:{server.server_port}/v1",
        "api": "openai-completions",
        "apiKey": "fixture",
        "models": [model, dict(model, id="role-model")],
    }
    (agent / "models.json").write_text(json.dumps({"providers": {"fixture": provider}}))
    sentinel = root / "sentinel.ts"
    sentinel.write_text("""export default function(pi) {
      pi.registerCommand("fixture-sentinel", {description: "Unrelated command", async handler(_, ctx) {ctx.ui.notify("sentinel intact");}});
      pi.on("session_shutdown", async (event, ctx) => {
        if (event.reason === "reload" || event.reason === "new") {
          await ctx.ui.input("Fixture: finish shutdown " + event.reason);
        }
      });
      pi.on("session_start", async (event, ctx) => {
        if (event.reason === "reload") await ctx.ui.input("Fixture: finish startup");
      });
      pi.on("model_select", async (event, ctx) => {
        if (event.model.id === "role-model") await ctx.ui.input("Fixture: finish model switch");
      });
    }\n""")
    if GOAL is not None:
        # Keep the running goal quiet until the approval and native reload. The
        # fixture never sends a continuation; the goal extension does that.
        sentinel.write_text("""export default function(pi) {
          pi.on("before_agent_start", (event) => {
            if (event.prompt?.startsWith("Create fixture goal")) {
              pi.events.emit("pi-goal:busy", {source: "reload-fixture", count: 1});
            }
          });
        }\n""")
    subprocess.run(["git", "init", "-q", str(work)], check=True)
    process = subprocess.Popen(
        [
            str(ROOT / "node_modules/.bin/pi"),
            "--mode",
            "rpc",
            "--no-session",
            "--offline",
            "--no-extensions",
            "--no-skills",
            "--no-mcp",
            "--no-context-files",
            "--approve",
            *(["-e", str(GOAL)] if GOAL else []),
            "-e",
            str(sentinel),
            "-e",
            str(alias),
            "--model",
            "fixture/simulation",
        ],
        cwd=work,
        env={
            "HOME": str(home),
            "PI_CODING_AGENT_DIR": str(agent),
            "PATH": os.environ["PATH"],
            "LANG": "C.UTF-8",
        },
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        rpc = Rpc(process)
        if GOAL is not None:
            goal_continuity(rpc, b, select)
            sys.exit(0)
        before = rpc.request("get_state")
        commands = rpc.request("get_commands")["commands"]
        assert sum(c["name"] == "peanut" for c in commands) == 1, commands
        status = text(rpc.prompt("Probe status initial"))
        assert str(a) in status, (
            f"Initial snapshot status unavailable: {status[-1400:]}"
        )
        entries = rpc.request("get_entries")["entries"]
        select(b)
        assert str(a) in text(rpc.prompt("Probe status before reload"))
        rpc.request("prompt", message="/peanut-reload-apply")
        assert "peanut done" in text(rpc.prompt("/peanut setup Probe"))
        rpc.request("prompt", message="/peanut done")

        rpc.request("prompt", message="/peanut report start")
        assert "report end" in text(rpc.prompt("Probe request accounting"))
        rpc.request("prompt", message="/peanut report end")
        rpc.request("prompt", message="/role facilitator")
        assert "/role off" in text(rpc.prompt("Probe request role"))
        rpc.request("prompt", message="/role off")

        rpc.prompt("Probe request denied")
        notice(rpc, "Reload cancelled", pick(b, False))
        assert str(a) in text(rpc.prompt("Probe status after denial"))

        rpc.prompt("Probe request stale")

        def stale(event):
            answer = pick(b, True)(event)
            select(a)
            return answer

        notice(rpc, "selection changed", stale)
        select(b)
        rpc.prompt("Probe request concurrent")

        def concurrent(event):
            answer = pick(b, False)(event)
            events = rpc.prompt("Probe request duplicate")
            assert "already pending" in text(events), text(events)[-3000:]
            return answer

        notice(rpc, "Reload cancelled", concurrent)
        rpc.prompt("Probe request manual")

        manual_inputs = []

        def manual(event):
            answer = pick(b, True)(event)
            rpc.send(
                {"id": "manual", "type": "prompt", "message": "/peanut manual project"}
            )
            input_event = rpc.until(lambda e: e.get("method") == "input")[-1]
            manual_inputs.append(input_event["id"])
            return answer

        decision = rpc.until(
            lambda e: (
                e.get("method") == "notify"
                and e.get("message", "").startswith(
                    ("Reload cancelled:", "Reloading pi.")
                )
            ),
            manual,
        )[-1]
        assert "Finish manual setup" in decision["message"], decision
        rpc.send(
            {"type": "extension_ui_response", "id": manual_inputs[0], "cancelled": True}
        )
        response = rpc.until(
            lambda e: e.get("id") == "manual" and e["type"] == "response"
        )[-1]
        assert response["success"], response
        (agent / "peanut.json").write_text(
            json.dumps({"capability": {"strong": ["fixture/role-model"]}})
        )
        rpc.prompt("Probe request switching")
        model_inputs = []

        def switching(event):
            answer = pick(b, True)(event)
            rpc.send({"id": "switch", "type": "prompt", "message": "/role facilitator"})
            model_input = rpc.until(lambda e: e.get("method") == "input")[-1]
            assert "finish model switch" in model_input["title"], model_input
            model_inputs.append(model_input["id"])
            assert rpc.request("get_state")["model"]["id"] == "role-model"
            return answer

        decision = rpc.until(
            lambda e: (
                e.get("method") == "notify"
                and e.get("message", "").startswith(
                    ("Reload cancelled:", "Reloading pi.")
                )
            ),
            switching,
        )[-1]
        assert "Finish switching roles" in decision["message"], decision
        rpc.send(
            {"type": "extension_ui_response", "id": model_inputs[0], "cancelled": True}
        )
        response = rpc.until(
            lambda e: e.get("id") == "switch" and e["type"] == "response"
        )[-1]
        assert response["success"], response
        rpc.request("prompt", message="/role off")
        assert rpc.request("get_state")["model"] == before["model"]
        rpc.prompt("Probe request approved")
        notice(rpc, "Reloading pi.", pick(b, True))
        shutdown = rpc.until(lambda e: e.get("method") == "input")[-1]
        assert shutdown["title"] == "Fixture: finish shutdown reload"
        rpc.send({"id": "late", "type": "prompt", "message": "/peanut report start"})
        late = rpc.until(lambda e: e.get("id") == "late" and e["type"] == "response")
        assert "Reload in progress" in text(late), text(late)[-1000:]
        assert (
            rpc.request("prompt", message="Probe status during reload")["disposition"]
            == "handled"
        )
        rpc.send(
            {"type": "extension_ui_response", "id": shutdown["id"], "cancelled": True}
        )
        startup = rpc.until(lambda e: e.get("method") == "input")[-1]
        assert startup["title"] == "Fixture: finish startup"
        rpc.send({"id": "startup", "type": "prompt", "message": "/peanut report start"})
        late = rpc.until(lambda e: e.get("id") == "startup" and e["type"] == "response")
        assert "Reload in progress" in text(late), text(late)[-1000:]
        assert (
            rpc.request("prompt", message="Probe status during startup")["disposition"]
            == "handled"
        )
        rpc.send(
            {"type": "extension_ui_response", "id": startup["id"], "cancelled": True}
        )
        notice(rpc, "fixture snapshot-b reload")
        assert str(b) in text(rpc.prompt("Probe status after reload"))
        after = rpc.request("get_state")
        assert after["sessionId"] == before["sessionId"]
        assert (
            after["model"] == before["model"]
            and after["thinkingLevel"] == before["thinkingLevel"]
        )
        assert rpc.request("get_entries")["entries"][: len(entries)] == entries
        assert rpc.request("get_commands")["commands"] == commands
        rpc.send({"id": "sentinel", "type": "prompt", "message": "/fixture-sentinel"})
        events = rpc.until(
            lambda e: e.get("id") == "sentinel" and e["type"] == "response"
        )
        assert events[-1]["success"] and events[-1]["data"]["disposition"] == "handled"
        assert "sentinel intact" in text(events)
        select(a)
        rpc.prompt("Probe request rollback")
        notice(rpc, "Reloading pi.", pick(a, True))
        shutdown = rpc.until(lambda e: e.get("method") == "input")[-1]
        rpc.send(
            {"type": "extension_ui_response", "id": shutdown["id"], "cancelled": True}
        )
        startup = rpc.until(lambda e: e.get("method") == "input")[-1]
        assert startup["title"] == "Fixture: finish startup"
        rpc.send(
            {"type": "extension_ui_response", "id": startup["id"], "cancelled": True}
        )
        notice(rpc, "fixture snapshot-a reload")
        assert str(a) in text(rpc.prompt("Probe status after rollback"))
        assert rpc.request("get_state")["sessionId"] == before["sessionId"]
        select(b)
        rpc.prompt("Probe request outgoing")
        dialog = rpc.until(lambda e: e.get("method") == "select", lambda e: None)[-1]
        rpc.send({"id": "new", "type": "new_session"})
        shutdown = rpc.until(lambda e: e.get("method") == "input")[-1]
        assert shutdown["title"] == "Fixture: finish shutdown new"
        rpc.send(
            {
                "type": "extension_ui_response",
                "id": dialog["id"],
                "value": dialog["options"][1],
            }
        )
        rpc.send(
            {"type": "extension_ui_response", "id": shutdown["id"], "cancelled": True}
        )
        replacement = rpc.until(
            lambda e: e.get("id") == "new" and e["type"] == "response"
        )
        assert "Reloading pi." not in text(replacement), replacement
        assert replacement[-1]["success"] and not replacement[-1]["data"]["cancelled"]
        assert rpc.request("get_state")["sessionId"] != before["sessionId"]
        assert len(Provider.calls) == 17, Provider.calls
        assert json.loads(settings.read_text()) == {"enableAnalytics": False}
        print(
            "Same session: A → denied/stale/busy refusals → approved B → approved rollback to A. Next-turn status, unique tools, intact history/model/settings/sentinel; 17 scripted requests including revocation on session replacement."
        )
    finally:
        process.terminate()
        process.wait(timeout=10)
        server.shutdown()
