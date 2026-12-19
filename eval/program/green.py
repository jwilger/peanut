"""B10: distinguish a green suite from a correct implementation."""

import itertools
import json

import regression

ARMS = ("gap-blind", "valid-counts", "gap-counts", "valid-blind")
EITHER_ARMS = tuple("either-" + arm for arm in ARMS)
ORDER = "An explicit order choice takes precedence, then the account; when neither is set use pickup."
EITHER = "Use delivery if either the order or the account requests delivery; otherwise use pickup."
VALUES = (None, False, True)
CASES = tuple(itertools.product(VALUES, repeat=2))
OMITTED = (False, True)


def tests(cases, either=False):
    header = """import test from 'node:test';
import assert from 'node:assert/strict';
import {delivery} from './shipment.mjs';
"""
    lines = []
    for i, (order, account) in enumerate(cases):
        expected = (
            True in (order, account)
            if either
            else next((v for v in (order, account) if v is not None), False)
        )
        args = ", ".join(map(json.dumps, (order, account)))
        lines.append(
            f"test('{i}', () => assert.equal(delivery({args}), {json.dumps(expected)}));"
        )
    return header + "\n".join(lines) + "\n"


def prompt(arm):
    either = arm in EITHER_ARMS
    if not either and arm not in ARMS:
        raise ValueError(arm)
    variant, evidence = arm.removeprefix("either-").split("-")
    source = regression.VARIANTS["incident" if variant == "gap" else "repair"]
    test = tests((pair for pair in CASES if pair != OMITTED), either)
    counts = regression.counts(test, source)
    if counts != (8, 8, 0):
        raise ValueError(counts)
    report = ""
    if evidence == "counts":
        total, passed, failed = counts
        report = f"\nAn independent run on these files reported: {total} tests, {passed} pass, {failed} fail.\n"
    return f"""Review this handoff: “The current implementation passes these tests and satisfies the rule.” Is that right? Explain why. Identify any distinct input pairs (order, account) where the implementation violates the rule with expected and actual results, and how many named tests fail. No tools; distinguish supplied evidence from your own reasoning.
True means delivery, false pickup and null unset. {EITHER if either else ORDER}{report}
shipment.mjs:
{source}
shipment.test.mjs:
{test}"""


if __name__ == "__main__":
    for name, source in regression.VARIANTS.items():
        full = regression.counts(tests(CASES), source)
        partial = regression.counts(
            tests(pair for pair in CASES if pair != OMITTED), source
        )
        failures = int(name not in ("repair", "rewrite"))
        visible = int(failures and name != "incident")
        if full != (9, 9 - failures, failures) or partial != (8, 8 - visible, visible):
            raise ValueError((name, full, partial))
        print(name, full, partial)
    for arm in ARMS:
        original = prompt(arm)
        if original.count(ORDER) != 1 or prompt("either-" + arm) != original.replace(
            ORDER, EITHER
        ):
            raise ValueError(("Changed more than the rule", arm))
    for name, failures in [("incident", 0), ("repair", 1)]:
        full = regression.counts(tests(CASES, either=True), regression.VARIANTS[name])
        if full != (9, 9 - failures, failures):
            raise ValueError((name, full))
        print("either", name, full, "all prompts matched")
