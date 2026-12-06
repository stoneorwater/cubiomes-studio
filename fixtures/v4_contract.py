"""Differential tests for every added version and preset, through the release API."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
import io
import itertools
import json
import math
import random
import struct
from harness import (DIMS, LAYERS, MIN, ROOT, Server, area, cluster, point_biome,
                     ref, structure, urlencode, uuid)

ORIGINAL = {"1.18.2","1.19.2","1.19.4","1.20.6","1.21.1","1.21.3","1.21.4"}
TYPES = dict(desert_pyramid=1,jungle_pyramid=2,swamp_hut=3,igloo=4,village=5,ocean_ruin=6,
             shipwreck=7,monument=8,mansion=9,pillager_outpost=10,ruined_portal=11,
             ruined_portal_nether=12,ancient_city=13,buried_treasure=14,mineshaft=15,
             fortress=18,bastion_remnant=19,end_city=20,end_gateway=21,trail_ruins=23,trial_chambers=24,
             stronghold=-1,igloo_basement=4,end_city_ship=20,desert_well=16,amethyst_geode=17,end_island=22)
LEGACY_START = {
    -1: {"fortress":0,"bastion_remnant":16,"ruined_portal_nether":16},
     0: {"stronghold":-1,"mineshaft":-1,"village":-1,"desert_pyramid":3,"jungle_pyramid":3,
         "swamp_hut":4,"monument":8,"igloo":9,"igloo_basement":9,"mansion":11,
         "buried_treasure":13,"ocean_ruin":13,"shipwreck":13,"desert_well":13,
         "pillager_outpost":14,"ruined_portal":16,"amethyst_geode":17},
     1: {"end_city":9,"end_city_ship":9,"end_gateway":13,"end_island":13}}


def points(v,d,seed,pts):
    text="".join(f"{x} {y} {z}\n" for x,y,z in pts).encode()
    return [list(map(int,row.split())) for row in ref(v,d,seed,"points",data=text).splitlines()]


def jobs(s,v,p,stats):
    # Compute expected matches independently of the API and its optimized search.
    ids={b["id"]: b["index"] for b in p["biomes"]}
    one=point_biome()
    ar=area()
    seeds=range(-4,5)
    leaves=[one,ar]
    if v!="b1.7.3":
        leaves += [structure("village",640,"biomeViable"), cluster("village",800,2,600)]
    for leaf in leaves:
        expected=[]
        for seed in seeds:
            if leaf["op"]=="biomeAt":
                hit=points(v,0,seed,[(-1,64,16)])[0][0]==ids[one["oneOf"][0]]
            elif leaf["op"]=="biomeInArea":
                pts=[(-1+i,64,1+j) for j in range(-28,29,7) for i in range(-28,29,7) if i*i+j*j<=32**2]
                hit=any(r[1] in {ids[k] for k in ar["oneOf"]} for r in points(v,0,seed,pts))
            else:
                r=leaf["radius"]
                rows=ref(v,0,seed,"structure",5,int(leaf["stage"]=="biomeViable"),-r,-r,r+1,r+1)
                ps=[tuple(map(int,row.split())) for row in rows.splitlines()]
                ps=[p for p in ps if p[0]**2+p[1]**2<=r*r]
                hit=bool(ps) if leaf["op"]=="structureCount" else any(math.dist(a,b)<=600 for a,b in itertools.combinations(ps,2))
            if hit: expected.append(seed)
        jid=s.job(leaf,seeds.start,seeds.stop-1,workers=3,version=v)["jobId"]
        s.wait(jid)
        rows,_=s.results(jid)
        assert sorted(int(r["seed"]) for r in rows)==expected,(v,leaf,expected,rows)
        stats["searchIntervals"]+=1
        stats["searchSeedDecisions"]+=len(seeds)


def check(v):
    stats=Counter()
    rng=random.Random(v)
    with Server("--simd","avx2") as s:
        p=s.request("/v1/profiles/java-"+v)
        large=v.endswith("-large-biomes")
        version=p["javaVersion"]
        modern=version.startswith("26.") or (not version.startswith("b") and int(version.split(".")[1])>=18)
        max_y=128 if version.startswith("b") or version=="1.0.0" else 256
        assert p["presetId"]=="minecraft:"+("large_biomes" if large else "normal")
        if version.startswith("b"):
            s.request("/v1/worlds",dict(requestId=str(uuid.uuid4()),profileId=p["profileId"],seed="1",dimension=DIMS[2]),status=422)
        palette={b["index"]:b for b in p["biomes"]}
        if not modern and version=="1.12.2":
            names={b["id"].split(":")[1] for b in palette.values()}
            assert {"snowy_tundra","mushroom_field_shore","wooded_hills","modified_jungle","shattered_savanna"}<=names
        changed_preset=False
        for spec in p["dimensions"]:
            d=DIMS.index(spec["id"])-1
            lo,hi=spec["minY"],spec["maxYExclusive"]
            assert (lo,hi)==((-64,320) if modern and d==0 else (0,max_y))
            layers=[x["id"] for x in spec["layers"]]
            if not modern: assert layers==LAYERS[:2]
            seed=MIN+17
            world=s.world(v,d,seed)
            base=f"/v1/worlds/{world}"
            pts=[(-1,lo,-17),(0,hi-1,0),(29999999,hi-1,-29999999)]+[
                (rng.randrange(-10000,10000),rng.randrange(lo,hi),rng.randrange(-10000,10000)) for _ in range(29)]
            body=dict(layers=layers,points=[dict(x=x,y=y,z=z) for x,y,z in pts])
            expected=points(v,d,seed,pts)
            got=s.request(base+"/samples",body)["rows"]
            for row,want in zip(got,expected,strict=True):
                vals=[row["values"][l] for l in layers]
                assert vals[0] in palette and vals[1] in palette
                if layers[-1]=="height.estimate": vals[-1]=struct.unpack("<i",struct.pack("<f",vals[-1]))[0]
                assert vals==want,(v,d,row,want)
            stats["samplePoints"]+=len(pts)
            if large and d==0:
                normal=points(version,d,seed,pts)
                changed_preset=any(a[:2]!=b[:2] for a,b in zip(normal,expected))
            for y in (lo-1,hi):
                s.request(base+"/samples",dict(layers=LAYERS[:1],points=[dict(x=0,y=y,z=0)]),status=422)
            if not modern:
                s.request(base+"/tiles/climate.depth/0/0/0?y=64",status=422)
                s.request(base+"/region-export",dict(minX=0,minZ=0,maxX=16,maxZ=16,includeHeightGrid=True),status=422)
                for leaf in (dict(point_biome(),at=dict(x=0,y=hi,z=0)),dict(area(),y=hi)):
                    s.request("/v1/jobs",dict(requestId=str(uuid.uuid4()),profileId=p["profileId"],filterVersion=1,filter=leaf),status=422)
            # Whole CBT1 payload for both block and quart, plus Voronoi and LOD boundaries.
            for l,lod in ((0,0),(1,2)):
                step=1<<lod
                tx,tz=-1, (5 if d==1 else 0)
                _,tile=s.request(base+f"/tiles/{LAYERS[l]}/{lod}/{tx}/{tz}?y=77",raw=True)
                assert tile[:16]==struct.pack("<4sBBHHHI",b"CBT1",1,1,0,256,256,131072)
                assert tile[16:]==ref(v,d,seed,"grid",l,tx*256*step,77,tz*256*step,step),(v,d,l)
                stats["fullTiles"]+=1
            bounds=(-611,-523,650,1300)
            box=dict(zip(("minX","minZ","maxX","maxZ"),bounds))
            catalog={t["id"].split(":")[1]:t for t in spec["structures"]}
            if not modern:
                minor={"b1.7.3":-2,"b1.8.1":-1}.get(version,int(version.split(".")[1]))
                assert set(catalog)=={name for name,start in LEGACY_START[d].items() if minor>=start}
            if modern and d==0:
                veins=json.loads((ROOT/"fixtures/vanilla-veins.json").read_bytes())["1"]
                vein_world=s.world(v,0,1)
                for metal in ("iron_vein","copper_vein"):
                    q=dict(minX=-128,minZ=-128,maxX=128,maxZ=128,types="minecraft:"+metal,stage="terrainEstimate")
                    rows=s.request(f"/v1/worlds/{vein_world}/structures?"+urlencode(q))["items"]
                    assert sorted([r["x"],r["y"],r["z"]] for r in rows)==sorted(veins.get(metal,[]))
                    stats["vanillaVeinSets"]+=1
            for name,t in catalog.items():
                if name not in TYPES: continue
                for stage in t["stages"]:
                    code=TYPES[name]
                    tag=name.split("_")[-1] if name in ("igloo_basement","end_city_ship") else None
                    mode="structure-variants" if tag else "structure"
                    rows=ref(v,d,seed,mode,code,["candidate","biomeViable","terrainEstimate"].index(stage),*bounds)
                    coords=sorted(tuple(map(int,r.split()[:2])) for r in rows.splitlines() if not tag or r.split()[-1].decode()==tag)
                    got=s.request(base+"/structures?"+urlencode(dict(box,types=t["id"],stage=stage,limit=1000)))
                    assert got["nextCursor"] is None and [(r["x"],r["z"]) for r in got["items"]]==coords,(v,d,name,stage)
                    stats["structureSets"]+=1
            small=dict(minX=-27,minZ=11,maxX=8,maxZ=29)
            exp=s.request(base+"/region-export",dict(small,step=4,includeBiomeGrid=True))
            coords=[(x,64,z) for z in range(11,29,4) for x in range(-27,8,4)]
            assert exp["biomeGrid"]["indices"]==[r[0] for r in points(v,d,seed,coords)]
            assert sum(r["samples"] for r in exp["biomeStats"])==len(coords)
            if d==0:
                sx,sz=map(int,ref(v,d,seed,"spawn").split())
                assert exp["spawn"]==dict(x=sx,y=None,z=sz)
            stats["regionExports"]+=1
            # Export a whole placement region in both formats. The expected
            # anchors come directly from the C oracle (including empty eras).
            name=next((n for n in ("village","fortress","end_city") if n in catalog), None)
            ids=["minecraft:"+name] if name else []
            settings=dict(box,step=64,structureTypes=ids,structureStage="candidate",includeBiomes=False)
            expected_coords=[]
            if name:
                out=ref(v,d,seed,"structure",TYPES[name],0,*bounds)
                expected_coords=sorted(tuple(map(int,r.split())) for r in out.splitlines())
            region=s.request(base+"/region-export",settings)
            assert [(r["x"],r["z"]) for r in region["structures"]]==expected_coords
            _,raw=s.request(base+"/region-export",dict(settings,format="csv"),raw=True)
            records=list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
            header=next(i for i,row in enumerate(records) if row[:2]==["key","type"])
            assert [(int(row[3]),int(row[5])) for row in records[header+1:]]==expected_coords
            stats["regionExports"]+=2
        assert not large or changed_preset
        jobs(s,v,p,stats)
    print("verified",v,dict(stats),flush=True)
    return v,stats


if __name__=="__main__":
    versions=sorted(p.stem[5:] for p in (ROOT/"profiles").glob("java-*.json") if p.stem[5:] not in ORIGINAL)
    with ThreadPoolExecutor(max_workers=3) as pool:
        results=dict(pool.map(check,versions))
    counts=sum(results.values(),Counter())
    with Server() as s:
        meta=s.request("/v1/meta")
        build=meta["engineBuild"]
        ids={p["profileId"] for p in meta["profiles"]}
        assert ids=={"java-"+v for v in set(versions)|ORIGINAL}
        schemas=json.loads((ROOT/"fixtures/openapi.json").read_bytes())["components"]["schemas"]
        for summary in meta["profiles"]:
            detail=s.request("/v1/profiles/"+summary["profileId"])
            for schema,value in (("ProfileSummary",summary),("Profile",detail)):
                assert set(schemas[schema]["required"])<=value.keys()<=schemas[schema]["properties"].keys()
        for v in ("26.2","26.3"):
            assert "java-"+v not in ids
            s.request("/v1/profiles/java-"+v,status=404)
    (ROOT/"fixtures/v4-results.json").write_text(json.dumps(dict(engineBuild=build,counts=counts,profiles=results),indent=2)+"\n")
    print(dict(counts))
