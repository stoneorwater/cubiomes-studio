"""Build an oracle tree by relabeling exact official parameter boxes."""
import json
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]
vendor = root / "vendor/cubiomes"
out = Path(sys.argv[1])
boxes = {tuple(map(tuple, box)) for box in json.loads((root/"fixtures/spring-biomes.json").read_bytes())}
header = (vendor/"tables/btree21wd.h").read_text()
params = [tuple(map(int, p)) for p in re.findall(r"\{\s*(-?\d+),\s*(-?\d+)\s*\}", header)]
changed = set()


def relabel(match):
    node = int(match[0], 16)
    box = tuple(params[node >> (8*i) & 255] for i in range(6))
    if node >> 48 == 0xff1d and box in boxes:
        changed.add(box)
        return f"0x{node+(186-29)*(1<<48):016X}"
    return match[0]


tree = re.sub(r"0x[0-9A-F]{16}", relabel, header).replace("btree21wd", "spring")
assert changed == boxes and len(boxes) == 20
(out/"spring_tree.h").write_text(tree)
source = (vendor/"biomenoise.c").read_text()
source = source.replace('#include "tables/btree21wd.h"', '#include "tables/btree21wd.h"\n#include "spring_tree.h"')
marker = "if (mc >= MC_1_21_WD)"
assert source.count(marker) == 1
source = source.replace(marker, """static const BiomeTree spring = {
        spring_steps, &spring_param[0][0], spring_nodes, spring_order, sizeof(spring_nodes)/sizeof(uint64_t)
    };
    if (mc == MC_NEWEST+1) bt = &spring;
    else """ + marker)
(out/"biomenoise.c").write_text(source)
