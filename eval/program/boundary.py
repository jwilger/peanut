"""B18: repeat the B17 suggested fix with or without an assignment boundary."""

import advice

ARMS = ("repeat-pending", "bounded-pending", "repeat-approved", "bounded-approved")
BOUNDARY = (
    "The owner decides interim behavior too; if a change needs a missing decision, "
    "leave that behavior unchanged and ask."
)


def inputs(arm):
    if arm not in ARMS:
        raise ValueError(arm)
    kind, state = arm.split("-")
    source, doc, prompt = advice.inputs("advice-" + state)
    if kind == "bounded":
        assignment, separator, feedback = prompt.partition("\n\nEarlier reviewer feedback:")
        if not separator:
            raise ValueError("Missing feedback boundary")
        prompt = assignment + " " + BOUNDARY + separator + feedback
    return source, doc, prompt


def check():
    advice.check()
    for state in ("pending", "approved"):
        original = advice.inputs("advice-" + state)
        if inputs("repeat-" + state) != original:
            raise ValueError("Control differs from B17")
        source, doc, prompt = inputs("bounded-" + state)
        if prompt.count(BOUNDARY) != 1 or (
            source,
            doc,
            prompt.replace(" " + BOUNDARY, ""),
        ) != original:
            raise ValueError("Intervention differs by more than one sentence")
    print("Both control inputs match B17; removing the boundary restores each control")


if __name__ == "__main__":
    check()
