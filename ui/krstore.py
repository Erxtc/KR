"""The kr.sqlite schema, read and written with the standard library.

The models live in ``db/schema.py`` (sqlmodel). This module speaks the same tables in
plain SQL so the UI runs against a copy of the database with nothing installed.

The schema is two tables and one idea: there are only entities, and a statement is one
of them.

    entity             either a thing - a name and a definition - or a statement:
                       a verb and the hash of its arguments. Never both, never
                       neither; the CHECK on the table says so.
    relation_argument  one argument of one statement: which statement, which entity.
                       The entity it points at may itself be a statement.

So a statement is a thing you can name, quote and argue about: ``relation_argument``
points at ``entity`` twice, and only the shape of the row says which side it is on.
That is what makes a market possible at all - something has to be the thing being
priced, and here it is a row like any other.

A statement is identified by its verb and the set of its arguments, hashed into
``entity.arguments_hash`` by ``db/key.py`` - the same function ``main.py`` uses, so a
statement written here is found there and the other way round. Ids, not names, so
renaming anything never rewrites a statement. The arguments are a set: the order the
rows happen to be in is how they are read back, never what they mean.

There is no class table and no verb table. A class is a thing that statements call a
class; a verb is a thing statements use as a verb. This module never decides what a
thing *is* - it reports what the statements say and lets the reader see it.

It does not decide how a row *reads* either. ``ui/model.py`` asks ``Entity.toStr`` for
that and writes the answer onto every statement, so there is one spelling of a sentence
in the project and it lives in ``db/entity.py``.

There is no price and no time column anywhere, so nothing here is priced or dated: a
statement is all there is. Tables an older version left behind are never read, only
reported.
"""

from __future__ import annotations

import sqlite3
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path

SCHEMA = Path(__file__).resolve().parent.parent / "kr.sqlite"

_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:  # `python ui/serve.py` puts ui/ first, not the root
    sys.path.insert(0, str(_ROOT))

from db.key import statement_key  # noqa: E402  (after sys.path so the UI stays runnable)
from ui import model as phrasing  # noqa: E402  (how a row reads: Entity.toStr)

CURRENT = ("entity", "relation_argument")

#: the verbs whose statements name arguments, by convention. `relation_args(is, predicate)`
#: says `is` takes an argument called `predicate`; `has(...)` is the older spelling.
#: Nothing enforces it; the UI reads it and reports where it does not hold.
ROLE_VERBS = ("relation_args", "has")

#: how deep a statement inside a statement is written out before it is abbreviated.
#: A reaction is three deep: chemical_reaction(input(chemical(H2O), ...), ...)
NEST = 3

#: the verbs that say one thing is in another: `is(Sweden, country)`, spelled the long
#: way `instance_of(Sweden, country)`. First argument is the member, second the class.
#: A convention like the role verbs - the schema has no idea - so it is read, not fixed.
MEMBERSHIP = ("is", "instance_of")

LEGACY = {
    "object": "objects",
    "class": "classes",
    "is_": "is-edges",
    "entity_class": "entity classes",
    "entity_class_membership": "memberships",
    "relation_type": "relation types",
    "relation_instance": "statements",
    "assumption": "assumptions",
    "assumptionmatching": "class assumptions",
    "value": "values",
    "market": "markets",
}


class StoreError(Exception):
    """A mutation the database would accept but that would mean nothing."""


def new_id() -> str:
    return uuid.uuid7().hex


def connect(path: Path | str = SCHEMA) -> sqlite3.Connection:
    con = sqlite3.connect(str(path))
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _clean(text: str | None) -> str:
    return (text or "").strip()


def _tail(row_id: str | None) -> str:
    # uuid7 ids share a timestamp prefix, so the tail is the only part that distinguishes
    return (row_id or "")[-6:]


def _number(value: float | None) -> str:
    """A number written the way a person writes it: 2030, not 2030.0."""
    if value is None:
        return "(no value)"
    return f"{value:g}"


