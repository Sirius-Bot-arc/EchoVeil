"""Steganalysis helpers layered on core.analyze (core itself is untouched).

Quantities, all computed from channel 0 as 16-bit sample units:
- waveform window: raw samples of original, stego and difference (stego - original), sample units.
- difference envelope: per chunk min / max / RMS of (stego - original).
- Welch power spectral density, Hann window, 2048-sample segments, 50 % overlap, units sample^2/Hz.
  Spectrum "ratio" = 10*log10(PSD_stego / PSD_original) in dB (0 dB = equal power; > 0 = stego has more).
  Error spectrum = 10*log10 PSD of (stego - original), dB re 1 sample^2/Hz.
- histogram: identical 64 bin edges for both files; share of samples per bin; difference in share.
- statistical test: paired Wilcoxon signed-rank on per-group lattice distance (see lattice_test).
"""
from __future__ import annotations
import struct
import numpy as np
from scipy import stats
from scipy.signal import welch
from . import core
from .core import Audio, AudioError, Params, DwtParams

FLOOR = 1e-12          # floor applied before taking dB
SILENT_BIN = 1e-9      # original PSD at or below this = digital silence: ratio is "not measured"
BANDS_HZ = [(0, 500), (500, 2000), (2000, 8000), (8000, float("inf"))]
DWT_GROUP = 8
MIN_GROUPS = 8
ALPHA = 0.05


def _clean(v):
    return [None if (x is None or not np.isfinite(x)) else float(x) for x in v]


def _check(a: Audio, b: Audio):
    if (a.rate, a.channels, a.n) != (b.rate, b.channels, b.n):
        raise AudioError("incompatible", f"Files must match in sample rate, channels and length (original {a.rate} Hz/{a.channels} ch/{a.n} samples, other {b.rate} Hz/{b.channels} ch/{b.n} samples). No alignment or resampling is applied.")


def waveform_window(a: Audio, b: Audio, start_sample: int, n_samples: int) -> dict:
    _check(a, b)
    n = int(min(max(16, n_samples), 8192, a.n))
    s = int(min(max(0, start_sample), a.n - n))
    x = a.samples[s:s + n, 0].astype(np.float64)
    y = b.samples[s:s + n, 0].astype(np.float64)
    return {"startSample": s, "nSamples": n, "startSec": s / a.rate, "sampleRate": a.rate, "totalSamples": a.n,
            "timeSec": ((s + np.arange(n)) / a.rate).tolist(), "original": x.tolist(), "modified": y.tolist(), "difference": (y - x).tolist(),
            "units": {"time": "seconds", "amplitude": "16-bit sample value", "difference": "stego minus original, 16-bit sample units"}}


