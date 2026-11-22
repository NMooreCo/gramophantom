"""Low-memory loader on a tiny CPU toy module (no sam_audio, no GPU)."""
from __future__ import annotations

import pytest

torch = pytest.importorskip("torch")

from pipeline import lowmem  # noqa: E402


class Rope(torch.nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.reset_parameters()

    def reset_parameters(self) -> None:
        self.register_buffer("table", torch.arange(8).float() * 0.5, persistent=False)


class Toy(torch.nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.big = torch.nn.Linear(32, 32)  # 1024 weights: meta with small_numel=100
        self.small = torch.nn.Linear(4, 4)  # 16 weights: real
        self.codec = torch.nn.Linear(32, 32)
        self.rope = Rope()
        self.register_buffer("freqs", torch.exp(-torch.arange(4).float()), persistent=False)
        self.extra = torch.nn.Linear(2, 2)  # stands for a module loaded elsewhere

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        y = self.codec(self.big(x)) + self.rope.table.sum() + self.freqs.sum()
        return y + self.small(y[..., :4]).sum()


def _built_on_meta() -> Toy:
    with lowmem.meta_init(small_numel=100):
        m = Toy()
    m.extra = torch.nn.Linear(2, 2)  # built normally, as the text encoder is
    return m


@pytest.fixture()
def checkpoint(tmp_path):
    torch.manual_seed(0)
    ref = Toy()
    sd = {k: v for k, v in ref.state_dict().items() if not k.startswith("extra.")}
    path = tmp_path / "toy.pt"
    torch.save(sd, path)
    return ref, path


def test_meta_init_keeps_big_tensors_off_storage_and_small_ones_real() -> None:
    m = _built_on_meta()
    assert m.big.weight.is_meta and m.codec.weight.is_meta
    assert not m.small.weight.is_meta
    assert not m.freqs.is_meta and not m.rope.table.is_meta  # arange-built buffers are real
    assert torch.allclose(m.rope.table, torch.arange(8).float() * 0.5)


def test_load_assigns_every_tensor_and_leaves_no_meta(checkpoint) -> None:
    ref, path = checkpoint
    m = _built_on_meta()
    assert lowmem.meta_tensors(m)  # something is on meta before loading
    state = lowmem.open_checkpoint(path)
    seen: list[int] = []
    rep = lowmem.load_checkpoint(
        m, state, "cpu",
        lambda k, t: torch.float32,
        allow_missing=r"^extra\.", batch_bytes=1024, after_batch=lambda: seen.append(1),
    )
    lowmem.finish(m, "cpu")
    assert lowmem.meta_tensors(m) == []
    assert rep.missing == ["extra.bias", "extra.weight"]
    assert len(seen) > 1  # several groups, not one big copy
    assert all(not p.requires_grad for p in m.parameters())
    x = torch.randn(3, 32)
    m.extra.load_state_dict(ref.extra.state_dict())
    assert torch.allclose(m(x), ref(x), atol=1e-6)


def test_dtype_policy_casts_one_tensor_at_a_time(checkpoint) -> None:
    _, path = checkpoint
    m = _built_on_meta()
    lowmem.load_checkpoint(
        m, lowmem.open_checkpoint(path), "cpu",
        lambda k, t: torch.float32 if k.startswith("codec.") else torch.bfloat16,
        allow_missing=r"^extra\.",
    )
    lowmem.finish(m, "cpu")
    assert m.big.weight.dtype == torch.bfloat16 and m.codec.weight.dtype == torch.float32
    assert m.freqs.dtype == torch.float32  # buffers outside the checkpoint keep their dtype


def test_unexpected_and_missing_keys_are_refused(checkpoint, tmp_path) -> None:
    _, path = checkpoint
    state = lowmem.open_checkpoint(path)
    m = _built_on_meta()
    with pytest.raises(lowmem.LowMemError, match="missing keys"):
        lowmem.load_checkpoint(m, state, "cpu")  # extra.* not allowed to be missing
    bad = dict(state, nonsense=torch.zeros(1))
    with pytest.raises(lowmem.LowMemError, match="unexpected keys"):
        lowmem.load_checkpoint(_built_on_meta(), bad, "cpu", allow_missing=r"^extra\.")


def test_finish_refuses_parameters_left_on_meta() -> None:
    m = _built_on_meta()  # nothing loaded
    with pytest.raises(lowmem.LowMemError, match="meta"):
        lowmem.finish(m, "cpu")


def test_meta_buffer_fallback_uses_reset_parameters() -> None:
    with torch.device("meta"):
        r = Rope()
    assert r.table.is_meta
    assert lowmem.materialize_meta_buffers(r, "cpu") == [""]
    assert not r.table.is_meta and torch.allclose(r.table, torch.arange(8).float() * 0.5)


def test_process_memory_has_the_four_counters() -> None:
    mem = lowmem.process_memory()
    assert set(mem) == {"workingSet", "peakWorkingSet", "private", "peakCommit"}
    lowmem.trim_working_set()
    lowmem.free_gpu()
