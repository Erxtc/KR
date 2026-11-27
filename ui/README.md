# kr ui

A browser view of `kr.sqlite` — every row in the file, read as either a thing or a
statement.

    python ui/serve.py                       # http://127.0.0.1:8788
    python ui/serve.py --port 9000 --db other.sqlite

Standard library only. It reads the same tables as `db/schema.py` but with plain
`sqlite3`, so it runs against a copy of the database with nothing installed — no
sqlmodel, no `.env`, no build step. `ui/` is three static files plus one JSON
endpoint; every change is one operation posted back, and the response is the new
snapshot.

## The schema it draws

    entity             one table, two shapes:
                         a thing      name and definition, no hash
                         a statement  a verb and the hash of its arguments, no name
    relation_argument  one argument of one statement: which statement, which entity

Two tables, one idea: **there are only entities, and a statement is one of them.**
A class and a verb are not tables, they are things that statements talk about.
`is(country, class)` is what makes `country` a class; a thing is a verb only because
statements use it as one. Nothing stores which is which, so this module never decides:
it shows what the statements say.

The shapes cannot mix — the CHECK on `entity` allows a row with a name and a
definition, or a row with a verb and a hash, and nothing else. That also means a
statement is a row like any other, with its own id, so `relation_argument` can point at
one: a statement can be an argument of another statement. That is the one thing the
previous schema could not express, and it is what lets the file talk about a claim
instead of only about the world.

`entity.arguments_hash` is the statement's identity: the verb's id and the ids of its
arguments, sorted, hashed. Stating the same thing twice is not a second row, it is the
statement already there — and the same is true when the arguments come in a different
order, because they are a set. It is computed in exactly one place, `db/key.py`, which
`main.py` and this module both call, so a statement written in a notebook is found by
the UI and the other way round.

`relation_argument` has no position column. The order rows come back in is the order
they were written — `rowid` order — which is how they are *read*, never part of what
they mean. Two consequences worth knowing: `is(Sweden, country)` and `is(country,
Sweden)` are the same row, so the file cannot tell them apart; and a `VACUUM` is
allowed to renumber `rowid`s, which would reorder the words of a sentence without
changing any statement.

## Read as a function

A statement is drawn as `verb(name: argument, name: argument)` — the row read as a
function of its named arguments. The names are not invented here: they are statements
in the file, in two spellings.

    relation_args(<verb>, <name>, <name>)     the verb's arguments, in order
    relation_args(<statement>, <name>, <value>)   one argument of one statement
    has(<verb>, <name>, <name>)               the same as the first, older spelling

So `relation_args(has_attribute, Entity, attribute)` says `has_attribute` takes two
arguments, called `Entity` and `attribute`, and
`relation_args(has_attribute(country, GDP), subject, country)` says that in *that*
statement the argument `country` is called `subject`.

Nothing enforces either spelling. The store reads them, applies them, and reports where
they do not hold — which is the useful part, because a name is easy to write wrong:

- `#2` is an argument no name reaches, because the verb declares fewer arguments than
  the statement has, or nothing at all;
- a name whose `value` is not one of the statement's arguments is kept and marked red.
  `relation_args(has_attribute(country, GDP), object, attribute)` names an `object` the
  statement does not have, so `has_attribute` reads
  `has_attribute(subject: country, attribute: GDP)` with `object: attribute` listed as a
  false name;
- a verb whose arguments are declared twice is reported once, and only the first
  declaration is used.

The toggle in the top bar switches every statement between the function form and the
plain `verb(argument, argument)` the table actually holds.

## What is on screen

| view | what it answers |
| --- | --- |
| **statements** | every statement-shaped row, as `verb(name: argument)` or `verb(argument)` |
| **relations** | the kinds of relation — every thing used as a verb — with its declared arguments and how many statements use it |
| **things** | every name-shaped row, and every statement it is the verb of or is named in |
| **gaps** | what the statements do not back up: arguments naming ids that are not in the table, names that point at nothing, a verb whose arguments are declared twice, two things with one name, definitions that only restate the name, things nothing is said about, statements with no date |

Clicking a verb or an argument opens that row, which is how you walk the graph: a
thing's page lists the statements it appears in, and each of those names more rows.

`?tail` is an argument whose id is not in the entity table. The statement is still
there and still has its identity; only what it pointed at is missing. A statement
written in green mono is a statement standing where a thing can stand — an argument or
a verb that is itself a claim — and it is drawn out in full, three deep, so
`chemical_reaction(input(chemical(H2O), …), output(…))` reads as one expression.

The UI says "thing" for the name-shaped row, because "entity" is the table and a
statement is an entity too. The operations say `entity.create` and so on because they
are table operations.

## Adding a relation

**state a relation** asks for a verb and its arguments, both by name, and draws the
result as you type. A name it does not know is red until it exists; every name is a
datalist, so the file's own vocabulary is one keystroke away. Each argument also takes
a name of its own — that is how the composer writes `relation_args` for you, when the
verb's declaration does not already name that position. If the statement is already in
the file, the button offers to open it instead of writing it twice.

**＋ chemical reaction** builds the whole shape from the file's own convention:

    chemical_reaction( input( chemical(H2O), chemical(H3O), temperature K(293.15) ),
                       output( chemical(H5O) ) )

You give reactants, products, and optionally a condition; it adds the substances that
do not exist yet (with the name as the definition, which the gaps view will point at),
states `chemical(X)` for each, then `input`, `output`, and the reaction. Every step is
idempotent: running it on a reaction that is already there states nothing new.

## Files

    ui/krstore.py   the two tables in plain SQL, the joins, the flags
    ui/serve.py     the HTTP server: static files, /api/state, /api/mutate
    ui/index.html   the shell
    ui/app.js       render + post; it never decides what a thing is
    ui/app.css      one dark panel, one type scale

## Writing

Writes go straight to `kr.sqlite`. The first change in a session copies the file into
`ui/backups/` (last ten kept) and the footer shows the copy as the undo.

Operations: `entity.create`, `entity.update`, `entity.delete`, `statement.create`,
`statement.delete`.

Rules the schema does not spell out, enforced in `krstore.py`:

- a definition is unique (the database says so too, case-insensitively) and a name is
  not — two things may share a name, and only the definition tells them apart;
- a statement needs at least one argument; every argument must be an existing row, and
  either shape will do; the verb must be a thing, not a statement;
- a statement is written whole, never edited in place: changing an argument would make
  it a different statement with a different hash, so delete it and state the new one;
- deleting a row deletes every statement that names it, and then every statement that
  names one of those, until nothing is left pointing at a hole.

## What is not modelled yet

`entity` has no time column, so a statement that can change — a country's GDP, a
club's manager — is written as if it always held. It has no price column either: a
statement can now be the *subject* of other statements, which is what a market needs,
but nothing yet records what anyone believes about one. The UI invents neither, and
lists "statements are not dated" under gaps.

Each is one column away, and each needs the same two small changes — read it in
`krstore.state` and draw it on the statement page:

    alter table entity add column valid_from TEXT;   -- when it held
    alter table entity add column belief REAL;       -- the market
