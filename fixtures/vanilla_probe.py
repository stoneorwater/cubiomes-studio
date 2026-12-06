"""Optional second reference. Run with a JDK 21 bin directory on PATH.
Uses official server JARs and matching Mojang mappings. Caches downloads outside the project.
"""
from harness import *
import argparse, hashlib, math, random, re, shutil, statistics, urllib.request, zipfile

CLASSES = {
    "Constants":"net.minecraft.SharedConstants","Bootstrap":"net.minecraft.server.Bootstrap",
    "Vanilla":"net.minecraft.data.registries.VanillaRegistries","Provider":"net.minecraft.core.HolderLookup$Provider",
    "Registries":"net.minecraft.core.registries.Registries","Getter":"net.minecraft.core.HolderGetter",
    "Holder":"net.minecraft.core.Holder","Key":"net.minecraft.resources.ResourceKey","Pos":"net.minecraft.core.BlockPos",
    "Height":"net.minecraft.world.level.LevelHeightAccessor","Target":"net.minecraft.world.level.biome.Climate$TargetPoint",
    "HeightType":"net.minecraft.world.level.levelgen.Heightmap$Types","Sampler":"net.minecraft.world.level.biome.Climate$Sampler",
    "Manager":"net.minecraft.world.level.biome.BiomeManager","NoiseSource":"net.minecraft.world.level.biome.BiomeManager$NoiseBiomeSource",
    "MultiNoise":"net.minecraft.world.level.biome.MultiNoiseBiomeSource","Source":"net.minecraft.world.level.biome.BiomeSource",
    "Presets":"net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterLists","Settings":"net.minecraft.world.level.levelgen.NoiseGeneratorSettings",
    "RandomState":"net.minecraft.world.level.levelgen.RandomState","Generator":"net.minecraft.world.level.levelgen.NoiseBasedChunkGenerator",
    "Router":"net.minecraft.world.level.levelgen.NoiseRouter","Density":"net.minecraft.world.level.levelgen.DensityFunction",
    "Context":"net.minecraft.world.level.levelgen.DensityFunction$FunctionContext",
    "SinglePoint":"net.minecraft.world.level.levelgen.DensityFunction$SinglePointContext"}

