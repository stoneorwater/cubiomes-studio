"""Run HTTP/CBT1 vs independent C and scalar vs AVX2. Rewrites only measured fixtures."""
from harness import *
from collections import Counter
import hashlib
import random
import struct
import argparse
from concurrent.futures import ProcessPoolExecutor
from itertools import islice

stats = Counter()
versions = ["1.18.2","1.19.2","1.19.4","1.20.6","1.21.1","1.21.3","1.21.4"]
out = ROOT / "fixtures"

def samples(servers,points_per_seed,selected=versions):
    for version in selected:
        for d in [-1,0,1]:
            layers = LAYERS if d==0 else (LAYERS[:2]+[LAYERS[8]] if d==1 else LAYERS[:2])
            for seed in [MIN, MAX, -1, 0, 1, 1+(1<<48), 9007199254740993, -(1<<48)]:
                rng = random.Random(f"{version}:{d}:{seed}")
                ys = [-64,-63,-1,0,3,4,63,64,319] if d==0 else [0,1,3,4,63,64,127,255]
                edges=[-30000000,-29999999,-513,-512,-257,-256,-17,-16,-5,-4,-1,0,1,3,4,15,16,255,256,29999999]
                points=[(rng.choice(edges) if i<32 else rng.randrange(-30000000,30000000),
                         rng.choice(ys),rng.choice(edges) if i<32 else rng.randrange(-30000000,30000000)) for i in range(points_per_seed)]
                buf=ref(version,d,seed,"points",data="".join(f"{x} {y} {z}\n" for x,y,z in points).encode())
                expected=[list(map(int,line.split())) for line in buf.splitlines()]
                for s in servers:
                    wid=s.world(version,d,seed)
                    rows=[]
                    for i in range(0,len(points),253):
                        rows+=s.request(f"/v1/worlds/{wid}/samples",{"points":[dict(x=x,y=y,z=z) for x,y,z in points[i:i+253]],"layers":layers})["rows"]
                    assert len(rows)==len(expected)==len(points)
                    for p,want,got in zip(points,expected,rows):
                        assert p==(got["x"],got["y"],got["z"])
                        values=[got["values"][l] for l in layers]
                        if d>=0: values[-1]=struct.unpack("<i",struct.pack("<f",values[-1]))[0]
                        assert values==want,(version,d,seed,p,s.args,values,want)
                        stats["sample_values"]+=len(values)
                    s.request(f"/v1/worlds/{wid}",method="DELETE",status=204)
                stats["independent_sample_points"]+=len(points)
        print("samples",version,flush=True)

def nightly_version(version):
    # Each process owns two independent HTTP clients, services and temporary DBs.
    stats.clear()
    with Server("--simd","scalar") as scalar, Server("--simd","avx2") as simd:
        samples((scalar,simd),12501,[version])
    return dict(stats)

