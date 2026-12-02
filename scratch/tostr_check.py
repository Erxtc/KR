"""Check the UI reads rows the way `Entity.toStr` does, row by row."""

import sys
from pathlib import Path
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")

from sqlmodel import Session, select  # noqa: E402

from db import db as model  # noqa: E402
from db.entity import toStr  # noqa: E402
from db.schema import Entity  # noqa: E402
from ui.krstore import state  # noqa: E402
from ui.model import bind  # noqa: E402

path = Path("kr.sqlite")
payload = state(path)

bind(path)
with Session(model.engine) as session:
    entities = {entity.id: entity for entity in session.exec(select(Entity)).all()}

bad = 0
for statement in payload["statements"]:
    mine = statement["str"]
    theirs = entities[UUID(statement["id"])].toStr()  # the method, its own default depth
    parts = statement["parts"]
    joined = f"{parts[0]}({', '.join(parts[1:])})"
    if mine != theirs:
        bad += 1
        print("DIFF")
        print("  toStr:", theirs)
        print("  ui   :", mine)
    if joined != mine:
        bad += 1
        print("PARTS disagree with str:", joined, "|", mine)
    if len(statement["part_args"]) != len(statement["args"]):
        bad += 1
        print("PART_ARGS count:", len(statement["part_args"]), "vs", len(statement["args"]))
    elif set(statement["part_args"]) != {a["id"] for a in statement["args"]}:
        bad += 1
        print("PART_ARGS are not the statement's arguments")

print(f"{len(payload['statements'])} statements, {bad} differences")
print()
for statement in payload["statements"]:
    print(f"{statement['str']:72} {statement['parts']}")
