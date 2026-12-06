"""Capture a small real API session for UI integration. Never writes into frontend/."""
from harness import *
from urllib.parse import urlencode

with Server() as s:
    f=ROOT/"fixtures"
    meta=s.request("/v1/meta")
    version="java-1.21.4"
    request={"profileId":version,"seed":str(MIN),"dimension":DIMS[1],"requestId":"9cebd422-381c-47e4-aeca-8dc1b6214223"}
    world=s.request("/v1/worlds",request,status=201)
    wid=world["worldId"]
    query=dict(minX=-512,minZ=-512,maxX=512,maxZ=512,types="minecraft:village",stage="candidate",limit=100)
    samples=dict(layers=LAYERS,points=[dict(x=-1,y=-1,z=0),dict(x=0,y=64,z=0)])
    data={"meta":meta,"profile":s.request("/v1/profiles/"+version),"worldRequest":request,"world":world,
          "sampleRequest":samples,"samples":s.request(f"/v1/worlds/{wid}/samples",samples),
          "structureQuery":query,"structures":s.request(f"/v1/worlds/{wid}/structures?"+urlencode(query))}
    (f/"api-session.json").write_text(json.dumps(data,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