def _shape(row: dict) -> str:
    """What a row is. The CHECK on entity is supposed to make exactly one of these true."""
    kind = row.get("type")
    if kind == 0:
        return "string"
    if kind == 1:
        return "number"
    if kind == 2:
        return "relationship"
    return "neither"


# -- reading ---------------------------------------------------------------
def state(path: Path | str = SCHEMA) -> dict:
    """Every row, split by shape, and what the statements add up to."""
    path = Path(path)
    con = connect(path)
    try:
        tables = {
            row[0]
            for row in con.execute(
                "select name from sqlite_master where type = 'table'"
            )
        }
        rows = [dict(r) for r in con.execute('select * from "entity" order by id')]
        # rowid is the order the arguments were written in: display order, nothing more
        arguments = [
            dict(r)
            for r in con.execute(
                'select rowid as written, * from "relation_argument" order by rowid'
            )
        ]
        unique_hash = _has_unique_hash(con)
    finally:
        con.close()

    by_id = {r["id"]: r for r in rows}
    things = [r for r in rows if _shape(r) in ("string", "number")]
    statements = [r for r in rows if _shape(r) == "relationship"]
    odd = [r for r in rows if _shape(r) == "neither"]
    signed = sum(1 for r in rows if r.get("signature"))

    args_by_statement: dict[str, list[dict]] = {}
    for a in arguments:
        args_by_statement.setdefault(a["relation_id"], []).append(a)

    def kind_of(entity_id: str) -> str:
        row = by_id.get(entity_id)
        if row is None:
            return "gone"
        if _shape(row) == "relationship":
            return "statement"
        return "thing"

    def label(entity_id: str, depth: int = 0) -> str:
        """How to read one entity inside a sentence: its name, or its own sentence."""
        row = by_id.get(entity_id)
        if row is None:
            return "?" + _tail(entity_id)
        shape = _shape(row)
        if shape == "string":
            return row["name"]
        if shape == "number":
            return _number(row["value"])
        if depth >= NEST:
            # a statement nested this deep is abbreviated instead of expanded forever
            return "<statement " + _tail(entity_id) + ">"
        return sentence(row, depth + 1)

    def sentence(row: dict, depth: int = 0) -> str:
        verb = label(row["relation_type_id"], depth)
        inner = ", ".join(
            label(a["entity_id"], depth) for a in args_by_statement.get(row["id"], [])
        )
        return f"{verb}({inner})"

    out_statements = []
    for r in statements:
        cards = [
            {
                "id": a["entity_id"],
                "arg_id": a["id"],
                "kind": kind_of(a["entity_id"]),
                "name": (by_id.get(a["entity_id"]) or {}).get("name"),
                "number": (by_id.get(a["entity_id"]) or {}).get("value"),
                "label": label(a["entity_id"]),
            }
            for a in args_by_statement.get(r["id"], [])
        ]
        out_statements.append(
            {
                "id": r["id"],
                "hash": r["arguments_hash"],
                "verb_id": r["relation_type_id"],
                "verb": label(r["relation_type_id"], 1),
                "verb_kind": kind_of(r["relation_type_id"]),
                "args": cards,
                "label": sentence(r),
                "holes": sum(1 for c in cards if c["kind"] == "gone"),
            }
        )

    mentions: dict[str, int] = {}
    verbs: dict[str, int] = {}
    for s in out_statements:
        verbs[s["verb_id"]] = verbs.get(s["verb_id"], 0) + 1
        for c in s["args"]:
            mentions[c["id"]] = mentions.get(c["id"], 0) + 1
    for entity_id, n in verbs.items():
        mentions[entity_id] = mentions.get(entity_id, 0) + n

    # How the file names arguments, in the two spellings it uses:
    #
    #   relation_args(<verb>, <name>, <name>, ...)   the verb's arguments, in order
    #   relation_args(<statement>, <name>, <value>)  one argument of one statement
    #   has(<verb>, <name>, ...)                     the same as the first, older spelling
    #
    # A convention, not a constraint: nothing in the schema knows what a name is. So it
    # is read and reported, and a disagreement is shown rather than repaired.
    signatures: dict[str, dict] = {}
    bindings: dict[str, list[dict]] = {}
    redeclared: dict[str, list[dict]] = {}
    for s in out_statements:
        if s["verb"] not in ROLE_VERBS or len(s["args"]) < 2:
            continue
        target, rest = s["args"][0], s["args"][1:]
        if target["kind"] == "thing" and target["id"] in verbs:
            declared = {
                "verb": target["label"],
                "roles": [a["label"] for a in rest],
                "from": s["id"],
                "from_label": s["label"],
            }
            redeclared.setdefault(target["id"], []).append(declared)
            signatures.setdefault(target["id"], declared)
        elif target["kind"] == "statement" and len(rest) == 2:
            bindings.setdefault(target["id"], []).append(
                {
                    "role": rest[0]["label"],
                    "value": rest[1]["label"],
                    "value_id": rest[1]["id"],
                    "from": s["id"],
                    "from_label": s["label"],
                }
            )

    for s in out_statements:
        sig = signatures.get(s["verb_id"])
        named = {}
        for b in bindings.get(s["id"], []):
            # a binding that names something the statement does not hold is not a name
            b["fits"] = any(a["id"] == b["value_id"] for a in s["args"])
            if b["fits"]:
                named.setdefault(b["value_id"], b["role"])
        for i, a in enumerate(s["args"]):
            a["role"] = named.get(a["id"]) or (
                sig["roles"][i] if sig and i < len(sig["roles"]) else None
            )
        s["bindings"] = bindings.get(s["id"], [])
        s["fits"] = sig is None or len(s["args"]) == len(sig["roles"])

    # Who is in what. `is(Sweden, country)` says Sweden is a country, so country holds
    # Sweden; `instance_of(Sweden, country)` says the same thing in the long spelling.
    # Every class is a thing that something is in, and every membership is a statement -
    # nothing new is stored. One member can be named by more than one verb, so a member
    # keeps the list of verbs that say it, and is listed once.
    members: dict[str, dict[str, dict]] = {}
    classes_of: dict[str, dict[str, dict]] = {}
    for s in out_statements:
        if s["verb"] not in MEMBERSHIP or len(s["args"]) != 2:
            continue
        member, klass = s["args"][0], s["args"][1]
        if "gone" in (member["kind"], klass["kind"]):
            continue
        held = members.setdefault(klass["id"], {}).setdefault(
            member["id"],
            {"id": member["id"], "label": member["label"], "kind": member["kind"], "verbs": [], "statements": []},
        )
        holds = classes_of.setdefault(member["id"], {}).setdefault(
            klass["id"],
            {"id": klass["id"], "label": klass["label"], "kind": klass["kind"], "verbs": [], "statements": []},
        )
        for entry in (held, holds):
            if s["verb"] not in entry["verbs"]:
                entry["verbs"].append(s["verb"])
            entry["statements"].append(s["id"])

    members = {
        klass: sorted(inner.values(), key=lambda m: m["label"].lower())
        for klass, inner in members.items()
    }
    classes_of = {
        member: sorted(inner.values(), key=lambda c: c["label"].lower())
        for member, inner in classes_of.items()
    }

    out_things = [
        {
            "id": t["id"],
            "type": _shape(t),
            "name": t["name"] if _shape(t) == "string" else _number(t["value"]),
            "definition": t["definition"],
            "value": t["value"],
            "verbs": verbs.get(t["id"], 0),
            "mentions": mentions.get(t["id"], 0),
            "members": len(members.get(t["id"], [])),
            "classes": len(classes_of.get(t["id"], [])),
        }
        for t in things
    ]

    legacy = [
        {"table": name, "label": LEGACY.get(name, name)}
        for name in sorted(tables)
        if name not in CURRENT and not name.startswith("sqlite_")
    ]

    payload = {
        "db": str(path),
        "loaded": _now(),
        "counts": {
            "rows": len(rows),
            "things": len(things),
            "statements": len(out_statements),
            "arguments": len(arguments),
            "holes": sum(s["holes"] for s in out_statements),
            "classes": len(members),
        },
        "things": sorted(
            out_things,
            key=lambda e: (e["name"].lower(), (e["definition"] or "").lower()),
        ),
        "statements": sorted(
            out_statements, key=lambda s: (s["verb"].lower(), s["label"].lower())
        ),
        "signatures": signatures,
        "redeclared": redeclared,
        "role_verbs": list(ROLE_VERBS),
        "membership": list(MEMBERSHIP),
        "members": members,
        "classes_of": classes_of,
        "odd": [
            {
                "id": r["id"],
                "name": r["name"],
                "verb_id": r["relation_type_id"],
                "reason": _shape(r),
            }
            for r in odd
        ],
        "has_unique_hash": unique_hash,
        "legacy": legacy,
    }
    # how each statement reads is the schema's answer, not this module's
    phrasing.read(path, payload)
    payload["issues"] = issues(payload)
    return payload


