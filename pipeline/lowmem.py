"""Low-memory model loading (used by the Sam_Worker).

The aim: a checkpoint much larger than free RAM never needs a second full copy
in system memory.

1. ``meta_init()`` builds the model with its big tensors on the ``meta`` device
   (no storage). Small tensors (buffers such as rope tables, frequency vectors
   and tiny biases) are made for real on the CPU, so non-persistent buffers
   that no checkpoint holds are correct from the start.
2. ``open_checkpoint()`` opens the checkpoint. A ``.safetensors`` file is read
   one tensor at a time with plain file reads (no mapping, so Windows commit
   stays near one tensor; ``safe_open`` maps copy-on-write and is charged the
   whole file); a torch zip is memory-mapped (``torch.load(mmap=True,
   weights_only=True)``), which Windows charges to commit in full. Nothing is
   read until a tensor is touched.
3. ``load_checkpoint()`` walks the tensors in small groups. Each tensor is
   copied to the target device and cast to its dtype one at a time, then a group
   is handed to ``load_state_dict(..., assign=True)``, which puts the tensors
   in place without copying.
4. ``assert_no_meta()`` proves no parameter or buffer is still on ``meta``.

``torch`` is imported inside the functions, so importing this module is cheap
and works in an environment without torch.
"""

from __future__ import annotations

import contextlib
import ctypes
import json
import math
import re
import sys
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable, Iterator

SMALL_NUMEL = 1 << 20  # tensors up to ~1M elements are built for real on the CPU
BATCH_BYTES = 512 << 20  # tensors handed to load_state_dict per group


class LowMemError(Exception):
    """Loading failed; the message names keys only, never a path."""


@dataclass
class LoadReport:
    n_tensors: int = 0
    n_bytes: int = 0
    missing: list[str] = field(default_factory=list)  # in the model, not in the checkpoint, allowed


# --------------------------------------------------------------------------
# Building on the meta device

_REAL_ALWAYS = ("arange", "linspace", "logspace", "tensor", "eye")
_REAL_IF_SMALL = ("empty", "zeros", "ones", "full", "randn", "rand")


def _numel(args: tuple, kwargs: dict) -> int | None:
    size = kwargs.get("size")
    if size is None and args:
        size = args[0]
        if isinstance(size, int):
            size = tuple(a for a in args if isinstance(a, int))
    if size is None:
        return None
    if isinstance(size, int):
        size = (size,)
    try:
        return math.prod(int(s) for s in size)
    except (TypeError, ValueError):
        return None


@contextlib.contextmanager
def meta_init(small_numel: int = SMALL_NUMEL) -> Iterator[None]:
    """Build modules inside this block with big tensors on ``meta``.

    Tensors made by ``arange``/``linspace``/``tensor``/``eye``, and by
    ``empty``/``zeros``/``ones``/``full``/``randn``/``rand`` with at most
    ``small_numel`` elements, are real CPU tensors.
    """
    import torch
    from torch.overrides import TorchFunctionMode

    always = {getattr(torch, n) for n in _REAL_ALWAYS}
    sized = {getattr(torch, n) for n in _REAL_IF_SMALL}

    class _SmallReal(TorchFunctionMode):
        def __torch_function__(self, func, types, args=(), kwargs=None):  # type: ignore[no-untyped-def]
            kwargs = dict(kwargs or {})
            if kwargs.get("device") is None:
                if func in always:
                    kwargs["device"] = "cpu"
                elif func in sized:
                    n = _numel(args, kwargs)
                    if n is not None and n <= small_numel:
                        kwargs["device"] = "cpu"
            return func(*args, **kwargs)

    with torch.device("meta"), _SmallReal():
        yield


# --------------------------------------------------------------------------
# Checks

def meta_tensors(model: Any) -> list[str]:
    """Names of parameters and buffers still on the meta device."""
    names = [n for n, p in model.named_parameters() if p.is_meta]
    names += [n for n, b in model.named_buffers() if b.is_meta]
    return names


def assert_no_meta(model: Any) -> None:
    left = meta_tensors(model)
    if left:
        raise LowMemError(f"{len(left)} tensors still on meta, first: {left[0]}")


def materialize_meta_buffers(model: Any, device: Any) -> list[str]:
    """Fallback: give meta *buffers* storage and re-initialise them with the
    owning module's ``reset_parameters()``. Parameters are never invented."""
    fixed: list[str] = []
    for name, mod in model.named_modules():
        own = [b for b in mod._buffers.values() if b is not None and b.is_meta]  # noqa: SLF001
        if not own:
            continue
        reset = getattr(mod, "reset_parameters", None)
        if reset is None:
            raise LowMemError(f"no way to re-initialise buffers of module {name or '<root>'}")
        for k, b in list(mod._buffers.items()):  # noqa: SLF001
            if b is not None and b.is_meta:
                import torch

                mod._buffers[k] = torch.empty_like(b, device=device)  # noqa: SLF001
        reset()
        fixed.append(name)
    return fixed


