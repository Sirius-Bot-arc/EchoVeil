import sys, os, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import numpy as np
from scipy.io import wavfile
import io
from app import core
from app.core import Audio, AudioError, Params, DwtParams


def tone(seconds=5, rate=22050, ch=1, seed=1):
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * rate)) / rate
    x = 6000 * np.sin(2 * np.pi * 220 * t) + 3000 * np.sin(2 * np.pi * 1330 * t) + rng.normal(0, 400, t.shape)
    x = np.stack([x] * ch, axis=1) if ch > 1 else x.reshape(-1, 1)
    return Audio(x.astype(np.int16), rate)


def wav_bytes(arr, rate=22050):
    b = io.BytesIO(); wavfile.write(b, rate, arr); return b.getvalue()


class Pipeline(unittest.TestCase):
    p = Params()

    def test_roundtrip_mono_unicode(self):
        a = tone(); msg = "meet at dawn · café ☕"
        s, info = core.embed(a, msg.encode(), self.p)
        r = core.extract(core.read_wav(core.write_wav(s)), self.p)
        self.assertEqual((r["status"], r["message"]), ("ok", msg))
        self.assertEqual(s.rate, a.rate); self.assertEqual(s.n, a.n)

    def test_stereo_second_channel_untouched(self):
        a = tone(ch=2); s, info = core.embed(a, b"hello", self.p)
        self.assertTrue(np.array_equal(a.samples[:, 1], s.samples[:, 1]))
        self.assertEqual(info["untouchedChannels"], [1])
        self.assertEqual(core.extract(s, self.p)["message"], "hello")

    def test_capacity_rejected_and_reported(self):
        a = tone(seconds=1); cap = core.capacity(a, self.p)
        with self.assertRaises(AudioError) as c: core.embed(a, b"x" * (cap["maxPayloadBytes"] + 1), self.p)
        self.assertEqual(c.exception.code, "capacity_exceeded")
        core.embed(a, b"x" * cap["maxPayloadBytes"], self.p)  # exactly fits

    def test_empty_message_and_unmodified_audio(self):
        with self.assertRaises(AudioError): core.embed(tone(), b"", self.p)
        self.assertEqual(core.extract(tone(), self.p)["status"], "no_payload")

    def test_wrong_parameters_do_not_fabricate_text(self):
        s, _ = core.embed(tone(), b"secret", self.p)
        r = core.extract(s, Params(delta=97.0))
        self.assertNotEqual(r["status"], "ok"); self.assertIsNone(r["message"])

    def test_truncation_detected(self):
        s, _ = core.embed(tone(), b"a longer message to hold", self.p)
        short = Audio(s.samples[: 1024 * 8], s.rate)  # header present, body cut
        self.assertEqual(core.extract(short, self.p)["status"], "truncated")

    def test_integrity_check_catches_damage(self):
        s, _ = core.embed(tone(), b"integrity", self.p)
        t = core.transform(s, "noise", {"snrDb": 0})
        r = core.extract(t, self.p)
        self.assertNotEqual(r["status"], "ok"); self.assertIsNone(r["message"])

    def test_invalid_audio(self):
        for bad in (b"not a wav", wav_bytes(np.zeros(100, dtype=np.uint8)), wav_bytes(np.zeros((100, 3), dtype=np.int16)), wav_bytes(np.zeros(100, dtype=np.int16), 4000)):
            with self.assertRaises(AudioError): core.read_wav(bad)

    def test_metrics(self):
        a = tone(); s, _ = core.embed(a, b"hi", self.p)
        m = core.metrics(a.samples, s.samples)
        self.assertGreater(m["snrDb"], 20); self.assertGreater(m["rmse"], 0)
        self.assertTrue(core.metrics(a.samples, a.samples)["identical"])
        self.assertIsNone(core.metrics(a.samples, a.samples)["snrDb"])

    def test_analyze_validates_and_returns_data(self):
        a = tone(); s, _ = core.embed(a, b"hi", self.p)
        r = core.analyze(a, s)
        self.assertEqual(len(r["histogram"]["original"]), 64); self.assertGreater(len(r["spectrum"]["freqHz"]), 10)
        with self.assertRaises(AudioError) as c: core.analyze(a, Audio(s.samples[:1000], s.rate))
        self.assertEqual(c.exception.code, "incompatible")


