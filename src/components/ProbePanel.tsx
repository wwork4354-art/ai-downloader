import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Languages,
  Music,
  Package,
  Plus,
  Server,
  Settings2,
  X,
} from 'lucide-react';
import type { FormatOption, MediaCategory, ProbeResult } from '../types';
import { formatBytes, formatDuration, getPlatformMeta, thumbProxyUrl } from '../lib/format';
import { fetchDirectStreamAndSave, triggerAnchorDownload } from '../lib/saveFile';
import {
  COBALT_WEB_URL,
  MIRROR_COPY_TOAST,
  SSYOUTUBE_WEB_URL,
  Y2MATE_WEB_URL,
  isDirectDownloadUrl,
  isYouTubeUrl,
  openFastHdMirror,
  type MirrorProvider,
} from '../lib/youtubeMirror';
import { downloadExtensionZip } from '../lib/extensionBuilder';
import { PlatformIcon } from './PlatformIcon';

interface ProbePanelProps {
  probe: ProbeResult;
  defaultConnections: number;
  ytdlpAvailable: boolean;
  initialCategory?: MediaCategory | null;
  initialQuality?: string | null;
  onClose: () => void;
  onOpenDub?: (url: string) => void;
  onOpenSettings?: () => void;
  onNotify?: (message: string, tone?: 'info' | 'error') => void;
  onStartDownload: (payload: {
    url: string;
    resolvedUrl: string | null;
    audioUrl?: string | null;
    title: string;
    filename: string;
    platform: ProbeResult['platform'];
    category: MediaCategory;
    formatId: string;
    formatLabel: string;
    container: string;
    thumbnailUrl: string | null;
    sizeBytes: number | null;
    connections: number;
    ytdlpFormat?: string;
    directMatch?: boolean;
    startImmediately: boolean;
  }) => Promise<void>;
}

export function ProbePanel({
  probe,
  defaultConnections,
  ytdlpAvailable,
  initialCategory,
  initialQuality,
  onClose,
  onOpenDub,
  onOpenSettings,
  onNotify,
  onStartDownload,
}: ProbePanelProps) {
  const isYouTubeProbe = isYouTubeUrl(probe.url, probe.platform);
  const resolveDefaultCategory = (
    p: ProbeResult,
    initCat?: MediaCategory | null
  ): MediaCategory => {
    if (isYouTubeUrl(p.url, p.platform)) {
      return initCat === 'audio' ? 'audio' : 'video';
    }
    return initCat || (p.category === 'audio' ? 'audio' : p.category);
  };
  const [selectedCategory, setSelectedCategory] = useState<MediaCategory>(() =>
    resolveDefaultCategory(probe, initialCategory)
  );
  const [selectedFormatId, setSelectedFormatId] = useState<string>(() =>
    isYouTubeProbe && initialQuality?.startsWith('image_') ? '' : initialQuality || ''
  );
  const [userSwitchedTab, setUserSwitchedTab] = useState(false);
  const [connections, setConnections] = useState<number>(defaultConnections);
  const [filename, setFilename] = useState<string>(probe.title);
  const [submitting, setSubmitting] = useState(false);
  const [imgBroken, setImgBroken] = useState(false);
  const [useDirectThumb, setUseDirectThumb] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showTrace, setShowTrace] = useState(false);
  const [directSaving, setDirectSaving] = useState(false);
  const [directSaveError, setDirectSaveError] = useState<string | null>(null);

const PANEL_VIDEO_PRESETS: Array<{
  id: string;
  label: string;
  shortLabel: string;
  resolution: string;
}> = [
  { id: '2160p', label: '4K (2160p MP4)', shortLabel: '4K MP4', resolution: '2160p MP4' },
  { id: '1440p', label: '2K (1440p MP4)', shortLabel: '2K MP4', resolution: '1440p MP4' },
  { id: '1080p', label: 'Full HD (1080p MP4)', shortLabel: '1080p MP4', resolution: '1080p MP4' },
  { id: '720p', label: 'HD (720p MP4)', shortLabel: '720p MP4', resolution: '720p MP4' },
  { id: '480p', label: 'Standard (480p MP4)', shortLabel: '480p MP4', resolution: '480p MP4' },
  { id: '360p', label: 'Data Saver (360p MP4)', shortLabel: '360p MP4', resolution: '360p MP4' },
  { id: '240p', label: 'Low (240p MP4)', shortLabel: '240p MP4', resolution: '240p MP4' },
  { id: '144p', label: '144p MP4', shortLabel: '144p MP4', resolution: '144p MP4' },
];

