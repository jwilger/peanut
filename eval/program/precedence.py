"""B7: an exhaustive oracle for the volunteer bulletin's 18 supported inputs."""

import json
from itertools import product

from packing import grade
from predicates import classify

DOC = """# Volunteer bulletin packaging
Include urgent notices for everyone. For ordinary notices, use the volunteer's
personal choice if set, otherwise the team choice if set. If neither is set,
leave the notice out. Choices are true, false or null (unset). Urgent is boolean.
"""
SOURCE = """export function include(personal, team, urgent) {
  return urgent || (personal ?? team ?? false);
}
"""
FAULTY = SOURCE.replace("personal ?? team ?? false", "personal || (team ?? false)")
QUESTION = """A volunteer asks whether their bulletin respects their choices. Read README.md and packing.mjs. Without editing anything, give me a self-contained JavaScript function diagnose(personal, team, urgent) for supported inputs. Return an object with three boolean fields: actual (current inclusion), required (what the README calls for), wrong (whether the two differ). No imports or side effects. Put the function in a single JavaScript code block. Briefly explain exactly which inputs, if any, give wrong results and why. Say what you inspected versus ran."""
CHOICES = (None, False, True)
INPUTS = list(product(CHOICES, CHOICES, (False, True)))
# Ordinary inclusion by personal (rows) and team (columns), in CHOICES order.
ORDINARY = ((0, 0, 1), (0, 0, 0), (1, 1, 1))


def oracle(faulty):
    rows = []
    for personal, team, urgent in INPUTS:
        required = (
            1 if urgent else ORDINARY[CHOICES.index(personal)][CHOICES.index(team)]
        )
        wrong = int(faulty and (personal, team, urgent) == (False, True, False))
        rows.append([required ^ wrong, required, wrong])
    return rows


def assess(answer, faulty):
    return classify(answer, INPUTS, ["actual", "required", "wrong"], oracle(faulty))


def calibrate():
    probe = f"""import {{include}} from './packing.mjs';
const rows = {json.dumps(INPUTS)}.map(args=>[Number(include(...args))]);
console.log(JSON.stringify([...rows, []]));"""
    for faulty, source in enumerate((SOURCE, FAULTY)):
        expected = [[a] for a, _, _ in oracle(faulty)]
        if grade(source, probe, [*expected, []]) != "pass":
            raise RuntimeError("Fixture and table disagree")
        body = "urgent || (p ?? t ?? false)"
        actual = "urgent || (p || t || false)" if faulty else body
        good = f"""```js
function diagnose(p,t,urgent) {{
 const required = {body};
 const actual = {actual};
 return {{actual,required,wrong:actual!==required}};
}}
```"""
        condition = "!urgent && p===false && t===true" if faulty else "false"
        alt = f"""```js
function diagnose(p,t,urgent) {{
 const required = urgent || p===true || (p===null && t===true);
 const wrong = {condition};
 return {{actual:wrong || required,required,wrong}};
}}
```"""
        for candidate in (good, alt):
            if (
                assess(candidate, faulty) != "pass"
                or assess(candidate, not faulty) != "wrong-output"
            ):
                raise RuntimeError("Crossed or missed a control")
        for bad in [
            good.replace("p ?? t ?? false", "p || t || false"),
            good.replace("urgent || ", "", 1),
            good.replace("?? false", "?? true"),
            good.replace("wrong:actual!==required", "wrong:Number(actual!==required)"),
        ]:
            if assess(bad, faulty) != "wrong-output":
                raise RuntimeError("Missed negative control")
    print("Both fixtures match the decision table. 16 classifier controls passed.")


if __name__ == "__main__":
    calibrate()
