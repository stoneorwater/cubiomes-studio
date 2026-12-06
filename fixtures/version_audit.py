"""Compare vanilla worldgen data from SHA-1 checked official release server jars.

Pass Java 21 and Java 25 executable paths. Cache downloads and generated
reports outside the checkout. No server is started, and no EULA is needed.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
import http.client
import time
import urllib.request
import zipfile

MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
HEAD = "https://api.github.com/repos/Cubitect/cubiomes/commits/HEAD"


def download(url, sha, path):
    if not path.exists() or hashlib.sha1(path.read_bytes()).hexdigest() != sha:
        for attempt in range(5):
            try:
                with urllib.request.urlopen(url, timeout=120) as response:
                    data = response.read()
                if hashlib.sha1(data).hexdigest() != sha:
                    raise ValueError(f"SHA-1 mismatch for {url}")
                path.write_bytes(data)
                return
            except (OSError, http.client.IncompleteRead, ValueError):
                if attempt == 4:
                    raise
                time.sleep(attempt + 1)


def digest(data):
    return hashlib.sha256(json.dumps(data, separators=(",", ":"), sort_keys=True).encode()).hexdigest()


def inspect(entry, cache, java21, java25):
    version = entry["id"]
    metadata = cache / (version + "-metadata.json")
    download(entry["url"], entry["sha1"], metadata)
    meta = json.loads(metadata.read_bytes())
    server = meta["downloads"]["server"]
    jar = cache / (version + ".jar")
    download(server["url"], server["sha1"], jar)
    work = cache / (version + "-audit")
    work.mkdir(exist_ok=True)
    runtime = java25 if meta["javaVersion"]["majorVersion"] >= 25 else java21
    with (work / "datagen.log").open("w") as log:
        subprocess.run([runtime, "-Xmx1G", "-DbundlerMainClass=net.minecraft.data.Main", "-jar",
                        str(jar), "--reports"], cwd=work, stdout=log, stderr=subprocess.STDOUT, check=True)
    params = work / "generated/reports/biome_parameters/minecraft"
    groups = {"parameters": {p.stem: digest(json.loads(p.read_bytes())) for p in params.glob("*.json")}}
    assert groups["parameters"].keys() >= {"overworld", "nether"}, version
    with zipfile.ZipFile(jar) as bundle:
        inner, = [p for p in bundle.namelist() if p.startswith("META-INF/versions/") and p.endswith(".jar")]
        with zipfile.ZipFile(io.BytesIO(bundle.read(inner))) as data:
            for group in ("worldgen/structure_set", "worldgen/structure", "tags/worldgen/biome/has_structure",
                          "worldgen/noise", "worldgen/density_function", "worldgen/world_preset",
                          "worldgen/noise_settings", "dimension_type"):
                prefix = "data/minecraft/" + group + "/"
                files = {}
                for path in data.namelist():
                    if path.startswith(prefix) and path.endswith(".json"):
                        key = path[len(prefix):-5]
                        value = json.loads(data.read(path))
                        if group == "worldgen/noise_settings":
                            # Terrain material and surface decoration do not drive biome placement.
                            value = {k: value.get(k) for k in ("noise_router", "noise", "spawn_target",
                                     "sea_level", "ore_veins_enabled", "legacy_random_source")}
                        files[key] = digest(value)
                assert files, (version, group)
                groups[group] = files
    print("audited", version, flush=True)
    return version, (dict(metadataUrl=entry["url"], metadataSha1=entry["sha1"], serverSha1=server["sha1"],
                          groupSha256={k: digest(v) for k, v in groups.items()}), groups)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--java21", required=True)
    cli.add_argument("--java25", required=True)
    cli.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "cubiomes-vanilla-ref")
    args = cli.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    manifest = json.load(urllib.request.urlopen(MANIFEST, timeout=60))
    releases = [v for v in manifest["versions"] if v["type"] == "release"]
    ids = [v["id"] for v in releases]
    selected = releases[:ids.index("1.21.4")+1] + [releases[ids.index(v)] for v in ("1.20.1","1.20.4","1.20.6")]
    upstream = json.load(urllib.request.urlopen(HEAD, timeout=60))["sha"]
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(pool.map(lambda v: inspect(v, args.cache, args.java21, args.java25), reversed(selected)))
    receipts = {}
    for version, (receipt, groups) in results.items():
        base = "1.20.6" if version.startswith("1.20.") else "1.21.4"
        other = results[base][1]
        receipt["baseline"] = base
        receipt["changed"] = {g: sorted(k for k in files.keys() | other[g].keys()
                                        if files.get(k) != other[g].get(k)) for g, files in groups.items()}
        receipts[version] = receipt
    def overworld(v):
        file = args.cache / (v+"-audit/generated/reports/biome_parameters/minecraft/overworld.json")
        return json.loads(file.read_bytes())["biomes"]
    boxes = []
    for old, new in zip(overworld("1.21.4"), overworld("1.21.5"), strict=True):
        if old == new:
            continue
        assert old["parameters"] == new["parameters"]
        assert (old["biome"], new["biome"]) == ("minecraft:dark_forest", "minecraft:pale_garden")
        box = []
        for axis in ("temperature", "humidity", "continentalness", "erosion", "depth", "weirdness"):
            interval = old["parameters"][axis]
            box.append([round(x*10000) for x in (interval if isinstance(interval,list) else [interval]*2)])
        boxes.append(box)
    assert len(boxes) == 20
    root = Path(__file__).resolve().parents[1]
    header = (root/"vendor/cubiomes/tables/btree21wd.h").read_text()
    params = [tuple(map(int,r)) for r in re.findall(r"\{\s*(-?\d+),\s*(-?\d+)\s*\}",header)]
    expected = {tuple(map(tuple, b)) for b in boxes}
    nodes = [int(n,16) for n in re.findall(r"0x([0-9A-F]{16})",header)]
    leaves = {i for i,n in enumerate(nodes) if n>>48 == 0xff1d and
              tuple(params[(n>>(8*j)) & 255] for j in range(6)) in expected}
    cases = re.findall(r"case (\d+):",(root/"backend/native/spring.h").read_text())
    assert len(leaves)==20 and leaves==set(map(int,cases))
    Path(__file__).with_name("spring-biomes.json").write_text(json.dumps(boxes)+"\n", encoding="utf-8")
    output = dict(manifest=MANIFEST, latest=manifest["latest"], upstreamHead=upstream, versions=receipts)
    Path(__file__).with_name("version-audit.json").write_text(json.dumps(output, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    main()
