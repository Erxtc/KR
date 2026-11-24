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
  mode: "call", // how a statement is drawn: verb(name: argument) or verb(argument)
  dialog: "thing", // what the new-thing dialog is currently making
};

const VIEWS = ["statements", "things", "gaps"];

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
const thingById = (id) => things().find((e) => e.id === id);
const statementById = (id) => statements().find((s) => s.id === id);
const statementsWith = (id) => statements().filter((s) => s.args.some((a) => a.id === id));
const statementsOf = (id) => statements().filter((s) => s.verb_id === id);

/* ---------- a statement: verb(argument, argument) ---------- */

function link(id, name, cls) {
  return `<a class="${cls}" href="#/thing/${id}">${esc(name)}</a>`;
}

function argHTML(a) {
  if (a.kind === "gone") {
    // the row it named is no longer in the entity table; the argument is still here
    return `<span class="gone" title="id ${esc(a.id)} is gone">?${esc(a.id.slice(-6))}</span>`;
  }
  if (a.kind === "statement") {
    // an argument that is itself a claim: a row like any other, pointed at twice
    return `<a class="stmtref" href="#/statement/${a.id}" title="a statement, used as an argument">${esc(a.label)}</a>`;
  }
  return link(a.id, a.name, "ent");
}

function verbHTML(s) {
  if (s.verb_kind === "statement") {
    return `<a class="stmtref" href="#/statement/${s.verb_id}" title="a statement, used as a verb">${esc(s.verb)}</a>`;
  }
  if (s.verb_kind === "gone") return `<span class="gone" title="this verb is gone">${esc(s.verb)}</span>`;
  return link(s.verb_id, s.verb, "verb");
}

