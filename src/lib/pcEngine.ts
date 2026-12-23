import type { FormatOption, MediaCategory, PlatformId, ProbeResult } from '../types';
import { fetchWithTimeout, safeReadJson } from './http';

export const PC_ENGINE_URL = 'http://127.0.0.1:8765';

export interface PcEngineStatus {
  online: boolean;
  version?: string;
  ytdlpVersion?: string | null;
  ffmpegAvailable?: boolean;
  checkedAt: number;
}

const QUALITY_VIDEO_ORDER: Array<{
  id: string;
  height: number;
  label: string;
  shortLabel: string;
}> = [
  { id: '2160p', height: 2160, label: '4K (2160p MP4)', shortLabel: '4K MP4' },
  { id: '1080p', height: 1080, label: 'Full HD (1080p MP4)', shortLabel: '1080p MP4' },
  { id: '720p', height: 720, label: 'HD (720p MP4)', shortLabel: '720p MP4' },
  { id: '480p', height: 480, label: 'Standard (480p MP4)', shortLabel: '480p MP4' },
  { id: '360p', height: 360, label: 'Data Saver (360p MP4)', shortLabel: '360p MP4' },
  { id: '240p', height: 240, label: 'Low (240p MP4)', shortLabel: '240p MP4' },
  { id: '144p', height: 144, label: '144p MP4', shortLabel: '144p MP4' },
];

export function isPcEngineStreamUrl(url?: string | null): boolean {
  if (!url) return false;
  return url.startsWith(`${PC_ENGINE_URL}/`);
}

export function buildPcEngineStreamUrl(targetUrl: string, quality: string, title?: string): string {
  const encodedUrl = encodeURIComponent(targetUrl);
  const encodedQuality = encodeURIComponent(quality || '720p');
  const encodedTitle = encodeURIComponent(safeFilename(title || 'salman-jatt-media'));
  return `${PC_ENGINE_URL}/stream?url=${encodedUrl}&quality=${encodedQuality}&title=${encodedTitle}`;
}

function detectPlatform(url: string): { id: PlatformId; name: string } {
  const lower = url.toLowerCase();
  if (/(youtube\.com|youtu\.be)/.test(lower)) return { id: 'youtube', name: 'YouTube' };
  if (/instagram\.com/.test(lower)) return { id: 'instagram', name: 'Instagram' };
  if (/(facebook\.com|fb\.watch|fb\.com)/.test(lower)) return { id: 'facebook', name: 'Facebook' };
  if (/snapchat\.com/.test(lower)) return { id: 'snapchat', name: 'Snapchat' };
  if (/(tiktok\.com|vm\.tiktok)/.test(lower)) return { id: 'tiktok', name: 'TikTok' };
  if (/(reddit\.com|redd\.it)/.test(lower)) return { id: 'reddit', name: 'Reddit' };
  if (/(twitter\.com|x\.com)/.test(lower)) return { id: 'twitter', name: 'X / Twitter' };
  if (/linkedin\.com/.test(lower)) return { id: 'linkedin', name: 'LinkedIn' };
  return { id: 'direct', name: 'Web Video' };
}

function safeFilename(name: string): string {
  const cleaned = (name || 'salman-jatt-media')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'salman-jatt-media').slice(0, 120);
}

export async function checkPcEngine(timeoutMs = 1500): Promise<PcEngineStatus> {
  const now = Date.now();
  try {
    const res = await fetchWithTimeout(
      `${PC_ENGINE_URL}/health`,
      { method: 'GET', cache: 'no-store' },
      timeoutMs
    );
    const parsed = await safeReadJson<{
      ok?: boolean;
      status?: string;
      engine?: string;
      version?: string;
      ytdlpVersion?: string | null;
      ffmpegAvailable?: boolean;
    }>(res);
    if (res.ok && parsed.isJson && parsed.data && (parsed.data.ok || parsed.data.status === 'ok')) {
      return {
        online: true,
        version: parsed.data.version,
        ytdlpVersion: parsed.data.ytdlpVersion ?? null,
        ffmpegAvailable: Boolean(parsed.data.ffmpegAvailable),
        checkedAt: now,
      };
    }
  } catch {
    // PC Local Engine not running
  }
  return { online: false, checkedAt: now };
}

