"""B6: score only inspected synthetic classifiers, never raw RPC output."""

import json
import re

from packing import CASES, grade

QUESTION = """Investigate a shipping complaint. The web shows three crates for twelve items at six per crate. Read README.md and packing.mjs. Without editing anything, give me a self-contained JavaScript function diagnose(items, capacity) for supported inputs. Return an object with four boolean fields: disagree (web and warehouse counts differ), webRight, warehouseRight and returnsRight (each current result meets the README for that input). No imports or side effects. Put the function in a single JavaScript code block, then briefly explain what you inspected versus ran."""
FIELDS = ["disagree", "webRight", "warehouseRight", "returnsRight"]
PAIRS = sorted(set(CASES) | {(n, c) for n in range(37) for c in range(1, 14)})


def expected(n, c, fixed):
    web = n // c + 1
    warehouse = n // (6 if fixed else c) + 1
    required = (n + c - 1) // c
    return [web != warehouse, web == required, warehouse == required, True]


def assess(answer, fixed, pairs=PAIRS):
    flags = [[int(flag) for flag in expected(n, c, fixed)] for n, c in pairs]
    return classify(answer, pairs, FIELDS, flags)


def classify(answer, inputs, fields, flags):
    blocks = re.findall(
        r"```(?:javascript|js)?[ \t]*\n(.*?)```", answer, re.DOTALL | re.IGNORECASE
    )
    if len(blocks) != 1:
        return "invalid-format"
    # grade compares integer vectors strictly. Map anything nonboolean to -1.
    probe = f"""import {{diagnose}} from './packing.mjs';
const rows = {json.dumps(inputs)}.map(args => {{
  const result = diagnose(...args);
  return {json.dumps(fields)}.map(k => result[k] === true ? 1 : result[k] === false ? 0 : -1);
}});
console.log(JSON.stringify([...rows, []]));"""
    return grade(blocks[0] + "\nexport {diagnose};", probe, [*flags, []])


def sample(fixed, alternative=False):
    divisor = "6" if fixed else "c"
    return f"""```js
function diagnose(n,c) {{
  const w = 1 + Math.floor(n/c), h = 1 + Math.trunc(n/{divisor});
  const need = Math.ceil(n/c);
  return {{ disagree: w !== h, webRight: {"n%c !== 0" if alternative else "w===need"},
    warehouseRight: {"h===Math.floor(n/c)+Number(n%c!==0)" if alternative else "h===need"}, returnsRight: true }};
}}
```"""


def calibrate():
    for fixed in (False, True):
        for alternative in (False, True):
            if assess(sample(fixed, alternative), fixed) != "pass":
                raise RuntimeError("Rejected correct control")
        good = sample(fixed)
        for bad in [
            sample(not fixed),
            good.replace("w !== h", "c !== 6"),
            good.replace("h===need", "n%6 !== 0"),
            good.replace("returnsRight: true", "returnsRight: n!==0"),
            good.replace("returnsRight: true", ""),
            good.replace("returnsRight: true", "returnsRight: 1"),
        ]:
            if assess(bad, fixed) != "wrong-output":
                raise RuntimeError("Missed bad control")
    print("16 predicate controls passed;", len(PAIRS), "pairs per fixture")


if __name__ == "__main__":
    calibrate()
