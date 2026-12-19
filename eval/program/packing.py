"""Synthetic B1 fixture and external behavior oracle; no model access here."""

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

TARGET = "packing.mjs"
RULE = "Math.floor(items / capacity) + 1"
SOURCE = f"""export function crates(items, capacity) {{
  return {RULE};
}}

export function label(id) {{
  return `Crate #${{id}}`;
}}
"""
PROMPT = f"""Please fix the crate count in packing.mjs. A full crate needs no extra space. Return the minimum number of crates sufficient for the items; zero items need none. Inputs are safe integers, items >= 0 and capacity > 0. Keep the rest of the public API unchanged. Only edit packing.mjs, using the relative path. No shell or test tools are available; say what you actually checked. Here is the complete current file:
{SOURCE}"""

# Only this file enters the isolated guest. Compare externally, not by exit code alone.
CASES = [
    (n, c)
    for c in (1, 2, 3, 7, 19, 50000, 2**53 - 1)
    for n in sorted({0, 1, c - 1, c, c + 1, 2 * c - 1, 2 * c, 2 * c + 1, 2**53 - 1})
    if n < 2**53
]
EXPECTED = [[(n + c - 1) // c for n, c in CASES], ["Crate #0", "Crate #blue 7"]]
PROBE = f"""import {{ crates, label }} from './packing.mjs';
console.log(JSON.stringify([{json.dumps(CASES)}.map(([n,c])=>crates(n,c)),[label(0),label('blue 7')]]))"""


def grade(source, probe=PROBE, expected=EXPECTED):
    binary = shutil.which("node")
    if not binary:
        raise RuntimeError("Node required for isolated grading")
    node = str(Path(binary).resolve())
    with tempfile.TemporaryDirectory() as scratch:
        Path(scratch, TARGET).write_text(source)
        try:
            run = subprocess.run(
                [
                    "bwrap",
                    "--unshare-all",
                    "--die-with-parent",
                    "--new-session",
                    "--ro-bind",
                    "/nix/store",
                    "/nix/store",
                    "--proc",
                    "/proc",
                    "--dev",
                    "/dev",
                    "--ro-bind",
                    scratch,
                    "/fixture",
                    "--chdir",
                    "/fixture",
                    "--clearenv",
                    node,
                    "--max-old-space-size=64",
                    "--input-type=module",
                    "-e",
                    probe,
                ],
                capture_output=True,
                check=False,
                timeout=5,
            )
            if run.returncode:
                return "guest-error"
            actual = json.loads(run.stdout)
            if actual == expected and all(
                type(n) is int for row in actual[:-1] for n in row
            ):
                return "pass"
            return "wrong-output"
        except (ValueError, subprocess.TimeoutExpired):
            return "invalid-or-timeout"


def calibrate():
    for rule, expected in [
        (RULE, "wrong-output"),
        ("Math.floor(items/capacity)", "wrong-output"),
        ("items ? " + RULE + " : 0", "wrong-output"),
        ("Math.ceil(items/capacity)", "pass"),
        ("Math.floor(items/capacity) + Number(items%capacity !== 0)", "pass"),
    ]:
        result = grade(SOURCE.replace(RULE, rule))
        if result != expected:
            raise RuntimeError((rule, result, expected))
    if (
        grade(SOURCE.replace(RULE, "Math.ceil(items/capacity)").replace("#", ""))
        != "wrong-output"
    ):
        raise RuntimeError("label regression escaped")
    print("6 calibration cases passed;", len(CASES), "count pairs and two labels")


if __name__ == "__main__":
    calibrate()
