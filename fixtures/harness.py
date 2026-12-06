"""Release-binary integration harness. All job databases belong to a temporary directory."""
import csv
import http.client
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import uuid
from urllib.parse import urlencode, urlsplit

ROOT = Path(__file__).resolve().parents[1]
EXE = ROOT / "backend/target/release/cubiomes-server.exe"
ORACLE = ROOT / "oracle/oracle.exe"
DIMS = ["minecraft:the_nether", "minecraft:overworld", "minecraft:the_end"]
LAYERS = ["biome.block", "biome.quart", "climate.temperature", "climate.humidity",
          "climate.continentalness", "climate.erosion", "climate.depth", "climate.weirdness", "height.estimate"]
MIN, MAX = -(1 << 63), (1 << 63) - 1

class Server:
    def __init__(self, *flags, auth=False):
        self.temp = tempfile.TemporaryDirectory()
        self.dir = Path(self.temp.name)
        (self.dir / "index.html").write_text("static-test", encoding="utf-8")
        self.args = [str(EXE), "--db", str(self.dir / "jobs.sqlite"), "--static-dir", str(self.dir), *flags]
        if not auth:
            self.args.append("--no-auth-dev")
        self.start()

    def start(self):
        self.process = subprocess.Popen(self.args, cwd=ROOT, stdout=subprocess.PIPE,
                                        text=True, creationflags=subprocess.CREATE_NO_WINDOW)
        line = self.process.stdout.readline().strip()
        if not line.startswith("Cubiomes Studio http"):
            raise RuntimeError(("startup", self.process.poll(), line))
        address = urlsplit(line.split()[-1])
        self.port, self.token = address.port, address.fragment.removeprefix("token=")
        self.conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=120)

    def stop(self):
        self.conn.close()
        self.process.kill()
        self.process.wait(timeout=10)
        self.process.stdout.close()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.stop()
        self.temp.cleanup()

    def request(self, path, body=None, method=None, status=200, headers=None, raw=False):
        data = (json.dumps(body, separators=(",", ":")).encode() if body is not None and not isinstance(body, bytes) else body)
        hdr = {"Content-Type": "application/json"}
        if self.token:
            hdr["Authorization"] = "Bearer " + self.token
        hdr.update(headers or {})
        self.conn.request(method or ("POST" if body is not None else "GET"), path, data, hdr)
        response = self.conn.getresponse()
        payload = response.read()
        assert response.status == status, (path, status, response.status, payload[:500])
        return (dict(response.getheaders()), payload) if raw else (json.loads(payload) if payload else None)

    def world(self, version="1.21.4", dim=0, seed=0):
        req = {"requestId": str(uuid.uuid4()), "profileId": "java-" + version, "dimension": DIMS[dim+1], "seed": str(seed)}
        return self.request("/v1/worlds", req, status=201)["worldId"]

    def job(self, expr, first=0, last=255, workers=4, version="1.21.4", req=None):
        return self.request("/v1/jobs", req or {"requestId": str(uuid.uuid4()), "profileId": "java-" + version,
                            "filterVersion": 1, "filter": expr, "workers": workers,
                            "seedRange": {"first": str(first), "last": str(last)}}, status=202)

    def wait(self, job, states=("completed",), timeout=180):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            j = self.request("/v1/jobs/" + job)
            if j["state"] in states:
                return j
            if j["state"] in ("failed","cancelled","completed"):
                raise AssertionError(j)
            time.sleep(.005)
        raise TimeoutError(job)

    def results(self, job, kind="match", limit=100):
        path = f"/v1/jobs/{job}/results?"
        query = {"limit": limit, "kind": kind}
        rows = []
        while True:
            page = self.request(path + urlencode(query))
            rows.extend(page["items"])
            if not page["nextCursor"]:
                return rows, page["snapshotSeq"]
            query["cursor"] = page["nextCursor"]

    def sse(self, job, last=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Authorization":"Bearer "+self.token} if self.token else {}
        if last is not None:
            h["Last-Event-ID"] = str(last)
        c.request("GET", f"/v1/jobs/{job}/events", headers=h)
        r = c.getresponse()
        assert r.status == 200, r.read()
        try:
            fields = {}
            while True:
                line = r.readline().decode().rstrip("\r\n")
                if not line and fields:
                    yield int(fields["id"]), fields["event"], json.loads(fields["data"])
                    fields = {}
                elif ":" in line and not line.startswith(":"):
                    k, v = line.split(":", 1)
                    fields[k] = v.strip()
        finally:
            r.close()
            c.close()

def ref(version, dim, seed, op, *args, data=None):
    large = version.endswith("-large-biomes")
    return subprocess.run([str(ORACLE), *(["--large-biomes"] if large else []), version.removesuffix("-large-biomes"), str(dim), str(seed), op, *map(str,args)],
                          input=data, stdout=subprocess.PIPE, check=True, timeout=180).stdout

def point_biome(name="plains", dim=0, id="b"):
    return {"op":"biomeAt","id":id,"dimension":DIMS[dim+1],"at":{"x":-1,"y":64,"z":16},
            "space":"block","oneOf":["minecraft:"+name]}

def structure(name="village", r=256, stage="biomeViable", dim=0, id="s"):
    return {"op":"structureCount","id":id,"dimension":DIMS[dim+1],"types":["minecraft:"+name],
            "center":{"kind":"point","x":0,"z":0},"radius":r,"min":1,"stage":stage}

def cluster(name="swamp_hut", r=512, count=4, pair=512):
    e=structure(name,r,"candidate")
    return {**{k:v for k,v in e.items() if k not in ("types","min")},"op":"structureCluster",
            "type":e["types"][0],"count":count,"maxPairDistance":pair}

def area():
    return {"op":"biomeInArea","id":"area","dimension":DIMS[1],"center":{"kind":"point","x":-1,"z":1},
            "radius":32,"step":7,"space":"quart","y":64,"oneOf":["minecraft:plains","minecraft:forest"]}
