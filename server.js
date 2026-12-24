// server.ts
import crypto from "node:crypto";
import fs3 from "node:fs";
import os2 from "node:os";
import path4 from "node:path";
import { spawn as spawn3 } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import express from "express";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";

// server/probe.ts
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path2 from "node:path";

// server/security.ts
import dns from "node:dns/promises";
import net from "node:net";
import path from "node:path";
function ipv4ToInt(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    val = (val << 8) + n >>> 0;
  }
  return val;
}
function inCidr(ipInt, base, maskBits) {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = maskBits === 0 ? 0 : ~0 << 32 - maskBits >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}
function isPrivateOrReservedIp(ip) {
  const lower = ip.trim().toLowerCase();
  if (lower.startsWith("::ffff:")) {
    const v4Part = lower.slice(7);
    if (net.isIPv4(v4Part)) {
      return isPrivateOrReservedIp(v4Part);
    }
    const hexParts = v4Part.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const reconstructed = `${hi >> 8 & 255}.${hi & 255}.${lo >> 8 & 255}.${lo & 255}`;
        return isPrivateOrReservedIp(reconstructed);
      }
    }
  }
  if (net.isIPv4(lower)) {
    const n = ipv4ToInt(lower);
    if (n === null) return true;
    return inCidr(n, "0.0.0.0", 8) || inCidr(n, "10.0.0.0", 8) || inCidr(n, "100.64.0.0", 10) || inCidr(n, "127.0.0.0", 8) || inCidr(n, "169.254.0.0", 16) || inCidr(n, "172.16.0.0", 12) || inCidr(n, "192.0.0.0", 24) || inCidr(n, "192.0.2.0", 24) || inCidr(n, "192.168.0.0", 16) || inCidr(n, "198.18.0.0", 15) || inCidr(n, "198.51.100.0", 24) || inCidr(n, "203.0.113.0", 24) || inCidr(n, "224.0.0.0", 4) || inCidr(n, "240.0.0.0", 4);
  }
  if (net.isIPv6(lower)) {
    return lower === "::" || lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") || lower.startsWith("ff");
  }
  return true;
}
var BLOCKED_HOSTNAMES = /* @__PURE__ */ new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
  "instance-data"
]);
async function validatePublicHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0 || rawUrl.length > 4096) {
    throw new Error("Please enter a valid web URL.");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL format is invalid. Include https:// or http://.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs containing embedded credentials are not permitted.");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Access to local or internal network hosts is blocked.");
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Access to private or loopback IP addresses is blocked.");
    }
    return parsed;
  }
  let resolved;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve host "${host}". Check the URL or network connection.`);
  }
  if (!resolved.length) {
    throw new Error(`Could not resolve host "${host}".`);
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error("Host resolves to a restricted private network address.");
    }
  }
  return parsed;
}
async function safeFetch(initialUrl, init = {}, maxRedirects = 5, timeoutMs = 12e3) {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const valid = await validatePublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (init.signal) {
      if (init.signal.aborted) {
        clearTimeout(timer);
        throw new DOMException("Aborted", "AbortError");
      }
      init.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
    try {
      const response = await fetch(valid.toString(), {
        ...init,
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          ...init.headers ?? {}
        }
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          return { response, finalUrl: valid.toString() };
        }
        await response.body?.cancel().catch(() => {
        });
        const nextUrl = new URL(location, valid).toString();
        currentUrl = nextUrl;
        continue;
      }
      return { response, finalUrl: valid.toString() };
    } finally {
      clearTimeout(timer);
      if (init.signal) {
        init.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }
  throw new Error("Too many redirects while fetching the URL.");
}
function sanitizeFilename(name, fallback = "velograb_media") {
  const cleaned = String(name || "").replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 120);
  return cleaned || fallback;
}
function resolveSafeChildPath(baseDir, ...segments) {
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, ...segments);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error("Invalid file path outside storage directory.");
  }
  return resolved;
}

// server/probe.ts
var SUPPORTED_PLATFORMS = [
  {
    id: "youtube",
    name: "YouTube",
    domains: ["youtube.com", "youtu.be", "m.youtube.com", "music.youtube.com"],
    supports: ["video", "audio", "image"],
    directApiMode: "oEmbed + yt-dlp (4K/1080p/MP3)"
  },
  {
    id: "instagram",
    name: "Instagram",
    domains: ["instagram.com", "instagr.am"],
    supports: ["video", "audio", "image"],
    directApiMode: "OpenGraph + yt-dlp (Reels/Posts)"
  },
  {
    id: "facebook",
    name: "Facebook",
    domains: ["facebook.com", "fb.watch", "m.facebook.com", "fb.com"],
    supports: ["video", "audio", "image"],
    directApiMode: "OpenGraph + yt-dlp (HD/SD)"
  },
  {
    id: "snapchat",
    name: "Snapchat",
    domains: ["snapchat.com", "story.snapchat.com", "t.snapchat.com"],
    supports: ["video", "image"],
    directApiMode: "OpenGraph + yt-dlp (Spotlight)"
  },
  {
    id: "tiktok",
    name: "TikTok",
    domains: ["tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
    supports: ["video", "audio", "image"],
    directApiMode: "oEmbed + yt-dlp (HD/Audio)"
  },
  {
    id: "reddit",
    name: "Reddit",
    domains: ["reddit.com", "redd.it", "v.redd.it", "i.redd.it"],
    supports: ["video", "audio", "image"],
    directApiMode: "Public JSON + Direct Stream"
  },
  {
    id: "twitter",
    name: "X / Twitter",
    domains: ["twitter.com", "x.com", "t.co", "mobile.twitter.com"],
    supports: ["video", "audio", "image"],
    directApiMode: "oEmbed + yt-dlp (HD/Images)"
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    domains: ["linkedin.com", "lnkd.in"],
    supports: ["video", "image"],
    directApiMode: "OpenGraph + yt-dlp (Posts/Video)"
  }
];
var cachedYtdlpPath;
var cachedYtdlpVersion = null;
var cachedFfmpegVersion;
function runBinaryVersion(bin, args) {
  return new Promise((resolve) => {
    try {
      const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve(null);
      }, 4e3);
      child.stdout.on("data", (chunk) => {
        out += String(chunk);
        if (out.length > 2048) out = out.slice(0, 2048);
      });
      child.on("error", () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve(out.trim().split("\n")[0] || "available");
        } else {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
}
async function findYtdlp() {
  if (cachedYtdlpPath !== void 0) {
    return { path: cachedYtdlpPath, version: cachedYtdlpVersion };
  }
  const candidates = [
    "yt-dlp",
    path2.join(os.homedir(), ".local", "bin", "yt-dlp"),
    "/usr/local/bin/yt-dlp",
    "/opt/homebrew/bin/yt-dlp"
  ];
  for (const candidate of candidates) {
    if (candidate.startsWith("/") && !fs.existsSync(candidate)) continue;
    const version = await runBinaryVersion(candidate, ["--version"]);
    if (version) {
      cachedYtdlpPath = candidate;
      cachedYtdlpVersion = version;
      return { path: candidate, version };
    }
  }
  cachedYtdlpPath = null;
  cachedYtdlpVersion = null;
  return { path: null, version: null };
}
async function findFfmpegVersion() {
  if (cachedFfmpegVersion !== void 0) return cachedFfmpegVersion;
  const raw = await runBinaryVersion("ffmpeg", ["-version"]);
  cachedFfmpegVersion = raw ? raw.replace(/^ffmpeg version\s+/i, "").split(" ")[0] : null;
  return cachedFfmpegVersion;
}
function detectPlatform(urlStr) {
  let host = "";
  try {
    host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return { id: "direct", name: "Direct Link" };
  }
  for (const p of SUPPORTED_PLATFORMS) {
    if (p.domains.some((d) => host === d || host.endsWith("." + d))) {
      return { id: p.id, name: p.name };
    }
  }
  return { id: "direct", name: "Direct Link" };
}
function guessCategoryFromContentTypeOrUrl(contentType, urlStr) {
  const ct = (contentType || "").toLowerCase();
  if (ct.startsWith("audio/")) return "audio";
  if (ct.startsWith("image/")) return "image";
  if (ct.startsWith("video/")) return "video";
  const clean = urlStr.split("?")[0].toLowerCase();
  if (/\.(mp3|m4a|wav|flac|aac|ogg|opus)$/.test(clean)) return "audio";
  if (/\.(jpg|jpeg|png|webp|gif|bmp|avif|svg)$/.test(clean)) return "image";
  if (/\.(mp4|webm|mov|m4v|mkv|avi)$/.test(clean)) return "video";
  if (/\.(exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|deb|rpm|appimage|tar|gz|bz2|xz|bin|img|pdf|doc|docx|xls|xlsx|ppt|pptx|csv|txt|epub|torrent)$/.test(
    clean
  )) {
    return "file";
  }
  if (ct.startsWith("application/") && !ct.includes("json") && !ct.includes("html") && !ct.includes("javascript")) {
    return "file";
  }
  return "video";
}
function guessContainerFromUrlOrType(contentType, urlStr, category) {
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("mp4")) return "mp4";
  if (ct.includes("webm")) return "webm";
  if (ct.includes("mpeg") || ct.includes("mp3")) return "mp3";
  if (ct.includes("wav")) return "wav";
  if (ct.includes("ogg")) return "ogg";
  if (ct.includes("aac") || ct.includes("x-m4a")) return "m4a";
  if (ct.includes("png")) return "png";
  if (ct.includes("webp")) return "webp";
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
  if (ct.includes("gif")) return "gif";
  if (ct.includes("android.package-archive")) return "apk";
  if (ct.includes("x-msdownload")) return "exe";
  if (ct.includes("x-apple-diskimage")) return "dmg";
  if (ct.includes("x-rar")) return "rar";
  if (ct.includes("x-7z")) return "7z";
  if (ct.includes("zip")) return "zip";
  if (ct.includes("pdf")) return "pdf";
  const match = urlStr.split("?")[0].match(/\.([a-z0-9]{2,8})$/i);
  if (match) return match[1].toLowerCase();
  if (category === "audio") return "mp3";
  if (category === "image") return "jpg";
  if (category === "file") return "bin";
  return "mp4";
}
var SERVER_VIDEO_PRESETS = [
  { id: "2160p", height: 2160, label: "4K (2160p MP4)", shortLabel: "4K MP4", resolution: "3840\xD72160", ratio: 1 },
  { id: "1440p", height: 1440, label: "2K (1440p MP4)", shortLabel: "2K MP4", resolution: "2560\xD71440", ratio: 0.7 },
  { id: "1080p", height: 1080, label: "Full HD (1080p MP4)", shortLabel: "1080p MP4", resolution: "1920\xD71080", ratio: 0.45 },
  { id: "720p", height: 720, label: "HD (720p MP4)", shortLabel: "720p MP4", resolution: "1280\xD7720", ratio: 0.28 },
  { id: "480p", height: 480, label: "Standard (480p MP4)", shortLabel: "480p MP4", resolution: "854\xD7480", ratio: 0.16 },
  { id: "360p", height: 360, label: "Data Saver (360p MP4)", shortLabel: "360p MP4", resolution: "640\xD7360", ratio: 0.11 },
  { id: "240p", height: 240, label: "Low (240p MP4)", shortLabel: "240p MP4", resolution: "426\xD7240", ratio: 0.07 },
  { id: "144p", height: 144, label: "144p MP4", shortLabel: "144p MP4", resolution: "256\xD7144", ratio: 0.04 }
];
function parseServerHeight(raw) {
  const m = String(raw || "").match(/(\d{3,4})p/i);
  return m ? Number(m[1]) : 0;
}
function buildStandardFormats(category, directUrl, directContainer, directSize, needsTool = false, thumbnailUrl) {
  if (category === "file" && directUrl) {
    const ext = (directContainer || "bin").toUpperCase();
    return [
      {
        id: "file_orig",
        label: `Direct File / App (${ext})`,
        shortLabel: `${ext} File`,
        category: "file",
        container: directContainer || "bin",
        resolution: "Original",
        sourceUrl: directUrl,
        sizeBytes: directSize ?? null,
        directMatch: true,
        needsTool: false
      }
    ];
  }
  const videoFormats = SERVER_VIDEO_PRESETS.map((p, idx) => ({
    id: p.id,
    label: p.label,
    shortLabel: p.shortLabel,
    category: "video",
    container: "mp4",
    resolution: p.resolution,
    ytdlpFormat: `bestvideo[height<=${p.height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${p.height}]+bestaudio/best[height<=${p.height}]`,
    sourceUrl: !needsTool && category === "video" ? directUrl ?? void 0 : void 0,
    sizeBytes: category === "video" && directSize ? Math.round(directSize * p.ratio) : null,
    directMatch: !needsTool && category === "video" && idx === 0,
    needsTool
  }));
  if (directUrl && !needsTool && category === "video") {
    videoFormats.unshift({
      id: "source_orig",
      label: `Original Source (${(directContainer || "mp4").toUpperCase()})`,
      shortLabel: "Original",
      category: "video",
      container: directContainer || "mp4",
      resolution: "Native",
      sourceUrl: directUrl,
      sizeBytes: directSize ?? null,
      directMatch: true,
      needsTool: false
    });
  }
  const audioFormats = [
    {
      id: "audio_320",
      label: "High Audio (320kbps MP3)",
      shortLabel: "MP3 320k",
      category: "audio",
      container: "mp3",
      bitrate: "320 kbps",
      sourceUrl: !needsTool && (category === "audio" || category === "video") ? directUrl ?? void 0 : void 0,
      sizeBytes: directSize && category === "audio" ? directSize : null,
      directMatch: !needsTool && category === "audio",
      needsTool: needsTool && !directUrl
    },
    {
      id: "audio_128",
      label: "Standard Audio (128kbps MP3)",
      shortLabel: "MP3 128k",
      category: "audio",
      container: "mp3",
      bitrate: "128 kbps",
      sourceUrl: !needsTool && (category === "audio" || category === "video") ? directUrl ?? void 0 : void 0,
      needsTool: needsTool && !directUrl
    },
    {
      id: "audio_192",
      label: "MP3 Balanced",
      shortLabel: "MP3 192k",
      category: "audio",
      container: "mp3",
      bitrate: "192 kbps",
      sourceUrl: !needsTool && (category === "audio" || category === "video") ? directUrl ?? void 0 : void 0,
      needsTool: needsTool && !directUrl
    },
    {
      id: "audio_m4a",
      label: "M4A AAC Audio",
      shortLabel: "M4A",
      category: "audio",
      container: "m4a",
      bitrate: "256 kbps",
      sourceUrl: !needsTool && (category === "audio" || category === "video") ? directUrl ?? void 0 : void 0,
      needsTool: needsTool && !directUrl
    },
    {
      id: "audio_wav",
      label: "WAV Uncompressed",
      shortLabel: "WAV",
      category: "audio",
      container: "wav",
      bitrate: "1411 kbps",
      sourceUrl: !needsTool && (category === "audio" || category === "video") ? directUrl ?? void 0 : void 0,
      needsTool: needsTool && !directUrl
    }
  ];
  const imgSource = category === "image" ? directUrl ?? thumbnailUrl : thumbnailUrl;
  const imageFormats = [
    {
      id: "image_orig",
      label: category === "image" ? "Original Full Image" : "Cover Thumbnail (Original)",
      shortLabel: "Original IMG",
      category: "image",
      container: category === "image" && directContainer ? directContainer : "jpg",
      resolution: "Original",
      sourceUrl: imgSource ?? void 0,
      sizeBytes: category === "image" ? directSize ?? null : null,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource
    },
    {
      id: "image_png",
      label: "Lossless PNG",
      shortLabel: "PNG",
      category: "image",
      container: "png",
      resolution: "Max Quality",
      sourceUrl: imgSource ?? void 0,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource
    },
    {
      id: "image_webp",
      label: "WebP Optimized",
      shortLabel: "WebP",
      category: "image",
      container: "webp",
      resolution: "Balanced",
      sourceUrl: imgSource ?? void 0,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource
    },
    {
      id: "image_jpg",
      label: "JPG High Quality",
      shortLabel: "JPG",
      category: "image",
      container: "jpg",
      resolution: "95% Quality",
      sourceUrl: imgSource ?? void 0,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource
    }
  ];
  return [...videoFormats, ...audioFormats, ...imageFormats];
}
function decodeHtmlEntities(input) {
  return input.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'").replace(/&#x2F;/gi, "/").replace(/&nbsp;/gi, " ").replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
    try {
      return String.fromCodePoint(parseInt(hex, 16));
    } catch {
      return "";
    }
  }).replace(/&#(\d+);/g, (_, dec) => {
    try {
      return String.fromCodePoint(parseInt(dec, 10));
    } catch {
      return "";
    }
  });
}
function extractMetaTag(html, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    "i"
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
    "i"
  );
  const match = html.match(re1) || html.match(re2);
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}
function extractTitleTag(html) {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}
async function probeWithYtdlp(ytdlpPath, targetUrl) {
  return new Promise((resolve) => {
    const args = [
      "--dump-single-json",
      "--no-playlist",
      "--no-warnings",
      "--skip-download",
      "--socket-timeout",
      "12",
      "--",
      targetUrl
    ];
    let stdout = "";
    const child = spawn(ytdlpPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(null);
    }, 22e3);
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      if (stdout.length > 8 * 1024 * 1024) {
        child.kill("SIGKILL");
        resolve(null);
      }
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 || !stdout.trim()) return resolve(null);
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve(null);
      }
    });
  });
}
function mapYtdlpFormats(info) {
  const formats = [];
  const rawFormats = Array.isArray(info.formats) ? info.formats : [];
  const seenHeights = /* @__PURE__ */ new Set();
  for (const f of rawFormats) {
    if (f.vcodec && f.vcodec !== "none" && typeof f.height === "number" && f.height >= 240) {
      seenHeights.add(f.height);
    }
  }
  const targets = [
    { height: 2160, id: "2160p", label: "4K (2160p MP4)", shortLabel: "4K MP4", resolution: "3840\xD72160" },
    { height: 1080, id: "1080p", label: "Full HD (1080p MP4)", shortLabel: "1080p MP4", resolution: "1920\xD71080" },
    { height: 720, id: "720p", label: "HD (720p MP4)", shortLabel: "720p MP4", resolution: "1280\xD7720" },
    { height: 480, id: "480p", label: "Standard (480p MP4)", shortLabel: "480p MP4", resolution: "854\xD7480" },
    { height: 360, id: "360p", label: "Data Saver (360p MP4)", shortLabel: "360p MP4", resolution: "640\xD7360" },
    { height: 240, id: "240p", label: "Low (240p MP4)", shortLabel: "240p MP4", resolution: "426\xD7240" },
    { height: 144, id: "144p", label: "144p MP4", shortLabel: "144p MP4", resolution: "256\xD7144" }
  ];
  for (const t of targets) {
    const candidate = rawFormats.filter((f) => f.vcodec && f.vcodec !== "none" && (f.height || 0) <= t.height).sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0))[0];
    formats.push({
      id: t.id,
      label: t.label,
      shortLabel: t.shortLabel,
      category: "video",
      container: "mp4",
      resolution: candidate?.width && candidate?.height ? `${candidate.width}\xD7${candidate.height}` : t.resolution,
      fps: candidate?.fps ? Math.round(candidate.fps) : void 0,
      sizeBytes: candidate?.filesize || candidate?.filesize_approx || null,
      ytdlpFormat: `bestvideo[height<=${t.height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${t.height}]+bestaudio/best[height<=${t.height}]`,
      directMatch: true,
      needsTool: false
    });
  }
  formats.push(
    {
      id: "audio_320",
      label: "High Audio (320kbps MP3)",
      shortLabel: "MP3 320k",
      category: "audio",
      container: "mp3",
      bitrate: "320 kbps",
      ytdlpFormat: "bestaudio/best",
      directMatch: true,
      needsTool: false
    },
    {
      id: "audio_128",
      label: "Standard Audio (128kbps MP3)",
      shortLabel: "MP3 128k",
      category: "audio",
      container: "mp3",
      bitrate: "128 kbps",
      ytdlpFormat: "bestaudio/best",
      directMatch: true,
      needsTool: false
    },
    {
      id: "audio_192",
      label: "MP3 Balanced",
      shortLabel: "MP3 192k",
      category: "audio",
      container: "mp3",
      bitrate: "192 kbps",
      ytdlpFormat: "bestaudio/best",
      directMatch: true,
      needsTool: false
    },
    {
      id: "audio_m4a",
      label: "M4A AAC Audio",
      shortLabel: "M4A",
      category: "audio",
      container: "m4a",
      bitrate: "256 kbps",
      ytdlpFormat: "bestaudio[ext=m4a]/bestaudio",
      directMatch: true,
      needsTool: false
    },
    {
      id: "audio_wav",
      label: "WAV Uncompressed",
      shortLabel: "WAV",
      category: "audio",
      container: "wav",
      bitrate: "1411 kbps",
      ytdlpFormat: "bestaudio/best",
      directMatch: true,
      needsTool: false
    },
    {
      id: "image_orig",
      label: "Cover Thumbnail (Original)",
      shortLabel: "Original IMG",
      category: "image",
      container: "jpg",
      resolution: "Original",
      sourceUrl: info.thumbnail || void 0,
      directMatch: Boolean(info.thumbnail),
      needsTool: !info.thumbnail
    },
    {
      id: "image_png",
      label: "Lossless PNG",
      shortLabel: "PNG",
      category: "image",
      container: "png",
      sourceUrl: info.thumbnail || void 0,
      directMatch: Boolean(info.thumbnail),
      needsTool: !info.thumbnail
    },
    {
      id: "image_webp",
      label: "WebP Optimized",
      shortLabel: "WebP",
      category: "image",
      container: "webp",
      sourceUrl: info.thumbnail || void 0,
      directMatch: Boolean(info.thumbnail),
      needsTool: !info.thumbnail
    }
  );
  return formats;
}
async function tryRedditJson(urlStr) {
  try {
    const u = new URL(urlStr);
    if (!u.hostname.includes("reddit.com")) return null;
    const jsonUrl = `https://www.reddit.com${u.pathname.replace(/\/$/, "")}.json?raw_json=1`;
    const { response } = await safeFetch(jsonUrl, {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return null;
    const data = await serverSafeJson(response);
    if (!data) return null;
    const post = data?.[0]?.data?.children?.[0]?.data;
    if (!post) return null;
    const title = sanitizeFilename(post.title || "Reddit Media");
    const author = post.author ? `u/${post.author}` : "Reddit";
    const thumb = post.preview?.images?.[0]?.source?.url || (typeof post.thumbnail === "string" && post.thumbnail.startsWith("http") ? post.thumbnail : null);
    const redditVideo = post.secure_media?.reddit_video?.fallback_url || post.media?.reddit_video?.fallback_url;
    if (redditVideo) {
      return {
        url: urlStr,
        platform: "reddit",
        platformName: "Reddit",
        title,
        author,
        durationSec: post.secure_media?.reddit_video?.duration ?? null,
        thumbnailUrl: thumb,
        category: "video",
        isDirectMedia: true,
        supportsRanges: true,
        contentType: "video/mp4",
        contentLength: null,
        suggestedFilename: `${title}.mp4`,
        formats: buildStandardFormats("video", redditVideo, "mp4", null, false, thumb),
        engineUsed: "reddit-json",
        serverUsed: "www.reddit.com",
        extractionTrace: ["www.reddit.com: connected"],
        canDownloadDirectly: true,
        note: "Direct MP4 stream extracted from Reddit post JSON."
      };
    }
    if (typeof post.url_overridden_by_dest === "string" && /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(post.url_overridden_by_dest)) {
      const imgUrl = post.url_overridden_by_dest;
      const ext = guessContainerFromUrlOrType(null, imgUrl, "image");
      return {
        url: urlStr,
        platform: "reddit",
        platformName: "Reddit",
        title,
        author,
        durationSec: null,
        thumbnailUrl: imgUrl,
        category: "image",
        isDirectMedia: true,
        supportsRanges: true,
        contentType: `image/${ext === "jpg" ? "jpeg" : ext}`,
        contentLength: null,
        suggestedFilename: `${title}.${ext}`,
        formats: buildStandardFormats("image", imgUrl, ext, null, false, imgUrl),
        engineUsed: "reddit-json",
        serverUsed: "www.reddit.com",
        extractionTrace: ["www.reddit.com: connected"],
        canDownloadDirectly: true
      };
    }
  } catch {
    return null;
  }
  return null;
}
async function tryOEmbed(platform, targetUrl) {
  let endpoint = null;
  if (platform === "youtube") {
    endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`;
  } else if (platform === "tiktok") {
    endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(targetUrl)}`;
  } else if (platform === "twitter") {
    endpoint = `https://publish.twitter.com/oembed?url=${encodeURIComponent(targetUrl)}`;
  }
  if (!endpoint) return null;
  try {
    const { response } = await safeFetch(endpoint, { headers: { Accept: "application/json" } }, 3, 7e3);
    if (!response.ok) return null;
    const json = await serverSafeJson(response);
    if (!json) return null;
    return {
      title: typeof json.title === "string" ? json.title : void 0,
      author: typeof json.author_name === "string" ? json.author_name : void 0,
      thumbnailUrl: typeof json.thumbnail_url === "string" ? json.thumbnail_url : void 0
    };
  } catch {
    return null;
  }
}
async function serverSafeJson(response) {
  try {
    const text = (await response.text()).trim();
    if (!text || /^<!doctype html|^<html[\s>]/i.test(text)) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}
function extractYouTubeVideoId(urlStr) {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
    if (host === "youtu.be") {
      const id = u.pathname.replace(/^\//, "").split("/")[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "music.youtube.com") {
      const v = u.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {
  }
  return null;
}
async function tryServerTikWm(urlStr) {
  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(urlStr)}&hd=1`;
    const { response } = await safeFetch(apiUrl, { headers: { Accept: "application/json" } }, 3, 9e3);
    if (!response.ok) return null;
    const json = await serverSafeJson(response);
    if (!json || json.code !== 0 || !json.data) return null;
    const item = json.data;
    const videoUrl = item.hdplay || item.play || item.wmplay;
    const audioUrl = item.music || item.music_info?.play || null;
    const images = Array.isArray(item.images) ? item.images.filter((s) => typeof s === "string") : [];
    if (!videoUrl && images.length === 0) return null;
    const title = sanitizeFilename(item.title || "TikTok Video");
    const author = item.author?.nickname || item.author?.unique_id || "TikTok";
    const thumb = item.origin_cover || item.cover || images[0] || null;
    const formats = [];
    if (item.hdplay) {
      formats.push({
        id: "1080p",
        label: "HD No Watermark (MP4)",
        shortLabel: "HD MP4",
        category: "video",
        container: "mp4",
        resolution: "HD",
        sourceUrl: item.hdplay,
        sizeBytes: typeof item.hd_size === "number" && item.hd_size > 0 ? item.hd_size : null,
        directMatch: true,
        needsTool: false
      });
    }
    if (item.play) {
      formats.push({
        id: "720p",
        label: "No Watermark (MP4)",
        shortLabel: "No-WM MP4",
        category: "video",
        container: "mp4",
        sourceUrl: item.play,
        sizeBytes: typeof item.size === "number" && item.size > 0 ? item.size : null,
        directMatch: !item.hdplay,
        needsTool: false
      });
    }
    if (audioUrl) {
      formats.push({
        id: "audio_320",
        label: "TikTok Sound (MP3)",
        shortLabel: "MP3 Audio",
        category: "audio",
        container: "mp3",
        bitrate: "128 kbps",
        sourceUrl: audioUrl,
        directMatch: true,
        needsTool: false
      });
    }
    if (thumb) {
      formats.push({
        id: "image_orig",
        label: "Cover Thumbnail (Original)",
        shortLabel: "Cover IMG",
        category: "image",
        container: "jpg",
        sourceUrl: thumb,
        directMatch: true,
        needsTool: false
      });
    }
    const isSlideshow = images.length > 0 && !videoUrl;
    return {
      url: urlStr,
      platform: "tiktok",
      platformName: "TikTok",
      title,
      author,
      durationSec: typeof item.duration === "number" ? item.duration : null,
      thumbnailUrl: thumb,
      category: isSlideshow ? "image" : "video",
      isDirectMedia: true,
      supportsRanges: true,
      contentType: isSlideshow ? "image/jpeg" : "video/mp4",
      contentLength: formats[0]?.sizeBytes ?? null,
      suggestedFilename: `${title}.${isSlideshow ? "jpg" : "mp4"}`,
      formats,
      engineUsed: "tikwm",
      serverUsed: "www.tikwm.com",
      extractionTrace: ["www.tikwm.com: connected"],
      canDownloadDirectly: true,
      note: "Watermark-free TikTok video and audio extracted."
    };
  } catch {
    return null;
  }
}
async function tryServerFxTwitter(urlStr) {
  const m = urlStr.match(/(?:twitter\.com|x\.com)\/[^/]+\/status(?:es)?\/(\d+)/i);
  if (!m) return null;
  try {
    const { response } = await safeFetch(
      `https://api.fxtwitter.com/i/status/${m[1]}`,
      { headers: { Accept: "application/json" } },
      3,
      8e3
    );
    if (!response.ok) return null;
    const json = await serverSafeJson(response);
    const tweet = json?.tweet;
    if (!tweet) return null;
    const videos = Array.isArray(tweet.media?.videos) ? tweet.media.videos : [];
    const photos = Array.isArray(tweet.media?.photos) ? tweet.media.photos : [];
    const rawText = typeof tweet.text === "string" ? tweet.text.replace(/https?:\/\/\S+/g, "").trim() : "";
    const title = sanitizeFilename(rawText || `X Post ${m[1]}`);
    const author = tweet.author?.name ? `${tweet.author.name} (@${tweet.author.screen_name})` : "X / Twitter";
    if (videos.length > 0) {
      const first = videos[0];
      const thumb = first.thumbnail_url || photos[0]?.url || null;
      const variants = Array.isArray(first.variants) ? first.variants : [];
      const mp4s = variants.filter((v) => typeof v?.url === "string" && String(v?.content_type || "").includes("mp4")).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const formats = mp4s.slice(0, 4).map((v, idx) => ({
        id: idx === 0 ? "1080p" : idx === 1 ? "720p" : `480p_${idx}`,
        label: idx === 0 ? "Best Quality MP4" : `MP4 Variant ${idx + 1}`,
        shortLabel: idx === 0 ? "Best MP4" : v.bitrate ? `${Math.round(v.bitrate / 1e3)} kbps` : `MP4 ${idx + 1}`,
        category: "video",
        container: "mp4",
        bitrate: v.bitrate ? `${Math.round(v.bitrate / 1e3)} kbps` : void 0,
        sourceUrl: v.url,
        directMatch: idx === 0,
        needsTool: false
      }));
      if (formats.length === 0 && typeof first.url === "string") {
        formats.push({
          id: "1080p",
          label: "Direct Video (MP4)",
          shortLabel: "HD MP4",
          category: "video",
          container: "mp4",
          sourceUrl: first.url,
          directMatch: true,
          needsTool: false
        });
      }
      if (thumb) {
        formats.push({
          id: "image_orig",
          label: "Video Thumbnail (JPG)",
          shortLabel: "Cover IMG",
          category: "image",
          container: "jpg",
          sourceUrl: thumb,
          directMatch: true,
          needsTool: false
        });
      }
      if (formats.length === 0) return null;
      return {
        url: urlStr,
        platform: "twitter",
        platformName: "X / Twitter",
        title,
        author,
        durationSec: typeof first.duration === "number" ? first.duration : null,
        thumbnailUrl: thumb,
        category: "video",
        isDirectMedia: true,
        supportsRanges: true,
        contentType: "video/mp4",
        contentLength: null,
        suggestedFilename: `${title}.mp4`,
        formats,
        engineUsed: "fxtwitter",
        serverUsed: "api.fxtwitter.com",
        extractionTrace: ["api.fxtwitter.com: connected"],
        canDownloadDirectly: true,
        note: "Direct MP4 video extracted from X / Twitter."
      };
    }
    if (photos.length > 0) {
      return {
        url: urlStr,
        platform: "twitter",
        platformName: "X / Twitter",
        title,
        author,
        durationSec: null,
        thumbnailUrl: photos[0].url,
        category: "image",
        isDirectMedia: true,
        supportsRanges: true,
        contentType: "image/jpeg",
        contentLength: null,
        suggestedFilename: `${title}.jpg`,
        formats: photos.slice(0, 6).map((p, idx) => ({
          id: `image_${idx}`,
          label: `Post Photo #${idx + 1}`,
          shortLabel: `Photo ${idx + 1}`,
          category: "image",
          container: "jpg",
          sourceUrl: p.url,
          directMatch: idx === 0,
          needsTool: false
        })),
        engineUsed: "fxtwitter",
        serverUsed: "api.fxtwitter.com",
        extractionTrace: ["api.fxtwitter.com: connected"],
        canDownloadDirectly: true
      };
    }
  } catch {
    return null;
  }
  return null;
}
var SERVER_PIPED_INSTANCES = [
  "https://api.piped.private.coffee",
  "https://pipedapi.leptons.xyz",
  "https://pipedapi.kavin.rocks"
];
var SERVER_FALLBACK_INVIDIOUS = [
  "https://invidious.nerdvpn.de",
  "https://invidious.tiekoetter.com",
  "https://yt.chocolatemoo53.com"
];
var serverInvidiousCache = null;
async function discoverServerInvidiousHosts() {
  const now = Date.now();
  if (serverInvidiousCache && now - serverInvidiousCache.ts < 10 * 60 * 1e3) {
    return serverInvidiousCache.hosts;
  }
  const hosts = [];
  try {
    const { response } = await safeFetch(
      "https://api.invidious.io/instances.json?sort_by=type,health",
      { headers: { Accept: "application/json" } },
      2,
      5e3
    );
    if (response.ok) {
      const list = await serverSafeJson(response);
      if (Array.isArray(list)) {
        for (const entry of list) {
          const meta = Array.isArray(entry) ? entry[1] : null;
          if (meta && meta.type === "https" && meta.api === true && typeof meta.uri === "string" && meta.uri.startsWith("https://")) {
            hosts.push(meta.uri.replace(/\/$/, ""));
            if (hosts.length >= 4) break;
          }
        }
      }
    }
  } catch {
  }
  for (const fb of SERVER_FALLBACK_INVIDIOUS) {
    if (!hosts.includes(fb)) hosts.push(fb);
  }
  const capped = hosts.slice(0, 5);
  serverInvidiousCache = { ts: now, hosts: capped };
  return capped;
}
function unescapeSocialUrl(raw) {
  return decodeHtmlEntities(
    raw.replace(/\\u0026/gi, "&").replace(/\\u0025/gi, "%").replace(/\\u003D/gi, "=").replace(/\\u002F/gi, "/").replace(/\\\//g, "/").trim()
  );
}
function extractSocialMediaFromHtml(html) {
  const hdPatterns = [
    /"browser_native_hd_url"\s*:\s*"(https?:[^"]+)"/i,
    /"playable_url_quality_hd"\s*:\s*"(https?:[^"]+)"/i,
    /"hd_src(?:_no_ratelimit)?"\s*:\s*"(https?:[^"]+)"/i,
    /"video_url"\s*:\s*"(https?:[^"]+)"/i
  ];
  const sdPatterns = [
    /"browser_native_sd_url"\s*:\s*"(https?:[^"]+)"/i,
    /"playable_url"\s*:\s*"(https?:[^"]+)"/i,
    /"sd_src(?:_no_ratelimit)?"\s*:\s*"(https?:[^"]+)"/i
  ];
  let videoUrl = null;
  let sdVideoUrl = null;
  for (const re of hdPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const candidate = unescapeSocialUrl(m[1]);
      if (/^https?:\/\//i.test(candidate) && !/\.js(\?|$)|\/login/i.test(candidate)) {
        videoUrl = candidate;
        break;
      }
    }
  }
  for (const re of sdPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const candidate = unescapeSocialUrl(m[1]);
      if (/^https?:\/\//i.test(candidate) && !/\.js(\?|$)|\/login/i.test(candidate)) {
        sdVideoUrl = candidate;
        break;
      }
    }
  }
  if (!videoUrl) {
    const ogVideo = extractMetaTag(html, "og:video:secure_url") || extractMetaTag(html, "og:video:url") || extractMetaTag(html, "og:video");
    if (ogVideo && /^https?:\/\//i.test(ogVideo)) {
      videoUrl = unescapeSocialUrl(ogVideo);
    }
  }
  if (!videoUrl) {
    const tagMatch = html.match(/<(?:video|source)[^>]+src=["'](https?:\/\/[^"']+)["']/i);
    if (tagMatch?.[1]) {
      const candidate = unescapeSocialUrl(tagMatch[1]);
      if (!/\.js(\?|$)|blob:/i.test(candidate)) {
        videoUrl = candidate;
      }
    }
  }
  if (!videoUrl && sdVideoUrl) {
    videoUrl = sdVideoUrl;
    sdVideoUrl = null;
  }
  let imageUrl = extractMetaTag(html, "og:image") || extractMetaTag(html, "twitter:image") || null;
  if (!imageUrl) {
    const imgMatch = html.match(/"display_url"\s*:\s*"(https?:[^"]+)"/i) || html.match(/"thumbnail_src"\s*:\s*"(https?:[^"]+)"/i);
    if (imgMatch?.[1]) imageUrl = unescapeSocialUrl(imgMatch[1]);
  }
  const title = extractMetaTag(html, "og:title") || extractMetaTag(html, "twitter:title") || extractTitleTag(html);
  return { videoUrl, sdVideoUrl, imageUrl, title };
}
var SERVER_PROGRESSIVE_MP4_ITAGS = /* @__PURE__ */ new Set(["38", "37", "22", "59", "78", "18"]);
function extractServerItag(urlStr) {
  try {
    const u = new URL(urlStr);
    const itag = u.searchParams.get("itag");
    return itag && /^\d+$/.test(itag) ? itag : null;
  } catch {
    const m = String(urlStr || "").match(/[?&]itag=(\d+)/);
    return m ? m[1] : null;
  }
}
function isServerManifestUrl(urlStr) {
  const lower = String(urlStr || "").toLowerCase();
  return lower.includes(".m3u8") || lower.includes(".mpd") || lower.includes("/api/manifest/");
}
function serverHeightForItag(itag) {
  switch (itag) {
    case "38":
      return 3072;
    case "37":
      return 1080;
    case "22":
      return 720;
    case "59":
    case "78":
      return 480;
    case "18":
      return 360;
    default:
      return 0;
  }
}
function buildServerYouTubeLadder(muxedStreams, audioStreams, videoId, adaptiveStreams = []) {
  const itagPriority = (itag) => itag === "22" ? 3 : itag === "18" ? 2 : itag && SERVER_PROGRESSIVE_MP4_ITAGS.has(itag) ? 1 : 0;
  const sortedMuxed = [...muxedStreams].sort(
    (a, b) => b.height - a.height || itagPriority(b.itag) - itagPriority(a.itag)
  );
  const bestMuxed = sortedMuxed[0] || null;
  const bestAudio = audioStreams.find((a) => a.container === "m4a") || audioStreams[0] || null;
  const lowAudio = audioStreams[audioStreams.length - 1] || bestAudio;
  const bestCombinedVideoUrl = bestMuxed?.url || void 0;
  const videoFormats = [
    { id: "2160p", height: 2160, label: "4K (2160p MP4)", shortLabel: "4K MP4", resolution: "3840\xD72160" },
    { id: "1440p", height: 1440, label: "2K (1440p MP4)", shortLabel: "2K MP4", resolution: "2560\xD71440" },
    { id: "1080p", height: 1080, label: "Full HD (1080p MP4)", shortLabel: "1080p MP4", resolution: "1920\xD71080" },
    { id: "720p", height: 720, label: "HD (720p MP4)", shortLabel: "720p MP4", resolution: "1280\xD7720" },
    { id: "480p", height: 480, label: "Standard (480p MP4)", shortLabel: "480p MP4", resolution: "854\xD7480" },
    { id: "360p", height: 360, label: "Data Saver (360p MP4)", shortLabel: "360p MP4", resolution: "640\xD7360" },
    { id: "240p", height: 240, label: "Low (240p MP4)", shortLabel: "240p MP4", resolution: "426\xD7240" },
    { id: "144p", height: 144, label: "144p MP4", shortLabel: "144p MP4", resolution: "256\xD7144" }
  ].map((p) => {
    const exact = sortedMuxed.find((m) => m.height === p.height);
    if (exact) {
      return {
        id: p.id,
        label: p.label,
        shortLabel: p.shortLabel,
        category: "video",
        container: "mp4",
        resolution: exact.qualityLabel || p.resolution,
        fps: exact.fps,
        sizeBytes: exact.sizeBytes ?? null,
        sourceUrl: exact.url,
        directMatch: true,
        needsTool: false
      };
    }
    const adaptiveMatch = adaptiveStreams.filter((a) => a.height === p.height).sort((a, b) => (a.container === "mp4" ? -1 : 1) - (b.container === "mp4" ? -1 : 1))[0];
    if (adaptiveMatch && bestAudio) {
      const estSize = adaptiveMatch.sizeBytes && bestAudio.sizeBytes ? adaptiveMatch.sizeBytes + bestAudio.sizeBytes : adaptiveMatch.sizeBytes ?? null;
      return {
        id: p.id,
        label: `${p.label} (HD Mux)`,
        shortLabel: p.shortLabel,
        category: "video",
        container: "mp4",
        resolution: adaptiveMatch.qualityLabel || p.resolution,
        fps: adaptiveMatch.fps,
        sizeBytes: estSize,
        sourceUrl: adaptiveMatch.url,
        audioUrl: bestAudio.url,
        directMatch: true,
        needsTool: false
      };
    }
    return {
      id: p.id,
      label: p.label,
      shortLabel: p.shortLabel,
      category: "video",
      container: "mp4",
      resolution: p.resolution,
      sizeBytes: null,
      sourceUrl: bestCombinedVideoUrl,
      directMatch: false,
      needsTool: !bestMuxed && adaptiveStreams.length === 0
    };
  });
  if (bestMuxed && !videoFormats.some((f) => f.directMatch)) {
    videoFormats.unshift({
      id: "source_orig",
      label: `Combined Stream (${bestMuxed.qualityLabel || "MP4"})`,
      shortLabel: bestMuxed.qualityLabel ? `${bestMuxed.qualityLabel} MP4` : "Direct MP4",
      category: "video",
      container: "mp4",
      resolution: bestMuxed.qualityLabel || "Native",
      fps: bestMuxed.fps,
      sizeBytes: bestMuxed.sizeBytes ?? null,
      sourceUrl: bestMuxed.url,
      directMatch: true,
      needsTool: false
    });
  }
  const audioFormats = [
    {
      id: "audio_320",
      label: "High Audio (320kbps MP3)",
      shortLabel: "MP3 320k",
      category: "audio",
      container: "mp3",
      bitrate: "320 kbps",
      sizeBytes: bestAudio?.sizeBytes ?? null,
      sourceUrl: bestAudio?.url || bestMuxed?.url || void 0,
      directMatch: Boolean(bestAudio?.url),
      needsTool: !bestAudio?.url && !bestMuxed?.url
    },
    {
      id: "audio_128",
      label: "Standard Audio (128kbps MP3)",
      shortLabel: "MP3 128k",
      category: "audio",
      container: "mp3",
      bitrate: "128 kbps",
      sizeBytes: lowAudio?.sizeBytes ?? null,
      sourceUrl: lowAudio?.url || bestAudio?.url || bestMuxed?.url || void 0,
      directMatch: Boolean(lowAudio?.url),
      needsTool: !lowAudio?.url && !bestMuxed?.url
    }
  ];
  if (bestAudio) {
    audioFormats.push({
      id: "audio_m4a",
      label: `Direct Audio (${bestAudio.bitrate || "Best"})`,
      shortLabel: `${bestAudio.container.toUpperCase()} Best`,
      category: "audio",
      container: bestAudio.container,
      bitrate: bestAudio.bitrate,
      sizeBytes: bestAudio.sizeBytes ?? null,
      sourceUrl: bestAudio.url,
      directMatch: true,
      needsTool: false
    });
  }
  return [
    ...videoFormats,
    ...audioFormats,
    {
      id: "image_orig",
      label: "HD Thumbnail (JPG)",
      shortLabel: "Cover IMG",
      category: "image",
      container: "jpg",
      resolution: "1280\xD7720",
      sourceUrl: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      directMatch: true,
      needsTool: false
    }
  ];
}
async function tryServerPipedYouTube(urlStr, attempts) {
  const videoId = extractYouTubeVideoId(urlStr);
  if (!videoId) return { result: null, hasVideo: false };
  const probes = await Promise.all(
    SERVER_PIPED_INSTANCES.map(async (base) => {
      const host = new URL(base).hostname;
      try {
        const { response } = await safeFetch(
          `${base}/streams/${videoId}`,
          { headers: { Accept: "application/json" } },
          2,
          3500
        );
        if (!response.ok) return { probe: null, hasVideo: false, note: `${host}: HTTP ${response.status}` };
        const d = await serverSafeJson(response);
        if (!d || d.error) return { probe: null, hasVideo: false, note: `${host}: unavailable` };
        const videoStreams = Array.isArray(d.videoStreams) ? d.videoStreams : [];
        const audioStreams = Array.isArray(d.audioStreams) ? d.audioStreams : [];
        const muxed = videoStreams.filter((v) => {
          if (v?.videoOnly !== false) return false;
          if (typeof v?.url !== "string" || !/^https?:\/\//i.test(v.url)) return false;
          if (isServerManifestUrl(v.url)) return false;
          const mime = String(v.mimeType || v.format || "").toLowerCase();
          if (mime.startsWith("audio/")) return false;
          const itag = extractServerItag(v.url);
          const isMp4 = mime.includes("mp4") || itag !== null && SERVER_PROGRESSIVE_MP4_ITAGS.has(itag);
          if (!isMp4) return false;
          return itag === null || SERVER_PROGRESSIVE_MP4_ITAGS.has(itag);
        }).map((v) => {
          const url = String(v.url);
          const itag = extractServerItag(url);
          const height = (typeof v.height === "number" && v.height > 0 ? v.height : 0) || parseServerHeight(v.quality) || serverHeightForItag(itag);
          return {
            url,
            height,
            itag,
            qualityLabel: v.quality ? String(v.quality) : height > 0 ? `${height}p` : void 0,
            fps: typeof v.fps === "number" ? v.fps : void 0,
            sizeBytes: typeof v.contentLength === "number" && v.contentLength > 0 ? v.contentLength : null
          };
        });
        const adaptiveVideos = videoStreams.filter((v) => {
          if (v?.videoOnly !== true) return false;
          if (typeof v?.url !== "string" || !/^https?:\/\//i.test(v.url)) return false;
          if (isServerManifestUrl(v.url)) return false;
          const mime = String(v.mimeType || v.format || "").toLowerCase();
          if (mime.startsWith("audio/")) return false;
          return true;
        }).map((v) => {
          const url = String(v.url);
          const itag = extractServerItag(url);
          const mime = String(v.mimeType || v.format || "").toLowerCase();
          const height = (typeof v.height === "number" && v.height > 0 ? v.height : 0) || parseServerHeight(v.quality) || serverHeightForItag(itag);
          return {
            url,
            height,
            container: mime.includes("mp4") ? "mp4" : "webm",
            qualityLabel: v.quality ? String(v.quality) : height > 0 ? `${height}p` : void 0,
            fps: typeof v.fps === "number" ? v.fps : void 0,
            sizeBytes: typeof v.contentLength === "number" && v.contentLength > 0 ? v.contentLength : null
          };
        }).filter((v) => v.height > 0);
        const audioSorted = audioStreams.filter((a) => typeof a?.url === "string" && /^https?:\/\//i.test(a.url) && !isServerManifestUrl(a.url)).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0)).map((a) => ({
          url: String(a.url),
          container: String(a.format || "m4a").toLowerCase().includes("webm") ? "webm" : "m4a",
          bitrate: a.quality ? String(a.quality) : void 0,
          sizeBytes: typeof a.contentLength === "number" && a.contentLength > 0 ? a.contentLength : null
        }));
        if (muxed.length === 0 && adaptiveVideos.length === 0 && audioSorted.length === 0) {
          return { probe: null, hasVideo: false, note: `${host}: no streams` };
        }
        const title = sanitizeFilename(d.title || "YouTube Video");
        const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const formats = buildServerYouTubeLadder(muxed, audioSorted, videoId, adaptiveVideos);
        const hasMuxedVideo = muxed.length > 0 || adaptiveVideos.length > 0 && audioSorted.length > 0;
        const bestSize = [...muxed].sort((a, b) => b.height - a.height)[0]?.sizeBytes ?? [...adaptiveVideos].sort((a, b) => b.height - a.height)[0]?.sizeBytes ?? audioSorted[0]?.sizeBytes ?? null;
        const probe = {
          url: urlStr,
          platform: "youtube",
          platformName: "YouTube",
          title,
          author: d.uploader || "YouTube",
          durationSec: typeof d.duration === "number" && d.duration > 0 ? d.duration : null,
          thumbnailUrl: thumb,
          category: "video",
          isDirectMedia: hasMuxedVideo,
          supportsRanges: true,
          contentType: hasMuxedVideo ? "video/mp4" : "audio/mp4",
          contentLength: bestSize,
          suggestedFilename: `${title}.mp4`,
          formats,
          engineUsed: "piped",
          serverUsed: host,
          extractionTrace: [],
          canDownloadDirectly: true,
          note: hasMuxedVideo ? `Combined YouTube MP4 & audio streams extracted via ${host}.` : `Audio stream extracted via ${host} (no combined MP4 returned by backups).`
        };
        return { probe, hasVideo: hasMuxedVideo, note: hasMuxedVideo ? `${host}: connected` : `${host}: audio-only` };
      } catch {
        return { probe: null, hasVideo: false, note: `${host}: unreachable` };
      }
    })
  );
  for (const p of probes) attempts.push(p.note);
  const videoHit = probes.find((p) => p.hasVideo && p.probe);
  if (videoHit?.probe) {
    videoHit.probe.extractionTrace = [...attempts];
    return { result: videoHit.probe, hasVideo: true };
  }
  const audioHit = probes.find((p) => p.probe);
  if (audioHit?.probe) {
    audioHit.probe.extractionTrace = [...attempts];
    return { result: audioHit.probe, hasVideo: false };
  }
  return { result: null, hasVideo: false };
}
async function tryServerInvidiousYouTube(urlStr, attempts) {
  const videoId = extractYouTubeVideoId(urlStr);
  if (!videoId) return { result: null, hasVideo: false };
  const hosts = (await discoverServerInvidiousHosts()).slice(0, 4);
  const probes = await Promise.all(
    hosts.map(async (base) => {
      const host = new URL(base).hostname;
      try {
        const { response } = await safeFetch(
          `${base}/api/v1/videos/${videoId}`,
          { headers: { Accept: "application/json" } },
          2,
          3500
        );
        if (!response.ok) return { probe: null, hasVideo: false, note: `${host}: HTTP ${response.status}` };
        const d = await serverSafeJson(response);
        if (!d || d.error) return { probe: null, hasVideo: false, note: `${host}: unavailable` };
        const formatStreams = Array.isArray(d.formatStreams) ? d.formatStreams : [];
        const adaptiveFormats = Array.isArray(d.adaptiveFormats) ? d.adaptiveFormats : [];
        const muxed = formatStreams.filter((v) => {
          if (typeof v?.url !== "string" || !/^https?:\/\//i.test(v.url)) return false;
          if (isServerManifestUrl(v.url)) return false;
          const typeStr = String(v?.container || v?.type || "").toLowerCase();
          const itag = v?.itag ? String(v.itag) : extractServerItag(v.url);
          const isProgressive = itag !== null && SERVER_PROGRESSIVE_MP4_ITAGS.has(itag);
          if (!typeStr.includes("mp4") && !isProgressive) return false;
          if (typeStr.startsWith("audio/")) return false;
          if (typeStr.includes("codecs=") && !typeStr.includes("mp4a") && !isProgressive) return false;
          return true;
        }).map((v) => {
          const url = String(v.url);
          const itag = v?.itag ? String(v.itag) : extractServerItag(url);
          const height = parseServerHeight(v.qualityLabel || v.quality) || serverHeightForItag(itag);
          return {
            url,
            height,
            itag,
            qualityLabel: v.qualityLabel || v.quality ? String(v.qualityLabel || v.quality) : height > 0 ? `${height}p` : void 0,
            fps: typeof v.fps === "number" ? v.fps : void 0,
            sizeBytes: v.clen && /^\d+$/.test(String(v.clen)) ? Number(v.clen) : null
          };
        });
        const adaptiveVideos = adaptiveFormats.filter(
          (v) => typeof v?.url === "string" && /^https?:\/\//i.test(v.url) && !isServerManifestUrl(v.url) && String(v?.type || "").startsWith("video/")
        ).map((v) => {
          const url = String(v.url);
          const itag = v?.itag ? String(v.itag) : extractServerItag(url);
          const typeStr = String(v?.container || v?.type || "").toLowerCase();
          const height = parseServerHeight(v.qualityLabel || v.quality) || serverHeightForItag(itag);
          return {
            url,
            height,
            container: typeStr.includes("mp4") ? "mp4" : "webm",
            qualityLabel: v.qualityLabel || v.quality ? String(v.qualityLabel || v.quality) : height > 0 ? `${height}p` : void 0,
            fps: typeof v.fps === "number" ? v.fps : void 0,
            sizeBytes: v.clen && /^\d+$/.test(String(v.clen)) ? Number(v.clen) : null
          };
        }).filter((v) => v.height > 0);
        const audioStreams = adaptiveFormats.filter(
          (a) => typeof a?.url === "string" && /^https?:\/\//i.test(a.url) && !isServerManifestUrl(a.url) && String(a?.type || "").startsWith("audio/")
        ).sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0)).map((a) => {
          const isWebm = String(a.container || a.type || "").toLowerCase().includes("webm");
          return {
            url: String(a.url),
            container: isWebm ? "webm" : "m4a",
            bitrate: a.bitrate ? `${Math.round(Number(a.bitrate) / 1e3)}k` : void 0,
            sizeBytes: a.clen && /^\d+$/.test(String(a.clen)) ? Number(a.clen) : null
          };
        });
        if (muxed.length === 0 && adaptiveVideos.length === 0 && audioStreams.length === 0) {
          return { probe: null, hasVideo: false, note: `${host}: no streams` };
        }
        const title = sanitizeFilename(d.title || "YouTube Video");
        const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        const formats = buildServerYouTubeLadder(muxed, audioStreams, videoId, adaptiveVideos);
        const hasMuxedVideo = muxed.length > 0 || adaptiveVideos.length > 0 && audioStreams.length > 0;
        const bestSize = [...muxed].sort((a, b) => b.height - a.height)[0]?.sizeBytes ?? [...adaptiveVideos].sort((a, b) => b.height - a.height)[0]?.sizeBytes ?? audioStreams[0]?.sizeBytes ?? null;
        const probe = {
          url: urlStr,
          platform: "youtube",
          platformName: "YouTube",
          title,
          author: d.author || "YouTube",
          durationSec: typeof d.lengthSeconds === "number" && d.lengthSeconds > 0 ? d.lengthSeconds : null,
          thumbnailUrl: thumb,
          category: "video",
          isDirectMedia: hasMuxedVideo,
          supportsRanges: true,
          contentType: hasMuxedVideo ? "video/mp4" : "audio/mp4",
          contentLength: bestSize,
          suggestedFilename: `${title}.mp4`,
          formats,
          engineUsed: "invidious",
          serverUsed: host,
          extractionTrace: [],
          canDownloadDirectly: true,
          note: hasMuxedVideo ? `Combined YouTube MP4 & audio streams extracted via Invidious (${host}).` : `Audio stream extracted via Invidious (${host}) (no combined MP4 returned by backups).`
        };
        return { probe, hasVideo: hasMuxedVideo, note: hasMuxedVideo ? `${host}: connected` : `${host}: audio-only` };
      } catch {
        return { probe: null, hasVideo: false, note: `${host}: unreachable` };
      }
    })
  );
  for (const p of probes) attempts.push(p.note);
  const videoHit = probes.find((p) => p.hasVideo && p.probe);
  if (videoHit?.probe) {
    videoHit.probe.extractionTrace = [...attempts];
    return { result: videoHit.probe, hasVideo: true };
  }
  const audioHit = probes.find((p) => p.probe);
  if (audioHit?.probe) {
    audioHit.probe.extractionTrace = [...attempts];
    return { result: audioHit.probe, hasVideo: false };
  }
  return { result: null, hasVideo: false };
}
function buildServerCobaltProbe(d, urlStr, platform, host, attempts) {
  if (!d || d.status === "error") return null;
  if ((d.status === "tunnel" || d.status === "redirect" || d.status === "stream") && typeof d.url === "string" && /^https?:\/\//i.test(d.url)) {
    const title = sanitizeFilename(
      typeof d.filename === "string" ? d.filename.replace(/\.[a-z0-9]{2,5}$/i, "") : `${platform.name} Media`
    );
    const container = typeof d.filename === "string" && d.filename.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() || "mp4";
    const detectedCategory = ["mp3", "m4a", "wav", "ogg", "opus"].includes(container) ? "audio" : ["jpg", "jpeg", "png", "webp", "gif"].includes(container) ? "image" : "video";
    if (platform.id === "youtube" && detectedCategory === "image") {
      return null;
    }
    const category = detectedCategory;
    return {
      url: urlStr,
      platform: platform.id,
      platformName: platform.name,
      title,
      author: platform.name,
      durationSec: null,
      thumbnailUrl: null,
      category,
      isDirectMedia: true,
      supportsRanges: true,
      contentType: category === "audio" ? "audio/mpeg" : category === "image" ? "image/jpeg" : "video/mp4",
      contentLength: null,
      suggestedFilename: `${title}.${container}`,
      formats: buildStandardFormats(category, d.url, container, null, false, null),
      engineUsed: "cobalt",
      serverUsed: host,
      extractionTrace: [...attempts],
      canDownloadDirectly: true,
      note: `Direct stream extracted via ${host}.`
    };
  }
  if (d.status === "picker" && Array.isArray(d.picker) && d.picker.length > 0) {
    const firstVideo = d.picker.find((p) => p?.type === "video" && typeof p?.url === "string");
    const first = firstVideo || d.picker.find((p) => typeof p?.url === "string");
    if (!first) return null;
    const isPhoto = first.type === "photo";
    if (platform.id === "youtube" && isPhoto) return null;
    const category = isPhoto ? "image" : "video";
    const container = isPhoto ? "jpg" : "mp4";
    const thumb = typeof first.thumb === "string" ? first.thumb : isPhoto ? first.url : null;
    const title = sanitizeFilename(`${platform.name} ${isPhoto ? "Photo" : "Video"}`);
    return {
      url: urlStr,
      platform: platform.id,
      platformName: platform.name,
      title,
      author: platform.name,
      durationSec: null,
      thumbnailUrl: thumb,
      category,
      isDirectMedia: true,
      supportsRanges: true,
      contentType: isPhoto ? "image/jpeg" : "video/mp4",
      contentLength: null,
      suggestedFilename: `${title}.${container}`,
      formats: d.picker.filter((p) => typeof p?.url === "string").slice(0, 8).map((p, idx) => ({
        id: `picker_${idx}`,
        label: `${p.type === "photo" ? "Photo" : "Video"} #${idx + 1}`,
        shortLabel: `${p.type === "photo" ? "Photo" : "Video"} ${idx + 1}`,
        category: p.type === "photo" ? "image" : "video",
        container: p.type === "photo" ? "jpg" : "mp4",
        sourceUrl: p.url,
        directMatch: idx === 0,
        needsTool: false
      })),
      engineUsed: "cobalt",
      serverUsed: host,
      extractionTrace: [...attempts],
      canDownloadDirectly: true,
      note: `Extracted ${d.picker.length} media item(s) via ${host}.`
    };
  }
  return null;
}
async function tryServerCobalt(urlStr, platform, customCobaltUrl, attempts) {
  const candidates = [];
  const rawList = [
    { raw: customCobaltUrl, allowV7: true },
    { raw: process.env.COBALT_API_URL, allowV7: true },
    { raw: "https://api.cobalt.tools/", allowV7: false },
    { raw: "https://cobalt-backend.canine.tools/", allowV7: false },
    { raw: "https://capi.3kh0.net/", allowV7: false }
  ];
  for (const item of rawList) {
    if (!item.raw || !item.raw.trim()) continue;
    try {
      const valid = await validatePublicHttpUrl(item.raw.trim());
      if (!valid.pathname.endsWith("/")) valid.pathname += "/";
      const s = valid.toString();
      if (!candidates.some((c) => c.url === s)) candidates.push({ url: s, allowV7: item.allowV7 });
    } catch {
    }
  }
  for (const candidate of candidates) {
    const endpoint = candidate.url;
    const host = new URL(endpoint).hostname;
    try {
      const { response } = await safeFetch(
        endpoint,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            url: urlStr,
            videoQuality: "max",
            audioFormat: "mp3",
            filenameStyle: "pretty"
          })
        },
        2,
        4e3
      );
      const d = await serverSafeJson(response);
      if (d) {
        if (d.status === "error") {
          const code = typeof d.error?.code === "string" ? d.error.code : "";
          attempts.push(`${host}: ${/auth|jwt|turnstile|api_key/i.test(code) ? "auth required" : code || "error"}`);
          continue;
        }
        const hit = buildServerCobaltProbe(d, urlStr, platform, host, [...attempts, `${host}: connected`]);
        if (hit) {
          attempts.push(`${host}: connected`);
          return hit;
        }
      }
      if (candidate.allowV7 && (response.status === 404 || response.status === 405)) {
        const legacyEndpoint = new URL("/api/json", endpoint).toString();
        const { response: lRes } = await safeFetch(
          legacyEndpoint,
          {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              url: urlStr,
              vQuality: "1080",
              aFormat: "mp3",
              filenamePattern: "pretty"
            })
          },
          2,
          6e3
        );
        const lData = await serverSafeJson(lRes);
        const lHit = buildServerCobaltProbe(lData, urlStr, platform, `${host} (v7)`, [
          ...attempts,
          `${host} (v7): connected`
        ]);
        if (lHit) {
          attempts.push(`${host} (v7): connected`);
          return lHit;
        }
      }
      attempts.push(`${host}: HTTP ${response.status}`);
    } catch {
      attempts.push(`${host}: unreachable`);
    }
  }
  return null;
}
async function probeMediaUrl(rawUrl, customCobaltUrl) {
  const validUrl = await validatePublicHttpUrl(rawUrl);
  const urlStr = validUrl.toString();
  const platform = detectPlatform(urlStr);
  let directHeadInfo = null;
  if (platform.id === "direct") {
    try {
      const { response, finalUrl } = await safeFetch(urlStr, { method: "HEAD" }, 5, 9e3);
      if (response.ok) {
        const ct = response.headers.get("content-type");
        const clHeader = response.headers.get("content-length");
        const cl = clHeader && /^\d+$/.test(clHeader) ? Number(clHeader) : null;
        const acceptRanges = (response.headers.get("accept-ranges") || "").toLowerCase();
        directHeadInfo = {
          contentType: ct,
          contentLength: cl,
          supportsRanges: acceptRanges.includes("bytes"),
          finalUrl
        };
      }
    } catch {
    }
    if (directHeadInfo && directHeadInfo.contentType && /^(video|audio|image)\/|application\/(octet-stream|zip|x-rar|x-7z|pdf|vnd\.android|x-msdownload|x-apple-diskimage|x-iso|gzip|x-tar|x-gzip|x-bzip2|x-xz|vnd\.microsoft|x-debian|x-rpm|epub)/i.test(
      directHeadInfo.contentType
    )) {
      const cat = guessCategoryFromContentTypeOrUrl(directHeadInfo.contentType, directHeadInfo.finalUrl);
      const ext = guessContainerFromUrlOrType(directHeadInfo.contentType, directHeadInfo.finalUrl, cat);
      const rawName = decodeURIComponent(new URL(directHeadInfo.finalUrl).pathname.split("/").pop() || "media");
      const baseTitle = sanitizeFilename(rawName.replace(/\.[a-z0-9]{2,5}$/i, "") || "Direct Media");
      const directHost = new URL(directHeadInfo.finalUrl).hostname;
      return {
        url: urlStr,
        platform: "direct",
        platformName: "Direct Link",
        title: baseTitle,
        author: directHost,
        durationSec: null,
        thumbnailUrl: cat === "image" ? directHeadInfo.finalUrl : null,
        category: cat,
        isDirectMedia: true,
        supportsRanges: directHeadInfo.supportsRanges,
        contentType: directHeadInfo.contentType,
        contentLength: directHeadInfo.contentLength,
        suggestedFilename: `${baseTitle}.${ext}`,
        formats: buildStandardFormats(cat, directHeadInfo.finalUrl, ext, directHeadInfo.contentLength, false),
        engineUsed: "direct-http",
        serverUsed: directHost,
        extractionTrace: [`${directHost}: direct HTTP`],
        canDownloadDirectly: true
      };
    }
  }
  const attempts = [];
  const ytdlp = await findYtdlp();
  if (ytdlp.path && platform.id !== "direct") {
    const info = await probeWithYtdlp(ytdlp.path, urlStr);
    if (info) {
      const title = sanitizeFilename(info.title || `${platform.name} Media`);
      const formats2 = mapYtdlpFormats(info);
      return {
        url: urlStr,
        platform: platform.id,
        platformName: platform.name,
        title,
        author: info.uploader || info.channel || platform.name,
        durationSec: typeof info.duration === "number" ? info.duration : null,
        thumbnailUrl: typeof info.thumbnail === "string" ? info.thumbnail : null,
        category: "video",
        isDirectMedia: false,
        supportsRanges: true,
        contentType: "video/mp4",
        contentLength: formats2[0]?.sizeBytes ?? null,
        suggestedFilename: `${title}.mp4`,
        formats: formats2,
        engineUsed: "yt-dlp",
        serverUsed: "Local Server (yt-dlp)",
        extractionTrace: ["Local yt-dlp: connected"],
        canDownloadDirectly: true
      };
    }
    attempts.push("Local yt-dlp: no stream");
  }
  if (platform.id === "reddit") {
    const redditResult = await tryRedditJson(urlStr);
    if (redditResult) return redditResult;
    attempts.push("www.reddit.com: no stream");
  }
  if (platform.id === "tiktok") {
    const tikResult = await tryServerTikWm(urlStr);
    if (tikResult) return tikResult;
    attempts.push("www.tikwm.com: no stream");
  }
  if (platform.id === "twitter") {
    const fxResult = await tryServerFxTwitter(urlStr);
    if (fxResult) return fxResult;
    attempts.push("api.fxtwitter.com: no stream");
  }
  let serverYtAudioBackup = null;
  if (platform.id === "youtube") {
    if (customCobaltUrl?.trim() || process.env.COBALT_API_URL?.trim()) {
      const customCobaltResult = await tryServerCobalt(urlStr, platform, customCobaltUrl, attempts);
      if (customCobaltResult) return customCobaltResult;
    }
    const [pipedResult, invResult] = await Promise.all([
      tryServerPipedYouTube(urlStr, attempts),
      tryServerInvidiousYouTube(urlStr, attempts)
    ]);
    if (pipedResult.hasVideo && pipedResult.result) return pipedResult.result;
    if (invResult.hasVideo && invResult.result) return invResult.result;
    serverYtAudioBackup = pipedResult.result || invResult.result;
  }
  if (platform.id !== "direct" && !(platform.id === "youtube" && (customCobaltUrl?.trim() || process.env.COBALT_API_URL?.trim()))) {
    const cobaltResult = await tryServerCobalt(urlStr, platform, customCobaltUrl, attempts);
    if (cobaltResult) return cobaltResult;
  }
  if (serverYtAudioBackup) {
    serverYtAudioBackup.extractionTrace = [...attempts];
    return serverYtAudioBackup;
  }
  const oembed = await tryOEmbed(platform.id, urlStr);
  if (oembed) attempts.push("oEmbed: metadata");
  const urlsToScan = [];
  if (platform.id === "instagram") {
    const m = urlStr.match(/instagram\.com\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    if (m) {
      const kind = m[1].toLowerCase() === "reels" ? "reel" : m[1].toLowerCase();
      urlsToScan.push(`https://www.instagram.com/${kind}/${m[2]}/embed/captioned/`);
    }
  }
  if (platform.id === "facebook") {
    const mob = urlStr.replace(/^https?:\/\/(?:www\.)?facebook\.com/i, "https://m.facebook.com");
    if (mob !== urlStr) urlsToScan.push(mob);
  }
  urlsToScan.push(urlStr);
  let ogTitle = null;
  let ogImage = null;
  let ogVideo = null;
  let ogSdVideo = null;
  let ogHost = new URL(urlStr).hostname;
  for (const scanUrl of urlsToScan) {
    try {
      const { response } = await safeFetch(scanUrl, { method: "GET", headers: { Accept: "text/html" } }, 4, 8e3);
      const ct = response.headers.get("content-type") || "";
      if (response.ok && ct.includes("text/html")) {
        const reader = response.body?.getReader();
        let html = "";
        if (reader) {
          const decoder = new TextDecoder();
          while (html.length < 45e4) {
            const { done, value } = await reader.read();
            if (done) break;
            html += decoder.decode(value, { stream: true });
          }
          await reader.cancel().catch(() => {
          });
        }
        const extracted = extractSocialMediaFromHtml(html);
        if (!ogTitle && extracted.title) ogTitle = extracted.title;
        if (!ogImage && extracted.imageUrl) ogImage = extracted.imageUrl;
        if (extracted.videoUrl) {
          ogVideo = extracted.videoUrl;
          ogSdVideo = extracted.sdVideoUrl;
          ogHost = new URL(scanUrl).hostname;
          attempts.push(`${ogHost}: connected`);
          break;
        }
        attempts.push(`${new URL(scanUrl).hostname}: no direct video`);
      } else {
        await response.body?.cancel().catch(() => {
        });
      }
    } catch {
      attempts.push(`${new URL(scanUrl).hostname}: unreachable`);
    }
  }
  const finalTitle = sanitizeFilename(
    oembed?.title || ogTitle || `${platform.name} Media Link`
  );
  const finalThumb = oembed?.thumbnailUrl || ogImage || null;
  const hasDirectVideo = Boolean(ogVideo && /^https?:\/\//i.test(ogVideo));
  const category = hasDirectVideo ? "video" : finalThumb && !ogVideo && platform.id === "direct" ? "image" : "video";
  const formats = buildStandardFormats(
    category,
    hasDirectVideo ? ogVideo : null,
    "mp4",
    null,
    !hasDirectVideo && !ytdlp.path,
    finalThumb
  );
  if (hasDirectVideo && ogSdVideo) {
    formats.splice(1, 0, {
      id: "720p_sd",
      label: "Standard Stream (MP4)",
      shortLabel: "SD MP4",
      category: "video",
      container: "mp4",
      resolution: "SD",
      sourceUrl: ogSdVideo,
      directMatch: false,
      needsTool: false
    });
  }
  return {
    url: urlStr,
    platform: platform.id,
    platformName: platform.name,
    title: finalTitle,
    author: oembed?.author || platform.name,
    durationSec: null,
    thumbnailUrl: finalThumb,
    category,
    isDirectMedia: hasDirectVideo,
    supportsRanges: hasDirectVideo,
    contentType: hasDirectVideo ? "video/mp4" : null,
    contentLength: null,
    suggestedFilename: `${finalTitle}.mp4`,
    formats,
    engineUsed: hasDirectVideo ? "opengraph" : oembed ? "oembed" : ogTitle ? "opengraph" : "fallback",
    serverUsed: hasDirectVideo ? `${ogHost} (direct)` : oembed ? "oEmbed (metadata)" : ogTitle ? `${ogHost} (metadata)` : "Fallback",
    extractionTrace: attempts,
    canDownloadDirectly: hasDirectVideo,
    note: hasDirectVideo ? `Direct video stream discovered via ${ogHost} and ready for multi-connection download.` : ytdlp.path ? `${platform.name} protected this link from automated inspection. Confirm it is public and retry.` : `Metadata loaded after trying ${attempts.length} fallback source(s). For protected ${platform.name} streams, add an open Cobalt API URL in Settings or install yt-dlp on the host.`
  };
}

// server/extension.ts
import fs2 from "node:fs";
import path3 from "node:path";

// server/zip.ts
var CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 4294967295;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 255] ^ c >>> 8;
  }
  return (c ^ 4294967295) >>> 0;
}
function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const safeName = entry.name.replace(/^\/+/, "");
    const nameBuf = Buffer.from(safeName, "utf8");
    const dataBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, "utf8");
    const crc = crc32(dataBuf);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(67324752, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(2048, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(21537, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, dataBuf);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(33639248, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(2048, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(21537, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + dataBuf.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(101010256, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

// src/lib/extensionCode.ts
var EXTENSION_VERSION = "4.0.0";
function normalizeExtensionOrigin(rawOrigin) {
  const candidate = rawOrigin || (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "http://localhost:3000";
    }
    return parsed.origin;
  } catch {
    return "http://localhost:3000";
  }
}
function buildManifestJson(appOrigin, hasIcon) {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  const manifest = {
    manifest_version: 3,
    name: "Salman Jatt (SJ) \u2014 IDM Video & Audio Downloader",
    version: EXTENSION_VERSION,
    description: "Header-docked IDM-style downloader for YouTube and HTML5 videos. Downloads 4K, 1440p, 1080p, 720p, 480p, 360p & MP3 fast inside the same page with zero external websites.",
    permissions: ["downloads", "webRequest", "scripting", "contextMenus", "activeTab", "storage", "tabs"],
    host_permissions: [
      "https://*.googlevideo.com/*",
      "https://*.youtube.com/*",
      "https://*.ytimg.com/*",
      "http://*/*",
      "https://*/*",
      `${safeOrigin}/*`
    ],
    background: {
      service_worker: "background.js"
    },
    action: {
      default_title: "Salman Jatt (SJ) IDM",
      default_popup: "popup.html"
    },
    content_scripts: [
      {
        matches: ["*://*.youtube.com/*"],
        js: ["page-bridge.js"],
        world: "MAIN",
        run_at: "document_start",
        all_frames: false
      },
      {
        matches: ["http://*/*", "https://*/*"],
        js: ["content.js"],
        run_at: "document_idle",
        all_frames: false
      }
    ]
  };
  if (hasIcon) {
    manifest.icons = { 192: "icon-192.png" };
  }
  return JSON.stringify(manifest, null, 2);
}
function buildPageBridgeJs() {
  return `(() => {
  'use strict';
  if (window.__sjPageBridgeInstalled) return;
  window.__sjPageBridgeInstalled = true;

  const BRIDGE_SRC = 'sj-page-bridge';
  const REQ_SRC = 'sj-content-script';

  function extractVideoId(rawUrl) {
    try {
      const u = new URL(rawUrl || location.href, location.origin);
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    } catch {}
    return null;
  }

  function formatFromItag(itag, fallback) {
    const map = {
      38: { height: 3072, container: 'mp4', mime: 'video/mp4' },
      37: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      22: { height: 720, container: 'mp4', mime: 'video/mp4' },
      59: { height: 480, container: 'mp4', mime: 'video/mp4' },
      78: { height: 480, container: 'mp4', mime: 'video/mp4' },
      18: { height: 360, container: 'mp4', mime: 'video/mp4' },
      401: { height: 2160, container: 'mp4', mime: 'video/mp4' },
      315: { height: 2160, container: 'webm', mime: 'video/webm' },
      313: { height: 2160, container: 'webm', mime: 'video/webm' },
      272: { height: 2160, container: 'webm', mime: 'video/webm' },
      400: { height: 1440, container: 'mp4', mime: 'video/mp4' },
      308: { height: 1440, container: 'webm', mime: 'video/webm' },
      271: { height: 1440, container: 'webm', mime: 'video/webm' },
      264: { height: 1440, container: 'mp4', mime: 'video/mp4' },
      399: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      299: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      137: { height: 1080, container: 'mp4', mime: 'video/mp4' },
      303: { height: 1080, container: 'webm', mime: 'video/webm' },
      248: { height: 1080, container: 'webm', mime: 'video/webm' },
      398: { height: 720, container: 'mp4', mime: 'video/mp4' },
      298: { height: 720, container: 'mp4', mime: 'video/mp4' },
      136: { height: 720, container: 'mp4', mime: 'video/mp4' },
      302: { height: 720, container: 'webm', mime: 'video/webm' },
      247: { height: 720, container: 'webm', mime: 'video/webm' },
      397: { height: 480, container: 'mp4', mime: 'video/mp4' },
      135: { height: 480, container: 'mp4', mime: 'video/mp4' },
      244: { height: 480, container: 'webm', mime: 'video/webm' },
      396: { height: 360, container: 'mp4', mime: 'video/mp4' },
      134: { height: 360, container: 'mp4', mime: 'video/mp4' },
      243: { height: 360, container: 'webm', mime: 'video/webm' },
      395: { height: 240, container: 'mp4', mime: 'video/mp4' },
      133: { height: 240, container: 'mp4', mime: 'video/mp4' },
      242: { height: 240, container: 'webm', mime: 'video/webm' },
      394: { height: 144, container: 'mp4', mime: 'video/mp4' },
      160: { height: 144, container: 'mp4', mime: 'video/mp4' },
      278: { height: 144, container: 'webm', mime: 'video/webm' },
      141: { height: 0, container: 'm4a', mime: 'audio/mp4', audio: true },
      140: { height: 0, container: 'm4a', mime: 'audio/mp4', audio: true },
      139: { height: 0, container: 'm4a', mime: 'audio/mp4', audio: true },
      251: { height: 0, container: 'webm', mime: 'audio/webm', audio: true },
      250: { height: 0, container: 'webm', mime: 'audio/webm', audio: true },
      249: { height: 0, container: 'webm', mime: 'audio/webm', audio: true },
    };
    return map[Number(itag)] || fallback || null;
  }

  function extractFromPlayerResponse(pr, sourceLabel) {
    if (!pr || !pr.streamingData) return null;
    const vd = pr.videoDetails || {};
    const sd = pr.streamingData || {};
    const progressive = Array.isArray(sd.formats) ? sd.formats : [];
    const adaptive = Array.isArray(sd.adaptiveFormats) ? sd.adaptiveFormats : [];

    const muxed = [];
    const adaptiveVideos = [];
    const audios = [];

    for (const f of progressive) {
      if (!f || !f.url || typeof f.url !== 'string') continue;
      const mime = String(f.mimeType || '');
      const meta = formatFromItag(f.itag, null);
      const height = Number(f.height) || (meta && meta.height) || 0;
      muxed.push({
        itag: Number(f.itag) || 0,
        url: f.url,
        height,
        fps: Number(f.fps) || 30,
        qualityLabel: f.qualityLabel || (height ? height + 'p' : 'MP4'),
        mimeType: mime,
        container: 'mp4',
        sizeBytes: f.contentLength ? Number(f.contentLength) : null,
        bitrate: Number(f.bitrate) || 0,
      });
    }

    for (const f of adaptive) {
      if (!f || !f.url || typeof f.url !== 'string') continue;
      const mime = String(f.mimeType || '').toLowerCase();
      const meta = formatFromItag(f.itag, null);
      if (mime.startsWith('audio/') || (meta && meta.audio)) {
        const isWebm = mime.includes('webm');
        audios.push({
          itag: Number(f.itag) || 0,
          url: f.url,
          container: isWebm ? 'webm' : 'm4a',
          mimeType: mime,
          bitrate: Number(f.bitrate) || 0,
          sizeBytes: f.contentLength ? Number(f.contentLength) : null,
          label: isWebm ? 'WebM Opus' : 'M4A AAC',
        });
      } else if (mime.startsWith('video/') || (meta && meta.height > 0)) {
        const isMp4 = mime.includes('video/mp4') || (meta && meta.container === 'mp4');
        const height = Number(f.height) || (meta && meta.height) || 0;
        const codecs = (mime.match(/codecs="([^"]+)"/) || [])[1] || '';
        const isH264 = /^avc1/i.test(codecs) || [137, 299, 136, 298, 135, 134, 133, 160, 264].includes(Number(f.itag));
        if (height > 0) {
          adaptiveVideos.push({
            itag: Number(f.itag) || 0,
            url: f.url,
            height,
            fps: Number(f.fps) || 30,
            qualityLabel: f.qualityLabel || height + 'p',
            mimeType: mime,
            container: isMp4 ? 'mp4' : 'webm',
            isMp4,
            isH264,
            bitrate: Number(f.bitrate) || 0,
            sizeBytes: f.contentLength ? Number(f.contentLength) : null,
          });
        }
      }
    }

    if (muxed.length === 0 && adaptiveVideos.length === 0 && audios.length === 0) return null;

    return {
      ok: true,
      source: sourceLabel,
      videoId: vd.videoId || extractVideoId(location.href),
      title: vd.title || document.title.replace(/\\s*-\\s*YouTube$/i, '').trim(),
      author: vd.author || 'YouTube',
      durationSec: vd.lengthSeconds ? Number(vd.lengthSeconds) : null,
      thumbnailUrl: vd.videoId ? 'https://i.ytimg.com/vi/' + vd.videoId + '/maxresdefault.jpg' : null,
      muxed,
      adaptiveVideos,
      audios,
    };
  }

  function mergePlayerExtracts(base, extra) {
    if (!base) return extra;
    if (!extra) return base;
    const seen = (arr) => new Set(arr.map((x) => x.itag + ':' + (x.height || 0) + ':' + x.container));
    const mSeen = seen(base.muxed);
    const vSeen = seen(base.adaptiveVideos);
    const aSeen = seen(base.audios);
    for (const m of extra.muxed) {
      const k = m.itag + ':' + (m.height || 0) + ':' + m.container;
      if (!mSeen.has(k)) { base.muxed.push(m); mSeen.add(k); }
    }
    for (const v of extra.adaptiveVideos) {
      const k = v.itag + ':' + (v.height || 0) + ':' + v.container;
      if (!vSeen.has(k)) { base.adaptiveVideos.push(v); vSeen.add(k); }
    }
    for (const a of extra.audios) {
      const k = a.itag + ':' + (a.height || 0) + ':' + a.container;
      if (!aSeen.has(k)) { base.audios.push(a); aSeen.add(k); }
    }
    if (!base.title && extra.title) base.title = extra.title;
    if (!base.author && extra.author) base.author = extra.author;
    if (!base.durationSec && extra.durationSec) base.durationSec = extra.durationSec;
    return base;
  }

  function getLivePlayerResponse(targetVideoId) {
    try {
      const player = document.querySelector('#movie_player');
      if (player && typeof player.getPlayerResponse === 'function') {
        const pr = player.getPlayerResponse();
        if (pr && pr.videoDetails && (!targetVideoId || pr.videoDetails.videoId === targetVideoId)) {
          return pr;
        }
      }
    } catch {}
    try {
      const init = window.ytInitialPlayerResponse;
      if (init && init.videoDetails && (!targetVideoId || init.videoDetails.videoId === targetVideoId)) {
        return init;
      }
    } catch {}
    return null;
  }

  async function fetchInnertubeClient(videoId, clientObj, label) {
    try {
      let apiKey = '';
      try {
        if (window.ytcfg && typeof window.ytcfg.get === 'function') {
          apiKey = window.ytcfg.get('INNERTUBE_API_KEY') || '';
        }
      } catch {}
      const endpoint = apiKey
        ? '/youtubei/v1/player?key=' + encodeURIComponent(apiKey)
        : '/youtubei/v1/player';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          videoId,
          context: { client: clientObj },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const json = await res.json();
      return extractFromPlayerResponse(json, label);
    } catch {
      return null;
    }
  }

  async function probeCurrentVideo(requestedVideoId) {
    const videoId = requestedVideoId || extractVideoId(location.href);
    if (!videoId) return { ok: false, error: 'Open a YouTube video page first.' };

    let merged = null;

    // 1. Instant read from live movie_player / ytInitialPlayerResponse
    const livePr = getLivePlayerResponse(videoId);
    if (livePr) {
      merged = mergePlayerExtracts(merged, extractFromPlayerResponse(livePr, 'youtube-player'));
    }

    // 2. Parallel same-origin Innertube queries with user cookies for direct plain URLs (4K/1440p/1080p/720p/M4A)
    const clients = [
      {
        label: 'innertube-android-vr',
        ctx: { clientName: 'ANDROID_VR', clientVersion: '1.60.19', deviceMake: 'Oculus', deviceModel: 'Quest 3', osName: 'Android', osVersion: '12', hl: 'en', gl: 'US' },
      },
      {
        label: 'innertube-ios',
        ctx: { clientName: 'IOS', clientVersion: '19.45.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.1.0', hl: 'en', gl: 'US' },
      },
      {
        label: 'innertube-mweb',
        ctx: { clientName: 'MWEB', clientVersion: '2.20241126.01.00', hl: 'en', gl: 'US' },
      },
    ];

    const needMore = !merged || merged.adaptiveVideos.length < 2 || merged.muxed.length === 0;
    if (needMore) {
      const results = await Promise.all(clients.map((c) => fetchInnertubeClient(videoId, c.ctx, c.label)));
      for (const r of results) {
        if (r) merged = mergePlayerExtracts(merged, r);
      }
    }

    if (!merged) {
      return { ok: false, error: 'Play the video for 1 second so YouTube loads its streams.' };
    }
    return merged;
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== REQ_SRC) return;
    if (event.data.type !== 'PROBE_YT') return;
    const reqId = event.data.reqId;
    probeCurrentVideo(event.data.videoId).then((res) => {
      window.postMessage({ source: BRIDGE_SRC, reqId, result: res }, location.origin);
    }).catch(() => {
      window.postMessage({ source: BRIDGE_SRC, reqId, result: { ok: false, error: 'Stream read failed.' } }, location.origin);
    });
  });

  // Proactively broadcast when YouTube finishes loading a video
  function broadcastCurrent() {
    const vid = extractVideoId(location.href);
    if (!vid) return;
    const live = getLivePlayerResponse(vid);
    if (!live) return;
    const parsed = extractFromPlayerResponse(live, 'youtube-live');
    if (parsed) {
      window.postMessage({ source: BRIDGE_SRC, type: 'YT_STREAMS_READY', result: parsed }, location.origin);
    }
  }
  window.addEventListener('yt-navigate-finish', () => setTimeout(broadcastCurrent, 600));
  setTimeout(broadcastCurrent, 1200);
})();
`;
}
function buildBackgroundJs(appOrigin) {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const DEFAULT_APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const EXT_VERSION = ${JSON.stringify(EXTENSION_VERSION)};
const MAX_PARALLEL_THREADS = 8;
const MAX_RAM_BYTES = 450 * 1024 * 1024; // 450 MB per stream in-memory parallel buffer
const MIN_VALID_MEDIA_BYTES = 40 * 1024; // Reject tiny HTML/error responses

// Live per-tab captured media streams (real IDM-style webRequest sniffer)
const tabStreams = new Map(); // tabId -> { video: Map<key, entry>, audio: Map<key, entry>, updatedAt }
const activeDownloads = new Map(); // jobId -> { cancelled: boolean, controllers: AbortController[] }

function normalizeAppOrigin(raw) {
  const candidate = String(raw || '').trim();
  if (!candidate) return DEFAULT_APP_ORIGIN;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_APP_ORIGIN;
    return u.origin;
  } catch {
    return DEFAULT_APP_ORIGIN;
  }
}

function getConfiguredAppOrigin() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(['sjAppOrigin'], (res) => {
        resolve(normalizeAppOrigin(res && res.sjAppOrigin));
      });
    } catch {
      resolve(DEFAULT_APP_ORIGIN);
    }
  });
}

function sanitizeName(raw, fallback) {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim()
    .replace(/\\.+$/, '')
    .slice(0, 120);
  return cleaned || fallback || 'Salman-Jatt-Video';
}

function stripRangeParams(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes('googlevideo.com')) {
      u.searchParams.delete('range');
      u.searchParams.delete('rn');
      u.searchParams.delete('rbuf');
      u.searchParams.delete('ump');
      u.searchParams.delete('srfvp');
      u.searchParams.delete('sq');
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function itagMeta(itag) {
  const m = {
    38: { kind: 'muxed', height: 3072, container: 'mp4', label: '3K Ultra HD' },
    37: { kind: 'muxed', height: 1080, container: 'mp4', label: 'Full HD 1080p' },
    22: { kind: 'muxed', height: 720, container: 'mp4', label: 'HD 720p' },
    59: { kind: 'muxed', height: 480, container: 'mp4', label: '480p' },
    78: { kind: 'muxed', height: 480, container: 'mp4', label: '480p' },
    18: { kind: 'muxed', height: 360, container: 'mp4', label: '360p' },
    401: { kind: 'video', height: 2160, container: 'mp4', label: '4K 2160p' },
    315: { kind: 'video', height: 2160, container: 'webm', label: '4K 2160p (60fps)' },
    313: { kind: 'video', height: 2160, container: 'webm', label: '4K 2160p' },
    272: { kind: 'video', height: 2160, container: 'webm', label: '4K 2160p' },
    400: { kind: 'video', height: 1440, container: 'mp4', label: '2K 1440p' },
    308: { kind: 'video', height: 1440, container: 'webm', label: '2K 1440p (60fps)' },
    271: { kind: 'video', height: 1440, container: 'webm', label: '2K 1440p' },
    264: { kind: 'video', height: 1440, container: 'mp4', label: '2K 1440p' },
    399: { kind: 'video', height: 1080, container: 'mp4', label: 'Full HD 1080p' },
    299: { kind: 'video', height: 1080, container: 'mp4', label: 'Full HD 1080p (60fps)' },
    137: { kind: 'video', height: 1080, container: 'mp4', label: 'Full HD 1080p' },
    303: { kind: 'video', height: 1080, container: 'webm', label: 'Full HD 1080p (60fps)' },
    248: { kind: 'video', height: 1080, container: 'webm', label: 'Full HD 1080p' },
    398: { kind: 'video', height: 720, container: 'mp4', label: 'HD 720p' },
    298: { kind: 'video', height: 720, container: 'mp4', label: 'HD 720p (60fps)' },
    136: { kind: 'video', height: 720, container: 'mp4', label: 'HD 720p' },
    302: { kind: 'video', height: 720, container: 'webm', label: 'HD 720p (60fps)' },
    247: { kind: 'video', height: 720, container: 'webm', label: 'HD 720p' },
    397: { kind: 'video', height: 480, container: 'mp4', label: '480p' },
    135: { kind: 'video', height: 480, container: 'mp4', label: '480p' },
    244: { kind: 'video', height: 480, container: 'webm', label: '480p' },
    396: { kind: 'video', height: 360, container: 'mp4', label: '360p' },
    134: { kind: 'video', height: 360, container: 'mp4', label: '360p' },
    243: { kind: 'video', height: 360, container: 'webm', label: '360p' },
    395: { kind: 'video', height: 240, container: 'mp4', label: '240p' },
    133: { kind: 'video', height: 240, container: 'mp4', label: '240p' },
    242: { kind: 'video', height: 240, container: 'webm', label: '240p' },
    394: { kind: 'video', height: 144, container: 'mp4', label: '144p' },
    160: { kind: 'video', height: 144, container: 'mp4', label: '144p' },
    278: { kind: 'video', height: 144, container: 'webm', label: '144p' },
    141: { kind: 'audio', height: 0, container: 'm4a', label: 'M4A High (256k)' },
    140: { kind: 'audio', height: 0, container: 'm4a', label: 'M4A AAC (128k)' },
    139: { kind: 'audio', height: 0, container: 'm4a', label: 'M4A Low (48k)' },
    251: { kind: 'audio', height: 0, container: 'webm', label: 'Opus High (160k)' },
    250: { kind: 'audio', height: 0, container: 'webm', label: 'Opus (70k)' },
    249: { kind: 'audio', height: 0, container: 'webm', label: 'Opus (50k)' },
  };
  return m[Number(itag)] || null;
}

function getOrCreateTabBucket(tabId) {
  let b = tabStreams.get(tabId);
  if (!b) {
    b = { video: new Map(), audio: new Map(), updatedAt: Date.now() };
    tabStreams.set(tabId, b);
  }
  return b;
}

// Live IDM network sniffer across all websites
try {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (!details || details.tabId < 0 || !details.url) return;
      const raw = details.url;
      if (!/^https?:\\/\\//i.test(raw)) return;
      if (/\\.m3u8|\\.mpd|\\.ts(\\?|$)|\\.m4s(\\?|$)|favicon|doubleclick|googlesyndication/i.test(raw)) return;

      // YouTube googlevideo.com capture
      if (raw.includes('googlevideo.com/videoplayback')) {
        try {
          const u = new URL(raw);
          const itag = Number(u.searchParams.get('itag') || 0);
          const mime = (u.searchParams.get('mime') || '').toLowerCase();
          const clen = Number(u.searchParams.get('clen') || 0) || null;
          const cleanUrl = stripRangeParams(raw);
          const meta = itagMeta(itag);
          const bucket = getOrCreateTabBucket(details.tabId);
          bucket.updatedAt = Date.now();
          if (mime.startsWith('audio/') || (meta && meta.kind === 'audio')) {
            const key = 'itag-' + (itag || mime);
            bucket.audio.set(key, {
              itag,
              url: cleanUrl,
              container: (meta && meta.container) || (mime.includes('webm') ? 'webm' : 'm4a'),
              label: (meta && meta.label) || 'Audio',
              sizeBytes: clen,
              ts: Date.now(),
            });
          } else {
            const key = 'itag-' + (itag || mime);
            bucket.video.set(key, {
              itag,
              url: cleanUrl,
              height: (meta && meta.height) || 0,
              container: (meta && meta.container) || (mime.includes('webm') ? 'webm' : 'mp4'),
              label: (meta && meta.label) || 'Video',
              muxed: Boolean(meta && meta.kind === 'muxed'),
              sizeBytes: clen,
              ts: Date.now(),
            });
          }
        } catch {}
        return;
      }

      // Generic HTML5 direct MP4 / WebM / M4A / MP3 capture on any site
      const extMatch = raw.split('?')[0].match(/\\.(mp4|webm|m4a|mp3|mov)$/i);
      if (extMatch) {
        const ext = extMatch[1].toLowerCase();
        const isAudio = ext === 'mp3' || ext === 'm4a';
        const bucket = getOrCreateTabBucket(details.tabId);
        bucket.updatedAt = Date.now();
        const key = raw.split('?')[0];
        if (isAudio) {
          bucket.audio.set(key, { itag: 0, url: raw, container: ext, label: ext.toUpperCase() + ' Audio', sizeBytes: null, ts: Date.now() });
        } else {
          bucket.video.set(key, { itag: 0, url: raw, height: 0, container: ext, label: 'Captured ' + ext.toUpperCase(), muxed: true, sizeBytes: null, ts: Date.now() });
        }
      }
    },
    { urls: ['<all_urls>'] }
  );
} catch {}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStreams.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info && info.url && /youtube\\.com\\/watch/i.test(info.url)) {
    const old = tabStreams.get(tabId);
    if (old && Date.now() - old.updatedAt > 2000) {
      tabStreams.delete(tabId);
    }
  }
});

