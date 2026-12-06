"""Exercise the shipped Windows EXE from an empty directory, including a real WM_CLOSE."""
import argparse
import ctypes
from ctypes import wintypes as win
from contextlib import contextmanager, closing
import hashlib
import os
import queue
import shutil
import socket
import sqlite3
import threading
import zipfile

from check_integration import Assets
from harness import ROOT, DIMS, Server, cluster
import http.client
import json
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.parse import urlsplit


@contextmanager
def launch(exe, env, *args):
    p = subprocess.Popen([str(exe), *args], cwd=exe.parent, env=env,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        lines = queue.Queue()
        threading.Thread(target=lambda: lines.put(p.stdout.readline()), daemon=True).start()
        line = lines.get(timeout=20)
        assert line.startswith("Cubiomes Studio http://127.0.0.1:"), (p.poll(), line)
        url = urlsplit(line.split()[-1])
        client = Server.__new__(Server)
        client.port = url.port
        client.token = url.fragment.removeprefix("token=")
        client.conn = http.client.HTTPConnection("127.0.0.1", url.port, timeout=15)
        try:
            yield p, client
        finally:
            client.conn.close()
    finally:
        if p.poll() is None:
            p.kill()
        p.wait(timeout=10)
        p.stdout.close()
        p.stderr.close()


def check_embedded(s):
    _, html = s.request("/", raw=True)
    assert html == (ROOT / "frontend/dist/index.html").read_bytes()
    parser = Assets()
    parser.feed(html.decode())
    assert len(parser.paths) >= 2
    for path in parser.paths:
        assert s.request(path, raw=True)[1] == (ROOT / "frontend/dist" / path[1:]).read_bytes()
    meta = s.request("/v1/meta")
    ids = {p["profileId"] for p in meta["profiles"]}
    assert ids == {p.stem for p in (ROOT / "profiles").glob("*.json")} and len(ids) == 44
    for pid in sorted(ids):
        assert s.request("/v1/profiles/" + pid)["profileId"] == pid
    q = json.loads((ROOT / "fixtures/tiles.json").read_bytes())[0]
    w = s.world(q["version"], DIMS.index(q["dimension"]) - 1, int(q["seed"]))
    path = f"/v1/worlds/{w}/tiles/biome.block/{q['lod']}/{q['tx']}/{q['tz']}?y={q['y']}"
    data = s.request(path, raw=True)[1]
    assert data[:4] == b"CBT1" and hashlib.sha256(data).hexdigest() == q["sha256"]
    print(f"Embedded assets={len(parser.paths)}, profiles={len(ids)}, tile={len(data)} bytes, "
          f"SHA-256={q['sha256']}, build={meta['engineBuild']}", flush=True)


def find_window(parent):
    """Match the private Edge browser's PID and the title from the served index."""
    ps = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    user = ctypes.windll.user32
    visitor = ctypes.WINFUNCTYPE(win.BOOL, win.HWND, win.LPARAM)
    found = []
    pids = set()

    @visitor
    def visit(hwnd, unused):
        pid = win.DWORD()
        user.GetWindowThreadProcessId(win.HWND(hwnd), ctypes.byref(pid))
        if pid.value in pids and user.IsWindowVisible(win.HWND(hwnd)):
            title = ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(win.HWND(hwnd), title, len(title))
            if "Cubiomes Studio" in title.value:
                found.append((hwnd, pid.value))
        return True

    until = time.monotonic() + 30
    while time.monotonic() < until and parent.poll() is None:
        if not pids:
            cmd = (f'Get-CimInstance Win32_Process -Filter "ParentProcessId={parent.pid} '
                   'AND Name=\'msedge.exe\'" | Where-Object { $_.CommandLine -like '
                   "'*--app=http://127.0.0.1:*' -and $_.CommandLine -like '*--user-data-dir=*' } "
                   '| Select-Object -ExpandProperty ProcessId')
            pids.update(map(int, subprocess.check_output([str(ps), "-NoProfile", "-Command", cmd]).split()))
        user.EnumWindows(visit, 0)
        if found:
            return found[0]
        time.sleep(.1)
    raise AssertionError(("Edge app window did not display the embedded page", parent.poll(), pids))


def check_desktop(exe, env, db):
    with launch(exe, env) as (p, s):
        assert len(bytes.fromhex(s.token)) == 32 and db.is_file()
        s.request("/v1/meta", headers={"Authorization": ""}, status=401)
        handle, edge_pid = find_window(p)
        # Synchronize on genuine loaded content, then leave an active job and SSE connection open.
        assert s.request("/v1/meta")["logicalCpus"] >= 1
        job = s.job(cluster(), 0, 10**12, 2)["jobId"]
        s.wait(job, ("running",))
        kernel = ctypes.windll.kernel32
        kernel.OpenProcess.restype = win.HANDLE
        browser = kernel.OpenProcess(0x00100000, False, edge_pid)  # SYNCHRONIZE
        assert browser
        try:
            with closing(s.sse(job)) as events:
                next(events)
                start = time.perf_counter()
                assert ctypes.windll.user32.PostMessageW(win.HWND(handle), 0x0010, 0, 0)
                assert p.wait(timeout=8) == 0
                elapsed = time.perf_counter() - start
            assert kernel.WaitForSingleObject(win.HANDLE(browser), 1000) == 0
        finally:
            kernel.CloseHandle(win.HANDLE(browser))
        with socket.socket() as sock:
            assert sock.connect_ex(("127.0.0.1", s.port)) != 0
        with closing(sqlite3.connect(db)) as conn:
            assert conn.execute("PRAGMA integrity_check").fetchone() == ("ok",)
            row = conn.execute("SELECT snapshot FROM jobs WHERE id=?", (job,)).fetchone()
            assert json.loads(row[0])["state"] == "paused"
        print(f"Edge app WM_CLOSE to server exit={elapsed:.3f}s, port closed, "
              f"job paused, SQLite integrity OK, private Edge PID {edge_pid} exited", flush=True)


def main(archive):
    with tempfile.TemporaryDirectory(prefix="studio-release-") as tmp:
        temp = Path(tmp)
        isolated = temp / "empty"
        isolated.mkdir()
        assert not list(isolated.iterdir())
        exe = isolated / "CubiomesStudio.exe"
        with zipfile.ZipFile(archive) as z:
            names = [n for n in z.namelist() if not n.endswith("/")]
            assert sorted(Path(n).name for n in names) == sorted(
                ["CubiomesStudio.exe", "LICENSE", "README.md", "THIRD_PARTY_LICENSES.md"])
            for name in names:
                leaf = Path(name).name
                if leaf == exe.name:
                    exe.write_bytes(z.read(name))
                else:
                    assert z.read(name) == (ROOT / leaf).read_bytes()
        env = os.environ.copy()
        env["PATH"] = str(Path(os.environ["SystemRoot"]) / "System32")
        env["LOCALAPPDATA"] = str(temp / "local-app-data")
        for key in ("CUBIOMES_BIND", "CUBIOMES_STATIC_DIR"):
            env.pop(key, None)
        db = Path(env["LOCALAPPDATA"]) / "CubiomesStudio/studio.db"
        with launch(exe, env, "--bind", "127.0.0.1:0", "--no-auth-dev") as (_, s):
            assert not s.token and db.is_file()
            check_embedded(s)
        disk = temp / "override"
        disk.mkdir()
        shutil.copyfile(ROOT / "profiles/java-1.21.4.json", disk / "single.json")
        with launch(exe, env, "--headless", "--profiles-dir", str(disk),
                    "--interactive-workers", "1", "--tile-cache-mb", "64") as (_, s):
            assert [p["profileId"] for p in s.request("/v1/meta")["profiles"]] == ["java-1.21.4"]
            assert s.request("/", raw=True)[1] == (ROOT / "frontend/dist/index.html").read_bytes()
        (disk / "index.html").write_bytes(b"disk override")
        with launch(exe, env, "--headless", "--static-dir", str(disk), "--tile-cache-mb", "4096") as (_, s):
            assert s.request("/", raw=True)[1] == b"disk override"
            assert len(s.request("/v1/meta")["profiles"]) == 44
        for flag, val in [("--interactive-workers", "0"), ("--tile-cache-mb", "63"), ("--tile-cache-mb", "4097")]:
            invalid = subprocess.run([exe, "--headless", flag, val], cwd=isolated, env=env,
                                     capture_output=True, timeout=5)
            assert invalid.returncode != 0 and flag.encode() in invalid.stderr
        check_desktop(exe, env, db)
        assert list(isolated.iterdir()) == [exe]
        print("Standalone ZIP, independent overrides, CLI limits and single-file working directory passed.")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("zip", type=Path, nargs="?",
                     default=ROOT / "dist-release/CubiomesStudio-v1.1.0-win64-portable.zip")
    main(cli.parse_args().zip)
