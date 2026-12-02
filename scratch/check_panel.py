import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

html = Path(sys.argv[1]).read_text(encoding="utf-8", errors="replace")
m = re.search(r'<div class="gpanel">(.*?)</div></section>', html, re.S)
if not m:
    print("no panel in the dump")
    sys.exit(1)
panel = m.group(1)
text = re.sub(r"<[^>]+>", " ", panel)
print("TEXT:", " ".join(text.split())[:400])
print()
print("items:", len(re.findall(r'class="gp-item"', panel)))
print("dead items:", len(re.findall(r'class="gp-item dead"', panel)))
print("links out:", re.findall(r'<a class="gp-open" href="([^"]+)"', panel))
print("verb item:", bool(re.search(r'the verb', panel)))
print()
print(panel[:1600])
