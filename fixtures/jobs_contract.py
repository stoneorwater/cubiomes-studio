from harness import *
from collections import Counter
import ctypes
from ctypes import wintypes
from urllib.parse import urlencode
import sqlite3
from contextlib import closing
from itertools import combinations

stats=Counter()
def equal(a,b):
    assert a==b,(a,b)
    stats["contract_assertions"]+=1

def payload(e,first=0,last=63,workers=4):
    return {"requestId":str(uuid.uuid4()),"profileId":"java-1.21.4","filterVersion":1,"filter":e,
            "seedRange":{"first":str(first),"last":str(last)},"workers":workers}

def normalized(rows):
    return sorted((int(r["seed"]), r["kind"], json.dumps(r["witnesses"],sort_keys=True)) for r in rows)

def process_cpu(s):
    times = [ctypes.c_ulonglong() for _ in range(4)]
    if not ctypes.windll.kernel32.GetProcessTimes(wintypes.HANDLE(int(s.process._handle)),
                                                  *(ctypes.byref(t) for t in times)):
        raise ctypes.WinError()
    return (times[2].value + times[3].value) / 1e7  # kernel + user, CPU seconds

def quiescence(s):
    workers = min(24, s.request("/v1/meta")["logicalCpus"])
    huts = {**cluster(r=2048, pair=256), "stage":"biomeViable"}
    for expr, version, label in ((huts,"1.21.4","huts"), (structure("stronghold",4096),"1.19.2","rings")):
        for action, target in (("pause","paused"), ("cancel","cancelled")):
            jid = s.job(expr, 1, 10**9, workers, version)["jobId"]
            s.wait(jid, ("running",))
            before = process_cpu(s)
            time.sleep(.5)
            assert process_cpu(s) - before > .1, "expected live search load"
            if label == "huts":
                assert s.request("/v1/jobs/"+jid)["seedsPerSec"]>0
            start = time.perf_counter()
            path = "/v1/jobs/" + jid
            s.request(path+"/actions", dict(action=action), status=202)
            snap = s.wait(jid, (target,))
            latency = time.perf_counter() - start
            assert latency <= .100, (label, action, latency)
            time.sleep(max(0, .300-(time.perf_counter()-start)))
            # Two consecutive idle windows. Allow a single Windows clock tick
            # in total across all threads (~0.07% of a 24-core machine).
            samples = [process_cpu(s)]
            for _ in range(2):
                time.sleep(.5)
                samples.append(process_cpu(s))
            delta = samples[-1]-samples[0]
            assert delta <= .016, (label, action, samples)
            equal(s.request(path)["checked"], snap["checked"])
            stats[f"{label}_{action}_ms"] = round(1000*latency,2)
            stats[f"{label}_{action}_idle_cpu_ms"] = round(1000*delta,2)
            if action == "pause":
                s.request(path+"/actions",dict(action="cancel"),status=202)
    # Start the replacement immediately after requesting a stop. Resuming the
    # paused job must never revive its old generation or stop the other job.
    jid=s.job(huts,1,10**9,workers)["jobId"]
    act=lambda j,a: s.request("/v1/jobs/"+j+"/actions",dict(action=a),status=202)
    act(jid,"pause")
    other=s.job(huts,1,10**9,workers)["jobId"]
    for _ in range(3):
        s.wait(jid,("paused",))
        act(jid,"resume")
        s.wait(jid,("running",))
        act(jid,"pause")
    act(jid,"cancel")
    s.wait(jid,("cancelled",))
    s.wait(other,("running",))
    first=int(s.request("/v1/jobs/"+other)["checked"])
    time.sleep(.2)
    assert int(s.request("/v1/jobs/"+other)["checked"])>first
    act(other,"cancel")
    s.wait(other,("cancelled",))
    time.sleep(.3)
    before = process_cpu(s)
    time.sleep(.5)
    assert process_cpu(s)-before <= .016
    # All workers are in a different job's first long native ring scan.
    # Cancelling queued chunks must not wait for those workers to become free.
    busy=s.job(structure("stronghold",4096),1,10**9,workers,"1.19.2")["jobId"]
    s.wait(busy,("running",))
    time.sleep(.1)
    queued=s.job(huts,1,10**9,workers)["jobId"]
    s.wait(queued,("running",))
    start=time.perf_counter()
    act(queued,"cancel")
    s.wait(queued,("cancelled",))
    elapsed=time.perf_counter()-start
    assert elapsed<=.100,elapsed
    stats["queued_cancel_ms"]=round(1000*elapsed,2)
    equal(s.request("/v1/jobs/"+busy)["state"],"running")
    act(busy,"cancel")
    s.wait(busy,("cancelled",))