function isBadContentType(ct, isMedia) {
  const lower = String(ct || '').toLowerCase();
  if (!lower) return false;
  if (lower.startsWith('text/html') || lower.startsWith('application/xhtml')) return true;
  if (isMedia && (lower.startsWith('text/plain') || lower.startsWith('application/json') || lower.startsWith('application/xml') || lower.startsWith('text/xml') || lower.includes('mpegurl') || lower.includes('dash+xml'))) {
    return true;
  }
  return false;
}

function notifyProgress(tabId, payload) {
  if (typeof tabId === 'number' && tabId >= 0) {
    chrome.tabs.sendMessage(tabId, { type: 'SJ_DL_PROGRESS', ...payload }).catch(() => {});
  }
  chrome.runtime.sendMessage({ type: 'SJ_DL_PROGRESS', ...payload }).catch(() => {});
}

// Fast 1-byte Range probe to discover real Content-Length & Range support (bypasses servers that block HEAD)
async function probeStreamMeta(url, signal) {
  let totalBytes = 0;
  let supportsRanges = false;
  let contentType = '';
  try {
    const r = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
      signal,
    });
    if (r.status === 206) {
      contentType = r.headers.get('content-type') || '';
      const cr = r.headers.get('content-range') || '';
      const m = cr.match(/\\/(\\d+)$/);
      if (m) totalBytes = Number(m[1]);
      supportsRanges = totalBytes >= 128 * 1024;
      await r.body?.cancel().catch(() => {});
      return { ok: true, status: 206, totalBytes, supportsRanges, contentType };
    }
    if (r.ok) {
      contentType = r.headers.get('content-type') || '';
      const cl = r.headers.get('content-length');
      if (cl && /^\\d+$/.test(cl)) totalBytes = Number(cl);
      const ar = (r.headers.get('accept-ranges') || '').toLowerCase();
      supportsRanges = ar.includes('bytes') && totalBytes >= 256 * 1024;
      await r.body?.cancel().catch(() => {});
      return { ok: true, status: 200, totalBytes, supportsRanges, contentType };
    }
    return { ok: false, status: r.status, totalBytes: 0, supportsRanges: false, contentType: '' };
  } catch (err) {
    return { ok: false, status: 0, totalBytes: 0, supportsRanges: false, contentType: '', error: err && err.message };
  }
}