def tiles(servers):
    cases=[]
    for version in versions:
        for d in (-1,0,1):
            cases.extend((version,d,MIN,l,0,-1,0,-1 if d==0 else 0) for l in [0,1])
            cases.append((version,d,MIN,0,0,0,0,-1 if d==0 else 0))
            cases.append((version,d,MAX,0,2,0,0,319 if d==0 else 255))
    for version in ("1.21.1","1.21.4"):
        cases.extend((version,0,-1,l,2,-1,-1,63) for l in range(2,9))
        cases.extend((version,0,1,1,lod,-1,0,-64) for lod in [1,4,6,8,17])
    cases.extend([("1.21.4",0,MIN,6,2,29296,-1,-2),("1.21.1",0,0,8,10,-115,0,100)])
    cases.extend((v,1,MIN,8,0,-4,6,127) for v in ("1.21.1","1.21.4"))
    manifest=[]
    for version,d,seed,l,lod,tx,tz,y in cases:
        step=1<<lod
        expected=ref(version,d,seed,"grid",l,tx*256*step,y,tz*256*step,step)
        mask=bytearray(8192); valid=0
        for j in range(256):
            for i in range(256):
                if -30000000<=(tx*256+i)*step<30000000 and -30000000<=(tz*256+j)*step<30000000:
                    k=j*256+i;mask[k//8]|=1<<(k%8);valid+=1
        hdr=struct.pack("<4sBBHHHI",b"CBT1",1,1 if l<2 else (3 if l==8 else 2),int(valid<65536),256,256,len(expected))
        expected=hdr+expected+(mask if valid<65536 else b"")
        for s in servers:
            wid=s.world(version,d,seed);path=f"/v1/worlds/{wid}/tiles/{LAYERS[l]}/{lod}/{tx}/{tz}?y={y}"
            h,data=s.request(path,raw=True)
            if expected!=data:
                idx=next((i for i,(a,b) in enumerate(zip(expected,data)) if a!=b),min(len(expected),len(data)))
                raise AssertionError((version,d,seed,l,lod,tx,tz,y,idx,data[idx:idx+12],expected[idx:idx+12]))
            _,empty=s.request(path,headers={"If-None-Match":h["etag"]},status=304,raw=True);assert not empty
            stats["cbt1_pixels"]+=65536;stats["cbt1_responses"]+=1
            s.request(f"/v1/worlds/{wid}",method="DELETE",status=204)
        if (version,d,seed,l,lod,tx) in [("1.21.4",0,MIN,0,0,-1),("1.21.4",0,MIN,6,2,29296),("1.21.1",0,-1,8,2,-1)]:
            name=f"{LAYERS[l]}.cbt1";(out/name).write_bytes(data)
            manifest.append(dict(file=name,version=version,dimension=DIMS[d+1],seed=str(seed),lod=lod,tx=tx,tz=tz,y=y,sha256=hashlib.sha256(data).hexdigest(),valid=valid))
    (out/"tiles.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf-8")
    print("tiles",stats,flush=True)

def structures(servers):
    types = dict(desert_pyramid=1,jungle_pyramid=2,swamp_hut=3,igloo=4,village=5,ocean_ruin=6,shipwreck=7,monument=8,mansion=9,pillager_outpost=10,ruined_portal=11,ruined_portal_nether=12,ancient_city=13,buried_treasure=14,fortress=18,bastion_remnant=19,end_city=20,trail_ruins=23,trial_chambers=24,stronghold=-1)
    types.update(mineshaft=15, end_gateway=21, igloo_basement=4, end_city_ship=20)
    variants = {"end_city_ship":"ship", "igloo_basement":"basement"}
    vein_golden = json.loads((out/"vanilla-veins.json").read_bytes())
    for version in versions:
        p=servers[0].request("/v1/profiles/java-"+version)
        for d,dim_spec in enumerate(p["dimensions"],-1):
            catalog={t["id"].removeprefix("minecraft:"):t for t in dim_spec["structures"]}
            for name in (("mineshaft","igloo_basement","iron_vein","copper_vein") if d==0
                         else ("end_gateway","end_city_ship") if d==1 else ()):
                assert name in catalog,(version,d,name)
            if d==0:
                for metal in ("iron_vein","copper_vein"):
                    assert (catalog[metal]["proof"],catalog[metal]["anchorKind"]) == ("estimate","veinPeak")
                assert catalog["igloo_basement"]["stages"] == catalog["igloo"]["stages"]
            if d==1:
                assert catalog["end_city_ship"]["stages"] == catalog["end_city"]["stages"]
            seed=-(1<<63) if version=="1.21.4" else 1
            ids=[s.world(version,d,seed) for s in servers]
            if d==0:
                expected=tuple(map(int,ref(version,d,seed,"spawn").split()))
                for s,w in zip(servers,ids):
                    got=s.request(f"/v1/worlds/{w}/spawn")
                    assert (got["x"],got["z"])==expected and got["y"] is None and got["proof"]=="estimate";stats["spawns"]+=1
            for t in dim_spec["structures"]:
                name=t["id"];short=name.split(":")[-1]
                for stage in t["stages"]:
                    b=(-2176,-2048,2176,2048)
                    if short in ("iron_vein","copper_vein"):
                        b=(-128,-128,128,128)
                        expected=sorted((x,z,y,None) for x,y,z in vein_golden[str(seed)].get(short,[]))
                    else:
                        code=types[short]
                        if code==14: b=(-513,-383,511,641)
                        variant_type = code in (4,11,12,20)
                        op = "structure-variants" if variant_type else "structure"
                        rows=ref(version,d,seed,op,code,["candidate","biomeViable","terrainEstimate"].index(stage),*b).decode().splitlines()
                        expected=[]
                        for row in rows:
                            x,z,*tag = row.split()
                            variant = tag[0] if tag and tag[0] != "-" else None
                            if short not in variants or variants[short] == variant:
                                expected.append((int(x),int(z),None,variant))
                        expected.sort()
                    for s,w in zip(servers,ids):
                        params=dict(zip(["minX","minZ","maxX","maxZ"],b),types=name,stage=stage,limit=1000)
                        page=s.request(f"/v1/worlds/{w}/structures?"+urlencode(params))
                        assert page["nextCursor"] is None
                        assert [(i["x"],i["z"],i["y"],i.get("variant")) for i in page["items"]]==expected,(version,d,name,stage)
                        assert all(i["stage"]==stage and i["dimension"]==dim_spec["id"] and i["type"]==name for i in page["items"])
                        stats["structure_sets"]+=1;stats["structure_records"]+=len(expected)
    print("structures",stats,flush=True)

if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("--nightly",action="store_true",help="at least 100,000 points for every profile and dimension")
    args=cli.parse_args()
    with Server("--simd","scalar") as scalar, Server("--simd","avx2") as simd:
        servers=(scalar,simd)
        if args.nightly:
            with ProcessPoolExecutor(max_workers=3) as pool:
                for measured in pool.map(nightly_version,versions):
                    stats.update(measured)
        else:
            samples(servers,127)
        tiles(servers);structures(servers)
        pale=json.loads((out/"pale-garden.json").read_text())
        for server in servers:
            world=server.world(pale["version"],0,int(pale["seed"]))
            pts=[{k:row[k] for k in ("x","y","z")} for row in pale["points"]]
            rows=server.request(f"/v1/worlds/{world}/samples",dict(points=pts,layers=["biome.quart"]))["rows"]
            assert [r["values"]["biome.quart"] for r in rows]==[r["expected"] for r in pale["points"]]
            stats["pale_boundary_points"]+=2
        result=dict(engineBuild=scalar.request("/v1/meta")["engineBuild"],counts=dict(stats))
        (out/("nightly-results.json" if args.nightly else "accuracy-results.json")).write_text(json.dumps(result,indent=2)+"\n")
        print(result)
