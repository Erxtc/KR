/* Knowledge Router UI.
 *
 * Two tables: entity and relation_argument. `entity` holds both shapes - a thing (a
 * name and a definition) and a statement (a verb and the hash of its arguments), never
 * both and never neither, as the CHECK on the table says. So a statement is a row like
 * any other, with an id, and another statement can take it as an argument.
 *
 * This file never decides what a row *is*: it reads the shape and draws the statements
 * that name it. A class and a verb are stored nowhere - `is(country, class)` is what
 * makes country a class, and a thing is a verb only because statements use it as one.
 *
 * A statement is identified by its verb and the set of its arguments, hashed. The
 * arguments are drawn in the order they were written, which is how the database hands
 * them back and nothing more - the order is not part of the statement.
 */

const S = {
  data: null,
  view: "statements",
  sel: null, // {kind: "thing"|"statement"|"issue", id}
  filter: "",
  hits: [], // what the search box is offering, in order
  hit: -1, // which of them is under the arrow keys
  mode: "call", // how a statement is drawn: verb(name: argument) or verb(argument)
  dialog: "thing", // what the new-thing dialog is currently making
};

const VIEWS = ["graph", "statements", "relations", "classes", "things", "gaps"];

const $ = (sel) => document.querySelector(sel);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- server ---------- */

async function load() {
  const res = await fetch("/api/state");
  if (!res.ok) throw new Error(`state: ${res.status}`);
  S.data = await res.json();
  return S.data;
}

async function mutate(op, body = {}) {
  const res = await fetch("/api/mutate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...body }),
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.error || `mutate: ${res.status}`);
  S.data = payload;
  return payload;
}

const things = () => S.data.things;
const statements = () => S.data.statements;
const verbs = () =>
  things()
    .filter((e) => e.verbs)
    .sort((a, b) => b.verbs - a.verbs || a.name.localeCompare(b.name));
const thingById = (id) => things().find((e) => e.id === id);
const statementById = (id) => statements().find((s) => s.id === id);
const statementsWith = (id) => statements().filter((s) => s.args.some((a) => a.id === id));
const statementsOf = (id) => statements().filter((s) => s.verb_id === id);
const sigOfThing = (id) => (S.data.signatures || {})[id] || null;
/** The things in this class, and the verbs that say so. */
const membersOf = (id) => (S.data.members || {})[id] || [];
/** The classes this thing is in. */
const classesOf = (id) => (S.data.classes_of || {})[id] || [];
/** A class is anything something is in - there is no class table, so this is a filter. */
const classes = () => things().filter((e) => e.members).sort((a, b) => b.members - a.members || a.name.localeCompare(b.name));

/* ---------- a statement: verb(argument, argument) ---------- */

function link(id, name, cls) {
  return `<a class="${cls}" href="#/thing/${id}">${esc(name)}</a>`;
}

/** How deep to expand a statement that is an argument of another one. */
const NEST = 3;

function argHTML(a, depth = 0) {
  if (a.kind === "gone") {
    // the row it named is no longer in the entity table; the argument is still here
    return `<span class="gone" title="id ${esc(a.id)} is gone">?${esc(a.id.slice(-6))}</span>`;
  }
  if (a.kind === "statement") {
    // an argument that is itself a claim: read it as the claim, not as a pointer to one
    const inner = depth < NEST ? statementById(a.id) : null;
    if (!inner) {
      return `<a class="stmtref" href="#/statement/${a.id}" title="a statement, used as an argument">${esc(a.label)}</a>`;
    }
    // no anchor around it: the links inside are the way into it
    return `<span class="stmtref nested" title="a statement, used as an argument">${stmtHTML(inner, depth + 1)}</span>`;
  }
  if (a.name == null && a.number != null) {
    // a number is a row too, and it carries the number instead of a name
    return `<a class="num" href="#/thing/${a.id}" title="a number">${esc(String(a.number))}</a>`;
  }
  return link(a.id, a.name, "ent");
}

function verbHTML(s) {
  if (s.verb_kind === "statement") {
    const inner = statementById(s.verb_id);
    return inner
      ? `<span class="stmtref nested" title="a statement, used as a verb">${plainHTML(inner, NEST)}</span>`
      : `<span class="gone" title="this verb is a statement that is gone">${esc(s.verb)}</span>`;
  }
  if (s.verb_kind === "gone") return `<span class="gone" title="this verb is gone">${esc(s.verb)}</span>`;
  return link(s.verb_id, s.verb, "verb");
}

/** The argument names the file declares for this statement's verb, if any. */
function sigOf(s) {
  return sigOfThing(s.verb_id);
}

/** A name the file gives to an argument that this statement does not hold. */
function offBindings(s) {
  return (s.bindings || []).filter((b) => !b.fits);
}

/** Declared arguments and written arguments disagree: the expression does not fit. */
function misfit(s) {
  return Boolean(sigOf(s)) && !s.fits;
}

/** verb(argument, argument) - the row as the table holds it. */
function plainHTML(s, depth = 0) {
  const args = s.args.map((a) => argHTML(a, depth)).join(`<span class="comma">, </span>`);
  return `${verbHTML(s)}<span class="paren">(</span>${args}<span class="paren">)</span>`;
}

/** verb(name: argument, name: argument) - the row read as a function of its arguments. */
function callHTML(s, depth = 0) {
  const sig = sigOf(s);
  const parts = s.args.map((a, i) => {
    const key = a.role
      ? `<span class="kw">${esc(a.role)}</span>`
      : `<span class="kw off" title="${sig ? "the declaration does not name this position" : "this verb's arguments are not declared"}">#${i + 1}</span>`;
    return `${key}<span class="colon">: </span>${argHTML(a, depth)}`;
  });
  return `${verbHTML(s)}<span class="paren">(</span>${parts.join(`<span class="comma">, </span>`)}<span class="paren">)</span>`;
}

function stmtHTML(s, depth = 0) {
  return S.mode === "call" ? callHTML(s, depth) : plainHTML(s, depth);
}

/** The one-line summary under a statement: how much is wrong with it, in order of severity. */
function stmtMeta(s) {
  const meta = [`${s.args.length} argument${s.args.length === 1 ? "" : "s"}`];
  if (s.holes) meta.push(`${s.holes} gone`);
  if (misfit(s)) meta.push(`${sigOf(s).roles.length} declared`);
  const off = offBindings(s).length;
  if (off) meta.push(`${off} name${off === 1 ? "s" : ""} nothing`);
  return meta;
}

function stmtWarn(s) {
  return Boolean(s.holes || s.verb_kind === "gone" || misfit(s) || offBindings(s).length);
}

function stmtCard(s) {
  const meta = stmtMeta(s);
  const warn = stmtWarn(s);
  return `<div class="stmt${warn ? " warn" : ""}" data-act="open-statement" data-id="${s.id}">
    <span class="line">${stmtHTML(s)}</span>
    <span class="sub${warn ? " warn" : ""}">${esc(meta.join(" · "))}</span>
  </div>`;
}

/* ---------- routing ---------- */

