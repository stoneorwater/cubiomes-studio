"""Check real desktop distribution, profile import, persisted rule identity and fixture integrity."""
from harness import *
import hashlib
from html.parser import HTMLParser
import zipfile
import socket
import math
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        for key in ("src","href"):
            if a.get(key,"").startswith("/assets/"):
                self.paths.append(a[key])

def region_export():
    with Server(auth=True) as s:
        w=s.world(seed=MIN)
        base=f"/v1/worlds/{w}"
        path=base+"/region-export"
        bounds=dict(minX=-217,minZ=-189,maxX=22,maxZ=14)
        req={**bounds,"includeBiomeGrid":True}
        assert s.request(path,req,headers={"Authorization":"bad"},status=401)["error"]["code"]=="UNAUTHORIZED"
        s.conn.close()  # authentication can reject a POST before draining its body
        result=s.request(path,req)
        assert (result["worldId"],result["seed"],result["profileId"],result["dimension"])==(w,str(MIN),"java-1.21.4",DIMS[1])
        xs=range(bounds["minX"],bounds["maxX"],16)
        zs=range(bounds["minZ"],bounds["maxZ"],16)
        pts=[dict(x=x,y=64,z=z) for z in zs for x in xs]
        expected=[v["values"]["biome.block"] for v in s.request(base+"/samples",dict(points=pts,layers=["biome.block"]))["rows"]]
        assert result["biomeGrid"]==dict(width=len(xs),height=len(zs),step=16,indices=expected)
        assert result["totalSamples"]==len(expected)
        assert result["bounds"]=={**bounds,"step":16,"y":64}
        spawn=s.request(base+"/spawn")
        assert result["spawn"]=={k:spawn[k] for k in ("x","y","z")}
        counts=Counter(expected)
        palette={b["index"]:b for b in s.request("/v1/profiles/java-1.21.4")["biomes"]}
        assert {r["index"]:r["samples"] for r in result["biomeStats"]}==counts
        for row in result["biomeStats"]:
            j=row["index"];point=pts[expected.index(j)]
            assert row["id"]==palette[j]["id"] and row["colorRgb"]==palette[j]["colorRgb"]
            assert (row["sampleX"],row["sampleZ"])==(point["x"],point["z"])
            assert math.isclose(row["percent"],counts[j]*100/len(pts))
        b=dict(minX=-2801,minZ=-2800,maxX=2800,maxZ=2801)
        names=["minecraft:stronghold","minecraft:village"]
        q={**b,"includeBiomes":False,"structureTypes":names+names,"structureStage":"candidate"}
        mixed=s.request(path,q)
        assert (mixed["totalSamples"],mixed["biomeStats"],mixed["biomeGrid"])==(0,[],None)
        for name,stage in zip(names,("biomeViable","candidate")):
            want=s.request(base+"/structures?"+urlencode({**b,"types":name,"stage":stage,"limit":1000}))["items"]
            got=[{k:v for k,v in row.items() if k!="distanceFromCenter"} for row in mixed["structures"] if row["type"]==name]
            assert got==want and got,(name,len(got))
        for row in mixed["structures"]:
            assert math.isclose(row["distanceFromCenter"],math.hypot(row["x"]+.5,row["z"]-.5))
        highest=s.request(path,{**q,"structureStage":"vanillaStart"})["structures"]
        assert highest and all(r["stage"]=="biomeViable" for r in highest)
        q.update(format="csv",includeBiomes=True,step=64)
        h,buf=s.request(path,q,raw=True)
        assert buf.startswith(b"\xef\xbb\xbf") and "attachment" in h["content-disposition"] and "text/csv" in h["content-type"]
        parsed=list(csv.reader(io.StringIO(buf.decode("utf-8-sig"))))
        assert parsed[1][0:4]==[w,str(MIN),"java-1.21.4",DIMS[1]]
        assert sum(int(r[3]) for r in parsed[4:parsed.index([],4)])==88*88
        assert [r[-1] for r in parsed[parsed.index([],4)+2:]]==[f"/tp @s {r['x']} 64 {r['z']}" for r in mixed["structures"]]
        for patch in (dict(step=5),dict(minX=22),dict(maxX=20000),dict(y=-65),dict(format="png"),
                      dict(structureTypes=["minecraft:missing"]),dict(structureStage="bad"),dict(minX=-2147483648)):
            assert "error" in s.request(path,{**bounds,**patch},status=422)
        # Maximum side and maximum grid size are independent limits.
        end=s.world(dim=1)
        p=f"/v1/worlds/{end}/region-export"
        q=dict(minX=0,minZ=0,maxX=2048,maxZ=2048,step=4,includeBiomeGrid=True,includeBiomes=False)
        at=s.request(p,q)
        assert len(at["biomeGrid"]["indices"])==at["totalSamples"]==262144
        assert at["spawn"] is None and not at["biomeStats"]
        over=s.request(p,{**q,"maxX":2052,"includeBiomes":True})
        assert over["biomeGrid"] is None and sum(r["samples"] for r in over["biomeStats"])==513*512
        edge=s.request(p,{**q,"minX":30000000-16384,"maxX":30000000,"maxZ":1,"step":64})
        assert edge["totalSamples"]==256
        s.request("/v1/worlds/"+str(uuid.uuid4())+"/region-export",bounds,status=404)

