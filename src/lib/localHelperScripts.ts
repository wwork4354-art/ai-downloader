export const HELPER_PORT = 8765;
export const HELPER_BASE_URL = `http://127.0.0.1:${HELPER_PORT}`;

export function buildServerPy(): string {
  return `import os
import re
import shutil
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, jsonify, request, send_file
from flask_cors import CORS
import yt_dlp

app = Flask(__name__)
CORS(app)

PORT = ${HELPER_PORT}


def get_ffmpeg_path():
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and os.path.isfile(exe):
            return exe
    except Exception:
        pass
    return shutil.which("ffmpeg")


def sanitize_filename(name, default_name="Salman-Jatt-Media"):
    if not name:
        return default_name
    cleaned = re.sub(r'[<>:"/\\\\|?*\\x00-\\x1f]+', " ", str(name))
    cleaned = re.sub(r"\\s+", " ", cleaned).strip(" .")
    return (cleaned[:140] or default_name)


def parse_height(quality):
    q = str(quality or "1080p").lower()
    if "2160" in q or "4k" in q:
        return 2160
    if "1440" in q or "2k" in q:
        return 1440
    m = re.search(r"(1080|720|480|360|240|144)", q)
    return int(m.group(1)) if m else 1080


def is_valid_http_url(raw_url):
    try:
        parsed = urlparse(str(raw_url or "").strip())
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except Exception:
        return False


def cleanup_dir_later(folder, delay_sec=5.0):
    def _remove():
        time.sleep(delay_sec)
        shutil.rmtree(folder, ignore_errors=True)

    t = threading.Thread(target=_remove, daemon=True)
    t.start()


def find_output_file(folder):
    files = []
    for p in Path(folder).iterdir():
        if p.is_file() and not p.name.endswith((".part", ".ytdl", ".temp")):
            files.append(p)
    if not files:
        return None
    files.sort(key=lambda f: f.stat().st_size, reverse=True)
    return files[0]


@app.route("/health", methods=["GET"])
def health():
    ffmpeg_path = get_ffmpeg_path()
    return jsonify({
        "ok": True,
        "service": "salman-jatt-helper",
        "version": "2.0.0",
        "ffmpeg": bool(ffmpeg_path),
    })


@app.route("/download", methods=["GET"])
def download():
    url = (request.args.get("url") or "").strip()
    mode = (request.args.get("mode") or "video").strip().lower()
    quality = (request.args.get("quality") or "1080p").strip().lower()
    custom_title = (request.args.get("title") or "").strip()

    if not is_valid_http_url(url):
        return jsonify({"ok": False, "error": "Invalid http/https URL"}), 400

    ffmpeg_path = get_ffmpeg_path()
    tmpdir = tempfile.mkdtemp(prefix="sj_dl_")
    outtmpl = os.path.join(tmpdir, "%(title).120s.%(ext)s")

    ydl_opts = {
        "outtmpl": outtmpl,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "retries": 3,
        "fragment_retries": 3,
        "socket_timeout": 20,
    }

    if ffmpeg_path:
        ydl_opts["ffmpeg_location"] = ffmpeg_path

    if mode == "audio":
        bitrate = "128" if "128" in quality else "320"
        if ffmpeg_path:
            ydl_opts["format"] = "bestaudio/best"
            ydl_opts["postprocessors"] = [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": bitrate,
                }
            ]
        else:
            ydl_opts["format"] = "bestaudio[ext=m4a]/bestaudio/best"
    else:
        height = parse_height(quality)
        if ffmpeg_path:
            ydl_opts["format"] = f"bestvideo[height<={height}]+bestaudio/best[height<={height}]/best"
            ydl_opts["merge_output_format"] = "mp4"
        else:
            ydl_opts["format"] = f"best[height<={height}][ext=mp4]/best[ext=mp4]/best"

    try:
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(url, download=True)
        except Exception:
            # Resilient fallback: single-file progressive MP4 / best audio without strict selectors
            fallback_opts = {
                "outtmpl": outtmpl,
                "noplaylist": True,
                "quiet": True,
                "no_warnings": True,
                "retries": 3,
                "socket_timeout": 20,
                "format": "bestaudio/best" if mode == "audio" else "best[ext=mp4]/best",
            }
            if ffmpeg_path:
                fallback_opts["ffmpeg_location"] = ffmpeg_path
                if mode != "audio":
                    fallback_opts["merge_output_format"] = "mp4"
            with yt_dlp.YoutubeDL(fallback_opts) as ydl:
                info = ydl.extract_info(url, download=True)

        output_file = find_output_file(tmpdir)
        if not output_file or output_file.stat().st_size == 0:
            cleanup_dir_later(tmpdir, 0.2)
            return jsonify({"ok": False, "error": "No media file was produced"}), 502

        ext = output_file.suffix.lstrip(".").lower() or ("mp3" if mode == "audio" else "mp4")
        raw_title = custom_title or (info.get("title") if isinstance(info, dict) else "") or output_file.stem
        safe_base = sanitize_filename(raw_title, "Salman-Jatt-Media")
        safe_download_name = f"{safe_base}.{ext}"

        mime_map = {
            "mp4": "video/mp4",
            "mkv": "video/x-matroska",
            "webm": "video/webm",
            "mp3": "audio/mpeg",
            "m4a": "audio/mp4",
            "wav": "audio/wav",
        }
        mimetype = mime_map.get(ext, "application/octet-stream")

        response = send_file(
            str(output_file),
            mimetype=mimetype,
            as_attachment=True,
            download_name=safe_download_name,
            conditional=False,
        )
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.call_on_close(lambda: cleanup_dir_later(tmpdir, 2.0))
        return response
    except Exception as exc:
        cleanup_dir_later(tmpdir, 0.2)
        return jsonify({"ok": False, "error": str(exc)}), 500


if __name__ == "__main__":
    print("=" * 56)
    print(f"  Salman Jatt (SJ) Silent IDM Helper v2.0.0")
    print(f"  Listening on http://127.0.0.1:{PORT}")
    print(f"  FFmpeg ready: {'YES' if get_ffmpeg_path() else 'NO (using progressive MP4 fallback)'}")
    print("  Keep this window open while downloading from Chrome.")
    print("=" * 56)
    app.run(host="127.0.0.1", port=PORT, threaded=True)
`;
}

