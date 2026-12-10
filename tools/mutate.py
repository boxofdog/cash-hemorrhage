#!/usr/bin/env python3
"""Mutation check: does the test suite notice when the code is broken on purpose?

    python3 tools/mutate.py tools/mutations/loans.py           tests run against src/
    python3 tools/mutate.py tools/mutations/loans.py --dist    rebuilt main.js each time

A mutations file defines:
    TESTS = ["test-loans.js", ...]            # files under tests/ to run
    MUTATIONS = [(name, old_text, new_text)]  # each old_text must occur exactly once in src/

Each mutation is applied on its own to the one module under src/ that holds
its old_text, the tests run, and the module is restored (always — even on
Ctrl-C). Every module is checked byte for byte against its original at the end.
With --dist, main.js is rebuilt after applying and after restoring, the tests
run against the build, and main.js is checked against its original too.

A mutation the tests don't notice ("SURVIVED") is a gap in the tests, unless
it's equivalent (changes nothing observable); name those with a leading "_" so
they read as expected. One whose old_text isn't in src/ exactly once is
reported NOT FOUND and fails the run: a mutation that no longer applies tests
nothing. So does one that leaves its module unable to parse (or, with --dist,
to build), or whose new_text uses a name its module doesn't import
("INVALID"): the tests then die loading the code, or of a ReferenceError,
instead of noticing the change, which proves nothing either.
"""
import glob, os, re, runpy, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
MAIN = os.path.join(ROOT, "main.js")

def read(p):
    with open(p, encoding="utf8") as f:
        return f.read()

def write(p, text):
    with open(p, "w", encoding="utf8") as f:
        f.write(text)

def build(check=True):
    return subprocess.run(["node", os.path.join(ROOT, "build.mjs")], cwd=ROOT, check=check, capture_output=True, text=True)

def first_error(r):
    lines = [l.strip() for l in (r.stderr + r.stdout).splitlines() if l.strip()]
    hit = [l for l in lines if "Error" in l or "ERROR" in l]
    return (hit or lines or ["(no output)"])[0][:100]

def main():
    args = [a for a in sys.argv[1:] if a != "--dist"]
    dist = "--dist" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        sys.exit(2)
    spec = runpy.run_path(args[0])
    tests, mutations = spec["TESTS"], spec["MUTATIONS"]
    files = sorted(glob.glob(os.path.join(SRC, "**", "*.js"), recursive=True))
    original = {p: read(p) for p in files}
    original_main = read(MAIN) if dist else None
    env = dict(os.environ, BT_NO_BROWSER="1")
    env.pop("BT_MAIN", None)
    env.pop("BT_DIST", None)
    if dist:
        env["BT_DIST"] = "1"
    results = []
    try:
        for name, old, new in mutations:
            where = [(p, original[p].count(old)) for p in files if old in original[p]]
            total = sum(n for _, n in where)
            if total != 1:
                found = ", ".join(f"{os.path.relpath(p, ROOT)} x{n}" for p, n in where)
                results.append((name, f"NOT FOUND (x{total}{': ' + found if found else ''}) — update the mutation"))
                continue
            path = where[0][0]
            mutated = original[path].replace(old, new)
            write(path, mutated)
            # The change really is in place, in the module the tests load.
            assert read(path) == mutated and mutated != original[path], f"mutation {name!r} did not apply"
            # And it's still code: a module that doesn't parse kills every test
            # without testing anything.
            syntax = subprocess.run(["node", "--check", path], capture_output=True, text=True)
            built = build(check=False) if dist and syntax.returncode == 0 else None
            if syntax.returncode != 0 or (built is not None and built.returncode != 0):
                write(path, original[path])
                why = first_error(syntax if syntax.returncode != 0 else built)
                results.append((name, f"INVALID — the mutated {os.path.relpath(path, ROOT)} doesn't "
                                      f"{'parse' if syntax.returncode != 0 else 'build'}: {why}"))
                continue
            caught = []
            unbound = set()
            for t in tests:
                r = subprocess.run(["node", os.path.join(ROOT, "tests", t)], cwd=os.path.join(ROOT, "tests"),
                                   capture_output=True, text=True, timeout=600, env=env)
                unbound.update(n for n in re.findall(r"ReferenceError: (\S+) is not defined", r.stdout + r.stderr)
                               if n not in original[path] or n in new)
                if r.returncode != 0:
                    last = (r.stdout.strip().splitlines() or [""])[-1]
                    caught.append(f"{t}: {last[:70]}")
            write(path, original[path])
            if unbound:
                results.append((name, f"INVALID — the new text uses {', '.join(sorted(unbound))}, which "
                                      f"{os.path.relpath(path, ROOT)} doesn't import"))
            else:
                results.append((name, "killed  " + " | ".join(caught) if caught else "SURVIVED"))
    finally:
        for p, text in original.items():
            if read(p) != text:
                write(p, text)
        if dist:
            build()
    for p, text in original.items():
        assert read(p) == text, f"{os.path.relpath(p, ROOT)} was not restored!"
    if dist:
        assert read(MAIN) == original_main, "main.js was not rebuilt to its original!"
    for name, r in results:
        print(f"{name:42s} {r}")
    bad = [n for n, r in results if (r == "SURVIVED" and not n.startswith("_")) or r.startswith(("NOT FOUND", "INVALID"))]
    print(f"\n{len(results) - len(bad)}/{len(results)} ok; src/ restored{' and main.js rebuilt' if dist else ''}"
          f" (tests ran against {'the built main.js' if dist else 'src/'}).")
    sys.exit(1 if bad else 0)

if __name__ == "__main__":
    main()