function parseHash() {
  const [kind, id] = location.hash.replace(/^#\/?/, "").split("/");
  if (kind === "thing" && id) {
    S.view = "things";
    S.sel = { kind: "thing", id };
    return;
  }
  if (kind === "verb" && id) {
    S.view = "relations";
    S.sel = { kind: "thing", id };
    return;
  }
  if (kind === "class" && id) {
    S.view = "classes";
    S.sel = { kind: "thing", id };
    return;
  }
  if (kind === "statement" && id) {
    S.view = "statements";
    S.sel = { kind, id };
    return;
  }
  if (kind === "issue" && id) {
    S.view = "gaps";
    S.sel = { kind, id };
    return;
  }
  S.view = VIEWS.includes(kind) ? kind : "statements";
  S.sel = null;
}

function go(kind, id) {
  location.hash = id ? `#/${kind}/${id}` : `#/${kind}`;
}

/* ---------- chrome ---------- */

function renderChrome() {
  const d = S.data;
  $("#nGraph").textContent = d.counts.rows;
  $("#nStatements").textContent = d.counts.statements;
  $("#nRelations").textContent = verbs().length;
  $("#nClasses").textContent = classes().length;
  $("#nThings").textContent = d.counts.things;
  $("#nIssues").textContent = d.issues.length;
  $("#nIssues").classList.toggle("warn", d.issues.some((i) => i.level === "warn"));

  for (const tab of document.querySelectorAll(".tab")) {
    tab.setAttribute("aria-selected", String(tab.dataset.view === S.view));
  }

  const mode = $("#modeBtn");
  mode.textContent = S.mode === "call" ? "f(name: x)" : "f(x)";
  mode.setAttribute("aria-pressed", String(S.mode === "call"));
  mode.title =
    S.mode === "call" ? "drawn as a function of its named arguments — click for the plain call" : "drawn as a plain call — click for named arguments";

  const composing = S.view === "statements" || S.view === "relations" || S.view === "graph";
  $("#newBtn").textContent = composing ? "＋ state a relation" : "＋ new thing";

  const n = d.counts;
  $("#sideFoot").innerHTML =
    `${n.statements} statements · ${n.things} things<br>` +
    `${n.arguments} arguments${n.holes ? ` · <span class="warn-text">${n.holes} pointing at nothing</span>` : ""}<br>` +
    `${n.rows} rows in one table<br>` +
    `<span title="${esc(d.db)}">${esc(d.db.split(/[\\/]/).pop())}</span>`;
}

/* ---------- list ---------- */

function issueRows() {
  return S.data.issues.map((issue, index) => ({ id: String(index), title: issue.title, meta: issue.detail, issue }));
}

function rows() {
  const q = S.filter.trim().toLowerCase();
  const hit = (...fields) => !q || fields.some((f) => String(f || "").toLowerCase().includes(q));

  if (S.view === "gaps") {
    return issueRows()
      .filter((r) => hit(r.title, r.meta))
      .map((r) => ({ id: r.id, title: r.title, meta: r.meta, level: r.issue.level }));
  }
  if (S.view === "relations") {
    return verbs()
      .filter((e) => hit(e.name, e.definition))
      .map((e) => {
        const sig = sigOfThing(e.id);
        const mine = statementsOf(e.id);
        const bad = mine.filter(stmtWarn).length;
        return {
          id: e.id,
          title: e.name,
          meta: `${sig ? `(${sig.roles.join(", ")})` : "no declared arguments"} · ${mine.length} statement${mine.length === 1 ? "" : "s"}`,
          tag: bad ? `${bad} odd` : "",
          warn: bad > 0,
        };
      });
  }
  if (S.view === "classes") {
    return classes()
      .filter((e) => hit(e.name, e.definition, ...membersOf(e.id).map((m) => m.label)))
      .map((e) => {
        const members = membersOf(e.id);
        return {
          id: e.id,
          title: e.name,
          meta: `${members.length} instance${members.length === 1 ? "" : "s"} · ${members
            .slice(0, 4)
            .map((m) => m.label)
            .join(", ")}${members.length > 4 ? ", …" : ""}`,
          tag: "",
        };
      });
  }
  if (S.view === "things") {
    return things()
      .filter((e) => hit(e.name, e.definition))
      .map((e) => ({
        id: e.id,
        title: e.name,
        meta: e.type === "number" ? "a number" : e.definition || "(no definition)",
        tag: [e.verbs ? `verb ×${e.verbs}` : "", e.members ? `class ×${e.members}` : ""].filter(Boolean).join(" · "),
        warn: !e.mentions,
      }));
  }
  return statements()
    .filter((s) => hit(s.label, s.verb))
    .map((s) => ({
      id: s.id,
      title: s.label,
      html: stmtHTML(s),
      meta: stmtMeta(s).join(" · "),
      warn: stmtWarn(s),
    }));
}

function renderList() {
  const list = rows();
  $("#listTitle").textContent = S.view;
  $("#listCount").textContent = list.length;

  if (!list.length) {
    $("#list").innerHTML = `<div class="empty">nothing</div>`;
    return;
  }
  $("#list").innerHTML = list
    .map((r) => {
      const selected = S.sel && S.sel.id === r.id ? ' aria-selected="true"' : "";
      const title =
        r.html ||
        `<span class="nm">${esc(r.title)}</span>${r.tag ? `<span class="kind">${esc(r.tag)}</span>` : ""}`;
      return `<div class="row${r.warn || r.level === "warn" ? " warn" : ""}" role="option"${selected} data-act="open-row" data-id="${esc(r.id)}">
        <span class="t">${title}</span>
        <span class="m">${esc(r.meta)}</span>
      </div>`;
    })
    .join("");
}

/* ---------- search: any row, by name or by what it says ---------- */

function searchHits() {
  const q = S.filter.trim().toLowerCase();
  if (!q) return [];
  const hits = [];
  const kindOfThing = (e) => (e.type === "number" ? "number" : e.verbs ? "verb" : e.members ? "class" : "thing");

  for (const e of things()) {
    const name = String(e.name).toLowerCase();
    const definition = String(e.definition || "").toLowerCase();
    if (!name.includes(q) && !definition.includes(q)) continue;
    hits.push({
      rank: name === q ? 0 : name.startsWith(q) ? 1 : 2,
      kind: kindOfThing(e),
      id: e.id,
      open: "thing",
      label: e.name,
      meta: e.definition || "",
    });
  }

  for (const s of statements()) {
    if (!`${s.str || ""} ${s.label}`.toLowerCase().includes(q)) continue;
    hits.push({
      rank: 2,
      kind: "statement",
      id: s.id,
      open: "statement",
      label: s.str || s.label,
      meta: `${s.args.length} argument${s.args.length === 1 ? "" : "s"}`,
    });
  }

  // the shortest of the best first: typing "swed" should offer Sweden before Sweden's GDP
  return hits.sort((a, b) => a.rank - b.rank || a.label.length - b.label.length).slice(0, 8);
}

function hideHits() {
  S.hits = [];
  S.hit = -1;
  const box = $("#hits");
  box.hidden = true;
  box.innerHTML = "";
}

function renderHits() {
  const box = $("#hits");
  S.hits = searchHits();
  if (!S.hits.length) return hideHits();
  if (S.hit >= S.hits.length) S.hit = S.hits.length - 1;
  box.innerHTML = S.hits
    .map(
      (h, i) => `<button type="button" class="hit${i === S.hit ? " on" : ""}" data-hit="${i}">
        <span class="k">${esc(h.kind)}</span>
        <span class="l">${esc(h.label)}</span>
        <span class="m">${esc(h.meta)}</span></button>`
    )
    .join("");
  box.hidden = false;
}

function openHit(index) {
  const h = S.hits[index];
  if (!h) return;
  hideHits();
  // on the map a hit is a row to walk to; anywhere else it is a page
  if (S.view === "graph" && typeof Graph !== "undefined" && Graph.focus(h.id)) return;
  go(h.open, h.id);
}

/* ---------- detail ---------- */

function section(head, count, body, aside = "") {
  return `<div class="sect">
    <div class="sect-head"><h2>${esc(head)}</h2><span class="n">${count}</span><span class="spacer"></span>${aside}</div>
    ${body}
  </div>`;
}

function overviewHTML() {
  const c = S.data.counts;
  const warns = S.data.issues.filter((i) => i.level === "warn").length;
  const hole = statements().flatMap((s) => s.args).find((a) => a.kind === "gone");
  const rv = (S.data.role_verbs || ["relation_args"])[0];
  return `
  <div class="crumb">knowledge router</div>
  <h1>${c.statements} statements, ${c.things} things, one table</h1>
  <p class="definition">There are only entities. A row is either a thing - a name and a definition - or a statement: a verb and the hash of its arguments. Never both, never neither, and the CHECK on the table says so. So a statement is a thing too, with its own id, and another statement can take it as an argument.</p>
  ${section(
    "read this as",
    6,
    `<div class="legend-list">
      <div><span class="verb">is</span><span class="paren">(</span><span class="kw">predicate</span><span class="colon">: </span><span class="ent">Sweden</span><span class="comma">, </span><span class="kw off">#2</span><span class="colon">: </span><span class="ent">country</span><span class="paren">)</span> — a statement read as a function. The names come from the file, not from this page.</div>
      <div>A verb's arguments are named by a <span class="verb">${esc(rv)}</span> statement: <span class="verb">${esc(rv)}</span><span class="paren">(</span><span class="ent">has_attribute</span><span class="comma">, </span><span class="ent">Entity</span><span class="comma">, </span><span class="ent">attribute</span><span class="paren">)</span> declares the two arguments of <span class="ent">has_attribute</span>. One statement's argument can be named on its own: <span class="verb">${esc(rv)}</span><span class="paren">(</span>statement<span class="comma">, </span><span class="ent">role</span><span class="comma">, </span><span class="ent">value</span><span class="paren">)</span>. Nothing enforces either.</div>
      <div><span class="kw off">#2</span> — an argument the declaration does not name, because there is none or it is shorter than the statement.</div>
      <div><span class="warn-text">a name the statement cannot hold</span> — a binding such as <span class="kw">object</span><span class="colon">: </span><span class="ent">attribute</span> where nothing in the statement is <span class="ent">attribute</span>. That is a false expression, not a name.</div>
      ${hole ? `<div><span class="gone">?${esc(hole.id.slice(-6))}</span> — an argument that names an id the entity table does not have.</div>` : ""}
      <div><span class="pill">${warns}</span> warning${warns === 1 ? " is a statement" : "s are statements"} the file cannot back up — the gaps tab lists them.</div>
    </div>`
  )}`;
}

function thingsHTML() {
  const verbs = things()
    .filter((e) => e.verbs)
    .sort((a, b) => b.verbs - a.verbs);
  const chips = verbs
    .map((e) => {
      const sig = (S.data.signatures || {})[e.id];
      const misfits = sig ? statementsOf(e.id).filter(misfit).length : 0;
      return `<div class="chip${misfits ? " gap-warn" : ""}"><div class="topline">${link(e.id, e.name, "nm")}${
        sig ? `<span class="sig">(${esc(sig.roles.join(", "))})</span>` : `<span class="sig off">(#1, #2, …)</span>`
      }</div>
        <div class="sub${misfits ? " warn" : ""}">${e.verbs} statement${e.verbs === 1 ? "" : "s"}${
          misfits ? ` · ${misfits} do not fit` : ""
        }</div></div>`;
    })
    .join("");
  return `
  <div class="crumb">things</div>
  <h1>${S.data.counts.things} things</h1>
  <p class="definition">A thing is a name and a definition, and nothing else is stored about it - no type, no parent, no members. What a thing is comes from the statements that name it: <span class="ent">country</span> is a class only because something says
    <span class="verb">is</span><span class="paren">(</span><span class="ent">country</span><span class="comma">, </span><span class="ent">class</span><span class="paren">)</span>, and a thing is a verb only because statements use it as one. The ${S.data.counts.statements} statements are rows in this same table, listed under their own tab because they are read as sentences.</p>
  ${section(
    "used as a verb",
    verbs.length,
    verbs.length ? `<div class="chips">${chips}</div>` : `<div class="sect note">Nothing is used as a verb yet.</div>`,
    `<span class="hint">a name in brackets is what the file declares the verb's arguments to be</span>`
  )}`;
}

function relationsHTML() {
  const list = verbs();
  const cards = list
    .map((e) => {
      const sig = sigOfThing(e.id);
      const mine = statementsOf(e.id);
      const bad = mine.filter(stmtWarn).length;
      return `<div class="relcard${bad ? " gap-warn" : ""}">
        <div class="topline">${link(e.id, e.name, "nm")}<span class="sig">${sig ? `(${esc(sig.roles.join(", "))})` : "(#1, #2, …)"}</span></div>
        <div class="sub${bad ? " warn" : ""}">${mine.length} statement${mine.length === 1 ? "" : "s"}${bad ? ` · ${bad} odd` : ""}</div>
        <div class="acts"><button class="btn tiny" data-act="compose" data-id="${e.id}">＋ state one</button></div>
      </div>`;
    })
    .join("");
  const reaction = things().find((e) => e.name === "chemical_reaction");
  return `
  <div class="crumb">relations</div>
  <h1>${list.length} kinds of relation</h1>
  <p class="definition">A relation is a statement; its kind is the verb. Anything in the file can be a verb, and the file can say what a verb's arguments are called. Start one here — it is filled in with the kind you pick.
    ${reaction ? `<br>A <span class="ent">chemical_reaction</span> is a shape worth building in one go: <span class="verb">input</span>(…reactants) and <span class="verb">output</span>(…products) as its two arguments.` : ""}</p>
  <div class="addline">
    <button class="btn primary" data-act="compose">＋ state a relation</button>
    ${reaction ? `<button class="btn" data-act="reaction" data-id="${reaction.id}">＋ chemical reaction</button>` : ""}
  </div>
  ${section("kinds in use", list.length, list.length ? `<div class="relcards">${cards}</div>` : `<div class="sect note">Nothing is used as a verb yet.</div>`)}`;
}

function classesHTML() {
  const list = classes();
  const cards = list
    .map((e) => {
      const members = membersOf(e.id);
      const chips = members
        .map(
          (m) => `<div class="chip plain">
            ${m.kind === "statement" ? `<a class="stmtref" href="#/statement/${m.id}">${esc(m.label)}</a>` : link(m.id, m.label, "nm")}
            <div class="sub">${esc(m.verbs.join(" · "))}</div></div>`
        )
        .join("");
      return `<div class="relcard">
        <div class="topline">${link(e.id, e.name, "nm")}<span class="sig">${members.length}</span></div>
        <div class="chips">${chips}</div>
        <div class="acts"><button class="btn tiny" data-act="add-instance" data-id="${e.id}">＋ instance</button></div>
      </div>`;
    })
    .join("");
  const which = (S.data.membership || ["is"]).join(" / ");
  return `
  <div class="crumb">classes</div>
  <h1>${list.length} classes</h1>
  <p class="definition">A class is not a table or a type: it is just a thing that other things are in. <span class="verb">${esc(which)}</span> with this thing as the second argument is what puts something in it, so every class here is a thing some statement names, and every instance is a statement that says so.</p>
  ${section("who is in what", list.length, list.length ? `<div class="relcards">${cards}</div>` : `<div class="sect note">Nothing is in anything yet.</div>`)}`;
}

function statementHTML(s) {
  const verb = s.verb_kind === "thing" ? thingById(s.verb_id) : null;
  const named = statementsWith(s.id);
  const values = statementsOf(s.id); // what is stated with this row as its verb: its field
  const sig = sigOf(s);
  const slots = s.args
    .map(
      (a, i) => `<div class="slot"><span class="pos">${i + 1}</span><span class="arg">${argHTML(a)}</span></div>`
    )
    .join("");
  return `
  <div class="crumb">statement · an entity</div>
  <div class="head">
    <div class="grow">
      <h1 class="long">${callHTML(s)}</h1>
      <p class="aswritten">as written: ${plainHTML(s)}</p>
    </div>
    <div class="head-actions">
      <button class="btn danger" data-act="del-statement" data-id="${s.id}">delete</button>
    </div>
  </div>
  ${section(
    "signature",
    s.bindings.length + (sig ? sig.roles.length : 0),
    [
      sig
        ? `<p class="note">${esc(s.verb)} is declared to take <b>${esc(sig.roles.join(", "))}</b> by
            <a href="#/statement/${sig.from}">${esc(sig.from_label)}</a>.${
              misfit(s)
                ? `<br><span class="warn-text">This statement has ${s.args.length} argument${s.args.length === 1 ? "" : "s"}, so it cannot be read as that function.</span>`
                : ""
            }</p>`
        : `<p class="note">Nothing declares what <b>${esc(s.verb)}</b>'s arguments are called, so they read
            <span class="kw off">#1</span>, <span class="kw off">#2</span>. A statement
            ${(S.data.role_verbs || []).slice(0, 1).map((v) => `<span class="verb">${esc(v)}</span>`).join("")}
            <span class="paren">(</span><span class="ent">${esc(s.verb)}</span><span class="comma">, </span><span class="ent">name</span><span class="paren">)</span>
            would declare them.</p>`,
      ...s.bindings.map(
        (b) =>
          `<p class="note">Its <span class="kw">${esc(b.role)}</span> is <b>${esc(b.value)}</b>, by
            <a href="#/statement/${b.from}">${esc(b.from_label)}</a>.${
              b.fits ? "" : `<br><span class="warn-text">${esc(b.value)} is not one of this statement's arguments.</span>`
            }</p>`
      ),
    ].join("")
  )}
  ${section(
    "verb",
    1,
    verb
      ? `<div class="chips"><div class="chip"><div class="topline">${link(verb.id, verb.name, "nm")}</div><div class="sub">${esc(verb.definition)}</div></div></div>`
      : s.verb_kind === "statement"
        ? `<div class="sect note">The verb is itself a statement: ${plainHTML(statementById(s.verb_id) || { verb: s.verb, verb_kind: "gone", args: [] })}</div>`
        : `<div class="sect note">The verb row is gone. The statement still points at its id.</div>`
  )}
  ${section(
    "arguments",
    s.args.length,
    s.args.length
      ? `<div class="slots big">${slots}</div>`
      : `<div class="sect note">No arguments: this asserts nothing.</div>`,
    `<span class="hint">a set — the order is how they were written, not what they mean</span>`
  )}
  ${values.length ? fieldHTML(s, values) : ""}
  ${section(
    "identity",
    1,
    `<p class="note">sha256 of the verb id and the sorted argument ids. Two statements with the same verb and the same arguments have this same hash, so there is only ever one row:
      <br><span class="hash">${esc(s.hash)}</span>
      <br>This row is also an entity, with id <span class="hash">${esc(s.id)}</span>. Another statement can take it as an argument — that is how one claim becomes something the file can talk about.</p>`
  )}
  ${section("named by", named.length, named.length ? `<div class="stmts">${named.map(stmtCard).join("")}</div>` : `<div class="sect note">No statement takes this one as an argument.</div>`)}`;
}

/* ---------- a field: one row per statement, one column per argument ---------- */

/** An argument read short: a name, a number, or the sentence a statement was written as. */
function cellText(a) {
  if (!a) return "";
  if (a.kind === "gone") return "?" + a.id.slice(-6);
  if (a.kind === "statement") {
    const s = statementById(a.id);
    return s ? s.str || s.label : a.label;
  }
  return a.name == null ? String(a.number) : a.name;
}

function cellHTML(a) {
  const text = esc(cellText(a));
  if (a.kind === "gone") return `<span class="gone">${text}</span>`;
  if (a.kind === "statement") return `<a class="stmtref" href="#/statement/${a.id}">${text}</a>`;
  return a.name == null ? `<a class="num" href="#/thing/${a.id}">${text}</a>` : link(a.id, a.name, "ent");
}

/**
 * A verb with arguments is a field, and its statements are that field's values: one row
 * each, one column per argument, headed by what the file calls that argument when it
 * says so and by position when it does not.
 */
function valuesHTML(rows, names, hint) {
  const columns = Math.max(rows.reduce((most, s) => Math.max(most, s.args.length), 0), names.length);
  const head = Array.from(
    { length: columns },
    (_, i) => `<th${names[i] ? "" : ' class="off"'}>${esc(names[i] || `#${i + 1}`)}</th>`
  ).join("");

  const body = [...rows]
    .sort((a, b) => cellText(a.args[0]).localeCompare(cellText(b.args[0])))
    .map((s) => {
      const cells = Array.from({ length: columns }, (_, i) => `<td>${s.args[i] ? cellHTML(s.args[i]) : ""}</td>`).join("");
      return `<tr${stmtWarn(s) ? ' class="warn"' : ""} data-act="open-statement" data-id="${s.id}">${cells}</tr>`;
    })
    .join("");

  return section(
    "values",
    rows.length,
    `<table class="vals"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`,
    `<span class="hint">${esc(hint)} · one row per statement</span>`
  );
}

/** The field a verb states, column for column. */
function fieldHTML(field, rows) {
  // a statement field hands its own arguments down as the columns; a bare verb has a
  // declaration if the file made one, and positions if it did not
  const sig = field.args ? null : sigOfThing(field.id);
  const names = field.args ? field.args.map(cellText) : sig ? sig.roles : [];
  const hint = field.args
    ? "the field's arguments, one column each"
    : sig
      ? `declared (${sig.roles.join(", ")}) by ${sig.from_label}`
      : "arguments not declared, so they read by position";
  return valuesHTML(rows, names, hint);
}

function thingHTML(e) {
  const asVerb = statementsOf(e.id);
  const asArg = statementsWith(e.id);
  const inClasses = classesOf(e.id);
  const instances = membersOf(e.id);
  const isNumber = e.type === "number";
  const card = (list, empty) =>
    list.length ? `<div class="stmts">${list.map(stmtCard).join("")}</div>` : `<div class="sect note">${esc(empty)}</div>`;

  const crumb = instances.length
    ? `class · ${instances.length} instance${instances.length === 1 ? "" : "s"}`
    : isNumber
      ? "number"
      : asVerb.length
        ? "relation · a thing used as a verb"
        : "thing";

  return `
  <div class="crumb">${crumb}</div>
  <div class="head">
    <div class="grow"><h1>${esc(e.name)}</h1></div>
    <div class="head-actions">
      ${instances.length ? `<button class="btn" data-act="add-instance" data-id="${e.id}">＋ instance</button>` : ""}
      ${asVerb.length ? `<button class="btn" data-act="compose" data-id="${e.id}">＋ state one</button>` : ""}
      <button class="btn danger" data-act="del-thing" data-id="${e.id}">delete</button>
    </div>
  </div>
  <p class="definition${e.definition ? "" : " missing"}">${
    isNumber ? `a number: ${esc(e.name)}` : esc(e.definition || "no definition written")
  }</p>

  ${
    isNumber
      ? ""
      : section(
          "name and definition",
          2,
          `<div class="fieldline"><input id="nameInput" value="${esc(e.name)}" spellcheck="false" />
       <button class="btn" data-act="save-thing" data-id="${e.id}">save</button></div>
     <div class="def-edit"><textarea id="defInput" rows="2" spellcheck="false">${esc(e.definition)}</textarea></div>
     <p class="note">The definition is what the file refuses to duplicate; the name is only a handle, so two things may share one.</p>`
        )
  }
  ${instancesHTML(e, instances)}
  ${isAHTML(e, inClasses)}
  ${signatureSection(e, asVerb)}
  ${
    asVerb.length
      ? fieldHTML(e, asVerb)
      : section("used as a verb", 0, `<div class="sect note">Nothing uses it as a verb.</div>`)
  }
  ${section("named as an argument", asArg.length, card(asArg, "No statement names it."))}`;
}

/** Who is in this class: one chip per member, and the verbs that put it there. */
function instancesHTML(e, instances) {
  if (!instances.length) {
    return section(
      "instances",
      0,
      `<p class="note">Nothing is in it. A class is just a thing that things are in:
        <span class="ent">is</span> or <span class="ent">instance_of</span> with this as the second argument.</p>`
    );
  }
  const chips = instances
    .map(
      (m) => `<div class="chip plain">
        ${m.kind === "statement" ? `<a class="stmtref" href="#/statement/${m.id}">${esc(m.label)}</a>` : link(m.id, m.label, "nm")}
        <div class="sub">${esc(m.verbs.join(" · "))}</div></div>`
    )
    .join("");
  return section(
    "instances",
    instances.length,
    `<div class="chips">${chips}</div>`,
    `<span class="hint">${esc((S.data.membership || []).join(" / "))}</span>`
  );
}

/** What this thing is: the classes it is in, each with the verb that says so. */
function isAHTML(e, inClasses) {
  if (!inClasses.length) return "";
  const chips = inClasses
    .map(
      (c) => `<div class="chip plain">
        ${c.kind === "statement" ? `<a class="stmtref" href="#/statement/${c.id}">${esc(c.label)}</a>` : link(c.id, c.label, "nm")}
        <div class="sub">${esc(c.verbs.join(" · "))}</div></div>`
    )
    .join("");
  return section("is a", inClasses.length, `<div class="chips">${chips}</div>`);
}

/** What this verb's arguments are called, if the file says - and who disagrees. */
function signatureSection(e, asVerb) {
  if (!asVerb.length) return "";
  const sig = (S.data.signatures || {})[e.id];
  const rv = (S.data.role_verbs || ["relation_args"])[0];
  if (!sig) {
    return section(
      "arguments",
      0,
      `<p class="note">No statement declares what this verb's arguments are called, so they read
        <span class="kw off">#1</span>, <span class="kw off">#2</span>. A statement
        <span class="verb">${esc(rv)}</span><span class="paren">(</span><span class="ent">${esc(e.name)}</span><span class="comma">, </span><span class="ent">name</span><span class="paren">)</span> would declare them.</p>`
    );
  }
  const misfits = asVerb.filter(misfit);
  const roles = sig.roles.length ? sig.roles.join(", ") : "nothing";
  return section(
    "arguments",
    sig.roles.length,
    `<div class="chips">${sig.roles
      .map((role) => `<div class="chip plain"><div class="topline"><span class="kw">${esc(role)}</span></div></div>`)
      .join("")}</div>
     <p class="note">Declared as <b>${esc(roles)}</b> by <a href="#/statement/${sig.from}">${esc(sig.from_label)}</a>.
     ${misfits.length
       ? `<br><span class="warn-text">${misfits.length} of its ${asVerb.length} statements do not have ${sig.roles.length} argument${sig.roles.length === 1 ? "" : "s"}.</span>`
       : `<br>Every statement of it fits.`}</p>`
  );
}

function gapsHTML() {
  const warn = S.data.issues.filter((i) => i.level === "warn");
  const note = S.data.issues.filter((i) => i.level === "note");
  const list = (issues) =>
    issues
      .map((i) => `<div class="issue ${i.level === "warn" ? "warn" : ""}" data-act="open-issue" data-id="${S.data.issues.indexOf(i)}">
        <span class="ttl">${esc(i.title)}</span><span class="det">${esc(i.detail)}</span></div>`)
      .join("");
  return `
  <div class="crumb">gaps</div>
  <h1>${warn.length} warnings, ${note.length} notes</h1>
  <p class="definition">What the file cannot say yet. A warning is something the statements do not back up; a note is something worth knowing before trusting a sentence.</p>
  ${section("warnings", warn.length, list(warn) || `<div class="sect note">none</div>`)}
  ${section("notes", note.length, list(note) || `<div class="sect note">none</div>`)}`;
}

function issueHTML(index) {
  const issue = S.data.issues[index];
  if (!issue) return overviewHTML();
  const ref = issue.ref ? (issue.ref.kind === "thing" ? `#/thing/${issue.ref.id}` : `#/statement/${issue.ref.id}`) : null;
  return `
  <div class="crumb">gap · ${esc(issue.level)}</div>
  <h1>${esc(issue.title)}</h1>
  <p class="definition">${esc(issue.detail)}</p>
  ${ref ? `<div class="addline"><a class="btn" href="${ref}">open it</a></div>` : ""}`;
}

function detailHTML() {
  if (S.sel?.kind === "statement") {
    const s = statementById(S.sel.id);
    if (s) return statementHTML(s);
  }
  if (S.sel?.kind === "thing") {
    const e = thingById(S.sel.id);
    if (e) return thingHTML(e);
  }
  if (S.sel?.kind === "issue") return issueHTML(Number(S.sel.id));
  if (S.view === "relations") return relationsHTML();
  if (S.view === "classes") return classesHTML();
  if (S.view === "gaps") return gapsHTML();
  if (S.view === "things") return thingsHTML();
  return overviewHTML();
}

/* ---------- one render ---------- */

function toast(message, bad = false) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.toggle("bad", bad);
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}

function render() {
  renderChrome();
  const detail = $("#detail");
  const mapping = S.view === "graph" && typeof Graph !== "undefined";
  document.body.classList.toggle("view-graph", mapping);
  if (mapping) {
    // the map is its own surface: no list beside it, and no page to scroll
    if (!detail.classList.contains("graphing")) {
      Graph.unmount();
      detail.innerHTML = "";
      detail.classList.add("graphing");
    }
    Graph.mount(detail, S.data);
    Graph.filter(S.filter);
    return;
  }
  graphOff();
  renderList();
  detail.innerHTML = detailHTML();
  detail.scrollTop = 0;
}

function graphOff() {
  if (typeof Graph === "undefined") return;
  Graph.unmount();
  $("#detail").classList.remove("graphing");
}

/* ---------- composing a relation ---------- */

const sameSet = (a, b) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
const roleVerbId = () => (things().find((t) => t.name === (S.data.role_verbs || ["relation_args"])[0]) || {}).id;
const byName = (text) => things().find((t) => t.name.toLowerCase() === String(text).trim().toLowerCase());
const bySentence = (text) => statements().find((s) => s.label.toLowerCase() === String(text).trim().toLowerCase());

function resolveValue(text) {
  const t = String(text).trim();
  if (!t) return null;
  const named = things().filter((e) => e.name.toLowerCase() === t.toLowerCase());
  if (named.length === 1) return named[0];
  if (named.length > 1) return { error: `${named.length} things are named "${t}"` };
  const said = statements().filter((s) => s.label.toLowerCase() === t.toLowerCase());
  if (said.length === 1) return said[0];
  return { error: `nothing is named "${t}"` };
}

function fillLists() {
  const hint = (e) => (e.verbs ? " · verb" : "");
  $("#verbList").innerHTML = things()
    .slice()
    .sort((a, b) => (b.verbs > 0) - (a.verbs > 0) || a.name.localeCompare(b.name))
    .map((e) => `<option value="${esc(e.name)}">${esc(e.definition)}${hint(e)}</option>`)
    .join("");
  $("#valueList").innerHTML =
    things()
      .map((e) => `<option value="${esc(e.name)}">${esc(e.definition)}</option>`)
      .join("") +
    statements()
      .map((s) => `<option value="${esc(s.label)}">a statement</option>`)
      .join("");
  $("#roleList").innerHTML = things()
    .map((e) => `<option value="${esc(e.name)}">${esc(e.definition)}</option>`)
    .join("");
}

function slotRow(role = "", value = "") {
  const row = document.createElement("div");
  row.className = "slot-edit";
  row.innerHTML = `
    <input class="role" list="roleList" autocomplete="off" spellcheck="false" placeholder="name" value="${esc(role)}" />
    <span class="colon">: </span>
    <input class="value" list="valueList" autocomplete="off" spellcheck="false" placeholder="a thing or a statement" value="${esc(value)}" />
    <button type="button" class="btn ghost tiny x" aria-label="remove">×</button>`;
  row.querySelector(".x").addEventListener("click", () => {
    row.remove();
    composePreview();
  });
  return row;
}

function composeState() {
  const verbText = $("#composeVerb").value.trim();
  const verb = verbText ? byName(verbText) : null;
  const sig = verb ? (S.data.signatures || {})[verb.id] : null;
  const rows = [...document.querySelectorAll("#composeSlots .slot-edit")].map((row) => {
    const roleText = row.querySelector(".role").value.trim();
    const valueText = row.querySelector(".value").value.trim();
    return { row, roleText, valueText, value: valueText ? resolveValue(valueText) : null };
  });
  return { verbText, verb, sig, rows };
}

function composePreview() {
  const st = composeState();
  const verb = st.verb
    ? `<span class="verb">${esc(st.verb.name)}</span>`
    : st.verbText
      ? `<span class="gone">${esc(st.verbText)}</span>`
      : `<span class="kw off">(verb)</span>`;

  const parts = st.rows.map((r, i) => {
    const role = r.roleText || (st.sig && st.sig.roles[i]) || null;
    const key = role
      ? `<span class="kw">${esc(role)}</span>`
      : `<span class="kw off" title="no name reaches this position">#${i + 1}</span>`;
    let value;
    if (!r.valueText) value = `<span class="kw off">?</span>`;
    else if (r.value && !r.value.error) value = `<span class="ent">${esc(r.value.name || r.value.label)}</span>`;
    else value = `<span class="gone">${esc(r.valueText)}</span>`;
    return `${key}<span class="colon">: </span>${value}`;
  });

  $("#composePreview").innerHTML = `${verb}<span class="paren">(</span>${parts.join(`<span class="comma">, </span>`)}<span class="paren">)</span>`;

  // what the verb declares, and whether this is already in the file
  const notes = [];
  if (st.verb) {
    notes.push(
      st.sig
        ? `${esc(st.verb.name)} is declared to take (${esc(st.sig.roles.join(", "))})`
        : `nothing declares what ${esc(st.verb.name)}'s arguments are called`
    );
  }
  const bad = st.rows.filter((r) => r.valueText && (!r.value || r.value.error));
  const ready = st.verb && st.rows.length && !bad.length && st.rows.every((r) => r.value);
  const existing =
    ready &&
    statements().find((s) => s.verb_id === st.verb.id && sameSet(s.args.map((a) => a.id), st.rows.map((r) => r.value.id)));

  let status;
  if (!st.verb) status = st.verbText ? `nothing is named "${esc(st.verbText)}"` : "pick a verb";
  else if (!st.rows.length) status = "an argument or two, then";
  else if (bad.length) status = esc(bad[0].value?.error || bad[0].valueText);
  else if (existing) status = `<span class="warn-text">already stated</span> — ${esc(existing.label)}`;
  else status = "not in the file yet";
  notes.push(status);

  $("#composeVerbHint").innerHTML = notes.join(" · ");
  $("#composeNote").innerHTML = "";
  $("#composeOk").textContent = existing ? "open it" : "state it";
  return { st, existing };
}

function openComposer(presetVerbId = null, presetValues = []) {
  fillLists();
  const preset = presetVerbId ? thingById(presetVerbId) : null;
  $("#composeVerb").value = preset ? preset.name : "";
  $("#composeSlots").innerHTML = "";
  const sig = preset ? (S.data.signatures || {})[preset.id] : null;
  const count = Math.max(sig ? sig.roles.length : 2, presetValues.length, 1);
  for (let i = 0; i < count; i += 1) {
    $("#composeSlots").appendChild(slotRow(sig ? sig.roles[i] : "", presetValues[i] || ""));
  }
  composePreview();
  const dialog = $("#composer");
  dialog.returnValue = "";
  // not modal: a thing can be created from inside it without losing what is typed
  if (!dialog.open) dialog.show();
  const firstEmpty = [...document.querySelectorAll("#composeSlots .value")].find((i) => !i.value);
  (firstEmpty || $("#composeVerb")).focus();
}

async function composeSubmit() {
  const { st, existing } = composePreview();
  try {
    if (!st.verb) throw new Error(st.verbText ? `nothing is named "${st.verbText}"` : "pick a verb");
    if (!st.rows.length) throw new Error("a relation needs at least one argument");
    const missing = st.rows.find((r) => !r.value || r.value.error);
    if (missing) throw new Error(missing.value?.error || `nothing is named "${missing.valueText}"`);
    if (existing) {
      go("statement", existing.id);
      $("#composer").close();
      return;
    }

    const args = st.rows.map((r) => r.value.id);
    await mutate("statement.create", { verb_id: st.verb.id, args });
    const made = statements().find((s) => s.verb_id === st.verb.id && sameSet(s.args.map((a) => a.id), args));

    // a name the declaration does not already give this position, for this one statement
    let named = 0;
    const roleVerb = roleVerbId();
    if (made && roleVerb) {
      for (let i = 0; i < st.rows.length; i += 1) {
        const typed = st.rows[i].roleText;
        if (!typed) continue;
        const declared = st.sig && st.sig.roles[i];
        if (declared && declared.toLowerCase() === typed.toLowerCase()) continue;
        const role = byName(typed);
        if (!role) continue; // a name that is not a thing cannot be a name
        await mutate("statement.create", { verb_id: roleVerb, args: [made.id, role.id, args[i]] });
        named += 1;
      }
    }
    $("#composer").close();
    if (made) go("statement", made.id);
    toast(named ? `stated, and named ${named} argument${named === 1 ? "" : "s"}` : "stated");
    render();
  } catch (err) {
    $("#composeNote").textContent = err.message;
    if (!$("#composer").open) $("#composer").show();
  }
}

/* ---------- one new thing ---------- */

function openThingDialog(name = "") {
  const dialog = $("#newDialog");
  $("#newNote").textContent = "";
  $("#newName").value = name;
  $("#newDef").value = "";
  dialog.returnValue = "";
  dialog.showModal();
  $("#newDef").focus();
}

async function createThing() {
  try {
    const name = $("#newName").value.trim();
    const definition = $("#newDef").value.trim();
    if (!name) throw new Error("a name is required");
    if (!definition) throw new Error("a definition is required - it is what identifies it");
    await mutate("entity.create", { name, definition });
    const made = things().find((e) => e.definition.trim().toLowerCase() === definition.toLowerCase());
    $("#newDialog").close();
    fillLists();
    if (made && S.pendingValue) {
      S.pendingValue.value = made.name;
      S.pendingValue = null;
      composePreview();
    } else if (made) {
      go("thing", made.id);
    }
    toast("created");
    render();
  } catch (err) {
    $("#newNote").textContent = err.message;
    if (!$("#newDialog").open) $("#newDialog").showModal();
  }
}

/* ---------- a chemical reaction ----------
 *
 *   chemical_reaction( input( chemical(H2O), chemical(H3O), temperature(293.15) ),
 *                      output( chemical(H5O) ) )
 *
 * The shape is a convention, like the role verbs: nothing declares it, the file just
 * says it. This builds exactly that, and every piece is idempotent, so running it on a
 * reaction that already exists states nothing new.
 */

function reactionRow(value = "") {
  const row = document.createElement("div");
  row.className = "slot-edit solo";
  row.innerHTML = `<input class="value" list="valueList" autocomplete="off" spellcheck="false" placeholder="H2O" value="${esc(value)}" />
    <button type="button" class="btn ghost tiny x" aria-label="remove">×</button>`;
  row.querySelector(".x").addEventListener("click", () => {
    row.remove();
    reactionPreview();
  });
  return row;
}

function openReaction() {
  fillLists();
  $("#reactants").innerHTML = "";
  $("#products").innerHTML = "";
  $("#reactants").appendChild(reactionRow());
  $("#products").appendChild(reactionRow());
  $("#condVerb").value = "";
  $("#condValue").value = "";
  $("#reactionNote").textContent = "";
  reactionPreview();
  const dialog = $("#reactionDialog");
  dialog.returnValue = "";
  if (!dialog.open) dialog.show();
}

const reactionInputs = (sel) =>
  [...document.querySelectorAll(`${sel} .slot-edit .value`)].map((i) => i.value.trim()).filter(Boolean);

function reactionPreview() {
  const reactants = reactionInputs("#reactants");
  const products = reactionInputs("#products");
  const condVerb = $("#condVerb").value.trim();
  const condValue = $("#condValue").value.trim();
  const inner = [
    ...reactants.map((n) => `chemical(${n})`),
    condVerb && condValue ? `${condVerb}(${condValue})` : "",
  ].filter(Boolean);
  const text =
    `chemical_reaction(` +
    `input(${inner.join(", ") || "…"}), ` +
    `output(${products.map((n) => `chemical(${n})`).join(", ") || "…"})` +
    `)`;
  $("#reactionPreview").textContent = text;
  $("#reactionNote").textContent =
    `not in the file yet — ${reactants.length} reactant${reactants.length === 1 ? "" : "s"}, ${products.length} product${
      products.length === 1 ? "" : "s"
    }${condVerb && condValue ? ", one condition" : ""}`;
}

async function buildReaction() {
  const created = [];
  const reactants = reactionInputs("#reactants");
  const products = reactionInputs("#products");
  const condVerb = $("#condVerb").value.trim();
  const condValue = $("#condValue").value.trim();

  async function thingNamed(name) {
    const found = byName(name);
    if (found) return found;
    await mutate("entity.create", { name, definition: name });
    const made = things().find((e) => e.name.toLowerCase() === name.toLowerCase());
    if (!made) throw new Error(`could not add ${name}`);
    created.push(name);
    return made;
  }

  async function statementWith(verbName, args) {
    if (!args.length) throw new Error(`${verbName} needs an argument`);
    const verb = await thingNamed(verbName);
    await mutate("statement.create", { verb_id: verb.id, args });
    const made = statements().find((s) => s.verb_id === verb.id && sameSet(s.args.map((a) => a.id), args));
    if (!made) throw new Error(`could not state ${verbName}`);
    return made;
  }

  try {
    if (!reactants.length) throw new Error("a reaction needs at least one reactant");
    if (!products.length) throw new Error("a reaction needs at least one product");

    const chemicals = [];
    for (const name of reactants) {
      const thing = await thingNamed(name);
      chemicals.push((await statementWith("chemical", [thing.id])).id);
    }
    const inputs = [...chemicals];
    if (condVerb && condValue) {
      const thing = await thingNamed(condValue);
      inputs.push((await statementWith(condVerb, [thing.id])).id);
    }
    const input = await statementWith("input", inputs);

    const outputs = [];
    for (const name of products) {
      const thing = await thingNamed(name);
      outputs.push((await statementWith("chemical", [thing.id])).id);
    }
    const output = await statementWith("output", outputs);

    const reaction = await statementWith("chemical_reaction", [input.id, output.id]);
    $("#reactionDialog").close();
    go("statement", reaction.id);
    toast(created.length ? `built it, and added ${created.join(", ")}` : "built it");
    render();
  } catch (err) {
    $("#reactionNote").textContent = err.message;
    if (!$("#reactionDialog").open) $("#reactionDialog").show();
  }
}

/* ---------- events ---------- */

document.addEventListener("click", async (e) => {
  if (!e.target.closest(".search")) hideHits();
  const tab = e.target.closest(".tab");
  if (tab) {
    go(tab.dataset.view);
    return;
  }
  if (e.target.closest("#newBtn")) {
    if (S.view === "statements" || S.view === "relations" || S.view === "graph") {
      const verb = S.view === "relations" && S.sel ? thingById(S.sel.id) : null;
      // on the map, the row you selected is the first argument of what you state next
      const picked = S.view === "graph" && typeof Graph !== "undefined" ? Graph.selection() : null;
      openComposer(verb ? verb.id : null, picked && picked.label ? [picked.label] : []);
    } else {
      openThingDialog();
    }
    return;
  }
  if (e.target.closest("#modeBtn")) {
    S.mode = S.mode === "call" ? "plain" : "call";
    render();
    return;
  }
  if (e.target.closest("#composeAddSlot")) {
    $("#composeSlots").appendChild(slotRow());
    composePreview();
    return;
  }
  if (e.target.closest("#addReactant")) {
    $("#reactants").appendChild(reactionRow());
    reactionPreview();
    return;
  }
  if (e.target.closest("#addProduct")) {
    $("#products").appendChild(reactionRow());
    reactionPreview();
    return;
  }
  if (e.target.closest("#composeNewThing")) {
    const row = e.target.closest(".slot-edit");
    S.pendingValue = row ? row.querySelector(".value") : null;
    const typed = row ? row.querySelector(".value").value.trim() : "";
    openThingDialog(typed);
    return;
  }
  const hit = e.target.closest("[data-act]");
  if (!hit) return;
  // a link inside a row is a destination of its own
  if (e.target.closest("a") && hit.dataset.act !== "open-issue") return;

  const { act, id } = hit.dataset;
  try {
    if (act === "open-row") {
      if (S.view === "gaps") go("issue", id);
      else if (S.view === "relations") go("verb", id);
      else if (S.view === "classes") go("class", id);
      else if (S.view === "things") go("thing", id);
      else go("statement", id);
    } else if (act === "open-statement") go("statement", id);
    else if (act === "open-issue") go("issue", id);
    else if (act === "compose") openComposer(id || null);
    else if (act === "add-instance") {
      const klass = thingById(id);
      const verb = (S.data.membership || ["is"]).map(byName).find(Boolean);
      if (!klass) return;
      openComposer(verb ? verb.id : null, ["", klass.name]);
    } else if (act === "reaction") openReaction();
    else if (act === "new-thing") openThingDialog();
    else if (act === "save-thing") {
      const entity = thingById(id);
      await mutate("entity.update", {
        id,
        name: $("#nameInput").value,
        definition: $("#defInput").value,
      });
      toast(`saved ${entity ? entity.name : ""}`.trim());
      render();
    } else if (act === "del-thing") {
      const entity = thingById(id);
      const used = statementsOf(id).length + statementsWith(id).length;
      const sure = confirm(
        `Delete ${entity.name}?\n\n${used} statement${used === 1 ? "" : "s"} name it, and they go too.`
      );
      if (!sure) return;
      await mutate("entity.delete", { id });
      go("things");
      toast("deleted");
    } else if (act === "del-statement") {
      const s = statementById(id);
      if (!confirm(`Delete ${s.label}?`)) return;
      await mutate("statement.delete", { id });
      go("statements");
      toast("deleted");
    }
  } catch (err) {
    toast(err.message, true);
  }
});

document.addEventListener("input", (e) => {
  if (e.target.closest("#composer")) composePreview();
  if (e.target.closest("#reactionDialog")) reactionPreview();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
    e.preventDefault();
    $("#q").focus();
  }
  if (e.key === "Escape" && $("#composer").open && !$("#newDialog").open) {
    $("#composer").close();
  }
});

$("#q").addEventListener("input", (e) => {
  S.filter = e.target.value;
  S.hit = -1;
  renderHits();
  if (S.view === "graph" && typeof Graph !== "undefined") Graph.filter(S.filter);
  else renderList();
});

$("#q").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!S.hits.length) return;
    e.preventDefault();
    S.hit = (S.hit + (e.key === "ArrowDown" ? 1 : -1) + S.hits.length) % S.hits.length;
    renderHits();
  } else if (e.key === "Enter") {
    if (!S.hits.length) return;
    e.preventDefault();
    openHit(S.hit < 0 ? 0 : S.hit);
  } else if (e.key === "Escape") {
    hideHits();
    e.target.blur();
  }
});

$("#hits").addEventListener("click", (e) => {
  const hit = e.target.closest("[data-hit]");
  if (hit) openHit(Number(hit.dataset.hit));
});

$("#composer").addEventListener("close", () => {
  $("#composeNote").textContent = "";
});

$("#newDialog").addEventListener("close", (e) => {
  if (e.target.returnValue === "ok") createThing();
  else $("#newNote").textContent = "";
});

for (const form of ["#composeForm", "#newForm", "#reactionForm"]) {
  $(form).addEventListener("submit", (e) => {
    // the ok button carries the value; enter submits the form the same way
    if (e.submitter && e.submitter.value === "cancel") return;
    e.preventDefault();
    if (form === "#composeForm") composeSubmit();
    else if (form === "#reactionForm") buildReaction();
    else createThing();
  });
}

window.addEventListener("hashchange", () => {
  parseHash();
  render();
});

/* ---------- start ---------- */

(async function start() {
  try {
    await load();
    parseHash();
    render();
  } catch (err) {
    $("#detail").innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
})();