def pair(a,b,e,first,last,workers=4,version="1.21.4"):
    data=[]
    for s,w in ((a,workers),(b,1)):
        job=s.job(e,first,last,w,version)["jobId"]
        j=s.wait(job)
        equal(j["checked"],str(last-first+1))
        r1,_=s.results(job,limit=7);r2,_=s.results(job,"unknown",7)
        equal(len(r1),int(j["matches"]));equal(len(r2),int(j["unknown"]))
        data.append(normalized(r1+r2))
    equal(data[0],data[1]);stats["optimized_vs_naive_intervals"]+=1;stats["seeds_per_search_path"]+=last-first+1
    stats["match_or_unknown_records"]+=len(data[0])
    return data[0]

def predicates(a,b):
    v=structure(); filtered={"op":"all","args":[area(),v]}
    e1=structure("end_city",4096,"terrainEstimate",1)
    e2=structure("fortress",400,"biomeViable",-1,"nether")
    notv={"op":"not","arg":v}
    both={"op":"any","args":[filtered,e2]}
    partial={**area(),"center":{"kind":"point","x":29999999,"z":29999999},"oneOf":["minecraft:the_end"]}
    for e in [v,notv,area(),filtered,both,cluster(r=600,count=2,pair=700),cluster(),e1,e2,partial,
              {"op":"not","arg":partial},{"op":"all","args":[partial,v]},{"op":"any","args":[partial,v]},
              {**area(),"center":{"kind":"spawn","method":"estimate"},"radius":16},
              {**structure("village",320),"center":{"kind":"spawn","method":"estimate"}}]:
        pair(a,b,e,-16,15)
    for lo in [MIN,MAX-31,0,1<<48,-(1<<48)]:
        pair(a,b,structure("village",240,"candidate"),lo,lo+31)
    for version in ("1.18.2","1.19.2","1.19.4","1.20.6","1.21.1","1.21.3","1.21.4"):
        pair(a,b,filtered,-16,15,version=version)
    # Separate oracle operation for both the region placement and full-seed biome check.
    seeds=range(-20,44);r=225;found=[]
    for n in seeds:
        pts=[tuple(map(int,p.split())) for p in ref("1.21.4",0,n,"structure",5,1,-r,-r,r+1,r+1).splitlines()]
        if any(x*x+z*z<=r*r for x,z in pts):found.append(n)
    rows=pair(a,b,structure(r=r),seeds.start,seeds.stop-1)
    equal([n for n,_,_ in rows],found);assert found, "expected positive village witnesses"
    # Offset grid is explicitly centered; identify the first in z/x scan order.
    e=area();one=set(e["oneOf"]);p=a.request("/v1/profiles/java-1.21.4")
    ids={i["index"] for i in p["biomes"] if i["id"] in one}
    pts=[(i*7-1,64,j*7+1) for j in range(-4,5) for i in range(-4,5) if (i*7)**2+(j*7)**2<=32**2]
    found={}
    for n in seeds:
        out=ref("1.21.4",0,n,"points",data="".join("%d %d %d\n"%point for point in pts).encode())
        for point,row in zip(pts,out.splitlines()):
            if int(row.split()[1]) in ids:found[n]=point;break
    rows=pair(a,b,e,seeds.start,seeds.stop-1)
    equal({n:tuple(json.loads(w)[0]["points"][0][k] for k in ("x","y","z")) for n,_,w in rows},found)
    stats["oracle_search_seeds"]=2*len(seeds)
    # All-pairs cluster against an independent itertools brute force. Verify
    # the first lexicographic witness, as well as a radius-zero negative.
    r=640;pair_dist=700
    expected={}
    for n in seeds:
        coords=[tuple(map(int,row.split())) for row in ref("1.21.4",0,n,"structure",3,0,-r,-r,r+1,r+1).splitlines()]
        coords=sorted((p for p in coords if p[0]*p[0]+p[1]*p[1]<=r*r),key=lambda p:f"{p[0]}:{p[1]}")
        groups=(g for g in combinations(coords,4) if all((x-u)**2+(z-w)**2<=pair_dist**2 for (x,z),(u,w) in combinations(g,2)))
        g=next(groups,None)
        if g:expected[n]=list(g)
    rows=pair(a,b,cluster(r=r,count=4,pair=pair_dist),seeds.start,seeds.stop-1)
    equal({n:[(r["x"],r["z"]) for r in json.loads(w)[0]["structures"]] for n,_,w in rows},expected)
    assert expected and len(expected)<len(seeds)
    stats["oracle_search_seeds"]+=len(seeds)
    unknown=pair(a,b,partial,-2,2)
    equal([k for _,k,_ in unknown],["unknown"]*5)