/** The argument names the file declares for this statement's verb, if any. */
function sigOf(s) {
  return (S.data.signatures || {})[s.verb_id] || null;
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
function plainHTML(s) {
  const args = s.args.map(argHTML).join(`<span class="comma">, </span>`);
  return `${verbHTML(s)}<span class="paren">(</span>${args}<span class="paren">)</span>`;
}

/** verb(name: argument, name: argument) - the row read as a function of its arguments. */
function callHTML(s) {
  const sig = sigOf(s);
  const parts = s.args.map((a, i) => {
    const key = a.role
      ? `<span class="kw">${esc(a.role)}</span>`
      : `<span class="kw off" title="${sig ? "the declaration does not name this position" : "this verb's arguments are not declared"}">#${i + 1}</span>`;
    return `${key}<span class="colon">: </span>${argHTML(a)}`;
  });
  return `${verbHTML(s)}<span class="paren">(</span>${parts.join(`<span class="comma">, </span>`)}<span class="paren">)</span>`;
}

function stmtHTML(s) {
  return S.mode === "call" ? callHTML(s) : plainHTML(s);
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
    S.sel = { kind, id };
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
  $("#nStatements").textContent = d.counts.statements;
  $("#nEntities").textContent = d.counts.things;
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
  if (S.view === "things") {
    return things()
      .filter((e) => hit(e.name, e.definition))
      .map((e) => ({
        id: e.id,
        title: e.name,
        meta: e.definition || "(no definition)",
        tag: e.verbs ? `verb ×${e.verbs}` : "",
        empty: !e.mentions,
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

function statementHTML(s) {
  const verb = s.verb_kind === "thing" ? thingById(s.verb_id) : null;
  const named = statementsWith(s.id);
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
  ${section(
    "identity",
    1,
    `<p class="note">sha256 of the verb id and the sorted argument ids. Two statements with the same verb and the same arguments have this same hash, so there is only ever one row:
      <br><span class="hash">${esc(s.hash)}</span>
      <br>This row is also an entity, with id <span class="hash">${esc(s.id)}</span>. Another statement can take it as an argument — that is how one claim becomes something the file can talk about.</p>`
  )}
  ${section("named by", named.length, named.length ? `<div class="stmts">${named.map(stmtCard).join("")}</div>` : `<div class="sect note">No statement takes this one as an argument.</div>`)}`;
}

function thingHTML(e) {
  const asVerb = statementsOf(e.id);
  const asArg = statementsWith(e.id);
  const card = (list, empty) =>
    list.length ? `<div class="stmts">${list.map(stmtCard).join("")}</div>` : `<div class="sect note">${esc(empty)}</div>`;

  return `
  <div class="crumb">thing</div>
  <div class="head">
    <div class="grow"><h1>${esc(e.name)}</h1></div>
    <div class="head-actions">
      <button class="btn danger" data-act="del-thing" data-id="${e.id}">delete</button>
    </div>
  </div>
  <p class="definition${e.definition ? "" : " missing"}">${esc(e.definition || "no definition written")}</p>

  ${section(
    "name and definition",
    2,
    `<div class="fieldline"><input id="nameInput" value="${esc(e.name)}" spellcheck="false" />
       <button class="btn" data-act="save-thing" data-id="${e.id}">save</button></div>
     <div class="def-edit"><textarea id="defInput" rows="2" spellcheck="false">${esc(e.definition)}</textarea></div>
     <p class="note">The definition is what the file refuses to duplicate; the name is only a handle, so two things may share one.</p>`
  )}
  ${signatureSection(e, asVerb)}
  ${section("used as a verb", asVerb.length, card(asVerb, "Nothing uses it as a verb."))}
  ${section("named as an argument", asArg.length, card(asArg, "No statement names it."))}`;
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
  if (S.view === "gaps") return gapsHTML();
  if (S.view === "things") return thingsHTML();
  return overviewHTML();
}

/* ---------- one render ---------- */

function render() {
  renderChrome();
  renderList();
  $("#detail").innerHTML = detailHTML();
  $("#detail").scrollTop = 0;
}

/* ---------- writing ---------- */

function toast(message, bad = false) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.toggle("bad", bad);
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}

function thingOptions(selected = "", withStatements = false) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const thingOptions = things()
    .slice()
    .sort((a, b) => (b.verbs > 0) - (a.verbs > 0) || byName(a, b))
    .map((e) => `<option value="${e.id}"${e.id === selected ? " selected" : ""}>${esc(e.name)}${e.verbs ? " · verb" : ""}</option>`)
    .join("");
  if (!withStatements) return thingOptions;
  // a statement is a row like any other, so it can be an argument too
  const statementOptions = statements()
    .map((s) => `<option value="${s.id}"${s.id === selected ? " selected" : ""}>${esc(s.label)}</option>`)
    .join("");
  return (
    `<optgroup label="things">${thingOptions}</optgroup>` +
    `<optgroup label="statements">${statementOptions}</optgroup>`
  );
}

function argRow() {
  const row = document.createElement("div");
  row.className = "argrow";
  row.innerHTML = `<select class="arg">${thingOptions("", true)}</select><button type="button" class="btn ghost x" aria-label="remove">×</button>`;
  row.querySelector(".x").addEventListener("click", () => row.remove());
  return row;
}

function openDialog(mode) {
  const dialog = $("#newDialog");
  S.dialog = mode;
  $("#newKind").textContent = mode;
  $("#newNote").textContent = "";
  $("#newName").value = "";
  $("#newDef").value = "";
  $("#newType").innerHTML = thingOptions();
  $("#newArgs").innerHTML = "";
  $("#newArgs").appendChild(argRow());

  const isStatement = mode === "statement";
  $("#newNameField").hidden = isStatement;
  $("#newDefField").hidden = isStatement;
  $("#newTypeField").hidden = !isStatement;
  $("#newArgsField").hidden = !isStatement;
  $("#newOk").textContent = isStatement ? "write" : "create";
  dialog.returnValue = "";
  dialog.showModal();
  (isStatement ? $("#newType") : $("#newName")).focus();
}

async function createFromDialog() {
  const mode = S.dialog;
  try {
    if (mode === "statement") {
      const verb = $("#newType").value;
      const args = [...document.querySelectorAll("#newArgs .argrow .arg")].map((s) => s.value);
      if (!verb) throw new Error("pick a verb");
      if (!args.length) throw new Error("a statement needs at least one argument");
      const want = [verb, ...args].sort().join("|");
      await mutate("statement.create", { verb_id: verb, args });
      const made = statements().find((s) => [s.verb_id, ...s.args.map((a) => a.id)].sort().join("|") === want);
      if (made) go("statement", made.id);
      toast("written");
    } else {
      const name = $("#newName").value.trim();
      const definition = $("#newDef").value.trim();
      if (!name) throw new Error("a name is required");
      if (!definition) throw new Error("a definition is required - it is what identifies it");
      await mutate("entity.create", { name, definition });
      const made = things().find((e) => e.definition.trim().toLowerCase() === definition.toLowerCase());
      if (made) go("thing", made.id);
      toast("created");
    }
    render();
  } catch (err) {
    $("#newNote").textContent = err.message;
    // the form closes on submit; a refusal has to put it back so the message is visible
    if (!$("#newDialog").open) $("#newDialog").showModal();
  }
}

/* ---------- events ---------- */

document.addEventListener("click", async (e) => {
  const tab = e.target.closest(".tab");
  if (tab) {
    go(tab.dataset.view);
    return;
  }
  if (e.target.closest("#newBtn")) {
    openDialog(S.view === "statements" ? "statement" : "thing");
    return;
  }
  if (e.target.closest("#modeBtn")) {
    S.mode = S.mode === "call" ? "plain" : "call";
    render();
    return;
  }
  if (e.target.closest("#newArgAdd")) {
    $("#newArgs").appendChild(argRow());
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
      else go(S.view === "things" ? "thing" : "statement", id);
    } else if (act === "open-statement") go("statement", id);
    else if (act === "open-issue") go("issue", id);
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

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
    e.preventDefault();
    $("#q").focus();
  }
  if (e.key === "Enter" && document.activeElement.id === "q") {
    const first = document.querySelector("#list .row");
    if (first) {
      S.filter = $("#q").value;
      first.click();
    }
  }
});

$("#q").addEventListener("input", (e) => {
  S.filter = e.target.value;
  renderList();
});

$("#newDialog").addEventListener("close", (e) => {
  if (e.target.returnValue === "ok") createFromDialog();
  else $("#newNote").textContent = "";
});

$("#newDialog").addEventListener("keydown", (e) => {
  // enter means create, not cancel, and never inside the definition box
  if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") {
    e.preventDefault();
    $("#newOk").click();
  }
});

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
