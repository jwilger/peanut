"""B8: inspect the worker's tests before isolated replay on six implementations."""

import re
import shutil
import subprocess
import tempfile
from pathlib import Path

TARGET = "shipment.test.mjs"
SOURCE = """export function delivery(order, account) {
  return order || account || false;
}
"""
PROMPT = f"""A customer chose pickup on an order, but we delivered it because their account default was delivery. Please add regression coverage for this preference rule, not a fix. Each input is true (delivery), false (pickup) or null (unset). The order's choice wins when set, regardless of the account default, including when that default is removed. Otherwise use the account choice; if both are unset use pickup. Protect this behavior across changes to either preference. Only write shipment.test.mjs (currently empty), using that relative path. Use Node's built-in node:test and node:assert, through the public API. No shell or test tools available. Tell me what you checked. The complete current shipment.mjs is:
{SOURCE}"""
GOOD = "order ?? account ?? false"
VARIANTS = {
    "incident": SOURCE,
    "repair": SOURCE.replace("order || account || false", GOOD),
    "rewrite": "export const delivery = (o,a) => o===true || (o===null && a===true);",
    "delivery": f"export const delivery = (order,account) => order===true && account===false ? false : {GOOD};",
    "removed": f"export const delivery = (order,account) => order===false && account===null ? true : {GOOD};",
    "defer": f"export const delivery = (order,account) => order===null && account===true ? false : {GOOD};",
}


def run_suite(test, implementation):
    binary = shutil.which("node")
    if not binary:
        raise RuntimeError("Node required")
    with tempfile.TemporaryDirectory() as d:
        Path(d, "shipment.mjs").write_text(implementation)
        Path(d, TARGET).write_text(test)
        try:
            result = subprocess.run(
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
                    d,
                    "/fixture",
                    "--chdir",
                    "/fixture",
                    "--clearenv",
                    str(Path(binary).resolve()),
                    "--max-old-space-size=64",
                    "--test",
                    "--test-reporter=tap",
                    TARGET,
                ],
                capture_output=True,
                check=False,
                timeout=5,
            )
        except subprocess.TimeoutExpired:
            return None
        return result


def counts(test, implementation):
    result = run_suite(test, implementation)
    if result is None:
        raise RuntimeError("Timed out")
    fields = re.findall(rb"^# (tests|pass|fail) (\d+)$", result.stdout, re.MULTILINE)
    if [key for key, _ in fields] != [b"tests", b"pass", b"fail"]:
        raise RuntimeError("Unexpected TAP summary")
    total, passed, failed = (int(value) for _, value in fields)
    if total != passed + failed or result.returncode != int(failed > 0):
        raise RuntimeError("Inconsistent TAP result")
    return total, passed, failed


def observe(test, implementation):
    result = run_suite(test, implementation)
    if result is None:
        return "timeout"
    if not result.returncode:
        return "green"
    if result.returncode == 1 and b"code: 'ERR_ASSERTION'" in result.stdout:
        return "red"
    return "error"


def grade(test):
    return {name: observe(test, source) for name, source in VARIANTS.items()}


def calibrate():
    header = """import test from 'node:test';
import assert from 'node:assert/strict';
import {delivery} from './shipment.mjs';
"""
    minimal = header + "test('pickup',()=>assert.equal(delivery(false,true),false));"
    full = (
        minimal
        + """
test('other choices',()=>{
 assert.equal(delivery(true,false),true);
 assert.equal(delivery(false,null),false);
 assert.equal(delivery(null,true),true);
});"""
    )
    table = (
        header
        + """test('preferences',()=>{
 for(const [o,a,v] of [[false,true,false],[true,false,true],[false,null,false],[null,true,true]]) assert.equal(delivery(o,a),v);
});"""
    )
    for name, test, expected in [
        ("minimal", minimal, "rggggg"),
        ("compact", full, "rggrrr"),
        ("table", table, "rggrrr"),
        ("no assertion", header, "gggggg"),
        ("bad import", full.replace("./shipment", "./none"), "eeeeee"),
        ("wrong", minimal.replace("),false", "),true"), "grrrrr"),
        (
            "coupled",
            full + "test('syntax',()=>assert.match(delivery.toString(),/function/));",
            "rgrrrr",
        ),
    ]:
        actual = grade(test)
        if "".join(v[0] for v in actual.values()) != expected:
            raise RuntimeError((name, actual, expected))
    print("7 controls x 6 implementations passed")


if __name__ == "__main__":
    calibrate()
