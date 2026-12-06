"""Compare four interactive workers with the adaptive default on identical cold tile batches."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
import json
from pathlib import Path
import statistics
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "fixtures"))
from harness import Server


def batch(layer, lod, workers):
    options = [] if workers is None else ["--interactive-workers", str(workers)]
    with Server(*options) as s:
        world = s.world("1.21.1")
        meta = s.request("/v1/meta")

        def fetch(i):
            conn = http.client.HTTPConnection("127.0.0.1", s.port, timeout=30)
            try:
                conn.request("GET", f"/v1/worlds/{world}/tiles/{layer}/{lod}/{i % 8 - 4}/{i // 8 - 2}?y=64")
                response = conn.getresponse()
                tile = response.read()
                assert response.status == 200 and tile[:4] == b"CBT1"
                return hashlib.sha256(tile).digest()
            finally:
                conn.close()

        start = time.perf_counter()
        with ThreadPoolExecutor(max_workers=8) as pool:
            hashes = list(pool.map(fetch, range(32)))
        return time.perf_counter() - start, hashes, meta


if __name__ == "__main__":
    for layer, lod in [("biome.block", 0), ("biome.quart", 2)]:
        timings = {"four": [], "default": []}
        expected = None
        for trial in range(6):
            for workers in ([4, None] if trial % 2 == 0 else [None, 4]):
                elapsed, digests, meta = batch(layer, lod, workers)
                if expected is None:
                    expected = digests
                assert expected == digests
                timings["default" if workers is None else "four"].append(round(elapsed * 1000, 2))
        baseline, adaptive = map(statistics.median, (timings["four"], timings["default"]))
        print(json.dumps(dict(layer=layer, lod=lod, logicalCpus=meta["logicalCpus"],
                              simd=meta["simdSelected"], build=meta["engineBuild"], batchMs=timings,
                              speedup=round(baseline/adaptive, 3))), flush=True)