def _envelope(x, y, rate):
    k = max(1, len(x) // 300)                      # same chunking as core.analyze
    m = len(x) // k * k
    e = (y[:m] - x[:m]).reshape(-1, k)
    t = (np.arange(m // k) * k + k / 2) / rate
    return {"chunkSamples": k, "chunkSec": k / rate, "timeSec": t.tolist(), "diffMin": e.min(1).tolist(), "diffMax": e.max(1).tolist(),
            "diffRms": np.sqrt((e ** 2).mean(1)).tolist()}


def _band_summary(f, po, ps, pe):
    out = []
    for lo, hi in BANDS_HZ:
        sel = (f >= lo) & (f < hi)
        if not sel.any():
            continue
        so, ss, se = po[sel].sum(), ps[sel].sum(), pe[sel].sum()
        ok = so > SILENT_BIN * sel.sum()
        out.append({"loHz": float(lo), "hiHz": None if np.isinf(hi) else float(hi), "bins": int(sel.sum()),
                    "stegoOverOriginalDb": float(10 * np.log10(max(ss, FLOOR) / so)) if ok else None,
                    "errorOverOriginalDb": float(10 * np.log10(max(se, FLOOR) / so)) if ok else None})
    return out


def spectrum_detail(x, y, rate) -> dict:
    nper = min(2048, len(x))
    f, po = welch(x, rate, nperseg=nper)
    _, ps = welch(y, rate, nperseg=nper)
    _, pe = welch(y - x, rate, nperseg=nper)
    db = lambda p: 10 * np.log10(np.maximum(p, FLOOR))
    valid = po > SILENT_BIN
    ratio = np.where(valid, db(ps) - db(po), np.nan)   # dB of power ratio, i.e. 10*log10(Ps/Po)
    step = nper - nper // 2
    r = ratio[valid]
    summary = {"binsMeasured": int(valid.sum()), "binsTotal": int(len(f)), "bands": _band_summary(f, po, ps, pe)}
    if r.size:
        i = int(np.nanargmax(np.abs(ratio)))
        summary.update({"medianRatioDb": float(np.median(r)), "maxAbsRatioDb": float(abs(ratio[i])), "maxAbsRatioHz": float(f[i]), "maxAbsRatioSignedDb": float(ratio[i])})
    else:
        summary.update({"medianRatioDb": None, "maxAbsRatioDb": None, "maxAbsRatioHz": None, "maxAbsRatioSignedDb": None})
    return {"freqHz": f.tolist(), "originalDb": db(po).tolist(), "modifiedDb": db(ps).tolist(), "errorDb": db(pe).tolist(),
            "differenceDb": _clean(ratio), "nyquistHz": rate / 2, "segments": int((len(x) - nper) // step + 1),
            "method": "Welch average, 2048-sample segments, Hann window, 50% overlap, channel 0",
            "units": {"frequency": "Hz", "power": "dB re 1 (16-bit sample)^2/Hz", "difference": "dB, 10*log10(stego PSD / original PSD); 0 dB = equal power"},
            "floorNote": f"Power is floored at {FLOOR:g} before dB; ratio is not measured (null) where original PSD <= {SILENT_BIN:g} (digital silence).",
            "summary": summary}


def histogram_detail(x, y, edges) -> dict:
    ho, hs = (np.histogram(v, edges)[0] / len(v) for v in (x, y))
    d = hs - ho
    return {"binCenters": ((edges[:-1] + edges[1:]) / 2).tolist(), "binWidth": float(edges[1] - edges[0]), "difference": d.tolist(),
            "totalVariationDistance": float(0.5 * np.abs(d).sum()), "maxAbsShareDifference": float(np.abs(d).max()),
            "units": {"amplitude": "16-bit sample value (bin width given by binWidth)", "share": "fraction of all samples (sums to 1 per file)"}}


# ---- statistical test --------------------------------------------------------------------------
def _framed_bits(b: Audio, p) -> int | None:
    cap = core.capacity(b, p)["bits"]
    if cap < 40:
        return None
    h = np.packbits(core.extract_bits(b, p, 40)).tobytes()
    if h[:2] != core.MAGIC or h[2] != core.VERSION:
        return None
    total = (core.OVERHEAD + struct.unpack(">H", h[3:5])[0]) * 8
    return total if total <= cap else None


def lattice_values(a: Audio, p, nbits: int) -> np.ndarray:
    """Transform coefficients at the embedded positions, divided by delta (QIM lattice spacing = 1)."""
    if isinstance(p, Params):
        nbits = min(nbits, (a.n // p.frame_size) * p.band_count)
        if nbits <= 0:
            return np.zeros(0)
        C = core._coeffs(a, p, nbits)
        fr, co = core._positions(p, nbits)
        return C[fr, co] / p.delta
    nbits = min(nbits, core._dwt_usable(a.n, p))
    if nbits <= 0:
        return np.zeros(0)
    x = np.pad(a.samples[:, 0].astype(np.float64), (0, (-a.n) % 2 ** p.level), mode="edge")
    d = core._haar_fwd(x, p.level)[1][p.level - 1]
    return d[np.arange(nbits) * p.stride] / p.delta


def lattice_test(a: Audio, b: Audio, p, alpha: float = ALPHA) -> dict:
    """Paired Wilcoxon signed-rank test, one-sided, on lattice distance of the embedded coefficients.

    Feature: |c/delta - round(c/delta)| (0 = exactly on a QIM lattice point, ~0.25 on average for evenly spread values),
    averaged over a group of consecutive embedded coefficients (one DCT frame, or 8 DWT coefficients) so that the paired
    observations are groups of non-overlapping transform blocks, not individual correlated samples.
    H0: paired differences (original - stego) are symmetric about 0 (stego is not nearer the lattice).
    H1: original groups are farther from the lattice than stego groups. Needs the method and settings (parameter-aware).
    """
    name = "Paired Wilcoxon signed-rank test on lattice distance of embedded coefficients"
    base = {"name": name, "alpha": alpha,
            "nullHypothesis": "At the embedded positions, the second file's coefficients are no closer to the quantisation lattice than the original's (paired differences are symmetric about zero).",
            "alternativeHypothesis": "The second file's coefficients are closer to the lattice than the original's (one-sided).",
            "feature": "Mean of |c/delta - round(c/delta)| per group (0 = on the lattice, about 0.25 if values are spread evenly), c = transform coefficient at embedded positions.",
            "assumptions": ["Groups come from non-overlapping frames or coefficient blocks and are treated as approximately independent (not proven).",
                            "The method and settings used for embedding are known (parameter-aware test).",
                            "The first file is the true original with identical length, so the pairing is meaningful.",
                            "Wilcoxon signed-rank assumes paired differences are symmetric about the median under H0."],
            "limitations": ["A small p-value is evidence of a distributional difference at these coefficients, not proof of a hidden message and not a measure of how detectable the file is to someone who lacks the original or the settings.",
                            "p-values shrink as the sample grows; read the effect numbers (median lattice distance) as well.",
                            "Only the embedded positions found through the header are tested; other positions are not."]}
    nb = _framed_bits(b, p)
    if nb is None:
        return {**base, "status": "not_applicable", "reason": "No EchoVeil header was found in the second file with these method settings, so the embedded coefficient positions are unknown."}
    vo, vs = lattice_values(a, p, nb), lattice_values(b, p, nb)
    g = p.band_count if isinstance(p, Params) else DWT_GROUP
    ng = len(vo) // g
    if ng < MIN_GROUPS:
        return {**base, "status": "not_applicable", "reason": f"Only {ng} groups of {g} coefficients are available; at least {MIN_GROUPS} are required."}
    dist = lambda v: np.abs(v - np.rint(v))[: ng * g].reshape(ng, g).mean(1)
    ao, as_ = dist(vo), dist(vs)
    d = ao - as_
    nz = int(np.count_nonzero(d))
    info = {"groups": ng, "coefficientsPerGroup": g, "coefficients": ng * g, "nonZeroPairs": nz,
            "medianLatticeDistanceOriginal": float(np.median(ao)), "medianLatticeDistanceStego": float(np.median(as_)),
            "fractionGroupsCloserInStego": float(np.mean(d > 0)), "framedBitsTested": int(nb)}
    if nz == 0:
        return {**base, **info, "status": "degenerate", "reason": "All paired differences are exactly zero (identical coefficients); the test is undefined."}
    res = stats.wilcoxon(d, alternative="greater", zero_method="wilcox")
    p_val = float(res.pvalue)
    return {**base, **info, "status": "ok", "statistic": float(res.statistic), "statisticName": "Wilcoxon W+ (sum of ranks of positive differences)",
            "pValue": p_val, "significant": bool(p_val < alpha), "testImplementation": "scipy.stats.wilcoxon, alternative='greater', zero_method='wilcox', method='auto'"}


def bit_error_rate(a: Audio, p, expected: str) -> float | None:
    """Fraction of framed message bits read back wrongly (same definition as core.attack)."""
    if not expected:
        return None
    fb = core._bits(core.frame_message(expected.encode("utf-8")))
    got = core.extract_bits(a, p, len(fb))
    return (int(np.sum(got != fb[: len(got)])) + len(fb) - len(got)) / len(fb)


def analyze_full(a: Audio, b: Audio, p=None) -> dict:
    out = core.analyze(a, b)                       # validates compatibility; existing keys keep their meaning
    x, y = a.samples[:, 0].astype(np.float64), b.samples[:, 0].astype(np.float64)
    m = max(1.0, float(np.max(np.abs(np.concatenate([x, y])))))
    edges = np.linspace(-m, m, 65)
    out["histogram"].update(histogram_detail(x, y, edges))
    out["spectrum"] = spectrum_detail(x, y, a.rate)
    env = _envelope(x, y, a.rate)
    out["waveform"].update(env)
    k = env["chunkSamples"]
    c = int(np.argmax(env["diffRms"])) if max(env["diffRms"]) > 0 else 0
    w = min(1024, a.n)
    out["window"] = waveform_window(a, b, int(c * k + k // 2 - w // 2), w)
    out["statTest"] = lattice_test(a, b, p) if p is not None else {
        "status": "not_run", "name": "Paired Wilcoxon signed-rank test on lattice distance of embedded coefficients",
        "reason": "No method settings were supplied. Choose the method and settings used when embedding to run the test."}
    out["notImplemented"] = [s for s in out["notImplemented"] if s != "statistical detection test"]
    return out
