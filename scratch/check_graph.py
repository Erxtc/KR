"""Check a --dump-dom of the map without a browser: rows, sentences, line ends."""

import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

html = Path(sys.argv[1]).read_text(encoding="utf-8", errors="replace")

if "<svg" not in html:
    print("NO SVG - the map did not mount")
    sys.exit(1)

svg = html[html.index("<svg"):]
svg = svg[: svg.index("</svg>") + 6]

NODE = re.compile(
    r'<g class="gnode ([^"]*)"([^>]*)transform="translate\(([-\d.]+) ([-\d.]+)\)"(.*?)</g>',
    re.S,
)
LINE = re.compile(r"<line ([^>]*)>", re.S)
LABEL = re.compile(r'<text class="glabel"([^>]*)>(.*?)</text>', re.S)

nodes = {}
order = []
for cls, attrs, x, y, inner in NODE.findall(svg):
    ident = (re.search(r'data-id="([^"]*)"', attrs) or re.search(r'data-id="([^"]*)"', ""))
    label = LABEL.search(inner)
    text, dy, anchor = "", None, "middle"
    if label:
        text = re.sub(r"<[^>]+>", "", label.group(2)).strip()
        found = re.search(r'dy="([-\d.]+)"', label.group(1))
        dy = float(found.group(1)) if found else None
        found = re.search(r"text-anchor:\s*(\w+)", label.group(1))
        anchor = found.group(1) if found else "middle"
    node = {
        "id": ident.group(1) if ident else "",
        "cls": cls,
        "x": float(x),
        "y": float(y),
        "text": text,
        "dy": dy,
        "anchor": anchor,
        "statement": "statement" in cls,
        "parked": "parked" in cls,
        "crowded": "crowded" in cls,
    }
    nodes[node["id"]] = node
    order.append(node)

cam = re.search(r'<g class="gcam"[^>]*transform="([^"]*)"', svg)
print("camera:", cam.group(1) if cam else "MISSING")
print("rows:", len(order), "| lines:", len(LINE.findall(svg)))
print("NaN:", sum(1 for n in order if n["x"] != n["x"] or n["y"] != n["y"]))

drawn = [n for n in order if not n["parked"] and not n["crowded"] and n["text"]]
statements = [n for n in order if n["statement"] and not n["parked"]]
print("names drawn:", len(drawn), "| statements named:", sum(1 for n in drawn if n["statement"]), "/", len(statements))


def box(n):
    width = len(n["text"]) * (5.2 if n["statement"] else 5.9)
    x = n["x"] + {"middle": -width / 2, "start": 0}.get(n["anchor"], -width)
    return (x, x + width, n["y"] + (n["dy"] or 0) - 9, n["y"] + (n["dy"] or 0) + 2)


hits = []
for i in range(len(drawn)):
    for j in range(i + 1, len(drawn)):
        a, b = box(drawn[i]), box(drawn[j])
        if a[0] < b[1] and a[1] > b[0] and a[2] < b[3] and a[3] > b[2]:
            hits.append((drawn[i]["text"], drawn[j]["text"]))
print("name overlaps:", len(hits), hits[:3])

anchored = centred = wrong = 0
for attrs in LINE.findall(svg):
    got = dict(re.findall(r'([\w-]+)="([^"]*)"', attrs))
    target = nodes.get(got.get("data-target", ""))
    if target is None or "x2" not in got:
        continue
    x2, y2 = float(got["x2"]), float(got["y2"])
    if abs(x2 - target["x"]) < 0.5 and abs(y2 - target["y"]) < 0.5:
        centred += 1
    elif target["statement"] and target["dy"] is not None and abs(y2 - (target["y"] + target["dy"] - 4)) < 0.5:
        anchored += 1
    else:
        wrong += 1
print("lines ending on a sentence:", anchored, "| on a row:", centred, "| wrong:", wrong)

print()
for n in sorted(statements, key=lambda n: (n["crowded"], n["text"])):
    print(("  " if n["crowded"] else "* ") + n["text"])
