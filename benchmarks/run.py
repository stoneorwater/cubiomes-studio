"""End-to-end loopback timings, release binary, 5 s warmup per group and 10 measured rounds."""
import ctypes
import hashlib
import math
import platform
import statistics
import sqlite3
from contextlib import closing
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"fixtures"))
from harness import *

def summary(values):
    return {"median":statistics.median(values),"p95":sorted(values)[math.ceil(.95*len(values))-1],"samples":values}

def bench(fn):
    start=time.perf_counter();first=fn()
    while time.perf_counter()-start<5:
        fn()
    values=[fn() for _ in range(10)]
    return {"first":first,**summary(values)}

def rss(s):
    from ctypes import wintypes
    class Counters(ctypes.Structure):
        _fields_=[("cb",wintypes.DWORD),("faults",wintypes.DWORD)]+[(k,ctypes.c_size_t) for k in
                  ("peak","working","ppp","pp","np","n","page","peakpage")]
    v=Counters();v.cb=ctypes.sizeof(v)
    if not ctypes.windll.psapi.GetProcessMemoryInfo(wintypes.HANDLE(int(s.process._handle)),ctypes.byref(v),v.cb):
        raise ctypes.WinError()
    return {"workingMiB":v.working/2**20,"peakMiB":v.peak/2**20}

def workloads():
    place=structure("village",48,"candidate")
    mixed={"op":"all","args":[{**area(),"radius":24,"step":8},structure("village",320,"biomeViable")]}
    four={**cluster(r=1024,count=4,pair=512),"stage":"biomeViable","center":{"kind":"spawn","method":"estimate"}}
    return [("placement",place,32768),("biomeStructure",mixed,512),("spawnFourHuts",four,128)]

def terminal(s,job):
    stream=s.sse(job["jobId"])
    try:
        for _,kind,data in stream:
            if kind=="state" and data["state"]=="completed":
                return data
            if kind=="state" and data["state"]=="failed":
                raise AssertionError(data)
    finally:
        stream.close()

def main():
    # Resolve the exact workspace build before timing, including its native source stamp.
    subprocess.run(["powershell","-NoProfile","-Command",
                    ". ./scripts/toolchain.ps1\ncargo +stable-x86_64-pc-windows-gnu build --locked --release --manifest-path backend/Cargo.toml\nexit $LASTEXITCODE"],
                   cwd=ROOT,check=True)
    dest=ROOT/"benchmarks/results.json"
    results={"cpu":platform.processor(),"machine":platform.machine(),"os":platform.platform(),
             "warmupSeconds":5,"rounds":10,"maps":[],"search":[],"mixedLoad":{}}
    reference_sets={}
    for mode in ["scalar","avx2"]:
        with Server("--simd",mode) as s:
            meta=s.request("/v1/meta");results.update(engineBuild=meta["engineBuild"],upstreamSha=meta["upstreamSha"],logicalCpus=meta["logicalCpus"])
            world=s.world("1.21.1",0,0)
            for name,lod,cache in [("biome.block",0,False),("biome.block",0,True),("biome.quart",2,False),
                                    ("climate.temperature",2,False),("height.estimate",2,False)]:
                counter=0
                def tile():
                    nonlocal counter
                    # Unique coordinates produce cold content keys. Hot uses a fixed key including Y.
                    tx=-117 if cache else counter;counter+=1
                    t=time.perf_counter()
                    _,raw=s.request(f"/v1/worlds/{world}/tiles/{name}/{lod}/{tx}/-1?y=64",raw=True)
                    assert raw[:4]==b"CBT1"
                    return (time.perf_counter()-t)*1000
                if cache:tile()
                timing=bench(tile);results["maps"].append(dict(mode=mode,layer=name,lod=lod,cache="hot" if cache else "cold",ms=timing,**rss(s)))
            # Fix the data set across threads/modes and validate the actual result set.
            for label,expr,n in workloads():
                for workers in [1,4,8,16,20,24]:
                    if workers>meta["logicalCpus"]:continue
                    lastjob=None
                    def timed():
                        nonlocal lastjob
                        t=time.perf_counter()
                        lastjob=terminal(s,s.job(expr,-n//2,n//2-1,workers,"1.21.1"))
                        return (time.perf_counter()-t)*1000
                    timing=bench(timed)
                    rows,_=s.results(lastjob["jobId"]);unknown,_=s.results(lastjob["jobId"],"unknown")
                    canon=sorted((int(r["seed"]),r["kind"],r["witnesses"]) for r in rows+unknown)
                    digest=hashlib.sha256(json.dumps(canon,separators=(",",":"),sort_keys=True).encode()).hexdigest()
                    assert digest==reference_sets.setdefault(label,digest),(label,mode,workers)
                    rates=[n*1000/v for v in timing["samples"]]
                    with closing(sqlite3.connect(s.dir/"jobs.sqlite")) as db:
                        bases,full=map(int,db.execute("SELECT base_trials,full_checks FROM work WHERE job=?",(lastjob["jobId"],)).fetchone())
                    results["search"].append(dict(mode=mode,workload=label,workers=workers,seeds=n,matches=len(rows),
                        unknown=len(unknown),setSha256=digest,ms=timing,seedsPerSec=summary(rates),
                        baseTrials=bases,fullChecks=full,baseTrialsPerSec=bases*1000/timing["median"],
                        fullChecksPerSec=full*1000/timing["median"],**rss(s)))
                    print(mode,label,workers,round(statistics.median(rates)),flush=True)
                    dest.write_text(json.dumps(results,indent=2)+"\n")
            if mode=="avx2":
                expr=workloads()[2][1];job=s.job(expr,MIN,MAX,16,"1.21.1")["jobId"];path="/v1/jobs/"+job
                sample=dict(points=[dict(x=-1,y=64,z=-1)],layers=["biome.block"])
                def live_sample():
                    t=time.perf_counter();s.request(f"/v1/worlds/{world}/samples",sample);return 1000*(time.perf_counter()-t)
                results["mixedLoad"]["sampleMs"]=bench(live_sample)
                def pause():
                    t=time.perf_counter();s.request(path+"/actions",{"action":"pause"},status=202);s.wait(job,("paused",))
                    elapsed=1000*(time.perf_counter()-t)
                    s.request(path+"/actions",{"action":"resume"},status=202);s.wait(job,("running",));time.sleep(.01)
                    return elapsed
                results["mixedLoad"]["pauseMs"]=bench(pause)
                s.request(path+"/actions",{"action":"cancel"},status=202);s.wait(job,("cancelled",))
    dest.write_text(json.dumps(results,indent=2)+"\n")
    print(dest)
if __name__=="__main__":
    main()
