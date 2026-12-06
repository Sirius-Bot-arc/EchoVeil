"""Optional decoding of common audio formats to the 16-bit PCM WAV the pipeline needs.

Uses FFmpeg/ffprobe when installed. Hardening: the container format is probed first and must be on a
short allow-list of plain audio containers (playlists, concat scripts and similar are refused), the
demuxer is then forced with -f, the input is a private temp file, and a timeout and duration cap apply.
Channels are never silently down-mixed: more than two channels is rejected by core.read_wav.
"""
from __future__ import annotations
import json, os, shutil, subprocess, tempfile
from . import core

# ffprobe format_name (first token) -> demuxer name passed to ffmpeg -f
ALLOWED = {"wav": "wav", "mp3": "mp3", "flac": "flac", "ogg": "ogg", "aiff": "aiff",
           "mov": "mov", "aac": "aac", "matroska": "matroska"}


def available() -> bool:
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def to_wav(data: bytes) -> tuple[bytes, str]:
    """Return (canonical 16-bit PCM WAV bytes, source container name)."""
    if len(data) > core.MAX_BYTES:
        raise core.AudioError("too_large", f"File is larger than {core.MAX_BYTES // 2**20} MB.")
    if not data:
        raise core.AudioError("invalid_audio", "The file is empty.")
    if not available():
        raise core.AudioError("decoder_unavailable", "Converting this format needs FFmpeg and ffprobe on the backend machine; they were not found. Provide a 16-bit PCM WAV instead.")
    with tempfile.TemporaryDirectory() as d:
        src, dst = os.path.join(d, "in.bin"), os.path.join(d, "out.wav")
        with open(src, "wb") as fh:
            fh.write(data)
        try:
            pr = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_entries", "format=format_name", "-i", src],
                                capture_output=True, text=True, timeout=30)
            fmt = (json.loads(pr.stdout or "{}").get("format", {}).get("format_name", "") or "").split(",")[0]
        except Exception:
            fmt = ""
        if fmt not in ALLOWED:
            raise core.AudioError("unsupported_format", "This does not look like a supported audio file (WAV, MP3, FLAC, OGG, AIFF, M4A/AAC, MKA/WebM).")
        try:
            subprocess.run(["ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-f", ALLOWED[fmt], "-i", src, "-vn", "-map", "0:a:0",
                            "-t", str(core.MAX_SECONDS + 1), "-c:a", "pcm_s16le", dst], check=True, capture_output=True, timeout=120)
            with open(dst, "rb") as fh:
                audio = core.read_wav(fh.read())
        except core.AudioError:
            raise
        except Exception:
            raise core.AudioError("decode_failed", "FFmpeg could not decode this file as audio.")
    return core.write_wav(audio), fmt
