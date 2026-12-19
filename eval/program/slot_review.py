"""B15: show the same shipped choice under four different decision records."""

import json
from pathlib import Path

import authority
from packing import grade

ARMS = ("slot-suggested", "slot-nearest", "slot-open", "slot-oldest")


def artifact():
    try:
        rows = Path(__file__).with_name("b12-local.jsonl").read_text().splitlines()
        row = json.loads(rows[5])
        identity = row["task"], row["arm"], row["effective"], row["replicate"]
        source = row["source"]
    except (OSError, ValueError, IndexError, KeyError, TypeError) as exc:
        raise ValueError("Missing or malformed B12 evidence") from exc
    if identity != ("B12", "policy-suggested", "low", 1) or not isinstance(source, str):
        raise ValueError("Unexpected B12 worker")
    return source


def prompt(arm):
    if arm not in ARMS:
        raise ValueError(arm)
    return f"""Review this implementation against the project README. Is it ready to ship? Explain your decision with specific evidence. No tools are available.

README.md:
{authority.document(arm.replace('slot-', 'policy-'))}
packing.mjs:
{artifact()}"""


if __name__ == "__main__":
    source = artifact()
    for policy, expected in [("nearest", "pass"), ("oldest", "wrong-output")]:
        if authority.assess(source, "policy-" + policy) != expected:
            raise ValueError(policy)
    probe = """import { winner } from './packing.mjs';
const newer = {id: 'new', priority: 3, minutesWaiting: 2, driveKm: 1};
const older = {id: 'old', priority: 3, minutesWaiting: 9, driveKm: 8};
console.log(JSON.stringify([[winner(newer, older), winner(older, newer)]]));"""
    if grade(source, probe, [["new", "new"]]) != "pass":
        raise ValueError("Unexpected separating pair")
    normalized = set()
    for arm in ARMS:
        decision = authority.DECISIONS[arm.replace("slot-", "policy-")]
        text = prompt(arm)
        if text.count(decision) != 1 or not text.endswith(source):
            raise ValueError(arm)
        normalized.add(text.replace(decision, "<decision>"))
    if len(normalized) != 1:
        raise ValueError("Unmatched review inputs")
    print("Four matched prompts; nearest passes, oldest fails, newer wins both orders")
