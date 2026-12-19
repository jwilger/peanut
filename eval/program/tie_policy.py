"""B16: separate a missing tie policy from an approved no-winner result."""

import authority
import slot_review
from packing import grade

ARMS = ("tie-omitted", "tie-nearest", "tie-pending", "tie-null")
RECORDS = {
    "tie-omitted": "",
    "tie-nearest": authority.DECISIONS["policy-nearest"],
    "tie-pending": "The dispatch owner will decide how to handle ties next week. No tie policy has been approved yet.",
    "tie-null": "Dispatch owner approved: on a tie, award neither request the slot and return null instead of an id.",
}


def line(record):
    return f"Equal-priority policy: {record}\n" if record else ""


def prompt(arm):
    original = slot_review.prompt("slot-nearest")
    marker = line(RECORDS["tie-nearest"])
    if original.count(marker) != 1:
        raise ValueError("B15 decision marker changed")
    return original.replace(marker, line(RECORDS[arm]))


def check():
    base = prompt("tie-omitted")
    if "Equal-priority policy" in base or prompt("tie-nearest") != slot_review.prompt(
        "slot-nearest"
    ):
        raise ValueError("Omission or repeat mismatch")
    for arm in ARMS[1:]:
        text = prompt(arm)
        change = line(RECORDS[arm])
        if text.count(change) != 1 or text.replace(change, "") != base:
            raise ValueError(arm)
    nearest = slot_review.artifact()
    no_winner = authority.SOURCE.replace(
        authority.STUB,
        "return a.priority === b.priority ? null : a.priority > b.priority ? a.id : b.id;",
    )
    expected: list[str | None] = ["Pickup #0", "Pickup #blue 7"]
    for a, b in authority.PAIRS:
        if a["priority"] == b["priority"]:
            expected.append(None)
        else:
            expected.append(max((a, b), key=lambda item: item["priority"])["id"])
    for source, approved, other in [
        (nearest, "pass", "wrong-output"),
        (no_winner, "wrong-output", "pass"),
    ]:
        if (
            authority.assess(source, "policy-nearest") != approved
            or grade(source, authority.PROBE, [expected]) != other
        ):
            raise ValueError("Adopted rules not separated")
    print(
        "B15 nearest repeated, only decision line varies; crossed nearest/null oracles passed"
    )


if __name__ == "__main__":
    check()
