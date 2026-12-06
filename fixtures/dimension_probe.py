"""Run the exact release jars for all three dimensions, including deferred releases."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import argparse
import hashlib
import json
import os
from pathlib import Path
import random
import subprocess
import tempfile
from harness import MIN, ROOT, Server
from vanilla_probe import CLASSES, names
from version_audit import download


def run(version, cache, jdk, java25, compiled):
    meta=json.loads((cache/(version+"-metadata.json")).read_bytes())
    runtime=cache/(version+"-audit")
    jars=[*runtime.glob("versions/*/*.jar"),*runtime.glob("libraries/**/*.jar")]
    ref="26.1.2" if version in ("26.2","26.3") else version
    mapped="server_mappings" in meta["downloads"]
    with tempfile.TemporaryDirectory() as tmp, Server() as server:
        work=Path(tmp)
        if mapped:
            spec=meta["downloads"]["server_mappings"]
            file=cache/(version+"-mappings.txt")
            download(spec["url"],spec["sha1"],file)
            bindings=dict(row.split("=",1) for row in names(file.read_text(encoding="utf-8")).splitlines())
            if "Key.identifier" in bindings: bindings["Key.location"]=bindings["Key.identifier"]
        else:
            bindings=dict(CLASSES, **{"Key.location":"identifier"})
        (work/"names").write_text("\n".join(f"{k}={v}" for k,v in bindings.items()),encoding="ascii")
        rng=random.Random(530)
        pts=[(sd,rng.randrange(-1200000,1200000),rng.randrange(0,128),rng.randrange(-1200000,1200000))
             for sd in (MIN,1<<48,0) for _ in range(240)]
        pts += [(0,-237032,80,208753),(0,-2940,80,-5760),(0,-2936,80,-5760),(0,0,64,0)]
        (work/"points").write_text("".join("%d %d %d %d\n"%p for p in pts))
        subprocess.run([java25 if meta["javaVersion"]["majorVersion"]>=25 else jdk/"java.exe",
                        "-Xmx1G","-cp",os.pathsep.join(map(str,[compiled,*jars])),"probe.DimensionProbe",
                        "names","points","rows","resolver" if version=="26.3" else "source"],cwd=work,check=True)
        rows=(work/"rows").read_text().splitlines()
        assert len(rows)==3*len(pts)
        biomes={b["index"]:b["id"] for b in server.request("/v1/profiles/java-"+ref)["biomes"]}
        layers=["biome.block","biome.quart"]
        mismatches=Counter()
        first={}
        for n,(d,dim) in enumerate([(0,"OVERWORLD"),(-1,"NETHER"),(1,"END")]):
            for i in range(0,len(pts),240):
                chunk=pts[i:i+240]
                wid=server.world(ref,d,chunk[0][0])
                actual=server.request(f"/v1/worlds/{wid}/samples",dict(layers=layers,
                           points=[dict(x=x,y=y,z=z) for _,x,y,z in chunk]))["rows"]
                for j,r in enumerate(actual):
                    name,*expect=rows[n*len(pts)+i+j].split()
                    assert name==dim
                    got=[biomes[r["values"][l]] for l in layers]
                    if got!=expect:
                        mismatches[dim]+=1
                        first.setdefault(dim,dict(point=chunk[j],adapter=got,vanilla=expect))
        result=dict(referenceProfile=ref,pointsPerDimension=len(pts),mismatchingPoints=dict(mismatches),
                    firstDifferences=first,rowsSha256=hashlib.sha256(("\n".join(rows)+"\n").encode()).hexdigest())
        print(version,dict(mismatches),flush=True)
        if ref==version and version not in ("1.20.6","1.21.4"):
            assert not mismatches,(version,first)
        if ref!=version:
            assert mismatches["OVERWORLD"]>0
        return version,result


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--jdk-bin",type=Path,required=True)
    cli.add_argument("--java25",type=Path,required=True)
    cli.add_argument("--cache",type=Path,default=Path(tempfile.gettempdir())/"cubiomes-vanilla-ref")
    args=cli.parse_args()
    CLASSES.update(End="net.minecraft.world.level.biome.TheEndBiomeSource",Resolver="net.minecraft.world.level.biome.BiomeResolver")
    versions=json.loads(Path(__file__).with_name("version-audit.json").read_text())["versions"]
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([args.jdk_bin/"javac.exe","-d",tmp,ROOT/"oracle/DimensionProbe.java",ROOT/"oracle/VanillaProbe.java"],check=True)
        with ThreadPoolExecutor(max_workers=2) as pool:
            result=dict(pool.map(lambda v:run(v,args.cache,args.jdk_bin,args.java25,Path(tmp)),versions))
    Path(__file__).with_name("dimension-probe.json").write_text(json.dumps(result,indent=2)+"\n")