class Attacks(unittest.TestCase):
    p = Params()

    def setUp(self):
        self.a = tone(); self.s, _ = core.embed(self.a, b"survive?", self.p)

    def test_unit_gain_and_light_noise_recover(self):
        self.assertEqual(core.attack(self.s, "gain", {"factor": 1.0}, self.p, "survive?")["extractionStatus"], "ok")
        r = core.attack(self.s, "noise", {"snrDb": 60}, self.p, "survive?")
        self.assertEqual((r["extractionStatus"], r["bitErrorRate"]), ("ok", 0.0))

    def test_heavy_noise_fails_with_bit_errors(self):
        r = core.attack(self.s, "noise", {"snrDb": 0}, self.p, "survive?")
        self.assertNotEqual(r["extractionStatus"], "ok"); self.assertGreater(r["bitErrorRate"], 0)

    def test_misaligned_crop_fails_and_length_changes(self):
        r = core.attack(self.s, "crop", {"ms": 10, "where": "start"}, self.p, "survive?")
        self.assertNotEqual(r["extractionStatus"], "ok"); self.assertLess(r["newLength"], self.s.n); self.assertIsNone(r["quality"])

    def test_resample_runs_and_keeps_rate(self):
        r = core.attack(self.s, "resample", {"targetRate": 16000}, self.p, "survive?")
        self.assertTrue(r["ran"]); self.assertEqual(r["sampleRate"], self.s.rate)  # outcome itself is measured, not asserted

    def test_lossy_only_when_ffmpeg_available(self):
        if core.lossy_available():
            self.assertTrue(core.attack(self.s, "lossy", {"bitrateKbps": 128}, self.p, "survive?")["ran"])
        else:
            with self.assertRaises(AudioError): core.transform(self.s, "lossy", {})

    def test_unknown_transform(self):
        with self.assertRaises(AudioError): core.transform(self.s, "magic", {})