# --------------------------------------------------------------------------
# Loading

_ST_DTYPES = {
    "F64": "float64", "F32": "float32", "F16": "float16", "BF16": "bfloat16",
    "I64": "int64", "I32": "int32", "I16": "int16", "I8": "int8", "U8": "uint8", "BOOL": "bool",
}
_ST_MAX_HEADER = 100 << 20


class SafetensorsState(Mapping):
    """A read-only, lazy ``{key: tensor}`` view of a ``.safetensors`` file.

    It parses the safetensors layout itself (8-byte little-endian header length,
    JSON header, raw bytes) and reads each tensor with an ordinary file read into
    a fresh tensor, then moves it to ``device`` (``cpu`` or ``cuda``). No mapping:
    ``safe_open`` maps the file copy-on-write on Windows, which charges the whole
    file to commit at open. Here commit stays near the largest single tensor.
    Key order is file order.
    """

    def __init__(self, path: Any, device: str = "cpu") -> None:
        import struct

        self._device = device
        self._fh = open(str(path), "rb")  # noqa: SIM115 - closed by close()
        try:
            size = self._fh.seek(0, 2)
            self._fh.seek(0)
            raw = self._fh.read(8)
            if len(raw) != 8:
                raise LowMemError("safetensors file too short")
            (n,) = struct.unpack("<Q", raw)
            if n > _ST_MAX_HEADER or 8 + n > size:
                raise LowMemError("safetensors header is too large")
            header = json.loads(self._fh.read(n).decode("utf-8"))
            if not isinstance(header, dict):
                raise LowMemError("safetensors header is not an object")
            header.pop("__metadata__", None)
            base = 8 + n
            entries: list[tuple[str, str, tuple[int, ...], int, int]] = []
            for key, e in header.items():
                dtype = _ST_DTYPES.get(e.get("dtype")) if isinstance(e, dict) else None
                shape, offs = (e.get("shape"), e.get("data_offsets")) if isinstance(e, dict) else (None, None)
                if dtype is None or not isinstance(shape, list) or not isinstance(offs, list) or len(offs) != 2:
                    raise LowMemError(f"bad safetensors entry: {key}")
                begin, end = base + int(offs[0]), base + int(offs[1])
                if not (base <= begin <= end <= size):
                    raise LowMemError(f"safetensors entry out of range: {key}")
                entries.append((key, dtype, tuple(int(s) for s in shape), begin, end))
            entries.sort(key=lambda x: x[3])  # file order: reads run front to back
        except BaseException:
            self._fh.close()
            raise
        self._entries = {k: (d, s, b, e) for k, d, s, b, e in entries}
        self._keys = [k for k, *_ in entries]

    def __getitem__(self, key: str) -> Any:
        import torch

        if key not in self._entries:
            raise KeyError(key)
        dtype, shape, begin, end = self._entries[key]
        t = torch.empty(shape, dtype=getattr(torch, dtype), device="cpu")
        nbytes = t.numel() * t.element_size()
        if nbytes != end - begin:
            raise LowMemError(f"safetensors size mismatch: {key}")
        if nbytes:
            view = memoryview(t.reshape(-1).view(torch.uint8).numpy())
            self._fh.seek(begin)
            got = 0
            while got < nbytes:
                k = self._fh.readinto(view[got:])
                if not k:
                    raise LowMemError(f"safetensors file ends early: {key}")
                got += k
        return t if self._device == "cpu" else t.to(self._device)

    def __iter__(self) -> Iterator[str]:
        return iter(self._keys)

    def __len__(self) -> int:
        return len(self._keys)

    def __contains__(self, key: object) -> bool:
        return key in self._entries

    def close(self) -> None:
        self._fh.close()


def open_checkpoint(path: Any, device: str = "cpu") -> Mapping:
    """Open a checkpoint: a ``.safetensors`` file lazily (tensors read one at a
    time to ``device``), or a torch zip checkpoint memory-mapped (a flat tensor
    dict; copy-on-write, so Windows charges the whole file to commit)."""
    if str(path).endswith(".safetensors"):
        return SafetensorsState(path, device)
    import torch

    state = torch.load(str(path), mmap=True, weights_only=True, map_location="cpu")
    if not isinstance(state, dict):
        raise LowMemError("checkpoint is not a state dict")
    return state


