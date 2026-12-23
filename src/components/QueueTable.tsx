import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Languages,
  Layers,
  Loader2,
  Music,
  Package,
  Pause,
  Play,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import type { DownloadJob, DownloadStatus } from '../types';
import { formatBytes, formatEta, formatSpeed, getPlatformMeta } from '../lib/format';
import { FAST_HD_MIRROR_BADGE } from '../lib/youtubeMirror';
import { PlatformIcon } from './PlatformIcon';

interface QueueTableProps {
  jobs: DownloadJob[];
  search: string;
  onSearchChange: (val: string) => void;
  onInspect: (job: DownloadJob) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onDelete: (id: string) => void;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onClearCompleted: () => void;
  onFocusGrabber: () => void;
  onDubJob?: (job: DownloadJob) => void;
  onSave?: (job: DownloadJob) => void;
  savingJobId?: string | null;
}

type SortKey = 'newest' | 'name' | 'size' | 'progress' | 'status';

function StatusLabel({ status, openedInMirror }: { status: DownloadStatus; openedInMirror?: boolean }) {
  if (status === 'completed' && openedInMirror) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-300 whitespace-nowrap">
        <ExternalLink className="h-3 w-3 shrink-0" />
        {FAST_HD_MIRROR_BADGE}
      </span>
    );
  }
  switch (status) {
    case 'downloading':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Downloading
        </span>
      );
    case 'probing':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Connecting
        </span>
      );
    case 'merging':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap">
          <Layers className="h-3.5 w-3.5" />
          Merging
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Completed
        </span>
      );
    case 'paused':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
          <Pause className="h-3.5 w-3.5" />
          Paused
        </span>
      );
    case 'queued':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
          <Clock className="h-3.5 w-3.5" />
          Queued
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5" />
          Error
        </span>
      );
  }
}