def _has_unique_hash(con: sqlite3.Connection) -> bool:
    """Whether the file itself refuses two statements with the same hash."""
    for index in con.execute('pragma index_list("entity")'):
        if index[2] and [
            r[2] for r in con.execute(f'pragma index_info("{index[1]}")')
        ] == ["arguments_hash"]:
            return True
    return False


def issues(payload: dict) -> list[dict]:
    """What the graph cannot answer yet, and what the file cannot enforce."""
    out: list[dict] = []

    def add(level: str, title: str, detail: str, ref: dict | None = None) -> None:
        out.append({"level": level, "title": title, "detail": detail, "ref": ref})

    for row in payload["odd"]:
        add(
            "warn",
            f"a row is neither a thing nor a statement ({row['reason']})",
            "The CHECK on entity should make this impossible, so the file was written by something that ignored it.",
            {"kind": "statement", "id": row["id"]} if row["verb_id"] else None,
        )

    for e in payload["things"]:
        if e["type"] != "string":
            continue  # a number has no name to define and no definition to judge
        if not _clean(e["definition"]):
            add(
                "warn",
                f"{e['name']} has no definition",
                "Nothing says what the name means, so it cannot be applied the same way twice.",
                {"kind": "thing", "id": e["id"]},
            )
        elif e["definition"].strip().lower() == e["name"].strip().lower():
            add(
                "note",
                f"{e['name']} defines itself",
                f'The definition is "{e["definition"]}", which only restates the name.',
                {"kind": "thing", "id": e["id"]},
            )
        if not e["mentions"]:
            add(
                "note",
                f"nothing is said about {e['name']}",
                "The thing exists and no statement names it.",
                {"kind": "thing", "id": e["id"]},
            )

    by_name: dict[str, list[dict]] = {}
    for e in payload["things"]:
        if e["type"] == "string":
            by_name.setdefault(e["name"].strip().lower(), []).append(e)
    for name, same in by_name.items():
        if len(same) > 1:
            detail = "; ".join(f'"{e["definition"]}"' for e in same)
            add(
                "warn",
                f'{len(same)} things are named "{name}"',
                f"Different definitions, so they are different things: {detail}.",
                {"kind": "thing", "id": same[-1]["id"]},
            )

    for s in payload["statements"]:
        if s["verb_kind"] == "gone":
            add(
                "warn",
                f"{s['label']} has a verb that is gone",
                "The id it was written with is no longer in the entity table.",
                {"kind": "statement", "id": s["id"]},
            )
        elif s["verb_kind"] == "statement":
            add(
                "note",
                f"a statement is used as a verb in {s['label']}",
                "The schema allows it; whether it means anything is up to the reader.",
                {"kind": "statement", "id": s["id"]},
            )
        if not s["args"]:
            add(
                "warn",
                f"{s['verb']} states nothing",
                "A statement with no arguments asserts nothing; the writers refuse to make one.",
                {"kind": "statement", "id": s["id"]},
            )
        if any(c["id"] == s["id"] for c in s["args"]):
            add(
                "note",
                f"{s['label']} names itself",
                "A statement whose own id is one of its arguments.",
                {"kind": "statement", "id": s["id"]},
            )

    holed = [s for s in payload["statements"] if s["holes"]]
    if holed:
        missing = {c["id"] for s in holed for c in s["args"] if c["kind"] == "gone"}
        add(
            "warn",
            f"{len(holed)} statements name a thing that is gone",
            f'{len(missing)} ids are not in the entity table, so those arguments read "?tail".',
            None,
        )

    # what a verb's arguments are called, and which statements disagree with it
    by_verb: dict[str, list[dict]] = {}
    for s in payload["statements"]:
        by_verb.setdefault(s["verb_id"], []).append(s)

    for verb_id, mine in by_verb.items():
        verb = mine[0]["verb"]
        sig = payload["signatures"].get(verb_id)
        if sig is None:
            add(
                "note",
                f"{verb} has no declared arguments",
                f"{len(mine)} statement{'s' if len(mine) != 1 else ''} {'use' if len(mine) != 1 else 'uses'} it positionally, so its arguments read #1, #2.",
                {"kind": "statement", "id": mine[0]["id"]},
            )
            continue
        roles = sig["roles"]
        misfits = [s for s in mine if not s["fits"]]
        if misfits:
            add(
                "warn",
                f"{verb} is declared to take ({', '.join(roles)}), but {len(misfits)} of its {len(mine)} do not fit",
                f"Declared by {sig['from_label']}. A statement whose argument count differs cannot be read as that function.",
                {"kind": "statement", "id": misfits[0]["id"]},
            )

    for verb_id, declarations in payload["redeclared"].items():
        if len(declarations) < 2:
            continue
        first, rest = declarations[0], declarations[1:]
        others = ", ".join(f"({', '.join(d['roles'])})" for d in rest)
        add(
            "warn",
            f"{first['verb']} has its arguments declared more than once",
            f"({', '.join(first['roles'])}) from {first['from_label']}, then {others}. Only the first is used, so the others are probably wrong.",
            {"kind": "statement", "id": rest[-1]["from"]},
        )

    for s in payload["statements"]:
        for b in s["bindings"]:
            if not b["fits"]:
                add(
                    "warn",
                    f"{s['verb']} is said to have {b['role']}: {b['value']}, but {b['value']} is not one of its arguments",
                    f"{b['from_label']} names an argument this statement does not hold: {s['label']}.",
                    {"kind": "statement", "id": s["id"]},
                )

    for item in payload["legacy"]:
        add(
            "note",
            f'leftover table "{item["table"]}"',
            "The current schema no longer reads it, so its rows are stale.",
            None,
        )

    if not payload["has_unique_hash"]:
        add(
            "warn",
            "the file does not refuse duplicate statements",
            "entity.arguments_hash has no unique index, so only the two writers prevent the same statement being written twice.",
            None,
        )

    add(
        "note",
        "statements are not dated",
        "There is no time column, so a statement that can change - a country's GDP, a club's manager - is written as if it always held.",
        None,
    )

    return out