interface PcEngineProbePayload {
  ok?: boolean;
  url?: string;
  platform?: PlatformId;
  platformName?: string;
  title?: string;
  author?: string;
  durationSec?: number | null;
  thumbnailUrl?: string | null;
  category?: MediaCategory;
  formats?: FormatOption[];
  ytdlpVersion?: string | null;
  ffmpegAvailable?: boolean;
  error?: string;
}

export async function probeViaPcEngine(
  targetUrl: string,
  timeoutMs = 30000
): Promise<ProbeResult | null> {
  const res = await fetchWithTimeout(
    `${PC_ENGINE_URL}/probe`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl }),
    },
    timeoutMs
  );
  const parsed = await safeReadJson<PcEngineProbePayload>(res);
  if (!parsed.isJson || !parsed.data || !res.ok || parsed.data.ok === false) {
    const reason =
      parsed.data?.error ||
      `PC Local Engine returned HTTP ${res.status} while inspecting this URL.`;
    throw new Error(reason);
  }

  const data = parsed.data;
  const fallbackMeta = detectPlatform(targetUrl);
  const title = (data.title || 'Untitled Media').trim();
  const baseName = safeFilename(title);
  const encodedUrl = encodeURIComponent(targetUrl);
  const encodedTitle = encodeURIComponent(baseName);

  const serverFormats = Array.isArray(data.formats) ? data.formats : [];
  const hasServerFormats = serverFormats.length > 0;

  let formats: FormatOption[];
  if (hasServerFormats) {
    formats = serverFormats.map((f) => ({
      ...f,
      // Always route video & audio streams exclusively through PC Local Engine (never raw googlevideo.com)
      sourceUrl:
        f.category === 'image'
          ? f.sourceUrl || data.thumbnailUrl || undefined
          : buildPcEngineStreamUrl(targetUrl, f.id, baseName),
    }));
  } else {
    formats = [
      ...QUALITY_VIDEO_ORDER.map((q) => ({
        id: q.id,
        label: q.label,
        shortLabel: q.shortLabel,
        category: 'video' as MediaCategory,
        container: 'mp4',
        resolution: `${q.height}p`,
        directMatch: true,
        sourceUrl: `${PC_ENGINE_URL}/stream?url=${encodedUrl}&quality=${q.id}&title=${encodedTitle}`,
      })),
      {
        id: 'audio_320',
        label: 'High Audio (320kbps MP3)',
        shortLabel: 'MP3 320k',
        category: 'audio',
        container: data.ffmpegAvailable ? 'mp3' : 'm4a',
        bitrate: '320 kbps',
        directMatch: true,
        sourceUrl: `${PC_ENGINE_URL}/stream?url=${encodedUrl}&quality=audio_320&title=${encodedTitle}`,
      },
      {
        id: 'audio_128',
        label: 'Standard Audio (128kbps MP3)',
        shortLabel: 'MP3 128k',
        category: 'audio',
        container: data.ffmpegAvailable ? 'mp3' : 'm4a',
        bitrate: '128 kbps',
        directMatch: true,
        sourceUrl: `${PC_ENGINE_URL}/stream?url=${encodedUrl}&quality=audio_128&title=${encodedTitle}`,
      },
      ...(data.thumbnailUrl
        ? [
            {
              id: 'image_orig',
              label: 'HD Thumbnail (JPG)',
              shortLabel: 'HD JPG',
              category: 'image' as MediaCategory,
              container: 'jpg',
              directMatch: true,
              sourceUrl: data.thumbnailUrl,
            },
          ]
        : []),
    ];
  }

  return {
    url: targetUrl,
    platform: data.platform || fallbackMeta.id,
    platformName: data.platformName || fallbackMeta.name,
    title,
    author: data.author || fallbackMeta.name,
    durationSec: typeof data.durationSec === 'number' ? data.durationSec : null,
    thumbnailUrl: data.thumbnailUrl || null,
    category: data.category || 'video',
    isDirectMedia: false,
    supportsRanges: true,
    contentType: 'video/mp4',
    contentLength: null,
    suggestedFilename: `${baseName}.mp4`,
    formats,
    engineUsed: 'yt-dlp',
    serverUsed: '127.0.0.1:8765 (PC Local Engine)',
    extractionTrace: [
      `127.0.0.1:8765 (yt-dlp${data.ytdlpVersion ? ` ${data.ytdlpVersion}` : ''}): connected`,
    ],
    note: data.ffmpegAvailable
      ? 'Full PC engine active with ffmpeg (4K/1080p MP4 merging & MP3 conversion ready).'
      : 'PC engine active in single-file progressive MP4 mode (best[ext=mp4]/best). Re-run start-salman-jatt-pc.bat to enable bundled imageio-ffmpeg for 1080p/4K merging.',
    canDownloadDirectly: true,
  };
}