class DwtPipeline(unittest.TestCase):
    p = DwtParams()

    def test_roundtrip_unicode_and_format(self):
        a = tone(); msg = "meet at dawn · café ☕"
        s, info = core.embed(a, msg.encode(), self.p)
        s2 = core.read_wav(core.write_wav(s))  # valid 16-bit WAV again
        self.assertEqual(s2.samples.dtype, np.int16)
        self.assertEqual((s2.rate, s2.channels, s2.n), (a.rate, a.channels, a.n))
        r = core.extract(s2, self.p)
        self.assertEqual((r["status"], r["message"]), ("ok", msg))

    def test_really_dwt_not_dct(self):
        a = tone(); s, _ = core.embed(a, b"hello", self.p)
        self.assertNotEqual(core.extract(s, Params())["status"], "ok")      # DCT settings cannot read DWT audio
        d, _ = core.embed(a, b"hello", Params())
        self.assertNotEqual(core.extract(d, self.p)["status"], "ok")        # and vice versa
        self.assertFalse(np.array_equal(s.samples, d.samples))
        for wrong in (DwtParams(level=2), DwtParams(stride=3), DwtParams(delta=50.0)):
            r = core.extract(s, wrong); self.assertNotEqual(r["status"], "ok"); self.assertIsNone(r["message"])

    def test_empty_and_capacity(self):
        with self.assertRaises(AudioError): core.embed(tone(), b"", self.p)
        a = tone(seconds=1); cap = core.capacity(a, self.p)
        self.assertEqual(cap["unit"], "coefficients")
        with self.assertRaises(AudioError) as c: core.embed(a, b"x" * (cap["maxPayloadBytes"] + 1), self.p)
        self.assertEqual(c.exception.code, "capacity_exceeded")
        s, _ = core.embed(a, b"x" * cap["maxPayloadBytes"], self.p)  # advertised capacity is usable
        self.assertEqual(core.extract(s, self.p)["status"], "ok")

    def test_corruption_and_truncation(self):
        s, _ = core.embed(tone(), b"integrity", self.p)
        r = core.extract(core.transform(s, "noise", {"snrDb": 0}), self.p)
        self.assertNotEqual(r["status"], "ok"); self.assertIsNone(r["message"])
        s, _ = core.embed(tone(), b"a longer message to hold", self.p)
        self.assertEqual(core.extract(Audio(s.samples[:3000], s.rate), self.p)["status"], "truncated")
        self.assertEqual(core.extract(tone(), self.p)["status"], "no_payload")

    def test_short_audio_and_invalid_params(self):
        short = tone(seconds=0.01)
        self.assertEqual(core.extract(short, self.p)["status"], "no_payload")
        with self.assertRaises(AudioError): core.embed(short, b"hi", self.p)
        for bad in ('{"level":0}', '{"level":7}', '{"stride":0}', '{"delta":1}', '{"wavelet":"db4"}', 'nope'):
            with self.assertRaises(AudioError) as c: DwtParams.parse(bad)
            self.assertEqual(c.exception.code, "bad_params")

    def test_stereo_second_channel_untouched(self):
        a = tone(ch=2); s, info = core.embed(a, b"hello", self.p)
        self.assertTrue(np.array_equal(a.samples[:, 1], s.samples[:, 1])); self.assertEqual(info["untouchedChannels"], [1])
        self.assertEqual(core.extract(s, self.p)["message"], "hello")

    def test_odd_lengths_keep_sample_count(self):
        for n in (22051, 22053, 22057, 22063, 1001):
            x = tone(); a = Audio(x.samples[:n], x.rate)
            for lv in (1, 3, 6):
                p = DwtParams(level=lv)
                if core.capacity(a, p)["maxPayloadBytes"] < 3: continue
                s, _ = core.embed(a, b"odd", p)
                self.assertEqual(s.n, n); self.assertEqual(core.extract(s, p)["message"], "odd")

    def test_haar_perfect_reconstruction(self):
        x = np.random.default_rng(3).normal(0, 1000, 1024)
        a, ds = core._haar_fwd(x, 4)
        self.assertTrue(np.allclose(core._haar_inv(a, ds), x))

    def test_clipping_safe(self):
        loud = Audio((np.sign(np.sin(np.arange(22050) / 5.0)) * 32767).astype(np.int16).reshape(-1, 1), 22050)
        try:
            s, _ = core.embed(loud, b"x", self.p); self.assertEqual(core.extract(s, self.p)["message"], "x")
        except AudioError as e:
            self.assertEqual(e.code, "embed_verify_failed")  # refused rather than returning a broken file

    def test_metrics_analysis_and_attacks(self):
        a = tone(); s, _ = core.embed(a, b"hi", self.p)
        self.assertGreater(core.metrics(a.samples, s.samples)["snrDb"], 20)
        self.assertEqual(len(core.analyze(a, s)["histogram"]["modified"]), 64)
        self.assertEqual(core.attack(s, "gain", {"factor": 1.0}, self.p, "hi")["extractionStatus"], "ok")
        self.assertEqual(core.attack(s, "noise", {"snrDb": 0}, self.p, "hi")["extractionStatus"] == "ok", False)


class MethodSelection(unittest.TestCase):
    def test_parse_method(self):
        self.assertIsInstance(core.parse_method("dct", ""), Params)
        self.assertIsInstance(core.parse_method("dwt", ""), DwtParams)
        self.assertEqual(core.parse_method("dct", '{"delta": 90}').delta, 90)
        with self.assertRaises(AudioError) as c: core.parse_method("mdct", "")
        self.assertEqual(c.exception.code, "method_not_implemented")
        for bad in ("", "DWT2", "rot13"):
            with self.assertRaises(AudioError) as c: core.parse_method(bad, "")
            self.assertEqual(c.exception.code, "unknown_method")

    def test_settings_not_mixed(self):
        self.assertEqual(core.parse_method("dwt", '{"level": 2, "delta": 55}').json(), {"method": "dwt", "wavelet": "haar", "level": 2, "stride": 4, "delta": 55.0})
        self.assertNotIn("level", core.parse_method("dct", '{"level": 2}').json())

    def test_health_lists_both(self):
        h = core.health(); self.assertEqual((h["methods"]["dct"], h["methods"]["dwt"]), ("implemented", "implemented"))
        self.assertEqual(h["methods"]["mdct"], "planned")