def main():
    count=0
    # Exercise the existing dist using only read access to the frontend directory.
    with tempfile.TemporaryDirectory() as tmp:
        p=subprocess.Popen([str(EXE),"--db",str(Path(tmp)/"state.sqlite"),"--bind","127.0.0.1:0",
                           "--static-dir","frontend/dist"],cwd=ROOT,stdout=subprocess.PIPE,text=True)
        try:
            addr=urlsplit(p.stdout.readline().split()[-1]);c=http.client.HTTPConnection("127.0.0.1",addr.port)
            c.request("GET","/");r=c.getresponse();assert r.status==200;asset=Assets();asset.feed(r.read().decode())
            assert len(asset.paths)>=2
            for path in asset.paths:
                c.request("GET",path);r=c.getresponse();assert r.status==200
                assert r.read()==(ROOT/"frontend/dist"/path.lstrip("/")).read_bytes();count+=1
            c.request("GET","/v1/meta",headers={"Authorization":"Bearer "+addr.fragment.removeprefix("token=")})
            r=c.getresponse();assert r.status==200;meta=json.loads(r.read())
            c.request("GET","/v1/meta",headers={"Host":"127.0.0.1:5173"})
            r=c.getresponse();assert r.status==403;r.read();count+=2;c.close()
        finally:p.kill();p.wait();p.stdout.close()
        z=Path(tmp)/"fixture.zip"
        with zipfile.ZipFile(z,"w") as a:a.writestr("data/example/worldgen/biome/test.json","{}")
        dest=Path(tmp)/"candidate.json"
        subprocess.run([sys.executable,str(ROOT/"scripts/import-profile.py"),"--java-version","26.x-fixture",
                        "--pack",str(z),"--output",str(dest)],check=True,stdout=subprocess.DEVNULL)
        m=json.loads(dest.read_text());assert m["verifiedFeatures"]==[] and m["packs"][0]["sha256"]==hashlib.sha256(z.read_bytes()).hexdigest();count+=1
    with Server() as dev:
        equal=dev.request("/v1/meta",headers={"Host":"127.0.0.1:5173","Origin":"http://127.0.0.1:5173"})
        assert equal["engineBuild"]==meta["engineBuild"];count+=1
        for q in json.loads((ROOT/"fixtures/tiles.json").read_text()):
            data=(ROOT/"fixtures"/q["file"]).read_bytes();wid=dev.world(q["version"],DIMS.index(q["dimension"])-1,int(q["seed"]))
            path=f"/v1/worlds/{wid}/tiles/{q['file'].removesuffix('.cbt1')}/{q['lod']}/{q['tx']}/{q['tz']}?y={q['y']}"
            assert hashlib.sha256(data).hexdigest()==q["sha256"] and dev.request(path,raw=True)[1]==data;count+=1
        # One abandoned fetch must not prevent live subscribers from receiving the full tile.
        wid=dev.world("1.21.1",0,MIN)
        path=f"/v1/worlds/{wid}/tiles/biome.block/6/2/-1?y=64"
        with socket.create_connection(("127.0.0.1",dev.port)) as sock:
            sock.sendall(f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{dev.port}\r\n\r\n".encode())
        def fetch(_):
            c=http.client.HTTPConnection("127.0.0.1",dev.port,timeout=15)
            try:
                for attempt in range(3):
                    c.request("GET",path);r=c.getresponse();b=r.read()
                    if r.status==429:
                        time.sleep(.02);continue
                    assert r.status==200
                    return r.getheader("ETag"),b
                raise AssertionError("tile stayed busy")
            finally:c.close()
        with ThreadPoolExecutor(max_workers=8) as pool:copies=list(pool.map(fetch,range(8)))
        assert len(set(copies))==1 and len(copies[0][1])==131088;count+=8
    spec=json.loads((ROOT/"fixtures/openapi.json").read_text())
    operations=sum(len(v) for v in spec["paths"].values())
    assert operations==16
    def resolve(v):
        if isinstance(v,dict):
            if "$ref" in v:assert v["$ref"].split("/")[-1] in spec["components"]["schemas"]
            for child in v.values():resolve(child)
        elif isinstance(v,list):
            for i in v:resolve(i)
    resolve(spec)
    region_export()
    print(json.dumps(dict(build=meta["engineBuild"],checks=count,operations=operations,
                          regionExport="passed",assets=asset.paths),indent=2))
if __name__=="__main__":
    import sys
    main()