def load_checkpoint(
    model: Any,
    state: dict,
    device: Any,
    dtype_for: Callable[[str, Any], Any] | None = None,
    *,
    allow_missing: str | None = None,
    batch_bytes: int = BATCH_BYTES,
    after_batch: Callable[[], None] | None = None,
) -> LoadReport:
    """Stream ``state`` into ``model`` (built with ``meta_init``).

    ``dtype_for(key, tensor)`` returns the dtype for a floating tensor (``None``
    keeps it). ``allow_missing`` is a regex for model keys the checkpoint is
    allowed not to hold (for example a text encoder loaded from elsewhere).
    Calls ``torch.nn.Module.load_state_dict`` directly, so a model class that
    overrides ``load_state_dict`` is bypassed.
    """
    import torch

    own = set(model.state_dict().keys())
    unexpected = [k for k in state if k not in own]
    if unexpected:
        raise LowMemError(f"{len(unexpected)} unexpected keys, first: {unexpected[0]}")
    skip = re.compile(allow_missing) if allow_missing else None
    missing = sorted(k for k in own if k not in state)
    bad = [k for k in missing if not (skip and skip.search(k))]
    if bad:
        raise LowMemError(f"{len(bad)} missing keys, first: {bad[0]}")

    report = LoadReport(missing=[k for k in missing if k not in bad])
    group: dict[str, Any] = {}
    size = 0

    def flush() -> None:
        nonlocal size
        if not group:
            return
        res = torch.nn.Module.load_state_dict(model, group, strict=False, assign=True)
        if res.unexpected_keys:
            raise LowMemError(f"unexpected keys, first: {res.unexpected_keys[0]}")
        group.clear()
        size = 0
        if after_batch is not None:
            after_batch()

    for key in list(state.keys()):
        t = state[key].to(device=device)  # one tensor: mmap -> device
        dt = dtype_for(key, t) if dtype_for is not None else None
        if dt is not None and t.is_floating_point() and t.dtype != dt:
            t = t.to(dt)
        group[key] = t
        nbytes = t.numel() * t.element_size()
        size += nbytes
        report.n_tensors += 1
        report.n_bytes += nbytes
        if size >= batch_bytes:
            flush()
    flush()
    model.requires_grad_(False)
    return report


def finish(model: Any, device: Any) -> None:
    """Move whatever is left on the CPU (small buffers, a text encoder built
    normally) to ``device``, then prove nothing is on meta."""
    left = meta_tensors(model)
    if left:
        materialize_meta_buffers(model, device)
    assert_no_meta(model)
    model.to(device)


# --------------------------------------------------------------------------
# Process memory (Windows; zeros elsewhere)

class _Counters(ctypes.Structure):
    _fields_ = [
        ("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong),
        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t),
        ("PrivateUsage", ctypes.c_size_t),
    ]


def process_memory() -> dict[str, int]:
    """Bytes: working set, peak working set, private bytes (now) and peak commit."""
    if sys.platform != "win32":
        return {"workingSet": 0, "peakWorkingSet": 0, "private": 0, "peakCommit": 0}
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.GetCurrentProcess.restype = ctypes.c_void_p
    fn = k32.K32GetProcessMemoryInfo
    fn.argtypes = [ctypes.c_void_p, ctypes.POINTER(_Counters), ctypes.c_ulong]
    c = _Counters()
    c.cb = ctypes.sizeof(c)
    if not fn(k32.GetCurrentProcess(), ctypes.byref(c), c.cb):
        return {"workingSet": 0, "peakWorkingSet": 0, "private": 0, "peakCommit": 0}
    return {"workingSet": c.WorkingSetSize, "peakWorkingSet": c.PeakWorkingSetSize,
            "private": c.PrivateUsage, "peakCommit": c.PeakPagefileUsage}


def trim_working_set() -> None:
    """Hand this process's clean (file-backed, mapped) pages back to the OS.
    Harmless: they are read again from the file if touched. No-op off Windows."""
    if sys.platform != "win32":
        return
    try:
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        k32.K32EmptyWorkingSet.argtypes = [ctypes.c_void_p]
        k32.K32EmptyWorkingSet(k32.GetCurrentProcess())
    except OSError:
        pass


def free_gpu() -> None:
    """gc, then return cached CUDA blocks to the driver (if torch has CUDA)."""
    import gc

    gc.collect()
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.synchronize()
            torch.cuda.empty_cache()
    except Exception:  # noqa: BLE001 - freeing is best effort
        pass


__all__ = [
    "LowMemError", "LoadReport", "meta_init", "meta_tensors", "assert_no_meta",
    "materialize_meta_buffers", "SafetensorsState", "open_checkpoint", "load_checkpoint", "finish",
    "process_memory", "trim_working_set", "free_gpu",
]
