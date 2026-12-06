"""Check enabled patch adapters against coordinates sampled by Mojang's server."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import random
import os
import subprocess
import tempfile

from harness import ROOT, Server, LAYERS, MIN
from vanilla_probe import CLASSES, names
from version_audit import download


def probe(version, cache, jdk, java25):
    meta = json.loads((cache/(version+"-metadata.json")).read_bytes())
    mappings = cache/(version+"-mappings.txt")
    spec = meta["downloads"].get("server_mappings")
    if spec:
        download(spec["url"], spec["sha1"], mappings)
        bindings=dict(row.split("=",1) for row in names(mappings.read_text(encoding="utf-8")).splitlines())
        if "Key.identifier" in bindings: bindings["Key.location"]=bindings["Key.identifier"]
    else:
        bindings=dict(CLASSES, **{"Key.location":"identifier"})
    runtime = cache/(version+"-audit")
    jars = [*runtime.glob("versions/*/*.jar"), *runtime.glob("libraries/**/*.jar")]
    assert jars
    with tempfile.TemporaryDirectory() as tmp, Server() as server:
        work = Path(tmp)
        (work/"names").write_text("\n".join(f"{k}={v}" for k,v in bindings.items()),encoding="ascii")
        subprocess.run([jdk/"javac.exe", "-d", work, ROOT/"oracle/VanillaProbe.java"], check=True)
        rng = random.Random(251)
        points = [(seed, rng.randrange(-30000,30000), rng.randrange(-64,320), rng.randrange(-30000,30000))
                  for seed in (0, MIN, 1<<48) for _ in range(64)]
        points += [(0, x, 80, -5760) for x in range(-3000,-2850,3)]
        # This coordinate lies in a box relabeled from dark forest in 1.21.5.
        points += [(0, -237032, 80, 208753)]
        (work/"points").write_text("".join("%d %d %d %d\n"%p for p in points))
        subprocess.run([java25 if meta["javaVersion"]["majorVersion"]>=25 else jdk/"java.exe",
                        "-Xmx1G","-cp",os.pathsep.join(map(str,[work,*jars])),
                        "probe.VanillaProbe","names","points","rows","--biomes"],cwd=work,check=True)
        rows = (work/"rows").read_text().splitlines()
        biomes = {b["index"]:b["id"] for b in server.request("/v1/profiles/java-"+version)["biomes"]}
        depth = 0
        for seed in (0, MIN, 1<<48):
            selected = [(p, row.split()) for p,row in zip(points,rows,strict=True) if p[0]==seed]
            wid = server.world(version,0,seed)
            output = server.request(f"/v1/worlds/{wid}/samples",dict(layers=LAYERS[:8],
                       points=[dict(x=p[1],y=p[2],z=p[3]) for p,_ in selected]))["rows"]
            for (p,expected),got in zip(selected,output,strict=True):
                values = got["values"]
                for i,l in enumerate(LAYERS[:8]):
                    if i == 6 and abs(values[l]-int(expected[i]))==1:
                        depth += 1
                    else:
                        actual = biomes[values[l]] if i<2 else str(values[l])
                        assert actual == expected[i], (version,p,l,actual,expected[i])
        print("vanilla",version,len(rows),depth,flush=True)
        return version, dict(points=len(rows), comparedFields=8, biomeMismatches=0,
                             depthOneUnitDifferences=depth, mappingsSha1=spec["sha1"] if spec else None,
                             rowsSha256=hashlib.sha256(("\n".join(rows)+"\n").encode()).hexdigest())


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--jdk-bin",type=Path,required=True)
    cli.add_argument("--java25",type=Path,required=True)
    cli.add_argument("--cache",type=Path,default=Path(tempfile.gettempdir())/"cubiomes-vanilla-ref")
    args=cli.parse_args()
    versions=("1.20.1","1.20.4","1.21.5","1.21.6","1.21.7","1.21.8","1.21.9","1.21.10","1.21.11","26.1","26.1.1","26.1.2")
    with ThreadPoolExecutor(max_workers=2) as pool:
        result=dict(pool.map(lambda v: probe(v,args.cache,args.jdk_bin,args.java25),versions))
    Path(__file__).with_name("version-probe.json").write_text(json.dumps(result,indent=2)+"\n")
