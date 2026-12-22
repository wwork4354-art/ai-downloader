import { useRef, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  Upload,
} from 'lucide-react';
import type { DownloadJob, MediaCategory } from '../types';
import { formatBytes } from '../lib/format';
import { safeReadJson } from '../lib/http';

interface ConverterViewProps {
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  onJobCreated: (job: DownloadJob) => void;
}

const TARGET_PRESETS: Record<
  Exclude<MediaCategory, 'file'>,
  Array<{ id: string; label: string; detail: string }>
> = {
  video: [
    { id: '2160p', label: '4K MP4 (2160p)', detail: 'H.264 · AAC · 3840×2160' },
    { id: '1440p', label: '2K MP4 (1440p)', detail: 'H.264 · AAC · 2560×1440' },
    { id: '1080p', label: 'Full HD MP4 (1080p)', detail: 'H.264 · AAC · 1920×1080' },
    { id: '720p', label: 'HD MP4 (720p)', detail: 'H.264 · AAC · 1280×720' },
    { id: 'webm_1080', label: 'WebM (1080p)', detail: 'VP9 · Opus · Compact' },
  ],
  audio: [
    { id: 'audio_320', label: 'MP3 320 kbps', detail: 'Studio bitrate audio' },
    { id: 'audio_192', label: 'MP3 192 kbps', detail: 'Balanced size & quality' },
    { id: 'audio_m4a', label: 'M4A AAC 256k', detail: 'Apple & mobile friendly' },
    { id: 'audio_wav', label: 'WAV PCM', detail: 'Uncompressed lossless' },
  ],
  image: [
    { id: 'image_png', label: 'PNG Lossless', detail: 'Crisp graphics & alpha' },
    { id: 'image_webp', label: 'WebP Optimized', detail: '90% quality, small file' },
    { id: 'image_jpg', label: 'JPG High Quality', detail: 'Universal compatibility' },
  ],
};

export function ConverterView({
  ffmpegAvailable,
  ffmpegVersion,
  onJobCreated,
}: ConverterViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<Exclude<MediaCategory, 'file'>>('video');
  const [formatId, setFormatId] = useState<string>('1080p');
  const [dragging, setDragging] = useState(false);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultJob, setResultJob] = useState<DownloadJob | null>(null);

  const pickFile = (next: File | null) => {
    setError(null);
    setResultJob(null);
    setFile(next);
    if (!next) return;
    if (next.type.startsWith('audio/')) {
      setCategory('audio');
      setFormatId('audio_320');
    } else if (next.type.startsWith('image/')) {
      setCategory('image');
      setFormatId('image_webp');
    } else {
      setCategory('video');
      setFormatId('1080p');
    }
  };

  const handleConvert = async () => {
    if (!file || converting) return;
    setError(null);
    setResultJob(null);
    setConverting(true);
    try {
      const qs = new URLSearchParams({
        filename: file.name,
        formatId,
        category,
      });
      const res = await fetch(`/api/convert?${qs.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
      });
      const parsed = await safeReadJson<any>(res);
      if (!parsed.isJson) {
        throw new Error(
          'Server media conversion is unavailable on this static host. Run Salman Jatt PC Setup locally with FFmpeg.'
        );
      }
      if (!res.ok || !parsed.data?.job) {
        throw new Error(parsed.data?.error || 'Conversion failed.');
      }
      setResultJob(parsed.data.job);
      onJobCreated(parsed.data.job);
    } catch (err: any) {
      setError(err?.message || 'Unable to convert this file.');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6 animate-subtle-rise">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Local Media Converter
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Transcode videos to 4K/2K/1080p MP4, extract studio MP3/M4A/WAV audio, or optimize images using server-side FFmpeg{ffmpegVersion ? ` (${ffmpegVersion})` : ''}.
        </p>
      </div>

      {!ffmpegAvailable && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          FFmpeg is not detected on this server host. Install FFmpeg to enable local media transcoding.
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-6">
        {/* Drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) pickFile(dropped);
          }}
          onClick={() => inputRef.current?.click()}
          className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center cursor-pointer transition-colors ${
            dragging
              ? 'border-blue-500 bg-blue-600/8'
              : 'border-slate-300 dark:border-slate-700 hover:border-blue-500/70 bg-slate-50/70 dark:bg-[#0B0F17]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/*,audio/*,image/*"
            className="hidden"
            onChange={(e) => pickFile(e.target.files?.[0] || null)}
          />
          <Upload className="h-7 w-7 text-slate-400" />
          {file ? (
            <>
              <p className="mt-3 font-medium text-slate-900 dark:text-slate-100">{file.name}</p>
              <p className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {formatBytes(file.size)} · {file.type || 'Media file'}
              </p>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                Drop a video, audio, or image file here, or click to browse
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Max 250 MB per conversion · Converted files appear automatically in your queue
              </p>
            </>
          )}
        </div>

        {/* Target format tabs */}
        <div className="space-y-3">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] p-1">
            {([
              { id: 'video', label: 'Video', icon: Film },
              { id: 'audio', label: 'Audio', icon: Music },
              { id: 'image', label: 'Image', icon: ImageIcon },
            ] as const).map((t) => {
              const Icon = t.icon;
              const active = category === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setCategory(t.id);
                    setFormatId(TARGET_PRESETS[t.id][0].id);
                  }}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {TARGET_PRESETS[category].map((preset) => {
              const selected = formatId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setFormatId(preset.id)}
                  className={`flex flex-col items-start rounded-lg border px-4 py-3 text-left transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-600/8 dark:bg-blue-500/12 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E131D] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span className="text-sm font-semibold">{preset.label}</span>
                  <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {preset.detail}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/8 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {resultJob && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-emerald-900 dark:text-emerald-200 truncate">
                  {resultJob.filename}
                </p>
                <p className="font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-300">
                  Ready · {formatBytes(resultJob.totalBytes)}
                </p>
              </div>
            </div>
            <a
              href={`/api/downloads/${encodeURIComponent(resultJob.id)}/file`}
              download={resultJob.filename}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>Save File</span>
            </a>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
          {file && (
            <button
              type="button"
              disabled={converting}
              onClick={() => pickFile(null)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            disabled={!file || converting || !ffmpegAvailable}
            onClick={() => void handleConvert()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {converting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Converting…</span>
              </>
            ) : (
              <span>Convert & Export</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