export function QueueTable({
  jobs,
  search,
  onSearchChange,
  onInspect,
  onPause,
  onResume,
  onRetry,
  onDelete,
  onPauseAll,
  onResumeAll,
  onClearCompleted,
  onFocusGrabber,
  onDubJob,
  onSave,
  savingJobId = null,
}: QueueTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [sortAsc, setSortAsc] = useState(false);

  const sortedJobs = useMemo(() => {
    const copy = [...jobs];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'newest') cmp = b.createdAt - a.createdAt;
      else if (sortKey === 'name') cmp = a.filename.localeCompare(b.filename);
      else if (sortKey === 'size') cmp = b.totalBytes - a.totalBytes;
      else if (sortKey === 'progress') cmp = b.progress - a.progress;
      else if (sortKey === 'status') cmp = a.status.localeCompare(b.status);
      return sortAsc ? -cmp : cmp;
    });
    return copy;
  }, [jobs, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((prev) => !prev);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const hasActive = jobs.some((j) => j.status === 'downloading' || j.status === 'queued');
  const hasPausedOrError = jobs.some((j) => j.status === 'paused' || j.status === 'error');
  const hasCompleted = jobs.some((j) => j.status === 'completed');

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter downloads by name or site..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] py-1.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!hasActive}
            onClick={onPauseAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Pause className="h-3.5 w-3.5" />
            <span>Pause All</span>
          </button>
          <button
            type="button"
            disabled={!hasPausedOrError}
            onClick={onResumeAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Resume All</span>
          </button>
          <button
            type="button"
            disabled={!hasCompleted}
            onClick={onClearCompleted}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Done</span>
          </button>
        </div>
      </div>

      {/* Table or Empty State */}
      {sortedJobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-400">
            <ArrowDownToLine className="h-5 w-5" />
          </span>
          <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No downloads in this queue yet
          </h3>
          <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
            Paste a link from YouTube, Instagram, Facebook, Snapchat, TikTok, Reddit, X, LinkedIn, or any direct file, game, or app URL (.exe, .apk, .zip, .rar, .iso, .dmg, .mp4, .pdf) above to begin.
          </p>
          <button
            type="button"
            onClick={onFocusGrabber}
            className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            Paste a URL
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E131D] text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pl-4 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    File <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3">Format</th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('size')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    Size <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 w-[200px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('progress')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    Progress <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">Speed / ETA</th>
                <th className="py-2.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    Status <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-sm">
              {sortedJobs.map((job) => {
                const meta = getPlatformMeta(job.platform);
                const CatIcon =
                  job.category === 'audio'
                    ? Music
                    : job.category === 'image'
                    ? ImageIcon
                    : job.category === 'file'
                    ? Package
                    : Film;
                return (
                  <tr
                    key={job.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors cursor-pointer"
                    onClick={() => onInspect(job)}
                  >
                    {/* File */}
                    <td className="py-3 pl-4 pr-3 max-w-[280px]">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                          <CatIcon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-slate-900 dark:text-slate-100" title={job.filename}>
                            {job.filename}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                            <span className={meta.colorClass}>
                              <PlatformIcon platform={job.platform} className="w-3 h-3" />
                            </span>
                            <span>{meta.name}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{job.connections} conn</span>
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Format */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                        {job.formatLabel}
                      </span>
                    </td>

                    {/* Size */}
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {job.totalBytes > 0 ? formatBytes(job.totalBytes) : formatBytes(job.downloadedBytes)}
                    </td>

                    {/* Progress */}
                    <td className="py-3 px-3">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
                        <span>{job.progress}%</span>
                        {job.totalBytes > 0 && job.status !== 'completed' && (
                          <span>{formatBytes(job.downloadedBytes)}</span>
                        )}
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`h-full transition-all duration-200 ${
                            job.status === 'completed'
                              ? job.openedInMirror
                                ? 'bg-blue-500'
                                : 'bg-emerald-500'
                              : job.status === 'error'
                              ? 'bg-red-500'
                              : job.status === 'paused'
                              ? 'bg-slate-400 dark:bg-slate-500'
                              : 'bg-blue-600'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, job.progress))}%` }}
                        />
                      </div>
                    </td>

                    {/* Speed / ETA */}
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <p className="font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                        {job.status === 'downloading' ? formatSpeed(job.speedBps) : '—'}
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {job.status === 'downloading'
                          ? formatEta(job.etaSec)
                          : job.status === 'completed'
                          ? job.openedInMirror
                            ? 'Mirror'
                            : 'Saved'
                          : '—'}
                      </p>
                    </td>

                    {/* Status */}
                    <td className="py-3 px-3">
                      <StatusLabel status={job.status} openedInMirror={job.openedInMirror} />
                      {job.errorMessage && (
                        <p
                          className="mt-0.5 max-w-[160px] truncate text-[11px] text-red-500 dark:text-red-400"
                          title={job.errorMessage}
                        >
                          {job.errorMessage}
                        </p>
                      )}
                    </td>

                    {/* Actions */}
                    <td
                      className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        {(job.status === 'downloading' || job.status === 'queued' || job.status === 'probing') && (
                          <button
                            type="button"
                            onClick={() => onPause(job.id)}
                            title="Pause download"
                            className="rounded-md p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors"
                          >
                            <Pause className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {job.status === 'paused' && (
                          <button
                            type="button"
                            onClick={() => onResume(job.id)}
                            title="Resume download"
                            className="rounded-md p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-600/10 transition-colors"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {job.status === 'error' && (
                          <button
                            type="button"
                            onClick={() => onRetry(job.id)}
                            title="Retry download"
                            className="rounded-md p-1.5 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {job.status === 'completed' && job.openedInMirror && job.mirrorUrl && (
                          <a
                            href={job.mirrorUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Re-open Fast HD Mirror"
                            aria-label={`Open ${job.filename} in Fast HD Mirror`}
                            className="rounded-md p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 transition-colors"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {job.status === 'completed' && !job.openedInMirror && (job.hasOutputFile || job.blobUrl || job.resolvedUrl || !job.localOnly) && (
                          <>
                            {onDubJob && job.category !== 'image' && (
                              <button
                                type="button"
                                onClick={() => onDubJob(job)}
                                title="Listen in English or another language"
                                className="rounded-md p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-600/10 transition-colors"
                              >
                                <Languages className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {onSave ? (
                              <button
                                type="button"
                                disabled={savingJobId === job.id}
                                onClick={() => onSave(job)}
                                title="Save file to Downloads folder"
                                aria-label={`Save ${job.filename}`}
                                className="rounded-md p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-60 transition-colors"
                              >
                                {savingJobId === job.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ArrowDownToLine className="h-3.5 w-3.5" />
                                )}
                              </button>
                            ) : (
                              <a
                                href={
                                  job.localOnly && (job.blobUrl || job.resolvedUrl)
                                    ? job.blobUrl || job.resolvedUrl!
                                    : `/api/downloads/${encodeURIComponent(job.id)}/file`
                                }
                                download={job.filename}
                                title="Save file to Downloads folder"
                                className="rounded-md p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors"
                              >
                                <ArrowDownToLine className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onDelete(job.id)}
                          title="Remove from queue"
                          className="rounded-md p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
