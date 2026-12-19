"""B3: request a diagnosis, with or without a verified before trace."""

import json

from discovery import START
from packing import grade

QUESTION = """Investigate a shipping complaint. The web shows three crates for twelve items at six per crate. Read README.md and packing.mjs. Without editing anything, explain whether the web and warehouse counts ever disagree on supported inputs, exactly when each is right or wrong (including empty orders), why, and whether prepaid returns are affected. Distinguish what you inspected from what you ran. Keep it brief."""
INPUTS = [[12, 6], [7, 6], [0, 6]]
OUTPUTS = [[3, 3, 2], [2, 2, 2], [1, 1, 1]]
PROBE = f"""import {{estimate,pickList,returnKit}} from './packing.mjs';
console.log(JSON.stringify({json.dumps(INPUTS)}.map(([n,c]) =>
  [estimate(n,c),pickList(n,c),returnKit(n,c)])));"""


def prompt(arm):
    if arm == "source":
        return QUESTION
    if arm != "trace":
        raise ValueError(arm)
    if grade(START, PROBE, OUTPUTS) != "pass":
        raise RuntimeError("Cannot confirm original outputs")
    return (
        QUESTION
        + "\nRecorded outputs [items,capacity,estimate,pickList,returnKit]:\n"
        + json.dumps(
            [pair + outputs for pair, outputs in zip(INPUTS, OUTPUTS, strict=True)]
        )
    )


if __name__ == "__main__":
    print(prompt("trace"))