def upgrade_predicates(a,b):
    # Compare every supported placement family, including duplicated type IDs,
    # signed/high-bit seeds and negative, non-region-aligned centers.
    profile=a.request("/v1/profiles/java-1.21.4")
    for dimension in profile["dimensions"]:
        dim=DIMS.index(dimension["id"])-1
        for t in dimension["structures"]:
            if "candidate" not in t["stages"]:
                continue
            for stage in ("candidate",t["stages"][-1]):
                e=structure(t["id"].split(":")[1],613,stage,dim)
                e.update(types=e["types"]*2,min=2,center=dict(kind="point",x=-1093,z=1247))
                pair(a,b,e,(1<<48)-12,(1<<48)+15)
    # Real positive candidate and biome-viable quads. All six distances,
    # lexicographic witnesses and the radial inclusion boundary are checked.
    for seed,stage in ((309041,"candidate"),(51791395715069745,"biomeViable")):
        e={**cluster(r=2048,pair=256),"stage":stage}
        rows=pair(a,b,e,seed-16,seed+16)
        assert seed in {n for n,_,_ in rows}
        for r,d in ((0,256),(1024,128),(2048,203),(2048,257),(205,256)):
            changed={**e,"radius":r,"maxPairDistance":d,"center":dict(kind="point",x=-56,z=-1616)}
            pair(a,b,changed,seed-3,seed+3)
    for name in ("swamp_hut","monument"):
        for count,pdist in ((2,256),(3,500),(4,128),(4,256),(4,670),(5,900),(8,1500)):
            e={**cluster(name,1024,count,pdist),"center":dict(kind="point",x=-513,z=257)}
            pair(a,b,e,-64,63)
        edge={**cluster(name,220,4,256),"center":dict(kind="point",x=29999992,z=-29999997)}
        equal([k for _,k,_ in pair(a,b,edge,-4,4)],["unknown"]*9)
    monument=-889334339813559409
    rows=pair(a,b,cluster("monument",512,4,256),monument-8,monument+8)
    assert monument in {n for n,_,_ in rows}
    huts={**cluster(r=512,pair=256),"center":dict(kind="point",x=-56,z=-1616)}
    assert pair(a,b,huts,309041-8192,309041+8191)
    # Invert one Java LCG step to hit the two 24-bit draws straddling 1%.
    multiplier=0x5deece66d
    treasure={**structure("buried_treasure",0,"candidate"),"center":dict(kind="point",x=9,z=9)}
    for bits,expected in ((167772,True),(167773,False)):
        initial=(((bits<<24)-11)*pow(multiplier,-1,1<<48))%(1<<48)
        seed=((initial^multiplier)-10387320)%(1<<48)
        equal(bool(pair(a,b,treasure,seed,seed)),expected)
    # A dense, sparse-neighbor graph may exhaust the reference comparison
    # budget. In that case its unknown result and partial witnesses survive.
    dense=cluster("buried_treasure",4096,4,0)
    unknown=pair(a,b,dense,1,1)
    assert unknown and unknown[0][1]=="unknown"
    spawn=dict(kind="spawn",method="estimate")
    e={"op":"all","args":[{**area(),"center":spawn,"radius":160,"step":19},
        {**structure(r=320),"center":spawn},point_biome(id="point")]}
    pair(a,b,e,-64,63)
    pair(a,b,{"op":"not","arg":e},-64,63)
    pair(a,b,{"op":"any","args":[e,structure("village",180,id="backup")]},100,141)
    first_false={**area(),"oneOf":["minecraft:the_end"]}
    also_false={**structure(r=0,stage="candidate"),"center":dict(kind="point",x=1,z=1)}
    clipped={**first_false,"id":"edge","center":dict(kind="point",x=29999999,z=0)}
    rows=pair(a,b,{"op":"any","args":[{"op":"all","args":[first_false,also_false]},clipped]},-4,4)
    assert all([w["leafId"] for w in json.loads(witness)]==["area","edge"] for _,_,witness in rows)
    pair(a,b,{**cluster(r=512,pair=256),"center":spawn},-16,15)

