"""Release HTTP checks for aliases, full-seed positions, ore heights and export."""
import csv
import io
import json
import argparse
from pathlib import Path
from urllib.parse import urlencode

import harness
from harness import MIN, ROOT, Server, structure

SEED = 1 << 48
BOX = dict(minX=-4096, minZ=-4096, maxX=4096, maxZ=4096)


def query(server, world, names, bounds, stage="biomeViable", **extra):
    params = dict(bounds, types=",".join("minecraft:"+n for n in names), stage=stage, **extra)
    return server.request(f"/v1/worlds/{world}/structures?" + urlencode(params))


def export(server, world, names, bounds, **extra):
    return server.request(f"/v1/worlds/{world}/region-export", {
        **bounds, "structureTypes": ["minecraft:"+n for n in names], "includeBiomes": False, **extra,
    })


def count_at(server, dim, names, point, minimum=1):
    expr = structure(names[0], 0, dim=dim)
    expr.update(types=["minecraft:"+n for n in names], min=minimum,
                center=dict(kind="point", x=point["x"], z=point["z"]))
    job = server.job(expr, SEED, SEED)["jobId"]
    server.wait(job)
    rows, _ = server.results(job)
    return rows[0]["witnesses"][0]["structures"] if rows else []


def verify_features(server, worlds):
    cases = [(0, "igloo", "basement", "igloo_basement"), (1, "end_city", "ship", "end_city_ship"),
             (0, "ruined_portal", "giant", None), (-1, "ruined_portal_nether", "giant", None)]
    for dim, name, tag, alias in cases:
        world = worlds[dim]
        names = [name, alias] if alias else [name]
        page = query(server, world, names, BOX, limit=1000)
        assert page["nextCursor"] is None
        base = [r for r in page["items"] if r["type"] == "minecraft:"+name]
        tagged = [r for r in base if r["variant"] == tag]
        ordinary = next(r for r in base if r["variant"] is None)
        assert tagged and count_at(server, dim, [name], tagged[0]) == tagged[:1]
        if alias:
            subset = [r for r in page["items"] if r["type"] == "minecraft:"+alias]
            assert [(r["x"], r["z"], r["variant"]) for r in subset] == [(r["x"], r["z"], tag) for r in tagged]
            assert count_at(server, dim, [alias], tagged[0]) == subset[:1]
            assert not count_at(server, dim, [alias], ordinary)
            assert not count_at(server, dim, names, tagged[0], 2)
        region = export(server, world, names, BOX)
        assert [without_distance(r) for r in region["structures"]] == page["items"]

    world = worlds[1]
    gateways = query(server, world, ["end_gateway"], BOX)["items"]
    gateway = gateways[0]
    assert gateway["x"] % 16 or gateway["z"] % 16
    assert count_at(server, 1, ["end_gateway"], gateway) == [gateway]
    assert gateways == [without_distance(r) for r in export(server, world, ["end_gateway"], BOX)["structures"]]
    low = query(server, server.world(dim=1, seed=0), ["end_gateway"], BOX, limit=1000)["items"]
    assert (gateway["x"],gateway["z"]) not in {(r["x"],r["z"]) for r in low}

    world = worlds[0]
    first = query(server, world, ["mineshaft"], BOX)
    assert len(first["items"]) == 100 and first["nextCursor"]
    second = query(server, world, ["mineshaft"], BOX, cursor=first["nextCursor"])
    records = export(server, world, ["mineshaft"], BOX)["structures"]
    assert first["items"]+second["items"] == [without_distance(r) for r in records[:200]]
    full = query(server, world, ["mineshaft"], BOX, limit=1000)
    assert len(full["items"]) == min(1000,len(records))
    assert count_at(server, 0, ["mineshaft"], first["items"][0]) == first["items"][:1]
    params = dict(BOX, types="minecraft:mineshaft", stage="candidate", limit=1001)
    server.request(f"/v1/worlds/{world}/structures?"+urlencode(params), status=422)


def without_distance(record):
    return {k:v for k,v in record.items() if k != "distanceFromCenter"}


def verify_veins(server, world):
    bounds = dict(minX=-128, minZ=-128, maxX=128, maxZ=128)
    names = ["iron_vein", "copper_vein"]
    rows = query(server, world, names, bounds)["items"]
    # Split cells across X strips and a page transition between two type IDs.
    uneven = dict(minX=-477,minZ=-450,maxX=483,maxZ=470)
    wanted = [without_distance(r) for r in export(server,world,names,uneven)["structures"]]
    paged = []
    cursor = {}
    while True:
        page = query(server,world,names,uneven,limit=13,**cursor)
        paged.extend(page["items"])
        if not page["nextCursor"]:
            break
        cursor = {"cursor":page["nextCursor"]}
    assert len(wanted) > 13 and paged == wanted
    golden = json.loads((ROOT/"fixtures/vanilla-veins.json").read_bytes())[str(SEED)]
    for name, lo, hi in [("iron_vein",-60,-8), ("copper_vein",0,50)]:
        metal = [r for r in rows if r["type"] == "minecraft:"+name]
        assert sorted([r["x"],r["y"],r["z"]] for r in metal) == golden[name]
        assert all(r["proof"]=="estimate" and r["anchorKind"]=="veinPeak" and lo<=r["y"]<=hi for r in metal)
        assert count_at(server, 0, [name], metal[0]) == metal[:1]
    partial = query(server, world, names, dict(bounds,minX=25,maxZ=103))["items"]
    assert partial == [r for r in rows if r["x"] >= 25 and r["z"] < 103]
    assert rows == [without_distance(r) for r in export(server,world,names,bounds)["structures"]]
    _, contents = server.request(f"/v1/worlds/{world}/region-export", {
        **bounds, "structureTypes":["minecraft:"+n for n in names], "format":"csv", "includeBiomes":False,
    }, raw=True)
    table = list(csv.reader(io.StringIO(contents.decode("utf-8-sig"))))
    header = next(i for i,r in enumerate(table) if r[:2] == ["key","type"])
    for cells, record in zip(table[header+1:], rows, strict=True):
        row = dict(zip(table[header], cells, strict=True))
        assert int(row["y"]) == record["y"]
        assert row["tp"] == f"/tp @s {record['x']} {record['y']} {record['z']}"


