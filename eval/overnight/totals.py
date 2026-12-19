"""Offline accounting, not the semantic grader. Run with python -B eval/overnight/totals.py."""

import json
from pathlib import Path

folder = Path(__file__).resolve().parent / "results"


def rows(name):
    try:
        return [
            json.loads(s) for s in (folder / (name + ".jsonl")).read_text().splitlines()
        ]
    except (OSError, ValueError) as error:
        raise SystemExit(f"Cannot read {name} observations: {error}") from error


def model(call):
    assert call["thinking"] == "high"
    return {
        "splash/qwen4-unbound": "Q",
        "openai/gpt-6.2-sol": "S",
        "openai/gpt-6.3-astra": "A",
    }[call["model"]]


def totals(records, calls):
    remote = [c for c in calls if model(c) != "Q"]
    local = [c for c in calls if model(c) == "Q"]
    return (
        len(records),
        round(sum(r["ms"] for r in records) / 1000, 1),
        sum(c["tokens"] for c in local),
        sum(c["tokens"] for c in remote if c.get("name") != "verifier"),
        sum(c["tokens"] for c in remote if c.get("name") == "verifier"),
        round(sum(c["cost"] for c in remote), 6),
    )


if __name__ == "__main__":
    print(
        "group: count, seconds, Q tokens*, hosted non-judge tokens, hosted verifier tokens, hosted estimate $"
    )
    review = rows("panel")
    assert len(review) == 32
    assert len({(r["id"], r["side"], r["mode"], model(r)) for r in review}) == 32
    for key in ("Q", "A"):
        for mode in ("short", "context"):
            group = [r for r in review if model(r) == key and r["mode"] == mode]
            print(key, mode, totals(group, group))
    experiment = rows("baseline") + rows("workers") + rows("history")
    for r in experiment:
        verdict = (
            sum(s["pass"] for s in r["scores"])
            if "scores" in r
            else r.get("accepted", r.get("pass"))
        )
        print(
            r.get("split", r.get("id")),
            r["role"],
            r["arm"],
            r.get("variant", "-"),
            verdict,
            "".join(model(c) for c in r["calls"]),
            totals([r], r["calls"]),
        )
    for role in ("test-writer", "implementer"):
        for arm in ("first", "reference", "local"):
            selected = [
                r
                for r in experiment
                if r["role"] == role
                and r.get("variant", "base") == "base"
                and (
                    r["arm"] == arm
                    or (
                        r["arm"] == "current"
                        and arm == ("first" if role == "implementer" else "reference")
                    )
                )
            ]
            print(
                role,
                arm,
                "base",
                totals(selected, [c for r in selected for c in r["calls"]]),
            )
    print(
        "* Q usage incomplete. Totals include failures and retries, not the planning session or later review."
    )