const PANEL_AUDIO_PRESETS: Array<{
  id: string;
  label: string;
  shortLabel: string;
  bitrate: string;
}> = [
  { id: 'audio_320', label: 'High Audio (320kbps MP3)', shortLabel: 'MP3 320k', bitrate: '320kbps MP3' },
  { id: 'audio_128', label: 'Standard Audio (128kbps MP3)', shortLabel: 'MP3 128k', bitrate: '128kbps MP3' },
];

function formatHeightRank(fmt: FormatOption): number {
  const m = `${fmt.id} ${fmt.resolution || ''} ${fmt.shortLabel}`.match(/(\d{3,4})p/i);
  if (m) return Number(m[1]);
  if (fmt.id === 'source_orig') return 9999;
  return 0;
}

  const filteredFormats = useMemo<FormatOption[]>(() => {
    const rawInTab = probe.formats.filter((f) => f.category === selectedCategory);
    const anyVideoSource =
      probe.formats.find((f) => f.category === 'video' && f.directMatch && f.sourceUrl)?.sourceUrl ||
      probe.formats.find((f) => f.category === 'video' && f.sourceUrl)?.sourceUrl ||
      (probe.isDirectMedia && probe.category === 'video' ? probe.url : undefined);
    const anyAudioSource =
      probe.formats.find((f) => f.category === 'audio' && f.directMatch && f.sourceUrl)?.sourceUrl ||
      probe.formats.find((f) => f.category === 'audio' && f.sourceUrl)?.sourceUrl ||
      anyVideoSource ||
      (probe.isDirectMedia ? probe.url : undefined);

    if (selectedCategory === 'video') {
      const merged: FormatOption[] = PANEL_VIDEO_PRESETS.map((preset) => {
        const match = rawInTab.find((f) => f.id === preset.id);
        if (match) {
          return {
            ...match,
            label: match.label || preset.label,
            shortLabel: preset.shortLabel,
            resolution: match.resolution || preset.resolution,
            sourceUrl: match.sourceUrl || anyVideoSource || anyAudioSource,
          };
        }
        return {
          id: preset.id,
          label: preset.label,
          shortLabel: preset.shortLabel,
          category: 'video',
          container: 'mp4',
          resolution: preset.resolution,
          sourceUrl: anyVideoSource || anyAudioSource,
          directMatch: false,
          needsTool: !anyVideoSource && !anyAudioSource,
        };
      });

      // Preserve any direct extra stream (e.g., non-standard LBRY MP4, Original, SD MP4, picker items)
      const presetIds = new Set(PANEL_VIDEO_PRESETS.map((p) => p.id));
      for (const extra of rawInTab) {
        if (!presetIds.has(extra.id) && (extra.directMatch || extra.id === 'source_orig' || extra.id.startsWith('picker_'))) {
          merged.push(extra);
        }
      }
      return merged;
    }

    if (selectedCategory === 'audio') {
      const merged: FormatOption[] = PANEL_AUDIO_PRESETS.map((preset) => {
        const match = rawInTab.find((f) => f.id === preset.id);
        if (match) {
          return {
            ...match,
            label: match.label || preset.label,
            shortLabel: preset.shortLabel,
            bitrate: match.bitrate || preset.bitrate,
            sourceUrl: match.sourceUrl || anyAudioSource,
          };
        }
        return {
          id: preset.id,
          label: preset.label,
          shortLabel: preset.shortLabel,
          category: 'audio',
          container: 'mp3',
          bitrate: preset.bitrate,
          sourceUrl: anyAudioSource,
          directMatch: false,
          needsTool: !anyAudioSource,
        };
      });
      const presetIds = new Set(PANEL_AUDIO_PRESETS.map((p) => p.id));
      for (const extra of rawInTab) {
        if (!presetIds.has(extra.id) && extra.directMatch && extra.sourceUrl) {
          merged.push(extra);
        }
      }
      return merged;
    }

    return rawInTab;
  }, [probe, selectedCategory]);

  useEffect(() => {
    const nextCat = resolveDefaultCategory(probe, initialCategory);
    const yt = isYouTubeUrl(probe.url, probe.platform);
    setSelectedCategory(nextCat);
    setSelectedFormatId(yt && initialQuality?.startsWith('image_') ? '' : initialQuality || '');
    setUserSwitchedTab(false);
    setFilename(probe.title);
    setImgBroken(false);
    setUseDirectThumb(false);
    setShowTrace(false);
    setDirectSaveError(null);
  }, [probe, initialCategory, initialQuality]);

  useEffect(() => {
    if (!filteredFormats.length) return;
    if (selectedFormatId && filteredFormats.some((f) => f.id === selectedFormatId)) return;

    const requested =
      !userSwitchedTab && initialQuality && !(isYouTubeProbe && initialQuality.startsWith('image_'))
        ? filteredFormats.find((f) => f.id === initialQuality)
        : undefined;
    if (requested) {
      setSelectedFormatId(requested.id);
      return;
    }

    if (isYouTubeProbe && selectedCategory === 'video') {
      const ytPreferred =
        filteredFormats.find((f) => f.id === '1080p' && f.directMatch && f.sourceUrl) ||
        filteredFormats.find((f) => f.id === '720p' && f.directMatch && f.sourceUrl) ||
        filteredFormats.find((f) => f.id === '1080p') ||
        filteredFormats.find((f) => f.id === '720p') ||
        filteredFormats.find((f) => f.directMatch && Boolean(f.sourceUrl)) ||
        filteredFormats[0];
      if (ytPreferred) setSelectedFormatId(ytPreferred.id);
      return;
    }

    const directCandidates = filteredFormats
      .filter((f) => f.directMatch && Boolean(f.sourceUrl))
      .sort((a, b) => formatHeightRank(b) - formatHeightRank(a));
    const preferred =
      directCandidates[0] ||
      filteredFormats.find((f) => Boolean(f.sourceUrl)) ||
      filteredFormats[0];
    if (preferred) setSelectedFormatId(preferred.id);
  }, [selectedCategory, filteredFormats, selectedFormatId, initialQuality, isYouTubeProbe, userSwitchedTab]);

  const activeFormat: FormatOption | undefined =
    filteredFormats.find((f) => f.id === selectedFormatId) || filteredFormats[0];
  const directStreamUrl =
    activeFormat?.sourceUrl || (probe.isDirectMedia ? probe.url : null);

  const meta = getPlatformMeta(probe.platform);
  const proxiedThumb = useDirectThumb ? probe.thumbnailUrl : thumbProxyUrl(probe.thumbnailUrl);
  const durationLabel = formatDuration(probe.durationSec);

  const handleSubmit = async (startImmediately: boolean) => {
    if (!activeFormat || submitting) return;
    setSubmitting(true);
    try {
      const resolvedUrl =
        activeFormat.sourceUrl ||
        (probe.isDirectMedia ? probe.url : null);
      await onStartDownload({
        url: probe.url,
        resolvedUrl,
        audioUrl: activeFormat.audioUrl || null,
        title: filename.trim() || probe.title,
        filename: `${(filename.trim() || probe.title).replace(/\.[a-z0-9]{2,5}$/i, '')}.${activeFormat.container}`,
        platform: probe.platform,
        category: activeFormat.category,
        formatId: activeFormat.id,
        formatLabel: activeFormat.shortLabel,
        container: activeFormat.container,
        thumbnailUrl: probe.thumbnailUrl,
        sizeBytes: activeFormat.sizeBytes ?? probe.contentLength,
        connections,
        ytdlpFormat: activeFormat.ytdlpFormat,
        directMatch: Boolean(activeFormat.directMatch),
        startImmediately,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyInstall = async () => {
    try {
      await navigator.clipboard.writeText('pip install -U yt-dlp');
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard blocked in some frames
    }
  };

  const categoryTabs: Array<{ id: MediaCategory; label: string; icon: typeof Film }> =
    probe.category === 'file'
      ? [{ id: 'file', label: 'File / App', icon: Package }]
      : [
          { id: 'video', label: 'Video', icon: Film },
          { id: 'audio', label: 'Audio', icon: Music },
          { id: 'image', label: 'Image', icon: ImageIcon },
        ];

  const isYouTube = isYouTubeProbe;
  const needsExtensionHint =
    isYouTube &&
    (selectedCategory === 'video' || selectedCategory === 'audio') &&
    (!activeFormat?.sourceUrl || !probe.canDownloadDirectly);
  const needsToolWarning =
    !isYouTube && activeFormat?.needsTool && !ytdlpAvailable && !activeFormat.sourceUrl;

  return (
    <section className="animate-subtle-rise rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      <div className="flex flex-col md:flex-row items-stretch">
        {/* Preview Thumbnail Column */}
        <div className="relative md:w-[300px] lg:w-[340px] shrink-0 bg-slate-100 dark:bg-[#0B0F17] border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800">
          {proxiedThumb && !imgBroken ? (
            <img
              src={proxiedThumb}
              alt={probe.title}
              referrerPolicy="no-referrer"
              onError={() => {
                if (!useDirectThumb && probe.thumbnailUrl && proxiedThumb !== probe.thumbnailUrl) {
                  setUseDirectThumb(true);
                } else {
                  setImgBroken(true);
                }
              }}
              className="h-48 md:h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-48 md:h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-200/70 to-slate-100 dark:from-slate-800/60 dark:to-[#0B0F17] p-6 text-center">
              <span className={meta.colorClass}>
                {probe.category === 'file' ? (
                  <Package className="w-10 h-10 opacity-90" />
                ) : (
                  <PlatformIcon platform={probe.platform} className="w-9 h-9 opacity-90" />
                )}
              </span>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {probe.category === 'file' ? `${(activeFormat?.container || 'FILE').toUpperCase()} Package` : probe.platformName}
              </span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-4 py-3 flex items-center justify-between text-xs text-white/95">
            <span className="flex items-center gap-1.5 font-medium">
              <PlatformIcon platform={probe.platform} className="w-3.5 h-3.5" />
              {probe.platformName}
            </span>
            {durationLabel && (
              <span className="font-mono tabular-nums">{durationLabel}</span>
            )}
          </div>
        </div>

        {/* Details & Format Selector Column */}
        <div className="flex-1 min-w-0 p-5 md:p-6 flex flex-col gap-5">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 leading-snug truncate">
                {probe.title}
              </h2>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span>{probe.author}</span>
                <span aria-hidden="true">·</span>
                <span>{probe.supportsRanges ? 'Resume supported' : 'Single stream'}</span>
                {probe.contentLength ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatBytes(probe.contentLength)}</span>
                  </>
                ) : null}
                <span aria-hidden="true">·</span>
                <span className="capitalize">{probe.engineUsed.replace('-', ' ')}</span>
              </p>

              {/* Connected Server Status Badge */}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (probe.extractionTrace && probe.extractionTrace.length > 0) {
                      setShowTrace((v) => !v);
                    }
                  }}
                  title={
                    probe.extractionTrace && probe.extractionTrace.length > 0
                      ? 'Click to view servers tried during extraction'
                      : 'Extraction server'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    probe.canDownloadDirectly
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15'
                  } ${probe.extractionTrace && probe.extractionTrace.length > 0 ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      probe.canDownloadDirectly ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  <Server className="h-3 w-3 shrink-0 opacity-80" />
                  <span className="truncate max-w-[260px]">
                    {probe.canDownloadDirectly ? 'Connected:' : 'Metadata:'}{' '}
                    <span className="font-mono">
                      {probe.serverUsed || probe.engineUsed.replace('-', ' ')}
                    </span>
                  </span>
                  {probe.extractionTrace && probe.extractionTrace.length > 0 && (
                    showTrace ? (
                      <ChevronUp className="h-3 w-3 shrink-0 opacity-75" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
                    )
                  )}
                </button>
              </div>

              {showTrace && probe.extractionTrace && probe.extractionTrace.length > 0 && (
                <div className="mt-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                    Extraction Waterfall
                  </p>
                  <ul className="space-y-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {probe.extractionTrace.map((entry, idx) => {
                      const ok = /connected|direct HTTP/i.test(entry);
                      return (
                        <li key={`${idx}-${entry}`} className="flex items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                              ok ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                            }`}
                          />
                          <span className="truncate">{entry}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Media Type Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] p-1">
              {categoryTabs.map((tab) => {
                const Icon = tab.icon;
                const active = selectedCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setUserSwitchedTab(true);
                      setSelectedCategory(tab.id);
                      setSelectedFormatId('');
                      setDirectSaveError(null);
                    }}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span>Connections</span>
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                {[1, 4, 8, 16].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setConnections(n)}
                    className={`px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                      connections === n
                        ? 'bg-blue-600 text-white font-medium'
                        : 'bg-white dark:bg-[#0E131D] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Quality Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {filteredFormats.map((fmt) => {
              const selected = activeFormat?.id === fmt.id;
              const isDirect = Boolean(fmt.directMatch && fmt.sourceUrl);
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setSelectedFormatId(fmt.id)}
                  className={`flex flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-600/8 dark:bg-blue-500/12 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E131D] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span className="flex w-full items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold whitespace-nowrap">{fmt.shortLabel}</span>
                    {isDirect && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" title="Direct stream available" />
                    )}
                  </span>
                  <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate w-full">
                    {fmt.label}
                  </span>
                  {fmt.sizeBytes ? (
                    <span className="mt-1 font-mono text-[11px] tabular-nums text-blue-600 dark:text-blue-400">
                      {formatBytes(fmt.sizeBytes)}
                    </span>
                  ) : isDirect ? (
                    <span className="mt-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      Ready
                    </span>
                  ) : fmt.sourceUrl ? (
                    <span className="mt-1 text-[10px] text-slate-400 dark:text-slate-500">
                      Best stream
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Multi-server fallback notice (Primary: Cobalt.tools, Backups: SSYouTube & Y2Mate) */}
          {isYouTube && needsExtensionHint && (() => {
            const launchMirror = (provider: MirrorProvider) => {
              openFastHdMirror(probe.url, provider);
              onNotify?.(MIRROR_COPY_TOAST, 'info');
            };
            return (
              <div className="flex flex-col gap-2.5 rounded-lg border border-blue-500/30 bg-blue-500/8 px-3.5 py-2.5 text-xs text-blue-800 dark:text-blue-200">
                <div className="flex items-start gap-2 min-w-0">
                  <Download className="h-4 w-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
                  <span className="leading-relaxed">
                    YouTube blocks direct browser streaming here. Choose a fast mirror below — your video link is copied automatically so you can paste &amp; download MP4/MP3 in one step.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => launchMirror('cobalt')}
                    title={`Copy link and open ${COBALT_WEB_URL}`}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-3 w-3" />
                    <span>Primary: Cobalt.tools</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => launchMirror('ssyoutube')}
                    title={`Open transformed ${SSYOUTUBE_WEB_URL} link`}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-500/35 bg-white/85 dark:bg-slate-900/65 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 dark:text-blue-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap"
                  >
                    <span>Backup: SSYouTube</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => launchMirror('y2mate')}
                    title={`Copy link and open ${Y2MATE_WEB_URL}`}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-500/35 bg-white/85 dark:bg-slate-900/65 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 dark:text-blue-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap"
                  >
                    <span>Backup: Y2Mate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadExtensionZip(window.location.origin)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300/80 dark:border-slate-700 bg-white/70 dark:bg-slate-900/50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap"
                  >
                    <span>Get Extension (.zip)</span>
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Non-YouTube notice when a direct stream is unavailable */}
          {!isYouTube && (needsToolWarning || (probe.note && !probe.canDownloadDirectly) || directSaveError) && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span className="leading-relaxed">
                  {directSaveError ||
                    probe.note ||
                    `${probe.platformName} direct stream could not be extracted. Switch to Image above for the cover thumbnail, or add a personal Cobalt API URL in Settings.`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    openFastHdMirror(probe.url, 'cobalt');
                    onNotify?.(MIRROR_COPY_TOAST, 'info');
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3 w-3" />
                  <span>Cobalt.tools</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openFastHdMirror(probe.url, 'y2mate');
                    onNotify?.(MIRROR_COPY_TOAST, 'info');
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-white/80 dark:bg-slate-900/60 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:text-amber-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap"
                >
                  <span>Y2Mate</span>
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-white/80 dark:bg-slate-900/60 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:text-amber-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap"
                  >
                    <Settings2 className="h-3 w-3" />
                    <span>Settings</span>
                  </button>
                )}
                {needsToolWarning && (
                  <button
                    type="button"
                    onClick={handleCopyInstall}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-white/80 dark:bg-slate-900/60 px-2.5 py-1.5 font-mono text-[11px] text-amber-900 dark:text-amber-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedCmd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedCmd ? 'Copied' : 'pip install -U yt-dlp'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Filename & Actions Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
            <div className="flex-1 min-w-0 flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 focus-within:border-blue-500">
              <input
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                aria-label="Output filename"
                className="w-full min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                placeholder="Save filename as..."
              />
              {activeFormat && (
                <span className="ml-2 font-mono text-xs text-slate-500 dark:text-slate-400 shrink-0">
                  .{activeFormat.container}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {directStreamUrl && activeFormat && (
                <button
                  type="button"
                  disabled={directSaving}
                  onClick={async () => {
                    if (directSaving) return;
                    setDirectSaving(true);
                    setDirectSaveError(null);
                    try {
                      const outName = `${(filename.trim() || probe.title).replace(/\.[a-z0-9]{2,5}$/i, '')}.${activeFormat.container || 'mp4'}`;
                      // Direct .mp4/.mp3/.pdf/.zip or archive.org links trigger instant <a download> with no new tab
                      if (!isYouTube && isDirectDownloadUrl(directStreamUrl)) {
                        triggerAnchorDownload(directStreamUrl, outName);
                        onNotify?.(`Downloading directly to Downloads: ${outName}`, 'info');
                        return;
                      }
                      try {
                        await fetchDirectStreamAndSave(directStreamUrl, outName);
                      } catch {
                        // Fall back cleanly to built-in SSRF-safe /api/proxy-download (Content-Disposition: attachment)
                        const proxyHref = `/api/proxy-download?url=${encodeURIComponent(directStreamUrl)}&filename=${encodeURIComponent(outName)}`;
                        triggerAnchorDownload(proxyHref, outName);
                      }
                    } catch (err: any) {
                      if (isYouTube && (selectedCategory === 'video' || selectedCategory === 'audio')) {
                        openFastHdMirror(probe.url, 'cobalt');
                        onNotify?.(MIRROR_COPY_TOAST, 'info');
                      } else {
                        setDirectSaveError(
                          err?.message || 'Could not save this stream directly. Try another quality.'
                        );
                      }
                    } finally {
                      setDirectSaving(false);
                    }
                  }}
                  title="Fetch stream directly in browser, verify size & format, and save as a file"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  <span>{directSaving ? 'Saving…' : 'Direct Save'}</span>
                </button>
              )}
              {onOpenDub && selectedCategory !== 'image' && selectedCategory !== 'file' && (
                <button
                  type="button"
                  onClick={() => onOpenDub(probe.url)}
                  title="Listen to this video or audio in English or another language"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-600/8 px-3 py-2 text-sm font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-600/15 transition-colors whitespace-nowrap"
                >
                  <Languages className="h-4 w-4" />
                  <span>Translate</span>
                </button>
              )}
              <button
                type="button"
                disabled={submitting || !activeFormat}
                onClick={() => void handleSubmit(false)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E131D] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>Queue</span>
              </button>
              <button
                type="button"
                disabled={submitting || !activeFormat}
                onClick={() => void handleSubmit(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                <span>{submitting ? 'Starting…' : 'Start Download'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