def transport(s):
    meta=s.request("/v1/meta");equal(meta["apiMajor"],1)
    ids=[p["profileId"] for p in meta["profiles"]]
    equal(len(ids),len(set(ids)))
    assert all("java-"+v in ids for v in ("1.18.2","1.19.2","1.19.4","1.20.6","1.21.1","1.21.3","1.21.4"))
    equal(s.request("/",raw=True)[1],b"static-test")
    for h,status in [({"Host":"example.test"},403),({"Origin":"http://example.test"},403),({"Authorization":"Bearer stale"},401)]:
        equal(s.request("/v1/meta",headers=h,status=status)["error"]["retryable"],False)
    s.request("/v1/profiles/missing",status=404)
    def err(path,body,status,code):
        equal(s.request(path,body,status=status)["error"]["code"],code)
    wreq=dict(profileId="java-1.21.4",requestId=str(uuid.uuid4()),seed=str(MIN),dimension=DIMS[1])
    path="/v1/worlds"
    for value in [1,"-0","+1","09","9e4",str(MIN-1),str(MAX+1)]:err(path,{**wreq,"seed":value},422,"INVALID_ARGUMENT")
    w=s.request(path,wreq,status=201);equal(w,s.request(path,wreq,status=201))
    err(path,{**wreq,"seed":"0"},409,"REQUEST_ID_CONFLICT")
    err(path,b"{",400,"MALFORMED");err(path,b"x"*(2**20+1),413,"REQUEST_TOO_LARGE")
    err(path,{**wreq,"extra":None},422,"INVALID_ARGUMENT")
    base=path+"/"+w["worldId"]
    err(base+"/samples",{"points":[dict(x=30000000,y=0,z=0)],"layers":["biome.block"]},422,"INVALID_ARGUMENT")
    err(base+"/samples",{"points":[dict(x=0,y=-65,z=0)],"layers":["biome.block"]},422,"INVALID_ARGUMENT")
    for q in ["?y=0&y=1","?y=0&extra=0"]:s.request(base+"/tiles/biome.block/0/0/0"+q,status=422)
    _,tile=s.request(base+"/tiles/biome.block/17/9223372036854775807/-9223372036854775808?y=0",raw=True)
    equal(len(tile),16+2*65536+8192);equal(set(tile[16:]),{0})
    q={"minX":-4096,"minZ":-4096,"maxX":4096,"maxZ":4096,"stage":"candidate","types":"minecraft:village","limit":1}
    p=s.request(base+"/structures?"+urlencode(q));assert p["nextCursor"]
    p2=s.request(base+"/structures?"+urlencode({**q,"cursor":p["nextCursor"]}))
    assert p["items"][0]["key"]!=p2["items"][0]["key"]
    s.request(base+"/structures?"+urlencode({**q,"minX":-4095,"cursor":p["nextCursor"]}),status=422)
    s.request(base+"/structures?"+urlencode({**q,"stage":"vanillaStart"}),status=422)
    equal(s.request(base,method="DELETE",status=204),None);equal(s.request(base,method="DELETE",status=204),None)
    s.request(base+"/spawn",status=404)
    jreq=payload({"op":"not","arg":point_biome("the_end")},MIN,MIN+20)
    j=s.job(None,req=jreq);jid=j["jobId"];equal(s.job(None,req=jreq)["jobId"],jid)
    err("/v1/jobs",{**jreq,"workers":1},409,"REQUEST_ID_CONFLICT")
    s.wait(jid);rows,water=s.results(jid,limit=2);equal(len(rows),21)
    jobpath="/v1/jobs/"+jid
    for fmt in ["csv","ndjson"]:
        h,buf=s.request(jobpath+"/export?"+urlencode(dict(format=fmt,snapshotSeq=water)),raw=True)
        assert "attachment" in h["content-disposition"]
        if fmt=="csv":
            records=list(csv.DictReader(io.StringIO(buf.decode())))
            equal([r["seed"] for r in records],[r["seed"] for r in rows])
            equal([json.loads(r["witnessesJson"]) for r in records],[r["witnesses"] for r in rows])
        else:equal([json.loads(k) for k in buf.splitlines()],rows)
    page=s.request(jobpath+"/results?limit=1")
    s.request(jobpath+"/results?"+urlencode(dict(cursor=page["nextCursor"],kind="unknown")),status=422)
    s.request(jobpath+"/results?limit=0",status=422)
    s.request(jobpath+"/actions",dict(action="pause"),status=409)
    with_sse=s.sse(jid);n,event,snap=next(with_sse);with_sse.close();equal(event,"state");equal(snap["state"],"completed")
    stream=s.sse(jid,0);events=list(islice_events(stream,n));stream.close()
    equal([i for i,_,_ in events],list(range(1,n+1)));assert any(k=="results" for _,k,_ in events)
    (ROOT/"fixtures/events.ndjson").write_text("".join(json.dumps(dict(id=str(i),event=k,data=data),separators=(",",":"))+"\n" for i,k,data in events),encoding="utf-8")
    (ROOT/"fixtures/job-request.json").write_text(json.dumps(jreq,indent=2)+"\n",encoding="utf-8")
    (ROOT/"fixtures/result.json").write_text(json.dumps(rows[0],indent=2)+"\n",encoding="utf-8")
    for f in [{**area(),"step":3},{**area(),"oneOf":["minecraft:missing"]},{**structure(),"stage":"vanillaStart"},
              {"op":"any","args":[v:=point_biome(),v]},{"op":"all","args":[]}]:
        err("/v1/jobs",payload(f),422,"UNSUPPORTED_FEATURE" if f.get("stage")=="vanillaStart" else "INVALID_ARGUMENT")
    jreq=payload(point_biome());del jreq["seedRange"];j=s.job(None,req=jreq)
    equal(j["seedRange"],{"first":"0","last":"65535"})
    s.request("/v1/jobs/"+j["jobId"]+"/actions",{"action":"cancel"},status=202)
    j=s.job(point_biome(),MIN,MAX);equal(j["total"],str(1<<64))
    s.request("/v1/jobs/"+j["jobId"]+"/actions",{"action":"cancel"},status=202)
    s.wait(j["jobId"],("cancelled",))
    pg=s.request("/v1/jobs?limit=1");assert pg["nextCursor"];s.request("/v1/jobs?"+urlencode(dict(limit=1,cursor=pg["nextCursor"])))