def verify_grids(server, worlds):
    bounds = dict(minX=-21,minZ=-13,maxX=18,maxZ=12,step=8)
    for dim in (0,1):
        world = worlds[dim]
        region = export(server,world,[],bounds,includeHeightGrid=True,includeBiomeGrid=True)
        h = region["heightGrid"]
        assert (h["width"],h["height"],h["step"]) == (5,4,8)
        points = [dict(x=x,y=64,z=z) for z in range(-13,12,8) for x in range(-21,18,8)]
        samples = server.request(f"/v1/worlds/{world}/samples",dict(points=points,layers=["height.estimate","biome.block"]))["rows"]
        assert h["values"] == [r["values"]["height.estimate"] for r in samples]
        assert region["biomeGrid"]["indices"] == [r["values"]["biome.block"] for r in samples]
        assert "heightGrid" not in export(server,world,[],bounds)
        height_only = export(server,world,[],bounds,includeHeightGrid=True)
        assert height_only["heightGrid"] == h and height_only["totalSamples"] == 0
    cap = dict(minX=0,minZ=0,maxX=2048,maxZ=2048,step=4)
    assert len(export(server,worlds[0],[],cap,includeHeightGrid=True)["heightGrid"]["values"]) == 262144
    assert "heightGrid" not in export(server,worlds[0],[],dict(cap,maxZ=2049),includeHeightGrid=True)
    roof = export(server,worlds[-1],[],bounds,includeHeightGrid=True)["heightGrid"]
    assert roof == dict(width=5,height=4,step=8,values=[127.0]*20)


def compare_previous(new, old):
    counts = [0, 0, 0]
    summaries = {p["profileId"]: p for p in new.request("/v1/meta")["profiles"]}
    for entry in old.request("/v1/meta")["profiles"]:
        assert summaries[entry["profileId"]] == entry
        path = "/v1/profiles/"+entry["profileId"]
        profile = old.request(path)
        updated = new.request(path)
        assert all(profile[k] == updated[k] for k in profile if k not in ("rulesHash","dimensions"))
        if profile["dimensions"] == updated["dimensions"]:
            assert profile == updated
        for dim, spec in enumerate(profile["dimensions"], -1):
            current = updated["dimensions"][dim+1]
            assert all(spec[k] == current[k] for k in spec if k != "structures")
            assert all(t in current["structures"] for t in spec["structures"])
            pair = [(s, s.world(profile["javaVersion"], dim, MIN)) for s in (old,new)]
            bounds = dict(minX=-973,minZ=-829,maxX=987,maxZ=1031)
            for t in spec["structures"]:
                for stage in t["stages"]:
                    box = dict(minX=-128,minZ=-128,maxX=128,maxZ=128) if t["anchorKind"]=="veinPeak" else bounds
                    pages = [query(s,w,[t["id"].split(":")[1]],box,stage,limit=1000) for s,w in pair]
                    assert all(page["nextCursor"] is None for page in pages)
                    for previous, current in zip(pages[0]["items"], pages[1]["items"], strict=True):
                        if "variant" not in previous:
                            current.pop("variant", None)
                    assert pages[0]["items"] == pages[1]["items"]
                    counts[0] += 1
                    counts[1] += len(pages[0]["items"])
            req = dict(minX=-167,minZ=14,maxX=691,maxZ=829,includeBiomeGrid=True,step=64,
                       structureTypes=[t["id"] for t in spec["structures"]])
            for fmt in ("json","csv"):
                results = []
                for s,w in pair:
                    result = s.request(f"/v1/worlds/{w}/region-export",dict(req,format=fmt),raw=fmt=="csv")
                    if fmt == "csv":
                        result = result[1].replace(w.encode(), b"WORLD")
                    else:
                        result.pop("worldId")
                    results.append(result)
                if fmt == "json":
                    for previous, current in zip(results[0]["structures"], results[1]["structures"], strict=True):
                        if "variant" not in previous:
                            current.pop("variant", None)
                assert results[0] == results[1]
                counts[2] += 1
    print("Previous release matched %d structure queries, %d records and %d region exports." % tuple(counts))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--previous-exe",type=Path,help="also compare all legacy structure types and export formats")
    cli.add_argument("--previous-profiles",type=Path,default=ROOT/"profiles",help="catalog understood by the previous executable")
    args = cli.parse_args()
    with Server() as server:
        worlds = {d:server.world(dim=d,seed=SEED) for d in (-1,0,1)}
        verify_features(server,worlds)
        verify_veins(server,worlds[0])
        verify_grids(server,worlds)
        if args.previous_exe:
            harness.EXE = args.previous_exe.resolve(strict=True)
            with Server("--profiles-dir",str(args.previous_profiles)) as old:
                compare_previous(server, old)
    print("V3 structure variants, seed-finder witnesses, pagination, vein peaks, CSV and height grids passed.")
