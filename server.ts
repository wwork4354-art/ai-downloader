import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import type {
  DownloadJob,
  MediaCategory,
  PlatformId,
  SegmentState,
  SystemCapabilities,
} from './src/types.ts';
import {
  SUPPORTED_PLATFORMS,
  detectPlatform,
  findFfmpegVersion,
  findYtdlp,
  probeMediaUrl,
} from './server/probe.ts';
import {
  resolveSafeChildPath,
  safeFetch,
  sanitizeFilename,
  validatePublicHttpUrl,
} from './server/security.ts';
import {
  buildExtensionZip,
  buildPcSetupZip,
  buildUserscript,
  normalizeAppOrigin,
} from './server/extension.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(os.tmpdir(), 'velograb-storage');
const JOBS_DIR = path.join(DATA_DIR, 'jobs');
const CONVERTS_DIR = path.join(DATA_DIR, 'converts');
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB local converter cap
const MAX_THUMB_BYTES = 5 * 1024 * 1024;

fs.mkdirSync(JOBS_DIR, { recursive: true });
fs.mkdirSync(CONVERTS_DIR, { recursive: true });

interface InternalJob extends DownloadJob {
  outputPath: string | null;
  partDir: string;
  abortControllers: AbortController[];
  childProcess: ChildProcess | null;
  ytdlpFormat?: string;
  lastSampleBytes: number;
  lastSampleTime: number;
}

const jobs = new Map<string, InternalJob>();
const sseClients = new Set<Response>();

let globalSettings = {
  maxConnectionsPerJob: 16,
  maxConcurrentJobs: 4,
  globalSpeedLimitKbps: 0,
};

function serializeJob(job: InternalJob): DownloadJob {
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
    hasOutputFile: Boolean(outputPath && fs.existsSync(outputPath)),
  };
}

let broadcastTimer: NodeJS.Timeout | null = null;
function scheduleBroadcast() {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    if (sseClients.size === 0) return;
    const payload = JSON.stringify({
      type: 'jobs',
      jobs: Array.from(jobs.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(serializeJob),
    });
    for (const res of sseClients) {
      try {
        res.write(`data: ${payload}\n\n`);
      } catch {
        sseClients.delete(res);
      }
    }
  }, 120);
}

