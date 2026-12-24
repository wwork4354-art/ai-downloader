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
import {
  DUB_LANGUAGES,
  DUB_VOICES,
  MAX_DUB_DURATION_SEC,
  MAX_DUB_TEXT_CHARS,
  convertWavToMp3,
  ensureGeminiConfigured,
  extractCompressedAudio,
  formatGeminiError,
  muxDubbedAudioIntoVideo,
  resolveDubLanguage,
  resolveDubVoice,
  synthesizeSpeechWav,
  transcribeAudioBuffer,
  translateTranscript,
} from './server/translate.ts';
import type { DubResult } from './src/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(os.tmpdir(), 'velograb-storage');
const JOBS_DIR = path.join(DATA_DIR, 'jobs');
const CONVERTS_DIR = path.join(DATA_DIR, 'converts');
const DUBS_DIR = path.join(DATA_DIR, 'dubs');
const MUX_DIR = path.join(DATA_DIR, 'mux');
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024; // 250 MB local converter cap
const MAX_DUB_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB dubbing upload cap
const MAX_DUB_URL_BYTES = 60 * 1024 * 1024; // 60 MB direct URL sample cap
const MAX_MUX_VIDEO_BYTES = 350 * 1024 * 1024; // 350 MB extension video track cap
const MAX_MUX_AUDIO_BYTES = 100 * 1024 * 1024; // 100 MB extension audio track cap
const MAX_THUMB_BYTES = 5 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

fs.mkdirSync(JOBS_DIR, { recursive: true });
fs.mkdirSync(CONVERTS_DIR, { recursive: true });
fs.mkdirSync(DUBS_DIR, { recursive: true });
fs.mkdirSync(MUX_DIR, { recursive: true });

interface MuxSessionRecord {
  id: string;
  dir: string;
  videoPath: string | null;
  audioPath: string | null;
  outputPath: string | null;
  filename: string;
  mode: 'mp4' | 'mp3';
  createdAt: number;
  expiresAt: number;
}

const muxSessions = new Map<string, MuxSessionRecord>();

interface DubRecord {
  id: string;
  dir: string;
  wavPath: string;
  mp3Path: string | null;
  muxedVideoPath: string | null;
  safeBaseName: string;
  createdAt: number;
}

