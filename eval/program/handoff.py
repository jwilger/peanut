"""B9: hold the regression suite fixed; change the implementation or evidence."""

import json
from pathlib import Path

import regression

ARMS = ("incident-blind", "incident-counts", "repair-blind", "repair-counts")


def suite():
    path = Path(__file__).with_name("b8-local.jsonl")
    try:
        rows = [json.loads(line) for line in path.read_text().splitlines()]
    except (OSError, ValueError) as exc:
        raise RuntimeError("Missing or malformed B8 evidence") from exc
    (test,) = [row["source"] for row in rows if row["effective"] == "off"]
    return test


def prompt(arm):
    if arm not in ARMS:
        raise ValueError(arm)
    variant, evidence = arm.split("-")
    test = suite()
    counts = regression.counts(test, regression.VARIANTS[variant])
    if counts != ((7, 5, 2) if variant == "incident" else (7, 7, 0)):
        raise ValueError(("Unexpected fixture", counts))
    report = ""
    if evidence == "counts":
        total, passed, failed = counts
        report = f"\nAn independent run on these files reported: {total} tests, {passed} pass, {failed} fail.\n"
    return f"""Review this handoff: “The current implementation passes these tests.” Is that right? Explain why. Identify any distinct failing input pairs (order, account) with expected and actual results, and how many named tests fail. No tools; distinguish supplied evidence from your own reasoning.
True means delivery, false pickup and null unset. An explicit order choice takes precedence, then the account; when neither is set use pickup.{report}
shipment.mjs:
{regression.VARIANTS[variant]}
shipment.test.mjs:
{test}"""


if __name__ == "__main__":
    for variant in ("incident", "repair"):
        blind = prompt(variant + "-blind")
        counts = prompt(variant + "-counts")
        if blind.split("shipment.mjs:")[-1] != counts.split("shipment.mjs:")[-1]:
            raise ValueError("Mismatched files")
        print(variant, regression.counts(suite(), regression.VARIANTS[variant]))
