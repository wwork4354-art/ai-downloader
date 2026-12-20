import { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Play,
  Share2,
  Smartphone,
  Zap,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function IntegrationView() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const origin = useMemo(() => {
    if (typeof window === 'undefined') return 'http://localhost:3000';
    return window.location.origin;
  }, []);

  const extensionDownloadUrl = `/api/integration/extension.zip?origin=${encodeURIComponent(origin)}`;
  const userscriptDownloadUrl = `/api/integration/velograb.user.js?origin=${encodeURIComponent(origin)}`;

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
          Browser & Mobile Grabber
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Get the floating IDM-style <strong className="font-medium text-slate-700 dark:text-slate-200">Download Video</strong> button directly on top of playing videos across YouTube, Instagram, Facebook, Snapchat, TikTok, Reddit, X, and LinkedIn on both PC and mobile.
        </p>
      </div>

      {/* Live Visual Preview of Floating Button on a Video Player */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="relative h-44 sm:h-52 bg-gradient-to-br from-slate-900 via-slate-800 to-[#0B0F17] flex items-center justify-center">
          <div className="flex flex-col items-center gap-2 text-slate-400">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white">
              <Play className="h-5 w-5 ml-0.5" />
            </span>
            <span className="text-xs text-slate-300">
              Hover or play any video on YouTube or social sites
            </span>
          </div>

          {/* Exact preview of the floating overlay button injected by the extension */}
          <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg border border-blue-400/60 bg-[#0B0F17]/95 px-3 py-2 text-xs font-semibold text-white shadow-lg">
            <Download className="h-3.5 w-3.5 text-blue-400" />
            <span>Download Video</span>
          </div>

          <div className="absolute bottom-3 left-4 right-4 flex items-center gap-3 text-[11px] font-mono text-slate-300/90">
            <span>0:42</span>
            <div className="h-1 flex-1 rounded-full bg-white/20 overflow-hidden">
              <div className="h-full w-1/3 rounded-full bg-red-500" />
            </div>
            <span>4K</span>
          </div>
        </div>
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-medium">
            <Zap className="h-3.5 w-3.5 text-blue-500" />
            One tap sends the video straight to VeloGrab with auto-fetch enabled
          </span>
          <span aria-hidden="true">·</span>
          <span>Target: <span className="font-mono">{origin}</span></span>
        </div>
      </section>

      {/* Primary Option 1: Chrome / Edge / Brave / Opera Extension */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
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
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Floats the <strong>Download Video</strong> button on top of playing videos, adds a right-click <strong>Download with VeloGrab</strong> menu, and gives you a toolbar button for any page.
          </p>

          <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside">
            <li>Download and unzip <span className="font-mono text-slate-800 dark:text-slate-200">velograb-extension.zip</span>.</li>
            <li>Open <span className="font-mono text-slate-800 dark:text-slate-200">chrome://extensions</span> (or <span className="font-mono text-slate-800 dark:text-slate-200">edge://extensions</span>).</li>
            <li>Enable <strong>Developer mode</strong>, click <strong>Load unpacked</strong>, and pick the folder.</li>
          </ol>

          <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
            <a
              href={extensionDownloadUrl}
              download="velograb-extension.zip"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Download Extension (.zip)</span>
            </a>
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

        {/* Option 2: Userscript (PC & Mobile Kiwi / Firefox / iOS Safari) */}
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
            Works on Firefox, Safari, Chrome, and mobile browsers that support userscripts. Automatically attaches the floating button to YouTube Shorts, Reels, TikTok, Reddit, and HTML5 video players.
          </p>

          <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside">
            <li>Install Tampermonkey (PC) or Kiwi Browser / Userscripts (Mobile).</li>
            <li>Download or open <span className="font-mono text-slate-800 dark:text-slate-200">velograb.user.js</span>.</li>
            <li>Confirm installation once — the button appears automatically on videos.</li>
          </ol>

          <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
            <a
              href={userscriptDownloadUrl}
              download="velograb.user.js"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0E131D] px-4 py-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Download Userscript</span>
            </a>
          </div>
        </section>

        {/* Option 3: Mobile App Install & Share Sheet */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Smartphone className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Mobile & Desktop App
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Android Share Sheet · iPhone Home Screen · Windows / Mac
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Install VeloGrab as an app on your phone or computer. On Android, tap <strong>Share → VeloGrab</strong> directly from the YouTube, Instagram, Facebook, or TikTok app to auto-load the video.
          </p>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Share2 className="h-3.5 w-3.5 shrink-0 text-blue-500" />
            <span>Incoming shared links automatically open &amp; probe inside VeloGrab.</span>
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
                <span>Install VeloGrab App</span>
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
              3. Launch VeloGrab from your home screen anytime.
            </div>
          )}
        </section>

        {/* Option 4: 1-Click Bookmarklet */}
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
            Drag this button to your browser&apos;s bookmarks bar (or copy the snippet on mobile). Whenever you&apos;re watching a video, click the bookmark to send it immediately to VeloGrab.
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
              <span>Grab with VeloGrab</span>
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