class Dispatch(unittest.TestCase):
    """Proves each method runs its own code and never the other's."""
    def test_dwt_never_calls_dct_code(self):
        from unittest import mock
        a = tone(); p = DwtParams()
        boom = mock.Mock(side_effect=AssertionError("DCT code was called for DWT"))
        with mock.patch.object(core, "_dct_modify", boom), mock.patch.object(core, "_dct_bits", boom), mock.patch.object(core, "_dct_capacity", boom):
            s, _ = core.embed(a, b"dwt only", p)
            self.assertEqual(core.extract(s, p)["message"], "dwt only")
        boom.assert_not_called()

    def test_dct_never_calls_dwt_code(self):
        from unittest import mock
        a = tone(); p = Params()
        boom = mock.Mock(side_effect=AssertionError("DWT code was called for DCT"))
        with mock.patch.object(core, "_dwt_modify", boom), mock.patch.object(core, "_haar_fwd", boom):
            s, _ = core.embed(a, b"dct only", p)
            self.assertEqual(core.extract(s, p)["message"], "dct only")
        boom.assert_not_called()

    def test_dwt_calls_its_own_code(self):
        from unittest import mock
        with mock.patch.object(core, "_dwt_modify", wraps=core._dwt_modify) as m, mock.patch.object(core, "_haar_fwd", wraps=core._haar_fwd) as f:
            s, _ = core.embed(tone(), b"x", DwtParams()); core.extract(s, DwtParams())
        self.assertTrue(m.called and f.called)

    @unittest.skipUnless(__import__("importlib").util.find_spec("pywt"), "PyWavelets not installed (optional cross-check)")
    def test_haar_matches_pywavelets(self):
        import pywt
        x = np.random.default_rng(5).normal(0, 1000, 4096)
        a, ds = core._haar_fwd(x, 3)
        ref = pywt.wavedec(x, "haar", level=3, mode="periodization")
        self.assertTrue(np.allclose(a, ref[0]) and np.allclose(ds[2], ref[1]) and np.allclose(ds[0], ref[3]))


try:
    from fastapi.testclient import TestClient
    from app.main import app
    HAVE_API = True
except Exception:
    HAVE_API = False


@unittest.skipUnless(HAVE_API, "fastapi/httpx not installed in this environment")
class Routes(unittest.TestCase):
    def setUp(self):
        self.c = TestClient(app); self.wav = core.write_wav(tone())

    def post(self, path, **data):
        return self.c.post(path, files={"file": ("a.wav", self.wav, "audio/wav")}, data=data)

    def test_embed_extract_each_method_and_default(self):
        import base64
        for method in ("dct", "dwt"):
            r = self.post("/embed", message="route test", method=method).json()
            self.assertEqual(r["method"], method)
            stego = base64.b64decode(r["stegoWavB64"])
            e = self.c.post("/extract", files={"file": ("s.wav", stego, "audio/wav")}, data={"method": method}).json()
            self.assertEqual(e["message"], "route test")
            other = "dwt" if method == "dct" else "dct"
            self.assertNotEqual(self.c.post("/extract", files={"file": ("s.wav", stego, "audio/wav")}, data={"method": other}).json()["status"], "ok")
        self.assertEqual(self.post("/embed", message="x").json()["method"], "dct")  # backward compatible default

    def test_invalid_method_is_an_error(self):
        r = self.post("/embed", message="x", method="rot13")
        self.assertEqual((r.status_code, r.json()["code"]), (422, "unknown_method"))


if __name__ == "__main__":
    unittest.main()
