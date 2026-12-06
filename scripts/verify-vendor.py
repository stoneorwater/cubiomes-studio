"""Verify all upstream tracked bytes, including if the checkout ships without Git metadata."""
import hashlib
from pathlib import Path

def object_id(kind, data):
    return hashlib.sha1(kind + b" " + str(len(data)).encode() + b"\0" + data).digest()

def tree(path):
    records = []
    for child in path.iterdir():
        if child.name == ".git":
            continue
        name = child.name.encode()
        if child.is_dir():
            records.append((name+b"/", b"40000 "+name+b"\0"+tree(child)))
        else:
            data = child.read_bytes()
            # Git for Windows may check out text with CRLF. Git blobs use LF.
            if b"\0" not in data:
                data = data.replace(b"\r\n", b"\n")
            records.append((name,b"100644 "+name+b"\0"+object_id(b"blob",data)))
    return object_id(b"tree", b"".join(v for k,v in sorted(records)))

if __name__=="__main__":
    actual=tree(Path(__file__).resolve().parents[1]/"vendor/cubiomes").hex()
    assert actual=="19f67890123453bd5cba0f25b9fd4b0446036d74",actual
    print("Verified upstream Git tree",actual)
