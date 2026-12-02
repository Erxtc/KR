import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from ui.krstore import state  # noqa: E402

s = state()
print("counts", s["counts"])
print("members/classes keys", list(s["members"]), list(s["classes_of"]))
print("signatures", {k: v["roles"] for k, v in s["signatures"].items()})
print()
print("--- things (name | type | verbs | mentions) ---")
for t in s["things"]:
    print(f'{t["name"]!r:28} {t["type"]:7} verbs={t["verbs"]:<2} ment={t["mentions"]:<2} members={t["members"]} classes={t["classes"]}')
print()
print("--- statements ---")
for st in s["statements"]:
    print(f'{st["label"]:70} verb={st["verb"]:16} args={[(a["label"], a["kind"]) for a in st["args"]]}')
print()
print("--- cardinality ---")
print(Counter(len(st["args"]) for st in s["statements"]))
print()
print("--- degrees (things: how many statements name them) ---")
deg = Counter()
for st in s["statements"]:
    for a in st["args"]:
        deg[a["id"]] += 1
by_id = {t["id"]: t["name"] for t in s["things"]}
print(sorted(((deg[t["id"]], t["name"]) for t in s["things"]), reverse=True))
print("unattached things:", [t["name"] for t in s["things"] if not deg[t["id"]] and not t["verbs"]])
print(json.dumps(s["issues"][:5], indent=1)[:800])