export function buildStartHelperBat(): string {
  return [
    '@echo off',
    'setlocal',
    'title Salman Jatt (SJ) — Silent IDM Helper (127.0.0.1:8765)',
    'cd /d "%~dp0"',
    'echo ======================================================',
    'echo   Salman Jatt (SJ) Silent IDM Helper v2.0.0',
    'echo   Direct background Chrome downloads (no extra tabs)',
    'echo ======================================================',
    'echo.',
    'set "PY_CMD="',
    'where python >nul 2>nul && set "PY_CMD=python"',
    'if "%PY_CMD%"=="" (where py >nul 2>nul && set "PY_CMD=py -3")',
    'if "%PY_CMD%"=="" (',
    '  echo [ERROR] Python 3 is not installed. Please install Python from https://www.python.org/downloads/',
    '  pause',
    '  exit /b 1',
    ')',
    'echo [1/2] Installing/updating yt-dlp, flask, flask-cors, imageio-ffmpeg...',
    '%PY_CMD% -m pip install -U yt-dlp flask flask-cors imageio-ffmpeg',
    'echo.',
    'echo [2/2] Starting Silent Helper on http://127.0.0.1:8765 ...',
    'echo Keep this window minimized while using YouTube or social sites.',
    'echo.',
    '%PY_CMD% server.py',
    'pause',
    '',
  ].join('\r\n');
}

export function buildStartHelperSh(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "======================================================"
echo "  Salman Jatt (SJ) Silent IDM Helper v2.0.0"
echo "  Direct background Chrome downloads (no extra tabs)"
echo "======================================================"

python3 -m pip install -U yt-dlp flask flask-cors imageio-ffmpeg
python3 server.py
`;
}