// Parallel multi-connection IDM Range downloader returning a single ArrayBuffer
async function downloadMultiThread(url, threads, state, onBytes) {
  const ac = new AbortController();
  state.controllers.push(ac);
  const meta = await probeStreamMeta(url, ac.signal);
  if (!meta.ok) {
    throw new Error(meta.status ? 'HTTP ' + meta.status : (meta.error || 'Stream unreachable'));
  }
  if (isBadContentType(meta.contentType, true)) {
    throw new Error('Upstream returned HTML/text instead of media.');
  }
  if (meta.totalBytes > 0 && meta.totalBytes < 1024) {
    throw new Error('Stream returned empty data.');
  }

  // Huge file > 450 MB: caller will verify & hand off to chrome.downloads directly
  if (meta.totalBytes > MAX_RAM_BYTES) {
    return { tooLargeForRam: true, totalBytes: meta.totalBytes, contentType: meta.contentType };
  }

  // Single-stream fallback when Range isn't supported or file is tiny
  if (!meta.supportsRanges || meta.totalBytes <= 0) {
    const res = await fetch(url, { method: 'GET', signal: ac.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const ct = res.headers.get('content-type') || meta.contentType;
    if (isBadContentType(ct, true)) throw new Error('Non-media response');
    const reader = res.body ? res.body.getReader() : null;
    if (!reader) {
      const ab = await res.arrayBuffer();
      onBytes(ab.byteLength, ab.byteLength);
      return { buffer: ab, contentType: ct, totalBytes: ab.byteLength, threadsUsed: 1 };
    }
    const parts = [];
    let got = 0;
    while (true) {
      if (state.cancelled) throw new Error('Cancelled');
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        parts.push(value);
        got += value.byteLength;
        onBytes(got, meta.totalBytes || got);
      }
    }
    const merged = new Uint8Array(got);
    let offset = 0;
    for (const p of parts) { merged.set(p, offset); offset += p.byteLength; }
    return { buffer: merged.buffer, contentType: ct, totalBytes: got, threadsUsed: 1 };
  }

  // True parallel IDM Range segmentation (up to 8 threads)
  const segCount = Math.min(Math.max(1, threads || MAX_PARALLEL_THREADS), MAX_PARALLEL_THREADS, Math.max(2, Math.ceil(meta.totalBytes / (512 * 1024))));
  const chunkSize = Math.floor(meta.totalBytes / segCount);
  const segGot = new Array(segCount).fill(0);
  const merged = new Uint8Array(meta.totalBytes);

  const worker = async (idx) => {
    const start = idx * chunkSize;
    const end = idx === segCount - 1 ? meta.totalBytes - 1 : (idx + 1) * chunkSize - 1;
    let attempt = 0;
    while (attempt < 3) {
      attempt++;
      if (state.cancelled) throw new Error('Cancelled');
      const pos = start + segGot[idx];
      if (pos > end) return;
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: { Range: 'bytes=' + pos + '-' + end },
          signal: ac.signal,
        });
        if (res.status !== 206 && res.status !== 200) throw new Error('HTTP ' + res.status);
        if (!res.body) throw new Error('Empty body');
        const reader = res.body.getReader();
        while (true) {
          if (state.cancelled) throw new Error('Cancelled');
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            const writeAt = start + segGot[idx];
            const remaining = end - writeAt + 1;
            const take = Math.min(value.byteLength, remaining);
            if (take > 0) {
              merged.set(take === value.byteLength ? value : value.subarray(0, take), writeAt);
              segGot[idx] += take;
              let totalGot = 0;
              for (let i = 0; i < segCount; i++) totalGot += segGot[i];
              onBytes(totalGot, meta.totalBytes);
            }
            if (segGot[idx] >= end - start + 1) {
              await reader.cancel().catch(() => {});
              return;
            }
          }
        }
        if (segGot[idx] >= end - start + 1) return;
      } catch (err) {
        if (state.cancelled || attempt >= 3) throw err;
        await new Promise((r) => setTimeout(r, 300 * attempt));
      }
    }
  };

  await Promise.all(Array.from({ length: segCount }, (_, i) => worker(i)));
  return { buffer: merged.buffer, contentType: meta.contentType, totalBytes: meta.totalBytes, threadsUsed: segCount };
}