export function buildPcServerPy(): string {
  return `#!/usr/bin/env python3
"""
Salman Jatt (SJ) — PC Local Engine (yt-dlp + Flask)
Runs strictly on http://127.0.0.1:8765 (loopback only) so the Salman Jatt
web app can extract and stream up to 4K MP4 / 320kbps MP3 locally from
YouTube, Facebook, Instagram, TikTok, Reddit, X, Snapchat, LinkedIn, and more.

Requirements:
  pip install -U yt-dlp flask flask-cors imageio-ffmpeg
"""

from __future__ import annotations

import os
import re
import shutil
import tempfile
from urllib.parse import quote, urlparse

from flask import Flask, Response, jsonify, request, send_file
from flask_cors import CORS
import yt_dlp

try:
    import imageio_ffmpeg  # type: ignore
except ImportError:
    imageio_ffmpeg = None

HOST = "127.0.0.1"
PORT = 8765
ENGINE_VERSION = "1.2.1"

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}}, supports_credentials=False)


def resolve_ffmpeg() -> tuple[str | None, str]:
    """Return (ffmpeg_exe_path, source_label) using imageio-ffmpeg or system PATH."""
    if imageio_ffmpeg is not None:
        try:
            exe = imageio_ffmpeg.get_ffmpeg_exe()
            if exe and os.path.isfile(exe):
                return exe, "imageio-ffmpeg"
        except Exception:
            pass
    sys_ffmpeg = shutil.which("ffmpeg")
    if sys_ffmpeg:
        return sys_ffmpeg, "system"
    return None, "none"


def get_ffmpeg_exe() -> str | None:
    exe, _ = resolve_ffmpeg()
    return exe


def is_ffmpeg_available() -> bool:
    return get_ffmpeg_exe() is not None


FFMPEG_AVAILABLE = is_ffmpeg_available()

VIDEO_PRESETS = [
    ("2160p", 2160, "4K (2160p MP4)", "4K MP4"),
    ("1080p", 1080, "Full HD (1080p MP4)", "1080p MP4"),
    ("720p", 720, "HD (720p MP4)", "720p MP4"),
    ("480p", 480, "Standard (480p MP4)", "480p MP4"),
    ("360p", 360, "Data Saver (360p MP4)", "360p MP4"),
    ("240p", 240, "Low (240p MP4)", "240p MP4"),
    ("144p", 144, "144p MP4", "144p MP4"),
]

ALLOWED_QUALITIES = {p[0] for p in VIDEO_PRESETS} | {"audio_320", "audio_128"}


@app.after_request
def add_pna_and_cors_headers(response: Response) -> Response:
    # Support Chromium Private Network Access (HTTPS web app -> 127.0.0.1)
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Range, Authorization"
    response.headers["Access-Control-Allow-Private-Network"] = "true"
    response.headers["Access-Control-Expose-Headers"] = "Content-Disposition, Content-Length, Content-Range, Accept-Ranges"
    return response


@app.before_request
def handle_preflight():
    if request.method == "OPTIONS":
        return ("", 204)


def is_valid_http_url(raw_url: str) -> bool:
    if not raw_url or len(raw_url) > 2048:
        return False
    try:
        parsed = urlparse(raw_url.strip())
    except ValueError:
        return False
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def safe_filename(name: str, fallback: str = "salman-jatt-media") -> str:
    cleaned = re.sub(r'[<>:"/\\\\|?*\\x00-\\x1f]', " ", name or "")
    cleaned = re.sub(r"\\s+", " ", cleaned).strip(" .")
    return (cleaned or fallback)[:120]


def detect_platform(url: str) -> tuple[str, str]:
    lower = url.lower()
    if "youtube.com" in lower or "youtu.be" in lower:
        return "youtube", "YouTube"
    if "instagram.com" in lower:
        return "instagram", "Instagram"
    if "facebook.com" in lower or "fb.watch" in lower or "fb.com" in lower:
        return "facebook", "Facebook"
    if "snapchat.com" in lower:
        return "snapchat", "Snapchat"
    if "tiktok.com" in lower:
        return "tiktok", "TikTok"
    if "reddit.com" in lower or "redd.it" in lower:
        return "reddit", "Reddit"
    if "twitter.com" in lower or "x.com" in lower:
        return "twitter", "X / Twitter"
    if "linkedin.com" in lower:
        return "linkedin", "LinkedIn"
    return "direct", "Web Video"


def get_ytdlp_version() -> str | None:
    try:
        return getattr(yt_dlp.version, "__version__", None)
    except Exception:
        return None


def pick_best_size(formats: list[dict], max_height: int) -> int | None:
    best = None
    for fmt in formats:
        h = fmt.get("height") or 0
        if h and h <= max_height and fmt.get("vcodec") != "none":
            sz = fmt.get("filesize") or fmt.get("filesize_approx")
            if isinstance(sz, (int, float)) and sz > 0:
                if best is None or sz > best:
                    best = int(sz)
    return best


def pick_video_format_selector(quality: str, ffmpeg_ok: bool) -> str:
    height_map = {p[0]: p[1] for p in VIDEO_PRESETS}
    h = height_map.get(quality, 720)
    if ffmpeg_ok:
        return (
            f"bestvideo[height<={h}][ext=mp4]+bestaudio[ext=m4a]/"
            f"bestvideo[height<={h}]+bestaudio[ext=m4a]/"
            f"bestvideo[height<={h}]+bestaudio/"
            f"best[height<={h}][ext=mp4]/"
            f"best[ext=mp4]/best"
        )
    # Without ffmpeg: always use the highest available single-file progressive MP4 (never separate video+audio)
    return "best[ext=mp4]/best"


@app.route("/health", methods=["GET"])
def health():
    ffmpeg_exe, ffmpeg_source = resolve_ffmpeg()
    return jsonify({
        "ok": True,
        "status": "ok",
        "engine": "salman-jatt-pc",
        "version": ENGINE_VERSION,
        "ytdlpVersion": get_ytdlp_version(),
        "ffmpegAvailable": bool(ffmpeg_exe),
        "ffmpegSource": ffmpeg_source,
        "host": f"http://{HOST}:{PORT}",
    })


@app.route("/probe", methods=["GET", "POST"])
def probe():
    if request.method == "POST":
        body = request.get_json(silent=True) or {}
        target_url = str(body.get("url") or "").strip()
    else:
        target_url = str(request.args.get("url") or "").strip()

    if not is_valid_http_url(target_url):
        return jsonify({"ok": False, "error": "Please provide a valid http/https URL."}), 400

    ffmpeg_exe, ffmpeg_source = resolve_ffmpeg()
    ydl_opts: dict = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "noplaylist": True,
        "extract_flat": False,
        "socket_timeout": 20,
    }
    if ffmpeg_exe:
        ydl_opts["ffmpeg_location"] = ffmpeg_exe

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(target_url, download=False)
    except Exception as exc:
        return jsonify({"ok": False, "error": f"yt-dlp could not extract this URL: {exc}"}), 422

    if not isinstance(info, dict):
        return jsonify({"ok": False, "error": "Unexpected metadata response from yt-dlp."}), 422

    # If a playlist slipped through, inspect the first entry
    if info.get("_type") == "playlist" and info.get("entries"):
        first = next((e for e in info["entries"] if e), None)
        if isinstance(first, dict):
            info = first

    title = str(info.get("title") or "Untitled Media").strip()
    author = str(info.get("uploader") or info.get("channel") or info.get("creator") or "").strip()
    duration = info.get("duration")
    thumbnail = info.get("thumbnail") or None
    raw_formats = info.get("formats") or []
    available_heights = {
        int(f["height"])
        for f in raw_formats
        if isinstance(f.get("height"), (int, float)) and f.get("vcodec") != "none"
    }

    platform_id, platform_name = detect_platform(target_url)
    base_title = safe_filename(title)
    encoded_url = quote(target_url, safe="")
    encoded_title = quote(base_title, safe="")

    formats_out = []
    for preset_id, height, label, short_label in VIDEO_PRESETS:
        exact_or_available = any(h >= height * 0.9 for h in available_heights) if available_heights else True
        formats_out.append({
            "id": preset_id,
            "label": label,
            "shortLabel": short_label,
            "category": "video",
            "container": "mp4",
            "resolution": f"{height}p",
            "sizeBytes": pick_best_size(raw_formats, height),
            "directMatch": bool(exact_or_available),
            "sourceUrl": f"http://{HOST}:{PORT}/stream?url={encoded_url}&quality={preset_id}&title={encoded_title}",
        })

    ffmpeg_ok = bool(ffmpeg_exe)
    audio_ext = "mp3" if ffmpeg_ok else "m4a"
    formats_out.append({
        "id": "audio_320",
        "label": "High Audio (320kbps MP3)",
        "shortLabel": "MP3 320k",
        "category": "audio",
        "container": audio_ext,
        "bitrate": "320 kbps",
        "directMatch": True,
        "sourceUrl": f"http://{HOST}:{PORT}/stream?url={encoded_url}&quality=audio_320&title={encoded_title}",
    })
    formats_out.append({
        "id": "audio_128",
        "label": "Standard Audio (128kbps MP3)",
        "shortLabel": "MP3 128k",
        "category": "audio",
        "container": audio_ext,
        "bitrate": "128 kbps",
        "directMatch": True,
        "sourceUrl": f"http://{HOST}:{PORT}/stream?url={encoded_url}&quality=audio_128&title={encoded_title}",
    })

    if thumbnail and is_valid_http_url(str(thumbnail)):
        formats_out.append({
            "id": "image_orig",
            "label": "HD Thumbnail (JPG)",
            "shortLabel": "HD JPG",
            "category": "image",
            "container": "jpg",
            "directMatch": True,
            "sourceUrl": str(thumbnail),
        })

    return jsonify({
        "ok": True,
        "url": target_url,
        "platform": platform_id,
        "platformName": platform_name,
        "title": title,
        "author": author or platform_name,
        "durationSec": float(duration) if isinstance(duration, (int, float)) else None,
        "thumbnailUrl": str(thumbnail) if thumbnail else None,
        "category": "video",
        "formats": formats_out,
        "ytdlpVersion": get_ytdlp_version(),
        "ffmpegAvailable": ffmpeg_ok,
        "ffmpegSource": ffmpeg_source,
    })


@app.route("/stream", methods=["GET", "HEAD"])
def stream():
    target_url = str(request.args.get("url") or "").strip()
    quality = str(request.args.get("quality") or "720p").strip()
    title_hint = str(request.args.get("title") or "").strip()

    if not is_valid_http_url(target_url):
        return jsonify({"ok": False, "error": "Invalid URL."}), 400
    if quality not in ALLOWED_QUALITIES:
        quality = "720p"

    is_audio = quality.startswith("audio_")
    ffmpeg_exe, _ = resolve_ffmpeg()
    ffmpeg_ok = bool(ffmpeg_exe)

    # Fast HEAD response so browsers never trigger duplicate yt-dlp downloads
    if request.method == "HEAD":
        ext = ("mp3" if ffmpeg_ok else "m4a") if is_audio else "mp4"
        head_name = f"{safe_filename(title_hint or 'salman-jatt-media')}.{ext}"
        ascii_name = head_name.encode("ascii", "ignore").decode("ascii").strip() or f"salman-jatt-media.{ext}"
        resp = Response("", status=200)
        resp.headers["Content-Type"] = "audio/mpeg" if ext == "mp3" else "audio/mp4" if ext == "m4a" else "video/mp4"
        resp.headers["Content-Disposition"] = f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(head_name)}'
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Cache-Control"] = "no-store"
        return resp

    tmp_dir = tempfile.mkdtemp(prefix="sj_pc_")
    out_tmpl = os.path.join(tmp_dir, "media.%(ext)s")

    ydl_opts: dict = {
        "outtmpl": out_tmpl,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 3,
    }
    if ffmpeg_exe:
        ydl_opts["ffmpeg_location"] = ffmpeg_exe

    if is_audio:
        bitrate = "320" if quality == "audio_320" else "128"
        ydl_opts["format"] = "bestaudio/best" if ffmpeg_ok else "bestaudio[ext=m4a]/best[ext=mp4]/bestaudio/best"
        if ffmpeg_ok:
            ydl_opts["postprocessors"] = [{
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": bitrate,
            }]
    else:
        ydl_opts["format"] = pick_video_format_selector(quality, ffmpeg_ok)
        if ffmpeg_ok:
            ydl_opts["merge_output_format"] = "mp4"

    info = None
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(target_url, download=True)
    except Exception as first_exc:
        # Clean any partial files before retrying with universal single-file fallback
        for f in os.listdir(tmp_dir):
            try:
                os.remove(os.path.join(tmp_dir, f))
            except OSError:
                pass

        fallback_opts: dict = {
            "outtmpl": out_tmpl,
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "socket_timeout": 30,
            "retries": 3,
            "format": "bestaudio[ext=m4a]/best[ext=mp4]/best" if is_audio else "best[ext=mp4]/best",
        }
        try:
            with yt_dlp.YoutubeDL(fallback_opts) as ydl:
                info = ydl.extract_info(target_url, download=True)
        except Exception:
            shutil.rmtree(tmp_dir, ignore_errors=True)
            return jsonify({"ok": False, "error": f"Download failed: {first_exc}"}), 500

    # Find the produced file inside tmp_dir
    files = [
        os.path.join(tmp_dir, f)
        for f in os.listdir(tmp_dir)
        if os.path.isfile(os.path.join(tmp_dir, f)) and not f.endswith((".part", ".ytdl"))
    ]
    if not files:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        return jsonify({"ok": False, "error": "No output file produced by yt-dlp."}), 500

    files.sort(key=lambda p: os.path.getsize(p), reverse=True)
    file_path = files[0]
    ext = os.path.splitext(file_path)[1].lstrip(".").lower() or ("mp3" if (is_audio and ffmpeg_ok) else "mp4")

    raw_title = title_hint or (info.get("title") if isinstance(info, dict) else "") or "salman-jatt-media"
    download_name = f"{safe_filename(str(raw_title))}.{ext}"
    ascii_name = download_name.encode("ascii", "ignore").decode("ascii").strip() or f"salman-jatt-media.{ext}"

    mime_map = {
        "mp4": "video/mp4",
        "webm": "video/webm",
        "mkv": "video/x-matroska",
        "mp3": "audio/mpeg",
        "m4a": "audio/mp4",
        "opus": "audio/ogg",
        "ogg": "audio/ogg",
    }
    mimetype = mime_map.get(ext, "application/octet-stream")

    response = send_file(
        file_path,
        mimetype=mimetype,
        as_attachment=True,
        download_name=download_name,
        conditional=True,
    )
    response.headers["Content-Disposition"] = (
        f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(download_name)}'
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"

    def _cleanup():
        shutil.rmtree(tmp_dir, ignore_errors=True)

    response.call_on_close(_cleanup)
    return response


if __name__ == "__main__":
    _ff_exe, _ff_src = resolve_ffmpeg()
    print("=" * 60)
    print("  Salman Jatt (SJ) — PC Local Engine (yt-dlp)")
    print(f"  Listening on : http://{HOST}:{PORT}")
    print(f"  yt-dlp       : {get_ytdlp_version() or 'installed'}")
    print(f"  ffmpeg       : {'available via ' + _ff_src + ' (4K/1080p merge & MP3 ready)' if _ff_exe else 'not found (single-file progressive MP4 mode)'}")
    print("  Keep this window open while using Salman Jatt.")
    print("=" * 60)
    app.run(host=HOST, port=PORT, debug=False, threaded=True)
`;
}

