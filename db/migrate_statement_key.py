"""Give statements an identity that does not have to be maintained.

A statement used to be a row with nothing but a verb, its arguments in a child table,
and no identity at all - so the same statement could be recorded any number of times,
and re-running a notebook did exactly that.

Now the statement carries ``relation_instance.key``: the verb's id, then each
argument's entity or class id, in order, and it is unique. Ids and not names, so
renaming anything leaves every key alone. ``relation_argument.position`` is stored for
the same reason - the order the arguments are in is part of what the statement says.

This script rebuilds the two statement tables from what the file currently holds,
keeping the first of each set of identical statements and dropping the copies (they
say the same thing, so nothing is lost). It works whether the file still has the old
``name`` column or has never been touched, and running it twice is a no-op.

    python -m db.migrate_statement_key [--dry-run] [path]
"""

from __future__ import annotations

import shutil
import sqlite3
import sys
from datetime import UTC, datetime
from pathlib import Path

from env import env

DB = Path(f"{env.db_name}.sqlite")
BACKUPS = Path(__file__).resolve().parent.parent / "ui" / "backups"
KEEP_BACKUPS = 10

INSTANCE = """
CREATE TABLE relation_instance__new (
	id CHAR(32) NOT NULL,
	"key" VARCHAR NOT NULL,
	relation_type_id CHAR(32) NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(relation_type_id) REFERENCES relation_type (id)
)
"""

ARGUMENT = """
CREATE TABLE relation_argument__new (
	id CHAR(32) NOT NULL,
	relation_id CHAR(32) NOT NULL,
	position INTEGER NOT NULL,
	entity_id CHAR(32),
	class_id CHAR(32),
	PRIMARY KEY (id),
	CONSTRAINT ck_relation_argument_target CHECK (
            (
                entity_id IS NULL
            )
            <>
            (
                class_id IS NULL
            )
            ),
	CONSTRAINT uq_relation_argument_position UNIQUE (relation_id, position),
	FOREIGN KEY(relation_id) REFERENCES relation_instance (id),
	FOREIGN KEY(entity_id) REFERENCES entity (id),
	FOREIGN KEY(class_id) REFERENCES entity_class (id)
)
"""


def backup(db: Path) -> Path | None:
    if not db.exists():
        return None
    BACKUPS.mkdir(exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    dest = BACKUPS / f"{db.stem}-{stamp}-before-key{db.suffix}"
    if not dest.exists():
        shutil.copy2(db, dest)
    for old in sorted(BACKUPS.glob(f"{db.stem}-*{db.suffix}"))[:-KEEP_BACKUPS]:
        old.unlink()
    return dest


def statement_key(type_id: str, args: list[tuple[str | None, str | None]]) -> str:
    """The same key main.py and ui/krstore.py write: verb, then the arguments, sorted."""
    tokens = [f"e:{entity_id}" if entity_id else f"c:{class_id}" for entity_id, class_id in args]
    return "|".join([type_id, *sorted(tokens)])


def columns(con: sqlite3.Connection, table: str) -> list[str]:
    return [row["name"] for row in con.execute(f'PRAGMA table_info("{table}")')]


def read(con: sqlite3.Connection) -> list[dict]:
    """Every statement in the file, with its arguments in the order it means them."""
    order = "position" if "position" in columns(con, "relation_argument") else "id"
    stored = (
        ", ri.key AS stored"
        if "key" in columns(con, "relation_instance")
        else ", NULL AS stored"
    )
    out = []

    for inst in con.execute(
        f"""
        SELECT ri.id, ri.relation_type_id, rt.name AS verb{stored}
        FROM relation_instance ri
        LEFT JOIN relation_type rt ON rt.id = ri.relation_type_id
        """
    ).fetchall():
        args = con.execute(
            f"""
            SELECT a.id,
                   a.entity_id,
                   a.class_id,
                   COALESCE(e.name, c.name, '(empty)') AS label
            FROM relation_argument a
            LEFT JOIN entity e ON e.id = a.entity_id
            LEFT JOIN entity_class c ON c.id = a.class_id
            WHERE a.relation_id = ?
            ORDER BY a.{order}
            """,
            (inst["id"],),
        ).fetchall()
        out.append(
            {
                "id": inst["id"],
                "type_id": inst["relation_type_id"],
                "verb": inst["verb"] or "(missing verb)",
                "says": f"{inst['verb']}({', '.join(a['label'] for a in args)})",
                "args": [(a["id"], a["entity_id"], a["class_id"]) for a in args],
                "stored": inst["stored"],
                "key": statement_key(
                    inst["relation_type_id"], [(a["entity_id"], a["class_id"]) for a in args]
                ),
            }
        )

    return out


def main() -> int:
    dry = "--dry-run" in sys.argv
    given = [a for a in sys.argv[1:] if not a.startswith("--")]
    db = Path(given[0]) if given else DB
    if not db.exists():
        print(f"no database at {db}")
        return 1

    con = sqlite3.connect(str(db))
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = OFF")

    rows = read(con)
    args_have_position = "position" in columns(con, "relation_argument")
    instance_has_key = "key" in columns(con, "relation_instance")

    # keep the first of each set of identical statements: the copies are not more of it
    keep: dict[str, dict] = {}
    removed: list[dict] = []
    for row in rows:
        if row["key"] in keep:
            removed.append(row)
        else:
            keep[row["key"]] = row

    print(f"{len(rows)} statements, {len(keep)} distinct")
    for row in removed:
        print(f'  duplicate: {row["says"]}')

    stale = [row for row in rows if instance_has_key and row["stored"] != row["key"]]

    if dry:
        con.close()
        print("dry run: nothing written")
        return 0

    if instance_has_key and args_have_position and not removed and not stale:
        con.close()
        print("already migrated: every statement has a key and its arguments have positions")
        return 0

    saved = backup(db)
    print(f"backup: {saved}")

    con.execute("BEGIN")
    con.execute(INSTANCE)
    con.execute(ARGUMENT)

    for key, row in keep.items():
        con.execute(
            "INSERT INTO relation_instance__new (id, key, relation_type_id) VALUES (?, ?, ?)",
            (row["id"], key, row["type_id"]),
        )
        for position, (arg_id, entity_id, class_id) in enumerate(row["args"]):
            con.execute(
                "INSERT INTO relation_argument__new "
                "(id, relation_id, position, entity_id, class_id) VALUES (?, ?, ?, ?, ?)",
                (arg_id, row["id"], position, entity_id, class_id),
            )

    con.execute("DROP TABLE relation_argument")
    con.execute("DROP TABLE relation_instance")
    con.execute("ALTER TABLE relation_instance__new RENAME TO relation_instance")
    con.execute("ALTER TABLE relation_argument__new RENAME TO relation_argument")
    con.execute(
        "CREATE UNIQUE INDEX ix_relation_instance_key ON relation_instance (key)"
    )
    con.execute(
        "CREATE INDEX ix_relation_instance_relation_type_id "
        "ON relation_instance (relation_type_id)"
    )
    con.execute(
        "CREATE INDEX ix_relation_argument_relation_id ON relation_argument (relation_id)"
    )
    con.commit()

    broken = con.execute("PRAGMA foreign_key_check").fetchall()
    con.close()

    if broken:
        print(f"foreign keys broken: {len(broken)} rows - restore {saved}")
        return 1

    print(f"done: {len(keep)} statements, {len(removed)} duplicates removed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