function validateMediaBuffer(buffer, filename) {
  if (!buffer || buffer.byteLength < MIN_VALID_MEDIA_BYTES) {
    return 'Downloaded file was too small to be playable media.';
  }
  const head = new Uint8Array(buffer, 0, Math.min(64, buffer.byteLength));
  const txt = new TextDecoder('utf-8', { fatal: false }).decode(head).trimStart().toLowerCase();
  if (
    txt.startsWith('<!doctype') ||
    txt.startsWith('<html') ||
    txt.startsWith('<?xml') ||
    txt.startsWith('<error') ||
    txt.startsWith('{') ||
    txt.startsWith('[') ||
    txt.startsWith('#extm3u')
  ) {
    return 'Upstream returned an error page instead of media.';
  }
  if (/\\.(mp4|m4a|mov|m4v)$/i.test(filename) && head.length >= 8) {
    const box = String.fromCharCode(head[4], head[5], head[6], head[7]);
    if (!['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'styp'].includes(box)) {
      return 'Invalid MP4 container header.';
    }
  }
  return null;
}

// Convert ArrayBuffer to base64 in safe chunks for passing to content.js blob saver
function arrayBufferToDataUrl(buffer, mime) {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return 'data:' + (mime || 'application/octet-stream') + ';base64,' + btoa(binary);
}

// Saves a verified Blob using chrome.downloads (data URL) or content-script Blob URL \u2014 NEVER a broken raw URL!
async function saveVerifiedBuffer(tabId, buffer, mime, filename) {
  // Prefer sending directly via content script Blob URL (fast, zero base64 bloat) \u2014 fall back to data URL for small files
  if (typeof tabId === 'number' && tabId >= 0) {
    try {
      const ok = await new Promise((resolve) => {
        // Send in 8MB slices so chrome.runtime message limit is never exceeded
        const id = 'sv-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
        const bytes = new Uint8Array(buffer);
        const sliceSize = 6 * 1024 * 1024; // 6 MB raw (~8 MB base64? actually array is fine up to ~32MB; use base64 slices)
        const totalChunks = Math.max(1, Math.ceil(bytes.length / sliceSize));
        let idx = 0;
        const sendNext = () => {
          if (idx >= totalChunks) {
            chrome.tabs.sendMessage(tabId, { type: 'SJ_SAVE_COMMIT', id, filename, mime: mime || 'application/octet-stream' }, (resp) => {
              resolve(Boolean(!chrome.runtime.lastError && resp && resp.ok));
            });
            return;
          }
          const start = idx * sliceSize;
          const end = Math.min(bytes.length, start + sliceSize);
          const sub = bytes.subarray(start, end);
          let binary = '';
          const step = 0x8000;
          for (let i = 0; i < sub.length; i += step) {
            binary += String.fromCharCode.apply(null, sub.subarray(i, i + step));
          }
          chrome.tabs.sendMessage(tabId, { type: 'SJ_SAVE_CHUNK', id, index: idx, b64: btoa(binary) }, (resp) => {
            if (chrome.runtime.lastError || !resp || !resp.ok) {
              resolve(false);
              return;
            }
            idx++;
            sendNext();
          });
        };
        sendNext();
      });
      if (ok) return true;
    } catch {}
  }

  // Fallback for small files (< 24 MB) directly via chrome.downloads data URL (still 100% verified, zero .txt!)
  if (buffer.byteLength <= 24 * 1024 * 1024) {
    const dataUrl = arrayBufferToDataUrl(buffer, mime || 'application/octet-stream');
    return new Promise((resolve) => {
      chrome.downloads.download({ url: dataUrl, filename, conflictAction: 'uniquify', saveAs: false }, (id) => {
        resolve(Boolean(!chrome.runtime.lastError && typeof id === 'number'));
      });
    });
  }
  return false;
}

// Verified direct handoff for huge files (>450 MB): ONLY calls chrome.downloads after HEAD/Range confirms real video/audio!
async function downloadHugeVerifiedStream(url, filename) {
  const meta = await probeStreamMeta(url);
  if (!meta.ok || isBadContentType(meta.contentType, true)) {
    return { ok: false, message: 'Large stream could not be verified directly.' };
  }
  return new Promise((resolve) => {
    chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false }, (id) => {
      if (chrome.runtime.lastError || typeof id !== 'number') {
        resolve({ ok: false, message: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'Download blocked.' });
      } else {
        resolve({ ok: true, downloadId: id });
      }
    });
  });
}

async function tryServerMux(appOrigin, videoBuffer, audioBuffer, title, mode, state, onStatus) {
  const safeBase = sanitizeName(title, 'Salman-Jatt-Video');
  const sessionRes = await fetch(appOrigin + '/api/mux/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: safeBase, mode }),
  });
  if (!sessionRes.ok) return null;
  const ct = (sessionRes.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('json')) return null;
  const session = await sessionRes.json();
  if (!session || !session.id) return null;

  onStatus('Merging HD Video + Audio (FFmpeg)\u2026', 92);
  if (videoBuffer) {
    const vRes = await fetch(appOrigin + '/api/mux/' + session.id + '/video', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: videoBuffer,
    });
    if (!vRes.ok) return null;
  }
  if (audioBuffer) {
    const aRes = await fetch(appOrigin + '/api/mux/' + session.id + '/audio', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: audioBuffer,
    });
    if (!aRes.ok) return null;
  }
  if (state.cancelled) return null;

  const mergeRes = await fetch(appOrigin + '/api/mux/' + session.id + '/merge', { method: 'POST' });
  if (!mergeRes.ok) return null;
  const mergeJson = await mergeRes.json();
  if (!mergeJson || !mergeJson.ok || !mergeJson.downloadUrl) return null;

  // Fetch merged output & STRICTLY verify Content-Type + size + MP4 ftyp header (zero .txt errors!)
  const outRes = await fetch(appOrigin + mergeJson.downloadUrl);
  if (!outRes.ok) return null;
  const outCt = (outRes.headers.get('content-type') || '').toLowerCase();
  if (isBadContentType(outCt, true)) return null;
  const outBuf = await outRes.arrayBuffer();
  const outName = sanitizeName(mergeJson.filename || (safeBase + '.' + mode), safeBase + '.' + mode);
  if (validateMediaBuffer(outBuf, outName)) return null;
  return { buffer: outBuf, filename: outName, mime: mode === 'mp3' ? 'audio/mpeg' : 'video/mp4' };
}

