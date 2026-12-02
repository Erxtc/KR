"""A poor man's screenshot: project the map onto a character grid."""
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

html = Path(sys.argv[1]).read_text(encoding="utf-8", errors="replace")
svg = html[html.index("<svg"):]
svg = svg[: svg.index("</svg>") + 6]

nodes = re.findall(
    r'<g class="gnode ([^"]*)"[^>]*transform="translate\(([-\d.]+) ([-\d.]+)\)"[^>]*>(.*?)</g>',
    svg,
    re.S,
)
pts = []
for cls, x, y, inner in nodes:
    if "parked" in cls:
        continue
    m = re.search(r'<text class="glabel"[^>]*>([^<]*)</text>', inner)
    name = m.group(1) if m else "?"
    statement = "statement" in cls
    pts.append((float(x), float(y), name, statement))

W, H = 108, 46
xs = [p[0] for p in pts]
ys = [p[1] for p in pts]
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
spanx = x1 - x0 or 1
spany = y1 - y0 or 1
grid = [[" "] * W for _ in range(H)]

for x, y, name, statement in pts:
    col = int((x - x0) / spanx * (W - 1))
    row = int((y - y0) / spany * (H - 1))
    grid[row][col] = ("#" if statement else "o")

# label the biggest things once, so the shape can be read
ranked = sorted([p for p in pts if not p[3]], key=lambda p: p[2])
for x, y, name, _ in ranked[:0]:
    pass

for row in grid:
    print("".join(row).rstrip())

print()
print("dots = things (%d), hashes = statements (%d)" % (sum(1 for p in pts if not p[3]), sum(1 for p in pts if p[3])))
