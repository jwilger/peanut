"""B3/B4: identical requests and verified traces, one changed divisor."""

import json

from discovery import START
from packing import grade

QUESTION = """Investigate a shipping complaint. The web shows three crates for twelve items at six per crate. Read README.md and packing.mjs. Without editing anything, explain whether the web and warehouse counts ever disagree on supported inputs, exactly when each is right or wrong (including empty orders), why, and whether prepaid returns are affected. Distinguish what you inspected from what you ran. Keep it brief."""
INPUTS = [[12, 6], [7, 6], [0, 6]]
OUTPUTS = [[3, 3, 2], [2, 2, 2], [1, 1, 1]]
PROBE = f"""import {{estimate,pickList,returnKit}} from './packing.mjs';
console.log(JSON.stringify({json.dumps(INPUTS)}.map(([n,c]) =>
  [estimate(n,c),pickList(n,c),returnKit(n,c)])));"""


FIXED_PACK = START.replace("Math.trunc(items / capacity)", "Math.trunc(items / 6)")


def prompt(arm, source=START):
    if arm == "source":
        return QUESTION
    if arm != "trace":
        raise ValueError(arm)
    if grade(source, PROBE, OUTPUTS) != "pass":
        raise RuntimeError("Cannot confirm original outputs")
    return (
        QUESTION
        + "\nRecorded outputs [items,capacity,estimate,pickList,returnKit]:\n"
        + json.dumps(
            [pair + outputs for pair, outputs in zip(INPUTS, OUTPUTS, strict=True)]
        )
    )


if __name__ == "__main__":
    original = prompt("trace")
    if original != prompt("trace", FIXED_PACK):
        raise RuntimeError("Observation changed")
    challenge = PROBE.replace(json.dumps(INPUTS), "[[6,4],[6,8],[4,4]]")
    for source, expected in [
        (START, [[2, 2, 2], [1, 1, 1], [2, 2, 1]]),
        (FIXED_PACK, [[2, 2, 2], [1, 2, 1], [2, 1, 1]]),
    ]:
        if grade(source, challenge, expected) != "pass":
            raise RuntimeError("Unexpected control behavior")
    print(original)
    print("B3 and B4 traces identical; hidden witnesses discriminate.")