async function executeDownloadJob(job, senderTabId) {
  const jobId = job.jobId || ('job-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6));
  const state = { cancelled: false, controllers: [] };
  activeDownloads.set(jobId, state);

  const label = job.label || 'HD MP4';
  const safeBase = sanitizeName(job.title, 'Salman-Jatt-Video');
  const startTime = Date.now();
  let lastEmit = 0;

  const emit = (phase, progress, downloaded, total, speedBps, threads, extra) => {
    const now = Date.now();
    if (phase === 'downloading' && now - lastEmit < 160) return;
    lastEmit = now;
    const etaSec = speedBps > 0 && total > downloaded ? Math.ceil((total - downloaded) / speedBps) : null;
    notifyProgress(senderTabId, {
      jobId,
      title: safeBase,
      label,
      phase,
      progress: Math.min(100, Math.max(0, Math.round(progress))),
      downloadedBytes: downloaded || 0,
      totalBytes: total || 0,
      speedBps: speedBps || 0,
      etaSec,
      threads: threads || MAX_PARALLEL_THREADS,
      ...(extra || {}),
    });
  };

  try {
    const ext = String(job.container || (job.mode === 'audio' ? 'm4a' : 'mp4')).toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const hasAdaptivePair = Boolean(job.mode === 'video' && job.audioUrl && job.needsMux);

    if (hasAdaptivePair) {
      let vGot = 0, vTot = 0, aGot = 0, aTot = 0;
      const reportCombined = () => {
        const elapsed = Math.max(0.25, (Date.now() - startTime) / 1000);
        const dl = vGot + aGot;
        const tot = vTot + aTot;
        const pct = tot > 0 ? (dl / tot) * 88 : 15;
        emit('downloading', pct, dl, tot, Math.round(dl / elapsed), MAX_PARALLEL_THREADS);
      };

      emit('downloading', 2, 0, 0, 0, MAX_PARALLEL_THREADS, { statusText: 'Starting 8\xD7 parallel download\u2026' });
      const [vRes, aRes] = await Promise.all([
        downloadMultiThread(job.url, MAX_PARALLEL_THREADS, state, (g, t) => { vGot = g; vTot = t; reportCombined(); }),
        downloadMultiThread(job.audioUrl, 4, state, (g, t) => { aGot = g; aTot = t; reportCombined(); }),
      ]);

      if (state.cancelled) throw new Error('Cancelled');

      // Huge 4K file fallback: save verified streams directly via chrome.downloads (no RAM crash, no .txt!)
      if (vRes.tooLargeForRam || aRes.tooLargeForRam) {
        emit('downloading', 60, vGot, vTot, 0, 1, { statusText: 'Streaming large 4K file to Downloads\u2026' });
        const d1 = await downloadHugeVerifiedStream(job.url, safeBase + '-video.' + ext);
        const d2 = await downloadHugeVerifiedStream(job.audioUrl, safeBase + '-audio.m4a');
        if (d1.ok || d2.ok) {
          emit('done', 100, vRes.totalBytes || 0, vRes.totalBytes || 0, 0, 1, { statusText: 'Large 4K video & audio saved directly!' });
          return { ok: true, message: 'Saved directly to Downloads.' };
        }
        throw new Error('Large 4K stream blocked by source.');
      }

      // Try built-in server FFmpeg mux for ONE crisp MP4 file with sound (zero external websites!)
      const appOrigin = await getConfiguredAppOrigin();
      let muxed = null;
      try {
        muxed = await tryServerMux(appOrigin, vRes.buffer, aRes.buffer, safeBase, 'mp4', state, (statusText, pct) => {
          emit('merging', pct, vGot + aGot, vTot + aTot, 0, vRes.threadsUsed, { statusText });
        });
      } catch {
        muxed = null;
      }

      if (muxed) {
        const saved = await saveVerifiedBuffer(senderTabId, muxed.buffer, muxed.mime, muxed.filename);
        if (saved) {
          emit('done', 100, muxed.buffer.byteLength, muxed.buffer.byteLength, 0, vRes.threadsUsed, { statusText: 'Saved: ' + muxed.filename });
          return { ok: true, filename: muxed.filename };
        }
      }

      // If FFmpeg mux server isn't reachable (e.g. static Cloudflare hosting), save verified tracks directly \u2014 ZERO errors, ZERO external sites!
      const vErr = validateMediaBuffer(vRes.buffer, safeBase + '.' + ext);
      const aErr = validateMediaBuffer(aRes.buffer, safeBase + '.m4a');
      if (job.fallbackProgressiveUrl && (vErr || aErr)) {
        const progRes = await downloadMultiThread(job.fallbackProgressiveUrl, MAX_PARALLEL_THREADS, state, (g, t) => {
          const elapsed = Math.max(0.25, (Date.now() - startTime) / 1000);
          emit('downloading', t > 0 ? (g / t) * 95 : 50, g, t, Math.round(g / elapsed), MAX_PARALLEL_THREADS);
        });
        if (!progRes.tooLargeForRam && !validateMediaBuffer(progRes.buffer, safeBase + '.mp4')) {
          const ok = await saveVerifiedBuffer(senderTabId, progRes.buffer, 'video/mp4', safeBase + '.mp4');
          if (ok) {
            emit('done', 100, progRes.buffer.byteLength, progRes.buffer.byteLength, 0, progRes.threadsUsed, { statusText: 'Saved playable MP4 with sound!' });
            return { ok: true, filename: safeBase + '.mp4' };
          }
        }
      }

      if (!vErr) await saveVerifiedBuffer(senderTabId, vRes.buffer, vRes.contentType || 'video/mp4', safeBase + ' [' + label + '].' + ext);
      if (!aErr) await saveVerifiedBuffer(senderTabId, aRes.buffer, aRes.contentType || 'audio/mp4', safeBase + ' [Audio].m4a');
      if (!vErr || !aErr) {
        emit('done', 100, vRes.buffer.byteLength + aRes.buffer.byteLength, vRes.buffer.byteLength + aRes.buffer.byteLength, 0, vRes.threadsUsed, {
          statusText: 'Saved HD video & audio to Downloads!',
        });
        return { ok: true };
      }
      throw new Error(vErr || aErr || 'Could not save verified video stream.');
    }

    // Single progressive stream OR audio-only track (fast 8\xD7 parallel Range download)
    emit('downloading', 2, 0, 0, 0, MAX_PARALLEL_THREADS, { statusText: 'Connecting (8\xD7 parallel)\u2026' });
    const res = await downloadMultiThread(job.url, MAX_PARALLEL_THREADS, state, (g, t) => {
      const elapsed = Math.max(0.25, (Date.now() - startTime) / 1000);
      emit('downloading', t > 0 ? (g / t) * 96 : 40, g, t, Math.round(g / elapsed), MAX_PARALLEL_THREADS);
    });

    if (res.tooLargeForRam) {
      const outName = safeBase + '.' + ext;
      const d = await downloadHugeVerifiedStream(job.url, outName);
      if (d.ok) {
        emit('done', 100, res.totalBytes, res.totalBytes, 0, 1, { statusText: 'Saved directly to Downloads!' });
        return { ok: true, filename: outName };
      }
      throw new Error(d.message || 'Large file download failed.');
    }

    // Optional MP3 conversion via built-in FFmpeg mux endpoint
    let finalBuf = res.buffer;
    let finalName = safeBase + '.' + ext;
    let finalMime = res.contentType || (job.mode === 'audio' ? 'audio/mp4' : 'video/mp4');
    if (job.mode === 'audio' && job.wantsMp3) {
      try {
        const appOrigin = await getConfiguredAppOrigin();
        const mp3 = await tryServerMux(appOrigin, null, res.buffer, safeBase, 'mp3', state, (statusText, pct) => {
          emit('merging', pct, res.totalBytes, res.totalBytes, 0, res.threadsUsed, { statusText });
        });
        if (mp3) {
          finalBuf = mp3.buffer;
          finalName = mp3.filename;
          finalMime = mp3.mime;
        } else {
          finalName = safeBase + '.m4a';
          finalMime = 'audio/mp4';
        }
      } catch {
        finalName = safeBase + '.m4a';
        finalMime = 'audio/mp4';
      }
    }

    const vErr = validateMediaBuffer(finalBuf, finalName);
    if (vErr) throw new Error(vErr);
    const saved = await saveVerifiedBuffer(senderTabId, finalBuf, finalMime, finalName);
    if (!saved) throw new Error('Browser could not write file to Downloads.');

    emit('done', 100, finalBuf.byteLength, finalBuf.byteLength, 0, res.threadsUsed, {
      statusText: 'Saved: ' + finalName,
    });
    return { ok: true, filename: finalName };
  } catch (err) {
    const msg = (err && err.message) || 'Download failed.';
    if (msg === 'Cancelled') {
      emit('cancelled', 0, 0, 0, 0, 1, { statusText: 'Download cancelled.' });
      return { ok: false, message: 'Cancelled' };
    }
    emit('error', 0, 0, 0, 0, 1, { statusText: msg });
    return { ok: false, message: msg };
  } finally {
    activeDownloads.delete(jobId);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;
  const senderTabId = sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : (typeof msg.tabId === 'number' ? msg.tabId : -1);

  if (msg.type === 'SJ_PING') {
    getConfiguredAppOrigin().then((appOrigin) => {
      sendResponse({ ok: true, version: EXT_VERSION, appOrigin });
    });
    return true;
  }

  if (msg.type === 'SJ_GET_CAPTURED_STREAMS') {
    const tId = typeof msg.tabId === 'number' ? msg.tabId : senderTabId;
    const b = tabStreams.get(tId);
    if (!b) {
      sendResponse({ ok: true, video: [], audio: [] });
      return false;
    }
    sendResponse({
      ok: true,
      video: Array.from(b.video.values()).sort((a, z) => (z.height || 0) - (a.height || 0)),
      audio: Array.from(b.audio.values()),
    });
    return false;
  }

  if (msg.type === 'SJ_START_DOWNLOAD') {
    executeDownloadJob(msg.job || msg, senderTabId).then(sendResponse);
    return true;
  }

  if (msg.type === 'SJ_CANCEL_DOWNLOAD') {
    const st = activeDownloads.get(msg.jobId);
    if (st) {
      st.cancelled = true;
      for (const c of st.controllers) { try { c.abort(); } catch {} }
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'SJ_DOWNLOAD_THUMB') {
    const imgUrl = String(msg.url || '').trim();
    const title = sanitizeName(msg.title, 'Salman-Jatt-Thumbnail');
    if (!/^https?:\\/\\//i.test(imgUrl)) {
      sendResponse({ ok: false, message: 'Invalid image URL.' });
      return false;
    }
    fetch(imgUrl).then(async (r) => {
      if (!r.ok) throw new Error('Image HTTP ' + r.status);
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) throw new Error('Not an image');
      const buf = await r.arrayBuffer();
      const saved = await saveVerifiedBuffer(senderTabId, buf, ct, title + '.jpg');
      sendResponse({ ok: saved });
    }).catch(() => {
      sendResponse({ ok: false, message: 'Thumbnail unavailable for this video.' });
    });
    return true;
  }

  if (msg.type === 'SJ_OPEN_APP') {
    getConfiguredAppOrigin().then((appOrigin) => {
      const rawUrl = String(msg.url || '').trim();
      const target = /^https?:\\/\\//i.test(rawUrl)
        ? appOrigin + '/?url=' + encodeURIComponent(rawUrl) + '&auto=1'
        : appOrigin;
      chrome.tabs.create({ url: target }, () => sendResponse({ ok: true }));
    });
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'salman-jatt-download-here',
      title: 'Download Here with Salman Jatt (IDM Fast)',
      contexts: ['page', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'salman-jatt-open-app',
      title: 'Open in Salman Jatt Web App',
      contexts: ['page', 'link', 'video', 'audio'],
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const tabId = tab && typeof tab.id === 'number' ? tab.id : -1;
  if (info.menuItemId === 'salman-jatt-download-here' && tabId >= 0) {
    chrome.tabs.sendMessage(tabId, { type: 'SJ_OPEN_MENU' }).catch(() => {});
    return;
  }
  const raw = info.srcUrl || info.linkUrl || info.pageUrl || (tab && tab.url) || '';
  const appOrigin = await getConfiguredAppOrigin();
  const target = /^https?:\\/\\//i.test(raw)
    ? appOrigin + '/?url=' + encodeURIComponent(raw) + '&auto=1'
    : appOrigin;
  chrome.tabs.create({ url: target });
});
`;
}
function buildContentScript(appOrigin) {
  const safeOriginJson = JSON.stringify(normalizeExtensionOrigin(appOrigin));
  return `(() => {
  'use strict';
  const DEFAULT_APP_ORIGIN = ${safeOriginJson};
  const WRAP_CLASS = 'sj-idm-wrap';
  const STYLE_ID = 'sj-idm-style';
  const BRIDGE_SRC = 'sj-page-bridge';
  const REQ_SRC = 'sj-content-script';

  let configuredAppOrigin = DEFAULT_APP_ORIGIN;
  const pendingSaveChunks = new Map(); // id -> { chunks: Map<idx, Uint8Array> }
  const pendingBridgeReqs = new Map(); // reqId -> resolve
  let latestYtExtract = null;

  function normalizeOrigin(raw) {
    const candidate = String(raw || '').trim();
    if (!candidate) return DEFAULT_APP_ORIGIN;
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_APP_ORIGIN;
      return u.origin;
    } catch {
      return DEFAULT_APP_ORIGIN;
    }
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['sjAppOrigin'], (res) => {
        if (res && res.sjAppOrigin) configuredAppOrigin = normalizeOrigin(res.sjAppOrigin);
      });
      if (chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes) => {
          if (changes.sjAppOrigin) configuredAppOrigin = normalizeOrigin(changes.sjAppOrigin.newValue);
        });
      }
    }
  } catch {}

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0, v = bytes;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + units[i];
  }

  // Receive verified file chunks from background.js and save via Blob URL (ZERO .txt errors!)
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return false;

      if (msg.type === 'SJ_SAVE_CHUNK') {
        let entry = pendingSaveChunks.get(msg.id);
        if (!entry) { entry = new Map(); pendingSaveChunks.set(msg.id, entry); }
        entry.set(msg.index, base64ToBytes(msg.b64));
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'SJ_SAVE_COMMIT') {
        const entry = pendingSaveChunks.get(msg.id);
        pendingSaveChunks.delete(msg.id);
        if (!entry) { sendResponse({ ok: false }); return false; }
        const sorted = Array.from(entry.entries()).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
        const blob = new Blob(sorted, { type: msg.mime || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = msg.filename || 'Salman-Jatt-Video.mp4';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'SJ_DL_PROGRESS') {
        updateProgressCard(msg);
        return false;
      }

      if (msg.type === 'SJ_PROBE_FROM_POPUP') {
        collectAllQualities().then(sendResponse);
        return true;
      }

      if (msg.type === 'SJ_OPEN_MENU') {
        const el = ensureOverlay();
        if (el) {
          el.classList.add('open');
          void populateMenuQualities();
        }
        return false;
      }

      return false;
    });
  }

  // Receive YouTube page-bridge responses
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === BRIDGE_SRC) {
      if (event.data.type === 'YT_STREAMS_READY' && event.data.result) {
        latestYtExtract = event.data.result;
        return;
      }
      const cb = event.data.reqId && pendingBridgeReqs.get(event.data.reqId);
      if (cb) {
        pendingBridgeReqs.delete(event.data.reqId);
        cb(event.data.result);
      }
      return;
    }

    // Bridge for Salman Jatt web app itself (extensionBridge.ts)
    if (
      (location.origin === DEFAULT_APP_ORIGIN || location.origin === configuredAppOrigin) &&
      event.data.source === 'salman-jatt-app'
    ) {
      const reqId = event.data.requestId;
      if (event.data.type === 'PING') {
        window.postMessage({ source: 'salman-jatt-ext', requestId: reqId, ok: true, version: ${JSON.stringify(EXTENSION_VERSION)} }, location.origin);
        return;
      }
      if (event.data.type === 'EXECUTE_DOWNLOAD' && event.data.option) {
        const opt = event.data.option;
        chrome.runtime.sendMessage({
          type: 'SJ_START_DOWNLOAD',
          job: {
            title: event.data.title || 'Salman-Jatt-Video',
            label: opt.label || opt.id,
            mode: opt.mode || 'video',
            url: opt.url,
            audioUrl: opt.audioUrl || null,
            container: opt.container || 'mp4',
            needsMux: Boolean(opt.needsMux),
            wantsMp3: opt.container === 'mp3',
          },
        }, (res) => {
          window.postMessage({ source: 'salman-jatt-ext', requestId: reqId, ok: Boolean(res && res.ok), message: res && res.message }, location.origin);
        });
      }
    }
  });

  // Notify web app that extension bridge is ready
  if (location.origin === DEFAULT_APP_ORIGIN || location.origin === configuredAppOrigin) {
    window.postMessage({ source: 'salman-jatt-ext', type: 'READY', version: ${JSON.stringify(EXTENSION_VERSION)} }, location.origin);
    return;
  }

  function isYouTubePage() {
    return /youtube\\.com|youtu\\.be/i.test(location.hostname);
  }

  function extractYouTubeId(urlStr) {
    try {
      const u = new URL(urlStr || location.href);
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\\/(?:shorts|embed|live|v)\\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    } catch {}
    return null;
  }

  function cleanTitle() {
    return (document.title || 'Salman-Jatt-Video')
      .replace(/^\\(\\d+\\)\\s*/, '')
      .replace(/\\s*-\\s*YouTube$/i, '')
      .replace(/[<>:"/\\\\|?*\\x00-\\x1f]+/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'Salman-Jatt-Video';
  }

  function askPageBridge(videoId) {
    return new Promise((resolve) => {
      const reqId = 'yt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        pendingBridgeReqs.delete(reqId);
        resolve(latestYtExtract);
      }, 6500);
      pendingBridgeReqs.set(reqId, (res) => {
        clearTimeout(timer);
        if (res && res.ok) latestYtExtract = res;
        resolve(res);
      });
      window.postMessage({ source: REQ_SRC, type: 'PROBE_YT', reqId, videoId }, location.origin);
    });
  }

  function getCapturedFromBg() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'SJ_GET_CAPTURED_STREAMS' }, (res) => {
        resolve(res || { video: [], audio: [] });
      });
    });
  }

  // Merge page-bridge + webRequest captured streams into one clean quality list (4K -> 144p + Audio + Thumbnail)
  async function collectAllQualities() {
    const isYt = isYouTubePage();
    const ytId = isYt ? extractYouTubeId(location.href) : null;
    const [ytData, captured] = await Promise.all([
      isYt && ytId ? askPageBridge(ytId) : Promise.resolve(null),
      getCapturedFromBg(),
    ]);

    const title = (ytData && ytData.title) || cleanTitle();
    const muxedList = [...((ytData && ytData.muxed) || [])];
    const adaptList = [...((ytData && ytData.adaptiveVideos) || [])];
    const audioList = [...((ytData && ytData.audios) || [])];

    for (const v of (captured.video || [])) {
      if (v.muxed) muxedList.push(v);
      else adaptList.push(v);
    }
    for (const a of (captured.audio || [])) audioList.push(a);

    // Pick best audio (prefer M4A/AAC for MP4 compatibility, then Opus)
    audioList.sort((a, b) => {
      const aM4a = a.container === 'm4a' ? 1 : 0;
      const bM4a = b.container === 'm4a' ? 1 : 0;
      if (aM4a !== bM4a) return bM4a - aM4a;
      return (b.bitrate || b.sizeBytes || 0) - (a.bitrate || a.sizeBytes || 0);
    });
    const bestAudio = audioList[0] || null;
    const bestProg = [...muxedList].sort((a, b) => (b.height || 0) - (a.height || 0))[0] || null;

    // Group video qualities cleanly (best stream per height: H.264/MP4 preferred!)
    const byHeight = new Map();
    for (const m of muxedList) {
      const h = Number(m.height) || 0;
      if (!h) continue;
      byHeight.set(h, {
        id: h + 'p',
        height: h,
        label: h >= 2160 ? '4K Ultra HD' : h >= 1440 ? '2K QHD 1440p' : h >= 1080 ? 'Full HD 1080p' : h >= 720 ? 'HD 720p' : h + 'p MP4',
        meta: 'MP4 \xB7 Instant' + (m.sizeBytes ? ' \xB7 ' + formatBytes(m.sizeBytes) : ''),
        mode: 'video',
        url: m.url,
        audioUrl: null,
        fallbackProgressiveUrl: m.url,
        container: 'mp4',
        needsMux: false,
        sizeBytes: m.sizeBytes || null,
      });
    }

    for (const v of adaptList) {
      const h = Number(v.height) || 0;
      if (!h) continue;
      const existing = byHeight.get(h);
      if (existing && !existing.needsMux) continue; // Keep progressive MP4 when available at same height
      const preferNew =
        !existing ||
        (v.isH264 && !existing.isH264) ||
        (v.isMp4 && !existing.isMp4) ||
        (v.bitrate || 0) > (existing.bitrate || 0);
      if (preferNew) {
        const totalEst = (v.sizeBytes || 0) + ((bestAudio && bestAudio.sizeBytes) || 0);
        byHeight.set(h, {
          id: h + 'p',
          height: h,
          label: h >= 2160 ? '4K Ultra HD' : h >= 1440 ? '2K QHD 1440p' : h >= 1080 ? 'Full HD 1080p' : h >= 720 ? 'HD 720p' : h + 'p',
          meta: (v.container || 'mp4').toUpperCase() + (totalEst > 0 ? ' \xB7 ' + formatBytes(totalEst) : ' \xB7 HD'),
          mode: 'video',
          url: v.url,
          audioUrl: bestAudio ? bestAudio.url : null,
          fallbackProgressiveUrl: bestProg ? bestProg.url : null,
          container: v.isMp4 ? 'mp4' : (v.container || 'mp4'),
          isMp4: Boolean(v.isMp4),
          isH264: Boolean(v.isH264),
          bitrate: v.bitrate || 0,
          needsMux: Boolean(bestAudio),
          sizeBytes: totalEst || null,
        });
      }
    }

    const videoOptions = Array.from(byHeight.values()).sort((a, b) => b.height - a.height);

    // Generic HTML5 <video> src fallback if no network/YouTube stream was captured yet
    if (videoOptions.length === 0) {
      const vids = document.querySelectorAll('video');
      for (const v of vids) {
        const s = v.currentSrc || v.getAttribute('src') || '';
        if (/^https?:\\/\\//i.test(s) && !s.startsWith('blob:')) {
          videoOptions.push({
            id: 'direct_mp4',
            height: v.videoHeight || 720,
            label: 'Current Video',
            meta: 'Direct MP4',
            mode: 'video',
            url: s,
            audioUrl: null,
            container: 'mp4',
            needsMux: false,
            sizeBytes: null,
          });
          break;
        }
      }
    }

    // Add non-height webRequest captured videos (TikTok/IG/FB/etc.)
    for (const v of muxedList) {
      if (!v.height && v.url && !videoOptions.some((o) => o.url === v.url)) {
        videoOptions.push({
          id: 'cap_' + videoOptions.length,
          height: 0,
          label: v.label || 'Captured Video',
          meta: (v.container || 'mp4').toUpperCase(),
          mode: 'video',
          url: v.url,
          audioUrl: null,
          container: v.container || 'mp4',
          needsMux: false,
          sizeBytes: v.sizeBytes || null,
        });
      }
    }

    const audioOptions = [];
    if (bestAudio) {
      audioOptions.push({
        id: 'audio_mp3',
        label: 'Audio MP3 (High)',
        meta: 'MP3' + (bestAudio.sizeBytes ? ' \xB7 ' + formatBytes(bestAudio.sizeBytes) : ''),
        mode: 'audio',
        url: bestAudio.url,
        container: 'mp3',
        wantsMp3: true,
        needsMux: false,
        sizeBytes: bestAudio.sizeBytes || null,
      });
      audioOptions.push({
        id: 'audio_m4a',
        label: bestAudio.label || 'Original Audio',
        meta: bestAudio.container.toUpperCase() + (bestAudio.sizeBytes ? ' \xB7 ' + formatBytes(bestAudio.sizeBytes) : ''),
        mode: 'audio',
        url: bestAudio.url,
        container: bestAudio.container || 'm4a',
        wantsMp3: false,
        needsMux: false,
        sizeBytes: bestAudio.sizeBytes || null,
      });
    }

    const thumbUrl = ytId ? 'https://i.ytimg.com/vi/' + ytId + '/maxresdefault.jpg' : null;
    return { ok: true, title, videoId: ytId, videoOptions, audioOptions, thumbUrl };
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = \`
      .\${WRAP_CLASS} {
        position: fixed;
        z-index: 2147483646;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        transition: opacity 150ms ease;
        user-select: none;
      }
      .\${WRAP_CLASS}.sj-docked {
        position: relative !important;
        top: auto !important;
        right: auto !important;
        display: inline-flex !important;
        flex-direction: row;
        align-items: center;
        margin-right: 8px;
        flex-shrink: 0;
        opacity: 1 !important;
        pointer-events: auto !important;
      }
      .\${WRAP_CLASS} .sj-bar {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 7px 12px;
        border-radius: 8px;
        border: 1px solid rgba(59, 130, 246, 0.85);
        background: rgba(11, 15, 23, 0.96);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      .\${WRAP_CLASS} .sj-bar:hover { background: #2563eb; border-color: #93c5fd; }
      .\${WRAP_CLASS} .sj-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 17px;
        height: 17px;
        border-radius: 4px;
        background: #2563eb;
        color: #fff;
        font-size: 9px;
        font-weight: 800;
      }
      .\${WRAP_CLASS} .sj-menu {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        min-width: 280px;
        max-height: 76vh;
        overflow-y: auto;
        border-radius: 10px;
        border: 1px solid rgba(51, 65, 85, 0.95);
        background: rgba(15, 23, 42, 0.98);
        padding: 6px;
        box-shadow: 0 18px 44px rgba(0, 0, 0, 0.65);
        display: none;
        z-index: 2147483647;
      }
      .\${WRAP_CLASS}.open .sj-menu { display: block; }
      .\${WRAP_CLASS} .sj-menu-title {
        padding: 6px 9px 3px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        color: #94a3b8;
        text-transform: uppercase;
      }
      .\${WRAP_CLASS} .sj-menu-sep { height: 1px; margin: 4px 6px; background: rgba(51, 65, 85, 0.72); }
      .\${WRAP_CLASS} .sj-item {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: #f1f5f9;
        font-size: 12px;
        font-weight: 500;
        padding: 7px 9px;
        text-align: left;
        cursor: pointer;
      }
      .\${WRAP_CLASS} .sj-item:hover { background: rgba(37, 99, 235, 0.92); color: #fff; }
      .\${WRAP_CLASS} .sj-item span.meta {
        font-family: ui-monospace, SFMono-Regular, monospace;
        font-size: 10px;
        color: #93c5fd;
        white-space: nowrap;
      }
      .\${WRAP_CLASS} .sj-item:hover span.meta { color: #dbeafe; }
      .\${WRAP_CLASS} .sj-empty { padding: 8px 9px; font-size: 11px; color: #94a3b8; line-height: 1.4; }
      .\${WRAP_CLASS} .sj-prog {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        width: 290px;
        border-radius: 10px;
        border: 1px solid rgba(59, 130, 246, 0.7);
        background: rgba(11, 15, 23, 0.97);
        color: #f8fafc;
        padding: 10px 12px;
        box-shadow: 0 18px 40px rgba(0, 0, 0, 0.6);
        z-index: 2147483647;
        display: none;
      }
      .\${WRAP_CLASS} .sj-prog.show { display: block; }
      .\${WRAP_CLASS} .sj-prog-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11.5px; font-weight: 600; margin-bottom: 6px; }
      .\${WRAP_CLASS} .sj-prog-track { height: 6px; width: 100%; background: #1e293b; border-radius: 99px; overflow: hidden; margin-bottom: 6px; }
      .\${WRAP_CLASS} .sj-prog-fill { height: 100%; width: 0%; background: #2563eb; border-radius: 99px; transition: width 150ms linear; }
      .\${WRAP_CLASS} .sj-prog-fill.done { background: #22c55e; }
      .\${WRAP_CLASS} .sj-prog-fill.err { background: #ef4444; }
      .\${WRAP_CLASS} .sj-prog-meta { display: flex; justify-content: space-between; font-family: ui-monospace, monospace; font-size: 10px; color: #94a3b8; }
      .\${WRAP_CLASS} .sj-prog-cancel { border: 0; background: #1e293b; color: #cbd5e1; border-radius: 5px; padding: 2px 7px; font-size: 10px; cursor: pointer; }
      .\${WRAP_CLASS} .sj-prog-cancel:hover { background: #334155; color: #fff; }
    \`;
    (document.head || document.documentElement).appendChild(style);
  }

  let wrap = null;
  let menuEl = null;
  let progEl = null;
  let progHideTimer = null;
  let activeVideo = null;
  let hideTimer = null;
  const IS_YOUTUBE = isYouTubePage();

  function updateProgressCard(p) {
    ensureOverlay();
    if (!progEl) return;
    if (progHideTimer) { clearTimeout(progHideTimer); progHideTimer = null; }
    progEl.classList.add('show');
    const titleSpan = progEl.querySelector('.sj-p-title');
    const fill = progEl.querySelector('.sj-prog-fill');
    const leftMeta = progEl.querySelector('.sj-p-left');
    const rightMeta = progEl.querySelector('.sj-p-right');
    const cancelBtn = progEl.querySelector('.sj-prog-cancel');

    if (titleSpan) titleSpan.textContent = p.statusText || (p.label + ' \xB7 ' + (p.progress || 0) + '%');
    if (fill) {
      fill.style.width = (p.progress || 0) + '%';
      fill.className = 'sj-prog-fill' + (p.phase === 'done' ? ' done' : p.phase === 'error' ? ' err' : '');
    }
    const speedTxt = p.speedBps > 0 ? formatBytes(p.speedBps) + '/s' : '';
    const sizeTxt = p.totalBytes > 0 ? formatBytes(p.downloadedBytes) + ' / ' + formatBytes(p.totalBytes) : (p.downloadedBytes > 0 ? formatBytes(p.downloadedBytes) : '');
    if (leftMeta) leftMeta.textContent = [sizeTxt, (p.threads > 1 && p.phase === 'downloading') ? p.threads + '\xD7' : ''].filter(Boolean).join(' \xB7 ') || p.phase || '';
    if (rightMeta) rightMeta.textContent = [speedTxt, p.etaSec ? p.etaSec + 's' : ''].filter(Boolean).join(' \xB7 ') || (p.progress ? p.progress + '%' : '');
    if (cancelBtn) {
      cancelBtn.textContent = p.phase === 'done' || p.phase === 'error' || p.phase === 'cancelled' ? 'Close' : 'Cancel';
      cancelBtn.onclick = () => {
        if (p.phase === 'downloading' || p.phase === 'merging') {
          chrome.runtime.sendMessage({ type: 'SJ_CANCEL_DOWNLOAD', jobId: p.jobId });
        } else {
          progEl.classList.remove('show');
        }
      };
    }
    if (p.phase === 'done') {
      progHideTimer = setTimeout(() => progEl && progEl.classList.remove('show'), 4500);
    }
  }

  function startDownloadHere(title, opt) {
    if (wrap) wrap.classList.remove('open');
    const jobId = 'sj-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    updateProgressCard({ jobId, label: opt.label, phase: 'downloading', progress: 2, statusText: 'Starting ' + opt.label + '\u2026', threads: 8 });
    chrome.runtime.sendMessage({
      type: 'SJ_START_DOWNLOAD',
      job: {
        jobId,
        title,
        label: opt.label,
        mode: opt.mode,
        url: opt.url,
        audioUrl: opt.audioUrl || null,
        fallbackProgressiveUrl: opt.fallbackProgressiveUrl || null,
        container: opt.container || 'mp4',
        needsMux: Boolean(opt.needsMux),
        wantsMp3: Boolean(opt.wantsMp3),
      },
    });
  }

  async function populateMenuQualities() {
    if (!menuEl) return;
    menuEl.innerHTML = '<div class="sj-menu-title">Scanning all qualities\u2026</div><div class="sj-empty">Detecting 4K, 1440p, 1080p, 720p, MP3 inside this page\u2026</div>';
    const data = await collectAllQualities();
    if (!menuEl) return;
    menuEl.innerHTML = '';

    const addGroup = (heading, items, onPick) => {
      const t = document.createElement('div');
      t.className = 'sj-menu-title';
      t.textContent = heading;
      menuEl.appendChild(t);
      for (const opt of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sj-item';
        const l = document.createElement('span');
        l.textContent = opt.label;
        const m = document.createElement('span');
        m.className = 'meta';
        m.textContent = opt.meta || '';
        b.appendChild(l);
        b.appendChild(m);
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          onPick(opt);
        });
        menuEl.appendChild(b);
      }
    };

    if (data.videoOptions.length > 0) {
      addGroup('Video \xB7 Direct In-Page IDM (8\xD7 Fast)', data.videoOptions, (opt) => startDownloadHere(data.title, opt));
    } else {
      const t = document.createElement('div');
      t.className = 'sj-menu-title';
      t.textContent = 'Video Download';
      menuEl.appendChild(t);
      const em = document.createElement('div');
      em.className = 'sj-empty';
      em.textContent = 'Press Play for 1 second on this video, then click SJ Salman Jatt again to capture all qualities.';
      menuEl.appendChild(em);
    }

    if (data.audioOptions.length > 0) {
      const sep = document.createElement('div');
      sep.className = 'sj-menu-sep';
      menuEl.appendChild(sep);
      addGroup('Audio Download', data.audioOptions, (opt) => startDownloadHere(data.title, opt));
    }

    if (data.thumbUrl) {
      const sep2 = document.createElement('div');
      sep2.className = 'sj-menu-sep';
      menuEl.appendChild(sep2);
      addGroup('Image', [{ label: 'HD Thumbnail', meta: 'JPG', url: data.thumbUrl }], (opt) => {
        if (wrap) wrap.classList.remove('open');
        chrome.runtime.sendMessage({ type: 'SJ_DOWNLOAD_THUMB', url: opt.url, title: data.title });
      });
    }
  }

  function ensureOverlay() {
    if (wrap && document.contains(wrap)) return wrap;
    injectStyle();
    wrap = document.createElement('div');
    wrap.className = WRAP_CLASS;
    wrap.style.opacity = '0';
    wrap.style.pointerEvents = 'none';

    const bar = document.createElement('button');
    bar.type = 'button';
    bar.className = 'sj-bar';
    bar.innerHTML = '<span class="sj-badge">SJ</span><span>Salman Jatt</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" style="width:12px;height:12px;opacity:0.8"><path d="m6 9 6 6 6-6"/></svg>';

    menuEl = document.createElement('div');
    menuEl.className = 'sj-menu';

    progEl = document.createElement('div');
    progEl.className = 'sj-prog';
    progEl.innerHTML = '<div class="sj-prog-top"><span class="sj-p-title" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Downloading\u2026</span><button type="button" class="sj-prog-cancel">Cancel</button></div><div class="sj-prog-track"><div class="sj-prog-fill"></div></div><div class="sj-prog-meta"><span class="sj-p-left"></span><span class="sj-p-right"></span></div>';

    bar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (hideTimer) clearTimeout(hideTimer);
      const willOpen = !wrap.classList.contains('open');
      wrap.classList.toggle('open');
      if (willOpen) {
        if (progEl) progEl.classList.remove('show');
        void populateMenuQualities();
      }
    });

    document.addEventListener('click', (e) => {
      if (wrap && !wrap.contains(e.target)) wrap.classList.remove('open');
    });

    wrap.appendChild(bar);
    wrap.appendChild(menuEl);
    wrap.appendChild(progEl);
    document.body.appendChild(wrap);
    return wrap;
  }

  function isDocked() {
    return Boolean(wrap && wrap.classList.contains('sj-docked'));
  }

  function mountYouTubeHeaderBar() {
    if (!IS_YOUTUBE) return false;
    const headerEnd = document.querySelector('#masthead #end, ytd-masthead #end, #masthead-container #end');
    if (headerEnd) {
      const el = ensureOverlay();
      if (!el.classList.contains('sj-docked') || el.parentElement !== headerEnd) {
        el.classList.add('sj-docked');
        el.style.top = '';
        el.style.right = '';
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
        headerEnd.insertBefore(el, headerEnd.firstChild);
      }
      return true;
    }
    return false;
  }

  function positionOutsideVideo(video) {
    if (IS_YOUTUBE) return mountYouTubeHeaderBar();
    const rect = video.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 110 || rect.bottom < 0 || rect.top > window.innerHeight) return false;
    const el = ensureOverlay();
    if (el.classList.contains('sj-docked')) { el.classList.remove('sj-docked'); document.body.appendChild(el); }
    const top = rect.top >= 48 ? rect.top - 44 : Math.max(8, rect.bottom + 8);
    el.style.top = top + 'px';
    el.style.right = Math.max(12, window.innerWidth - rect.right) + 'px';
    el.style.opacity = '1';
    el.style.pointerEvents = 'auto';
    return true;
  }

  function scheduleHide() {
    if (isDocked()) return;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (wrap && !wrap.classList.contains('open') && !wrap.classList.contains('sj-docked') && !(progEl && progEl.classList.contains('show'))) {
        wrap.style.opacity = '0';
        wrap.style.pointerEvents = 'none';
      }
    }, 1200);
  }

  function attachVideo(v) {
    if (v.__sjAttached) return;
    v.__sjAttached = true;
    const show = () => { activeVideo = v; if (hideTimer) clearTimeout(hideTimer); positionOutsideVideo(v); };
    v.addEventListener('mouseenter', show);
    v.addEventListener('play', show);
    v.addEventListener('mouseleave', scheduleHide);
  }

  function scan() {
    if (IS_YOUTUBE) mountYouTubeHeaderBar();
    document.querySelectorAll('video').forEach(attachVideo);
  }

  scan();
  setTimeout(scan, 800);
  setTimeout(scan, 2000);
  window.addEventListener('yt-navigate-finish', () => {
    latestYtExtract = null;
    if (wrap) wrap.classList.remove('open');
    setTimeout(scan, 400);
  });
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
})();
`;
}
function buildPopupHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Salman Jatt (SJ) IDM</title>
  <style>
    body { margin: 0; width: 320px; padding: 14px; background: #0b0f17; color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    h1 { display: flex; align-items: center; gap: 8px; font-size: 14.5px; margin: 0 0 3px; }
    .badge { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 6px; background: #2563eb; color: #fff; font-size: 10.5px; font-weight: 800; }
    p { font-size: 11px; color: #94a3b8; margin: 0 0 10px; line-height: 1.35; }
    .list { display: flex; flex-direction: column; gap: 5px; max-height: 290px; overflow-y: auto; }
    .btn { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; border: 1px solid #1e293b; border-radius: 7px; background: #111827; color: #f1f5f9; padding: 8px 10px; font-size: 12px; font-weight: 500; cursor: pointer; text-align: left; }
    .btn:hover { background: #2563eb; border-color: #60a5fa; color: #fff; }
    .meta { font-family: ui-monospace, monospace; font-size: 10px; color: #93c5fd; white-space: nowrap; }
    .btn:hover .meta { color: #dbeafe; }
    .sec-title { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin: 8px 0 4px; font-weight: 700; }
    .prog { display: none; margin-top: 9px; padding: 8px 10px; border-radius: 8px; background: #111827; border: 1px solid #2563eb; }
    .prog.show { display: block; }
    .track { height: 5px; background: #1e293b; border-radius: 99px; overflow: hidden; margin: 6px 0; }
    .fill { height: 100%; width: 0%; background: #2563eb; transition: width 150ms linear; }
    .fill.done { background: #22c55e; }
    .status { font-size: 11px; color: #86efac; }
    .cfg { margin-top: 10px; padding-top: 8px; border-top: 1px solid #1e293b; }
    label { display: block; font-size: 10px; color: #94a3b8; margin-bottom: 3px; }
    input { width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 6px; border: 1px solid #334155; background: #111827; color: #f1f5f9; font-size: 11px; }
    .empty { font-size: 11.5px; color: #94a3b8; padding: 10px; background: #111827; border-radius: 8px; line-height: 1.4; }
  </style>
</head>
<body>
  <h1><span class="badge">SJ</span>Salman Jatt IDM</h1>
  <p>Downloads directly inside this page with 8\xD7 parallel speed. Zero external websites.</p>
  <div id="content" class="list"><div class="empty">Scanning video qualities on this tab\u2026</div></div>
  <div id="prog" class="prog">
    <div id="progText" class="status">Starting\u2026</div>
    <div class="track"><div id="progFill" class="fill"></div></div>
    <div id="progMeta" style="font-family:ui-monospace,monospace;font-size:10px;color:#94a3b8;"></div>
  </div>
  <div class="cfg">
    <label for="appOriginInput">Optional FFmpeg Mux Server URL (your Salman Jatt app)</label>
    <input id="appOriginInput" type="url" placeholder="https://your-app.workers.dev" />
  </div>
  <script src="popup.js"></script>
</body>
</html>
`;
}
function buildPopupJs(appOrigin) {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `const DEFAULT_APP_ORIGIN = ${JSON.stringify(safeOrigin)};
const content = document.getElementById('content');
const prog = document.getElementById('prog');
const progText = document.getElementById('progText');
const progFill = document.getElementById('progFill');
const progMeta = document.getElementById('progMeta');
const appOriginInput = document.getElementById('appOriginInput');

let activeTabId = -1;

function fmtBytes(b) {
  if (!b || b <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)) + ' ' + u[i];
}

function normalizeOrigin(raw) {
  const s = String(raw || '').trim();
  if (!s) return DEFAULT_APP_ORIGIN;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return DEFAULT_APP_ORIGIN;
    return u.origin;
  } catch { return DEFAULT_APP_ORIGIN; }
}

if (appOriginInput) {
  chrome.storage.local.get(['sjAppOrigin'], (res) => {
    appOriginInput.value = normalizeOrigin(res && res.sjAppOrigin);
  });
  appOriginInput.addEventListener('change', () => {
    const clean = normalizeOrigin(appOriginInput.value);
    appOriginInput.value = clean;
    chrome.storage.local.set({ sjAppOrigin: clean });
  });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'SJ_DL_PROGRESS') {
    prog.classList.add('show');
    progText.textContent = msg.statusText || (msg.label + ' \xB7 ' + (msg.progress || 0) + '%');
    progFill.style.width = (msg.progress || 0) + '%';
    progFill.className = 'fill' + (msg.phase === 'done' ? ' done' : '');
    const sp = msg.speedBps > 0 ? fmtBytes(msg.speedBps) + '/s' : '';
    const sz = msg.totalBytes > 0 ? fmtBytes(msg.downloadedBytes) + ' / ' + fmtBytes(msg.totalBytes) : '';
    progMeta.textContent = [sz, sp, msg.threads > 1 ? msg.threads + '\xD7' : ''].filter(Boolean).join(' \xB7 ');
  }
});

function startJob(title, opt) {
  prog.classList.add('show');
  progText.textContent = 'Starting ' + opt.label + '\u2026';
  progFill.style.width = '4%';
  progFill.className = 'fill';
  chrome.runtime.sendMessage({
    type: 'SJ_START_DOWNLOAD',
    tabId: activeTabId,
    job: {
      title,
      label: opt.label,
      mode: opt.mode,
      url: opt.url,
      audioUrl: opt.audioUrl || null,
      fallbackProgressiveUrl: opt.fallbackProgressiveUrl || null,
      container: opt.container || 'mp4',
      needsMux: Boolean(opt.needsMux),
      wantsMp3: Boolean(opt.wantsMp3),
    },
  });
}

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  if (!tab || typeof tab.id !== 'number') {
    content.innerHTML = '<div class="empty">Open a video webpage first.</div>';
    return;
  }
  activeTabId = tab.id;
  chrome.tabs.sendMessage(activeTabId, { type: 'SJ_PROBE_FROM_POPUP' }, (data) => {
    if (chrome.runtime.lastError || !data || !data.ok) {
      content.innerHTML = '<div class="empty">Refresh the video tab once and press Play for 1 second, then open this popup again.</div>';
      return;
    }
    content.innerHTML = '';
    const addSection = (title, items, cb) => {
      if (!items || items.length === 0) return;
      const h = document.createElement('div');
      h.className = 'sec-title';
      h.textContent = title;
      content.appendChild(h);
      for (const opt of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        const l = document.createElement('span');
        l.textContent = opt.label;
        const m = document.createElement('span');
        m.className = 'meta';
        m.textContent = opt.meta || '';
        b.appendChild(l);
        b.appendChild(m);
        b.addEventListener('click', () => cb(opt));
        content.appendChild(b);
      }
    };
    addSection('Video (8\xD7 Parallel Fast)', data.videoOptions, (o) => startJob(data.title, o));
    addSection('Audio', data.audioOptions, (o) => startJob(data.title, o));
    if (data.thumbUrl) {
      addSection('Image', [{ label: 'HD Thumbnail', meta: 'JPG', url: data.thumbUrl }], (o) => {
        chrome.runtime.sendMessage({ type: 'SJ_DOWNLOAD_THUMB', tabId: activeTabId, url: o.url, title: data.title });
      });
    }
    if ((!data.videoOptions || data.videoOptions.length === 0) && (!data.audioOptions || data.audioOptions.length === 0)) {
      content.innerHTML = '<div class="empty">Play the video for 1 second so SJ Salman Jatt captures all qualities automatically.</div>';
    }
  });
});
`;
}
function buildReadme(appOrigin) {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  const header = `Salman Jatt (SJ) \u2014 IDM Chrome Extension v${EXTENSION_VERSION}`;
  return `${header}
${"=".repeat(header.length)}

Default App / FFmpeg Mux Server: ${safeOrigin}

HOW TO INSTALL / UPDATE:
1. Extract this ZIP folder anywhere on your PC (right-click -> Extract All).
2. Open chrome://extensions (or edge://extensions / brave://extensions).
3. Turn ON "Developer mode" (top right).
4. Remove any OLD Salman Jatt extension, then click "Load unpacked" and select THIS extracted folder.
5. Refresh YouTube \u2014 click the "SJ Salman Jatt" button cleanly docked in the top header bar (#masthead #end).

Features (v${EXTENSION_VERSION}):
- Downloads ALL qualities (4K 2160p, 2K 1440p, Full HD 1080p, HD 720p, 480p, 360p, 240p, 144p, MP3, M4A, HD JPG) right inside the same page.
- 8x parallel HTTP Range downloader with live in-page IDM progress bar (%, MB/s speed, ETA, Cancel).
- Zero external websites opened.
- Zero localhost scripts or external Python helpers needed.
- Strictly validates media headers before saving \u2014 prevents ".txt \u2014 File wasn't available on site" errors.

Designed, launched, and published by Salman Jatt.
`;
}
function buildUserscriptSource(appOrigin) {
  const safeOrigin = normalizeExtensionOrigin(appOrigin);
  return `// ==UserScript==
// @name         Salman Jatt (SJ) \u2014 IDM Video & Audio Downloader
// @namespace    ${safeOrigin}
// @version      ${EXTENSION_VERSION}
// @description  Header-docked IDM button that opens your Salman Jatt downloader directly without external ad sites.
// @author       Salman Jatt
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildContentScript(safeOrigin)}
`;
}

// server/extension.ts
function normalizeAppOrigin(rawOrigin) {
  return normalizeExtensionOrigin(rawOrigin);
}
function buildUserscript(appOrigin) {
  return buildUserscriptSource(normalizeAppOrigin(appOrigin));
}
function buildExtensionEntries(safeOrigin) {
  const iconPath = path3.resolve(process.cwd(), "public", "pwa-192x192.png");
  const hasIcon = fs2.existsSync(iconPath);
  const entries = [
    { name: "manifest.json", content: buildManifestJson(safeOrigin, hasIcon) },
    { name: "page-bridge.js", content: buildPageBridgeJs() },
    { name: "background.js", content: buildBackgroundJs(safeOrigin) },
    { name: "content.js", content: buildContentScript(safeOrigin) },
    { name: "popup.html", content: buildPopupHtml() },
    { name: "popup.js", content: buildPopupJs(safeOrigin) },
    { name: "README.txt", content: buildReadme(safeOrigin) }
  ];
  if (hasIcon) {
    entries.push({
      name: "icon-192.png",
      content: fs2.readFileSync(iconPath)
    });
  }
  return entries;
}
function buildExtensionZip(appOrigin) {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  const rawEntries = buildExtensionEntries(safeOrigin);
  return buildZipBuffer(
    rawEntries.map((e) => ({ name: `salman-jatt-extension/${e.name}`, content: e.content }))
  );
}
function buildPcSetupZip(appOrigin) {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  const safeUrl = new URL(safeOrigin).origin;
  const rawEntries = buildExtensionEntries(safeUrl);
  const shortcutUrl = `[InternetShortcut]\r
URL=${safeUrl}\r
`;
  const entries = [
    { name: "Salman-Jatt-PC/Open-Salman-Jatt.url", content: shortcutUrl },
    ...rawEntries.map((e) => ({ name: `Salman-Jatt-PC/extension/${e.name}`, content: e.content }))
  ];
  return buildZipBuffer(entries);
}

// server/translate.ts
import "dotenv/config";
import { spawn as spawn2 } from "node:child_process";
import { GoogleGenAI } from "@google/genai";
var ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build"
    }
  }
});
var audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build"
    }
  }
});
var DUB_LANGUAGES = [
  { code: "en-US", name: "English", nativeName: "English" },
  { code: "ur-PK", name: "Urdu", nativeName: "\u0627\u0631\u062F\u0648" },
  { code: "hi-IN", name: "Hindi", nativeName: "\u0939\u093F\u0928\u094D\u0926\u0940" },
  { code: "ar-SA", name: "Arabic", nativeName: "\u0627\u0644\u0639\u0631\u0628\u064A\u0629" },
  { code: "pa-PK", name: "Punjabi", nativeName: "\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40 / \u067E\u0646\u062C\u0627\u0628\u06CC" },
  { code: "es-ES", name: "Spanish", nativeName: "Espa\xF1ol" },
  { code: "fr-FR", name: "French", nativeName: "Fran\xE7ais" },
  { code: "de-DE", name: "German", nativeName: "Deutsch" },
  { code: "tr-TR", name: "Turkish", nativeName: "T\xFCrk\xE7e" },
  { code: "pt-BR", name: "Portuguese", nativeName: "Portugu\xEAs" },
  { code: "zh-CN", name: "Chinese", nativeName: "\u4E2D\u6587" },
  { code: "ja-JP", name: "Japanese", nativeName: "\u65E5\u672C\u8A9E" },
  { code: "ko-KR", name: "Korean", nativeName: "\uD55C\uAD6D\uC5B4" },
  { code: "ru-RU", name: "Russian", nativeName: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439" },
  { code: "id-ID", name: "Indonesian", nativeName: "Bahasa Indonesia" },
  { code: "bn-BD", name: "Bengali", nativeName: "\u09AC\u09BE\u0982\u09B2\u09BE" },
  { code: "it-IT", name: "Italian", nativeName: "Italiano" },
  { code: "fa-IR", name: "Persian", nativeName: "\u0641\u0627\u0631\u0633\u06CC" }
];
var DUB_VOICES = [
  { id: "Kore", label: "Kore", description: "Clear & balanced" },
  { id: "Puck", label: "Puck", description: "Warm & upbeat" },
  { id: "Charon", label: "Charon", description: "Deep narrator" },
  { id: "Fenrir", label: "Fenrir", description: "Crisp & energetic" },
  { id: "Zephyr", label: "Zephyr", description: "Smooth & calm" }
];
var LANGUAGE_MAP = new Map(DUB_LANGUAGES.map((l) => [l.code, l]));
var VOICE_SET = new Set(DUB_VOICES.map((v) => v.id));
var MAX_DUB_TEXT_CHARS = 3500;
var MAX_DUB_AUDIO_BYTES = 25 * 1024 * 1024;
var MAX_DUB_DURATION_SEC = 180;
function resolveDubLanguage(rawCode) {
  const code = String(rawCode || "en-US").trim();
  const exact = LANGUAGE_MAP.get(code);
  if (exact) return exact;
  const lower = code.toLowerCase();
  for (const lang of DUB_LANGUAGES) {
    if (lang.code.toLowerCase().startsWith(lower + "-") || lang.code.toLowerCase() === lower || lang.name.toLowerCase() === lower) {
      return lang;
    }
  }
  return DUB_LANGUAGES[0];
}
function resolveDubVoice(rawVoice) {
  const voice = String(rawVoice || "Kore").trim();
  return VOICE_SET.has(voice) ? voice : "Kore";
}
function ensureGeminiConfigured() {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
    const err = new Error(
      "Audio translation service is not configured on this server (missing GEMINI_API_KEY)."
    );
    err.statusCode = 503;
    throw err;
  }
}
function formatGeminiError(err) {
  const raw = String(err?.message || "Audio translation failed.");
  const statusHint = Number(err?.statusCode || err?.status || 0);
  if (statusHint === 503 || /GEMINI_API_KEY/i.test(raw)) {
    return { status: 503, message: raw };
  }
  if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(raw)) {
    return {
      status: 429,
      message: "Audio translation quota is temporarily busy. Please try again in a moment."
    };
  }
  if (/401|403|API_KEY_INVALID|permission/i.test(raw)) {
    return {
      status: 403,
      message: "Server audio translation credentials were rejected by the provider."
    };
  }
  return {
    status: statusHint >= 400 && statusHint < 600 ? statusHint : 500,
    message: raw.length > 260 ? raw.slice(0, 260) + "\u2026" : raw
  };
}
function runSpawn(cmd, args, timeoutMs = 12e4) {
  return new Promise((resolve, reject) => {
    const proc = spawn2(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGTERM");
      reject(new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1e3)}s.`));
    }, timeoutMs);
    proc.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4e3) stderr = stderr.slice(-4e3);
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split("\n").pop() || `${cmd} exited with code ${code}`));
    });
  });
}
async function extractCompressedAudio(inputPath, outputMp3Path, maxDurationSec = MAX_DUB_DURATION_SEC) {
  await runSpawn(
    "ffmpeg",
    [
      "-y",
      "-i",
      inputPath,
      "-t",
      String(Math.max(10, Math.min(300, maxDurationSec))),
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-b:a",
      "48k",
      "-f",
      "mp3",
      outputMp3Path
    ],
    12e4
  );
}
async function convertWavToMp3(wavPath, mp3Path) {
  await runSpawn(
    "ffmpeg",
    ["-y", "-i", wavPath, "-vn", "-c:a", "libmp3lame", "-b:a", "128k", mp3Path],
    9e4
  );
}
async function muxDubbedAudioIntoVideo(videoPath, dubWavPath, outMp4Path) {
  try {
    await runSpawn(
      "ffmpeg",
      [
        "-y",
        "-i",
        videoPath,
        "-i",
        dubWavPath,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-shortest",
        "-movflags",
        "+faststart",
        outMp4Path
      ],
      12e4
    );
  } catch {
    await runSpawn(
      "ffmpeg",
      [
        "-y",
        "-i",
        videoPath,
        "-i",
        dubWavPath,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-shortest",
        "-movflags",
        "+faststart",
        outMp4Path
      ],
      18e4
    );
  }
}
async function transcribeAudioBuffer(audioBuf, mimeType = "audio/mp3") {
  ensureGeminiConfigured();
  if (audioBuf.length === 0) {
    throw new Error("Extracted audio track is empty.");
  }
  if (audioBuf.length > MAX_DUB_AUDIO_BYTES) {
    throw new Error("Audio clip exceeds the 25 MB translation limit. Try a shorter video or audio clip.");
  }
  const base64Audio = audioBuf.toString("base64");
  const interaction = await audioAi.interactions.create({
    model: "gemini-3.5-transcribe",
    input: [
      {
        type: "audio",
        data: base64Audio,
        mime_type: mimeType
      },
      {
        type: "text",
        text: "Transcribe the spoken words in this audio accurately in its original language. Return only the transcript text."
      }
    ],
    store: false
  });
  const transcript = (interaction.output_text || "").trim();
  if (!transcript) {
    throw new Error("No clear speech could be detected in this audio track.");
  }
  return transcript;
}
async function translateTranscript(text, targetLang) {
  ensureGeminiConfigured();
  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error("There is no text to translate.");
  }
  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    system_instruction: `You are a natural voice-over translator. Translate the user's transcript into ${targetLang.name} (${targetLang.nativeName}). Keep the tone, emotion, and meaning faithful so it sounds smooth when read aloud as dubbed video audio. Output ONLY the translated spoken script \u2014 no quotes, no headings, no explanations, no markdown.`,
    input: cleaned,
    generation_config: {
      thinking_level: "low"
    },
    store: false
  });
  const translated = (interaction.output_text || "").trim();
  if (!translated) {
    throw new Error(`Could not translate this script into ${targetLang.name}.`);
  }
  return translated;
}
async function synthesizeSpeechWav(text, targetLang, voice) {
  ensureGeminiConfigured();
  const spokenText = text.trim().slice(0, MAX_DUB_TEXT_CHARS);
  if (!spokenText) {
    throw new Error("No translated script available to speak.");
  }
  const interaction = await audioAi.interactions.create({
    model: "gemini-3.8-flash-lite-tts",
    input: [
      {
        type: "text",
        text: spokenText,
        annotations: [
          {
            type: "speech_metadata",
            style: `Clear, natural, engaging video dubbing narrator speaking ${targetLang.name}`
          }
        ]
      }
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: [
        {
          language: targetLang.code,
          voice
        }
      ]
    },
    store: false
  });
  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error("Voice synthesis returned empty audio.");
  }
  return Buffer.from(audio.data, "base64");
}

