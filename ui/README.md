# kr ui

A browser view of `kr.sqlite` — every row in the file, read as either a thing or a
statement.

    python ui/serve.py                       # http://127.0.0.1:8788
    python ui/serve.py --port 9000 --db other.sqlite

Standard library only. It reads the same tables as `db/schema.py` but with plain
`sqlite3`, so it runs against a copy of the database with nothing installed — no
sqlmodel, no `.env`, no build step. `ui/` is four static files plus one JSON
endpoint; every change is one operation posted back, and the response is the new
snapshot.

## The schema it draws

    entity             one table, three types (`entity.type`):
                         0  a string    name and definition
                         1  a number    a value, no name and no definition
                         2  a statement a verb and the hash of its arguments
    relation_argument  one argument of one statement: relation_id, entity_id

Two tables, one idea: **there are only entities, and a statement is one of them.**
A class and a verb are not tables, they are things that statements talk about.
`instance_of(Sweden, country)` is what makes Sweden one of `country`; a thing is a
verb only because statements use it as one. Nothing stores which is which, so this
module never decides: it shows what the statements say.

The types cannot mix — the CHECK on `entity` allows a named row, or a numbered row, or
a verb-and-hash row, and nothing else. That also means a statement is a row like any
other, with its own id, so `relation_argument` can point at one: a statement can be an
argument of another statement. That is what lets the file talk about a claim instead of
only about the world, and it is how a reaction holds its reactant and product lists as
single arguments.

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
| **graph** | the whole file as a map: every row a node, every argument a line; click a row to open what it names and what names it |
| **statements** | every statement-shaped row, as `verb(name: argument)` or `verb(argument)` |
| **relations** | the kinds of relation — every thing used as a verb — with its declared arguments and how many statements use it |
| **classes** | every thing something is in, and every instance with the verbs that put it there |
| **things** | every named row and every number, and every statement it is the verb of or is named in |
| **gaps** | what the statements do not back up: arguments naming ids that are not in the table, names that point at nothing, a verb whose arguments are declared twice, two things with one name, definitions that only restate the name, things nothing is said about, statements with no date |

## The map

The **graph** tab draws the two tables as they are: every row is a node, and every
`relation_argument` is a line from the argument to the statement that names it. A thing
is a circle; a statement is a diamond, written out the way `Entity.toStr` reads it —
`instance_of(object(Sweden), class(country))` — and filled in the colour of its verb. The
verb is stored on the statement rather than in the sentence, so it is drawn as a second,
fainter kind of edge, landing on the verb's own word.

Words are white, on the map and off it: what used to be grey is white too, and hierarchy
is carried by size, weight and spacing. Colour is kept only where it means something —
blue for a name or a link, green for a statement, amber for a number or a warning, red for
a row that is missing.

That spelling is not written in the UI. `ui/model.py` binds `db.db.engine` to the file
the server was given and asks `Entity.toStr()` for every statement, so a copy of the
database reads exactly like the original and a change to `toStr` changes the map.
`scratch/tostr_check.py` compares the two row by row.

A line ends on the word it is about: an argument's line stops at its own run of text
inside the parentheses, which is what makes `class(country)` read as a sentence with a
wire into it rather than a label next to a dot. When a name is not drawn, the line goes
to the row instead.

Nothing is placed by hand, and nothing is hidden until you ask: clicking a row opens it
and takes the rest off the map. Positions are seeded from the row order and settled by a
spring system before the first paint, so the same file always draws the same picture; the
layout is kept while you work, so stating one more relation does not move the map you
were reading.

| gesture | what it does |
| --- | --- |
| drag a row | moves it, and the layout settles around it |
| drag the background | pans |
| scroll | zooms at the pointer |
| click a row | opens it: the map keeps that row, what it names, what names it and the rest of its relation, fits them, and opens the panel — a name and definition for a thing, the sentence, its arguments, what names it, its verb and the other rows of the same relation for a statement |
| click any row that appears | opens that one too, and the map grows another hop in that direction |
| click a row that is already open, or the background | nothing: a row click never closes the map, because the map moves as it opens and the next click may land beside the row you meant |
| click a chip on the trail | steps back to that row |
| the **whole map** chip, or the panel's × | back to the whole map |
| click a row in the panel | opens that row and centres the map on it |
| double-click the background, or **fit** | fits what is on screen |