function recordSpeedSample(job: InternalJob) {
  const now = Date.now();
  const dt = (now - job.lastSampleTime) / 1000;
  if (dt < 0.35) return;
  const delta = Math.max(0, job.downloadedBytes - job.lastSampleBytes);
  const bps = Math.round(delta / dt);
  job.speedBps = bps;
  job.etaSec =
    bps > 0 && job.totalBytes > job.downloadedBytes
      ? Math.round((job.totalBytes - job.downloadedBytes) / bps)
      : null;
  job.lastSampleBytes = job.downloadedBytes;
  job.lastSampleTime = now;
  job.speedHistory.push({ t: now, bps });
  if (job.speedHistory.length > 48) {
    job.speedHistory.shift();
  }
  job.updatedAt = now;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function countActiveJobs(): number {
  let c = 0;
  for (const j of jobs.values()) {
    if (j.status === 'downloading' || j.status === 'merging' || j.status === 'probing') c++;
  }
  return c;
}

function pumpQueue() {
  while (countActiveJobs() < globalSettings.maxConcurrentJobs) {
    const next = Array.from(jobs.values())
      .filter((j) => j.status === 'queued')
      .sort((a, b) => a.createdAt - b.createdAt)[0];
    if (!next) break;
    void startJobExecution(next);
  }
}

async function applyGlobalThrottle(chunkBytes: number) {
  const limitKbps = globalSettings.globalSpeedLimitKbps;
  if (limitKbps <= 0) return;
  const active = Math.max(1, countActiveJobs());
  const perJobBps = (limitKbps * 1024) / active;
  const ms = Math.min(250, Math.floor((chunkBytes / perJobBps) * 1000));
  if (ms > 4) await sleep(ms);
}

async function runHttpSegment(
  job: InternalJob,
  seg: SegmentState,
  targetUrl: string,
  controller: AbortController
): Promise<void> {
  const segPath = resolveSafeChildPath(job.partDir, `seg-${seg.index}.part`);
  let existingSize = 0;
  if (fs.existsSync(segPath)) {
    existingSize = fs.statSync(segPath).size;
  }
  seg.downloaded = existingSize;

  if (seg.end >= 0 && seg.start + existingSize > seg.end) {
    seg.status = 'complete';
    seg.speedBps = 0;
    return;
  }

  seg.status = 'receiving';
  const headers: Record<string, string> = {
    Connection: 'keep-alive',
  };
  if (seg.end >= 0) {
    headers.Range = `bytes=${seg.start + existingSize}-${seg.end}`;
  } else if (existingSize > 0) {
    headers.Range = `bytes=${existingSize}-`;
  }

  const { response } = await safeFetch(targetUrl, { headers, signal: controller.signal }, 5, 30000);
  if (!response.ok && response.status !== 206) {
    throw new Error(`Server returned HTTP ${response.status}`);
  }
  if (!response.body) {
    throw new Error('Response body is empty.');
  }

  const flags = response.status === 206 && existingSize > 0 ? 'a' : 'w';
  if (flags === 'w') {
    seg.downloaded = 0;
  }

  const ws = fs.createWriteStream(segPath, { flags, highWaterMark: 256 * 1024 });
  const reader = response.body.getReader();
  let segWindowBytes = 0;
  let segWindowTime = Date.now();

  try {
    while (true) {
      if (controller.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const ok = ws.write(Buffer.from(value));
        if (!ok) {
          await new Promise<void>((resolve) => ws.once('drain', resolve));
        }
        seg.downloaded += value.byteLength;
        segWindowBytes += value.byteLength;
        const now = Date.now();
        if (now - segWindowTime >= 400) {
          seg.speedBps = Math.round((segWindowBytes / (now - segWindowTime)) * 1000);
          segWindowBytes = 0;
          segWindowTime = now;
        }
        job.downloadedBytes = job.segments.reduce((acc, s) => acc + s.downloaded, 0);
        if (job.totalBytes > 0) {
          job.progress = Math.min(99, Math.round((job.downloadedBytes / job.totalBytes) * 100));
        }
        recordSpeedSample(job);
        scheduleBroadcast();
        await applyGlobalThrottle(value.byteLength);
      }
    }
    await new Promise<void>((resolve, reject) => {
      ws.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
    seg.status = 'complete';
    seg.speedBps = 0;
  } catch (err) {
    ws.destroy();
    await reader.cancel().catch(() => {});
    throw err;
  }
}

async function mergeSegments(job: InternalJob, destPath: string) {
  const out = fs.createWriteStream(destPath);
  for (const seg of job.segments) {
    const segPath = resolveSafeChildPath(job.partDir, `seg-${seg.index}.part`);
    if (!fs.existsSync(segPath)) continue;
    await pipeline(fs.createReadStream(segPath), out, { end: false });
  }
  await new Promise<void>((resolve, reject) => {
    out.end((err?: Error | null) => (err ? reject(err) : resolve()));
  });
}

async function runFfmpegConvertFile(
  inputPath: string,
  outputPath: string,
  formatId: string,
  category: MediaCategory
): Promise<void> {
  const args: string[] = ['-y', '-i', inputPath];

  if (category === 'audio') {
    args.push('-vn');
    if (formatId === 'audio_320') {
      args.push('-c:a', 'libmp3lame', '-b:a', '320k');
    } else if (formatId === 'audio_192') {
      args.push('-c:a', 'libmp3lame', '-b:a', '192k');
    } else if (formatId === 'audio_m4a') {
      args.push('-c:a', 'aac', '-b:a', '256k');
    } else {
      args.push('-c:a', 'pcm_s16le');
    }
  } else if (category === 'image') {
    args.push('-frames:v', '1');
    if (formatId === 'image_webp') {
      args.push('-quality', '90');
    } else if (formatId === 'image_jpg') {
      args.push('-q:v', '2');
    }
  } else {
    const scaleMap: Record<string, string> = {
      '2160p': 'scale=-2:2160',
      '1440p': 'scale=-2:1440',
      '1080p': 'scale=-2:1080',
      '720p': 'scale=-2:720',
      '480p': 'scale=-2:480',
    };
    if (scaleMap[formatId]) {
      args.push('-vf', scaleMap[formatId]);
    }
    if (outputPath.endsWith('.webm')) {
      args.push('-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-c:a', 'libopus');
    } else {
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart');
    }
  }

  args.push(outputPath);

  await new Promise<void>((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-260)}`));
    });
  });
}

async function runYtdlpJob(job: InternalJob, ytdlpPath: string): Promise<void> {
  fs.mkdirSync(job.partDir, { recursive: true });
  const baseName = sanitizeFilename(job.filename.replace(/\.[a-z0-9]{2,5}$/i, ''));
  const outputTemplate = path.join(job.partDir, `${baseName}.%(ext)s`);

  const args: string[] = [
    '--newline',
    '--no-playlist',
    '--continue',
    '--concurrent-fragments',
    String(Math.min(16, Math.max(1, job.connections))),
    '-o',
    outputTemplate,
  ];

  if (job.category === 'audio') {
    args.push('-x', '--audio-format', job.container === 'wav' ? 'wav' : job.container === 'm4a' ? 'm4a' : 'mp3');
    if (job.formatId === 'audio_320') args.push('--audio-quality', '0');
    else if (job.formatId === 'audio_192') args.push('--audio-quality', '5');
  } else {
    args.push('-f', job.ytdlpFormat || 'bestvideo+bestaudio/best', '--merge-output-format', 'mp4');
  }

  if (globalSettings.globalSpeedLimitKbps > 0) {
    args.push('--limit-rate', `${globalSettings.globalSpeedLimitKbps}K`);
  }
  args.push('--', job.url);

  job.segments = [
    {
      index: 0,
      start: 0,
      end: -1,
      downloaded: 0,
      status: 'receiving',
      speedBps: 0,
    },
  ];
  job.status = 'downloading';
  scheduleBroadcast();

  await new Promise<void>((resolve, reject) => {
    const child = spawn(ytdlpPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    job.childProcess = child;
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      const text = String(chunk);
      const pctMatch = text.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (pctMatch) {
        job.progress = Math.min(99, Math.round(Number(pctMatch[1])));
      }
      const speedMatch = text.match(/at\s+(\d+(?:\.\d+)?)(KiB|MiB|GiB|B)\/s/);
      if (speedMatch) {
        const val = Number(speedMatch[1]);
        const mult =
          speedMatch[2] === 'GiB' ? 1024 ** 3 : speedMatch[2] === 'MiB' ? 1024 ** 2 : speedMatch[2] === 'KiB' ? 1024 : 1;
        job.speedBps = Math.round(val * mult);
        job.speedHistory.push({ t: Date.now(), bps: job.speedBps });
        if (job.speedHistory.length > 48) job.speedHistory.shift();
      }
      const sizeMatch = text.match(/of\s+~?(\d+(?:\.\d+)?)(KiB|MiB|GiB|B)/);
      if (sizeMatch) {
        const val = Number(sizeMatch[1]);
        const mult =
          sizeMatch[2] === 'GiB' ? 1024 ** 3 : sizeMatch[2] === 'MiB' ? 1024 ** 2 : sizeMatch[2] === 'KiB' ? 1024 : 1;
        job.totalBytes = Math.round(val * mult);
        job.downloadedBytes = Math.round((job.progress / 100) * job.totalBytes);
        job.segments[0].downloaded = job.downloadedBytes;
      }
      const etaMatch = text.match(/ETA\s+(\d+):(\d+)/);
      if (etaMatch) {
        job.etaSec = Number(etaMatch[1]) * 60 + Number(etaMatch[2]);
      }
      if (text.includes('[Merger]') || text.includes('[ExtractAudio]')) {
        job.status = 'merging';
      }
      job.updatedAt = Date.now();
      scheduleBroadcast();
    });

    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });

    child.on('error', (err) => {
      job.childProcess = null;
      reject(err);
    });

    child.on('close', (code) => {
      job.childProcess = null;
      if (job.status === 'paused') return resolve();
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split('\n').pop() || `yt-dlp failed (exit ${code})`));
    });
  });

  if ((job.status as DownloadJob['status']) === 'paused') return;

  const files = fs.readdirSync(job.partDir).filter((f) => !f.endsWith('.part') && !f.endsWith('.ytdl'));
  if (!files.length) throw new Error('Download completed but output file was not produced.');
  const produced = resolveSafeChildPath(job.partDir, files[0]);
  const stat = fs.statSync(produced);
  job.outputPath = produced;
  job.filename = sanitizeFilename(files[0]);
  job.totalBytes = stat.size;
  job.downloadedBytes = stat.size;
  job.progress = 100;
  job.speedBps = 0;
  job.etaSec = 0;
  job.segments[0].status = 'complete';
  job.segments[0].downloaded = stat.size;
  job.status = 'completed';
  job.completedAt = Date.now();
  job.updatedAt = Date.now();
  scheduleBroadcast();
}

async function startJobExecution(job: InternalJob) {
  try {
    fs.mkdirSync(job.partDir, { recursive: true });
    job.errorMessage = null;
    job.lastSampleTime = Date.now();
    job.lastSampleBytes = job.downloadedBytes;
    job.updatedAt = Date.now();

    if (job.engine === 'yt-dlp') {
      const ytdlp = await findYtdlp();
      if (!ytdlp.path) {
        throw new Error(
          'yt-dlp is not installed on this server host. Install yt-dlp locally to download protected social streams, or paste a direct MP4/MP3/image URL.'
        );
      }
      await runYtdlpJob(job, ytdlp.path);
      return;
    }

    const targetUrl = job.resolvedUrl || job.url;
    await validatePublicHttpUrl(targetUrl);

    if (job.segments.length === 0) {
      job.status = 'probing';
      scheduleBroadcast();
      let supportsRanges = false;
      let totalBytes = job.totalBytes || 0;
      try {
        const { response } = await safeFetch(targetUrl, { method: 'HEAD' }, 5, 10000);
        if (response.ok) {
          const cl = response.headers.get('content-length');
          if (cl && /^\d+$/.test(cl)) totalBytes = Number(cl);
          supportsRanges = (response.headers.get('accept-ranges') || '').toLowerCase().includes('bytes');
        }
      } catch {
        // Fallback single-stream GET
      }

      job.totalBytes = totalBytes;
      job.resumable = supportsRanges;
      const segCount =
        supportsRanges && totalBytes >= 64 * 1024 ? Math.min(16, Math.max(1, job.connections)) : 1;

      if (segCount > 1) {
        const chunk = Math.floor(totalBytes / segCount);
        job.segments = Array.from({ length: segCount }, (_, i) => ({
          index: i,
          start: i * chunk,
          end: i === segCount - 1 ? totalBytes - 1 : (i + 1) * chunk - 1,
          downloaded: 0,
          status: 'idle' as const,
          speedBps: 0,
        }));
      } else {
        job.segments = [
          {
            index: 0,
            start: 0,
            end: totalBytes > 0 ? totalBytes - 1 : -1,
            downloaded: 0,
            status: 'idle' as const,
            speedBps: 0,
          },
        ];
      }
    }

    job.status = 'downloading';
    job.abortControllers = [];
    scheduleBroadcast();

    const tasks = job.segments
      .filter((s) => s.status !== 'complete')
      .map((seg) => {
        const ac = new AbortController();
        job.abortControllers.push(ac);
        return runHttpSegment(job, seg, targetUrl, ac);
      });

    await Promise.all(tasks);
    if (job.status !== 'downloading') return;

    job.status = 'merging';
    scheduleBroadcast();

    const rawDest = resolveSafeChildPath(job.partDir, `raw-${job.id}`);
    await mergeSegments(job, rawDest);

    const needsConvert =
      (job.category === 'audio' && !job.url.toLowerCase().endsWith(`.${job.container}`)) ||
      (job.category === 'image' &&
        (job.formatId === 'image_png' || job.formatId === 'image_webp' || job.formatId === 'image_jpg'));

    const finalName = sanitizeFilename(job.filename);
    const finalDest = resolveSafeChildPath(job.partDir, finalName);

    const ffmpegVersion = await findFfmpegVersion();
    if (needsConvert && ffmpegVersion) {
      await runFfmpegConvertFile(rawDest, finalDest, job.formatId, job.category);
      fs.rmSync(rawDest, { force: true });
    } else {
      fs.renameSync(rawDest, finalDest);
    }

    // Clean segment files
    for (const seg of job.segments) {
      const segPath = resolveSafeChildPath(job.partDir, `seg-${seg.index}.part`);
      fs.rmSync(segPath, { force: true });
    }

    const stat = fs.statSync(finalDest);
    job.outputPath = finalDest;
    job.totalBytes = stat.size;
    job.downloadedBytes = stat.size;
    job.progress = 100;
    job.speedBps = 0;
    job.etaSec = 0;
    job.status = 'completed';
    job.completedAt = Date.now();
    job.updatedAt = Date.now();
    scheduleBroadcast();
  } catch (err: any) {
    if (job.status === 'paused' || err?.name === 'AbortError') {
      job.status = 'paused';
      job.speedBps = 0;
      job.etaSec = null;
      for (const s of job.segments) {
        if (s.status === 'receiving') {
          s.status = 'paused';
          s.speedBps = 0;
        }
      }
      scheduleBroadcast();
      return;
    }
    job.status = 'error';
    job.speedBps = 0;
    job.etaSec = null;
    job.errorMessage = err?.message || 'Download failed.';
    job.updatedAt = Date.now();
    for (const s of job.segments) {
      if (s.status === 'receiving') {
        s.status = 'error';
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
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/system', async (_req, res) => {
    const [ytdlp, ffmpegVersion] = await Promise.all([findYtdlp(), findFfmpegVersion()]);
    const caps: SystemCapabilities = {
      ffmpegAvailable: Boolean(ffmpegVersion),
      ffmpegVersion,
      ytdlpAvailable: Boolean(ytdlp.path),
      ytdlpVersion: ytdlp.version,
      maxConnectionsPerJob: globalSettings.maxConnectionsPerJob,
      maxConcurrentJobs: globalSettings.maxConcurrentJobs,
      globalSpeedLimitKbps: globalSettings.globalSpeedLimitKbps,
      supportedPlatforms: SUPPORTED_PLATFORMS,
    };
    res.json(caps);
  });

  app.post('/api/settings', (req, res) => {
    const body = req.body ?? {};
    if (typeof body.maxConnectionsPerJob === 'number') {
      globalSettings.maxConnectionsPerJob = Math.min(16, Math.max(1, Math.round(body.maxConnectionsPerJob)));
    }
    if (typeof body.maxConcurrentJobs === 'number') {
      globalSettings.maxConcurrentJobs = Math.min(5, Math.max(1, Math.round(body.maxConcurrentJobs)));
    }
    if (typeof body.globalSpeedLimitKbps === 'number') {
      globalSettings.globalSpeedLimitKbps = Math.min(1024 * 1024, Math.max(0, Math.round(body.globalSpeedLimitKbps)));
    }
    pumpQueue();
    res.json(globalSettings);
  });

  app.post('/api/probe', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      if (!url) {
        return res.status(400).json({ error: 'Please paste a media URL first.' });
      }
      const result = await probeMediaUrl(url);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to inspect this URL.' });
    }
  });

  // Safe SSRF-checked image proxy for thumbnails
  app.get('/api/thumb', async (req, res) => {
    try {
      const rawUrl = String(req.query.url || '');
      if (!rawUrl) return res.status(400).end();
      const { response } = await safeFetch(rawUrl, { method: 'GET' }, 4, 7000);
      if (!response.ok) return res.status(404).end();
      const ct = response.headers.get('content-type') || '';
      if (!ct.toLowerCase().startsWith('image/')) {
        await response.body?.cancel().catch(() => {});
        return res.status(415).end();
      }
      const cl = Number(response.headers.get('content-length') || 0);
      if (cl > MAX_THUMB_BYTES) {
        await response.body?.cancel().catch(() => {});
        return res.status(413).end();
      }
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (!response.body) return res.end();
      const reader = response.body.getReader();
      let sent = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sent += value.byteLength;
        if (sent > MAX_THUMB_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
        res.write(Buffer.from(value));
      }
      res.end();
    } catch {
      res.status(404).end();
    }
  });

  app.get('/api/downloads', (_req, res) => {
    const list = Array.from(jobs.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(serializeJob);
    res.json({ jobs: list });
  });

  app.get('/api/downloads/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    sseClients.add(res);

    const initPayload = JSON.stringify({
      type: 'jobs',
      jobs: Array.from(jobs.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(serializeJob),
    });
    res.write(`data: ${initPayload}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.post('/api/downloads', async (req, res) => {
    try {
      const body = req.body ?? {};
      const rawUrl = String(body.url || '').trim();
      await validatePublicHttpUrl(rawUrl);

      const resolvedUrl = body.resolvedUrl ? String(body.resolvedUrl).trim() : null;
      if (resolvedUrl) {
        await validatePublicHttpUrl(resolvedUrl);
      }

      const detected = detectPlatform(rawUrl);
      const category: MediaCategory =
        body.category === 'audio' || body.category === 'image' ? body.category : 'video';
      const container = String(body.container || (category === 'audio' ? 'mp3' : category === 'image' ? 'jpg' : 'mp4'))
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 6) || 'mp4';

      const baseTitle = sanitizeFilename(body.title || body.filename || `${detected.name} Media`);
      const filename = baseTitle.toLowerCase().endsWith(`.${container}`)
        ? baseTitle
        : `${baseTitle}.${container}`;

      const ytdlp = await findYtdlp();
      const useYtdlp =
        !resolvedUrl &&
        detected.id !== 'direct' &&
        Boolean(ytdlp.path) &&
        category !== 'image';

      const id = crypto.randomUUID();
      const partDir = resolveSafeChildPath(JOBS_DIR, id);

      const connections = Math.min(
        16,
        Math.max(1, Number(body.connections) || globalSettings.maxConnectionsPerJob)
      );

      const now = Date.now();
      const job: InternalJob = {
        id,
        url: rawUrl,
        resolvedUrl: resolvedUrl || (detected.id === 'direct' ? rawUrl : null),
        filename,
        title: baseTitle,
        platform: (body.platform as PlatformId) || detected.id,
        category,
        formatId: String(body.formatId || '1080p'),
        formatLabel: String(body.formatLabel || container.toUpperCase()),
        container,
        thumbnailUrl: typeof body.thumbnailUrl === 'string' && body.thumbnailUrl.startsWith('http') ? body.thumbnailUrl : null,
        status: body.startImmediately === false ? 'paused' : 'queued',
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
        engine: useYtdlp ? 'yt-dlp' : 'direct-http',
        hasOutputFile: false,
        outputPath: null,
        partDir,
        abortControllers: [],
        childProcess: null,
        ytdlpFormat: typeof body.ytdlpFormat === 'string' ? body.ytdlpFormat : undefined,
        lastSampleBytes: 0,
        lastSampleTime: now,
      };

      jobs.set(id, job);
      scheduleBroadcast();
      pumpQueue();
      res.status(201).json({ job: serializeJob(job) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to create download task.' });
    }
  });

  app.post('/api/downloads/:id/pause', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Download not found.' });
    if (job.status === 'completed') return res.json({ job: serializeJob(job) });

    job.status = 'paused';
    job.speedBps = 0;
    job.etaSec = null;
    for (const ac of job.abortControllers) ac.abort();
    job.abortControllers = [];
    if (job.childProcess) {
      job.childProcess.kill('SIGTERM');
      job.childProcess = null;
    }
    for (const seg of job.segments) {
      if (seg.status === 'receiving') {
        seg.status = 'paused';
        seg.speedBps = 0;
      }
    }
    job.updatedAt = Date.now();
    scheduleBroadcast();
    pumpQueue();
    res.json({ job: serializeJob(job) });
  });

  app.post('/api/downloads/:id/resume', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Download not found.' });
    if (job.status === 'completed' || job.status === 'downloading') {
      return res.json({ job: serializeJob(job) });
    }
    job.status = 'queued';
    job.errorMessage = null;
    job.updatedAt = Date.now();
    scheduleBroadcast();
    pumpQueue();
    res.json({ job: serializeJob(job) });
  });

  app.post('/api/downloads/:id/retry', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Download not found.' });
    for (const ac of job.abortControllers) ac.abort();
    job.abortControllers = [];
    if (job.childProcess) job.childProcess.kill('SIGTERM');
    fs.rmSync(job.partDir, { recursive: true, force: true });
    job.segments = [];
    job.downloadedBytes = 0;
    job.progress = 0;
    job.speedBps = 0;
    job.etaSec = null;
    job.errorMessage = null;
    job.outputPath = null;
    job.status = 'queued';
    job.updatedAt = Date.now();
    scheduleBroadcast();
    pumpQueue();
    res.json({ job: serializeJob(job) });
  });

  app.delete('/api/downloads/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Download not found.' });
    for (const ac of job.abortControllers) ac.abort();
    if (job.childProcess) job.childProcess.kill('SIGTERM');
    fs.rmSync(job.partDir, { recursive: true, force: true });
    jobs.delete(job.id);
    scheduleBroadcast();
    pumpQueue();
    res.json({ ok: true });
  });

  app.post('/api/downloads/actions/pause-all', (_req, res) => {
    for (const job of jobs.values()) {
      if (job.status === 'downloading' || job.status === 'queued' || job.status === 'probing') {
        job.status = 'paused';
        job.speedBps = 0;
        job.etaSec = null;
        for (const ac of job.abortControllers) ac.abort();
        job.abortControllers = [];
        if (job.childProcess) {
          job.childProcess.kill('SIGTERM');
          job.childProcess = null;
        }
      }
    }
    scheduleBroadcast();
    res.json({ ok: true });
  });

  app.post('/api/downloads/actions/resume-all', (_req, res) => {
    for (const job of jobs.values()) {
      if (job.status === 'paused' || job.status === 'error') {
        job.status = 'queued';
        job.errorMessage = null;
      }
    }
    scheduleBroadcast();
    pumpQueue();
    res.json({ ok: true });
  });

  app.post('/api/downloads/actions/clear-completed', (_req, res) => {
    for (const [id, job] of jobs.entries()) {
      if (job.status === 'completed') {
        fs.rmSync(job.partDir, { recursive: true, force: true });
        jobs.delete(id);
      }
    }
    scheduleBroadcast();
    res.json({ ok: true });
  });

  app.get('/api/downloads/:id/file', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || !job.outputPath || !fs.existsSync(job.outputPath)) {
      return res.status(404).json({ error: 'Downloaded file is no longer available.' });
    }
    const safeName = sanitizeFilename(job.filename);
    res.download(job.outputPath, safeName);
  });

  // Real local media converter powered by server-side FFmpeg (streaming upload)
  app.post('/api/convert', async (req, res) => {
    const ffmpegVer = await findFfmpegVersion();
    if (!ffmpegVer) {
      return res.status(501).json({ error: 'FFmpeg is not available on this server.' });
    }

    const originalName = sanitizeFilename(String(req.query.filename || 'media'), 'media');
    const formatId = String(req.query.formatId || '1080p');
    const category: MediaCategory =
      req.query.category === 'audio' || req.query.category === 'image' ? req.query.category : 'video';
    const containerMap: Record<string, string> = {
      '2160p': 'mp4',
      '1440p': 'mp4',
      '1080p': 'mp4',
      '720p': 'mp4',
      '480p': 'mp4',
      webm_1080: 'webm',
      audio_320: 'mp3',
      audio_192: 'mp3',
      audio_m4a: 'm4a',
      audio_wav: 'wav',
      image_png: 'png',
      image_jpg: 'jpg',
      image_webp: 'webp',
    };
    const outExt = containerMap[formatId] || 'mp4';

    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(CONVERTS_DIR, id);
    fs.mkdirSync(workDir, { recursive: true });

    const inExtMatch = originalName.match(/\.([a-z0-9]{2,5})$/i);
    const inputPath = resolveSafeChildPath(workDir, `input.${inExtMatch ? inExtMatch[1].toLowerCase() : 'bin'}`);
    const baseName = originalName.replace(/\.[a-z0-9]{2,5}$/i, '');
    const outFilename = sanitizeFilename(`${baseName}_${formatId}.${outExt}`);
    const outputPath = resolveSafeChildPath(workDir, outFilename);

    let received = 0;
    try {
      const ws = fs.createWriteStream(inputPath);
      await new Promise<void>((resolve, reject) => {
        req.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > MAX_UPLOAD_BYTES) {
            ws.destroy();
            req.destroy();
            reject(new Error('File exceeds 250 MB converter limit.'));
            return;
          }
          ws.write(chunk);
        });
        req.on('end', () => ws.end(() => resolve()));
        req.on('error', (err) => {
          ws.destroy();
          reject(err);
        });
      });

      if (received === 0) {
        fs.rmSync(workDir, { recursive: true, force: true });
        return res.status(400).json({ error: 'Uploaded file is empty.' });
      }

      const now = Date.now();
      const job: InternalJob = {
        id,
        url: 'local://converter',
        resolvedUrl: null,
        filename: outFilename,
        title: `${baseName} (${outExt.toUpperCase()})`,
        platform: 'direct',
        category,
        formatId,
        formatLabel: `${formatId.replace('audio_', '').replace('image_', '').toUpperCase()}`,
        container: outExt,
        thumbnailUrl: null,
        status: 'merging',
        totalBytes: received,
        downloadedBytes: received,
        progress: 50,
        speedBps: 0,
        etaSec: null,
        connections: 1,
        resumable: false,
        segments: [
          { index: 0, start: 0, end: received, downloaded: received, status: 'receiving', speedBps: 0 },
        ],
        speedHistory: [],
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        errorMessage: null,
        engine: 'ffmpeg-convert',
        hasOutputFile: false,
        outputPath: null,
        partDir: workDir,
        abortControllers: [],
        childProcess: null,
        lastSampleBytes: received,
        lastSampleTime: now,
      };
      jobs.set(id, job);
      scheduleBroadcast();

      await runFfmpegConvertFile(inputPath, outputPath, formatId, category);
      fs.rmSync(inputPath, { force: true });

      const stat = fs.statSync(outputPath);
      job.outputPath = outputPath;
      job.totalBytes = stat.size;
      job.downloadedBytes = stat.size;
      job.progress = 100;
      job.status = 'completed';
      job.segments[0].status = 'complete';
      job.segments[0].downloaded = stat.size;
      job.completedAt = Date.now();
      job.updatedAt = Date.now();
      scheduleBroadcast();

      res.json({ job: serializeJob(job) });
    } catch (err: any) {
      fs.rmSync(workDir, { recursive: true, force: true });
      jobs.delete(id);
      scheduleBroadcast();
      res.status(500).json({ error: err?.message || 'Conversion failed.' });
    }
  });

  // Browser & Mobile Integration Downloads (real MV3 Extension ZIP & Userscript)
  const resolveRequestOrigin = (req: Request): string => {
    const queryOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
    if (queryOrigin) return normalizeAppOrigin(queryOrigin);
    if (process.env.APP_URL && /^https?:\/\//i.test(process.env.APP_URL)) {
      return normalizeAppOrigin(process.env.APP_URL);
    }
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
    return normalizeAppOrigin(`${protoHeader}://${hostHeader}`);
  };

  const sendExtensionZip = (req: Request, res: Response) => {
    const origin = resolveRequestOrigin(req);
    const zipBuffer = buildExtensionZip(origin);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="ai-downloader-extension.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  };

  const sendUserscript = (req: Request, res: Response) => {
    const origin = resolveRequestOrigin(req);
    const script = buildUserscript(origin);
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ai-downloader.user.js"');
    res.send(script);
  };

  app.get('/api/integration/ai-downloader-extension.zip', sendExtensionZip);
  app.get('/api/integration/extension.zip', sendExtensionZip);

  app.get('/api/integration/ai-downloader.user.js', sendUserscript);
  app.get('/api/integration/velograb.user.js', sendUserscript);

  app.get('/api/integration/ai-downloader-pc-setup.zip', (req, res) => {
    const origin = resolveRequestOrigin(req);
    const zipBuffer = buildPcSetupZip(origin);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="ai-downloader-pc-setup.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  });

  // Ensure browsers always fetch the latest service worker without stale HTTP caching
  app.get('/sw.js', (_req, res) => {
    const swPath =
      process.env.NODE_ENV === 'production'
        ? path.resolve(process.cwd(), 'dist', 'sw.js')
        : path.resolve(process.cwd(), 'public', 'sw.js');
    if (!fs.existsSync(swPath)) return res.status(404).end();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(swPath);
  });

  // Return JSON 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ai-Downloader server running on http://localhost:${PORT}`);
  });
}

// Keep Readable referenced only if needed by Node stream types
void Readable;

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
