"""Run the same synthetic audio and message through DCT and DWT with default settings.
One test condition only: it shows what happened here, not which method is better in general.
Usage (backend folder): python compare.py"""
from tests.test_core import tone
from app import core
from app.core import Params, DwtParams

a, msg = tone(seconds=10, rate=44100), "meet at dawn"
tests = [("noise", {"snrDb": 40}), ("noise", {"snrDb": 20}), ("gain", {"factor": 0.5}), ("resample", {"targetRate": 22050}), ("crop", {"ms": 10, "where": "start"})]
if core.lossy_available(): tests.append(("lossy", {"bitrateKbps": 128}))
print(f"synthetic 10 s mono 44.1 kHz tone+noise, message {msg!r}")
for name, p in (("DCT", Params()), ("DWT", DwtParams())):
    s, info = core.embed(a, msg.encode(), p)
    m = core.metrics(a.samples, s.samples); c = info["capacity"]
    print(f"\n{name} {p.json()}\n  capacity {c['bits']} bits ({c['maxPayloadBytes']} payload bytes)  SNR {m['snrDb']:.1f} dB  RMSE {m['rmse']:.2f}")
    for k, prm in tests:
        r = core.attack(s, k, prm, p, msg)
        print(f"  {k:9s}{str(prm):34s} -> {r['extractionStatus']:10s} BER {r['bitErrorRate']*100:5.1f}%")