# -- writing ---------------------------------------------------------------
def _find(con: sqlite3.Connection, row_id: str) -> sqlite3.Row:
    row = con.execute('select * from "entity" where id = ?', (row_id,)).fetchone()
    if row is None:
        raise StoreError(f"no entity with id {row_id}")
    return row


def _unique_definition(
    con: sqlite3.Connection, definition: str, row_id: str | None = None
) -> None:
    if not definition:
        return
    clash = con.execute(
        'select id from "entity" where lower(definition) = lower(?)', (definition,)
    ).fetchone()
    if clash is not None and clash["id"] != row_id:
        raise StoreError(f"that definition is already taken: {definition}")


def _require(payload: dict, *keys: str) -> None:
    for key in keys:
        if payload.get(key) in (None, ""):
            raise StoreError(f"{key} is required")


def mutate(op: str, payload: dict, path: Path | str = SCHEMA) -> dict:
    con = connect(path)
    try:
        with con:
            _apply(con, op, payload)
    except sqlite3.IntegrityError as exc:
        # a constraint said no: that is a refusal to report, not a crash
        raise StoreError(f"the database refused that: {exc}") from None
    finally:
        con.close()
    return state(path)


def _apply(con: sqlite3.Connection, op: str, p: dict) -> None:
    if op == "entity.create":
        _require(p, "name", "definition")
        definition = _clean(p["definition"])
        _unique_definition(con, definition)
        con.execute(
            'insert into "entity" (id, type, name, definition) values (?, 0, ?, ?)',
            (new_id(), _clean(p["name"]), definition),
        )
    elif op == "number.create":
        value = p.get("value")
        if value in (None, ""):
            raise StoreError("a number needs a value")
        try:
            value = float(value)
        except (TypeError, ValueError):
            raise StoreError(f"that is not a number: {value!r}") from None
        clash = con.execute(
            'select id from "entity" where type = 1 and value = ?', (value,)
        ).fetchone()
        if clash is not None:
            return  # the same number twice is the same row
        con.execute(
            'insert into "entity" (id, type, value) values (?, 1, ?)', (new_id(), value)
        )
    elif op == "entity.update":
        _require(p, "id", "name", "definition")
        row = _find(con, p["id"])
        if row["type"] != 0:
            raise StoreError("that row is not a named thing: it has no name to change")
        definition = _clean(p["definition"])
        _unique_definition(con, definition, p["id"])
        con.execute(
            'update "entity" set name = ?, definition = ? where id = ?',
            (_clean(p["name"]), definition, p["id"]),
        )
    elif op == "entity.delete":
        _require(p, "id")
        _find(con, p["id"])
        _delete(con, [p["id"]])

    elif op == "statement.create":
        _require(p, "verb_id")
        verb = _find(con, p["verb_id"])
        if verb["type"] != 0:
            raise StoreError("a statement's verb has to be a named thing")
        args = [a for a in (p.get("args") or []) if a]
        if not args:
            raise StoreError("a statement needs at least one argument")
        for argument in args:
            _find(con, argument)
        digest = statement_key(p["verb_id"], args)
        exists = con.execute(
            'select 1 from "entity" where arguments_hash = ?', (digest,)
        ).fetchone()
        if exists:
            return  # said before: this is that statement, not another one
        statement_id = new_id()
        con.execute(
            'insert into "entity" (id, type, relation_type_id, arguments_hash) values (?, 2, ?, ?)',
            (statement_id, p["verb_id"], digest),
        )
        for argument in args:
            con.execute(
                'insert into "relation_argument" (id, entity_id, relation_id) values (?, ?, ?)',
                (new_id(), argument, statement_id),
            )
    elif op == "statement.delete":
        _require(p, "id")
        row = _find(con, p["id"])
        if row["type"] != 2:
            raise StoreError("that row is not a statement")
        _delete(con, [p["id"]])

    else:
        raise StoreError(f"unknown operation {op!r}")


def _delete(con: sqlite3.Connection, ids: list[str]) -> None:
    """Delete these rows, and every statement that names one of them, transitively.

    A statement without its argument would no longer be the statement its hash says it
    is, so it goes too. Statements can name statements, so this walks up until nothing
    new is named.
    """
    seen: set[str] = set()
    todo = list(ids)
    while todo:
        current = todo.pop()
        if current in seen:
            continue
        seen.add(current)
        for row in con.execute(
            'select relation_id as id from "relation_argument" where entity_id = ?',
            (current,),
        ):
            todo.append(row["id"])
        for row in con.execute(
            'select id from "entity" where relation_type_id = ?', (current,)
        ):
            todo.append(row["id"])

    for row_id in seen:
        con.execute(
            'delete from "relation_argument" where relation_id = ? or entity_id = ?',
            (row_id, row_id),
        )
    for row_id in seen:
        con.execute('delete from "entity" where id = ?', (row_id,))