export function buildPcStartBat(): string {
  const lines = [
    '@echo off',
    'title Salman Jatt (SJ) — PC Local Engine (yt-dlp)',
    'cd /d "%~dp0"',
    'echo ============================================================',
    'echo   Salman Jatt (SJ) — PC Local Engine Launcher',
    'echo   URL: http://127.0.0.1:8765',
    'echo ============================================================',
    'echo.',
    '',
    'set "PY_CMD=python"',
    'where python >nul 2>nul',
    'if errorlevel 1 (',
    '  where py >nul 2>nul',
    '  if errorlevel 1 (',
    '    echo [ERROR] Python is not installed or not in PATH.',
    '    echo Download Python 3 from https://www.python.org/downloads/',
    '    echo Make sure to check "Add Python to PATH" during setup.',
    '    pause',
    '    exit /b 1',
    '  )',
    '  set "PY_CMD=py -3"',
    ')',
    '',
    'if not exist "server.py" (',
    '  echo [ERROR] server.py was not found in this folder:',
    '  echo %~dp0',
    '  echo Please place server.py in the same folder as this .bat file.',
    '  pause',
    '  exit /b 1',
    ')',
    '',
    'echo [1/2] Installing/updating yt-dlp, flask, flask-cors, and imageio-ffmpeg...',
    '%PY_CMD% -m pip install -U yt-dlp flask flask-cors imageio-ffmpeg',
    'if errorlevel 1 (',
    '  echo.',
    '  echo [WARNING] pip install returned an error. Trying to start anyway...',
    ')',
    '',
    'echo.',
    'echo [2/2] Starting Salman Jatt PC Local Engine on http://127.0.0.1:8765 ...',
    '%PY_CMD% server.py',
    '',
    'echo.',
    'echo Server stopped.',
    'pause',
    '',
  ];
  return lines.join('\r\n');
}

function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export function downloadPcServerPy(): void {
  triggerFileDownload(buildPcServerPy(), 'server.py', 'text/x-python;charset=utf-8');
}

export function downloadPcStartBat(): void {
  triggerFileDownload(buildPcStartBat(), 'start-salman-jatt-pc.bat', 'application/x-bat;charset=utf-8');
}
