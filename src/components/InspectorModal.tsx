import {
  ArrowDownToLine,
  ExternalLink,
  Languages,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { DownloadJob } from '../types';
import {
  formatBytes,
  formatEta,
  formatSpeed,
  getPlatformMeta,
  isSafeExternalUrl,
} from '../lib/format';
import { FAST_HD_MIRROR_BADGE, buildMirrorUrl } from '../lib/youtubeMirror';
import { PlatformIcon } from './PlatformIcon';

interface InspectorModalProps {
  job: DownloadJob;
  onClose: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onDelete: (id: string) => void;
  onDubJob?: (job: DownloadJob) => void;
  onSave?: (job: DownloadJob) => void;
  saving?: boolean;
}

function SpeedSparkline({ samples }: { samples: DownloadJob['speedHistory'] }) {
  const width = 560;
  const height = 96;
  if (samples.length < 2) {
    return (
      <div className="flex h-24 w-full items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-500 dark:text-slate-400">
        Speed curve appears while data is transferring
      </div>
    );
  }
  const maxBps = Math.max(1024, ...samples.map((s) => s.bps));
  const points = samples.map((s, idx) => {
    const x = (idx / (samples.length - 1)) * width;
    const y = height - 6 - (s.bps / maxBps) * (height - 14);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const areaPoints = `0,${height} ${points.join(' ')} ${width},${height}`;

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3">
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1.5">
        <span>Peak {formatSpeed(maxBps)}</span>
        <span>Current {formatSpeed(samples[samples.length - 1]?.bps ?? 0)}</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-20 w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="vgSpeedGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563EB" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#2563EB" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <polygon points={areaPoints} fill="url(#vgSpeedGrad)" />
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke="#3B82F6"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export function InspectorModal({
  job,
  onClose,
  onPause,
  onResume,
  onRetry,
  onDelete,
  onDubJob,
  onSave,
  saving = false,
}: InspectorModalProps) {
  const meta = getPlatformMeta(job.platform);
  const safeExternal = isSafeExternalUrl(job.url);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-subtle-rise">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className={meta.colorClass}>
                <PlatformIcon platform={job.platform} className="w-3.5 h-3.5" />
              </span>
              <span>{meta.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{job.formatLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">
                {job.openedInMirror ? FAST_HD_MIRROR_BADGE : job.status}
              </span>
            </div>
            <h2 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {job.filename}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Core Transfer Readout Grid */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Downloaded</dt>
              <dd className="mt-0.5 font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {formatBytes(job.downloadedBytes)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">File size</dt>
              <dd className="mt-0.5 font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {formatBytes(job.totalBytes)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Transfer rate</dt>
              <dd className="mt-0.5 font-mono text-sm font-medium tabular-nums text-blue-600 dark:text-blue-400">
                {job.status === 'downloading' ? formatSpeed(job.speedBps) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Time left</dt>
              <dd className="mt-0.5 font-mono text-sm font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {job.status === 'downloading' ? formatEta(job.etaSec) : job.status === 'completed' ? 'Done' : '—'}
              </dd>
            </div>
          </dl>

          {/* Overall Progress Bar */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Overall progress
              </span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {job.progress}% · Resume {job.resumable ? 'Yes' : 'No'}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full transition-all duration-200 ${
                  job.status === 'completed'
                    ? job.openedInMirror
                      ? 'bg-blue-500'
                      : 'bg-emerald-500'
                    : job.status === 'error'
                    ? 'bg-red-500'
                    : 'bg-blue-600'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, job.progress))}%` }}
              />
            </div>
          </div>

          {/* Multi-Segment Visual Strip */}
          {job.segments.length > 0 && (
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Parallel connection segments ({job.segments.length})
                </span>
                <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {job.engine}
                </span>
              </div>
              <div className="flex h-3.5 w-full gap-0.5 overflow-hidden rounded-md bg-slate-200 dark:bg-slate-800 p-0.5">
                {job.segments.map((seg) => {
                  const totalSeg = seg.end >= seg.start && seg.end >= 0 ? seg.end - seg.start + 1 : job.totalBytes || 1;
                  const pct = seg.status === 'complete' ? 100 : Math.min(100, (seg.downloaded / totalSeg) * 100);
                  return (
                    <div
                      key={seg.index}
                      className="relative flex-1 h-full overflow-hidden rounded-[3px] bg-slate-300/60 dark:bg-slate-900"
                      title={`Connection #${seg.index + 1}: ${Math.round(pct)}%`}
                    >
                      <div
                        className={`h-full transition-all duration-200 ${
                          seg.status === 'complete'
                            ? 'bg-emerald-500'
                            : seg.status === 'error'
                            ? 'bg-red-500'
                            : seg.status === 'paused'
                            ? 'bg-slate-500'
                            : 'bg-blue-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Per-connection compact table */}
              <div className="mt-3 max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-[#0E131D] text-slate-500 dark:text-slate-400 sticky top-0">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-medium">#</th>
                      <th className="px-3 py-1.5 text-right font-medium">Downloaded</th>
                      <th className="px-3 py-1.5 text-right font-medium">Speed</th>
                      <th className="px-3 py-1.5 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 font-mono tabular-nums">
                    {job.segments.map((seg) => (
                      <tr key={seg.index} className="text-slate-700 dark:text-slate-300">
                        <td className="px-3 py-1.5">{seg.index + 1}</td>
                        <td className="px-3 py-1.5 text-right">{formatBytes(seg.downloaded)}</td>
                        <td className="px-3 py-1.5 text-right">
                          {seg.status === 'receiving' ? formatSpeed(seg.speedBps) : '—'}
                        </td>
                        <td className="px-3 py-1.5 font-sans capitalize">
                          {seg.status === 'receiving'
                            ? 'Receiving data'
                            : seg.status === 'complete'
                            ? 'Complete'
                            : seg.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Speed Graph */}
          <SpeedSparkline samples={job.speedHistory} />

          {/* Mirror or Error banner */}
          {job.openedInMirror && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-blue-500/30 bg-blue-500/8 px-3.5 py-2.5 text-xs text-blue-700 dark:text-blue-200">
              <span>{FAST_HD_MIRROR_BADGE} — link copied; paste in the new tab or try a backup mirror.</span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={buildMirrorUrl(job.url, 'cobalt')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-300 hover:underline whitespace-nowrap"
                >
                  <span>Cobalt.tools</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={buildMirrorUrl(job.url, 'ssyoutube')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-300 hover:underline whitespace-nowrap"
                >
                  <span>SSYouTube</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={buildMirrorUrl(job.url, 'y2mate')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-blue-700 dark:text-blue-300 hover:underline whitespace-nowrap"
                >
                  <span>Y2Mate</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}
          {job.errorMessage && !job.openedInMirror && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/8 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {job.errorMessage}
            </div>
          )}

          {/* Source URL */}
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="truncate font-mono" title={job.url}>
              {job.url}
            </span>
            {safeExternal && (
              <a
                href={job.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline shrink-0"
              >
                <span>Source</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E131D]">
          <button
            type="button"
            onClick={() => {
              onDelete(job.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>

          <div className="flex items-center gap-2">
            {(job.status === 'downloading' || job.status === 'queued' || job.status === 'probing') && (
              <button
                type="button"
                onClick={() => onPause(job.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
            )}
            {job.status === 'paused' && (
              <button
                type="button"
                onClick={() => onResume(job.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Resume</span>
              </button>
            )}
            {job.status === 'error' && (
              <button
                type="button"
                onClick={() => onRetry(job.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-700 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            )}
            {job.status === 'completed' && job.openedInMirror && job.mirrorUrl && (
              <a
                href={job.mirrorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Fast HD Mirror</span>
              </a>
            )}
            {job.status === 'completed' && !job.openedInMirror && (job.hasOutputFile || job.blobUrl || job.resolvedUrl || !job.localOnly) && (
              <>
                {onDubJob && job.category !== 'image' && (
                  <button
                    type="button"
                    onClick={() => {
                      onDubJob(job);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-600/10 px-3.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-600/20 transition-colors"
                  >
                    <Languages className="h-3.5 w-3.5" />
                    <span>Listen in Language</span>
                  </button>
                )}
                {onSave ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onSave(job)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowDownToLine className="h-3.5 w-3.5" />
                    )}
                    <span>{saving ? 'Saving…' : 'Save File'}</span>
                  </button>
                ) : (
                  <a
                    href={
                      job.localOnly && (job.blobUrl || job.resolvedUrl)
                        ? job.blobUrl || job.resolvedUrl!
                        : `/api/downloads/${encodeURIComponent(job.id)}/file`
                    }
                    download={job.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 transition-colors"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    <span>Save File</span>
                  </a>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
