"""EchoVeil DCT baseline (academic prototype; not secure, robustness not assumed).

Scheme: split channel 0 into frames of `frame_size` samples, take an orthonormal DCT-II per frame,
and hide one bit per selected coefficient with quantisation index modulation (QIM): the coefficient is
moved to the nearest multiple of `delta` whose index parity equals the bit. Extraction rounds each
coefficient to the nearest multiple and reads the parity. Bits fill `band_count` coefficients per frame,
starting at `band_start`, frame after frame.
Frame format: b'EV' | version(1) | length(uint16 BE) | UTF-8 payload | CRC32(payload) (4 bytes).
CRC32 detects accidental damage; it is not encryption or authentication.
"""
from __future__ import annotations
import base64, io, json, shutil, struct, subprocess, tempfile, os, zlib
from dataclasses import dataclass
from math import ceil
import numpy as np
from scipy.fft import dct, idct
from scipy.io import wavfile
from scipy.signal import resample_poly, welch

MAX_BYTES = 25 * 1024 * 1024
MAX_SECONDS = 120
MIN_RATE, MAX_RATE = 8000, 96000
MAGIC, VERSION, OVERHEAD = b"EV", 1, 9  # 2 magic + 1 version + 2 length + 4 crc


class AudioError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


@dataclass(frozen=True)
class Params:
    frame_size: int = 1024
    band_start: int = 40
    band_count: int = 8
    delta: float = 60.0

    def validate(self) -> "Params":
        if self.frame_size not in (256, 512, 1024, 2048):
            raise AudioError("bad_params", "frameSize must be 256, 512, 1024 or 2048.")
        if not (1 <= self.band_count <= 64 and self.band_start >= 1 and self.band_start + self.band_count <= self.frame_size // 2):
            raise AudioError("bad_params", "The coefficient band must lie inside the first half of the frame.")
        if not (10 <= self.delta <= 2000):
            raise AudioError("bad_params", "delta must be between 10 and 2000.")
        return self

    @staticmethod
    def parse(s: str | None) -> "Params":
        try:
            d = json.loads(s) if s else {}
            return Params(int(d.get("frameSize", 1024)), int(d.get("bandStart", 40)), int(d.get("bandCount", 8)), float(d.get("delta", 60))).validate()
        except AudioError:
            raise
        except Exception:
            raise AudioError("bad_params", "params must be a JSON object with numeric frameSize, bandStart, bandCount, delta.")

    def json(self) -> dict:
        return {"method": "dct", "frameSize": self.frame_size, "bandStart": self.band_start, "bandCount": self.band_count, "delta": self.delta}


@dataclass(frozen=True)
class DwtParams:
    """DWT settings. Haar wavelet, `level`-level decomposition; one bit per `stride`-th detail coefficient of that level."""
    wavelet: str = "haar"
    level: int = 3
    stride: int = 4
    delta: float = 40.0

    def validate(self) -> "DwtParams":
        if self.wavelet != "haar":
            raise AudioError("bad_params", "Only the 'haar' wavelet is implemented.")
        if not 1 <= self.level <= 6:
            raise AudioError("bad_params", "level must be between 1 and 6.")
        if not 1 <= self.stride <= 64:
            raise AudioError("bad_params", "stride must be between 1 and 64.")
        if not 10 <= self.delta <= 2000:
            raise AudioError("bad_params", "delta must be between 10 and 2000.")
        return self

    @staticmethod
    def parse(s: str | None) -> "DwtParams":
        try:
            d = json.loads(s) if s else {}
            return DwtParams(str(d.get("wavelet", "haar")), int(d.get("level", 3)), int(d.get("stride", 4)), float(d.get("delta", 40))).validate()
        except AudioError:
            raise
        except Exception:
            raise AudioError("bad_params", "params must be a JSON object with wavelet, level, stride, delta.")

    def json(self) -> dict:
        return {"method": "dwt", "wavelet": self.wavelet, "level": self.level, "stride": self.stride, "delta": self.delta}


def parse_method(method: str, params: str | None):
    """Pick the settings class for a method name. Never falls back to another method."""
    if method == "dct":
        return Params.parse(params)
    if method == "dwt":
        return DwtParams.parse(params)
    if method in ("mdct", "hybrid"):
        raise AudioError("method_not_implemented", f"Method '{method}' is planned but not implemented.")
    raise AudioError("unknown_method", f"Unknown method '{method}'. Use 'dct' or 'dwt'.")


@dataclass
class Audio:
    samples: np.ndarray  # int16, shape (n, channels)
    rate: int

    @property
    def n(self): return self.samples.shape[0]
    @property
    def channels(self): return self.samples.shape[1]


def read_wav(data: bytes) -> Audio:
    if len(data) > MAX_BYTES:
        raise AudioError("too_large", f"File is larger than {MAX_BYTES // 2**20} MB.")
    try:
        rate, arr = wavfile.read(io.BytesIO(data))
    except Exception:
        raise AudioError("invalid_audio", "Could not read this as a WAV file.")
    if arr.dtype != np.int16:
        raise AudioError("unsupported_format", "Only 16-bit PCM WAV is supported (no resampling or conversion is done for you).")
    arr = arr.reshape(-1, 1) if arr.ndim == 1 else arr
    if arr.shape[1] > 2:
        raise AudioError("unsupported_channels", "Only mono and stereo WAV files are supported.")
    if not (MIN_RATE <= rate <= MAX_RATE):
        raise AudioError("unsupported_rate", f"Sample rate must be between {MIN_RATE} and {MAX_RATE} Hz.")
    if arr.shape[0] == 0 or arr.shape[0] / rate > MAX_SECONDS:
        raise AudioError("bad_duration", f"Audio must be non-empty and at most {MAX_SECONDS} seconds.")
    return Audio(np.ascontiguousarray(arr), int(rate))


def write_wav(a: Audio) -> bytes:
    buf = io.BytesIO()
    wavfile.write(buf, a.rate, a.samples[:, 0] if a.channels == 1 else a.samples)
    return buf.getvalue()


def meta(a: Audio, size: int, p: Params) -> dict:
    return {"durationSec": a.n / a.rate, "sampleRate": a.rate, "channels": a.channels, "sizeBytes": size, "samples": a.n, "capacity": capacity(a, p)}


def _dct_capacity(a: Audio, p: Params) -> dict:
    frames = a.n // p.frame_size
    bits = frames * p.band_count
    return {"frames": frames, "bits": bits, "bytes": bits // 8, "overheadBytes": OVERHEAD,
            "maxPayloadBytes": max(0, min(65535, bits // 8 - OVERHEAD)),
            "bitsPerSecond": bits / (a.n / a.rate), "embeddedChannel": 0}


def frame_message(payload: bytes) -> bytes:
    return MAGIC + bytes([VERSION]) + struct.pack(">H", len(payload)) + payload + struct.pack(">I", zlib.crc32(payload))


def _bits(b: bytes) -> np.ndarray:
    return np.unpackbits(np.frombuffer(b, dtype=np.uint8)).astype(np.int64)


def _coeffs(a: Audio, p: Params, nbits: int):
    nf = min(ceil(nbits / p.band_count), a.n // p.frame_size)
    x = a.samples[: nf * p.frame_size, 0].astype(np.float64).reshape(nf, p.frame_size)
    return dct(x, norm="ortho", axis=1)


def _positions(p: Params, nbits: int):
    i = np.arange(nbits)
    return i // p.band_count, p.band_start + i % p.band_count


def embed(a: Audio, payload: bytes, p: Params) -> tuple[Audio, dict]:
    if not payload:
        raise AudioError("empty_message", "The message is empty.")
    bits = _bits(frame_message(payload))
    cap = capacity(a, p)
    if len(bits) > cap["bits"]:
        raise AudioError("capacity_exceeded", f"Message needs {len(bits)} bits ({len(payload)} bytes + {OVERHEAD} bytes framing) but this audio holds {cap['bits']} bits with these settings. Use a longer file or a shorter message.")
    y = _modify(a, bits, p)
    out = a.samples.copy()
    out[:, 0] = np.clip(np.rint(y), -32768, 32767).astype(np.int16)
    stego = Audio(out, a.rate)
    chk = extract(stego, p)
    if chk["status"] != "ok" or chk["payload"] != payload:
        raise AudioError("embed_verify_failed", "The embedded message could not be recovered from the rounded output (clipping on a very loud file?). Nothing was returned.")
    return stego, {"payloadBytes": len(payload), "payloadBits": 8 * len(payload), "framedBits": len(bits),
                   "capacity": cap, "usedFraction": len(bits) / cap["bits"], "untouchedChannels": list(range(1, a.channels))}


def extract(a: Audio, p: Params) -> dict:
    def res(status, detail, **kw): return {"status": status, "found": status == "ok", "detail": detail, "message": None, "payload": None, **kw}
    cap = capacity(a, p)["bits"]
    if cap < 40:
        return res("no_payload", "Audio is too short to hold a header.")
    h = np.packbits(extract_bits(a, p, 40)).tobytes()
    if h[:2] != MAGIC or h[2] != VERSION:
        return res("no_payload", "No EchoVeil header found. The file may contain no message, or the method/settings do not match.")
    n = struct.unpack(">H", h[3:5])[0]
    total = (OVERHEAD + n) * 8
    if total > cap:
        return res("truncated", f"Header declares {n} bytes but the audio is too short to hold them.")
    raw = np.packbits(extract_bits(a, p, total)).tobytes()
    payload, crc = raw[5:5 + n], struct.unpack(">I", raw[5 + n:])[0]
    if zlib.crc32(payload) != crc:
        return res("corrupted", "A header was found but the integrity check failed. The audio was probably modified after embedding.")
    try:
        text = payload.decode("utf-8")
    except UnicodeDecodeError:
        return res("corrupted", "Integrity check passed but the payload is not valid UTF-8.")
    return {"status": "ok", "found": True, "detail": "Header found and integrity check passed.", "message": text, "payload": payload}


def _dct_bits(a: Audio, p: Params, nbits: int) -> np.ndarray:
    nbits = min(nbits, (a.n // p.frame_size) * p.band_count)
    if nbits <= 0:
        return np.zeros(0, dtype=np.int64)
    C = _coeffs(a, p, nbits)
    fr, co = _positions(p, nbits)
    return np.round(C[fr, co] / p.delta).astype(np.int64) % 2


def metrics(orig: np.ndarray, mod: np.ndarray) -> dict:
    o, m = orig.astype(np.float64), mod.astype(np.float64)
    e = m - o
    noise, sig = float(np.sum(e ** 2)), float(np.sum(o ** 2))
    rmse = float(np.sqrt(np.mean(e ** 2)))
    return {"snrDb": None if noise == 0 or sig == 0 else 10 * np.log10(sig / noise), "rmse": rmse, "nrmse": rmse / 32768.0,
            "identical": noise == 0, "definitions": "SNR = 10*log10(sum(x^2)/sum((y-x)^2)) over all samples; RMSE in 16-bit sample units; NRMSE = RMSE/32768 (full scale)."}


def _ds(v, k=256):
    step = max(1, len(v) // k)
    return [float(x) for x in v[::step]]


def analyze(a: Audio, b: Audio) -> dict:
    if (a.rate, a.channels, a.n) != (b.rate, b.channels, b.n):
        raise AudioError("incompatible", f"Files must match in sample rate, channels and length (original {a.rate} Hz/{a.channels} ch/{a.n} samples, other {b.rate} Hz/{b.channels} ch/{b.n} samples). No alignment or resampling is applied.")
    x, y = a.samples[:, 0].astype(np.float64), b.samples[:, 0].astype(np.float64)
    m = max(1.0, float(np.max(np.abs(np.concatenate([x, y])))))
    edges = np.linspace(-m, m, 65)
    ho, hs = (np.histogram(v, edges)[0] / len(v) for v in (x, y))
    nper = min(2048, len(x))
    f, po = welch(x, a.rate, nperseg=nper)
    _, ps = welch(y, a.rate, nperseg=nper)
    do, ds = 10 * np.log10(po + 1e-12), 10 * np.log10(ps + 1e-12)
    k = max(1, len(x) // 300)
    env = lambda v: (v[: len(v) // k * k].reshape(-1, k).min(1), v[: len(v) // k * k].reshape(-1, k).max(1))
    (omin, omax), (smin, smax) = env(x), env(y)
    return {"samples": a.n, "sampleRate": a.rate, "durationSec": a.n / a.rate, "channels": a.channels, "analysedChannel": 0,
            "metrics": metrics(a.samples, b.samples),
            "histogram": {"edges": edges.tolist(), "original": ho.tolist(), "modified": hs.tolist()},
            "spectrum": {"freqHz": _ds(f), "originalDb": _ds(do), "modifiedDb": _ds(ds), "differenceDb": _ds(ds - do), "method": "Welch average, 2048-sample segments, channel 0"},
            "waveform": {"originalMin": omin.tolist(), "originalMax": omax.tolist(), "modifiedMin": smin.tolist(), "modifiedMax": smax.tolist()},
            "notImplemented": ["spectrogram", "DCT-coefficient distribution", "statistical detection test"]}


_lossy = None
def lossy_available() -> bool:
    global _lossy
    if _lossy is None:
        try:
            out = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=15).stdout if shutil.which("ffmpeg") else ""
            _lossy = "libmp3lame" in out
        except Exception:
            _lossy = False
    return _lossy


def health() -> dict:
    return {"ok": True, "name": "EchoVeil backend (academic prototype)", "methods": {"dct": "implemented", "dwt": "implemented", "mdct": "planned", "hybrid": "planned"},
            "transforms": {"noise": True, "gain": True, "resample": True, "crop": True, "lossy": lossy_available()},
            "limits": {"maxUploadBytes": MAX_BYTES, "maxSeconds": MAX_SECONDS, "minRate": MIN_RATE, "maxRate": MAX_RATE},
            "defaults": Params().json(), "dwtDefaults": DwtParams().json()}


def _fit(x, n, ch):
    x = np.clip(np.rint(x), -32768, 32767).astype(np.int16)
    return x.reshape(-1, ch)


def transform(a: Audio, kind: str, prm: dict) -> Audio:
    x = a.samples.astype(np.float64)
    num = lambda k, d, lo, hi: min(max(float(prm.get(k, d)), lo), hi)
    if kind == "noise":
        snr = num("snrDb", 30, 0, 80)
        p_sig = float(np.mean(x ** 2))
        if p_sig == 0:
            raise AudioError("silent_audio", "Cannot add noise at a target SNR to silent audio.")
        rng = np.random.default_rng(int(prm.get("seed", 0)))
        return Audio(_fit(x + rng.normal(0, np.sqrt(p_sig / 10 ** (snr / 10)), x.shape), a.n, a.channels), a.rate)
    if kind == "gain":
        return Audio(_fit(x * num("factor", 0.5, 0.05, 4), a.n, a.channels), a.rate)
    if kind == "resample":
        t = int(num("targetRate", 22050, 4000, MAX_RATE))
        z = resample_poly(resample_poly(x, t, a.rate, axis=0), a.rate, t, axis=0)
        z = z[: a.n] if len(z) >= a.n else np.vstack([z, np.zeros((a.n - len(z), a.channels))])
        return Audio(_fit(z, a.n, a.channels), a.rate)
    if kind == "crop":
        k = int(num("ms", 10, 1, 1e6) * a.rate / 1000)
        if k >= a.n:
            raise AudioError("bad_params", "Crop removes the whole file.")
        y = x[k:] if prm.get("where", "start") == "start" else x[: a.n - k]
        return Audio(_fit(y, len(y), a.channels), a.rate)
    if kind == "lossy":
        if not lossy_available():
            raise AudioError("transform_unavailable", "Lossy compression needs FFmpeg with libmp3lame on the backend machine; it was not found.")
        br = int(num("bitrateKbps", 128, 32, 320))
        with tempfile.TemporaryDirectory() as d:
            src, mp3, dst = (os.path.join(d, n) for n in ("a.wav", "a.mp3", "b.wav"))
            with open(src, "wb") as fh:
                fh.write(write_wav(a))
            for cmd in (["-i", src, "-codec:a", "libmp3lame", "-b:a", f"{br}k", mp3], ["-i", mp3, "-ar", str(a.rate), "-ac", str(a.channels), "-sample_fmt", "s16", dst]):
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *cmd], check=True, timeout=120)
            with open(dst, "rb") as fh:
                return read_wav(fh.read())
    raise AudioError("unknown_transform", f"Unknown transformation '{kind}'.")


LIMITS = {"noise": "Random noise (seeded, reproducible) at one SNR; other noise types or seeds may differ.",
          "gain": "A single gain factor; clipping can occur if the factor is above 1.",
          "resample": "Round trip to another rate and back (output keeps the original rate); one filter only.",
          "crop": "Removes samples from one end; frame alignment shifts unless the cut is a multiple of the frame size.",
          "lossy": "MP3 via FFmpeg at one bitrate; codec delay can shift alignment. Says nothing about other codecs."}


def attack(a: Audio, kind: str, prm: dict, p: Params, expected: str | None) -> dict:
    t = transform(a, kind, prm)
    r = extract(t, p)
    out = {"ran": True, "transform": kind, "params": prm, "extractionStatus": r["status"], "found": r["found"], "message": r["message"], "detail": r["detail"],
           "messageMatch": None if expected is None or not r["found"] else r["message"] == expected,
           "bitErrorRate": None, "quality": metrics(a.samples, t.samples) if t.n == a.n else None,
           "newLength": t.n, "sampleRate": t.rate, "limitations": LIMITS[kind], "transformedWavB64": base64.b64encode(write_wav(t)).decode()}
    if expected:
        fb = _bits(frame_message(expected.encode("utf-8")))
        got = extract_bits(t, p, len(fb))
        out["bitErrorRate"] = (int(np.sum(got != fb[: len(got)])) + len(fb) - len(got)) / len(fb)
    return out


# ---- method dispatch (DCT and DWT) -------------------------------------------------------------
SQ2 = np.sqrt(2.0)


def _haar_fwd(x: np.ndarray, level: int):
    a, ds = x, []
    for _ in range(level):
        e, o = a[0::2], a[1::2]
        ds.append((e - o) / SQ2)
        a = (e + o) / SQ2
    return a, ds


def _haar_inv(a: np.ndarray, ds: list) -> np.ndarray:
    for d in reversed(ds):
        out = np.empty(2 * len(a))
        out[0::2], out[1::2] = (a + d) / SQ2, (a - d) / SQ2
        a = out
    return a


def _dwt_usable(n: int, p: DwtParams) -> int:
    """Detail coefficients that lie fully inside the real signal (padding is never used)."""
    full = n // 2 ** p.level
    return (full + p.stride - 1) // p.stride


def capacity(a: Audio, p) -> dict:
    if isinstance(p, Params):
        return {**_dct_capacity(a, p), "unit": "frames"}
    coeffs = _dwt_usable(a.n, p)
    return {"frames": coeffs, "unit": "coefficients", "bits": coeffs, "bytes": coeffs // 8, "overheadBytes": OVERHEAD,
            "maxPayloadBytes": max(0, min(65535, coeffs // 8 - OVERHEAD)), "bitsPerSecond": coeffs / (a.n / a.rate), "embeddedChannel": 0}


def extract_bits(a: Audio, p, nbits: int) -> np.ndarray:
    if isinstance(p, Params):
        return _dct_bits(a, p, nbits)
    nbits = min(nbits, _dwt_usable(a.n, p))
    if nbits <= 0:
        return np.zeros(0, dtype=np.int64)
    m = 2 ** p.level
    x = np.pad(a.samples[:, 0].astype(np.float64), (0, (-a.n) % m), mode="edge")
    d = _haar_fwd(x, p.level)[1][p.level - 1]
    return np.round(d[np.arange(nbits) * p.stride] / p.delta).astype(np.int64) % 2


def _qim(v: np.ndarray, bits: np.ndarray) -> np.ndarray:
    q = np.round(v)
    wrong = (q.astype(np.int64) % 2) != bits
    return q + np.where(wrong, np.where(v >= q, 1, -1), 0)


def _dct_modify(a: Audio, bits: np.ndarray, p: Params) -> np.ndarray:
    C = _coeffs(a, p, len(bits))
    fr, co = _positions(p, len(bits))
    C[fr, co] = _qim(C[fr, co] / p.delta, bits) * p.delta
    y = a.samples[:, 0].astype(np.float64)
    y[: C.size] = idct(C, norm="ortho", axis=1).reshape(-1)
    return y


def _dwt_modify(a: Audio, bits: np.ndarray, p: DwtParams) -> np.ndarray:
    m = 2 ** p.level
    x = np.pad(a.samples[:, 0].astype(np.float64), (0, (-a.n) % m), mode="edge")  # pad to a multiple of 2**level
    approx, ds = _haar_fwd(x, p.level)
    d = ds[p.level - 1]
    idx = np.arange(len(bits)) * p.stride
    d[idx] = _qim(d[idx] / p.delta, bits) * p.delta
    return _haar_inv(approx, ds)[: a.n]  # drop the padding: same length as the input


def _modify(a: Audio, bits: np.ndarray, p) -> np.ndarray:
    return _dct_modify(a, bits, p) if isinstance(p, Params) else _dwt_modify(a, bits, p)
