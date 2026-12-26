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
import { isBackendUnavailable, safeReadJson } from './lib/http';
import { extractMediaClient } from './lib/clientExtractor';
import {
  downloadViaExtension,
  pingSalmanJattExtension,
  probeViaExtension,
} from './lib/extensionBridge';
import {
  COBALT_WEB_URL,
  MIRROR_COPY_TOAST,
  deriveFilenameFromUrl,
  isDirectDownloadUrl,
  isYouTubeUrl,
  openFastHdMirror,
} from './lib/youtubeMirror';
import {
  cancelTurboDownload,
  getTurboBlobUrl,
  hasActiveTurboSession,
  pauseAllTurboDownloads,
  pauseTurboDownload,
  resumeAllTurboDownloads,
  resumeTurboDownload,
  startTurboDownload,
} from './lib/turboDownloader';
import {
  clearCachedBlobUrls,
  revokeCachedBlobUrl,
  saveJobToDevice,
  triggerAnchorDownload,
} from './lib/saveFile';

const SETTINGS_STORAGE_KEY = 'velograb.settings.v1';
const LOCAL_JOBS_STORAGE_KEY = 'salmanjatt.localJobs.v1';

function loadLocalJobs(): DownloadJob[] {
  try {
    const raw = localStorage.getItem(LOCAL_JOBS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Clear expired blob URLs, mark previously active sessions as paused, and scrub obsolete error messages
    return parsed.map((j: DownloadJob) => {
      const staleError =
        typeof j.errorMessage === 'string' &&
        /pc local engine|parallel fetch|cors blocked|stream could not be fetched directly/i.test(j.errorMessage);
      const cleanMirrorUrl =
        typeof j.mirrorUrl === 'string' && /savefrom|cnvmp3/i.test(j.mirrorUrl)
          ? COBALT_WEB_URL
          : j.mirrorUrl;
      return {
        ...j,
        blobUrl: undefined,
        mirrorUrl: cleanMirrorUrl,
        status: j.status === 'downloading' || j.status === 'probing' ? 'paused' : j.status,
        speedBps: 0,
        etaSec: j.status === 'completed' ? 0 : null,
        errorMessage: staleError
          ? 'Use the SJ Salman Jatt Chrome Extension for direct silent YouTube downloads.'
          : j.errorMessage,
      };
    });
  } catch {
    return [];
  }
}

function saveLocalJobs(list: DownloadJob[]): void {
  try {
    const sanitized = list.slice(0, 50).map(({ blobUrl: _blob, ...rest }) => rest);
    localStorage.setItem(LOCAL_JOBS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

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
  const [localJobs, setLocalJobs] = useState<DownloadJob[]>(() => loadLocalJobs());
  const [backendAvailable, setBackendAvailable] = useState<boolean>(true);
  const [search, setSearch] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [preferredCategory, setPreferredCategory] = useState<MediaCategory | null>(null);
  const [preferredQuality, setPreferredQuality] = useState<string | null>(null);

  const [inspectedJobId, setInspectedJobId] = useState<string | null>(null);
  const [savingJobId, setSavingJobId] = useState<string | null>(null);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [dubUrl, setDubUrl] = useState('');
  const [dubLang, setDubLang] = useState('en-US');
  const [dubJob, setDubJob] = useState<DownloadJob | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: 'info' | 'error' } | null>(null);

  const grabberRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const autoProbedRef = useRef(false);
  const autostartRef = useRef<{ category: MediaCategory | null; quality: string | null } | null>(null);
  const initializedServerJobsRef = useRef(false);
  const autoSavedJobIdsRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    saveLocalJobs(localJobs);
  }, [localJobs]);

  // Fetch server engine capabilities on boot
  useEffect(() => {
    fetch('/api/system')
      .then(async (r) => {
        const parsed = await safeReadJson<SystemCapabilities>(r);
        if (isBackendUnavailable(parsed)) {
          setBackendAvailable(false);
          return null;
        }
        setBackendAvailable(true);
        return r.ok && parsed.isJson ? parsed.data : null;
      })
      .then((data: SystemCapabilities | null) => {
        if (data) setCapabilities(data);
      })
      .catch(() => {
        setBackendAvailable(false);
      });
  }, []);

  const [extensionReady, setExtensionReady] = useState(false);

  useEffect(() => {
    let active = true;
    void pingSalmanJattExtension().then((ok) => {
      if (active && ok) setExtensionReady(true);
    });
    const onMsg = (event: MessageEvent) => {
      if (event.source === window && event.origin === window.location.origin && event.data?.source === 'salman-jatt-ext' && event.data?.type === 'READY') {
        setExtensionReady(true);
      }
    };
    window.addEventListener('message', onMsg);
    return () => {
      active = false;
      window.removeEventListener('message', onMsg);
    };
  }, []);

  // Live SSE updates for download queue (skipped when running on static hosting)
  useEffect(() => {
    if (!backendAvailable) return;
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let sseErrors = 0;
    let active = true;

    const fetchJobsFallback = () => {
      fetch('/api/downloads')
        .then(async (r) => {
          const parsed = await safeReadJson<{ jobs?: DownloadJob[] }>(r);
          if (isBackendUnavailable(parsed)) {
            if (active) setBackendAvailable(false);
            return null;
          }
          return r.ok && parsed.isJson ? parsed.data : null;
        })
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
  }, [backendAvailable]);

  const handleSaveJob = async (job: DownloadJob) => {
    if (savingJobId) return;
    setSavingJobId(job.id);
    try {
      await saveJobToDevice(job, {
        blobUrlOverride: getTurboBlobUrl(job.id),
        backendAvailable,
      });
      showToast(`Saved to Downloads: ${job.filename}`);
    } catch (err: any) {
      showToast(
        err?.message || 'Could not save file directly. Reload the SJ Salman Jatt extension for direct YouTube downloads.',
        'error'
      );
    } finally {
      setSavingJobId(null);
    }
  };

  // Automatically save server-managed downloads to PC Downloads folder as soon as they finish
  useEffect(() => {
    if (jobs.length === 0) return;
    if (!initializedServerJobsRef.current) {
      initializedServerJobsRef.current = true;
      const now = Date.now();
      for (const j of jobs) {
        if (j.status === 'completed' && (!j.completedAt || now - j.completedAt > 8000)) {
          autoSavedJobIdsRef.current.add(j.id);
        }
        if (j.status === 'error') {
          autoSavedJobIdsRef.current.add(`mirror:${j.id}`);
        }
      }
    }

    for (const j of jobs) {
      if (
        j.status === 'completed' &&
        j.hasOutputFile &&
        !autoSavedJobIdsRef.current.has(j.id)
      ) {
        autoSavedJobIdsRef.current.add(j.id);
        void saveJobToDevice(j, { backendAvailable })
          .then(() => {
            showToast(`Saved to Downloads: ${j.filename}`);
          })
          .catch(() => {
            showToast(`Click the green download icon to save ${j.filename}`, 'error');
          });
      }
    }
  }, [jobs, backendAvailable]);

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    if (!backendAvailable) return;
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

  const runProbeUrl = async (rawTarget: string, preservePrefs = false) => {
    const target = rawTarget.trim();
    if (!target) {
      setProbeError('Paste a video, audio, or image URL first.');
      grabberRef.current?.focus();
      return;
    }
    if (!preservePrefs) {
      setPreferredCategory(null);
      setPreferredQuality(null);
    }
    setProbeError(null);
    setProbing(true);
    setActiveView('downloads');
    try {
      let resolvedProbe: ProbeResult | null = null;
      // 1) Try the SJ Salman Jatt Chrome Extension bridge FIRST (uses user's own residential IP inside Chrome)
      if (isYouTubeUrl(target) || extensionReady) {
        try {
          const extProbe = await probeViaExtension(target);
          if (extProbe && extProbe.canDownloadDirectly) {
            setExtensionReady(true);
            resolvedProbe = extProbe;
          }
        } catch {
          // Continue to server & client extractors
        }
      }
      // 2) Try built-in server /api/extract (Piped / Invidious / Cobalt / TikWM / FxTwitter / Reddit)
      if (!resolvedProbe && backendAvailable) {
        try {
          const res = await fetch('/api/extract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: target,
              cobaltUrl: settings.customCobaltUrl?.trim() || undefined,
            }),
          });
          const parsed = await safeReadJson<ProbeResult & { error?: string }>(res);
          if (parsed.isJson && parsed.data) {
            if (!res.ok) {
              throw new Error(parsed.data.error || 'Could not inspect this URL.');
            }
            resolvedProbe = parsed.data;
          } else if (isBackendUnavailable(parsed)) {
            setBackendAvailable(false);
          }
        } catch (err: any) {
          // Only surface explicit backend validation errors (not empty/network/SPA fallback errors)
          if (
            err instanceof Error &&
            /please enter|valid http|only http|private|local|blocked/i.test(err.message)
          ) {
            throw err;
          }
        }
      }

      // Try client-side extraction from the user's own browser IP if backend failed OR only returned metadata
      if (!resolvedProbe || !resolvedProbe.canDownloadDirectly) {
        try {
          const clientProbe = await extractMediaClient(target, settings.customCobaltUrl);
          if (!resolvedProbe || clientProbe.canDownloadDirectly) {
            resolvedProbe = clientProbe;
          }
        } catch (clientErr) {
          if (!resolvedProbe) throw clientErr;
        }
      }
      if (resolvedProbe && isYouTubeUrl(resolvedProbe.url, resolvedProbe.platform) && resolvedProbe.category === 'image') {
        resolvedProbe = {
          ...resolvedProbe,
          category: 'video',
          suggestedFilename: `${resolvedProbe.title.replace(/\.[a-z0-9]{2,5}$/i, '')}.mp4`,
        };
      }
      setProbeResult(resolvedProbe);

      // True 1-click IDM autostart when launched from the SJ Salman Jatt extension/userscript
      const autoReq = autostartRef.current;
      autostartRef.current = null;
      if (autoReq && resolvedProbe) {
        const wantedCat = autoReq.category || resolvedProbe.category;
        const wantedQuality = autoReq.quality;
        const pool = resolvedProbe.formats.filter((f) => Boolean(f.sourceUrl));
        const pick =
          (wantedQuality ? pool.find((f) => f.id === wantedQuality && f.directMatch) : undefined) ||
          (wantedQuality ? pool.find((f) => f.id === wantedQuality) : undefined) ||
          pool.find((f) => f.category === wantedCat && f.directMatch) ||
          pool.find((f) => f.category === wantedCat) ||
          pool.find((f) => f.directMatch);
        const directUrl = pick?.sourceUrl || (resolvedProbe.isDirectMedia ? resolvedProbe.url : null);
        if (directUrl && pick) {
          await handleStartDownload({
            url: resolvedProbe.url,
            resolvedUrl: directUrl,
            audioUrl: pick.audioUrl || null,
            title: resolvedProbe.title,
            filename: `${resolvedProbe.title.replace(/\.[a-z0-9]{2,5}$/i, '')}.${pick.container}`,
            platform: resolvedProbe.platform,
            category: pick.category,
            formatId: pick.id,
            formatLabel: pick.shortLabel,
            container: pick.container,
            thumbnailUrl: resolvedProbe.thumbnailUrl,
            sizeBytes: pick.sizeBytes ?? resolvedProbe.contentLength,
            connections: settings.maxConnections,
            ytdlpFormat: pick.ytdlpFormat,
            directMatch: Boolean(pick.directMatch),
            startImmediately: true,
          });
        } else if (resolvedProbe.platform === 'youtube') {
          showToast(
            'Install or reload the SJ Salman Jatt Chrome Extension for direct 1-click YouTube downloads.',
            'info'
          );
        } else {
          showToast(`Loaded ${resolvedProbe.platformName} details. Select an available format.`, 'info');
        }
      }
    } catch (err: any) {
      autostartRef.current = null;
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
    const paramAutostart = params.get('autostart') === '1';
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

    const incomingIsYouTube = isYouTubeUrl(incoming);
    const validMode: MediaCategory | null =
      paramMode === 'video' || paramMode === 'audio' || paramMode === 'image' || paramMode === 'file'
        ? incomingIsYouTube && paramMode === 'image' && !paramAutostart
          ? 'video'
          : paramMode
        : incomingIsYouTube
        ? 'video'
        : null;
    if (validMode) {
      setPreferredCategory(validMode);
    } else {
      setPreferredCategory(null);
    }
    const cleanQuality =
      incomingIsYouTube && paramQuality?.startsWith('image_') && !paramAutostart
        ? null
        : paramQuality || null;
    setPreferredQuality(cleanQuality);
    if (paramAutostart) {
      autostartRef.current = { category: validMode, quality: cleanQuality };
    }
    setUrlInput(incoming);
    setActiveView('downloads');
    void runProbeUrl(incoming, true);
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
  }) => {
    // Requirement 3: Direct .mp4/.mp3/.pdf/.zip or Internet Archive (archive.org) links
    // trigger an instant <a download> straight to Downloads without opening any external tab.
    const directCandidate = payload.resolvedUrl || payload.url;
    if (
      payload.startImmediately &&
      !isYouTubeUrl(directCandidate) &&
      isDirectDownloadUrl(directCandidate)
    ) {
      const outName = payload.filename || deriveFilenameFromUrl(directCandidate, 'download.mp4');
      triggerAnchorDownload(directCandidate, outName);
      const now = Date.now();
      const id = `direct-${now}-${Math.random().toString(36).slice(2, 8)}`;
      const directJob: DownloadJob = {
        id,
        url: payload.url,
        resolvedUrl: directCandidate,
        audioUrl: null,
        filename: outName,
        title: payload.title || outName,
        platform: payload.platform,
        category: payload.category,
        formatId: payload.formatId,
        formatLabel: payload.formatLabel,
        container: payload.container,
        thumbnailUrl: payload.thumbnailUrl,
        status: 'completed',
        totalBytes: payload.sizeBytes || 0,
        downloadedBytes: payload.sizeBytes || 0,
        progress: 100,
        speedBps: 0,
        etaSec: 0,
        connections: 1,
        resumable: true,
        segments: [],
        speedHistory: [],
        createdAt: now,
        updatedAt: now,
        completedAt: now,
        errorMessage: null,
        engine: 'direct-http',
        hasOutputFile: true,
        localOnly: true,
        openedInMirror: false,
      };
      autoSavedJobIdsRef.current.add(id);
      setLocalJobs((prev) => [directJob, ...prev]);
      setProbeResult(null);
      setPreferredCategory(null);
      setPreferredQuality(null);
      setUrlInput('');
      showToast(`Downloading directly to Downloads: ${outName}`);
      return;
    }

    const isYouTubeMedia =
      isYouTubeUrl(payload.url, payload.platform) &&
      (payload.category === 'video' || payload.category === 'audio');
    const isHighResUnmatchedYouTube =
      isYouTubeMedia &&
      !capabilities?.ytdlpAvailable &&
      !payload.directMatch &&
      (payload.formatId === '2160p' || payload.formatId === '1440p' || payload.formatId === '1080p');

    // When the SJ Salman Jatt Chrome Extension is installed, run direct silent download
    // (including FFmpeg HD video+audio merge) straight into PC Downloads — zero extra websites!
    if (isYouTubeMedia && payload.resolvedUrl && extensionReady) {
      const now = Date.now();
      const id = `local-${now}-${Math.random().toString(36).slice(2, 8)}`;
      const extJob: DownloadJob = {
        id,
        url: payload.url,
        resolvedUrl: payload.resolvedUrl,
        audioUrl: payload.audioUrl || null,
        filename: payload.filename,
        title: payload.title,
        platform: payload.platform,
        category: payload.category,
        formatId: payload.formatId,
        formatLabel: payload.formatLabel,
        container: payload.container,
        thumbnailUrl: payload.thumbnailUrl,
        status: 'downloading',
        totalBytes: payload.sizeBytes || 0,
        downloadedBytes: 0,
        progress: 25,
        speedBps: 0,
        etaSec: null,
        connections: 1,
        resumable: false,
        segments: [],
        speedHistory: [],
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        errorMessage: null,
        engine: 'direct-http',
        hasOutputFile: false,
        localOnly: true,
      };
      setLocalJobs((prev) => [extJob, ...prev]);
      setProbeResult(null);
      setPreferredCategory(null);
      setPreferredQuality(null);
      setUrlInput('');
      showToast(`Downloading directly via Salman Jatt Extension: ${payload.filename}`);
      const extRes = await downloadViaExtension({
        url: payload.resolvedUrl,
        audioUrl: payload.audioUrl || null,
        title: payload.title,
        category: payload.category,
        container: payload.container,
        formatId: payload.formatId,
        needsMux: Boolean(
          (payload.category === 'video' && payload.audioUrl) ||
            (payload.category === 'audio' && payload.container === 'mp3')
        ),
      });
      if (extRes && extRes.ok) {
        autoSavedJobIdsRef.current.add(id);
        setLocalJobs((prev) =>
          prev.map((j) =>
            j.id === id
              ? {
                  ...j,
                  status: 'completed',
                  progress: 100,
                  completedAt: Date.now(),
                  updatedAt: Date.now(),
                  errorMessage: null,
                }
              : j
          )
        );
        showToast(`Saved directly to Downloads: ${payload.filename}`);
        return;
      }
      const mirrorUrl = openFastHdMirror(payload.url);
      setLocalJobs((prev) =>
        prev.map((j) =>
          j.id === id
            ? {
                ...j,
                status: 'completed',
                progress: 100,
                completedAt: Date.now(),
                updatedAt: Date.now(),
                errorMessage: null,
                openedInMirror: true,
                mirrorUrl,
              }
            : j
        )
      );
      showToast(MIRROR_COPY_TOAST, 'info');
      return;
    }

    if (isYouTubeMedia && (!payload.resolvedUrl || isHighResUnmatchedYouTube)) {
      const now = Date.now();
      const id = `mirror-${now}-${Math.random().toString(36).slice(2, 8)}`;
      const mirrorUrl = openFastHdMirror(payload.url);
      const mirrorJob: DownloadJob = {
        id,
        url: payload.url,
        resolvedUrl: null,
        audioUrl: null,
        filename: payload.filename,
        title: payload.title,
        platform: payload.platform,
        category: payload.category,
        formatId: payload.formatId,
        formatLabel: payload.formatLabel,
        container: payload.container,
        thumbnailUrl: payload.thumbnailUrl,
        status: 'completed',
        totalBytes: payload.sizeBytes || 0,
        downloadedBytes: payload.sizeBytes || 0,
        progress: 100,
        speedBps: 0,
        etaSec: 0,
        connections: 1,
        resumable: false,
        segments: [],
        speedHistory: [],
        createdAt: now,
        updatedAt: now,
        completedAt: now,
        errorMessage: null,
        engine: 'direct-http',
        hasOutputFile: false,
        localOnly: true,
        openedInMirror: true,
        mirrorUrl,
      };
      autoSavedJobIdsRef.current.add(id);
      setLocalJobs((prev) => [mirrorJob, ...prev]);
      setProbeResult(null);
      setPreferredCategory(null);
      setPreferredQuality(null);
      setUrlInput('');
      showToast(MIRROR_COPY_TOAST, 'info');
      return;
    }

    const createLocalJob = () => {
      const now = Date.now();
      const id = `local-${now}-${Math.random().toString(36).slice(2, 8)}`;
      const hasUrl = Boolean(payload.resolvedUrl);
      const localJob: DownloadJob = {
        id,
        url: payload.url,
        resolvedUrl: payload.resolvedUrl,
        audioUrl: payload.audioUrl || null,
        filename: payload.filename,
        title: payload.title,
        platform: payload.platform,
        category: payload.category,
        formatId: payload.formatId,
        formatLabel: payload.formatLabel,
        container: payload.container,
        thumbnailUrl: payload.thumbnailUrl,
        status: !hasUrl ? 'error' : payload.startImmediately ? 'probing' : 'paused',
        totalBytes: payload.sizeBytes || 0,
        downloadedBytes: 0,
        progress: 0,
        speedBps: 0,
        etaSec: null,
        connections: Math.min(16, Math.max(1, payload.connections || settings.maxConnections)),
        resumable: hasUrl,
        segments: [],
        speedHistory: [],
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        errorMessage: hasUrl
          ? null
          : 'Could not extract a direct stream link. Try another link or quality.',
        engine: 'direct-http',
        hasOutputFile: false,
        localOnly: true,
      };
      setLocalJobs((prev) => [localJob, ...prev]);
      setProbeResult(null);
      setPreferredCategory(null);
      setPreferredQuality(null);
      setUrlInput('');
      if (hasUrl && payload.startImmediately) {
        startTurboDownload(
          localJob,
          (updated) => {
            if (
              updated.status === 'error' &&
              isYouTubeMedia &&
              !autoSavedJobIdsRef.current.has(`mirror:${updated.id}`)
            ) {
              autoSavedJobIdsRef.current.add(`mirror:${updated.id}`);
              const mirrorUrl = openFastHdMirror(updated.url);
              setLocalJobs((prev) =>
                prev.map((j) =>
                  j.id === updated.id
                    ? {
                        ...updated,
                        status: 'completed',
                        progress: 100,
                        speedBps: 0,
                        etaSec: 0,
                        completedAt: Date.now(),
                        updatedAt: Date.now(),
                        errorMessage: null,
                        openedInMirror: true,
                        mirrorUrl,
                      }
                    : j
                )
              );
              showToast(MIRROR_COPY_TOAST, 'info');
              return;
            }
            setLocalJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
            if (
              updated.status === 'completed' &&
              !autoSavedJobIdsRef.current.has(updated.id)
            ) {
              autoSavedJobIdsRef.current.add(updated.id);
              showToast(`Saved to Downloads: ${updated.filename}`);
            } else if (
              updated.status === 'error' &&
              updated.errorMessage &&
              !autoSavedJobIdsRef.current.has(`err:${updated.id}`)
            ) {
              autoSavedJobIdsRef.current.add(`err:${updated.id}`);
              showToast(updated.errorMessage, 'error');
            }
          },
          backendAvailable
        );
        showToast(`Starting Turbo download: ${payload.filename}`);
      } else if (hasUrl) {
        showToast(`Added ${payload.filename} to queue`);
      } else {
        showToast(localJob.errorMessage || 'Could not start download.', 'error');
      }
    };

    if (!backendAvailable) {
      createLocalJob();
      return;
    }

    try {
      const res = await fetch('/api/downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const parsed = await safeReadJson<{ job?: DownloadJob; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        setBackendAvailable(false);
        createLocalJob();
        return;
      }
      if (!parsed.isJson || !res.ok || !parsed.data?.job) {
        if (isYouTubeMedia) {
          const mirrorUrl = openFastHdMirror(payload.url);
          const now = Date.now();
          const id = `mirror-${now}-${Math.random().toString(36).slice(2, 8)}`;
          setLocalJobs((prev) => [
            {
              id,
              url: payload.url,
              resolvedUrl: null,
              audioUrl: null,
              filename: payload.filename,
              title: payload.title,
              platform: payload.platform,
              category: payload.category,
              formatId: payload.formatId,
              formatLabel: payload.formatLabel,
              container: payload.container,
              thumbnailUrl: payload.thumbnailUrl,
              status: 'completed',
              totalBytes: payload.sizeBytes || 0,
              downloadedBytes: payload.sizeBytes || 0,
              progress: 100,
              speedBps: 0,
              etaSec: 0,
              connections: 1,
              resumable: false,
              segments: [],
              speedHistory: [],
              createdAt: now,
              updatedAt: now,
              completedAt: now,
              errorMessage: null,
              engine: 'direct-http',
              hasOutputFile: false,
              localOnly: true,
              openedInMirror: true,
              mirrorUrl,
            },
            ...prev,
          ]);
          showToast(MIRROR_COPY_TOAST, 'info');
          return;
        }
        throw new Error(parsed.data?.error || 'Could not start download.');
      }
      setProbeResult(null);
      setPreferredCategory(null);
      setPreferredQuality(null);
      setUrlInput('');
      showToast(
        payload.startImmediately
          ? `Started ${parsed.data.job.filename}`
          : `Added ${parsed.data.job.filename} to queue`
      );
    } catch (err: any) {
      if (isYouTubeMedia) {
        openFastHdMirror(payload.url, 'cobalt');
        showToast(MIRROR_COPY_TOAST, 'info');
      } else {
        showToast(err?.message || 'Failed to add download.', 'error');
      }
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
        if (backendAvailable) {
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
          const parsed = await safeReadJson(res);
          if (parsed.isJson && res.ok) {
            added++;
            continue;
          }
          if (isBackendUnavailable(parsed)) {
            setBackendAvailable(false);
          } else {
            continue;
          }
        }
        const probed = await extractMediaClient(u, settings.customCobaltUrl);
        if (!probed) continue;
        const matchFmt =
          probed.formats.find((f) => f.id === options.formatId && f.sourceUrl) ||
          probed.formats.find((f) => f.category === options.category && f.directMatch) ||
          probed.formats.find((f) => f.category === options.category && f.sourceUrl) ||
          probed.formats.find((f) => f.sourceUrl);
        const resolvedUrl = matchFmt?.sourceUrl || (probed.isDirectMedia ? probed.url : null);
        const now = Date.now();
        const localJob: DownloadJob = {
          id: `local-${now}-${Math.random().toString(36).slice(2, 8)}`,
          url: u,
          resolvedUrl,
          filename: `${probed.title}.${matchFmt?.container || options.container}`,
          title: probed.title,
          platform: probed.platform,
          category: matchFmt?.category || options.category,
          formatId: matchFmt?.id || options.formatId,
          formatLabel: matchFmt?.shortLabel || options.formatLabel,
          container: matchFmt?.container || options.container,
          thumbnailUrl: probed.thumbnailUrl,
          status: resolvedUrl ? 'probing' : 'error',
          totalBytes: matchFmt?.sizeBytes || probed.contentLength || 0,
          downloadedBytes: 0,
          progress: 0,
          speedBps: 0,
          etaSec: null,
          connections: Math.min(16, Math.max(1, options.connections || settings.maxConnections)),
          resumable: Boolean(resolvedUrl),
          segments: [],
          speedHistory: [],
          createdAt: now,
          updatedAt: now,
          completedAt: null,
          errorMessage: resolvedUrl ? null : 'Could not extract a direct stream link.',
          engine: 'direct-http',
          hasOutputFile: false,
          localOnly: true,
        };
        setLocalJobs((prev) => [localJob, ...prev]);
        if (resolvedUrl) {
          added++;
          startTurboDownload(
            localJob,
            (updated) => {
              setLocalJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
              if (
                updated.status === 'completed' &&
                !autoSavedJobIdsRef.current.has(updated.id)
              ) {
                autoSavedJobIdsRef.current.add(updated.id);
                showToast(`Saved to Downloads: ${updated.filename}`);
              }
            },
            backendAvailable
          );
        }
      } catch {
        // Continue queuing valid entries
      }
    }
    showToast(`Queued ${added} of ${urls.length} link${urls.length === 1 ? '' : 's'}.`);
  };

  const callAction = async (path: string, method: 'POST' | 'DELETE' = 'POST') => {
    if (path.includes('local-')) {
      const parts = path.split('/').filter(Boolean);
      if (method === 'DELETE') {
        const id = decodeURIComponent(parts[parts.length - 1] || '');
        cancelTurboDownload(id);
        revokeCachedBlobUrl(id);
        setLocalJobs((prev) => prev.filter((j) => j.id !== id));
        return;
      }
      const action = parts[parts.length - 1];
      const id = decodeURIComponent(parts[parts.length - 2] || '');
      if (action === 'pause') {
        if (!pauseTurboDownload(id)) {
          setLocalJobs((prev) =>
            prev.map((j) => (j.id === id ? { ...j, status: 'paused', speedBps: 0, etaSec: null } : j))
          );
        }
        return;
      }
      if (action === 'resume' || action === 'retry') {
        if (hasActiveTurboSession(id)) {
          resumeTurboDownload(id);
        } else {
          const target = localJobs.find((j) => j.id === id);
          if (target && (target.resolvedUrl || target.url)) {
            startTurboDownload(
              { ...target, status: 'probing', errorMessage: null },
              (updated) => {
                setLocalJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
              },
              backendAvailable
            );
          }
        }
        return;
      }
      return;
    }
    if (path.endsWith('/pause-all')) {
      pauseAllTurboDownloads();
      if (!backendAvailable) return;
    }
    if (path.endsWith('/resume-all')) {
      resumeAllTurboDownloads();
      if (!backendAvailable) return;
    }
    if (path.endsWith('/clear-completed')) {
      setLocalJobs((prev) => {
        const doneIds = prev.filter((j) => j.status === 'completed').map((j) => j.id);
        doneIds.forEach((id) => cancelTurboDownload(id));
        clearCachedBlobUrls(doneIds);
        return prev.filter((j) => j.status !== 'completed');
      });
      if (!backendAvailable) return;
    }
    if (method === 'DELETE') {
      const parts = path.split('/').filter(Boolean);
      const id = decodeURIComponent(parts[parts.length - 1] || '');
      revokeCachedBlobUrl(id);
    }
    if (!backendAvailable) return;
    try {
      const res = await fetch(path, { method });
      const parsed = await safeReadJson(res);
      if (isBackendUnavailable(parsed)) {
        setBackendAvailable(false);
      }
    } catch {
      showToast('Action failed. Check server connection.', 'error');
    }
  };

  const allJobs = useMemo(() => {
    const merged = [...localJobs, ...jobs];
    merged.sort((a, b) => b.createdAt - a.createdAt);
    return merged;
  }, [jobs, localJobs]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allJobs.filter((job) => {
      if (platformFilter !== 'all' && job.platform !== platformFilter) return false;
      if (queueFilter === 'video' && job.category !== 'video') return false;
      if (queueFilter === 'audio' && job.category !== 'audio') return false;
      if (queueFilter === 'image' && job.category !== 'image') return false;
      if (queueFilter === 'file' && job.category !== 'file') return false;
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
  }, [allJobs, queueFilter, platformFilter, search]);

  const stats = useMemo(() => {
    let totalSpeed = 0;
    let activeCount = 0;
    let completedCount = 0;
    let totalBytesDownloaded = 0;
    for (const j of allJobs) {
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
  }, [allJobs]);

  const inspectedJob = inspectedJobId ? allJobs.find((j) => j.id === inspectedJobId) || null : null;

  const filterLabels: Record<QueueFilter, string> = {
    all: 'All Downloads',
    video: 'Video',
    audio: 'Audio',
    image: 'Images',
    file: 'Files & Apps',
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
        jobs={allJobs}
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
                      placeholder="Paste YouTube, TikTok, Instagram, or any direct .exe, .apk, .zip, .rar, .iso, .mp4, .pdf link…"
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
                      <span>Salman Jatt Button</span>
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
                  onOpenSettings={() => setActiveView('settings')}
                  onNotify={showToast}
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
                onSave={(job) => void handleSaveJob(job)}
                savingJobId={savingJobId}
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
          onSave={(job) => void handleSaveJob(job)}
          saving={savingJobId === inspectedJob.id}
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
