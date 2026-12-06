# EchoVeil (academic research prototype)
Frontend: React + TypeScript + Vite + Tailwind. Backend: FastAPI (Python). They run in **two separate terminals**.
Not secure, not production-ready. Implemented methods: **DCT** and **DWT (Haar)**. MDCT and hybrid are planned.

## Windows PowerShell
Terminal 1 (backend, Python 3.10+):
```
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```
If activation is blocked: `Set-ExecutionPolicy -Scope Process Bypass`. Check http://127.0.0.1:8000/health and /docs.

Terminal 2 (frontend, Node 18+), project root:
```
npm install
npm run build
npm run dev
```
Open http://localhost:5173. Vite forwards `/api/*` to port 8000.

Tests (backend terminal, venv active): `pip install -r requirements-dev.txt` then `python -m pytest`, or `python -m unittest discover -s tests`. Route tests need fastapi and httpx and are skipped otherwise. Frontend logic tests (project root, Node 22.6 or newer, no extra packages): `npm test`.
Comparison script: `python compare.py` runs one synthetic file and message through both methods and prints capacity, SNR/RMSE and the outcome of each transformation. It describes one test condition only.
Optional MP3 test: install FFmpeg with libmp3lame on PATH.

## Methods (choose in Embed Studio and Message Recovery; API field `method` = `dct` | `dwt`, default `dct`)
Both: channel 0 only (other channels unchanged), one bit per selected coefficient by quantisation index modulation (move the coefficient to the nearest multiple of `delta` whose even/odd index equals the bit; extraction rounds and reads even/odd). Same frame: `EV | version | length(uint16) | UTF-8 payload | CRC32`. CRC32 detects accidental damage; it is not encryption or authentication. Embedding re-extracts the final rounded 16-bit output and refuses to return a file that fails.
- **DCT**: 1024-sample frames, orthonormal DCT-II, coefficients 40 to 47 per frame (8 bits per frame). Settings: `frameSize, bandStart, bandCount, delta` (default delta 60).
- **DWT**: Haar wavelet (own NumPy implementation, perfectly reversible), `level` levels (default 3). The signal is edge-padded to a multiple of 2^level, transformed, bits go into every `stride`-th detail coefficient of the last level (default stride 4, delta 40), the inverse transform is truncated back to the original length. Only coefficients fully inside the real signal count toward capacity. Settings: `wavelet` (only `haar`), `level` 1-6, `stride` 1-64, `delta`.
Recovery needs the **same method and the same settings**. DCT and DWT settings are separate and never mixed; an unknown method is an error, never a silent fallback.
Why results differ: they modify different representations (cosine frequency bins per frame vs wavelet detail bands), with different capacity and different sensitivity to noise, gain, resampling and cropping. Results depend on settings and audio.

## Capacity, quality, limits
Capacity = usable bits minus 9 bytes of framing. SNR = 10*log10(sum x^2 / sum (y-x)^2); RMSE in 16-bit units; NRMSE = RMSE/32768. 16-bit PCM WAV only, mono or stereo, 8 to 96 kHz, up to 120 s and 25 MB. Compression, resampling, noise, gain changes or cropping can destroy a message; robustness is measured per run, never assumed. No spectrogram, blind detector or listening test yet.

## API (multipart forms; errors are `{code,message}`, HTTP 422)
`GET /health`; `POST /audio/validate`, `/embed`, `/extract` (file, method, params, optional expectedMessage -> adds messageMatch and bitErrorRate); `/analyze` (original, modified, optional method and params -> runs the statistical test); `/analyze/window` (original, modified, startSample, nSamples); `/audio/convert` (file; needs FFmpeg + ffprobe; returns 16-bit WAV); `/attack` (file, kind, params, method, methodParams, expectedMessage). Older requests without `method` still mean DCT.

## Steganalysis Lab (graphs and statistical test)
Quantities (channel 0, 16-bit sample units): waveform = raw samples and stego minus original in a zoomable window (up to 8192 samples, fetched from `/analyze/window`), plus a per-chunk min/max/RMS of the difference; spectrum = Welch PSD (Hann, 2048 samples, 50% overlap) in dB re 1 sample^2/Hz at full resolution; **spectrum difference = 10*log10(stego PSD / original PSD)**, i.e. a power ratio in dB with 0 dB = equal power (never a subtraction labelled as linear power); bins where the original is digital silence are "not measured"; the change's own PSD is also shown; histogram = identical 64 bin edges, share of samples per bin, difference in percentage points, total variation distance.
Statistical test (needs method + settings, i.e. parameter-aware): paired one-sided Wilcoxon signed-rank test on the mean lattice distance |c/delta - round(c/delta)| of the embedded coefficients, per group of 8 coefficients (one DCT frame, or 8 DWT coefficients) so that paired observations are non-overlapping blocks. H0: no shift toward the QIM lattice; alpha 0.05. Report: statistic, p-value, groups, effect (median lattice distance). It shows a distributional difference at those coefficients, not a hidden message, and not practical detectability. Reproducible examples are in `backend/tests/test_steg.py` (fixed seeds, plus a same-power random-noise negative control).

## Audio Dataset & Experiment Tracker (`/labs/tracker`)
Add clips by category (ambient, pop, guitar, piano, speech), run DCT and DWT on the same cover and message through the existing endpoints, optionally apply the existing transformations, and compare. Settings modes: defaults, strength sweep, matched SNR (per clip, search each method's delta for a target whole-file SNR), custom. Storage: **only small JSON metadata and results are kept in the browser's localStorage** (no audio, no base64). After a refresh, history is intact; to run new experiments on an old clip, re-attach the file (checked against its SHA-256). Non-WAV files are decoded by the backend through FFmpeg if installed (recorded as converted). CSV export: UTF-8 with BOM, CRLF, one row per run and condition, empty cell = not measured, text cells starting with = + - @ get a leading apostrophe. Run status: `completed` = every step ran, `incomplete` = a later step failed or was cancelled, `failed` = embedding did not happen; none of these says whether the message was recovered (that is a separate column).
