import { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Play,
  RefreshCw,
  Server,
  Share2,
  Smartphone,
  Terminal,
  Zap,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  downloadExtensionZip,
  downloadPcSetupZip,
  downloadUserscript,
} from '../lib/extensionBuilder';
import {
  PC_ENGINE_URL,
  downloadPcServerPy,
  downloadPcStartBat,
  type PcEngineStatus,
} from '../lib/pcEngine';

interface IntegrationViewProps {
  pcEngineStatus?: PcEngineStatus;
  checkingPcEngine?: boolean;
  onRecheckPcEngine?: () => void;
}

export function IntegrationView({
  pcEngineStatus,
  checkingPcEngine = false,
  onRecheckPcEngine,
}: IntegrationViewProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [previewMenuOpen, setPreviewMenuOpen] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const origin = useMemo(() => {
    if (typeof window === 'undefined') return 'http://localhost:3000';
    return window.location.origin;
  }, []);

  const handleDownload = async (key: 'pc' | 'ext' | 'user') => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      if (key === 'pc') {
        await downloadPcSetupZip(origin);
      } else if (key === 'ext') {
        await downloadExtensionZip(origin);
      } else {
        downloadUserscript(origin);
      }
    } finally {
      setBusyKey(null);
    }
  };

  const bookmarkletCode = useMemo(() => {
    const safeOrigin = JSON.stringify(origin);
    return `javascript:(function(){window.open(${safeOrigin}+'/?url='+encodeURIComponent(location.href)+'&auto=1','_blank','noopener');})();`;
  }, [origin]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in some embedded frames
    }
  };

  return (
    <div className="space-y-6 animate-subtle-rise max-w-5xl">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Connect Salman Jatt Like IDM
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Show the floating <strong className="font-medium text-slate-700 dark:text-slate-200">Salman Jatt</strong> bar on top of playing YouTube songs, movies, and videos across Instagram, Facebook, Snapchat, TikTok, Reddit, X, and LinkedIn on PC and mobile.
        </p>
      </div>

      {/* Interactive Live Preview of the Floating YouTube Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="relative h-72 sm:h-80 bg-gradient-to-br from-slate-900 via-slate-800 to-[#0B0F17] flex items-center justify-center">
          <div className="flex flex-col items-center gap-2 text-slate-400 pr-24 sm:pr-0">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white">
              <Play className="h-5 w-5 ml-0.5" />
            </span>
            <span className="text-xs text-slate-300 text-center px-4">
              Click the floating button to preview how it works on YouTube
            </span>
          </div>

          {/* Interactive preview of the floating overlay injected by extension/userscript */}
          <div className="absolute top-3 right-3 flex flex-col items-end">
            <button
              type="button"
              onClick={() => setPreviewMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-400/70 bg-[#0B0F17]/95 px-3 py-2 text-xs font-semibold text-white shadow-lg hover:bg-blue-600 transition-colors"
            >
              <span className="flex h-4 w-4 items-center justify-center rounded bg-blue-600 text-[9px] font-bold text-white leading-none">
                SJ
              </span>
              <span>Salman Jatt</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </button>

            {previewMenuOpen && (
              <div className="mt-1.5 w-56 rounded-xl border border-slate-700/90 bg-slate-900/95 p-1.5 shadow-2xl backdrop-blur-md">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Download from this video
                </div>
                {[
                  { label: 'Movie / Video 4K', meta: '2160p MP4' },
                  { label: 'Full HD Video', meta: '1080p MP4' },
                  { label: 'HD Video', meta: '720p MP4' },
                  { label: 'Song / Audio MP3', meta: '320 kbps' },
                  { label: 'Cover Thumbnail', meta: 'Image' },
                  { label: 'Listen in English', meta: 'Dub Audio' },
                  { label: 'Listen in Any Language', meta: '18+ Langs' },
                ].map((opt) => (
                  <div
                    key={opt.label}
                    className="flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs text-slate-100 hover:bg-blue-600/80 transition-colors cursor-default"
                  >
                    <span className="font-medium">{opt.label}</span>
                    <span className="font-mono text-[10px] text-blue-300">{opt.meta}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="absolute bottom-3 left-4 right-4 flex items-center gap-3 text-[11px] font-mono text-slate-300/90">
            <span>1:24</span>
            <div className="h-1 flex-1 rounded-full bg-white/20 overflow-hidden">
              <div className="h-full w-2/5 rounded-full bg-red-500" />
            </div>
            <span>4K</span>
          </div>
        </div>
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
              <Zap className="h-3.5 w-3.5 text-blue-500" />
              Clicking any option opens Salman Jatt with that quality or translated audio language selected
            </span>
          </div>
          <button
            type="button"
            disabled={busyKey === 'pc'}
            onClick={() => void handleDownload('pc')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {busyKey === 'pc' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{busyKey === 'pc' ? 'Building ZIP…' : 'Download PC Setup (.zip)'}</span>
          </button>
        </div>
      </section>

      {/* 1-Click PC Local Engine (yt-dlp) Setup Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-600/12 text-emerald-600 dark:text-emerald-400">
              <Server className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                PC Local Engine (yt-dlp)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Runs on <span className="font-mono text-slate-700 dark:text-slate-300">{PC_ENGINE_URL}</span> · Flask + flask-cors + yt-dlp + imageio-ffmpeg · Up to 4K MP4 &amp; 320kbps MP3
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pcEngineStatus?.online ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>
                  PC Engine Connected
                  {pcEngineStatus.ytdlpVersion ? ` · yt-dlp ${pcEngineStatus.ytdlpVersion}` : ''}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className="h-2 w-2 rounded-full bg-slate-400 dark:bg-slate-500" />
                <span>Not running yet</span>
              </span>
            )}
            {onRecheckPcEngine && (
              <button
                type="button"
                disabled={checkingPcEngine}
                onClick={onRecheckPcEngine}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E131D] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingPcEngine ? 'animate-spin' : ''}`} />
                <span>{checkingPcEngine ? 'Checking…' : 'Re-check'}</span>
              </button>
            )}
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Unlock full-speed direct extraction and streaming on your own PC for YouTube, Facebook, Instagram, TikTok, Reddit, X, Snapchat, and LinkedIn. Salman Jatt automatically checks <span className="font-mono text-xs text-slate-800 dark:text-slate-200">{PC_ENGINE_URL}</span> first whenever this local server is running.
        </p>

        <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside">
          <li>Download both <span className="font-mono text-slate-800 dark:text-slate-200">server.py</span> and <span className="font-mono text-slate-800 dark:text-slate-200">start-salman-jatt-pc.bat</span> into the same folder.</li>
          <li>Double-click <span className="font-mono text-slate-800 dark:text-slate-200">start-salman-jatt-pc.bat</span> to install <span className="font-mono">yt-dlp</span>, <span className="font-mono">flask</span>, <span className="font-mono">flask-cors</span>, and <span className="font-mono">imageio-ffmpeg</span> and launch the engine automatically.</li>
          <li>Keep the terminal window open — the green <strong>PC Engine Connected</strong> badge will light up automatically.</li>
        </ol>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => downloadPcServerPy()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Download server.py</span>
          </button>
          <button
            type="button"
            onClick={() => downloadPcStartBat()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
          >
            <Terminal className="h-4 w-4" />
            <span>Download start-salman-jatt-pc.bat</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Automatic FFmpeg included: <span className="font-mono">imageio-ffmpeg</span> is installed by the launcher so 1080p Full HD, 4K MP4 merging, and 320kbps MP3 work with zero manual setup. If FFmpeg is unavailable, it automatically falls back to the best single-file stream (<span className="font-mono">best[height&lt;=...]/best</span>).
        </p>
      </section>

      {/* Integration Options Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600/12 text-blue-600 dark:text-blue-400">
              <Globe className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                PC Browser Extension
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Chrome · Edge · Brave · Opera · Manifest V3
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Adds the floating <strong>Salman Jatt</strong> button right on top of YouTube songs &amp; movies, auto-intercepts clickable <code>.exe</code>, <code>.apk</code>, <code>.zip</code>, <code>.rar</code>, <code>.iso</code>, <code>.dmg</code>, and <code>.pdf</code> downloads, and adds right-click <strong>Download with Salman Jatt</strong> menu items.
          </p>

          <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside">
            <li>Download and unzip <span className="font-mono text-slate-800 dark:text-slate-200">salman-jatt-extension.zip</span>.</li>
            <li>Open <span className="font-mono text-slate-800 dark:text-slate-200">chrome://extensions</span> (or <span className="font-mono text-slate-800 dark:text-slate-200">edge://extensions</span>).</li>
            <li>Enable <strong>Developer mode</strong>, click <strong>Load unpacked</strong>, and select the unzipped folder.</li>
          </ol>

          <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyKey === 'ext'}
              onClick={() => void handleDownload('ext')}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {busyKey === 'ext' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>{busyKey === 'ext' ? 'Building ZIP…' : 'Download Extension (.zip)'}</span>
            </button>
            <button
              type="button"
              onClick={() => void copyText('chromeExt', 'chrome://extensions')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs font-mono text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {copiedKey === 'chromeExt' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'chromeExt' ? 'Copied' : 'chrome://extensions'}</span>
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600/12 text-emerald-600 dark:text-emerald-400">
              <ExternalLink className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Floating Button Script
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Tampermonkey · Violentmonkey · Android Kiwi · iOS Userscripts
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Works on Firefox, Safari, Chrome, and mobile browsers supporting userscripts. Automatically attaches the <strong>Salman Jatt</strong> Song &amp; Movie menu over YouTube and HTML5 videos.
          </p>

          <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside">
            <li>Install Tampermonkey (PC) or Kiwi Browser / Userscripts (Mobile).</li>
            <li>Download or open <span className="font-mono text-slate-800 dark:text-slate-200">salman-jatt.user.js</span>.</li>
            <li>Confirm installation once — the menu appears automatically on videos.</li>
          </ol>

          <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyKey === 'user'}
              onClick={() => void handleDownload('user')}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0E131D] px-4 py-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Download Userscript</span>
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Smartphone className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Mobile &amp; Desktop App
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Android Share Sheet · iPhone Home Screen · Windows / Mac
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Install <strong>Salman Jatt</strong> as an app on your phone or PC. On Android, tap <strong>Share → Salman Jatt</strong> directly from the YouTube, Instagram, Facebook, or TikTok app to auto-load the song or movie.
          </p>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Share2 className="h-3.5 w-3.5 shrink-0 text-blue-500" />
            <span>Incoming shared links automatically open &amp; probe inside Salman Jatt.</span>
          </div>

          <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
            {isInstalled ? (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="h-4 w-4" />
                Already installed on this device
              </span>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                <span>Install Salman Jatt</span>
              </button>
            ) : isIOS ? (
              <button
                type="button"
                onClick={() => setShowIOSGuide((prev) => !prev)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                <Smartphone className="h-4 w-4" />
                <span>How to Install on iPhone / iPad</span>
              </button>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Use your browser menu &rarr; <strong>Install app</strong> / <strong>Add to Home screen</strong>.
              </span>
            )}
          </div>

          {showIOSGuide && (
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/8 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari toolbar.<br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.<br />
              3. Launch Salman Jatt from your home screen anytime.
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-500/12 text-slate-700 dark:text-slate-300">
              <Bookmark className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                1-Click Bookmarklet
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Zero install · Works in any browser
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Drag this button to your bookmarks bar (or copy the snippet on mobile). Whenever a YouTube song or movie plays, click it to send the link straight to Salman Jatt.
          </p>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
            {bookmarkletCode}
          </div>

          <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
            <a
              href={bookmarkletCode}
              onClick={(e) => {
                e.preventDefault();
                void copyText('bookmarklet', bookmarkletCode);
              }}
              draggable
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-500/40 bg-blue-600/10 px-4 py-2.5 text-sm font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-600/20 transition-colors whitespace-nowrap cursor-grab"
              title="Drag to bookmarks bar or click to copy"
            >
              <Bookmark className="h-4 w-4" />
              <span>Salman Jatt Grab</span>
            </a>
            <button
              type="button"
              onClick={() => void copyText('bookmarklet', bookmarkletCode)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              {copiedKey === 'bookmarklet' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'bookmarklet' ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