Opening a row is the same edges read both ways. `Sweden` opens two rows that name it,
`object(Sweden)` and `region(Sweden)`; open `region(Sweden)` and the rows that name it
join — `population(region(Sweden), …)` and `gdp(…, region(Sweden), …)`; open
`population(…)` and what it names joins on the other side — `time_range(…)`,
`value(1000.0)` and its verb `population(value(value), …)`. Nothing stops there: open
`start_time(30000.0)` and a column appears to the left of the one it was in, and open a
thing used as a verb — `gdp`, say — and every row that uses it opens to the right. The
trail at the top reads `clicked Sweden › region(Sweden) › population(…)`; chips step back,
the rows you can open next are drawn with a dashed ring, and **whole map** is the way out.

A row is also a relation of the entity it states, whatever its arguments are, so opening
it brings the rest of that relation out on the right: every statement with the same verb.
Open `gdp(value(value), unit(unit), time_range(…), region(region))` and
`gdp(year(2030.0), unit(usd), region(Sweden), value(2000000.0))` comes out beside it, even
though the file never made one the type of the other — they are two rows of `gdp`, nothing
more, and the arguments beside them on the left are not compared. The panel lists the same
rows under **other gdp rows**. One `is(…)` row therefore opens the other fifteen, which is
what that relation is.

The walk is laid out in columns rather than wherever the spring put the rows: one column
per hop, so what a row names sits in the column to its left and what names it, and the rest
of its relation, in the column to its right — `Entity.edges()` and its verb left,
`Entity.relations()` and its family right — and the line between them runs nearly straight.
Rows in a column are ordered by whatever attaches them to the column before, so a sentence
stays beside its argument, and the camera fits the words, not just the shapes, and leaves
the panel and the trail their room. `ui/model.py` supplies the neighbours: the map does not
work out what names what, it reads it.

A name is drawn only where there is room for one: shapes win over names, names go in by
degree so the hubs keep theirs, and only what the camera is showing competes — so
zooming in is how you read the dense part of the map. A name that lost is still there on
hover, on click and in the panel. The search box matches against the sentences.

The **verb edges** chip turns the dashed edges off, which leaves the map of things and
the statements that name them. **N unnamed** parks the rows no statement names — the same
ones the gaps tab reports — into a row below the map, so the graph stays about the edges.

## Reading one row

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

## Classes and their instances

A class is not stored anywhere. A thing becomes a class the moment a statement puts
something in it: `is(X, Y)` or `instance_of(X, Y)`, with X the member and Y the class.
Both spellings count, so `is(country, class)` makes `country` a class and
`instance_of(Sweden, country)` makes Sweden one of them — listed once, with both verbs
named, rather than once per statement.

The **classes** tab is every thing something is in, with its instances as chips. A
class's own page carries the same list in full, plus **is a** — the classes it belongs
to — and **＋ instance**, which opens the composer with the membership verb and the
class already filled in. Type a name that is not in the file and the composer offers to
create it, so adding "Norway is a country" is one line of typing.

Nothing is transitive: `subclass(A, B)` and `is(x, A)` do not put x in B. The file has
no rule that would let the UI infer it, and inventing one would be the UI deciding what
a statement means.

## Search

The box in the top right matches every row — a thing's name and its definition, and a
statement's sentence — and offers the closest eight underneath it. `↑` `↓` to move,
`Enter` to open, `Escape` to drop it. What opening does depends on where you are: on the
map it selects and centres that row and stays on the map; anywhere else it opens the
row's page. Typing also filters the list on the left, and fades what does not match on the
map.

## A field's values

A verb with arguments is a field. `has_value(object(object), property(property),
value(value))` declares the three arguments of `has_value`; every statement that uses it
as its verb is one of that field's values, and its page lays them out as a table — one row
per statement, one column per argument, headed by the field's own arguments. Clicking a
cell opens that row; clicking a row opens the statement.

The same table appears on a bare verb's page, in position order (`#1`, `#2`, …) until a
`relation_args` statement names the arguments.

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
    ui/model.py     how a row reads and what it is in: Entity.toStr, edges, relations
    ui/serve.py     the HTTP server: static files, /api/state, /api/mutate
    ui/index.html   the shell
    ui/app.js       render + post; it never decides what a thing is
    ui/graph.js     the map: the same rows, laid out and drawn, one hop at a time; no library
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