def islice_events(stream,n):
    for row in stream:
        yield row
        if row[0]==n:break

def recovery(s,naive):
    e=structure("village",320,"biomeViable")
    jid=s.job(e,-8000,7999,1)["jobId"];path="/v1/jobs/"+jid
    for _ in range(3):
        s.request(path+"/actions",{"action":"pause"},status=202);snap=s.wait(jid,("paused",))
        snap2=s.request(path+"/actions",{"action":"pause"},status=202);equal(snap2["checked"],snap["checked"])
        s.request(path+"/actions",{"action":"resume"},status=202)
    while True:
        before=s.request(path)
        if 0<int(before["checked"])<16000 and int(before["matches"])>3:break
        assert before["state"]!="completed"
    page=s.request(path+"/results?limit=1");assert page["nextCursor"]
    s.stop();s.start();j=s.request(path);equal(j["state"],"paused");assert int(j["checked"])>=int(before["checked"])
    s.request(path+"/actions",{"action":"resume"},status=202);j=s.wait(jid);equal(j["checked"],"16000")
    frozen=list(page["items"])
    while page["nextCursor"]:
        page=s.request(path+"/results?"+urlencode(dict(cursor=page["nextCursor"],limit=1000)));frozen+=page["items"]
    assert all(int(r["seq"])<=int(page["snapshotSeq"]) for r in frozen)
    rows,_=s.results(jid);other=naive.job(e,-8000,7999,4)["jobId"];naive.wait(other);expected,_=naive.results(other)
    equal(normalized(rows),normalized(expected));equal(len(rows),len(set(r["seed"] for r in rows)))
    stats["crash_recovery_seeds"]=16000
    # Generate a real expired cursor. State changes persist even when no shard finishes.
    jid=s.job({**area(),"center":{"kind":"spawn","method":"estimate"}},MIN,MAX,1)["jobId"];path="/v1/jobs/"+jid
    while True:
        s.request(path+"/actions",{"action":"pause"},status=202);j=s.wait(jid,("paused",))
        if int(j["lastEventId"])>4096:break
        s.request(path+"/actions",{"action":"resume"},status=202)
    equal(s.request(path+"/events",headers={"Last-Event-ID":"0"},status=410)["error"]["code"],"CURSOR_EXPIRED")
    s.request(path+"/actions",{"action":"cancel"},status=202)
    s.stop();s.start();equal(s.request(path)["state"],"cancelled")
    s.request(path+"/actions",{"action":"resume"},status=409)
    stats["event_retention"]=4096
    mismatch=s.job(area(),MIN,MAX,1)["jobId"];path="/v1/jobs/"+mismatch
    s.request(path+"/actions",{"action":"pause"},status=202);s.wait(mismatch,("paused",))
    s.stop()
    with closing(sqlite3.connect(s.dir/"jobs.sqlite")) as db, db:
        db.execute("UPDATE jobs SET snapshot=json_set(snapshot,'$.engineBuild','old-build') WHERE id=?",(mismatch,))
    s.start()
    equal(s.request(path+"/actions",{"action":"resume"},status=409)["error"]["code"],"ENGINE_MISMATCH")
    s.request(path+"/actions",{"action":"cancel"},status=202)

if __name__=="__main__":
    with Server("--simd","avx2",auth=True) as a,Server("--simd","scalar","--naive-search") as b:
        quiescence(a);print("cpu",stats,flush=True)
        transport(a);print("transport",stats,flush=True)
        predicates(a,b);upgrade_predicates(a,b);print("predicates",stats,flush=True)
        recovery(a,b)
        result=dict(engineBuild=a.request("/v1/meta")["engineBuild"],counts=dict(stats))
        (ROOT/"fixtures/job-results.json").write_text(json.dumps(result,indent=2)+"\n")
        print(result)
