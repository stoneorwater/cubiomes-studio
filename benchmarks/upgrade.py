"""Compare two release executables with identical requests and result fingerprints."""
import argparse
import hashlib
import json
import sqlite3
import statistics
import sys
import time
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "fixtures"))
import harness as h


def cases():
    spawn = {"kind": "spawn", "method": "estimate"}
    for radius in (1024, 2048):
        for pair in (128, 256):
            yield f"huts-{radius}-{pair}", {**h.cluster(r=radius, pair=pair), "stage": "biomeViable"}, 65536
    garden = {**h.area(), "radius": 640, "step": 32, "oneOf": ["minecraft:pale_garden"], "center": spawn}
    village = {**h.structure(r=480), "center": spawn}
    yield "pale-village", {"op": "all", "args": [garden, village]}, 512
    yield "ancient-mansion", {"op": "all", "args": [h.structure("ancient_city", 1024),
          h.structure("mansion", 1536, id="m")]}, 4096
    yield "village-candidate", h.structure(r=48, stage="candidate"), 262144


def measure(exe, rounds):
    h.EXE = exe.resolve()
    with h.Server("--simd", "avx2") as s, closing(sqlite3.connect(s.dir / "jobs.sqlite")) as db:
        meta = s.request("/v1/meta")
        workers = min(24, meta["logicalCpus"])
        report = dict(build=meta["engineBuild"], workers=workers, cases={})
        for label, expr, n in cases():
            times = []
            warm = time.perf_counter()
            cold = None
            while len(times) < rounds:
                measured = time.perf_counter() - warm >= 5
                start = time.perf_counter()
                jid = s.job(expr, 0, n-1, workers)["jobId"]
                for _, event, data in s.sse(jid):
                    if event == "state" and data["state"] in ("completed", "failed"):
                        assert data["state"] == "completed", data
                        break
                elapsed = time.perf_counter() - start
                if cold is None:
                    cold = elapsed
                if measured:
                    times.append(elapsed)
            digest = hashlib.sha256()
            for (row,) in db.execute("SELECT data FROM results WHERE job=? ORDER BY n", (jid,)):
                digest.update(row.encode())
            bases, full = db.execute("SELECT base_trials,full_checks FROM work WHERE job=?", (jid,)).fetchone()
            report["cases"][label] = dict(n=n, cold=cold, seconds=times, seedsPerSec=n/statistics.median(times),
                matches=data["matches"], unknown=data["unknown"], digest=digest.hexdigest(),
                base=int(bases), full=int(full))
            print(label, round(n/statistics.median(times)), flush=True)
        return report


def sustained(exe):
    h.EXE = exe.resolve()
    with h.Server("--simd", "avx2") as s:
        meta = s.request("/v1/meta")
        expr = {**h.cluster(r=2048, pair=256), "stage": "biomeViable"}
        jid = s.job(expr, 1, 100_000_000_000, min(24, meta["logicalCpus"]))["jobId"]
        path = "/v1/jobs/" + jid
        time.sleep(5)
        measurements = []
        for i in range(4):
            if i:
                time.sleep(3)
            checked = int(s.request(path)["checked"])
            measurements.append((time.perf_counter(), checked))
        rates = [(n1-n0)/(t1-t0) for (t0,n0),(t1,n1) in zip(measurements, measurements[1:])]
        s.request(path+"/actions", dict(action="cancel"), status=202)
        s.wait(jid, ("cancelled",))
        return dict(build=meta["engineBuild"], rates=rates, seedsPerSec=statistics.median(rates))


def verify(before, after):
    assert before["workers"] == after["workers"]
    assert before["cases"].keys() == after["cases"].keys()
    for name, old in before["cases"].items():
        for key in ("n", "matches", "unknown", "digest"):
            assert old[key] == after["cases"][name][key], (name, key)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("exe", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--rounds", type=int, default=10)
    parser.add_argument("--sustained", action="store_true", help="sample committed progress on the 100-billion-seed quad-hut job")
    parser.add_argument("--compare", type=Path, help="verify fixed-interval results against a prior run")
    args = parser.parse_args()
    if args.rounds < 1 or (args.sustained and args.compare):
        parser.error("use a positive round count and compare only fixed-interval runs")
    result = sustained(args.exe) if args.sustained else measure(args.exe, args.rounds)
    if args.compare:
        verify(json.loads(args.compare.read_text(encoding="utf-8")), result)
    args.output.write_text(json.dumps(result, indent=2), encoding="utf-8")
