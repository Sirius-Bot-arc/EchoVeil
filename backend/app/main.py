"""FastAPI server. Run from the backend folder: uvicorn app.main:app --port 8000"""
import base64, json
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from . import core, decode, steg

app = FastAPI(title="EchoVeil backend (academic prototype)")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"], allow_methods=["*"], allow_headers=["*"], expose_headers=["X-EchoVeil-Source-Format"])


@app.exception_handler(core.AudioError)
def audio_error(_, e: core.AudioError):
    return JSONResponse(status_code=422, content={"code": e.code, "message": e.message})


def load(f: UploadFile):
    data = f.file.read(core.MAX_BYTES + 1)
    return core.read_wav(data), len(data)


# "method" defaults to "dct", so requests written before DWT existed keep working unchanged.
@app.get("/health")
def health():
    return {**core.health(), "decode": {"ffmpeg": decode.available()}}


@app.post("/audio/validate")
def validate(file: UploadFile = File(...), params: str = Form(""), method: str = Form("dct")):
    p = core.parse_method(method, params)
    a, size = load(file)
    return {**core.meta(a, size, p), "method": method}


@app.post("/embed")
def embed(file: UploadFile = File(...), message: str = Form(...), method: str = Form("dct"), params: str = Form("")):
    p = core.parse_method(method, params)
    a, _ = load(file)
    stego, info = core.embed(a, message.encode("utf-8"), p)
    return {"method": method, "params": p.json(), "stegoWavB64": base64.b64encode(core.write_wav(stego)).decode(),
            "metrics": core.metrics(a.samples, stego.samples), "embedding": info, "sampleRate": a.rate, "channels": a.channels,
            "notes": "Channel 0 carries the message; any other channel is unchanged. Sample rate and length are not changed."}


@app.post("/extract")
def extract(file: UploadFile = File(...), method: str = Form("dct"), params: str = Form(""), expected_message: str = Form("", alias="expectedMessage")):
    p = core.parse_method(method, params)
    a, _ = load(file)
    r = core.extract(a, p)
    r.pop("payload")
    out = {**r, "method": method, "params": p.json()}
    if expected_message:  # optional: adds a match flag and the bit-error rate; absent field = response unchanged
        out["messageMatch"] = None if not r["found"] else r["message"] == expected_message
        out["bitErrorRate"] = steg.bit_error_rate(a, p, expected_message)
    return out


@app.post("/analyze")
def analyze(original: UploadFile = File(...), modified: UploadFile = File(...), method: str = Form(""), params: str = Form("")):
    # method/params are optional; without them the statistical test is reported as "not_run".
    p = core.parse_method(method, params) if method else None
    return steg.analyze_full(load(original)[0], load(modified)[0], p)


@app.post("/analyze/window")
def analyze_window(original: UploadFile = File(...), modified: UploadFile = File(...), startSample: int = Form(0), nSamples: int = Form(1024)):
    return steg.waveform_window(load(original)[0], load(modified)[0], startSample, nSamples)


@app.post("/audio/convert")
def convert(file: UploadFile = File(...)):
    data = file.file.read(core.MAX_BYTES + 1)
    wav, fmt = decode.to_wav(data)
    return Response(content=wav, media_type="audio/wav", headers={"X-EchoVeil-Source-Format": fmt})


@app.post("/attack")
def attack(file: UploadFile = File(...), kind: str = Form(...), params: str = Form(""), method: str = Form("dct"),
           dct_params: str = Form("", alias="dctParams"), method_params: str = Form("", alias="methodParams"),
           expected_message: str = Form("", alias="expectedMessage")):
    try:
        prm = json.loads(params) if params else {}
        assert isinstance(prm, dict)
    except Exception:
        raise core.AudioError("bad_params", "params must be a JSON object.")
    p = core.parse_method(method, method_params or dct_params)
    a, _ = load(file)
    return {**core.attack(a, kind, prm, p, expected_message or None), "method": method}
