"""Inventory a local official server/data-pack ZIP for a future adapter.
Handles Mojang's bundled inner server JAR. No code in the archives is executed.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import zipfile

def sha(data):
    return hashlib.sha256(data).hexdigest()

def inspect(path):
    rows={}
    with zipfile.ZipFile(path) as outer:
        nested=[name for name in outer.namelist() if name.startswith("META-INF/versions/") and name.endswith(".jar")]
        if len(nested)>1:
            raise ValueError("ambiguous bundled server JAR")
        def collect(z):
            for name in sorted(z.namelist()):
                if name.startswith("data/") and name.endswith(".json") or name in ("pack.mcmeta","version.json"):
                    rows[name]=sha(z.read(name))
        if nested:
            with zipfile.ZipFile(io.BytesIO(outer.read(nested[0]))) as inner:
                collect(inner)
        else:
            collect(outer)
    if not rows:
        raise ValueError(f"No registry or pack resources in {path}")
    return {"file":path.name,"sha256":sha(path.read_bytes()),"entries":rows}

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--java-version",required=True)
    cli.add_argument("--pack",type=Path,action="append",required=True,help="base server first, then packs in load order")
    cli.add_argument("--output",required=True,type=Path,help="staging descriptor, e.g. profiles/staging/26.3.json")
    a=cli.parse_args()
    root=Path(__file__).resolve().parents[1]
    if a.output.resolve().parent==(root/"profiles").resolve():
        cli.error("import inventories belong in staging until a tested adapter is registered")
    packs=[inspect(p) for p in a.pack]
    template=json.loads((root/"profiles/templates/future.json").read_text())
    template.update(profileId="java-"+a.java_version,javaVersion=a.java_version,packs=packs,
                    packHash=sha(json.dumps(packs,sort_keys=True,separators=(",",":")).encode()))
    a.output.parent.mkdir(parents=True,exist_ok=True)
    a.output.write_text(json.dumps(template,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
    print(a.output,template["packHash"])
if __name__=="__main__":
    main()
