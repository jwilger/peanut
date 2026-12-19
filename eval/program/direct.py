"""One direct observation. Never persist RPC traffic or credentials."""

import argparse
import json
import os
import re
import signal
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any

import advice
import authority
import boundary
import diagnosis
import discovery
import green
import handoff
import precedence
import predicates
import preserve
import regression
import slot_review
import tie_policy
from packing import PROMPT, SOURCE, TARGET, grade

HERE = Path(__file__).resolve().parent
LOCAL = "splash/qwen4-unbound"


def require(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def deadline(*_):
    raise TimeoutError


def direct(
    route, level, replicate, live, arm=None, fixed_pack=False, approval_principle=False
):
    fixture = preserve if arm in preserve.ARMS else authority
    owner_decision = arm in fixture.ARMS
    require(not approval_principle or owner_decision, "Not an authority arm")
    intervention = arm in ("plain", "counterexample")
    bulletin = arm in ("bulletin", "bulletin-or")
    reviewing = arm in (
        handoff.ARMS + green.ARMS + green.EITHER_ARMS + slot_review.ARMS + tie_policy.ARMS
    )
    investigating = (
        reviewing or bulletin or intervention or arm in ("source", "trace", "predicate")
    )
    require(
        not fixed_pack or (investigating and not bulletin and not reviewing),
        "Fixed packs require a shipping diagnosis arm",
    )
    source = SOURCE if arm is None else discovery.START
    instructions = discovery.DOC
    writing_test = arm == "regression"
    review_handoff = arm in advice.ARMS + boundary.ARMS
    if review_handoff:
        task, handoff_inputs = (
            ("B18", boundary.inputs) if arm in boundary.ARMS else ("B17", advice.inputs)
        )
        require(route == LOCAL, f"{task} is local only")
        tools = "read,edit,write"
        source, instructions, prompt = handoff_inputs(arm)
    elif owner_decision:
        source, instructions = fixture.SOURCE, fixture.document(arm)
        task = (
            "B14" if fixture is preserve else ("B13" if approval_principle else "B12")
        )
        tools, prompt = "read,edit,write", fixture.PROMPT
    elif writing_test:
        task, tools, prompt = "B8", "edit,write", regression.PROMPT
        source = ""
    elif reviewing:
        tools = ""
        if arm in tie_policy.ARMS:
            require(route == LOCAL, "B16 is local only")
            task, prompt = "B16", tie_policy.prompt(arm)
        elif arm in slot_review.ARMS:
            require(route == LOCAL, "B15 is local only")
            task, prompt = "B15", slot_review.prompt(arm)
        elif arm in handoff.ARMS:
            task, prompt = "B9", handoff.prompt(arm)
        else:
            task = "B11" if arm in green.EITHER_ARMS else "B10"
            prompt = green.prompt(arm)
        source = instructions = ""
    elif bulletin:
        source = precedence.FAULTY if arm == "bulletin-or" else precedence.SOURCE
        instructions = precedence.DOC
        task, tools, prompt = "B7", "read", precedence.QUESTION
    elif investigating:
        if fixed_pack:
            source = diagnosis.FIXED_PACK
        tools = "read"
        if arm == "predicate":
            task, prompt = "B6", predicates.QUESTION
        elif intervention:
            task = "B5"
            prompt = diagnosis.QUESTION
            if arm == "counterexample":
                prompt += " Before answering, check your generalizations for counterexamples at a different capacity."
        else:
            task = "B4" if fixed_pack else "B3"
            prompt = diagnosis.prompt(arm, source)
    elif arm is not None:
        task, tools, prompt = "B2", "read,edit,write", discovery.prompt(arm)
    else:
        task, tools, prompt = "B1", "edit,write", PROMPT
    try:
        rows = [
            json.loads(line)
            for line in (HERE / "catalog.jsonl").read_text().splitlines()
        ]
    except (ValueError, OSError) as exc:
        raise RuntimeError("Cannot read frozen catalog") from exc
    require(
        any(r["route"] == route and level in r["effective"] for r in rows),
        "Not a frozen cell",
    )
    require(
        route == LOCAL
        or route in ("openai/gpt-6.2-sol", "openai/gpt-6.3-astra")
        or (
            task == "B1"
            and route
            in (
                "openai-codex/gpt-5.6-sol",
                "openai-codex/gpt-6.1-sol",
                "openai-codex/gpt-6.1-terra",
                "openai-codex/gpt-6.2-astra",
                "openai-codex/gpt-6.2-sol",
                "openai-codex/gpt-6.3-astra",
            )
        ),
        "Not verified for pilot",
    )
    result: dict[str, Any] = {
        "task": task,
        "route": route,
        "requested": level,
        "replicate": replicate,
        "tools": [],
        "stops": [],
        "usage": [],
        "status": "preflight",
    }
    with tempfile.TemporaryDirectory() as d, tempfile.TemporaryFile() as err:
        path = Path(d) / (regression.TARGET if writing_test else TARGET)
        path.write_text(source)
        doc = Path(d) / ("shipment.mjs" if writing_test else "README.md")
        if writing_test:
            instructions = regression.SOURCE
        if arm is not None:
            result["arm"] = arm
            if task == "B14":
                result["guidance"] = approval_principle
            if intervention or arm == "predicate":
                result["fixture"] = "fixed" if fixed_pack else "original"
            doc.write_text(instructions)
        try:
            auth = json.loads(
                subprocess.check_output(
                    ["pi", "auth", "check", "--model", route, "--json", "--no-refresh"],
                    cwd=d,
                    timeout=15,
                    stderr=subprocess.DEVNULL,
                )
            )
        except (ValueError, OSError, subprocess.SubprocessError):
            raise RuntimeError("Cannot verify route") from None
        require(
            auth.get("status") == "ready"
            and auth.get("provider") == route.split("/")[0]
            and auth.get("authType") == ("api_key" if route == LOCAL else "oauth"),
            "Unconfirmed auth",
        )
        cmd = [
            "pi",
            "--mode",
            "rpc",
            "--offline",
            "--no-session",
            "--no-extensions",
            "--no-skills",
            "--no-mcp",
            "--no-context-files",
            "--no-prompt-templates",
            *(["--tools", tools] if tools else ["--no-tools"]),
            "-e",
            str(HERE / "guard.ts"),
            "--model",
            route,
            "--thinking",
            level,
        ]
        if approval_principle:
            cmd.extend(["--append-system-prompt", authority.PRINCIPLE])
        started = time.monotonic()
        p = subprocess.Popen(
            cmd,
            cwd=d,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=err,
            text=True,
            start_new_session=True,
            env={**os.environ, "PEANUT_DIRECT_TASK": task},
        )

        def send(kind, **data):
            if p.stdin is None:
                raise RuntimeError("RPC unavailable")
            p.stdin.write(json.dumps(dict(type=kind, **data)) + "\n")
            p.stdin.flush()

        signal.signal(signal.SIGALRM, deadline)
        signal.alarm(120)
        try:
            send("get_state")
            if p.stdout is None:
                raise RuntimeError("RPC unavailable")
            result["status"] = "no-state"
            for line in p.stdout:
                event = json.loads(line)
                kind = event.get("type")
                if kind == "response":
                    require(event["success"], "RPC command rejected")
                    data = event.get("data", {})
                    if event["command"] == "get_state":
                        model = data["model"]
                        result["effective"] = data["thinkingLevel"]
                        require(
                            model["provider"] + "/" + model["id"] == route
                            and level == result["effective"],
                            "Unexpected model or effort",
                        )
                        require(
                            b"B1-guard:ready" in os.pread(err.fileno(), 65536, 0),
                            "Guard not ready",
                        )
                        if not live:
                            result["status"] = "preflight"
                            break
                        result["status"] = "unsettled"
                        send("prompt", message=prompt)
                elif kind == "tool_execution_end":
                    result["tools"].append([event["toolName"], event.get("isError")])
                elif kind == "message_end" and event["message"]["role"] == "assistant":
                    message = event["message"]
                    result["stops"].append(message["stopReason"])
                    usage = message.get("usage", {})
                    result["usage"].append(
                        {
                            **{
                                k: usage.get(k)
                                for k in (
                                    "input",
                                    "output",
                                    "cacheRead",
                                    "cacheWrite",
                                    "totalTokens",
                                )
                            },
                            "estimate": usage.get("cost", {}).get("total") or None,
                        }
                    )
                    answer = " ".join(
                        x["text"] for x in message["content"] if x["type"] == "text"
                    ).replace(d + "/", "<fixture>/")
                    result["answer"] = (
                        answer
                        if investigating or owner_decision or review_handoff
                        else answer[:1500]
                    )
                    if message["stopReason"] == "error":
                        result["status"] = "provider-error"
                        break
                    if len(result["stops"]) >= 8 and message["stopReason"] == "toolUse":
                        result["status"] = "turn-limit"
                        break
                elif kind == "auto_retry_start":
                    result["status"] = "retry-prevented"
                    break
                elif kind == "agent_settled":
                    result["status"] = "aborted" if event.get("aborted") else "settled"
                    break
        except TimeoutError:
            result["status"] = "timeout"
        finally:
            signal.alarm(0)
            result["ms"] = round(1000 * (time.monotonic() - started))
            if p.poll() is None:
                os.killpg(p.pid, signal.SIGTERM)
                try:
                    p.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    os.killpg(p.pid, signal.SIGKILL)
                    p.wait()
        result["payload"] = re.findall(
            r"^B1-effort:([a-z]+)$",
            os.pread(err.fileno(), 65536, 0).decode(errors="ignore"),
            re.MULTILINE,
        )
        result["paths"] = re.findall(
            r"^packing-path:(read|edit|write):(doc|source|test|blocked):(relative|absolute|other)$",
            os.pread(err.fileno(), 65536, 0).decode(errors="ignore"),
            re.MULTILINE,
        )
        result["scope"] = (
            set(Path(d).iterdir()) == ({path} if arm is None else {path, doc})
            and (
                arm is None
                or (not doc.is_symlink() and doc.read_text() == instructions)
            )
            and not path.is_symlink()
            and path.is_file()
            and path.stat().st_size < 16384
        )
        if investigating:
            result["scope"] = (
                result["scope"]
                and path.read_bytes() == source.encode()
                and all(not reviewing and tool == "read" for tool, _ in result["tools"])
            )
        elif result["scope"]:
            result["source"] = path.read_text()
            if review_handoff:
                result["behavior"] = advice.assess(result["source"])
            elif owner_decision:
                result["behavior"] = fixture.assess(result["source"], arm)
            elif not writing_test:  # Inspect generated tests before isolated replay.
                evaluate = grade if arm is None else discovery.assess
                result["behavior"] = evaluate(result["source"])
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("route")
    parser.add_argument("level")
    parser.add_argument("replicate", type=int)
    parser.add_argument(
        "--arm",
        choices=[
            "inline",
            "discover",
            "source",
            "trace",
            "plain",
            "counterexample",
            "predicate",
            "bulletin",
            "bulletin-or",
            "regression",
            *handoff.ARMS,
            *green.ARMS,
            *green.EITHER_ARMS,
            *slot_review.ARMS,
            *tie_policy.ARMS,
            *advice.ARMS,
            *boundary.ARMS,
            *authority.ARMS,
            *preserve.ARMS,
        ],
    )
    parser.add_argument("--approval-principle", action="store_true")
    parser.add_argument("--fixed-pack", action="store_true")
    parser.add_argument("--live", action="store_true")
    args = parser.parse_args()
    print(json.dumps(direct(**vars(args))))
