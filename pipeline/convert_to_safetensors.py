"""Convert a flat torch checkpoint to a safetensors file, one tensor at a time.

    python -m pipeline.convert_to_safetensors convert <checkpoint.pt> <out.safetensors>
    python -m pipeline.convert_to_safetensors verify  <checkpoint.pt> <out.safetensors> [n]

Why: ``torch.load(mmap=True)`` maps a .pt copy-on-write, which charges the whole
file to Windows commit. A safetensors file is read with ``safe_open`` and costs
no commit. The conversion is lossless: dtypes, shapes and bytes are kept.

``convert`` writes the safetensors layout itself (8-byte little-endian header
length, a JSON header with dtype, shape and data_offsets per tensor, then the raw
bytes of each tensor in order), so peak memory stays near one tensor.
``safetensors.torch.save_file`` is not used: it needs the whole dict in memory.
"""

from __future__ import annotations

import hashlib
import json
import random
import struct
import sys
from pathlib import Path

DTYPES = {
    "torch.float64": "F64", "torch.float32": "F32", "torch.float16": "F16", "torch.bfloat16": "BF16",
    "torch.int64": "I64", "torch.int32": "I32", "torch.int16": "I16", "torch.int8": "I8",
    "torch.uint8": "U8", "torch.bool": "BOOL",
}


def _raw(t):  # noqa: ANN001, ANN202
    """The tensor's bytes as a flat uint8 numpy array (no copy for a contiguous tensor)."""
    import torch

    return t.detach().contiguous().reshape(-1).view(torch.uint8).numpy()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(8 << 20), b""):
            h.update(block)
    return h.hexdigest()


def convert(src: Path, dst: Path) -> dict:
    import torch

    state = torch.load(str(src), mmap=True, weights_only=True, map_location="cpu")
    if not isinstance(state, dict):
        raise SystemExit("checkpoint is not a flat state dict")
    header: dict = {"__metadata__": {"format": "pt"}}
    offset = 0
    for key, t in state.items():
        if not isinstance(t, torch.Tensor):
            raise SystemExit(f"{key} is not a tensor")
        name = DTYPES.get(str(t.dtype))
        if name is None:
            raise SystemExit(f"{key} has unsupported dtype {t.dtype}")
        nbytes = t.numel() * t.element_size()
        header[key] = {"dtype": name, "shape": list(t.shape), "data_offsets": [offset, offset + nbytes]}
        offset += nbytes
    blob = json.dumps(header, separators=(",", ":")).encode("utf-8")
    blob += b" " * (-len(blob) % 8)  # header is padded with spaces to a multiple of 8
    tmp = dst.with_suffix(dst.suffix + ".part")
    with open(tmp, "wb") as f:
        f.write(struct.pack("<Q", len(blob)))
        f.write(blob)
        for key, t in state.items():
            f.write(memoryview(_raw(t)))
    if tmp.stat().st_size != 8 + len(blob) + offset:
        raise SystemExit("written size does not match the header")
    tmp.replace(dst)
    return {"tensors": len(state), "dataBytes": offset}


def verify(src: Path, dst: Path, sample: int = 20) -> dict:
    import torch
    from safetensors import safe_open

    # The two files are opened one after the other, never together: each mapping can be
    # charged to Windows commit, and both at once would not fit.
    with safe_open(str(dst), framework="pt", device="cpu") as f:
        keys = list(f.keys())
        meta = {k: (list(f.get_slice(k).get_shape()), f.get_slice(k).get_dtype()) for k in keys}
        rng = random.Random(0)
        picks = sorted({0, len(keys) - 1} | set(rng.sample(range(len(keys)), min(sample, len(keys)))))
        digests = {keys[i]: hashlib.sha256(_raw(f.get_tensor(keys[i])).tobytes()).hexdigest() for i in picks}
    state = torch.load(str(src), mmap=True, weights_only=True, map_location="cpu")
    if set(state.keys()) != set(keys):
        raise SystemExit("key sets differ")
    for k in keys:
        if list(state[k].shape) != meta[k][0]:
            raise SystemExit(f"shape differs: {k}")
        if DTYPES[str(state[k].dtype)] != meta[k][1]:
            raise SystemExit(f"dtype differs: {k}")
    for k, digest in digests.items():
        if hashlib.sha256(_raw(state[k]).tobytes()).hexdigest() != digest:
            raise SystemExit(f"values differ: {k}")
    return {"keys": len(keys), "bitIdentical": len(picks)}


if __name__ == "__main__":
    if len(sys.argv) < 4 or sys.argv[1] not in ("convert", "verify"):
        raise SystemExit(__doc__)
    s, d = Path(sys.argv[2]), Path(sys.argv[3])
    if sys.argv[1] == "convert":
        print(json.dumps(convert(s, d)))
        print(json.dumps({"sha256": sha256_file(d), "bytes": d.stat().st_size}))
    else:
        print(json.dumps(verify(s, d, int(sys.argv[4]) if len(sys.argv) > 4 else 20)))
