import sqlite3
c = sqlite3.connect("kr.sqlite")
print("rows:", c.execute("select count(*) from relation_argument").fetchone())
print("null index:", c.execute("select count(*) from relation_argument where `index` is null").fetchone())
print("distinct index sets:", c.execute("select count(distinct `index`), min(`index`), max(`index`) from relation_argument").fetchone())
# do index values agree with insertion order (rowid)?
rows = c.execute("select relation_id, `index`, rowid from relation_argument order by relation_id, rowid").fetchall()
bad = []
prev = {}
for rid, idx, rowid in rows:
    if rid in prev and idx < prev[rid]:
        bad.append((rid, idx, prev[rid]))
    prev[rid] = idx
print("out-of-order vs rowid:", len(bad), bad[:5])
cols = [r[1] for r in c.execute("pragma table_info(relation_argument)")]
print("columns:", cols)