def vein_peaks(rows):
    peaks = {}
    for row in rows.splitlines():
        seed, x, y, z, toggle, ridged = row.split()
        x, y, z = int(x), int(y), int(z)
        toggle = float(toggle)
        name, bottom, top = ("copper_vein", 0, 50) if toggle > 0 else ("iron_vein", -60, -8)
        edge = min(y-bottom, top-y)
        strength = abs(toggle) - 0.2 * max(0, 1-edge/20)
        if edge < 0 or strength < 0.4000000059604645 or float(ridged) >= 0:
            continue
        cell = peaks.setdefault(seed, {}).setdefault(name, {})
        key = (x//32, z//32)
        if key not in cell or strength > cell[key][0]:
            cell[key] = (strength, [x, y, z])
    return {seed: {name: sorted(v[1] for v in cells.values()) for name,cells in metals.items()}
            for seed,metals in peaks.items()}
def names(data):
    mapping={}
    byname={v:k for k,v in CLASSES.items()}
    owner=None
    for line in data.splitlines():
        if line.startswith("#") or " -> " not in line:continue
        left,right=line.strip().split(" -> ")
        if not line.startswith(" "):
            owner=byname.get(left)
            if owner:mapping[owner]=right.removesuffix(":")
        elif owner:
            method=left.split(" ")[-1].split("(")[0]
            if method=="create" and owner=="RandomState" and "create(net.minecraft.world.level.levelgen.NoiseGeneratorSettings," not in left:continue
            if method=="getOrThrow" and "getOrThrow(net.minecraft.resources.ResourceKey)" not in left:continue
            if method=="getNoiseBiome" and "getNoiseBiome(int,int,int," not in left:continue
            if method not in ("location","sampler") or "(" in left:
                mapping[owner+"."+method]=right
    return "\n".join(f"{k}={v}" for k,v in mapping.items())

def verified(url,sha1,file):
    if not file.is_file() or hashlib.sha1(file.read_bytes()).hexdigest()!=sha1:
        contents=urllib.request.urlopen(url,timeout=90).read()
        assert hashlib.sha1(contents).hexdigest()==sha1
        file.write_bytes(contents)

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache",type=Path,default=Path(tempfile.gettempdir())/"cubiomes-vanilla-ref")
    cli.add_argument("--jdk-bin",type=Path)
    args=cli.parse_args()
    def exe(n):return str(args.jdk_bin/(n+".exe")) if args.jdk_bin else n
    cache=args.cache;cache.mkdir(parents=True,exist_ok=True)
    manifest="https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
    index={v["id"]:v for v in json.load(urllib.request.urlopen(manifest,timeout=60))["versions"]}
    output={}
    for v in ["1.21.1","1.21.4"]:
        entry=index[v];meta_file=cache/(v+"-metadata.json")
        verified(entry["url"],entry["sha1"],meta_file);meta=json.loads(meta_file.read_bytes())
        jar=cache/(v+".jar");mappings=cache/(v+"-mappings.txt")
        for k,path in [("server",jar),("server_mappings",mappings)]:
            spec=meta["downloads"][k];verified(spec["url"],spec["sha1"],path)
        with tempfile.TemporaryDirectory() as t, Server("--simd","avx2") as backend:
            work=Path(t);lib=work/"lib";lib.mkdir()
            with zipfile.ZipFile(jar) as a:
                for name in a.namelist():
                    if name.startswith(("META-INF/libraries/","META-INF/versions/")) and name.endswith(".jar"):
                        outputjar=lib/Path(name).name
                        assert not outputjar.exists()
                        with a.open(name) as src,outputjar.open("wb") as dst:shutil.copyfileobj(src,dst)
            (work/"names").write_text(names(mappings.read_text(encoding="utf-8")),encoding="ascii")
            rng=random.Random(101);points=[]
            for seed in [0,1,-1,MIN,MAX,1+(1<<48)]:
                points += [(seed,x,y,z) for x,y,z in [(-2940,80,-5760),(-2936,80,-5760),(-1,-1,-1),(0,-64,0),(1,319,-16)]]
                points += [(seed,rng.randrange(-30000,30000),rng.randrange(-64,320),rng.randrange(-30000,30000)) for _ in range(27)]
            (work/"probes").write_text("".join("%d %d %d %d\n"%p for p in points))
            subprocess.run([exe("javac"),"-d",str(work),str(ROOT/"oracle/VanillaProbe.java")],cwd=work,check=True)
            subprocess.run([exe("java"),"-Xmx1G","-cp",f".{os.pathsep}lib/*","probe.VanillaProbe","names","probes","rows","veins"],cwd=work,check=True,timeout=180)
            assert vein_peaks((work/"veins").read_text()) == json.loads((ROOT/"fixtures/vanilla-veins.json").read_bytes())
            rows=(work/"rows").read_text().splitlines();assert len(rows)==len(points)
            profile=backend.request("/v1/profiles/java-"+v)
            biomes={b["index"]:b["id"] for b in profile["biomes"]};diffs=[];errors=[];pale=[];different=Counter()
            for offset in range(0,len(points),32):
                ps=points[offset:offset+32];wid=backend.world(v,0,ps[0][0])
                http=backend.request(f"/v1/worlds/{wid}/samples",dict(points=[dict(x=x,y=y,z=z) for _,x,y,z in ps],layers=LAYERS))["rows"]
                for i,(point,values) in enumerate(zip(ps,http),offset):
                    actual=rows[i].split();values=values["values"]
                    model=[biomes[values[l]] if l.startswith("biome.") else str(values[l]) for l in LAYERS[:8]]
                    ds=[l for l,x,y in zip(LAYERS,model,actual) if x!=y]
                    for l in ds:different[l]+=1
                    if ds and len(diffs)<10:diffs.append(dict(point=point,fields=ds,model=model,java=actual[:8]))
                    errors.append(abs(values["height.estimate"]-int(actual[-1])))
                    if point[0]==0 and point[3]==-5760:pale.append(dict(x=point[1],y=point[2],z=point[3],quart=actual[1],block=actual[0]))
            output[v]=dict(engineBuild=backend.request("/v1/meta")["engineBuild"],metadataUrl=entry["url"],metadataSha1=entry["sha1"],downloads={k:meta["downloads"][k] for k in ("server","server_mappings")},
                points=len(points),comparedValues=len(points)*8,discreteMismatches=dict(different),firstMismatches=diffs,
                goldenRowsSha256=hashlib.sha256(("\n".join(rows)+"\n").encode()).hexdigest(),seedZeroBoundary=pale,
                heightReference="NoiseBasedChunkGenerator.getBaseHeight(WORLD_SURFACE_WG), first free block of noise column",
                heightErrors=dict(MAE=statistics.mean(errors),P95=sorted(errors)[math.ceil(.95*len(errors))-1],max=max(errors)))
            print(v,output[v]["discreteMismatches"],output[v]["heightErrors"],flush=True)
    (ROOT/"fixtures/vanilla-results.json").write_text(json.dumps(output,indent=2)+"\n",encoding="utf-8")
    for version,receipt in output.items():
        assert receipt["discreteMismatches"]=={"climate.depth":8},(version,receipt["discreteMismatches"])
        assert all(int(p["model"][6])-int(p["java"][6])==1 for p in receipt["firstMismatches"])
if __name__=="__main__":
    from collections import Counter
    main()
