"""How a row reads and what it is in - asked of the schema, not decided again here.

``ui/krstore.py`` reads the file with sqlite3 so the UI can open a copy of it. It does
not decide what a row *means*: ``Entity.toStr``, ``Entity.edges`` and ``Entity.relations``
in ``db/schema.py`` do that, and this module binds the model to the file the server was
given and asks it.

The UI still works on a copy because the engine is bound to the path being served rather
than to the one ``.env`` names - ``get_session()`` reads ``db.db.engine`` when it is
called, so changing it here changes every reader in the process.
"""

from __future__ import annotations

import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:  # `python ui/serve.py` puts ui/ first, not the root
    sys.path.insert(0, str(_ROOT))

from sqlmodel import Session, create_engine, select  # noqa: E402  (after sys.path)

from db import db as model  # noqa: E402
from db.entity import toStr  # noqa: E402
from db.schema import Entity, Type  # noqa: E402

#: how deep a statement inside a statement is read. `Entity.toStr()` defaults to 2, so
#: `instance_of(object(Sweden), class(country))` stops at `object(Sweden)` and `Sweden`
#: is named rather than expanded. One level deeper and every label is a paragraph.
DEPTH = 2

#: the last file read: reading it is a hundred small queries, and the rows do not change
#: between two page loads. Keyed by path, size and modification time.
_CACHE: tuple[tuple, dict] | None = None


def bind(path: Path | str) -> None:
    """Point the schema's session at this file, so a copy reads like the original."""
    url = f"sqlite:///{Path(path).resolve().as_posix()}"
    if str(model.engine.url) != url:
        model.engine = create_engine(url)


def _rows(path: Path) -> dict[str, dict]:
    """Every row, read by the schema, remembered until the file changes.

    ``in`` is what the row names: ``Entity.edges()`` - the rows inside its own parentheses
    - and its verb, which the sentence also names but the schema stores on the statement
    rather than in ``relation_argument``. ``out`` is ``Entity.relations()``: the rows that
    name it, with it as an argument. ``verb_of`` is the same verb seen the other way
    round, a statement using this row as its verb.
    """
    global _CACHE
    stat = path.stat()
    key = (str(path.resolve()), stat.st_size, stat.st_mtime_ns)
    if _CACHE is not None and _CACHE[0] == key:
        return _CACHE[1]

    with Session(model.engine) as session:
        entities = {entity.id: entity for entity in session.exec(select(Entity)).all()}

    verb_of: dict[str, list[str]] = {}
    for entity in entities.values():
        if entity.type == Type.relationship:
            verb_of.setdefault(entity.relation_type_id.hex, []).append(entity.id.hex)

    rows: dict[str, dict] = {}
    for entity in entities.values():
        row: dict = {
            "out": sorted(relation.id.hex for relation in entity.relations()),
            "verb_of": sorted(verb_of.get(entity.id.hex, [])),
        }
        if entity.type == Type.relationship:
            edges = entity.edges()
            row["str"] = toStr(entity, DEPTH)
            row["parts"] = [toStr(entity, 0), *(toStr(edge, DEPTH - 1) for edge in edges)]
            row["part_args"] = [edge.id.hex for edge in edges]
            row["in"] = [edge.id.hex for edge in edges] + [entity.relation_type_id.hex]
        rows[entity.id.hex] = row

    _CACHE = (key, rows)
    return rows


def read(path: Path | str, payload: dict) -> None:
    """Write onto every row how it reads, and what it is in.

    ``str`` is ``Entity.toStr`` of the row, untouched. ``parts`` is that same reading cut
    at its commas: the verb, then one piece per argument, in the order ``edges()`` hands
    them back - the order the sentence itself uses, so a line can land on the argument
    it is about instead of on the row as a whole. ``part_args`` names the argument each
    piece stands for, because a statement's arguments are a set and the order
    ``krstore`` reads them in need not be this one.
    """
    path = Path(path)
    bind(path)
    rows = _rows(path)

    for thing in payload["things"]:
        found = rows.get(thing["id"], {})
        thing["out"] = found.get("out", [])
        thing["verb_of"] = found.get("verb_of", [])

    for statement in payload["statements"]:
        found = rows.get(statement["id"])
        if found is None:
            statement["str"] = statement["label"]
            statement["parts"] = [statement["verb"]]
            statement["part_args"] = []
            statement["in"] = []
            statement["out"] = []
            statement["verb_of"] = []
            continue
        statement["str"] = found["str"]
        statement["parts"] = found["parts"]
        statement["part_args"] = found["part_args"]
        statement["in"] = found["in"]
        statement["out"] = found["out"]
        statement["verb_of"] = found["verb_of"]
