/* Knowledge Router - the database drawn as a map.
 *
 * The two tables already are a graph, so nothing here invents one: `entity` is the
 * nodes and `relation_argument` is the edges. A statement is a node too - that is the
 * whole point of the schema - so it is drawn as a diamond, and it is written out the
 * way `Entity.toStr` reads it: `instance_of(object(Sweden), class(country))`. Every
 * argument's line ends on the word it is about, so the sentence is the row and the
 * lines run into its own parentheses.
 *
 * No library. The layout is seeded from the row order and settled by a small spring
 * system before the first paint, so the same file always draws the same picture. It is
 * kept across rebuilds, so stating one more relation does not move the map you were
 * reading.
 *
 * A shape means a row, a line means a row naming another row, and the panel says the
 * rest in words. Things no statement names are parked off to the side and shown only
 * when asked for - the gaps tab already reports them, and a map is about the edges.
 *
 * Clicking a row opens it: its arguments join on the left, the rows that name it on the
 * right, and the trail of clicks stays on screen. Clicking any row that appears opens
 * that too, so the map keeps growing both ways. The background goes back to the whole
 * map. No query is derived for this: it is the same edges, filtered.
 */

(function () {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* kept across rebuilds: stating one more relation should not move the map */
  const POS = new Map(); // id -> {x, y}
  const CAM = { x: 0, y: 0, k: 1, ready: false };

  const LABEL_ZOOM = 0.45; // below this the map is shapes only: a name would be a smudge
  const WARMUP = 260; // settle before the first paint, so the map never lands mid-fall
  const COL_GAP = 340; // one hop to the right: room for the widest sentence under a row
  const ROW_GAP = 64; // a row and its name, inside one column
  // the panel, the trail bar and the legend sit over the canvas: while walking, the map
  // is framed inside what is left rather than under them
  const CHROME = { right: 362, top: 50, bottom: 50 };

  let G = null;

  /* ---------- the model: rows and what names them ---------- */

  const baseVerb = (label) => {
    const s = String(label ?? "");
    const i = s.indexOf("(");
    return i < 0 ? s : s.slice(0, i);
  };

  /** A verb always gets the same colour, so statements of a kind read as a family. */
  function hueOf(text) {
    let h = 11;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
    return h;
  }

  function model(state) {
    const nodes = [];
    const byId = new Map();
    const mk = (n) => {
      n.deg = 0;
      n.vx = 0;
      n.vy = 0;
      n.frozen = false;
      nodes.push(n);
      byId.set(n.id, n);
      return n;
    };

    for (const t of state.things || []) {
      mk({
        id: t.id,
        kind: "thing",
        label: t.name,
        sub: t.definition || "",
        number: t.type === "number",
        hue: 200,
        out: t.out || [], // Entity.relations(): the rows that name it
        verbOf: t.verb_of || [], // statements that use it as their verb
      });
    }

    for (const s of state.statements || []) {
      const verb = baseVerb(s.verb);
      mk({
        id: s.id,
        kind: "statement",
        label: s.str || verb, // how the row reads: Entity.toStr, asked of the schema
        parts: s.parts || [verb], // the same reading, cut at its own commas
        partArgs: s.part_args || (s.args || []).map((a) => a.id),
        sub: s.label,
        number: false,
        hue: hueOf(verb),
        stmt: s,
        inIds: s.in || [], // Entity.edges(): the rows it names
        out: s.out || [],
        verbOf: s.verb_of || [],
      });
    }

    const links = [];
    const link = (from, to, verb) => {
      const a = byId.get(from);
      const b = byId.get(to);
      if (!a || !b) return; // an argument whose row is gone has nothing to point at
      links.push({ a, b, verb });
      a.deg += 1;
      b.deg += 1;
    };

    for (const s of state.statements || []) {
      for (const a of s.args) link(a.id, s.id, false);
      link(s.verb_id, s.id, true);
    }

    // a row is a relation of the entity it states, whatever its arguments are: every
    // statement with the same verb belongs to the same relation, so they are one family.
    // This is `relation_type_id` read straight off the statement, nothing inferred.
    const family = new Map();
    for (const n of nodes) {
      if (n.kind !== "statement") continue;
      const key = n.stmt.verb_id;
      if (!family.has(key)) family.set(key, []);
      family.get(key).push(n);
    }
    for (const n of nodes) {
      n.family = n.kind === "statement" ? (family.get(n.stmt.verb_id) || []).filter((m) => m !== n) : [];
    }

    return { nodes, byId, links };
  }

  /* ---------- layout ---------- */

  function seed(nodes) {
    // the golden angle walks a disc without a random number, so the seed is reproducible
    nodes.forEach((p, i) => {
      const old = POS.get(p.id);
      if (old) {
        p.x = old.x;
        p.y = old.y;
        return;
      }
      const angle = i * 2.399963229728653;
      const radius = 34 * Math.sqrt(i + 0.5);
      p.x = Math.cos(angle) * radius;
      p.y = Math.sin(angle) * radius;
    });
  }

  function tick(nodes, links, alpha) {
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const q = nodes[j];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 260000 || d2 < 0.01) continue;
        const d = Math.sqrt(d2);
        const f = 1700 / d2;
        p.vx -= (dx / d) * f;
        p.vy -= (dy / d) * f;
        q.vx += (dx / d) * f;
        q.vy += (dy / d) * f;
      }
    }

    for (const l of links) {
      const dx = l.b.x - l.a.x;
      const dy = l.b.y - l.a.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const rest = l.verb ? 78 : 56;
      const f = (d - rest) * 0.05;
      l.a.vx += (dx / d) * f;
      l.a.vy += (dy / d) * f;
      l.b.vx -= (dx / d) * f;
      l.b.vy -= (dy / d) * f;
    }

    for (const p of nodes) {
      if (p.frozen) {
        p.vx = 0;
        p.vy = 0;
        continue;
      }
      p.vx -= p.x * 0.0032;
      p.vy -= p.y * 0.0032;
      p.x += p.vx * alpha;
      p.y += p.vy * alpha;
      p.vx *= 0.86;
      p.vy *= 0.86;
    }
  }

  /* ---------- drawing ---------- */

  function el(tag, attrs) {
    const node = document.createElementNS(NS, tag);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    return node;
  }

  const radius = (n) => (n.kind === "statement" ? 4.2 + Math.min(4, n.deg * 0.4) : 3.4 + Math.min(8, Math.sqrt(n.deg) * 2.1));

  /**
   * Write a node's name into its label. A statement is written the way `Entity.toStr`
   * reads it - verb(argument, argument) - one run of text per piece, so a line can end
   * on the argument it is about instead of on the row as a whole.
   */
  function spell(text, n) {
    if (n.kind !== "statement" || !n.parts || n.parts.length < 2) {
      text.textContent = n.label;
      return null;
    }
    const put = (cls, string) => {
      const tspan = el("tspan", { class: `tok ${cls}` });
      tspan.textContent = string;
      text.append(tspan);
      return tspan;
    };
    const verb = put("verb", n.parts[0]);
    put("paren", "(");
    const args = n.parts.slice(1).map((piece, i) => {
      if (i) put("paren", ", ");
      return put("arg", piece);
    });
    put("paren", ")");
    return { verb, args };
  }

  function buildDOM(state) {
    const { nodes, byId, links } = model(state);

    const wrap = document.createElement("div");
    wrap.className = "gwrap";

    const svg = el("svg", { class: "gcanvas" });
    const cam = el("g", { class: "gcam" });
    const linkLayer = el("g", { class: "glinks" });
    const nodeLayer = el("g", { class: "gnodes" });
    cam.append(linkLayer, nodeLayer);
    svg.append(cam);
    wrap.append(svg);

    for (const l of links) {
      const line = el("line", { class: l.verb ? "glink verb" : "glink", "data-target": l.b.id });
      line.style.stroke = l.verb ? `hsl(${l.b.hue} 26% 40%)` : `hsl(${l.b.hue} 34% 46%)`;
      const title = el("title");
      title.textContent = `${l.a.label} → ${l.b.label}`;
      line.append(title);
      l.el = line;
      linkLayer.append(line);
    }

    for (const n of nodes) {
      const g = el("g", { class: `gnode ${n.kind}${n.number ? " number" : ""}`, "data-id": n.id });
      g.style.setProperty("--h", n.hue);
      const r = radius(n);
      if (n.kind === "statement") {
        g.append(el("rect", { x: -r, y: -r, width: r * 2, height: r * 2, rx: 1.5, transform: "rotate(45)" }));
      } else {
        g.append(el("circle", { r }));
      }
      const label = el("text", { class: "glabel", dy: r + 12 });
      n.tokens = spell(label, n);
      g.append(label);
      const title = el("title");
      title.textContent = n.kind === "statement" ? n.sub : `${n.label}${n.sub ? ` — ${n.sub}` : ""}`;
      g.append(title);
      n.el = g;
      n.text = label;
      nodeLayer.append(g);
    }

    const panel = document.createElement("div");
    panel.className = "gpanel";
    panel.hidden = true;

    // the chain of rows clicked, oldest first: it is the walk, kept in words
    const trail = document.createElement("div");
    trail.className = "gtrail";
    trail.hidden = true;

    const legend = document.createElement("div");
    legend.className = "glegend";
    legend.innerHTML = `
      <span class="gli"><i class="dot"></i>thing</span>
      <span class="gli"><i class="diamond"></i>statement</span>
      <span class="gli"><i class="line"></i>names it</span>
      <span class="gli"><i class="line verb"></i>verb</span>
      <span class="gsep"></span>
      <span class="gli faint">scroll to zoom · drag to pan · click a row to open it</span>
      <button class="gchip on" data-act="verbs">verb edges</button>
      <button class="gchip" data-act="orphans"></button>
      <button class="gchip" data-act="refit">fit</button>`;
    wrap.append(panel, trail, legend);

    return { wrap, svg, camEl: cam, panel, trail, legend, nodes, byId, links, state };
  }

  /* ---------- camera ---------- */

  function viewport() {
    const r = G.svg.getBoundingClientRect();
    return { w: r.width || 900, h: r.height || 640 };
  }

  /**
   * Fit what is on screen. Walking is columns of wide sentences, so the words are fitted
   * too and the room the panel, the trail and the legend take is left out - otherwise
   * the right column is behind the panel and the left one is under the legend.
   */
  function fit() {
    const { w, h } = viewport();
    const walking = G.path.length > 0;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of G.nodes) {
      if (n.el.classList.contains("parked") || n.el.classList.contains("outside")) continue;
      const half = walking ? (n.labelWidth || n.label.length * 5.9) / 2 + 24 : 0;
      const above = walking ? 22 : 0;
      const below = walking ? 24 : 0;
      x0 = Math.min(x0, n.x - half);
      y0 = Math.min(y0, n.y - above);
      x1 = Math.max(x1, n.x + half);
      y1 = Math.max(y1, n.y + below);
    }
    if (!isFinite(x0)) return;

    const pad = walking ? 26 : 75;
    const left = pad;
    const right = w - pad - (walking ? CHROME.right : 0);
    const top = pad + (walking ? CHROME.top : 0);
    const bottom = h - pad - (walking ? CHROME.bottom : 0);
    const k = Math.max(
      0.2,
      Math.min(1.8, Math.min((right - left) / Math.max(x1 - x0, 1), (bottom - top) / Math.max(y1 - y0, 1)))
    );
    G.cam = { x: (left + right) / 2 - ((x0 + x1) / 2) * k, y: (top + bottom) / 2 - ((y0 + y1) / 2) * k, k };
    saveCam();
    declash();
  }

  function saveCam() {
    CAM.x = G.cam.x;
    CAM.y = G.cam.y;
    CAM.k = G.cam.k;
    CAM.ready = true;
  }

  function zoomAt(px, py, factor) {
    const cam = G.cam;
    const k = Math.max(0.16, Math.min(3.4, cam.k * factor));
    const f = k / cam.k;
    cam.x = px - (px - cam.x) * f;
    cam.y = py - (py - cam.y) * f;
    cam.k = k;
    saveCam();
    declash();
  }

  function centre(n) {
    const { w, h } = viewport();
    G.cam.x = w / 2 - n.x * G.cam.k;
    G.cam.y = h / 2 - n.y * G.cam.k;
    saveCam();
    declash();
  }

  /* ---------- what a line ends on ---------- */

  const labelDy = (n) => Number(n.text.getAttribute("dy")) || 0;

  /**
   * Where a line ends. A statement is written out, so its lines end on the word they
   * are about - the argument's own piece of the sentence, or the verb's. When the name
   * is not drawn, the line goes to the row instead.
   */
  function endpoint(link) {
    const node = link.b;
    if (node.kind === "statement" && node.offsets && !node.labelHidden && G.cam.k >= LABEL_ZOOM) {
      const dx = link.verb ? node.offsets.verb : node.offsets.args[node.partArgs.indexOf(link.a.id)];
      if (dx != null) return { x: node.x + node.labelStart + dx, y: node.y + labelDy(node) - 4 };
    }
    return { x: node.x, y: node.y };
  }

  /** How wide a sentence is, and where each of its pieces sits inside it. */
  function measure() {
    if (!G) return;
    for (const n of G.nodes) {
      if (!n.tokens) {
        n.labelWidth = 0;
        n.offsets = null;
        continue;
      }
      const spans = [...n.text.childNodes].filter((child) => child.nodeType === 1);
      let total = 0;
      const widths = spans.map((span) => {
        const width = span.getComputedTextLength();
        total += width;
        return width;
      });
      const at = new Map();
      let x = 0;
      spans.forEach((span, i) => {
        at.set(span, x + widths[i] / 2);
        x += widths[i];
      });
      n.labelWidth = total;
      n.labelStart = -total / 2; // centred, until a place is chosen
      n.offsets = { verb: at.get(n.tokens.verb), args: n.tokens.args.map((span) => at.get(span)) };
    }
  }

  function draw() {
    if (!G) return;
    const cam = G.cam;
    G.camEl.setAttribute("transform", `translate(${cam.x.toFixed(2)} ${cam.y.toFixed(2)}) scale(${cam.k.toFixed(4)})`);
    G.svg.classList.toggle("named", cam.k >= LABEL_ZOOM);
    for (const n of G.nodes) n.el.setAttribute("transform", `translate(${n.x.toFixed(2)} ${n.y.toFixed(2)})`);
    for (const l of G.links) {
      const to = endpoint(l);
      l.el.setAttribute("x1", l.a.x.toFixed(1));
      l.el.setAttribute("y1", l.a.y.toFixed(1));
      l.el.setAttribute("x2", to.x.toFixed(1));
      l.el.setAttribute("y2", to.y.toFixed(1));
    }
  }

  /**
   * A name is drawn where there is room for one. Shapes always win, so a name is never
   * written over a row; names go in by degree, so the hubs keep theirs. Only what the
   * camera is showing competes, so zooming in is how you read a dense part of the map.
   * Whatever loses is still there on hover, on click, and in the panel.
   */
  function declash() {
    if (!G) return;
    const boxes = [];
    const free = (b) => !boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);

    const { w, h } = viewport();
    const view = {
      x0: (0 - G.cam.x) / G.cam.k - 40,
      x1: (w - G.cam.x) / G.cam.k + 40,
      y0: (0 - G.cam.y) / G.cam.k - 40,
      y1: (h - G.cam.y) / G.cam.k + 40,
    };
    const here = (n) =>
      !n.el.classList.contains("parked") && !n.el.classList.contains("outside") && n.x > view.x0 && n.x < view.x1 && n.y > view.y0 && n.y < view.y1;

    for (const n of G.nodes) {
      if (!here(n)) continue;
      const r = radius(n) + 1;
      boxes.push({ x0: n.x - r, x1: n.x + r, y0: n.y - r, y1: n.y + r });
    }

    const order = G.nodes.filter(here).sort((a, b) => (a.kind === b.kind ? b.deg - a.deg : a.kind === "thing" ? -1 : 1));

    for (const n of order) {
      const width = n.labelWidth || n.label.length * (n.kind === "statement" ? 5.6 : 5.9);
      const r = radius(n);

      // four places to write a name: under the row, over it, or beside it
      const spots = [
        { x: 0, dy: r + 12, anchor: "middle", start: -width / 2, h: [r + 3, r + 15] },
        { x: 0, dy: -(r + 4), anchor: "middle", start: -width / 2, h: [-r - 14, -r - 2] },
        { x: r + 9, dy: 3, anchor: "start", start: r + 9, h: [-7, 5] },
        { x: -(r + 9), dy: 3, anchor: "end", start: -(r + 9) - width, h: [-7, 5] },
      ];

      let chosen = null;
      for (const spot of spots) {
        const box = { x0: n.x + spot.start - 2, x1: n.x + spot.start + width + 2, y0: n.y + spot.h[0], y1: n.y + spot.h[1] };
        if (free(box)) {
          chosen = { box, spot };
          break;
        }
      }

      n.el.classList.toggle("crowded", !chosen);
      n.labelHidden = !chosen;
      if (chosen) {
        n.text.setAttribute("x", chosen.spot.x);
        n.text.setAttribute("dy", chosen.spot.dy);
        n.text.style.textAnchor = chosen.spot.anchor; // a style: CSS text-anchor beats the attribute
        n.labelStart = chosen.spot.start;
        boxes.push(chosen.box);
      }
    }

    draw(); // the ends of the lines sit on the words, so they move with them
  }

  /* ---------- the loop ---------- */

  function heat(alpha) {
    G.alpha = Math.max(G.alpha || 0, alpha);
    if (!G.raf) G.raf = requestAnimationFrame(step);
  }

  function step() {
    G.raf = 0;
    if (!G || !G.svg.isConnected) return;
    if (G.alpha > 0.005) {
      tick(G.nodes, G.links, Math.min(1, G.alpha + 0.08));
      G.alpha *= 0.955;
      draw();
      G.raf = requestAnimationFrame(step);
    } else {
      G.alpha = 0;
      remember();
      declash();
    }
  }

  function remember() {
    for (const n of G.nodes) POS.set(n.id, { x: n.x, y: n.y });
  }

  /* ---------- the walk: one hop, both ways ---------- */

  /**
   * The rows that name a row, from the schema: `Entity.relations()` for the ones that
   * take it as an argument, plus the statements that use it as their verb - a verb is
   * stored on the statement rather than in `relation_argument`, and the map draws it as
   * its own edge.
   */
  function namedBy(n) {
    return [...(n.out || []), ...(n.verbOf || [])];
  }

  /** The rows it names: `Entity.edges()`, its own arguments, and its verb. */
  function names(n) {
    return n.inIds || [];
  }

  /** The other rows stated with the same verb: same relation, different arguments. */
  function family(n) {
    return (n.family || []).map((m) => m.id);
  }

  const rowOf = (id) => G.byId.get(id) || null;

  /**
   * What the map may draw, or null for everything. Clicking a row opens it: its arguments
   * join on the left, the rows that name it and the rest of its relation on the right, and
   * all of it stays - so clicking what appears opens that too, and the picture keeps
   * growing either way.
   */
  function visibleSet() {
    if (!G.path.length) return null;
    const ids = new Set();
    for (const id of G.path) {
      const n = G.byId.get(id);
      if (!n) continue;
      ids.add(id);
      for (const other of namedBy(n)) ids.add(other);
      for (const other of family(n)) ids.add(other);
      for (const other of names(n)) ids.add(other);
    }
    return ids;
  }

  function paint() {
    if (!G) return;
    const vis = visibleSet();
    const trunk = new Set(G.path);
    for (const n of G.nodes) {
      const shown = !vis || vis.has(n.id);
      n.el.classList.toggle("outside", !shown);
      n.el.classList.toggle("trunk", trunk.has(n.id));
      n.el.classList.toggle("next", Boolean(vis) && shown && !trunk.has(n.id));
    }
    for (const l of G.links) {
      const shown = !vis || (vis.has(l.a.id) && vis.has(l.b.id));
      l.el.classList.toggle("outside", !shown);
      l.el.classList.toggle("trail", trunk.has(l.a.id) && trunk.has(l.b.id));
    }
    trailBar();
    applyDim();
  }

  /** The route through the rows, in words: each chip jumps back to that row. */
  function trailBar() {
    const el = G.trail;
    if (!G.path.length) {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }
    const steps = G.path
      .map((id, i) => {
        const n = G.byId.get(id);
        const on = i === G.path.length - 1 ? " on" : "";
        return `<button class="gt-step${on}" data-step="${i}" title="${esc(n.sub || "")}">${esc(n.label)}</button>`;
      })
      .join(`<i class="gt-arrow">›</i>`);
    el.hidden = false;
    el.innerHTML = `<span class="gt-cap">clicked</span>${steps}<span class="gsep"></span><button class="gchip" data-act="whole">whole map</button>`;
  }

  /**
   * Where the rows go while walking: one column per hop, so a row's arguments sit in the
   * column to its left and the rows that name it in the column to its right - `in_` left,
   * `out` right - and the lines between them run nearly straight. Rows in a column are
   * ordered by whatever attaches them to the column before, so a sentence stays beside
   * its argument. Opening a row adds both columns' worth of rows, so the map grows both
   * ways as you click.
   */
  function layoutWalk() {
    const vis = visibleSet();
    const root = vis && G.byId.get(G.path[0]);
    if (!root) return;

    const level = new Map([[root.id, 0]]);
    const queue = [root];
    while (queue.length) {
      const n = queue.shift();
      const at = level.get(n.id);
      // what names it - and the rest of its relation - goes to the right, what it names
      // to the left
      for (const [ids, step] of [
        [namedBy(n), 1],
        [family(n), 1],
        [names(n), -1],
      ]) {
        for (const id of ids) {
          const other = rowOf(id);
          if (!other || !vis.has(id) || level.has(id)) continue;
          level.set(id, at + step);
          queue.push(other);
        }
      }
    }

    const cols = new Map();
    for (const n of G.nodes) {
      if (!vis.has(n.id)) continue;
      const at = level.get(n.id) ?? 0;
      if (!cols.has(at)) cols.set(at, []);
      cols.get(at).push(n);
    }

    // left to right, so a column is ordered by the column it hangs off
    const ys = new Map();
    const pulled = (n) => {
      let sum = 0;
      let count = 0;
      for (const id of names(n).concat(namedBy(n))) {
        if (!ys.has(id)) continue;
        sum += ys.get(id);
        count += 1;
      }
      return count ? sum / count : 0;
    };

    for (const at of [...cols.keys()].sort((a, b) => a - b)) {
      const col = cols.get(at);
      col.sort((a, b) => pulled(a) - pulled(b));
      col.forEach((n, i) => {
        n.x = at * COL_GAP;
        n.y = (i - (col.length - 1) / 2) * ROW_GAP;
        ys.set(n.id, n.y);
      });
    }
  }

  /** The layout the whole map settled on, kept while the walk borrows the rows. */
  function snapshotBase() {
    G.base = new Map(G.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  }

  function restoreBase() {
    if (!G || !G.base) return;
    for (const n of G.nodes) {
      const p = G.base.get(n.id);
      if (p) {
        n.x = p.x;
        n.y = p.y;
      }
    }
    G.base = null;
  }

  /** Walk: start at a row, or step to one of the rows that name the last one. */
  function setPath(ids) {
    if (!G) return;
    G.path = ids.filter((id) => G.byId.has(id));
    G.sel = G.byId.get(G.path[G.path.length - 1]) || null;
    if (G.path.length && !G.base) snapshotBase();
    if (!G.path.length) restoreBase();
    paint();
    if (G.path.length) layoutWalk();
    fit();
    showPanel(G.sel);
  }

  /** Open a row and add it to the trail; a row already on the trail goes back to it. */
  function pick(n) {
    if (!G) return;
    const at = G.path.indexOf(n.id);
    // the row is already open: clicking it again asks for the same thing, and the way
    // out is the trail's `whole map` chip or the panel's x - never another row click
    if (at >= 0 && at === G.path.length - 1) return;
    if (at >= 0) return setPath(G.path.slice(0, at + 1));
    // a row already on screen hangs off the trail, so opening it is another step;
    // one from elsewhere (a panel link) starts the walk again from there
    const vis = visibleSet();
    setPath(vis && vis.has(n.id) ? G.path.concat(n.id) : [n.id]);
  }

  /* ---------- what is lit ---------- */

  function applyDim() {
    if (!G) return;
    // while walking, what is on screen is the highlight: nothing else needs fading
    const walking = G.path.length > 0;
    const active = walking ? null : G.hover || G.sel;
    const near = new Set();
    if (active) {
      near.add(active.id);
      for (const l of G.links) {
        if (l.a.id === active.id) near.add(l.b.id);
        if (l.b.id === active.id) near.add(l.a.id);
      }
    }
    const q = G.query.trim().toLowerCase();
    for (const n of G.nodes) {
      // the row you picked is never faded, whatever the search box says
      const lit = walking
        ? !q || `${n.label} ${n.sub}`.toLowerCase().includes(q)
        : n === active || ((!active || near.has(n.id)) && (!q || `${n.label} ${n.sub}`.toLowerCase().includes(q)));
      n.el.classList.toggle("dim", !lit);
      n.el.classList.toggle("focus", walking ? n === G.sel : Boolean(active) && near.has(n.id));
    }
    for (const l of G.links) {
      l.el.classList.toggle("dim", !walking && Boolean(active) && l.a !== active && l.b !== active);
    }
  }

  /* ---------- the panel: one row, in words ---------- */

  function list(items, empty) {
    if (!items.length) return `<div class="gp-empty">${esc(empty)}</div>`;
    return `<div class="gp-list">${items.join("")}</div>`;
  }

  const item = (id, html, hint) =>
    `<button class="gp-item" data-node="${esc(id)}"><span class="gp-line">${html}</span>${hint ? `<span class="gp-hint">${esc(hint)}</span>` : ""}</button>`;

  /** How a row reads inside a sentence: a name, or the sentence the schema reads. */
  function sentenceOf(n) {
    if (n.kind === "thing") return `<span class="${n.number ? "num" : "ent"}">${esc(n.label)}</span>`;
    return `<span class="stmtref">${esc(n.label)}</span>`;
  }

  const hintOf = (n) => (n.kind === "statement" ? `${n.stmt.args.length} argument${n.stmt.args.length === 1 ? "" : "s"}` : "");

  function panelHTML(n) {
    const state = G.state;
    const head = `<div class="gp-head"><span class="crumb">${esc(n.kind)}</span><button class="gx" data-act="close" title="deselect">×</button></div>`;
    // the statements that take this row as an argument: what it is in
    const namedIn = G.links.filter((l) => l.a === n && !l.verb).map((l) => l.b);
    const listOf = (rows, empty) => list(rows.map((x) => item(x.id, sentenceOf(x), hintOf(x))), empty);

    if (n.kind === "thing") {
      const inClass = (state.classes_of || {})[n.id] || [];
      const holds = (state.members || {})[n.id] || [];
      const stating = G.links.filter((l) => l.a === n && l.verb).map((l) => l.b);
      const facts = [`${namedIn.length} statement${namedIn.length === 1 ? "" : "s"} name${namedIn.length === 1 ? "s" : ""} it`];
      if (stating.length) facts.push(`${stating.length} use${stating.length === 1 ? "s" : ""} it as a verb`);
      if (inClass.length) facts.push(`in ${inClass.map((c) => c.label).join(", ")}`);
      if (holds.length) facts.push(`holds ${holds.length} thing${holds.length === 1 ? "" : "s"}`);
      return `${head}
        <h3 class="gp-name${n.number ? " num" : ""}">${esc(n.label)}</h3>
        <p class="gp-def${n.sub ? "" : " missing"}">${esc(n.sub || "no definition")}</p>
        <div class="gp-sub">${esc(facts.join(" · "))}</div>
        <div class="gp-sub">named in</div>
        ${listOf(namedIn, "nothing names it")}
        ${stating.length ? `<div class="gp-sub">used as a verb in</div>${listOf(stating, "")}` : ""}
        <a class="gp-open" href="#/thing/${esc(n.id)}">open the row →</a>`;
    }

    const s = n.stmt;
    const verbNode = G.byId.get(s.verb_id);
    const args = s.args.map((a) => {
      const target = G.byId.get(a.id);
      return target
        ? item(a.id, sentenceOf(target), a.role || "")
        : `<div class="gp-item dead"><span class="gp-line gone">?${esc(String(a.id).slice(-6))}</span><span class="gp-hint">gone</span></div>`;
    });
    const verb = verbNode ? item(verbNode.id, sentenceOf(verbNode), "the verb") : `<div class="gp-empty">${esc(s.verb)}</div>`;
    const relation = n.family || [];
    return `${head}
      <h3 class="gp-name expr">${esc(n.label)}</h3>
      <div class="gp-sub">${s.args.length} argument${s.args.length === 1 ? "" : "s"}${s.holes ? ` · ${s.holes} gone` : ""}</div>
      <div class="gp-sub">arguments</div>
      ${list(args, "states nothing")}
      <div class="gp-sub">named in</div>
      ${listOf(namedIn, "nothing else names it")}
      ${relation.length ? `<div class="gp-sub">other ${esc(baseVerb(n.label))} rows</div>${listOf(relation, "")}` : ""}
      <div class="gp-sub">stated by</div>
      ${list([verb], "no verb")}
      <a class="gp-open" href="#/statement/${esc(n.id)}">open the row →</a>`;
  }

  function showPanel(n) {
    if (!G) return;
    if (!n) {
      G.panel.hidden = true;
      G.panel.innerHTML = "";
      return;
    }
    G.panel.innerHTML = panelHTML(n);
    G.panel.hidden = false;
  }

  function select(n) {
    G.sel = n || null;
    applyDim();
    showPanel(G.sel);
  }
  /* ---------- pointer ---------- */

  function wire() {
    const svg = G.svg;
    let drag = null;

    const nodeAt = (ev) => {
      const target = ev.target.closest ? ev.target.closest(".gnode") : null;
      return target ? G.nodes.find((n) => n.el === target) || null : null;
    };

    svg.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      const node = nodeAt(ev);
      // while walking, a row is a column: dragging moves the camera, not the sentence
      drag = { node, last: { x: ev.clientX, y: ev.clientY }, moved: 0, movable: !G.path.length };
      if (node && drag.movable) {
        node.frozen = true;
        node.vx = 0;
        node.vy = 0;
      }
      try {
        svg.setPointerCapture(ev.pointerId);
      } catch {
        /* a pointer that already ended cannot be captured */
      }
      svg.classList.add("grabbing");
    });

    svg.addEventListener("pointermove", (ev) => {
      if (!drag) {
        const node = nodeAt(ev);
        if (node !== G.hover) {
          G.hover = node;
          applyDim();
        }
        return;
      }
      const dx = ev.clientX - drag.last.x;
      const dy = ev.clientY - drag.last.y;
      drag.last = { x: ev.clientX, y: ev.clientY };
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.node && drag.movable) {
        drag.node.x += dx / G.cam.k;
        drag.node.y += dy / G.cam.k;
        draw();
      } else {
        G.cam.x += dx;
        G.cam.y += dy;
        saveCam();
        declash();
      }
    });

    const end = (ev) => {
      if (!drag) return;
      svg.classList.remove("grabbing");
      const dragged = drag.movable && drag.node && drag.moved >= 4;
      if (drag.node && drag.movable) drag.node.frozen = false;
      if (dragged) {
        // only a real drag re-settles the layout: a click leaves the map where it is
        POS.set(drag.node.id, { x: drag.node.x, y: drag.node.y });
        heat(0.3);
      }
      if (drag.moved < 4) {
        // a click that lands beside a row (the map moved as it opened) must not throw
        // the walk away: only the trail's `whole map` chip and the panel's x go back
        if (drag.node) pick(drag.node);
        else if (!G.path.length) select(null);
      }
      drag = null;
      try {
        svg.releasePointerCapture(ev.pointerId);
      } catch {
        /* the pointer is already gone */
      }
    };

    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    svg.addEventListener("pointerleave", () => {
      if (G.hover) {
        G.hover = null;
        applyDim();
      }
    });

    svg.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const r = svg.getBoundingClientRect();
        zoomAt(ev.clientX - r.left, ev.clientY - r.top, Math.exp(-ev.deltaY * 0.0016));
      },
      { passive: false }
    );

    svg.addEventListener("dblclick", (ev) => {
      if (nodeAt(ev)) return;
      fit();
    });

    G.wrap.addEventListener("click", (ev) => {
      const step = ev.target.closest("[data-step]");
      if (step) {
        setPath(G.path.slice(0, Number(step.dataset.step) + 1));
        return;
      }
      const act = ev.target.closest("[data-act]");
      if (act) {
        const what = act.dataset.act;
        if (what === "close" || what === "whole") setPath([]);
        else if (what === "refit") fit();
        else if (what === "orphans") {
          G.showOrphans = !G.showOrphans;
          park();
        } else if (what === "verbs") {
          G.showVerbs = !G.showVerbs;
          act.classList.toggle("on", G.showVerbs);
          // `hidden` means nothing to an SVG element, so the line is taken out of the box
          for (const l of G.links) if (l.verb) l.el.style.display = G.showVerbs ? "" : "none";
          draw();
        }
        return;
      }
      const hit = ev.target.closest("[data-node]");
      if (!hit) return;
      const n = G.byId.get(hit.dataset.node);
      if (!n) return;
      pick(n);
      centre(n);
    });
  }

  /* ---------- the things nothing names ---------- */

  function park() {
    const orphans = G.nodes.filter((n) => n.deg === 0);
    const chip = G.legend.querySelector('[data-act="orphans"]');

    let x0 = Infinity;
    let y1 = -Infinity;
    for (const n of G.nodes) {
      if (n.deg === 0) continue;
      x0 = Math.min(x0, n.x - 60);
      y1 = Math.max(y1, n.y + 40);
    }
    if (!isFinite(x0)) {
      x0 = -320;
      y1 = 120;
    }

    orphans.forEach((n, i) => {
      n.el.classList.toggle("parked", !G.showOrphans);
      if (G.showOrphans) {
        n.x = x0 + (i % 6) * 132;
        n.y = y1 + 74 + Math.floor(i / 6) * 54;
        n.frozen = true;
        n.vx = 0;
        n.vy = 0;
        n.el.classList.remove("dim");
      }
    });

    chip.textContent = G.showOrphans ? `${orphans.length} unnamed · hide` : `${orphans.length} unnamed`;
    chip.classList.toggle("on", G.showOrphans);
    if (G.showOrphans) fit();
    else {
      draw();
      declash();
      applyDim();
    }
  }

  /* ---------- mount ---------- */

  function mount(container, state) {
    // the same snapshot means the map on screen is still true: nothing to rebuild
    if (G && G.svg.isConnected && G.state === state) return;
    unmount();
    G = buildDOM(state);
    G.cam = CAM.ready ? { x: CAM.x, y: CAM.y, k: CAM.k } : { x: 0, y: 0, k: 1 };
    G.alpha = 0;
    G.hover = null;
    G.sel = null;
    G.path = [];
    G.base = null;
    G.query = "";
    G.showVerbs = true;
    G.showOrphans = false;

    seed(G.nodes);
    // a map that was already settled is put back where it was, not shaken up again
    const restored = G.nodes.every((n) => POS.has(n.id));
    if (!restored) for (let i = 0; i < WARMUP; i++) tick(G.nodes, G.links, 1);

    container.append(G.wrap);
    measure(); // the label is in the document now, so its pieces can be measured
    wire();
    park();
    if (!CAM.ready) fit();
    draw();
    declash();
    paint();

    G.resize = () => {
      if (!CAM.ready) fit();
      else declash();
    };
    window.addEventListener("resize", G.resize);
  }

  function unmount() {
    if (!G) return;
    restoreBase(); // the walk moved rows for the columns: put them back before saving
    remember();
    if (G.raf) cancelAnimationFrame(G.raf);
    if (G.resize) window.removeEventListener("resize", G.resize);
    if (G.wrap && G.wrap.parentNode) G.wrap.remove();
    G = null;
  }

  /* ---------- what the page asks of the map ---------- */

  window.Graph = {
    mount,
    unmount,
    /** Highlight what the search box says; everything else fades. */
    filter(text) {
      if (!G) return;
      G.query = String(text || "");
      applyDim();
    },
    /** Walk to a row from outside the map: select it and centre on it. */
    focus(id) {
      if (!G) return false;
      const n = G.byId.get(id);
      if (!n || n.el.classList.contains("parked")) return false;
      if (G.path.length) setPath([]); // a search is a new walk, not a deeper step
      select(n);
      centre(n);
      return true;
    },
    /** The selected row, so a relation can be composed from the map. */
    selection() {
      if (!G || !G.sel) return null;
      return G.sel.kind === "thing" ? { id: G.sel.id, kind: "thing", label: G.sel.label } : { id: G.sel.id, kind: "statement", label: null };
    },
  };
})();
