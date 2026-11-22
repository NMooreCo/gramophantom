"""Voice ensemble on synthetic arrays (Requirements 7.3, 7.4)."""

import numpy as np

from pipeline import voice_ensemble as ve


def _tone(freq, amp, n=48000):
    t = np.arange(n) / ve.SAMPLE_RATE
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def test_stft_round_trip():
    x = np.random.default_rng(0).standard_normal(20000).astype(np.float32)
    y = ve.istft(ve.stft(x), len(x))
    assert np.allclose(x, y, atol=1e-4)


def test_quietest_of_four_per_cell():
    # same tone at four levels: the quietest track is what comes out
    tracks = [_tone(1000, a) for a in (0.8, 0.4, 0.1, 0.6)]
    out = ve.quietest(tracks)
    assert np.allclose(out, tracks[2], atol=1e-3)


def test_quietest_picks_per_cell_with_own_phase():
    # bin-centred tones (no leakage into neighbouring cells)
    f1, f2 = 40 * ve.SAMPLE_RATE / ve.N_FFT, 256 * ve.SAMPLE_RATE / ve.N_FFT
    a = _tone(f1, 0.5) + _tone(f2, 0.01)
    b = _tone(f1, 0.01) + _tone(f2, 0.5)
    c = a + b
    d = _tone(f1, 0.5) + _tone(f2, 0.5)
    out = ve.quietest([a, b, c, d])
    rms = lambda x: float(np.sqrt(np.mean(x**2)))  # noqa: E731
    # each tone comes from the track where it is quiet: output is about the two 0.01 tones
    assert rms(out) < 0.02
    assert rms(out) < 0.1 * rms(a)


def test_second_quietest_every_cell():
    tracks = [_tone(1000, a) for a in (0.8, 0.4, 0.1, 0.6)]
    assert np.allclose(ve.second_quietest(tracks), tracks[1], atol=1e-3)


def test_rule_boundary_exactly_20_db_triggers():
    # model 0 is 20 dB below the median (10) of the others: inclusive
    mags = np.array([[1.0], [10.0], [10.0], [10.0]])
    assert ve.select_ranks(mags)[0] == 1


def test_rule_just_outside_does_not_trigger():
    mags = np.array([[1.0], [9.99], [9.99], [9.99]])  # a hair under 20 dB
    assert ve.select_ranks(mags)[0] == 0
    mags = np.array([[1.0], [10.01], [10.01], [10.01]])  # a hair over 20 dB
    assert ve.select_ranks(mags)[0] == 1


def test_rule_ignores_silent_cells():
    assert ve.select_ranks(np.zeros((4, 3))).tolist() == [0, 0, 0]


def test_ensemble_keeps_second_quietest_when_one_drops_out():
    # track 2 is a model that lost the singing: far quieter than the rest
    loud = [_tone(1000, 0.5), _tone(1000, 0.4), _tone(1000, 0.001), _tone(1000, 0.45)]
    out = ve.ensemble_voice(loud)
    assert np.allclose(out, loud[1], atol=1e-3)  # second quietest, not the dropout
    # without the 20 dB gap, the quietest wins
    near = [_tone(1000, 0.5), _tone(1000, 0.4), _tone(1000, 0.3), _tone(1000, 0.45)]
    assert np.allclose(ve.ensemble_voice(near), near[2], atol=1e-3)


def test_pick_cells_ties_go_to_lower_index():
    mags = np.ones((4, 5))
    assert (ve.pick_cells(mags, 0) == 0).all()
    assert (ve.pick_cells(mags, 1) == 1).all()


def test_deterministic_and_trims_to_shortest():
    rng = np.random.default_rng(1)
    tracks = [rng.standard_normal(n).astype(np.float32) for n in (9000, 9500, 10000, 9100)]
    a = ve.ensemble_voice(tracks)
    b = ve.ensemble_voice(tracks)
    assert a.shape == (9000,) and a.dtype == np.float32
    assert np.array_equal(a, b)