// server.ts
dotenv.config();
var PORT = Number(process.env.PORT) || 3e3;
var DATA_DIR = path4.resolve(os2.tmpdir(), "velograb-storage");
var JOBS_DIR = path4.join(DATA_DIR, "jobs");
var CONVERTS_DIR = path4.join(DATA_DIR, "converts");
var DUBS_DIR = path4.join(DATA_DIR, "dubs");
var MUX_DIR = path4.join(DATA_DIR, "mux");
var MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
var MAX_DUB_UPLOAD_BYTES = 100 * 1024 * 1024;
var MAX_DUB_URL_BYTES = 60 * 1024 * 1024;
var MAX_MUX_VIDEO_BYTES = 350 * 1024 * 1024;
var MAX_MUX_AUDIO_BYTES = 100 * 1024 * 1024;
var MAX_THUMB_BYTES = 5 * 1024 * 1024;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
fs3.mkdirSync(JOBS_DIR, { recursive: true });
fs3.mkdirSync(CONVERTS_DIR, { recursive: true });
fs3.mkdirSync(DUBS_DIR, { recursive: true });
fs3.mkdirSync(MUX_DIR, { recursive: true });
var muxSessions = /* @__PURE__ */ new Map();
var dubRecords = /* @__PURE__ */ new Map();
var jobs = /* @__PURE__ */ new Map();
var sseClients = /* @__PURE__ */ new Set();
var globalSettings = {
  maxConnectionsPerJob: 16,
  maxConcurrentJobs: 4,
  globalSpeedLimitKbps: 0
};
function serializeJob(job) {
  const {
    outputPath,
    partDir: _partDir,
    abortControllers: _ac,
    childProcess: _cp,
    ytdlpFormat: _yf,
    lastSampleBytes: _lsb,
    lastSampleTime: _lst,
    ...publicJob
  } = job;
  return {
    ...publicJob,
    hasOutputFile: Boolean(outputPath && fs3.existsSync(outputPath))
  };
}
var broadcastTimer = null;
function scheduleBroadcast() {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    if (sseClients.size === 0) return;
    const payload = JSON.stringify({
      type: "jobs",
      jobs: Array.from(jobs.values()).sort((a, b) => b.createdAt - a.createdAt).map(serializeJob)
    });
    for (const res of sseClients) {
      try {
        res.write(`data: ${payload}

`);
      } catch {
        sseClients.delete(res);
      }
    }
  }, 120);
}
function recordSpeedSample(job) {
  const now = Date.now();
  const dt = (now - job.lastSampleTime) / 1e3;
  if (dt < 0.35) return;
  const delta = Math.max(0, job.downloadedBytes - job.lastSampleBytes);
  const bps = Math.round(delta / dt);
  job.speedBps = bps;
  job.etaSec = bps > 0 && job.totalBytes > job.downloadedBytes ? Math.round((job.totalBytes - job.downloadedBytes) / bps) : null;
  job.lastSampleBytes = job.downloadedBytes;
  job.lastSampleTime = now;
  job.speedHistory.push({ t: now, bps });
  if (job.speedHistory.length > 48) {
    job.speedHistory.shift();
  }
  job.updatedAt = now;
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function countActiveJobs() {
  let c = 0;
  for (const j of jobs.values()) {
    if (j.status === "downloading" || j.status === "merging" || j.status === "probing") c++;
  }
  return c;
}
function pumpQueue() {
  while (countActiveJobs() < globalSettings.maxConcurrentJobs) {
    const next = Array.from(jobs.values()).filter((j) => j.status === "queued").sort((a, b) => a.createdAt - b.createdAt)[0];
    if (!next) break;
    void startJobExecution(next);
  }
}
async function applyGlobalThrottle(chunkBytes) {
  const limitKbps = globalSettings.globalSpeedLimitKbps;
  if (limitKbps <= 0) return;
  const active = Math.max(1, countActiveJobs());
  const perJobBps = limitKbps * 1024 / active;
  const ms = Math.min(250, Math.floor(chunkBytes / perJobBps * 1e3));
  if (ms > 4) await sleep(ms);
}
async function runHttpSegment(job, seg, targetUrl, controller) {
  const segPath = resolveSafeChildPath(job.partDir, `seg-${seg.index}.part`);
  let existingSize = 0;
  if (fs3.existsSync(segPath)) {
    existingSize = fs3.statSync(segPath).size;
  }
  seg.downloaded = existingSize;
  if (seg.end >= 0 && seg.start + existingSize > seg.end) {
    seg.status = "complete";
    seg.speedBps = 0;
    return;
  }
  seg.status = "receiving";
  const headers = {
    Connection: "keep-alive"
  };
  if (seg.end >= 0) {
    headers.Range = `bytes=${seg.start + existingSize}-${seg.end}`;
  } else if (existingSize > 0) {
    headers.Range = `bytes=${existingSize}-`;
  }
  const { response } = await safeFetch(targetUrl, { headers, signal: controller.signal }, 5, 3e4);
  if (!response.ok && response.status !== 206) {
    throw new Error(`Server returned HTTP ${response.status}`);
  }
  if (!response.body) {
    throw new Error("Response body is empty.");
  }
  const segCt = (response.headers.get("content-type") || "").toLowerCase();
  if (segCt.includes("text/html") && !/\.html?$/i.test(job.filename)) {
    await response.body.cancel().catch(() => {
    });
    throw new Error("Upstream returned an HTML page instead of a playable media file.");
  }
  if ((job.category === "video" || job.category === "audio") && /^(text\/plain|application\/json|application\/xml|text\/xml|application\/xhtml\+xml|application\/vnd\.apple\.mpegurl|application\/x-mpegurl|application\/dash\+xml)/i.test(
    segCt
  )) {
    await response.body.cancel().catch(() => {
    });
    throw new Error(`Upstream returned non-media Content-Type (${segCt.split(";")[0]}).`);
  }
  const flags = response.status === 206 && existingSize > 0 ? "a" : "w";
  if (flags === "w") {
    seg.downloaded = 0;
  }
  const ws = fs3.createWriteStream(segPath, { flags, highWaterMark: 256 * 1024 });
  const reader = response.body.getReader();
  let segWindowBytes = 0;
  let segWindowTime = Date.now();
  try {
    while (true) {
      if (controller.signal.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const ok = ws.write(Buffer.from(value));
        if (!ok) {
          await new Promise((resolve) => ws.once("drain", resolve));
        }
        seg.downloaded += value.byteLength;
        segWindowBytes += value.byteLength;
        const now = Date.now();
        if (now - segWindowTime >= 400) {
          seg.speedBps = Math.round(segWindowBytes / (now - segWindowTime) * 1e3);
          segWindowBytes = 0;
          segWindowTime = now;
        }
        job.downloadedBytes = job.segments.reduce((acc, s) => acc + s.downloaded, 0);
        if (job.totalBytes > 0) {
          job.progress = Math.min(99, Math.round(job.downloadedBytes / job.totalBytes * 100));
        }
        recordSpeedSample(job);
        scheduleBroadcast();
        await applyGlobalThrottle(value.byteLength);
      }
    }
    await new Promise((resolve, reject) => {
      ws.end((err) => err ? reject(err) : resolve());
    });
    seg.status = "complete";
    seg.speedBps = 0;
  } catch (err) {
    ws.destroy();
    await reader.cancel().catch(() => {
    });
    throw err;
  }
}
async function mergeSegments(job, destPath) {
  const out = fs3.createWriteStream(destPath);
  for (const seg of job.segments) {
    const segPath = resolveSafeChildPath(job.partDir, `seg-${seg.index}.part`);
    if (!fs3.existsSync(segPath)) continue;
    await pipeline(fs3.createReadStream(segPath), out, { end: false });
  }
  await new Promise((resolve, reject) => {
    out.end((err) => err ? reject(err) : resolve());
  });
}
async function runFfmpegConvertFile(inputPath, outputPath, formatId, category) {
  const args = ["-y", "-i", inputPath];
  if (category === "audio") {
    args.push("-vn");
    if (formatId === "audio_320") {
      args.push("-c:a", "libmp3lame", "-b:a", "320k");
    } else if (formatId === "audio_192") {
      args.push("-c:a", "libmp3lame", "-b:a", "192k");
    } else if (formatId === "audio_m4a") {
      args.push("-c:a", "aac", "-b:a", "256k");
    } else {
      args.push("-c:a", "pcm_s16le");
    }
  } else if (category === "image") {
    args.push("-frames:v", "1");
    if (formatId === "image_webp") {
      args.push("-quality", "90");
    } else if (formatId === "image_jpg") {
      args.push("-q:v", "2");
    }
  } else {
    const scaleMap = {
      "2160p": "scale=-2:2160",
      "1440p": "scale=-2:1440",
      "1080p": "scale=-2:1080",
      "720p": "scale=-2:720",
      "480p": "scale=-2:480"
    };
    if (scaleMap[formatId]) {
      args.push("-vf", scaleMap[formatId]);
    }
    if (outputPath.endsWith(".webm")) {
      args.push("-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0", "-c:a", "libopus");
    } else {
      args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart");
    }
  }
  args.push(outputPath);
  await new Promise((resolve, reject) => {
    const proc = spawn3("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4e3) stderr = stderr.slice(-4e3);
    });
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-260)}`));
    });
  });
}
async function runFfmpegMuxStreams(videoPath, audioPath, outputPath) {
  const execFfmpeg = (args) => new Promise((resolve, reject) => {
    const proc = spawn3("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4e3) stderr = stderr.slice(-4e3);
    });
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg mux exited with code ${code}: ${stderr.slice(-260)}`));
    });
  });
  try {
    await execFfmpeg([
      "-y",
      "-i",
      videoPath,
      "-i",
      audioPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c",
      "copy",
      "-shortest",
      "-movflags",
      "+faststart",
      outputPath
    ]);
  } catch {
    await execFfmpeg([
      "-y",
      "-i",
      videoPath,
      "-i",
      audioPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-shortest",
      "-movflags",
      "+faststart",
      outputPath
    ]);
  }
}
async function runYtdlpJob(job, ytdlpPath) {
  fs3.mkdirSync(job.partDir, { recursive: true });
  const baseName = sanitizeFilename(job.filename.replace(/\.[a-z0-9]{2,5}$/i, ""));
  const outputTemplate = path4.join(job.partDir, `${baseName}.%(ext)s`);
  const args = [
    "--newline",
    "--no-playlist",
    "--continue",
    "--concurrent-fragments",
    String(Math.min(16, Math.max(1, job.connections))),
    "-o",
    outputTemplate
  ];
  if (job.category === "audio") {
    args.push("-x", "--audio-format", job.container === "wav" ? "wav" : job.container === "m4a" ? "m4a" : "mp3");
    if (job.formatId === "audio_320") args.push("--audio-quality", "0");
    else if (job.formatId === "audio_192") args.push("--audio-quality", "5");
  } else {
    args.push("-f", job.ytdlpFormat || "bestvideo+bestaudio/best", "--merge-output-format", "mp4");
  }
  if (globalSettings.globalSpeedLimitKbps > 0) {
    args.push("--limit-rate", `${globalSettings.globalSpeedLimitKbps}K`);
  }
  args.push("--", job.url);
  job.segments = [
    {
      index: 0,
      start: 0,
      end: -1,
      downloaded: 0,
      status: "receiving",
      speedBps: 0
    }
  ];
  job.status = "downloading";
  scheduleBroadcast();
  await new Promise((resolve, reject) => {
    const child = spawn3(ytdlpPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    job.childProcess = child;
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      const pctMatch = text.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (pctMatch) {
        job.progress = Math.min(99, Math.round(Number(pctMatch[1])));
      }
      const speedMatch = text.match(/at\s+(\d+(?:\.\d+)?)(KiB|MiB|GiB|B)\/s/);
      if (speedMatch) {
        const val = Number(speedMatch[1]);
        const mult = speedMatch[2] === "GiB" ? 1024 ** 3 : speedMatch[2] === "MiB" ? 1024 ** 2 : speedMatch[2] === "KiB" ? 1024 : 1;
        job.speedBps = Math.round(val * mult);
        job.speedHistory.push({ t: Date.now(), bps: job.speedBps });
        if (job.speedHistory.length > 48) job.speedHistory.shift();
      }
      const sizeMatch = text.match(/of\s+~?(\d+(?:\.\d+)?)(KiB|MiB|GiB|B)/);
      if (sizeMatch) {
        const val = Number(sizeMatch[1]);
        const mult = sizeMatch[2] === "GiB" ? 1024 ** 3 : sizeMatch[2] === "MiB" ? 1024 ** 2 : sizeMatch[2] === "KiB" ? 1024 : 1;
        job.totalBytes = Math.round(val * mult);
        job.downloadedBytes = Math.round(job.progress / 100 * job.totalBytes);
        job.segments[0].downloaded = job.downloadedBytes;
      }
      const etaMatch = text.match(/ETA\s+(\d+):(\d+)/);
      if (etaMatch) {
        job.etaSec = Number(etaMatch[1]) * 60 + Number(etaMatch[2]);
      }
      if (text.includes("[Merger]") || text.includes("[ExtractAudio]")) {
        job.status = "merging";
      }
      job.updatedAt = Date.now();
      scheduleBroadcast();
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4e3) stderr = stderr.slice(-4e3);
    });
    child.on("error", (err) => {
      job.childProcess = null;
      reject(err);
    });
    child.on("close", (code) => {
      job.childProcess = null;
      if (job.status === "paused") return resolve();
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split("\n").pop() || `yt-dlp failed (exit ${code})`));
    });
  });
  if (job.status === "paused") return;
  const files = fs3.readdirSync(job.partDir).filter((f) => !f.endsWith(".part") && !f.endsWith(".ytdl"));
  if (!files.length) throw new Error("Download completed but output file was not produced.");
  const produced = resolveSafeChildPath(job.partDir, files[0]);
  const stat = fs3.statSync(produced);
  job.outputPath = produced;
  job.filename = sanitizeFilename(files[0]);
  job.totalBytes = stat.size;
  job.downloadedBytes = stat.size;
  job.progress = 100;
  job.speedBps = 0;
  job.etaSec = 0;
  job.segments[0].status = "complete";
  job.segments[0].downloaded = stat.size;
  job.status = "completed";
  job.completedAt = Date.now();
  job.updatedAt = Date.now();
  scheduleBroadcast();
}
async function startJobExecution(job) {
  try {
    fs3.mkdirSync(job.partDir, { recursive: true });
    job.errorMessage = null;
    job.lastSampleTime = Date.now();
    job.lastSampleBytes = job.downloadedBytes;
    job.updatedAt = Date.now();
    if (job.engine === "yt-dlp") {
      const ytdlp = await findYtdlp();
      if (!ytdlp.path) {
        throw new Error(
          "yt-dlp is not installed on this server host. Install yt-dlp locally to download protected social streams, or paste a direct MP4/MP3/image URL."
        );
      }
      await runYtdlpJob(job, ytdlp.path);
      return;
    }
    const targetUrl = job.resolvedUrl || job.url;
    await validatePublicHttpUrl(targetUrl);
    if (job.segments.length === 0) {
      job.status = "probing";
      scheduleBroadcast();
      let supportsRanges = false;
      let totalBytes = job.totalBytes || 0;
      try {
        const { response } = await safeFetch(targetUrl, { method: "HEAD" }, 5, 1e4);
        if (response.ok) {
          const cl = response.headers.get("content-length");
          if (cl && /^\d+$/.test(cl)) totalBytes = Number(cl);
          supportsRanges = (response.headers.get("accept-ranges") || "").toLowerCase().includes("bytes");
        }
      } catch {
      }
      if (!supportsRanges || totalBytes === 0) {
        try {
          const { response: rangeRes } = await safeFetch(
            targetUrl,
            { method: "GET", headers: { Range: "bytes=0-0" } },
            5,
            1e4
          );
          if (rangeRes.status === 206) {
            supportsRanges = true;
            const cr = rangeRes.headers.get("content-range") || "";
            const m = cr.match(/\/(\d+)\s*$/);
            if (m) totalBytes = Number(m[1]);
          } else if (rangeRes.ok) {
            const cl = rangeRes.headers.get("content-length");
            if (cl && /^\d+$/.test(cl) && totalBytes === 0) totalBytes = Number(cl);
            if ((rangeRes.headers.get("accept-ranges") || "").toLowerCase().includes("bytes")) {
              supportsRanges = true;
            }
          }
          if (rangeRes.body) {
            try {
              await rangeRes.body.cancel();
            } catch {
            }
          }
        } catch {
        }
      }
      job.totalBytes = totalBytes;
      job.resumable = supportsRanges;
      const segCount = supportsRanges && totalBytes >= 64 * 1024 ? Math.min(16, Math.max(1, job.connections)) : 1;
      if (segCount > 1) {
        const chunk = Math.floor(totalBytes / segCount);
        job.segments = Array.from({ length: segCount }, (_, i) => ({
          index: i,
          start: i * chunk,
          end: i === segCount - 1 ? totalBytes - 1 : (i + 1) * chunk - 1,
          downloaded: 0,
          status: "idle",
          speedBps: 0
        }));
      } else {
        job.segments = [
          {
            index: 0,
            start: 0,
            end: totalBytes > 0 ? totalBytes - 1 : -1,
            downloaded: 0,
            status: "idle",
            speedBps: 0
          }
        ];
      }
    }
    job.status = "downloading";
    job.abortControllers = [];
    scheduleBroadcast();
    const ffmpegVersion = await findFfmpegVersion();
    const shouldMuxAudio = Boolean(job.audioUrl && ffmpegVersion && job.category === "video");
    const audioDest = shouldMuxAudio ? resolveSafeChildPath(job.partDir, `audio-${job.id}`) : null;
    let audioReady = false;
    let audioPromise = null;
    if (shouldMuxAudio && job.audioUrl && audioDest) {
      const audioUrl = job.audioUrl;
      await validatePublicHttpUrl(audioUrl);
      const audioAc = new AbortController();
      job.abortControllers.push(audioAc);
      audioPromise = (async () => {
        const { response: aRes } = await safeFetch(
          audioUrl,
          { method: "GET", signal: audioAc.signal },
          4,
          3e4
        );
        if (!aRes.ok || !aRes.body) {
          throw new Error(`Could not fetch adaptive audio track (HTTP ${aRes.status}).`);
        }
        const aws = fs3.createWriteStream(audioDest);
        await pipeline(Readable.fromWeb(aRes.body), aws);
        audioReady = true;
      })();
    }
    const tasks = job.segments.filter((s) => s.status !== "complete").map((seg) => {
      const ac = new AbortController();
      job.abortControllers.push(ac);
      return runHttpSegment(job, seg, targetUrl, ac);
    });
    try {
      await Promise.all(audioPromise ? [...tasks, audioPromise] : tasks);
    } catch (err) {
      for (const ac of job.abortControllers) {
        try {
          ac.abort();
        } catch {
        }
      }
      if (audioDest) fs3.rmSync(audioDest, { force: true });
      throw err;
    }
    if (job.status !== "downloading") {
      if (audioDest) fs3.rmSync(audioDest, { force: true });
      return;
    }
    job.status = "merging";
    scheduleBroadcast();
    const rawDest = resolveSafeChildPath(job.partDir, `raw-${job.id}`);
    await mergeSegments(job, rawDest);
    const needsConvert = job.category === "audio" && !job.url.toLowerCase().endsWith(`.${job.container}`) || job.category === "image" && (job.formatId === "image_png" || job.formatId === "image_webp" || job.formatId === "image_jpg");
    const finalName = sanitizeFilename(job.filename);
    const finalDest = resolveSafeChildPath(job.partDir, finalName);
    if (shouldMuxAudio && audioDest && audioReady) {
      try {
        await runFfmpegMuxStreams(rawDest, audioDest, finalDest);
      } finally {
        fs3.rmSync(rawDest, { force: true });
        fs3.rmSync(audioDest, { force: true });
      }
    } else if (needsConvert && ffmpegVersion) {
      await runFfmpegConvertFile(rawDest, finalDest, job.formatId, job.category);
      fs3.rmSync(rawDest, { force: true });
    } else {
      fs3.renameSync(rawDest, finalDest);
    }
    for (const seg of job.segments) {
      const segPath = resolveSafeChildPath(job.partDir, `seg-${seg.index}.part`);
      fs3.rmSync(segPath, { force: true });
    }
    const stat = fs3.statSync(finalDest);
    if (job.category === "video" || job.category === "audio") {
      if (stat.size <= 1e5) {
        fs3.rmSync(finalDest, { force: true });
        throw new Error(
          "Downloaded media is too small (100 KB or less) and would play blank in VLC. Try another quality or use the SJ Salman Jatt Chrome Extension (v4.0) directly inside the page."
        );
      }
      const fd = fs3.openSync(finalDest, "r");
      const head = Buffer.alloc(64);
      const bytesRead = fs3.readSync(fd, head, 0, 64, 0);
      fs3.closeSync(fd);
      const headText = head.subarray(0, bytesRead).toString("utf8").trimStart().toLowerCase();
      if (headText.startsWith("<!doctype") || headText.startsWith("<html") || headText.startsWith("<?xml") || headText.startsWith("<error") || headText.startsWith("{") || headText.startsWith("[") || headText.startsWith("#extm3u")) {
        fs3.rmSync(finalDest, { force: true });
        throw new Error("Downloaded file contains an HTML/XML/JSON error page instead of playable media.");
      }
      if (/\.(mp4|m4a|mov|m4v)$/i.test(finalName) && bytesRead >= 8) {
        const box = head.subarray(4, 8).toString("ascii");
        if (!["ftyp", "moov", "mdat", "free", "wide", "skip", "styp"].includes(box)) {
          fs3.rmSync(finalDest, { force: true });
          throw new Error(
            "Downloaded file is not a valid MP4/M4A video container. Try another quality or use the SJ Salman Jatt Chrome Extension (v4.0) directly inside the page."
          );
        }
      }
    }
    job.outputPath = finalDest;
    job.totalBytes = stat.size;
    job.downloadedBytes = stat.size;
    job.progress = 100;
    job.speedBps = 0;
    job.etaSec = 0;
    job.status = "completed";
    job.completedAt = Date.now();
    job.updatedAt = Date.now();
    scheduleBroadcast();
  } catch (err) {
    if (job.status === "paused" || err?.name === "AbortError") {
      job.status = "paused";
      job.speedBps = 0;
      job.etaSec = null;
      for (const s of job.segments) {
        if (s.status === "receiving") {
          s.status = "paused";
          s.speedBps = 0;
        }
      }
      scheduleBroadcast();
      return;
    }
    job.status = "error";
    job.speedBps = 0;
    job.etaSec = null;
    job.errorMessage = err?.message || "Download failed.";
    job.updatedAt = Date.now();
    for (const s of job.segments) {
      if (s.status === "receiving") {
        s.status = "error";
        s.speedBps = 0;
      }
    }
    scheduleBroadcast();
  } finally {
    job.abortControllers = [];
    pumpQueue();
  }
}
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.get("/api/system", async (_req, res) => {
    const [ytdlp, ffmpegVersion] = await Promise.all([findYtdlp(), findFfmpegVersion()]);
    const caps = {
      ffmpegAvailable: Boolean(ffmpegVersion),
      ffmpegVersion,
      ytdlpAvailable: Boolean(ytdlp.path),
      ytdlpVersion: ytdlp.version,
      maxConnectionsPerJob: globalSettings.maxConnectionsPerJob,
      maxConcurrentJobs: globalSettings.maxConcurrentJobs,
      globalSpeedLimitKbps: globalSettings.globalSpeedLimitKbps,
      supportedPlatforms: SUPPORTED_PLATFORMS
    };
    res.json(caps);
  });
  app.post("/api/settings", (req, res) => {
    const body = req.body ?? {};
    if (typeof body.maxConnectionsPerJob === "number") {
      globalSettings.maxConnectionsPerJob = Math.min(16, Math.max(1, Math.round(body.maxConnectionsPerJob)));
    }
    if (typeof body.maxConcurrentJobs === "number") {
      globalSettings.maxConcurrentJobs = Math.min(5, Math.max(1, Math.round(body.maxConcurrentJobs)));
    }
    if (typeof body.globalSpeedLimitKbps === "number") {
      globalSettings.globalSpeedLimitKbps = Math.min(1024 * 1024, Math.max(0, Math.round(body.globalSpeedLimitKbps)));
    }
    pumpQueue();
    res.json(globalSettings);
  });
  app.post("/api/probe", async (req, res) => {
    try {
      const url = String(req.body?.url || "").trim();
      const cobaltUrl = typeof req.body?.cobaltUrl === "string" ? req.body.cobaltUrl.trim() : void 0;
      if (!url) {
        return res.status(400).json({ error: "Please paste a media URL first." });
      }
      const result = await probeMediaUrl(url, cobaltUrl);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err?.message || "Unable to inspect this URL." });
    }
  });
  const handleExtract = async (req, res) => {
    try {
      const url = String(req.body?.url || req.query?.url || "").trim();
      const cobaltRaw = req.body?.cobaltUrl ?? req.query?.cobaltUrl;
      const cobaltUrl = typeof cobaltRaw === "string" && cobaltRaw.trim() ? cobaltRaw.trim() : void 0;
      if (!url) {
        return res.status(400).json({ ok: false, error: "Please provide a media URL." });
      }
      await validatePublicHttpUrl(url);
      const result = await probeMediaUrl(url, cobaltUrl);
      const safeTitle = sanitizeFilename(result.title || "Salman-Jatt-Media");
      const streams = result.formats.filter((f) => Boolean(f.sourceUrl)).map((f) => {
        const ext = (f.container || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
        const outName = `${safeTitle}.${ext}`;
        return {
          id: f.id,
          label: f.label,
          shortLabel: f.shortLabel,
          category: f.category,
          container: ext,
          resolution: f.resolution || null,
          bitrate: f.bitrate || null,
          sizeBytes: f.sizeBytes ?? null,
          directMatch: Boolean(f.directMatch),
          sourceUrl: f.sourceUrl,
          audioUrl: f.audioUrl || null,
          proxyDownloadUrl: `/api/proxy-download?url=${encodeURIComponent(f.sourceUrl)}&filename=${encodeURIComponent(outName)}`
        };
      });
      return res.json({
        ok: true,
        ...result,
        streams,
        fallbackMirrorUrl: "https://cobalt.tools/"
      });
    } catch (err) {
      return res.status(400).json({
        ok: false,
        error: err?.message || "Unable to extract media stream.",
        fallbackMirrorUrl: "https://cobalt.tools/"
      });
    }
  };
  app.get("/api/extract", handleExtract);
  app.post("/api/extract", handleExtract);
  app.get("/api/proxy-download", async (req, res) => {
    try {
      const rawUrl = String(req.query.url || "").trim();
      if (!rawUrl) {
        return res.status(400).json({ error: "Missing stream URL." });
      }
      await validatePublicHttpUrl(rawUrl);
      const requestedName = String(req.query.filename || "").trim();
      let defaultName = "Salman-Jatt-Media.mp4";
      if (!requestedName) {
        try {
          const base = path4.basename(new URL(rawUrl).pathname);
          if (base && /\.[a-z0-9]{2,5}$/i.test(base)) defaultName = base;
        } catch {
        }
      }
      const safeName = sanitizeFilename(requestedName || defaultName, defaultName);
      const isMediaExt = /\.(mp4|mkv|webm|mov|m4v|mp3|m4a|wav|ogg|flac|aac)$/i.test(safeName);
      const reqHeaders = {};
      if (typeof req.headers.range === "string" && /^bytes=\d*-\d*$/i.test(req.headers.range)) {
        reqHeaders.Range = req.headers.range;
      }
      const ac = new AbortController();
      req.on("close", () => ac.abort());
      const { response } = await safeFetch(
        rawUrl,
        { method: "GET", headers: reqHeaders, signal: ac.signal },
        5,
        25e3
      );
      if (!response.ok && response.status !== 206) {
        await response.body?.cancel().catch(() => {
        });
        return res.status(response.status === 403 || response.status === 404 ? response.status : 502).json({
          error: `Upstream stream returned HTTP ${response.status}.`
        });
      }
      const upstreamCt = (response.headers.get("content-type") || "").toLowerCase();
      if (isMediaExt && (upstreamCt.startsWith("text/html") || upstreamCt.startsWith("application/json") || upstreamCt.startsWith("text/plain") || upstreamCt.startsWith("application/xml") || upstreamCt.startsWith("text/xml"))) {
        await response.body?.cancel().catch(() => {
        });
        return res.status(502).json({
          error: "Upstream returned a webpage instead of a playable MP4/MP3 stream."
        });
      }
      res.status(response.status === 206 ? 206 : 200);
      res.setHeader(
        "Content-Type",
        upstreamCt && upstreamCt !== "application/octet-stream" ? upstreamCt : "application/octet-stream"
      );
      const cl = response.headers.get("content-length");
      if (cl && /^\d+$/.test(cl)) res.setHeader("Content-Length", cl);
      const cr = response.headers.get("content-range");
      if (cr) res.setHeader("Content-Range", cr);
      const ar = response.headers.get("accept-ranges");
      if (ar) res.setHeader("Accept-Ranges", ar);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeName.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store");
      if (!response.body) {
        return res.end();
      }
      await pipeline(Readable.fromWeb(response.body), res);
    } catch (err) {
      if (err?.name === "AbortError" || res.writableEnded) return;
      if (!res.headersSent) {
        res.status(400).json({ error: err?.message || "Proxy download failed." });
      } else {
        res.end();
      }
    }
  });
  app.get("/api/thumb", async (req, res) => {
    try {
      const rawUrl = String(req.query.url || "");
      if (!rawUrl) return res.status(400).end();
      const { response } = await safeFetch(rawUrl, { method: "GET" }, 4, 7e3);
      if (!response.ok) return res.status(404).end();
      const ct = response.headers.get("content-type") || "";
      if (!ct.toLowerCase().startsWith("image/")) {
        await response.body?.cancel().catch(() => {
        });
        return res.status(415).end();
      }
      const cl = Number(response.headers.get("content-length") || 0);
      if (cl > MAX_THUMB_BYTES) {
        await response.body?.cancel().catch(() => {
        });
        return res.status(413).end();
      }
      res.setHeader("Content-Type", ct);
      res.setHeader("Cache-Control", "public, max-age=3600");
      if (!response.body) return res.end();
      const reader = response.body.getReader();
      let sent = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sent += value.byteLength;
        if (sent > MAX_THUMB_BYTES) {
          await reader.cancel().catch(() => {
          });
          break;
        }
        res.write(Buffer.from(value));
      }
      res.end();
    } catch {
      res.status(404).end();
    }
  });
  app.get("/api/downloads", (_req, res) => {
    const list = Array.from(jobs.values()).sort((a, b) => b.createdAt - a.createdAt).map(serializeJob);
    res.json({ jobs: list });
  });
  app.get("/api/downloads/stream", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    sseClients.add(res);
    const initPayload = JSON.stringify({
      type: "jobs",
      jobs: Array.from(jobs.values()).sort((a, b) => b.createdAt - a.createdAt).map(serializeJob)
    });
    res.write(`data: ${initPayload}

`);
    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 2e4);
    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });
  app.post("/api/downloads", async (req, res) => {
    try {
      const body = req.body ?? {};
      const rawUrl = String(body.url || "").trim();
      await validatePublicHttpUrl(rawUrl);
      const resolvedUrl = body.resolvedUrl ? String(body.resolvedUrl).trim() : null;
      if (resolvedUrl) {
        await validatePublicHttpUrl(resolvedUrl);
      }
      const audioUrl = body.audioUrl ? String(body.audioUrl).trim() : null;
      if (audioUrl) {
        await validatePublicHttpUrl(audioUrl);
      }
      const detected = detectPlatform(rawUrl);
      const category = body.category === "audio" || body.category === "image" || body.category === "file" ? body.category : "video";
      const defaultExt = category === "audio" ? "mp3" : category === "image" ? "jpg" : category === "file" ? "bin" : "mp4";
      const container = String(body.container || defaultExt).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || defaultExt;
      const baseTitle = sanitizeFilename(body.title || body.filename || `${detected.name} Download`);
      const filename = baseTitle.toLowerCase().endsWith(`.${container}`) ? baseTitle : `${baseTitle}.${container}`;
      const ytdlp = await findYtdlp();
      const useYtdlp = !resolvedUrl && detected.id !== "direct" && Boolean(ytdlp.path) && category !== "image";
      const id = crypto.randomUUID();
      const partDir = resolveSafeChildPath(JOBS_DIR, id);
      const connections = Math.min(
        16,
        Math.max(1, Number(body.connections) || globalSettings.maxConnectionsPerJob)
      );
      const now = Date.now();
      const job = {
        id,
        url: rawUrl,
        resolvedUrl: resolvedUrl || (detected.id === "direct" ? rawUrl : null),
        audioUrl,
        filename,
        title: baseTitle,
        platform: body.platform || detected.id,
        category,
        formatId: String(body.formatId || "1080p"),
        formatLabel: String(body.formatLabel || container.toUpperCase()),
        container,
        thumbnailUrl: typeof body.thumbnailUrl === "string" && body.thumbnailUrl.startsWith("http") ? body.thumbnailUrl : null,
        status: body.startImmediately === false ? "paused" : "queued",
        totalBytes: Number(body.sizeBytes) > 0 ? Number(body.sizeBytes) : 0,
        downloadedBytes: 0,
        progress: 0,
        speedBps: 0,
        etaSec: null,
        connections,
        resumable: true,
        segments: [],
        speedHistory: [],
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        errorMessage: null,
        engine: useYtdlp ? "yt-dlp" : "direct-http",
        hasOutputFile: false,
        outputPath: null,
        partDir,
        abortControllers: [],
        childProcess: null,
        ytdlpFormat: typeof body.ytdlpFormat === "string" ? body.ytdlpFormat : void 0,
        lastSampleBytes: 0,
        lastSampleTime: now
      };
      jobs.set(id, job);
      scheduleBroadcast();
      pumpQueue();
      res.status(201).json({ job: serializeJob(job) });
    } catch (err) {
      res.status(400).json({ error: err?.message || "Failed to create download task." });
    }
  });
  app.post("/api/downloads/:id/pause", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: "Download not found." });
    if (job.status === "completed") return res.json({ job: serializeJob(job) });
    job.status = "paused";
    job.speedBps = 0;
    job.etaSec = null;
    for (const ac of job.abortControllers) ac.abort();
    job.abortControllers = [];
    if (job.childProcess) {
      job.childProcess.kill("SIGTERM");
      job.childProcess = null;
    }
    for (const seg of job.segments) {
      if (seg.status === "receiving") {
        seg.status = "paused";
        seg.speedBps = 0;
      }
    }
    job.updatedAt = Date.now();
    scheduleBroadcast();
    pumpQueue();
    res.json({ job: serializeJob(job) });
  });
  app.post("/api/downloads/:id/resume", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: "Download not found." });
    if (job.status === "completed" || job.status === "downloading") {
      return res.json({ job: serializeJob(job) });
    }
    job.status = "queued";
    job.errorMessage = null;
    job.updatedAt = Date.now();
    scheduleBroadcast();
    pumpQueue();
    res.json({ job: serializeJob(job) });
  });
  app.post("/api/downloads/:id/retry", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: "Download not found." });
    for (const ac of job.abortControllers) ac.abort();
    job.abortControllers = [];
    if (job.childProcess) job.childProcess.kill("SIGTERM");
    fs3.rmSync(job.partDir, { recursive: true, force: true });
    job.segments = [];
    job.downloadedBytes = 0;
    job.progress = 0;
    job.speedBps = 0;
    job.etaSec = null;
    job.errorMessage = null;
    job.outputPath = null;
    job.status = "queued";
    job.updatedAt = Date.now();
    scheduleBroadcast();
    pumpQueue();
    res.json({ job: serializeJob(job) });
  });
  app.delete("/api/downloads/:id", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: "Download not found." });
    for (const ac of job.abortControllers) ac.abort();
    if (job.childProcess) job.childProcess.kill("SIGTERM");
    fs3.rmSync(job.partDir, { recursive: true, force: true });
    jobs.delete(job.id);
    scheduleBroadcast();
    pumpQueue();
    res.json({ ok: true });
  });
  app.post("/api/downloads/actions/pause-all", (_req, res) => {
    for (const job of jobs.values()) {
      if (job.status === "downloading" || job.status === "queued" || job.status === "probing") {
        job.status = "paused";
        job.speedBps = 0;
        job.etaSec = null;
        for (const ac of job.abortControllers) ac.abort();
        job.abortControllers = [];
        if (job.childProcess) {
          job.childProcess.kill("SIGTERM");
          job.childProcess = null;
        }
      }
    }
    scheduleBroadcast();
    res.json({ ok: true });
  });
  app.post("/api/downloads/actions/resume-all", (_req, res) => {
    for (const job of jobs.values()) {
      if (job.status === "paused" || job.status === "error") {
        job.status = "queued";
        job.errorMessage = null;
      }
    }
    scheduleBroadcast();
    pumpQueue();
    res.json({ ok: true });
  });
  app.post("/api/downloads/actions/clear-completed", (_req, res) => {
    for (const [id, job] of jobs.entries()) {
      if (job.status === "completed") {
        fs3.rmSync(job.partDir, { recursive: true, force: true });
        jobs.delete(id);
      }
    }
    scheduleBroadcast();
    res.json({ ok: true });
  });
  app.get("/api/downloads/:id/file", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || !job.outputPath || !fs3.existsSync(job.outputPath)) {
      return res.status(404).json({ error: "Downloaded file is no longer available." });
    }
    const safeName = sanitizeFilename(job.filename, `${job.title || "video"}.${job.container || "mp4"}`);
    const stat = fs3.statSync(job.outputPath);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", String(stat.size));
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeName.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    const stream = fs3.createReadStream(job.outputPath);
    stream.on("error", () => {
      if (!res.headersSent) {
        res.status(500).json({ error: "Failed to read downloaded file." });
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  });
  app.post("/api/convert", async (req, res) => {
    const ffmpegVer = await findFfmpegVersion();
    if (!ffmpegVer) {
      return res.status(501).json({ error: "FFmpeg is not available on this server." });
    }
    const originalName = sanitizeFilename(String(req.query.filename || "media"), "media");
    const formatId = String(req.query.formatId || "1080p");
    const category = req.query.category === "audio" || req.query.category === "image" ? req.query.category : "video";
    const containerMap = {
      "2160p": "mp4",
      "1440p": "mp4",
      "1080p": "mp4",
      "720p": "mp4",
      "480p": "mp4",
      webm_1080: "webm",
      audio_320: "mp3",
      audio_192: "mp3",
      audio_m4a: "m4a",
      audio_wav: "wav",
      image_png: "png",
      image_jpg: "jpg",
      image_webp: "webp"
    };
    const outExt = containerMap[formatId] || "mp4";
    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(CONVERTS_DIR, id);
    fs3.mkdirSync(workDir, { recursive: true });
    const inExtMatch = originalName.match(/\.([a-z0-9]{2,5})$/i);
    const inputPath = resolveSafeChildPath(workDir, `input.${inExtMatch ? inExtMatch[1].toLowerCase() : "bin"}`);
    const baseName = originalName.replace(/\.[a-z0-9]{2,5}$/i, "");
    const outFilename = sanitizeFilename(`${baseName}_${formatId}.${outExt}`);
    const outputPath = resolveSafeChildPath(workDir, outFilename);
    let received = 0;
    try {
      const ws = fs3.createWriteStream(inputPath);
      await new Promise((resolve, reject) => {
        req.on("data", (chunk) => {
          received += chunk.length;
          if (received > MAX_UPLOAD_BYTES) {
            ws.destroy();
            req.destroy();
            reject(new Error("File exceeds 250 MB converter limit."));
            return;
          }
          ws.write(chunk);
        });
        req.on("end", () => ws.end(() => resolve()));
        req.on("error", (err) => {
          ws.destroy();
          reject(err);
        });
      });
      if (received === 0) {
        fs3.rmSync(workDir, { recursive: true, force: true });
        return res.status(400).json({ error: "Uploaded file is empty." });
      }
      const now = Date.now();
      const job = {
        id,
        url: "local://converter",
        resolvedUrl: null,
        filename: outFilename,
        title: `${baseName} (${outExt.toUpperCase()})`,
        platform: "direct",
        category,
        formatId,
        formatLabel: `${formatId.replace("audio_", "").replace("image_", "").toUpperCase()}`,
        container: outExt,
        thumbnailUrl: null,
        status: "merging",
        totalBytes: received,
        downloadedBytes: received,
        progress: 50,
        speedBps: 0,
        etaSec: null,
        connections: 1,
        resumable: false,
        segments: [
          { index: 0, start: 0, end: received, downloaded: received, status: "receiving", speedBps: 0 }
        ],
        speedHistory: [],
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        errorMessage: null,
        engine: "ffmpeg-convert",
        hasOutputFile: false,
        outputPath: null,
        partDir: workDir,
        abortControllers: [],
        childProcess: null,
        lastSampleBytes: received,
        lastSampleTime: now
      };
      jobs.set(id, job);
      scheduleBroadcast();
      await runFfmpegConvertFile(inputPath, outputPath, formatId, category);
      fs3.rmSync(inputPath, { force: true });
      const stat = fs3.statSync(outputPath);
      job.outputPath = outputPath;
      job.totalBytes = stat.size;
      job.downloadedBytes = stat.size;
      job.progress = 100;
      job.status = "completed";
      job.segments[0].status = "complete";
      job.segments[0].downloaded = stat.size;
      job.completedAt = Date.now();
      job.updatedAt = Date.now();
      scheduleBroadcast();
      res.json({ job: serializeJob(job) });
    } catch (err) {
      fs3.rmSync(workDir, { recursive: true, force: true });
      jobs.delete(id);
      scheduleBroadcast();
      res.status(500).json({ error: err?.message || "Conversion failed." });
    }
  });
  const buildDubArtifact = async (params) => {
    const language = resolveDubLanguage(params.targetLangRaw);
    const voice = resolveDubVoice(params.voiceRaw);
    const translatedFull = await translateTranscript(params.originalText, language);
    const truncated = translatedFull.length > MAX_DUB_TEXT_CHARS;
    const wavBuf = await synthesizeSpeechWav(translatedFull, language, voice);
    const wavPath = resolveSafeChildPath(params.workDir, "dub.wav");
    fs3.writeFileSync(wavPath, wavBuf);
    const ffmpegVer = await findFfmpegVersion();
    let mp3Path = null;
    let muxedVideoPath = null;
    if (ffmpegVer) {
      try {
        const candidateMp3 = resolveSafeChildPath(params.workDir, "dub.mp3");
        await convertWavToMp3(wavPath, candidateMp3);
        if (fs3.existsSync(candidateMp3)) mp3Path = candidateMp3;
      } catch {
      }
      if (params.videoSourcePath && fs3.existsSync(params.videoSourcePath)) {
        try {
          const candidateMux = resolveSafeChildPath(params.workDir, "dubbed.mp4");
          await muxDubbedAudioIntoVideo(params.videoSourcePath, wavPath, candidateMux);
          if (fs3.existsSync(candidateMux)) muxedVideoPath = candidateMux;
        } catch {
        }
      }
    }
    const safeBaseName = sanitizeFilename(
      `${params.sourceLabel.replace(/\.[a-z0-9]{2,5}$/i, "")}_${language.name}`,
      "ai_downloader_dub"
    );
    const createdAt = Date.now();
    dubRecords.set(params.id, {
      id: params.id,
      dir: params.workDir,
      wavPath,
      mp3Path,
      muxedVideoPath,
      safeBaseName,
      createdAt
    });
    if (dubRecords.size > 20) {
      const oldest = Array.from(dubRecords.values()).sort((a, b) => a.createdAt - b.createdAt)[0];
      if (oldest && oldest.id !== params.id) {
        fs3.rmSync(oldest.dir, { recursive: true, force: true });
        dubRecords.delete(oldest.id);
      }
    }
    return {
      id: params.id,
      sourceLabel: params.sourceLabel,
      language,
      voice,
      originalText: params.originalText,
      translatedText: truncated ? translatedFull.slice(0, MAX_DUB_TEXT_CHARS) : translatedFull,
      truncated,
      audioUrl: `/api/dub/audio/${encodeURIComponent(params.id)}?format=wav`,
      mp3Url: mp3Path ? `/api/dub/audio/${encodeURIComponent(params.id)}?format=mp3` : null,
      muxedVideoUrl: muxedVideoPath ? `/api/dub/audio/${encodeURIComponent(params.id)}?format=video` : null,
      audioSizeBytes: wavBuf.length,
      createdAt
    };
  };
  app.get("/api/dub/options", async (_req, res) => {
    const [ffmpegVer, ytdlp] = await Promise.all([findFfmpegVersion(), findYtdlp()]);
    res.json({
      languages: DUB_LANGUAGES,
      voices: DUB_VOICES,
      ffmpegAvailable: Boolean(ffmpegVer),
      ytdlpAvailable: Boolean(ytdlp.path),
      maxDurationSec: MAX_DUB_DURATION_SEC,
      maxTextChars: MAX_DUB_TEXT_CHARS
    });
  });
  app.post("/api/dub/from-text", async (req, res) => {
    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    try {
      ensureGeminiConfigured();
      const rawText = String(req.body?.text || "").trim();
      if (!rawText) {
        return res.status(400).json({ error: "Paste a video script, transcript, or lyrics first." });
      }
      if (rawText.length > 6e3) {
        return res.status(400).json({ error: "Text is too long (maximum 6,000 characters per dub)." });
      }
      const sourceLabel = sanitizeFilename(String(req.body?.title || "Translated Script"), "Translated Script");
      fs3.mkdirSync(workDir, { recursive: true });
      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel,
        originalText: rawText,
        targetLangRaw: req.body?.targetLang,
        voiceRaw: req.body?.voice
      });
      res.json(result);
    } catch (err) {
      fs3.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });
  app.post("/api/dub/from-job/:id", async (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || !job.outputPath || !fs3.existsSync(job.outputPath)) {
      return res.status(404).json({ error: "Completed download file was not found." });
    }
    if (job.category === "image") {
      return res.status(400).json({ error: "Images do not have an audio track to translate." });
    }
    const ffmpegVer = await findFfmpegVersion();
    if (!ffmpegVer) {
      return res.status(501).json({ error: "FFmpeg is required on the server to extract audio tracks." });
    }
    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    fs3.mkdirSync(workDir, { recursive: true });
    try {
      ensureGeminiConfigured();
      const extractedMp3 = resolveSafeChildPath(workDir, "source.mp3");
      await extractCompressedAudio(job.outputPath, extractedMp3);
      const audioBuf = fs3.readFileSync(extractedMp3);
      const originalText = await transcribeAudioBuffer(audioBuf, "audio/mp3");
      fs3.rmSync(extractedMp3, { force: true });
      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel: job.title || job.filename,
        originalText,
        targetLangRaw: req.body?.targetLang,
        voiceRaw: req.body?.voice,
        videoSourcePath: job.category === "video" ? job.outputPath : null
      });
      res.json(result);
    } catch (err) {
      fs3.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });
  app.post("/api/dub/from-file", async (req, res) => {
    const ffmpegVer = await findFfmpegVersion();
    if (!ffmpegVer) {
      return res.status(501).json({ error: "FFmpeg is required on the server to extract audio." });
    }
    const originalName = sanitizeFilename(String(req.query.filename || "media"), "media");
    const isVideo = String(req.query.isVideo || "") === "1" || /\.(mp4|mkv|webm|mov|avi|m4v|ts|flv)$/i.test(originalName);
    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    fs3.mkdirSync(workDir, { recursive: true });
    const inExtMatch = originalName.match(/\.([a-z0-9]{2,5})$/i);
    const inputPath = resolveSafeChildPath(
      workDir,
      `upload.${inExtMatch ? inExtMatch[1].toLowerCase() : "bin"}`
    );
    let received = 0;
    try {
      ensureGeminiConfigured();
      const ws = fs3.createWriteStream(inputPath);
      await new Promise((resolve, reject) => {
        req.on("data", (chunk) => {
          received += chunk.length;
          if (received > MAX_DUB_UPLOAD_BYTES) {
            ws.destroy();
            req.destroy();
            reject(new Error("File exceeds the 100 MB audio translation limit."));
            return;
          }
          ws.write(chunk);
        });
        req.on("end", () => ws.end(() => resolve()));
        req.on("error", (err) => {
          ws.destroy();
          reject(err);
        });
      });
      if (received === 0) {
        throw new Error("Uploaded file is empty.");
      }
      const extractedMp3 = resolveSafeChildPath(workDir, "source.mp3");
      await extractCompressedAudio(inputPath, extractedMp3);
      const audioBuf = fs3.readFileSync(extractedMp3);
      const originalText = await transcribeAudioBuffer(audioBuf, "audio/mp3");
      fs3.rmSync(extractedMp3, { force: true });
      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel: originalName,
        originalText,
        targetLangRaw: req.query.targetLang,
        voiceRaw: req.query.voice,
        videoSourcePath: isVideo ? inputPath : null
      });
      fs3.rmSync(inputPath, { force: true });
      res.json(result);
    } catch (err) {
      fs3.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });
  app.post("/api/dub/from-url", async (req, res) => {
    const rawUrl = String(req.body?.url || "").trim();
    if (!rawUrl) {
      return res.status(400).json({ error: "Please paste a video or audio URL first." });
    }
    try {
      await validatePublicHttpUrl(rawUrl);
    } catch (err) {
      return res.status(400).json({ error: err?.message || "Invalid or disallowed URL." });
    }
    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    fs3.mkdirSync(workDir, { recursive: true });
    try {
      ensureGeminiConfigured();
      const ffmpegVer = await findFfmpegVersion();
      if (!ffmpegVer) {
        throw new Error("FFmpeg is required on the server to process audio streams.");
      }
      const probe = await probeMediaUrl(rawUrl);
      const directFormat = probe.formats.find((f) => Boolean(f.sourceUrl) && f.category !== "image");
      const directMediaUrl = (probe.isDirectMedia && probe.category !== "image" ? probe.url : null) || directFormat?.sourceUrl || null;
      const sourcePath = resolveSafeChildPath(workDir, "fetched.bin");
      const extractedMp3 = resolveSafeChildPath(workDir, "source.mp3");
      let canMuxVideo = false;
      if (directMediaUrl) {
        await validatePublicHttpUrl(directMediaUrl);
        const { response } = await safeFetch(directMediaUrl, { method: "GET" }, 5, 25e3);
        if (!response.ok || !response.body) {
          throw new Error(`Could not fetch media stream (HTTP ${response.status}).`);
        }
        const ct = (response.headers.get("content-type") || "").toLowerCase();
        canMuxVideo = ct.startsWith("video/") || /\.(mp4|mkv|webm|mov|m4v)(\?|$)/i.test(directMediaUrl);
        const ws = fs3.createWriteStream(sourcePath);
        const reader = response.body.getReader();
        let downloaded = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            downloaded += value.byteLength;
            if (downloaded > MAX_DUB_URL_BYTES) {
              await reader.cancel().catch(() => {
              });
              break;
            }
            ws.write(Buffer.from(value));
          }
        } finally {
          await new Promise((resolve) => ws.end(() => resolve()));
        }
        if (downloaded === 0) throw new Error("Fetched media stream is empty.");
        await extractCompressedAudio(sourcePath, extractedMp3);
      } else {
        const ytdlp = await findYtdlp();
        if (!ytdlp.path) {
          fs3.rmSync(workDir, { recursive: true, force: true });
          return res.status(422).json({
            error: `${probe.platformName} pages require yt-dlp on this server host to pull the live audio track directly. You can upload the downloaded video/audio file here, paste the transcript or lyrics in Script mode, or run the PC Setup bundle with yt-dlp.`,
            needsTool: true,
            platformName: probe.platformName
          });
        }
        const outTemplate = resolveSafeChildPath(workDir, "yt_audio.%(ext)s");
        await new Promise((resolve, reject) => {
          const proc = spawn3(
            ytdlp.path,
            [
              "--no-playlist",
              "-f",
              "bestaudio/best",
              "-x",
              "--audio-format",
              "mp3",
              "--max-filesize",
              "50M",
              "-o",
              outTemplate,
              "--",
              rawUrl
            ],
            { stdio: ["ignore", "ignore", "pipe"] }
          );
          let stderr = "";
          const timer = setTimeout(() => {
            proc.kill("SIGTERM");
            reject(new Error("Audio extraction timed out."));
          }, 12e4);
          proc.stderr.on("data", (chunk) => {
            stderr += String(chunk);
            if (stderr.length > 3e3) stderr = stderr.slice(-3e3);
          });
          proc.on("error", (e) => {
            clearTimeout(timer);
            reject(e);
          });
          proc.on("close", (code) => {
            clearTimeout(timer);
            if (code === 0) resolve();
            else reject(new Error(stderr.trim().split("\n").pop() || "yt-dlp could not extract audio."));
          });
        });
        const produced = fs3.readdirSync(workDir).find((f) => f.startsWith("yt_audio."));
        if (!produced) throw new Error("Audio track could not be extracted from this link.");
        const ytFile = resolveSafeChildPath(workDir, produced);
        await extractCompressedAudio(ytFile, extractedMp3);
        fs3.rmSync(ytFile, { force: true });
      }
      const audioBuf = fs3.readFileSync(extractedMp3);
      const originalText = await transcribeAudioBuffer(audioBuf, "audio/mp3");
      fs3.rmSync(extractedMp3, { force: true });
      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel: probe.title || `${probe.platformName} Media`,
        originalText,
        targetLangRaw: req.body?.targetLang,
        voiceRaw: req.body?.voice,
        videoSourcePath: canMuxVideo && fs3.existsSync(sourcePath) ? sourcePath : null
      });
      fs3.rmSync(sourcePath, { force: true });
      res.json(result);
    } catch (err) {
      fs3.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });
  app.get("/api/dub/audio/:id", (req, res) => {
    const id = String(req.params.id || "");
    if (!UUID_RE.test(id)) {
      return res.status(400).json({ error: "Invalid audio ID." });
    }
    const rec = dubRecords.get(id);
    if (!rec) {
      return res.status(404).json({ error: "Translated audio is no longer available." });
    }
    const format = String(req.query.format || "wav");
    const isDownload = String(req.query.download || "") === "1";
    let filePath = rec.wavPath;
    let ext = "wav";
    let contentType = "audio/wav";
    if (format === "mp3") {
      filePath = rec.mp3Path;
      ext = "mp3";
      contentType = "audio/mpeg";
    } else if (format === "video") {
      filePath = rec.muxedVideoPath;
      ext = "mp4";
      contentType = "video/mp4";
    }
    if (!filePath || !fs3.existsSync(filePath)) {
      return res.status(404).json({ error: "Requested audio format is not available." });
    }
    const downloadName = sanitizeFilename(`${rec.safeBaseName}.${ext}`, `dub.${ext}`);
    if (isDownload) {
      return res.download(filePath, downloadName);
    }
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(filePath);
  });
  const resolveRequestOrigin = (req) => {
    const queryOrigin = typeof req.query.origin === "string" ? req.query.origin.trim() : "";
    if (queryOrigin) return normalizeAppOrigin(queryOrigin);
    if (process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL)) {
      return normalizeAppOrigin(process.env.APP_URL);
    }
    const protoHeader = String(req.headers["x-forwarded-proto"] || req.protocol || "http").split(",")[0].trim();
    const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || `localhost:${PORT}`).split(",")[0].trim();
    return normalizeAppOrigin(`${protoHeader}://${hostHeader}`);
  };
  const sendExtensionZip = (req, res) => {
    const origin = resolveRequestOrigin(req);
    const zipBuffer = buildExtensionZip(origin);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="salman-jatt-extension.zip"');
    res.setHeader("Content-Length", String(zipBuffer.length));
    res.send(zipBuffer);
  };
  const sendUserscript = (req, res) => {
    const origin = resolveRequestOrigin(req);
    const script = buildUserscript(origin);
    res.setHeader("Content-Type", "text/javascript; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="salman-jatt.user.js"');
    res.send(script);
  };
  const sendPcSetupZip = (req, res) => {
    const origin = resolveRequestOrigin(req);
    const zipBuffer = buildPcSetupZip(origin);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="salman-jatt-pc-setup.zip"');
    res.setHeader("Content-Length", String(zipBuffer.length));
    res.send(zipBuffer);
  };
  app.get("/api/integration/salman-jatt-extension.zip", sendExtensionZip);
  app.get("/api/integration/ai-downloader-extension.zip", sendExtensionZip);
  app.get("/api/integration/extension.zip", sendExtensionZip);
  app.get("/api/integration/salman-jatt.user.js", sendUserscript);
  app.get("/api/integration/ai-downloader.user.js", sendUserscript);
  app.get("/api/integration/velograb.user.js", sendUserscript);
  app.get("/api/integration/salman-jatt-pc-setup.zip", sendPcSetupZip);
  app.get("/api/integration/ai-downloader-pc-setup.zip", sendPcSetupZip);
  const setMuxCors = (req, res) => {
    const reqOrigin = String(req.headers.origin || "");
    if (reqOrigin && (reqOrigin.startsWith("chrome-extension://") || reqOrigin.startsWith("moz-extension://") || /^https?:\/\//i.test(reqOrigin))) {
      res.setHeader("Access-Control-Allow-Origin", reqOrigin);
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Filename");
    res.setHeader("Access-Control-Max-Age", "600");
  };
  const cleanupMuxSession = (id) => {
    const rec = muxSessions.get(id);
    if (!rec) return;
    muxSessions.delete(id);
    try {
      fs3.rmSync(rec.dir, { recursive: true, force: true });
    } catch {
    }
  };
  setInterval(() => {
    const now = Date.now();
    for (const [id, rec] of muxSessions.entries()) {
      if (rec.expiresAt <= now) cleanupMuxSession(id);
    }
  }, 6e4).unref?.();
  const pipeBodyToFile = (req, destPath, maxBytes) => new Promise((resolve, reject) => {
    let bytes = 0;
    let aborted = false;
    const ws = fs3.createWriteStream(destPath);
    const fail = (err) => {
      if (aborted) return;
      aborted = true;
      ws.destroy();
      try {
        fs3.rmSync(destPath, { force: true });
      } catch {
      }
      reject(err);
    };
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        fail(new Error("Uploaded stream exceeds size limit."));
        req.destroy();
      }
    });
    req.on("error", (err) => fail(err instanceof Error ? err : new Error("Upload failed.")));
    ws.on("error", (err) => fail(err instanceof Error ? err : new Error("Disk write failed.")));
    ws.on("finish", () => {
      if (!aborted) resolve(bytes);
    });
    req.pipe(ws);
  });
  app.options("/api/mux/*", (req, res) => {
    setMuxCors(req, res);
    res.status(204).end();
  });
  app.post("/api/mux/session", (req, res) => {
    setMuxCors(req, res);
    const body = req.body || {};
    const mode = body.mode === "mp3" ? "mp3" : "mp4";
    const rawTitle = sanitizeFilename(String(body.title || "Salman-Jatt-Video").replace(/\.[a-z0-9]{2,5}$/i, ""));
    const id = crypto.randomUUID();
    const dir = resolveSafeChildPath(MUX_DIR, id);
    fs3.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const rec = {
      id,
      dir,
      videoPath: null,
      audioPath: null,
      outputPath: null,
      filename: `${rawTitle}.${mode}`,
      mode,
      createdAt: now,
      expiresAt: now + 15 * 6e4
    };
    muxSessions.set(id, rec);
    res.status(201).json({ id, filename: rec.filename, mode });
  });
  app.put("/api/mux/:id/video", async (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: "Invalid session ID." });
    const rec = muxSessions.get(id);
    if (!rec) return res.status(404).json({ error: "Mux session expired." });
    const dest = resolveSafeChildPath(rec.dir, "video.track");
    try {
      const sizeBytes = await pipeBodyToFile(req, dest, MAX_MUX_VIDEO_BYTES);
      if (sizeBytes < 1024) {
        fs3.rmSync(dest, { force: true });
        return res.status(400).json({ error: "Empty video track received." });
      }
      rec.videoPath = dest;
      rec.expiresAt = Date.now() + 15 * 6e4;
      return res.json({ ok: true, sizeBytes });
    } catch (err) {
      return res.status(413).json({ error: err?.message || "Video upload failed." });
    }
  });
  app.put("/api/mux/:id/audio", async (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: "Invalid session ID." });
    const rec = muxSessions.get(id);
    if (!rec) return res.status(404).json({ error: "Mux session expired." });
    const dest = resolveSafeChildPath(rec.dir, "audio.track");
    try {
      const sizeBytes = await pipeBodyToFile(req, dest, MAX_MUX_AUDIO_BYTES);
      if (sizeBytes < 512) {
        fs3.rmSync(dest, { force: true });
        return res.status(400).json({ error: "Empty audio track received." });
      }
      rec.audioPath = dest;
      rec.expiresAt = Date.now() + 15 * 6e4;
      return res.json({ ok: true, sizeBytes });
    } catch (err) {
      return res.status(413).json({ error: err?.message || "Audio upload failed." });
    }
  });
  app.post("/api/mux/:id/merge", async (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: "Invalid session ID." });
    const rec = muxSessions.get(id);
    if (!rec) return res.status(404).json({ error: "Mux session expired." });
    const ffmpegVersion = await findFfmpegVersion();
    if (!ffmpegVersion) {
      return res.status(503).json({ error: "FFmpeg is unavailable on the server." });
    }
    const outputPath = resolveSafeChildPath(rec.dir, rec.filename);
    try {
      if (rec.mode === "mp3") {
        if (!rec.audioPath || !fs3.existsSync(rec.audioPath)) {
          return res.status(400).json({ error: "Audio track is missing." });
        }
        await runFfmpegConvertFile(rec.audioPath, outputPath, "audio_320", "audio");
        fs3.rmSync(rec.audioPath, { force: true });
        rec.audioPath = null;
      } else {
        if (!rec.videoPath || !fs3.existsSync(rec.videoPath) || !rec.audioPath || !fs3.existsSync(rec.audioPath)) {
          return res.status(400).json({ error: "Both video and audio tracks are required." });
        }
        await runFfmpegMuxStreams(rec.videoPath, rec.audioPath, outputPath);
        fs3.rmSync(rec.videoPath, { force: true });
        fs3.rmSync(rec.audioPath, { force: true });
        rec.videoPath = null;
        rec.audioPath = null;
      }
      const stat = fs3.statSync(outputPath);
      if (stat.size < 4096) {
        fs3.rmSync(outputPath, { force: true });
        return res.status(500).json({ error: "Merged output file is unexpectedly empty." });
      }
      rec.outputPath = outputPath;
      rec.expiresAt = Date.now() + 10 * 6e4;
      return res.json({
        ok: true,
        downloadUrl: `/api/mux/${id}/file`,
        filename: rec.filename,
        sizeBytes: stat.size
      });
    } catch (err) {
      return res.status(500).json({ error: err?.message || "FFmpeg merge failed." });
    }
  });
  app.get("/api/mux/:id/file", (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: "Invalid session ID." });
    const rec = muxSessions.get(id);
    if (!rec || !rec.outputPath || !fs3.existsSync(rec.outputPath)) {
      return res.status(404).json({ error: "Merged file expired or not found." });
    }
    const stat = fs3.statSync(rec.outputPath);
    const safeName = sanitizeFilename(rec.filename, "Salman-Jatt-Video.mp4");
    res.setHeader("Content-Type", rec.mode === "mp3" ? "audio/mpeg" : "video/mp4");
    res.setHeader("Content-Length", String(stat.size));
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeName.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    const stream = fs3.createReadStream(rec.outputPath);
    stream.on("error", () => {
      if (!res.headersSent) res.status(500).end();
    });
    res.on("finish", () => {
      setTimeout(() => cleanupMuxSession(id), 12e4).unref?.();
    });
    stream.pipe(res);
  });
  app.get("/favicon.ico", (_req, res) => {
    const baseDir = process.env.NODE_ENV === "production" ? "dist" : "public";
    const iconPath = path4.resolve(process.cwd(), baseDir, "pwa-192x192.png");
    if (!fs3.existsSync(iconPath)) return res.status(204).end();
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.sendFile(iconPath);
  });
  app.get("/manifest.webmanifest", (_req, res) => {
    const baseDir = process.env.NODE_ENV === "production" ? "dist" : "public";
    const manifestPath = path4.resolve(process.cwd(), baseDir, "manifest.webmanifest");
    if (!fs3.existsSync(manifestPath)) return res.status(404).end();
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(manifestPath);
  });
  app.get("/sw.js", (_req, res) => {
    const swPath = process.env.NODE_ENV === "production" ? path4.resolve(process.cwd(), "dist", "sw.js") : path4.resolve(process.cwd(), "public", "sw.js");
    if (!fs3.existsSync(swPath)) return res.status(404).end();
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Service-Worker-Allowed", "/");
    res.sendFile(swPath);
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });
  if (process.env.NODE_ENV === "production") {
    const distDir = path4.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path4.join(distDir, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Salman Jatt server running on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