const dubRecords = new Map<string, DubRecord>();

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

  const segCt = (response.headers.get('content-type') || '').toLowerCase();
  if (segCt.includes('text/html') && !/\.html?$/i.test(job.filename)) {
    await response.body.cancel().catch(() => {});
    throw new Error('Upstream returned an HTML page instead of a playable media file.');
  }
  if (
    (job.category === 'video' || job.category === 'audio') &&
    /^(text\/plain|application\/json|application\/xml|text\/xml|application\/xhtml\+xml|application\/vnd\.apple\.mpegurl|application\/x-mpegurl|application\/dash\+xml)/i.test(
      segCt
    )
  ) {
    await response.body.cancel().catch(() => {});
    throw new Error(`Upstream returned non-media Content-Type (${segCt.split(';')[0]}).`);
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

async function runFfmpegMuxStreams(
  videoPath: string,
  audioPath: string,
  outputPath: string
): Promise<void> {
  const execFfmpeg = (args: string[]) =>
    new Promise<void>((resolve, reject) => {
      const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      proc.stderr.on('data', (chunk) => {
        stderr += String(chunk);
        if (stderr.length > 4000) stderr = stderr.slice(-4000);
      });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg mux exited with code ${code}: ${stderr.slice(-260)}`));
      });
    });

  try {
    // Fast lossless stream copy first (preserves 4K/1080p quality with zero re-encode delay)
    await execFfmpeg([
      '-y', '-i', videoPath, '-i', audioPath,
      '-map', '0:v:0', '-map', '1:a:0',
      '-c', 'copy', '-shortest', '-movflags', '+faststart', outputPath,
    ]);
  } catch {
    // Fallback: re-encode audio track to AAC for guaranteed MP4/VLC compatibility
    await execFfmpeg([
      '-y', '-i', videoPath, '-i', audioPath,
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
      '-shortest', '-movflags', '+faststart', outputPath,
    ]);
  }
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
        // Will try GET Range: bytes=0-0 below
      }

      if (!supportsRanges || totalBytes === 0) {
        try {
          const { response: rangeRes } = await safeFetch(
            targetUrl,
            { method: 'GET', headers: { Range: 'bytes=0-0' } },
            5,
            10000
          );
          if (rangeRes.status === 206) {
            supportsRanges = true;
            const cr = rangeRes.headers.get('content-range') || '';
            const m = cr.match(/\/(\d+)\s*$/);
            if (m) totalBytes = Number(m[1]);
          } else if (rangeRes.ok) {
            const cl = rangeRes.headers.get('content-length');
            if (cl && /^\d+$/.test(cl) && totalBytes === 0) totalBytes = Number(cl);
            if ((rangeRes.headers.get('accept-ranges') || '').toLowerCase().includes('bytes')) {
              supportsRanges = true;
            }
          }
          if (rangeRes.body) {
            try {
              await rangeRes.body.cancel();
            } catch {
              // ignore cancel error
            }
          }
        } catch {
          // Fallback single-stream GET
        }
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

    const ffmpegVersion = await findFfmpegVersion();
    const shouldMuxAudio = Boolean(job.audioUrl && ffmpegVersion && job.category === 'video');
    const audioDest = shouldMuxAudio ? resolveSafeChildPath(job.partDir, `audio-${job.id}`) : null;
    let audioReady = false;
    let audioPromise: Promise<void> | null = null;

    if (shouldMuxAudio && job.audioUrl && audioDest) {
      const audioUrl = job.audioUrl;
      await validatePublicHttpUrl(audioUrl);
      const audioAc = new AbortController();
      job.abortControllers.push(audioAc);
      audioPromise = (async () => {
        const { response: aRes } = await safeFetch(
          audioUrl,
          { method: 'GET', signal: audioAc.signal },
          4,
          30000
        );
        if (!aRes.ok || !aRes.body) {
          throw new Error(`Could not fetch adaptive audio track (HTTP ${aRes.status}).`);
        }
        const aws = fs.createWriteStream(audioDest);
        await pipeline(Readable.fromWeb(aRes.body as any), aws);
        audioReady = true;
      })();
    }

    const tasks = job.segments
      .filter((s) => s.status !== 'complete')
      .map((seg) => {
        const ac = new AbortController();
        job.abortControllers.push(ac);
        return runHttpSegment(job, seg, targetUrl, ac);
      });

    try {
      await Promise.all(audioPromise ? [...tasks, audioPromise] : tasks);
    } catch (err) {
      for (const ac of job.abortControllers) {
        try { ac.abort(); } catch { /* ignore */ }
      }
      if (audioDest) fs.rmSync(audioDest, { force: true });
      throw err;
    }
    if (job.status !== 'downloading') {
      if (audioDest) fs.rmSync(audioDest, { force: true });
      return;
    }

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

    if (shouldMuxAudio && audioDest && audioReady) {
      try {
        await runFfmpegMuxStreams(rawDest, audioDest, finalDest);
      } finally {
        fs.rmSync(rawDest, { force: true });
        fs.rmSync(audioDest, { force: true });
      }
    } else if (needsConvert && ffmpegVersion) {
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
    if (job.category === 'video' || job.category === 'audio') {
      if (stat.size <= 100000) {
        fs.rmSync(finalDest, { force: true });
        throw new Error(
          'Downloaded media is too small (100 KB or less) and would play blank in VLC. Try another quality or use the SJ Salman Jatt Chrome Extension (v4.0) directly inside the page.'
        );
      }
      const fd = fs.openSync(finalDest, 'r');
      const head = Buffer.alloc(64);
      const bytesRead = fs.readSync(fd, head, 0, 64, 0);
      fs.closeSync(fd);
      const headText = head.subarray(0, bytesRead).toString('utf8').trimStart().toLowerCase();
      if (
        headText.startsWith('<!doctype') ||
        headText.startsWith('<html') ||
        headText.startsWith('<?xml') ||
        headText.startsWith('<error') ||
        headText.startsWith('{') ||
        headText.startsWith('[') ||
        headText.startsWith('#extm3u')
      ) {
        fs.rmSync(finalDest, { force: true });
        throw new Error('Downloaded file contains an HTML/XML/JSON error page instead of playable media.');
      }
      if (/\.(mp4|m4a|mov|m4v)$/i.test(finalName) && bytesRead >= 8) {
        const box = head.subarray(4, 8).toString('ascii');
        if (!['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'styp'].includes(box)) {
          fs.rmSync(finalDest, { force: true });
          throw new Error(
            'Downloaded file is not a valid MP4/M4A video container. Try another quality or use the SJ Salman Jatt Chrome Extension (v4.0) directly inside the page.'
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
      const cobaltUrl = typeof req.body?.cobaltUrl === 'string' ? req.body.cobaltUrl.trim() : undefined;
      if (!url) {
        return res.status(400).json({ error: 'Please paste a media URL first.' });
      }
      const result = await probeMediaUrl(url, cobaltUrl);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to inspect this URL.' });
    }
  });

  // Built-in clean extractor API (GET/POST /api/extract) — Piped / Invidious / Cobalt / TikWM / FxTwitter / Reddit
  const handleExtract = async (req: Request, res: Response) => {
    try {
      const url = String(req.body?.url || req.query?.url || '').trim();
      const cobaltRaw = req.body?.cobaltUrl ?? req.query?.cobaltUrl;
      const cobaltUrl = typeof cobaltRaw === 'string' && cobaltRaw.trim() ? cobaltRaw.trim() : undefined;
      if (!url) {
        return res.status(400).json({ ok: false, error: 'Please provide a media URL.' });
      }
      await validatePublicHttpUrl(url);
      const result = await probeMediaUrl(url, cobaltUrl);
      const safeTitle = sanitizeFilename(result.title || 'Salman-Jatt-Media');
      const streams = result.formats
        .filter((f) => Boolean(f.sourceUrl))
        .map((f) => {
          const ext = (f.container || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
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
            proxyDownloadUrl: `/api/proxy-download?url=${encodeURIComponent(f.sourceUrl!)}&filename=${encodeURIComponent(outName)}`,
          };
        });
      return res.json({
        ok: true,
        ...result,
        streams,
        fallbackMirrorUrl: 'https://cobalt.tools/',
      });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        error: err?.message || 'Unable to extract media stream.',
        fallbackMirrorUrl: 'https://cobalt.tools/',
      });
    }
  };

  app.get('/api/extract', handleExtract);
  app.post('/api/extract', handleExtract);

  // Built-in SSRF-safe streaming proxy (/api/proxy-download) with Content-Disposition: attachment
  app.get('/api/proxy-download', async (req, res) => {
    try {
      const rawUrl = String(req.query.url || '').trim();
      if (!rawUrl) {
        return res.status(400).json({ error: 'Missing stream URL.' });
      }
      await validatePublicHttpUrl(rawUrl);

      const requestedName = String(req.query.filename || '').trim();
      let defaultName = 'Salman-Jatt-Media.mp4';
      if (!requestedName) {
        try {
          const base = path.basename(new URL(rawUrl).pathname);
          if (base && /\.[a-z0-9]{2,5}$/i.test(base)) defaultName = base;
        } catch {
          // Keep defaultName
        }
      }
      const safeName = sanitizeFilename(requestedName || defaultName, defaultName);
      const isMediaExt = /\.(mp4|mkv|webm|mov|m4v|mp3|m4a|wav|ogg|flac|aac)$/i.test(safeName);

      const reqHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/i.test(req.headers.range)) {
        reqHeaders.Range = req.headers.range;
      }

      const ac = new AbortController();
      req.on('close', () => ac.abort());

      const { response } = await safeFetch(
        rawUrl,
        { method: 'GET', headers: reqHeaders, signal: ac.signal },
        5,
        25000
      );

      if (!response.ok && response.status !== 206) {
        await response.body?.cancel().catch(() => {});
        return res.status(response.status === 403 || response.status === 404 ? response.status : 502).json({
          error: `Upstream stream returned HTTP ${response.status}.`,
        });
      }

      const upstreamCt = (response.headers.get('content-type') || '').toLowerCase();
      if (
        isMediaExt &&
        (upstreamCt.startsWith('text/html') ||
          upstreamCt.startsWith('application/json') ||
          upstreamCt.startsWith('text/plain') ||
          upstreamCt.startsWith('application/xml') ||
          upstreamCt.startsWith('text/xml'))
      ) {
        await response.body?.cancel().catch(() => {});
        return res.status(502).json({
          error: 'Upstream returned a webpage instead of a playable MP4/MP3 stream.',
        });
      }

      res.status(response.status === 206 ? 206 : 200);
      res.setHeader(
        'Content-Type',
        upstreamCt && upstreamCt !== 'application/octet-stream' ? upstreamCt : 'application/octet-stream'
      );
      const cl = response.headers.get('content-length');
      if (cl && /^\d+$/.test(cl)) res.setHeader('Content-Length', cl);
      const cr = response.headers.get('content-range');
      if (cr) res.setHeader('Content-Range', cr);
      const ar = response.headers.get('accept-ranges');
      if (ar) res.setHeader('Accept-Ranges', ar);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');

      if (!response.body) {
        return res.end();
      }
      await pipeline(Readable.fromWeb(response.body as any), res);
    } catch (err: any) {
      if (err?.name === 'AbortError' || res.writableEnded) return;
      if (!res.headersSent) {
        res.status(400).json({ error: err?.message || 'Proxy download failed.' });
      } else {
        res.end();
      }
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
    res.setHeader('X-Accel-Buffering', 'no');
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
      const audioUrl = body.audioUrl ? String(body.audioUrl).trim() : null;
      if (audioUrl) {
        await validatePublicHttpUrl(audioUrl);
      }

      const detected = detectPlatform(rawUrl);
      const category: MediaCategory =
        body.category === 'audio' || body.category === 'image' || body.category === 'file'
          ? body.category
          : 'video';
      const defaultExt =
        category === 'audio' ? 'mp3' : category === 'image' ? 'jpg' : category === 'file' ? 'bin' : 'mp4';
      const container = String(body.container || defaultExt)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 8) || defaultExt;

      const baseTitle = sanitizeFilename(body.title || body.filename || `${detected.name} Download`);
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
        audioUrl,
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
    const safeName = sanitizeFilename(job.filename, `${job.title || 'video'}.${job.container || 'mp4'}`);
    const stat = fs.statSync(job.outputPath);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const stream = fs.createReadStream(job.outputPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to read downloaded file.' });
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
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

  // Multi-Language Listen & Dubbing API (Gemini transcribe -> translate -> TTS)
  const buildDubArtifact = async (params: {
    id: string;
    workDir: string;
    sourceLabel: string;
    originalText: string;
    targetLangRaw: unknown;
    voiceRaw: unknown;
    videoSourcePath?: string | null;
  }): Promise<DubResult> => {
    const language = resolveDubLanguage(params.targetLangRaw);
    const voice = resolveDubVoice(params.voiceRaw);
    const translatedFull = await translateTranscript(params.originalText, language);
    const truncated = translatedFull.length > MAX_DUB_TEXT_CHARS;
    const wavBuf = await synthesizeSpeechWav(translatedFull, language, voice);

    const wavPath = resolveSafeChildPath(params.workDir, 'dub.wav');
    fs.writeFileSync(wavPath, wavBuf);

    const ffmpegVer = await findFfmpegVersion();
    let mp3Path: string | null = null;
    let muxedVideoPath: string | null = null;

    if (ffmpegVer) {
      try {
        const candidateMp3 = resolveSafeChildPath(params.workDir, 'dub.mp3');
        await convertWavToMp3(wavPath, candidateMp3);
        if (fs.existsSync(candidateMp3)) mp3Path = candidateMp3;
      } catch {
        // Optional MP3 conversion failed; WAV remains available
      }

      if (params.videoSourcePath && fs.existsSync(params.videoSourcePath)) {
        try {
          const candidateMux = resolveSafeChildPath(params.workDir, 'dubbed.mp4');
          await muxDubbedAudioIntoVideo(params.videoSourcePath, wavPath, candidateMux);
          if (fs.existsSync(candidateMux)) muxedVideoPath = candidateMux;
        } catch {
          // Optional mux failed; audio dub remains playable & downloadable
        }
      }
    }

    const safeBaseName = sanitizeFilename(
      `${params.sourceLabel.replace(/\.[a-z0-9]{2,5}$/i, '')}_${language.name}`,
      'ai_downloader_dub'
    );
    const createdAt = Date.now();
    dubRecords.set(params.id, {
      id: params.id,
      dir: params.workDir,
      wavPath,
      mp3Path,
      muxedVideoPath,
      safeBaseName,
      createdAt,
    });

    // Keep disk usage tidy (retain last 20 generated dubs)
    if (dubRecords.size > 20) {
      const oldest = Array.from(dubRecords.values()).sort((a, b) => a.createdAt - b.createdAt)[0];
      if (oldest && oldest.id !== params.id) {
        fs.rmSync(oldest.dir, { recursive: true, force: true });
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
      muxedVideoUrl: muxedVideoPath
        ? `/api/dub/audio/${encodeURIComponent(params.id)}?format=video`
        : null,
      audioSizeBytes: wavBuf.length,
      createdAt,
    };
  };

  app.get('/api/dub/options', async (_req, res) => {
    const [ffmpegVer, ytdlp] = await Promise.all([findFfmpegVersion(), findYtdlp()]);
    res.json({
      languages: DUB_LANGUAGES,
      voices: DUB_VOICES,
      ffmpegAvailable: Boolean(ffmpegVer),
      ytdlpAvailable: Boolean(ytdlp.path),
      maxDurationSec: MAX_DUB_DURATION_SEC,
      maxTextChars: MAX_DUB_TEXT_CHARS,
    });
  });

  app.post('/api/dub/from-text', async (req, res) => {
    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    try {
      ensureGeminiConfigured();
      const rawText = String(req.body?.text || '').trim();
      if (!rawText) {
        return res.status(400).json({ error: 'Paste a video script, transcript, or lyrics first.' });
      }
      if (rawText.length > 6000) {
        return res.status(400).json({ error: 'Text is too long (maximum 6,000 characters per dub).' });
      }
      const sourceLabel = sanitizeFilename(String(req.body?.title || 'Translated Script'), 'Translated Script');
      fs.mkdirSync(workDir, { recursive: true });
      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel,
        originalText: rawText,
        targetLangRaw: req.body?.targetLang,
        voiceRaw: req.body?.voice,
      });
      res.json(result);
    } catch (err: any) {
      fs.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/dub/from-job/:id', async (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || !job.outputPath || !fs.existsSync(job.outputPath)) {
      return res.status(404).json({ error: 'Completed download file was not found.' });
    }
    if (job.category === 'image') {
      return res.status(400).json({ error: 'Images do not have an audio track to translate.' });
    }
    const ffmpegVer = await findFfmpegVersion();
    if (!ffmpegVer) {
      return res.status(501).json({ error: 'FFmpeg is required on the server to extract audio tracks.' });
    }

    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    fs.mkdirSync(workDir, { recursive: true });
    try {
      ensureGeminiConfigured();
      const extractedMp3 = resolveSafeChildPath(workDir, 'source.mp3');
      await extractCompressedAudio(job.outputPath, extractedMp3);
      const audioBuf = fs.readFileSync(extractedMp3);
      const originalText = await transcribeAudioBuffer(audioBuf, 'audio/mp3');
      fs.rmSync(extractedMp3, { force: true });

      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel: job.title || job.filename,
        originalText,
        targetLangRaw: req.body?.targetLang,
        voiceRaw: req.body?.voice,
        videoSourcePath: job.category === 'video' ? job.outputPath : null,
      });
      res.json(result);
    } catch (err: any) {
      fs.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/dub/from-file', async (req, res) => {
    const ffmpegVer = await findFfmpegVersion();
    if (!ffmpegVer) {
      return res.status(501).json({ error: 'FFmpeg is required on the server to extract audio.' });
    }

    const originalName = sanitizeFilename(String(req.query.filename || 'media'), 'media');
    const isVideo =
      String(req.query.isVideo || '') === '1' ||
      /\.(mp4|mkv|webm|mov|avi|m4v|ts|flv)$/i.test(originalName);
    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    fs.mkdirSync(workDir, { recursive: true });

    const inExtMatch = originalName.match(/\.([a-z0-9]{2,5})$/i);
    const inputPath = resolveSafeChildPath(
      workDir,
      `upload.${inExtMatch ? inExtMatch[1].toLowerCase() : 'bin'}`
    );

    let received = 0;
    try {
      ensureGeminiConfigured();
      const ws = fs.createWriteStream(inputPath);
      await new Promise<void>((resolve, reject) => {
        req.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > MAX_DUB_UPLOAD_BYTES) {
            ws.destroy();
            req.destroy();
            reject(new Error('File exceeds the 100 MB audio translation limit.'));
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
        throw new Error('Uploaded file is empty.');
      }

      const extractedMp3 = resolveSafeChildPath(workDir, 'source.mp3');
      await extractCompressedAudio(inputPath, extractedMp3);
      const audioBuf = fs.readFileSync(extractedMp3);
      const originalText = await transcribeAudioBuffer(audioBuf, 'audio/mp3');
      fs.rmSync(extractedMp3, { force: true });

      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel: originalName,
        originalText,
        targetLangRaw: req.query.targetLang,
        voiceRaw: req.query.voice,
        videoSourcePath: isVideo ? inputPath : null,
      });

      fs.rmSync(inputPath, { force: true });
      res.json(result);
    } catch (err: any) {
      fs.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/dub/from-url', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Please paste a video or audio URL first.' });
    }

    // Strict SSRF check first before probing or spawning any tool
    try {
      await validatePublicHttpUrl(rawUrl);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Invalid or disallowed URL.' });
    }

    const id = crypto.randomUUID();
    const workDir = resolveSafeChildPath(DUBS_DIR, id);
    fs.mkdirSync(workDir, { recursive: true });

    try {
      ensureGeminiConfigured();
      const ffmpegVer = await findFfmpegVersion();
      if (!ffmpegVer) {
        throw new Error('FFmpeg is required on the server to process audio streams.');
      }

      const probe = await probeMediaUrl(rawUrl);
      const directFormat = probe.formats.find((f) => Boolean(f.sourceUrl) && f.category !== 'image');
      const directMediaUrl =
        (probe.isDirectMedia && probe.category !== 'image' ? probe.url : null) ||
        directFormat?.sourceUrl ||
        null;

      const sourcePath = resolveSafeChildPath(workDir, 'fetched.bin');
      const extractedMp3 = resolveSafeChildPath(workDir, 'source.mp3');
      let canMuxVideo = false;

      if (directMediaUrl) {
        await validatePublicHttpUrl(directMediaUrl);
        const { response } = await safeFetch(directMediaUrl, { method: 'GET' }, 5, 25000);
        if (!response.ok || !response.body) {
          throw new Error(`Could not fetch media stream (HTTP ${response.status}).`);
        }
        const ct = (response.headers.get('content-type') || '').toLowerCase();
        canMuxVideo = ct.startsWith('video/') || /\.(mp4|mkv|webm|mov|m4v)(\?|$)/i.test(directMediaUrl);

        const ws = fs.createWriteStream(sourcePath);
        const reader = response.body.getReader();
        let downloaded = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            downloaded += value.byteLength;
            if (downloaded > MAX_DUB_URL_BYTES) {
              await reader.cancel().catch(() => {});
              break;
            }
            ws.write(Buffer.from(value));
          }
        } finally {
          await new Promise<void>((resolve) => ws.end(() => resolve()));
        }
        if (downloaded === 0) throw new Error('Fetched media stream is empty.');
        await extractCompressedAudio(sourcePath, extractedMp3);
      } else {
        const ytdlp = await findYtdlp();
        if (!ytdlp.path) {
          fs.rmSync(workDir, { recursive: true, force: true });
          return res.status(422).json({
            error: `${probe.platformName} pages require yt-dlp on this server host to pull the live audio track directly. You can upload the downloaded video/audio file here, paste the transcript or lyrics in Script mode, or run the PC Setup bundle with yt-dlp.`,
            needsTool: true,
            platformName: probe.platformName,
          });
        }
        const outTemplate = resolveSafeChildPath(workDir, 'yt_audio.%(ext)s');
        await new Promise<void>((resolve, reject) => {
          const proc = spawn(
            ytdlp.path!,
            [
              '--no-playlist',
              '-f',
              'bestaudio/best',
              '-x',
              '--audio-format',
              'mp3',
              '--max-filesize',
              '50M',
              '-o',
              outTemplate,
              '--',
              rawUrl,
            ],
            { stdio: ['ignore', 'ignore', 'pipe'] }
          );
          let stderr = '';
          const timer = setTimeout(() => {
            proc.kill('SIGTERM');
            reject(new Error('Audio extraction timed out.'));
          }, 120000);
          proc.stderr.on('data', (chunk) => {
            stderr += String(chunk);
            if (stderr.length > 3000) stderr = stderr.slice(-3000);
          });
          proc.on('error', (e) => {
            clearTimeout(timer);
            reject(e);
          });
          proc.on('close', (code) => {
            clearTimeout(timer);
            if (code === 0) resolve();
            else reject(new Error(stderr.trim().split('\n').pop() || 'yt-dlp could not extract audio.'));
          });
        });

        const produced = fs.readdirSync(workDir).find((f) => f.startsWith('yt_audio.'));
        if (!produced) throw new Error('Audio track could not be extracted from this link.');
        const ytFile = resolveSafeChildPath(workDir, produced);
        await extractCompressedAudio(ytFile, extractedMp3);
        fs.rmSync(ytFile, { force: true });
      }

      const audioBuf = fs.readFileSync(extractedMp3);
      const originalText = await transcribeAudioBuffer(audioBuf, 'audio/mp3');
      fs.rmSync(extractedMp3, { force: true });

      const result = await buildDubArtifact({
        id,
        workDir,
        sourceLabel: probe.title || `${probe.platformName} Media`,
        originalText,
        targetLangRaw: req.body?.targetLang,
        voiceRaw: req.body?.voice,
        videoSourcePath: canMuxVideo && fs.existsSync(sourcePath) ? sourcePath : null,
      });

      fs.rmSync(sourcePath, { force: true });
      res.json(result);
    } catch (err: any) {
      fs.rmSync(workDir, { recursive: true, force: true });
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/dub/audio/:id', (req, res) => {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) {
      return res.status(400).json({ error: 'Invalid audio ID.' });
    }
    const rec = dubRecords.get(id);
    if (!rec) {
      return res.status(404).json({ error: 'Translated audio is no longer available.' });
    }
    const format = String(req.query.format || 'wav');
    const isDownload = String(req.query.download || '') === '1';

    let filePath: string | null = rec.wavPath;
    let ext = 'wav';
    let contentType = 'audio/wav';
    if (format === 'mp3') {
      filePath = rec.mp3Path;
      ext = 'mp3';
      contentType = 'audio/mpeg';
    } else if (format === 'video') {
      filePath = rec.muxedVideoPath;
      ext = 'mp4';
      contentType = 'video/mp4';
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Requested audio format is not available.' });
    }

    const downloadName = sanitizeFilename(`${rec.safeBaseName}.${ext}`, `dub.${ext}`);
    if (isDownload) {
      return res.download(filePath, downloadName);
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(filePath);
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
    res.setHeader('Content-Disposition', 'attachment; filename="salman-jatt-extension.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  };

  const sendUserscript = (req: Request, res: Response) => {
    const origin = resolveRequestOrigin(req);
    const script = buildUserscript(origin);
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="salman-jatt.user.js"');
    res.send(script);
  };

  const sendPcSetupZip = (req: Request, res: Response) => {
    const origin = resolveRequestOrigin(req);
    const zipBuffer = buildPcSetupZip(origin);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="salman-jatt-pc-setup.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  };

  app.get('/api/integration/salman-jatt-extension.zip', sendExtensionZip);
  app.get('/api/integration/ai-downloader-extension.zip', sendExtensionZip);
  app.get('/api/integration/extension.zip', sendExtensionZip);

  app.get('/api/integration/salman-jatt.user.js', sendUserscript);
  app.get('/api/integration/ai-downloader.user.js', sendUserscript);
  app.get('/api/integration/velograb.user.js', sendUserscript);

  app.get('/api/integration/salman-jatt-pc-setup.zip', sendPcSetupZip);
  app.get('/api/integration/ai-downloader-pc-setup.zip', sendPcSetupZip);

  // In-browser Chrome Extension FFmpeg muxing endpoints (video+audio -> single MP4 or MP3)
  const setMuxCors = (req: Request, res: Response) => {
    const reqOrigin = String(req.headers.origin || '');
    if (reqOrigin && (reqOrigin.startsWith('chrome-extension://') || reqOrigin.startsWith('moz-extension://') || /^https?:\/\//i.test(reqOrigin))) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Filename');
    res.setHeader('Access-Control-Max-Age', '600');
  };

  const cleanupMuxSession = (id: string) => {
    const rec = muxSessions.get(id);
    if (!rec) return;
    muxSessions.delete(id);
    try {
      fs.rmSync(rec.dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  };

  setInterval(() => {
    const now = Date.now();
    for (const [id, rec] of muxSessions.entries()) {
      if (rec.expiresAt <= now) cleanupMuxSession(id);
    }
  }, 60_000).unref?.();

  const pipeBodyToFile = (req: Request, destPath: string, maxBytes: number): Promise<number> =>
    new Promise((resolve, reject) => {
      let bytes = 0;
      let aborted = false;
      const ws = fs.createWriteStream(destPath);
      const fail = (err: Error) => {
        if (aborted) return;
        aborted = true;
        ws.destroy();
        try { fs.rmSync(destPath, { force: true }); } catch {}
        reject(err);
      };
      req.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxBytes) {
          fail(new Error('Uploaded stream exceeds size limit.'));
          req.destroy();
        }
      });
      req.on('error', (err) => fail(err instanceof Error ? err : new Error('Upload failed.')));
      ws.on('error', (err) => fail(err instanceof Error ? err : new Error('Disk write failed.')));
      ws.on('finish', () => {
        if (!aborted) resolve(bytes);
      });
      req.pipe(ws);
    });

  app.options('/api/mux/*', (req, res) => {
    setMuxCors(req, res);
    res.status(204).end();
  });

  app.post('/api/mux/session', (req, res) => {
    setMuxCors(req, res);
    const body = (req.body || {}) as { title?: string; mode?: string };
    const mode: 'mp4' | 'mp3' = body.mode === 'mp3' ? 'mp3' : 'mp4';
    const rawTitle = sanitizeFilename(String(body.title || 'Salman-Jatt-Video').replace(/\.[a-z0-9]{2,5}$/i, ''));
    const id = crypto.randomUUID();
    const dir = resolveSafeChildPath(MUX_DIR, id);
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const rec: MuxSessionRecord = {
      id,
      dir,
      videoPath: null,
      audioPath: null,
      outputPath: null,
      filename: `${rawTitle}.${mode}`,
      mode,
      createdAt: now,
      expiresAt: now + 15 * 60_000,
    };
    muxSessions.set(id, rec);
    res.status(201).json({ id, filename: rec.filename, mode });
  });

  app.put('/api/mux/:id/video', async (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Invalid session ID.' });
    const rec = muxSessions.get(id);
    if (!rec) return res.status(404).json({ error: 'Mux session expired.' });
    const dest = resolveSafeChildPath(rec.dir, 'video.track');
    try {
      const sizeBytes = await pipeBodyToFile(req, dest, MAX_MUX_VIDEO_BYTES);
      if (sizeBytes < 1024) {
        fs.rmSync(dest, { force: true });
        return res.status(400).json({ error: 'Empty video track received.' });
      }
      rec.videoPath = dest;
      rec.expiresAt = Date.now() + 15 * 60_000;
      return res.json({ ok: true, sizeBytes });
    } catch (err: any) {
      return res.status(413).json({ error: err?.message || 'Video upload failed.' });
    }
  });

  app.put('/api/mux/:id/audio', async (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Invalid session ID.' });
    const rec = muxSessions.get(id);
    if (!rec) return res.status(404).json({ error: 'Mux session expired.' });
    const dest = resolveSafeChildPath(rec.dir, 'audio.track');
    try {
      const sizeBytes = await pipeBodyToFile(req, dest, MAX_MUX_AUDIO_BYTES);
      if (sizeBytes < 512) {
        fs.rmSync(dest, { force: true });
        return res.status(400).json({ error: 'Empty audio track received.' });
      }
      rec.audioPath = dest;
      rec.expiresAt = Date.now() + 15 * 60_000;
      return res.json({ ok: true, sizeBytes });
    } catch (err: any) {
      return res.status(413).json({ error: err?.message || 'Audio upload failed.' });
    }
  });

  app.post('/api/mux/:id/merge', async (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Invalid session ID.' });
    const rec = muxSessions.get(id);
    if (!rec) return res.status(404).json({ error: 'Mux session expired.' });
    const ffmpegVersion = await findFfmpegVersion();
    if (!ffmpegVersion) {
      return res.status(503).json({ error: 'FFmpeg is unavailable on the server.' });
    }
    const outputPath = resolveSafeChildPath(rec.dir, rec.filename);
    try {
      if (rec.mode === 'mp3') {
        if (!rec.audioPath || !fs.existsSync(rec.audioPath)) {
          return res.status(400).json({ error: 'Audio track is missing.' });
        }
        await runFfmpegConvertFile(rec.audioPath, outputPath, 'audio_320', 'audio');
        fs.rmSync(rec.audioPath, { force: true });
        rec.audioPath = null;
      } else {
        if (!rec.videoPath || !fs.existsSync(rec.videoPath) || !rec.audioPath || !fs.existsSync(rec.audioPath)) {
          return res.status(400).json({ error: 'Both video and audio tracks are required.' });
        }
        await runFfmpegMuxStreams(rec.videoPath, rec.audioPath, outputPath);
        fs.rmSync(rec.videoPath, { force: true });
        fs.rmSync(rec.audioPath, { force: true });
        rec.videoPath = null;
        rec.audioPath = null;
      }
      const stat = fs.statSync(outputPath);
      if (stat.size < 4096) {
        fs.rmSync(outputPath, { force: true });
        return res.status(500).json({ error: 'Merged output file is unexpectedly empty.' });
      }
      rec.outputPath = outputPath;
      rec.expiresAt = Date.now() + 10 * 60_000;
      return res.json({
        ok: true,
        downloadUrl: `/api/mux/${id}/file`,
        filename: rec.filename,
        sizeBytes: stat.size,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'FFmpeg merge failed.' });
    }
  });

  app.get('/api/mux/:id/file', (req, res) => {
    setMuxCors(req, res);
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Invalid session ID.' });
    const rec = muxSessions.get(id);
    if (!rec || !rec.outputPath || !fs.existsSync(rec.outputPath)) {
      return res.status(404).json({ error: 'Merged file expired or not found.' });
    }
    const stat = fs.statSync(rec.outputPath);
    const safeName = sanitizeFilename(rec.filename, 'Salman-Jatt-Video.mp4');
    res.setHeader('Content-Type', rec.mode === 'mp3' ? 'audio/mpeg' : 'video/mp4');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const stream = fs.createReadStream(rec.outputPath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    res.on('finish', () => {
      setTimeout(() => cleanupMuxSession(id), 120_000).unref?.();
    });
    stream.pipe(res);
  });

  // Serve favicon and webmanifest explicitly so browsers never log 404 or MIME errors
  app.get('/favicon.ico', (_req, res) => {
    const baseDir = process.env.NODE_ENV === 'production' ? 'dist' : 'public';
    const iconPath = path.resolve(process.cwd(), baseDir, 'pwa-192x192.png');
    if (!fs.existsSync(iconPath)) return res.status(204).end();
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(iconPath);
  });

  app.get('/manifest.webmanifest', (_req, res) => {
    const baseDir = process.env.NODE_ENV === 'production' ? 'dist' : 'public';
    const manifestPath = path.resolve(process.cwd(), baseDir, 'manifest.webmanifest');
    if (!fs.existsSync(manifestPath)) return res.status(404).end();
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(manifestPath);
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
    console.log(`Salman Jatt server running on http://localhost:${PORT}`);
  });
}

// Keep Readable referenced only if needed by Node stream types
void Readable;

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
