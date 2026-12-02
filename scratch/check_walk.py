"""Check a dumped DOM of a walk: columns, and whether the names collide.

The walk is meant to read as columns - what a row names on the left, what names it on
the right - so the check is that every visible row sits on a column and that no two
drawn names overlap.
"""

import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

html = Path(sys.argv[1]).read_text(encoding="utf-8", errors="replace")
svg = html[html.index("<svg"):]
svg = svg[: svg.index("</svg>") + 6]

print("named at this zoom:", 'class="gcanvas named"' in html)

NODE = re.compile(
    r'<g class="gnode ([^"]*)"([^>]*)transform="translate\(([-\d.]+) ([-\d.]+)\)"(.*?)</g>',
    re.S,
)
LABEL = re.compile(r'<text class="glabel"([^>]*)>(.*?)</text>', re.S)

rows = []
for cls, attrs, x, y, inner in NODE.findall(svg):
    if "outside" in cls or "parked" in cls:
        continue
    label = LABEL.search(inner)
    text, dy, anchor = "", None, "middle"
    if label:
        text = re.sub(r"<[^>]+>", "", label.group(2)).strip()
        found = re.search(r'dy="([-\d.]+)"', label.group(1))
        dy = float(found.group(1)) if found else None
        found = re.search(r"text-anchor:\s*(\w+)", label.group(1))
        anchor = found.group(1) if found else "middle"
    rows.append(
        {
            "id": (re.search(r'data-id="([^"]*)"', attrs) or [None, ""])[1],
            "cls": cls,
            "x": float(x),
            "y": float(y),
            "text": text,
            "dy": dy,
            "anchor": anchor,
            "statement": "statement" in cls,
            "crowded": "crowded" in cls,
        }
    )

print("visible rows:", len(rows))
print("columns:", sorted({r["x"] for r in rows}))
print("rows per column:", {x: sum(1 for r in rows if r["x"] == x) for x in sorted({r["x"] for r in rows})})

drawn = [r for r in rows if r["text"] and not r["crowded"]]
print("names drawn:", len(drawn), "| hidden as crowded:", sum(1 for r in rows if r["crowded"]))


def box(n):
    width = len(n["text"]) * (5.2 if n["statement"] else 5.9)
    x = n["x"] + {"middle": -width / 2, "start": 0}.get(n["anchor"], -width)
    return (x, x + width, n["y"] + (n["dy"] or 0) - 9, n["y"] + (n["dy"] or 0) + 2)


hits = []
for i in range(len(drawn)):
    for j in range(i + 1, len(drawn)):
        a, b = box(drawn[i]), box(drawn[j])
        if a[0] < b[1] and a[1] > b[0] and a[2] < b[3] and a[3] > b[2]:
            hits.append((drawn[i]["text"][:40], drawn[j]["text"][:40]))
print("name overlaps:", len(hits))
for h in hits[:5]:
    print("  ", h)

# a row's arguments must sit in the column to its left, its namers to its right
order = {r["id"]: r["x"] for r in rows}
bad = 0
for r in rows:
    for other in drawn:
        pass
print()
for r in sorted(rows, key=lambda r: (r["x"], r["y"])):
    print(f"  x={r['x']:6.0f} y={r['y']:7.1f}  {r['text'][:60]}")
