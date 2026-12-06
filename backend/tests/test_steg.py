import sys, os, io, json, subprocess, shutil, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import numpy as np
from app import core, steg, decode
from app.core import Audio, AudioError, Params, DwtParams
from tests.test_core import tone, wav_bytes

MSG = "meet at dawn · café ☕"


class GraphData(unittest.TestCase):
    def setUp(self):
        self.a = tone(); self.s, _ = core.embed(self.a, MSG.encode(), Params()); self.r = steg.analyze_full(self.a, self.s, Params())

    def test_existing_keys_preserved(self):
        r = core.analyze(self.a, self.s)
        for k in ("histogram", "spectrum", "waveform", "metrics"):
            self.assertIn(k, self.r)
        for k in ("originalMin", "originalMax", "modifiedMin", "modifiedMax"):
            self.assertEqual(self.r["waveform"][k], r["waveform"][k])
        self.assertEqual(self.r["histogram"]["edges"], r["histogram"]["edges"])
        self.assertEqual(self.r["metrics"], r["metrics"])
        self.assertNotIn("statistical detection test", self.r["notImplemented"])

    def test_json_safe(self):
        json.dumps(self.r, allow_nan=False)

    def test_histogram_shares_and_difference(self):
        h = self.r["histogram"]
        self.assertAlmostEqual(sum(h["original"]), 1.0); self.assertAlmostEqual(sum(h["modified"]), 1.0)
        self.assertTrue(np.allclose(np.array(h["modified"]) - np.array(h["original"]), h["difference"]))
        self.assertEqual(len(h["edges"]), 65)
        self.assertAlmostEqual(h["binWidth"], h["edges"][1] - h["edges"][0])
        self.assertAlmostEqual(h["totalVariationDistance"], 0.5 * sum(abs(v) for v in h["difference"]))

    def test_spectrum_ratio_is_db_of_power_ratio(self):
        x, y = self.a.samples[:, 0].astype(float), self.s.samples[:, 0].astype(float)
        f, po = steg.welch(x, self.a.rate, nperseg=2048); _, ps = steg.welch(y, self.a.rate, nperseg=2048)
        sp = self.r["spectrum"]
        self.assertTrue(np.allclose(sp["freqHz"], f))
        self.assertTrue(np.allclose(sp["differenceDb"], 10 * np.log10(ps / po), atol=1e-6))
        self.assertTrue(np.allclose(np.array(sp["modifiedDb"]) - np.array(sp["originalDb"]), sp["differenceDb"], atol=1e-6))
        self.assertIn("0 dB", sp["units"]["difference"])

    def test_error_spectrum_units_parseval(self):
        # a known residual: sinusoid of amplitude A has power A^2/2 (sample^2); PSD integrated over frequency recovers it.
        rate, n, A = 22050, 22050 * 4, 100.0
        t = np.arange(n) / rate
        x = (3000 * np.sin(2 * np.pi * 440 * t)).astype(np.int16)
        y = (x.astype(float) + A * np.sin(2 * np.pi * 3000 * t)).round().astype(np.int16)
        sp = steg.spectrum_detail(x.astype(float), y.astype(float), rate)
        psd = 10 ** (np.array(sp["errorDb"]) / 10); df = sp["freqHz"][1] - sp["freqHz"][0]
        self.assertAlmostEqual(psd.sum() * df / (A ** 2 / 2), 1.0, delta=0.03)
        band = [b for b in sp["summary"]["bands"] if b["loHz"] == 2000.0][0]
        self.assertGreater(band["errorOverOriginalDb"], 0)  # original has no energy near 3 kHz, the injected error dominates there

    def test_silent_bins_not_measured_not_zero(self):
        x = np.zeros(8192); y = np.zeros(8192); y[100] = 1.0
        sp = steg.spectrum_detail(x, y, 8000)
        self.assertTrue(all(v is None for v in sp["differenceDb"]))
        self.assertIsNone(sp["summary"]["medianRatioDb"])

    def test_window_matches_samples(self):
        w = steg.waveform_window(self.a, self.s, 5000, 256)
        i = slice(5000, 5256)
        self.assertEqual(w["original"], self.a.samples[i, 0].astype(float).tolist())
        self.assertEqual(w["modified"], self.s.samples[i, 0].astype(float).tolist())
        self.assertEqual(w["difference"], (self.s.samples[i, 0].astype(float) - self.a.samples[i, 0]).tolist())
        self.assertAlmostEqual(w["timeSec"][1] - w["timeSec"][0], 1 / self.a.rate)
        w2 = steg.waveform_window(self.a, self.s, 10 ** 9, 10 ** 9)   # clamped, never out of range
        self.assertEqual(w2["nSamples"], 8192); self.assertEqual(w2["startSample"], self.a.n - 8192)

    def test_difference_envelope(self):
        wf = self.r["waveform"]
        k = wf["chunkSamples"]; d = (self.s.samples[:, 0].astype(float) - self.a.samples[:, 0])
        c = d[: len(d) // k * k].reshape(-1, k)
        self.assertTrue(np.allclose(wf["diffMax"], c.max(1))); self.assertTrue(np.allclose(wf["diffMin"], c.min(1)))
        self.assertTrue(np.allclose(wf["diffRms"], np.sqrt((c ** 2).mean(1))))
        self.assertEqual(len(wf["timeSec"]), len(wf["originalMax"]))

    def test_default_window_is_where_changes_are(self):
        w = self.r["window"]; self.assertGreater(max(abs(v) for v in w["difference"]), 0)

    def test_incompatible_files_rejected(self):
        with self.assertRaises(AudioError) as c: steg.analyze_full(self.a, Audio(self.s.samples[:1000], self.s.rate))
        self.assertEqual(c.exception.code, "incompatible")


class StatTest(unittest.TestCase):
    def test_reproducible_known_result(self):
        # Fixed-seed audio (tone(seed=1)) and message: the result must be identical on every run.
        a = tone(seed=1); s, _ = core.embed(a, b"reproducible", Params())
        t1, t2 = steg.lattice_test(a, s, Params()), steg.lattice_test(a, s, Params())
        self.assertEqual(t1, t2)
        self.assertEqual((t1["status"], t1["groups"], t1["coefficientsPerGroup"]), ("ok", 21, 8))
        self.assertTrue(t1["significant"]); self.assertLess(t1["pValue"], 1e-5)
        self.assertGreater(t1["medianLatticeDistanceOriginal"], 0.15); self.assertLess(t1["medianLatticeDistanceStego"], 0.05)

    def test_both_methods_detect_their_own_embedding(self):
        a = tone()
        for p in (Params(), DwtParams()):
            s, _ = core.embed(a, b"hello hello hello", p)
            t = steg.lattice_test(a, s, p); self.assertEqual(t["status"], "ok"); self.assertLess(t["pValue"], 0.05)

    def test_negative_control_noise_of_same_power(self):
        # Same energy as the embedding change but random: no shift toward the lattice, so no significant result.
        a = tone(); p = Params(); s, _ = core.embed(a, b"hello hello hello", p)
        e = s.samples[:, 0].astype(float) - a.samples[:, 0]
        rng = np.random.default_rng(7)
        noisy = a.samples.copy().astype(float); noisy[:, 0] += rng.normal(0, e.std(), len(e))
        n = Audio(np.clip(np.rint(noisy), -32768, 32767).astype(np.int16), a.rate)
        # the control file still needs a header position source: use the real stego header length with the noisy audio's values
        nb = steg._framed_bits(s, p)
        vo, vn = steg.lattice_values(a, p, nb), steg.lattice_values(n, p, nb)
        g = 8; ng = len(vo) // g
        dist = lambda v: np.abs(v - np.rint(v))[: ng * g].reshape(ng, g).mean(1)
        d = dist(vo) - dist(vn)
        self.assertGreater(steg.stats.wilcoxon(d, alternative="greater").pvalue, 0.05)

    def test_no_header_or_wrong_settings_not_applicable(self):
        a = tone(); s, _ = core.embed(a, b"hello hello hello", Params())
        self.assertEqual(steg.lattice_test(a, a, Params())["status"], "not_applicable")
        self.assertEqual(steg.lattice_test(a, s, DwtParams())["status"], "not_applicable")

    def test_too_few_groups(self):
        a = tone(); s, _ = core.embed(a, b"x", Params())     # (1 + 9) bytes = 80 bits = 10 frames of 8 -> still >= 8
        self.assertEqual(steg.lattice_test(a, s, Params())["status"], "ok")
        p = Params(band_count=64); s2, _ = core.embed(a, b"x", p)  # 80 bits / 64 per group = 1 group
        self.assertEqual(steg.lattice_test(a, s2, p)["status"], "not_applicable")

    def test_not_run_without_settings(self):
        a = tone(); s, _ = core.embed(a, b"hi", Params())
        r = steg.analyze_full(a, s)
        self.assertEqual(r["statTest"]["status"], "not_run"); self.assertNotIn("pValue", r["statTest"])

    def test_hypotheses_and_limits_present(self):
        a = tone(); s, _ = core.embed(a, b"hello hello", Params()); t = steg.lattice_test(a, s, Params())
        for k in ("nullHypothesis", "alternativeHypothesis", "assumptions", "limitations", "alpha"): self.assertTrue(t[k])
        self.assertNotIn("undetectable", json.dumps(t).lower().replace("not a measure of how detectable", ""))


class BerAndEmbedding(unittest.TestCase):
    def test_ber_matches_attack_definition(self):
        a = tone(); p = Params(); s, _ = core.embed(a, b"survive?", p)
        self.assertEqual(steg.bit_error_rate(s, p, "survive?"), 0.0)
        t = core.transform(s, "noise", {"snrDb": 5})
        self.assertEqual(steg.bit_error_rate(t, p, "survive?"), core.attack(s, "noise", {"snrDb": 5}, p, "survive?")["bitErrorRate"])
        self.assertIsNone(steg.bit_error_rate(s, p, ""))

    def test_expected_error_energy_is_delta_squared_over_three(self):
        # QIM moves a coefficient by delta/sqrt(3) RMS when its position inside a cell is uniform (loud, noisy audio).
        rng = np.random.default_rng(11)
        a = Audio(rng.normal(0, 6000, (44100 * 4, 1)).astype(np.int16), 44100)
        for p in (Params(delta=100.0), DwtParams(delta=100.0, stride=1)):
            cap = core.capacity(a, p)["maxPayloadBytes"]
            s, info = core.embed(a, bytes(rng.integers(32, 120, cap).astype(np.uint8)), p)
            e = float(np.sum((s.samples.astype(float) - a.samples) ** 2)); pred = info["framedBits"] * p.delta ** 2 / 3
            self.assertAlmostEqual(e / pred, 1.0, delta=0.06)


class Decode(unittest.TestCase):
    @unittest.skipUnless(decode.available(), "FFmpeg/ffprobe not installed")
    def test_wav_24bit_converted_and_pipeline_runs(self):
        a = tone(seconds=2); src = core.write_wav(a)
        with __import__("tempfile").TemporaryDirectory() as d:
            i, o = os.path.join(d, "i.wav"), os.path.join(d, "o.wav")
            open(i, "wb").write(src)
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", i, "-c:a", "pcm_s24le", o], check=True)
            data = open(o, "rb").read()
        with self.assertRaises(AudioError): core.read_wav(data)           # the strict reader still refuses 24-bit
        wav, fmt = decode.to_wav(data)
        self.assertEqual(fmt, "wav"); b = core.read_wav(wav)
        self.assertEqual((b.rate, b.channels, b.n), (a.rate, 1, a.n))
        s, _ = core.embed(b, b"converted", Params()); self.assertEqual(core.extract(s, Params())["message"], "converted")

    @unittest.skipUnless(core.lossy_available(), "FFmpeg with libmp3lame not installed")
    def test_mp3_converted(self):
        a = tone(seconds=2)
        with __import__("tempfile").TemporaryDirectory() as d:
            i, o = os.path.join(d, "i.wav"), os.path.join(d, "o.mp3")
            open(i, "wb").write(core.write_wav(a))
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", i, "-b:a", "128k", o], check=True)
            wav, fmt = decode.to_wav(open(o, "rb").read())
        self.assertEqual(fmt, "mp3"); self.assertEqual(core.read_wav(wav).rate, a.rate)

    @unittest.skipUnless(decode.available(), "FFmpeg/ffprobe not installed")
    def test_non_audio_and_playlists_refused(self):
        for bad in (b"not audio at all", b"ffconcat version 1.0\nfile '/etc/passwd'\n", b"#EXTM3U\n#EXTINF:1,\n/etc/passwd\n", b""):
            with self.assertRaises(AudioError): decode.to_wav(bad)


class MethodologyMatchesCode(unittest.TestCase):
    """The Algorithms & Research page states these facts; this fails if the code stops agreeing with them."""
    def test_documented_defaults_and_capacity(self):
        p, q = Params(), DwtParams()
        self.assertEqual((p.frame_size, p.band_start, p.band_count, p.delta), (1024, 40, 8, 60.0))
        self.assertEqual((q.wavelet, q.level, q.stride, q.delta), ("haar", 3, 4, 40.0))
        fr, co = core._positions(p, 20); self.assertEqual((list(fr[:9]), list(co[:9])), ([0] * 8 + [1], list(range(40, 48)) + [40]))
        a = Audio(np.zeros((44100 * 10, 1), dtype=np.int16), 44100)
        self.assertAlmostEqual(core.capacity(a, p)["bitsPerSecond"], 44100 / 1024 * 8, delta=1)    # about 344 bits/s
        self.assertAlmostEqual(core.capacity(a, q)["bitsPerSecond"], 44100 / 32, delta=1)          # about 1378 bits/s
        self.assertEqual(core.OVERHEAD, 9)

    def test_dct_changes_only_documented_coefficients(self):
        a = tone(seconds=3); s, info = core.embed(a, b"only 40-47 change", Params())
        n = core.capacity(a, Params())["frames"]
        Co = core.dct(a.samples[: n * 1024, 0].astype(float).reshape(n, 1024), norm="ortho", axis=1)
        Cs = core.dct(s.samples[: n * 1024, 0].astype(float).reshape(n, 1024), norm="ortho", axis=1)
        d = np.abs(Cs - Co); used = -(-info["framedBits"] // 8)
        other = np.ones(1024, bool); other[40:48] = False
        self.assertLess(d[:, other].max(), 3.0)                  # only 16-bit rounding noise elsewhere
        self.assertGreater(d[:used, 40:48].max(), 10.0)          # the documented coefficients really move
        self.assertLess(d[used:, :].max(), 3.0)                  # frames after the message are unchanged
        self.assertTrue(np.array_equal(a.samples[n * 1024:], s.samples[n * 1024:]))   # trailing samples untouched

    def test_dwt_changes_only_the_last_level_detail_band(self):
        a = tone(seconds=3); p = DwtParams(); s, _ = core.embed(a, b"band three only", p)
        pad = lambda v: np.pad(v.samples[:, 0].astype(float), (0, (-v.n) % 8), mode="edge")
        (Ao, Do), (As, Ds) = core._haar_fwd(pad(a), 3), core._haar_fwd(pad(s), 3)
        self.assertLess(np.abs(As - Ao).max(), 3.0)              # approximation: rounding noise only
        self.assertLess(np.abs(Ds[0] - Do[0]).max(), 3.0); self.assertLess(np.abs(Ds[1] - Do[1]).max(), 3.0)
        d3 = np.abs(Ds[2] - Do[2]); self.assertGreater(d3.max(), 10.0)
        off = np.ones(len(d3), bool); off[::p.stride] = False
        self.assertLess(d3[off].max(), 3.0)                      # only every stride-th coefficient is modified


try:
    from fastapi.testclient import TestClient
    from app.main import app
    HAVE_API = True
except Exception:
    HAVE_API = False


@unittest.skipUnless(HAVE_API, "fastapi/httpx not installed in this environment (route tests NOT run)")
class Routes(unittest.TestCase):
    def setUp(self):
        self.c = TestClient(app); self.a = tone(); self.wav = core.write_wav(self.a)
        self.s, _ = core.embed(self.a, b"route stego", Params()); self.swav = core.write_wav(self.s)

    def f(self, name, data): return (name, data, "audio/wav")

    def test_analyze_with_and_without_method(self):
        files = {"original": self.f("o.wav", self.wav), "modified": self.f("s.wav", self.swav)}
        self.assertEqual(self.c.post("/analyze", files=files).json()["statTest"]["status"], "not_run")
        r = self.c.post("/analyze", files=files, data={"method": "dct", "params": ""}).json()
        self.assertEqual(r["statTest"]["status"], "ok"); self.assertIn("window", r)

    def test_analyze_window(self):
        r = self.c.post("/analyze/window", files={"original": self.f("o.wav", self.wav), "modified": self.f("s.wav", self.swav)}, data={"startSample": 100, "nSamples": 64}).json()
        self.assertEqual((r["startSample"], r["nSamples"], len(r["difference"])), (100, 64, 64))

    def test_extract_optional_expected_message(self):
        r = self.c.post("/extract", files={"file": self.f("s.wav", self.swav)}, data={"method": "dct", "expectedMessage": "route stego"}).json()
        self.assertEqual((r["messageMatch"], r["bitErrorRate"]), (True, 0.0))
        self.assertNotIn("messageMatch", self.c.post("/extract", files={"file": self.f("s.wav", self.swav)}, data={"method": "dct"}).json())

    def test_convert_rejects_garbage_and_health_reports_decoder(self):
        r = self.c.post("/audio/convert", files={"file": ("x.bin", b"garbage", "application/octet-stream")})
        self.assertEqual(r.status_code, 422)
        self.assertIn("ffmpeg", self.c.get("/health").json()["decode"])


if __name__ == "__main__":
    unittest.main()
