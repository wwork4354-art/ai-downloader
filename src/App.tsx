import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ClipboardPaste,
  Download,
  Languages,
  Link2,
  ListPlus,
  Loader2,
  Menu,
  Moon,
  Puzzle,
  Sun,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type DownloadJob,
  type MediaCategory,
  type PlatformId,
  type ProbeResult,
  type QualityPresetId,
  type SystemCapabilities,
} from './types';
import { PLATFORM_LIST, formatBytes, formatSpeed, getPlatformMeta } from './lib/format';
import { Sidebar, type ActiveView, type QueueFilter } from './components/Sidebar';
import { PlatformIcon } from './components/PlatformIcon';
import { ProbePanel } from './components/ProbePanel';
import { QueueTable } from './components/QueueTable';
import { InspectorModal } from './components/InspectorModal';
import { ConverterView } from './components/ConverterView';
import { BatchModal } from './components/BatchModal';
import { SettingsView } from './components/SettingsView';
import { IntegrationView } from './components/IntegrationView';
import { InstallModal } from './components/InstallModal';
import { DubStudioView } from './components/DubStudioView';
import { ProfileView } from './components/ProfileView';
import { useOnlineStatus } from './hooks/useOnlineStatus';

const SETTINGS_STORAGE_KEY = 'velograb.settings.v1';

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('downloads');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [platformFilter, setPlatformFilter] = useState<PlatformId | 'all'>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [search, setSearch] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [preferredCategory, setPreferredCategory] = useState<MediaCategory | null>(null);
  const [preferredQuality, setPreferredQuality] = useState<string | null>(null);

  const [inspectedJobId, setInspectedJobId] = useState<string | null>(null);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [dubUrl, setDubUrl] = useState('');
  const [dubLang, setDubLang] = useState('en-US');
  const [dubJob, setDubJob] = useState<DownloadJob | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: 'info' | 'error' } | null>(null);

  const grabberRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const autoProbedRef = useRef(false);

  const isOnline = useOnlineStatus();

  const showToast = (message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ message, kind });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  };

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

  // Fetch server engine capabilities on boot
  useEffect(() => {
    fetch('/api/system')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: SystemCapabilities | null) => {
        if (data) setCapabilities(data);
      })
      .catch(() => {});
  }, []);

  // Live SSE updates for download queue
  useEffect(() => {
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let sseErrors = 0;
    let active = true;

    const fetchJobsFallback = () => {
      fetch('/api/downloads')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data?.jobs) setJobs(data.jobs);
        })
        .catch(() => {});
    };

    try {
      es = new EventSource('/api/downloads/stream');
      es.onopen = () => {
        sseErrors = 0;
      };
      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.type === 'jobs' && Array.isArray(payload.jobs)) {
            setJobs(payload.jobs);
          }
        } catch {
          // Ignore malformed keepalive frames
        }
      };
      es.onerror = () => {
        sseErrors += 1;
        if (sseErrors >= 2) {
          es?.close();
          es = null;
        }
        if (pollTimer === null && active) {
          fetchJobsFallback();
          pollTimer = window.setInterval(fetchJobsFallback, 2500);
        }
      };
    } catch {
      fetchJobsFallback();
      pollTimer = window.setInterval(fetchJobsFallback, 2500);
    }

    return () => {
      active = false;
      es?.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, []);

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        maxConnectionsPerJob: next.maxConnections,
        maxConcurrentJobs: next.maxConcurrent,
        globalSpeedLimitKbps: next.globalSpeedLimitKbps,
      }),
    }).catch(() => {});
  };

  const runProbeUrl = async (rawTarget: string) => {
    const target = rawTarget.trim();
    if (!target) {
      setProbeError('Paste a video, audio, or image URL first.');
      grabberRef.current?.focus();
      return;
    }
    setProbeError(null);
    setProbing(true);
    setActiveView('downloads');
    try {
      const res = await fetch('/api/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not inspect this URL.');
      }
      setProbeResult(data);
    } catch (err: any) {
      setProbeError(err?.message || 'Unable to inspect this URL.');
      setProbeResult(null);
    } finally {
      setProbing(false);
    }
  };

  const handleProbe = async (e?: React.FormEvent) => {
    e?.preventDefault();
    await runProbeUrl(urlInput);
  };

  // Auto-load & probe links sent from the Browser Extension, Userscript, Bookmarklet, or Mobile Share Sheet
  useEffect(() => {
    if (autoProbedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const paramUrl = params.get('url') || '';
    const paramText = params.get('text') || '';
    const paramMode = params.get('mode');
    const paramQuality = params.get('quality');
    const paramLang = params.get('lang');
    const extractedFromText = paramText.match(/https?:\/\/[^\s]+/i)?.[0] || '';
    const incoming = (paramUrl || extractedFromText).trim();
    if (!incoming || !/^https?:\/\//i.test(incoming)) return;

    autoProbedRef.current = true;
    // Clean URL bar so refreshing does not re-trigger the incoming action
    window.history.replaceState({}, document.title, window.location.pathname);

    if (paramMode === 'dub') {
      setDubUrl(incoming);
      setDubJob(null);
      if (paramLang) setDubLang(paramLang);
      setActiveView('dub');
      return;
    }

    if (paramMode === 'video' || paramMode === 'audio' || paramMode === 'image') {
      setPreferredCategory(paramMode);
    }
    if (paramQuality) {
      setPreferredQuality(paramQuality);
    }
    setUrlInput(incoming);
    setActiveView('downloads');
    void runProbeUrl(incoming);
  }, []);

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const cleaned = text.trim();
      if (cleaned) {
        setUrlInput(cleaned);
        setProbeError(null);
        if (settings.autoFetchOnPaste && /^https?:\/\//i.test(cleaned)) {
          void runProbeUrl(cleaned);
        }
      } else {
        showToast('Clipboard is empty.', 'info');
      }
    } catch {
      grabberRef.current?.focus();
      showToast('Press Ctrl+V / Cmd+V to paste directly into the box.', 'info');
    }
  };

  const handleStartDownload = async (payload: {
    url: string;
    resolvedUrl: string | null;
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
    startImmediately: boolean;
  }) => {
    try {
      const res = await fetch('/api/downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not start download.');
      }
      setProbeResult(null);
      setUrlInput('');
      showToast(
        payload.startImmediately
          ? `Started ${data.job.filename}`
          : `Added ${data.job.filename} to queue`
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to add download.', 'error');
    }
  };

  const handleBatchSubmit = async (
    urls: string[],
    options: {
      category: MediaCategory;
      formatId: QualityPresetId;
      formatLabel: string;
      container: string;
      connections: number;
    }
  ) => {
    let added = 0;
    for (const u of urls) {
      try {
        const res = await fetch('/api/downloads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: u,
            category: options.category,
            formatId: options.formatId,
            formatLabel: options.formatLabel,
            container: options.container,
            connections: options.connections,
            startImmediately: true,
          }),
        });
        if (res.ok) added++;
      } catch {
        // Continue queuing valid entries
      }
    }
    showToast(`Queued ${added} of ${urls.length} link${urls.length === 1 ? '' : 's'}.`);
  };

  const callAction = async (path: string, method: 'POST' | 'DELETE' = 'POST') => {
    try {
      await fetch(path, { method });
    } catch {
      showToast('Action failed. Check server connection.', 'error');
    }
  };

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((job) => {
      if (platformFilter !== 'all' && job.platform !== platformFilter) return false;
      if (queueFilter === 'video' && job.category !== 'video') return false;
      if (queueFilter === 'audio' && job.category !== 'audio') return false;
      if (queueFilter === 'image' && job.category !== 'image') return false;
      if (
        queueFilter === 'active' &&
        job.status !== 'downloading' &&
        job.status !== 'probing' &&
        job.status !== 'merging'
      ) {
        return false;
      }
      if (queueFilter === 'completed' && job.status !== 'completed') return false;
      if (
        queueFilter === 'paused' &&
        job.status !== 'paused' &&
        job.status !== 'queued' &&
        job.status !== 'error'
      ) {
        return false;
      }
      if (q) {
        const hit =
          job.filename.toLowerCase().includes(q) ||
          job.url.toLowerCase().includes(q) ||
          job.platform.toLowerCase().includes(q) ||
          job.formatLabel.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [jobs, queueFilter, platformFilter, search]);

  const stats = useMemo(() => {
    let totalSpeed = 0;
    let activeCount = 0;
    let completedCount = 0;
    let totalBytesDownloaded = 0;
    for (const j of jobs) {
      if (j.status === 'downloading') {
        totalSpeed += j.speedBps;
        activeCount++;
      } else if (j.status === 'probing' || j.status === 'merging') {
        activeCount++;
      }
      if (j.status === 'completed') completedCount++;
      totalBytesDownloaded += j.downloadedBytes;
    }
    return { totalSpeed, activeCount, completedCount, totalBytesDownloaded };
  }, [jobs]);

  const inspectedJob = inspectedJobId ? jobs.find((j) => j.id === inspectedJobId) || null : null;

  const filterLabels: Record<QueueFilter, string> = {
    all: 'All Downloads',
    video: 'Video',
    audio: 'Audio',
    image: 'Images',
    active: 'Active Transfers',
    completed: 'Completed',
    paused: 'Paused & Queue',
  };

  const breadcrumbTitle =
    activeView === 'dub'
      ? 'Listen in Any Language'
      : activeView === 'integration'
      ? 'Browser & Mobile Grabber'
      : activeView === 'converter'
      ? 'Media Converter'
      : activeView === 'settings'
      ? 'Settings'
      : activeView === 'profile'
      ? 'Creator Profile'
      : platformFilter !== 'all'
      ? `${filterLabels[queueFilter]} / ${getPlatformMeta(platformFilter).name}`
      : filterLabels[queueFilter];

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        queueFilter={queueFilter}
        onSelectFilter={setQueueFilter}
        platformFilter={platformFilter}
        onSelectPlatform={setPlatformFilter}
        jobs={jobs}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (Clean 3-Zone Contract) */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#0E131D]/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              {breadcrumbTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setInstallModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </button>
            <button
              type="button"
              onClick={() => setBatchModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <ListPlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Batch URLs</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({
                  ...settings,
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Toggle theme"
              title="Toggle light/dark theme"
            >
              {settings.theme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {activeView === 'downloads' && (
            <>
              {/* Smart Multi-Platform URL Grabber */}
              <section className="space-y-3">
                <form
                  onSubmit={(e) => void handleProbe(e)}
                  className="flex flex-col sm:flex-row items-stretch gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-2"
                >
                  <div className="flex flex-1 items-center gap-2.5 px-2.5 min-w-0">
                    <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
                    <input
                      ref={grabberRef}
                      type="url"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        if (probeError) setProbeError(null);
                      }}
                      onPaste={(e) => {
                        const pasted = e.clipboardData?.getData('text')?.trim() || '';
                        if (settings.autoFetchOnPaste && /^https?:\/\//i.test(pasted)) {
                          e.preventDefault();
                          setUrlInput(pasted);
                          setProbeError(null);
                          void runProbeUrl(pasted);
                        }
                      }}
                      placeholder="Paste YouTube, Instagram, Facebook, Snapchat, TikTok, Reddit, X, LinkedIn, or direct URL…"
                      className="w-full min-w-0 bg-transparent py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboard()}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" />
                      <span className="hidden md:inline">Paste</span>
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={probing}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    {probing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Inspecting…</span>
                      </>
                    ) : (
                      <span>Fetch Media</span>
                    )}
                  </button>
                </form>

                {probeError && (
                  <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/8 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{probeError}</span>
                  </div>
                )}

                {/* Subtle supported platforms + Turbo & Floating Button shortcut */}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                    {PLATFORM_LIST.map((p) => {
                      const meta = getPlatformMeta(p.id);
                      return (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <span className={`${meta.colorClass} opacity-85`}>
                            <PlatformIcon platform={p.id} className="w-3 h-3" />
                          </span>
                          <span>{p.name}</span>
                        </span>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      <Zap className="h-3.5 w-3.5" />
                      Turbo {settings.maxConnections}×
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (urlInput.trim()) setDubUrl(urlInput.trim());
                        setDubJob(null);
                        setActiveView('dub');
                      }}
                      className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
                    >
                      <Languages className="h-3.5 w-3.5" />
                      <span>Listen in Language</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView('integration')}
                      className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap"
                    >
                      <Puzzle className="h-3.5 w-3.5" />
                      <span>Ai-Downloader Button</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* Inline Preview & Format Selector */}
              {probeResult && (
                <ProbePanel
                  probe={probeResult}
                  defaultConnections={settings.maxConnections}
                  ytdlpAvailable={Boolean(capabilities?.ytdlpAvailable)}
                  initialCategory={preferredCategory}
                  initialQuality={preferredQuality}
                  onClose={() => {
                    setProbeResult(null);
                    setPreferredCategory(null);
                    setPreferredQuality(null);
                  }}
                  onOpenDub={(targetUrl) => {
                    setDubUrl(targetUrl);
                    setDubJob(null);
                    setActiveView('dub');
                  }}
                  onStartDownload={handleStartDownload}
                />
              )}

              {/* Compact Transfer Stats Strip (Single row, hairline dividers) */}
              <section className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                <div className="px-5 py-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Live Speed</p>
                  <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                    {formatSpeed(stats.totalSpeed)}
                  </p>
                </div>
                <div className="px-5 py-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Active Jobs</p>
                  <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {stats.activeCount}
                  </p>
                </div>
                <div className="px-5 py-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Completed</p>
                  <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {stats.completedCount}
                  </p>
                </div>
                <div className="px-5 py-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Downloaded</p>
                  <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {stats.totalBytesDownloaded > 0
                      ? formatBytes(stats.totalBytesDownloaded)
                      : '0 B'}
                  </p>
                </div>
              </section>

              {/* IDM Transfer Queue Table */}
              <QueueTable
                jobs={filteredJobs}
                search={search}
                onSearchChange={setSearch}
                onInspect={(job) => setInspectedJobId(job.id)}
                onPause={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}/pause`)}
                onResume={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}/resume`)}
                onRetry={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}/retry`)}
                onDelete={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}`, 'DELETE')}
                onPauseAll={() => void callAction('/api/downloads/actions/pause-all')}
                onResumeAll={() => void callAction('/api/downloads/actions/resume-all')}
                onClearCompleted={() => void callAction('/api/downloads/actions/clear-completed')}
                onFocusGrabber={() => grabberRef.current?.focus()}
                onDubJob={(job) => {
                  setDubJob(job);
                  setDubUrl('');
                  setActiveView('dub');
                }}
              />
            </>
          )}

          {activeView === 'dub' && (
            <DubStudioView
              initialUrl={dubUrl}
              initialLang={dubLang}
              initialJob={dubJob}
              onClearInitial={() => setDubJob(null)}
            />
          )}

          {activeView === 'integration' && <IntegrationView />}

          {activeView === 'converter' && (
            <ConverterView
              ffmpegAvailable={Boolean(capabilities?.ffmpegAvailable)}
              ffmpegVersion={capabilities?.ffmpegVersion ?? null}
              onJobCreated={(job) => {
                setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
                showToast(`Converted ${job.filename}`);
              }}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              settings={settings}
              capabilities={capabilities}
              onUpdateSettings={handleUpdateSettings}
            />
          )}

          {activeView === 'profile' && <ProfileView />}
        </main>
      </div>

      {/* Segment Inspector Modal */}
      {inspectedJob && (
        <InspectorModal
          job={inspectedJob}
          onClose={() => setInspectedJobId(null)}
          onPause={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}/pause`)}
          onResume={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}/resume`)}
          onRetry={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}/retry`)}
          onDelete={(id) => void callAction(`/api/downloads/${encodeURIComponent(id)}`, 'DELETE')}
          onDubJob={(job) => {
            setDubJob(job);
            setDubUrl('');
            setActiveView('dub');
          }}
        />
      )}

      {/* Batch URL Importer Modal */}
      {batchModalOpen && (
        <BatchModal
          defaultConnections={settings.maxConnections}
          onClose={() => setBatchModalOpen(false)}
          onSubmitBatch={handleBatchSubmit}
        />
      )}

      {/* PC & Mobile Install Modal */}
      {installModalOpen && (
        <InstallModal
          onClose={() => setInstallModalOpen(false)}
          onOpenIntegration={() => setActiveView('integration')}
        />
      )}

      {/* Offline Connectivity Indicator */}
      {!isOnline && (
        <div
          role="alert"
          className="fixed bottom-5 left-5 z-50 inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
        >
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline — reconnect to start new downloads.</span>
        </div>
      )}

      {/* Transient Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-lg border px-4 py-2.5 text-sm font-medium shadow-lg animate-subtle-rise ${
            toast.kind === 'error'
              ? 'border-red-500/40 bg-red-600 text-white'
              : 'border-slate-700 bg-slate-900 text-white dark:border-slate-700 dark:bg-slate-800'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
