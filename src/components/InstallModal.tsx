import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Monitor,
  Puzzle,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  downloadExtensionZip,
  downloadPcSetupZip,
  downloadUserscript,
} from '../lib/extensionBuilder';

interface InstallModalProps {
  onClose: () => void;
  onOpenIntegration: () => void;
}

type InstallTab = 'pc' | 'extension' | 'mobile';

export function InstallModal({ onClose, onOpenIntegration }: InstallModalProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [tab, setTab] = useState<InstallTab>(isIOS ? 'mobile' : 'pc');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in some embedded contexts
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-subtle-rise">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Install Salman Jatt
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Run Salman Jatt on your PC or phone and connect it with all platforms.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close install dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] p-1">
            {([
              { id: 'pc', label: 'PC Setup', icon: Monitor },
              { id: 'extension', label: 'YouTube Bar', icon: Puzzle },
              { id: 'mobile', label: 'Mobile App', icon: Smartphone },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-5 space-y-4">
          {tab === 'pc' && (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Download the complete <strong>PC Setup Bundle (.zip)</strong> for Windows, macOS, and Linux. It includes a Desktop shortcut launcher, automatic <span className="font-mono text-xs">yt-dlp</span> + <span className="font-mono text-xs">FFmpeg</span> installer (unlocking 4K/1080p/MP3 across all 8 platforms), and the floating YouTube browser extension.
              </p>

              <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3.5">
                <li>Download and extract <span className="font-mono text-slate-800 dark:text-slate-200">salman-jatt-pc-setup.zip</span>.</li>
                <li>Windows: double-click <span className="font-mono text-slate-800 dark:text-slate-200">Install-Windows.bat</span>.<br />Mac / Linux: run <span className="font-mono text-slate-800 dark:text-slate-200">bash Install-Mac-Linux.sh</span>.</li>
                <li>Load the included <span className="font-mono text-slate-800 dark:text-slate-200">extension</span> folder in <span className="font-mono text-slate-800 dark:text-slate-200">chrome://extensions</span> (Developer mode ON).</li>
              </ol>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyKey === 'pc'}
                  onClick={() => void handleDownload('pc')}
                  className="inline-flex flex-1 min-w-[200px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {busyKey === 'pc' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>{busyKey === 'pc' ? 'Building ZIP…' : 'Download PC Setup (.zip)'}</span>
                </button>
                {isInstallable && !isInstalled && (
                  <button
                    type="button"
                    onClick={() => void install()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <Monitor className="h-4 w-4" />
                    <span>Install App Now</span>
                  </button>
                )}
              </div>
              {isInstalled && (
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  Desktop app is already installed on this browser.
                </p>
              )}
            </>
          )}

          {tab === 'extension' && (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Install the floating <strong>Salman Jatt</strong> button so every YouTube song or movie shows a quick 4K / 1080p / 720p / MP3 dropdown right over the player — and clicks on any downloadable file, game, or app link (<code>.exe</code>, <code>.apk</code>, <code>.zip</code>, <code>.rar</code>, <code>.iso</code>) automatically open in Salman Jatt.
              </p>

              <div className="flex flex-wrap items-center gap-2">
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
                  <span>{busyKey === 'ext' ? 'Building ZIP…' : 'Extension (.zip)'}</span>
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'user'}
                  onClick={() => void handleDownload('user')}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  <span>Userscript (.user.js)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void copyText('extPage', 'chrome://extensions')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-xs font-mono text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  {copiedKey === 'extPage' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'extPage' ? 'Copied' : 'chrome://extensions'}</span>
                </button>
              </div>
            </>
          )}

          {tab === 'mobile' && (
            <>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Install <strong>Salman Jatt</strong> on your Android phone, iPhone, or iPad. On Android, tapping <strong>Share → Salman Jatt</strong> inside YouTube, Instagram, Facebook, or TikTok automatically opens and loads the song or movie.
              </p>

              {isInstalled ? (
                <p className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="h-4 w-4" />
                  Already installed on this device.
                </p>
              ) : isInstallable ? (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  <span>Install on This Device</span>
                </button>
              ) : (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3.5 text-xs text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
                  <p><strong>iPhone / iPad (Safari):</strong> Tap the <strong>Share</strong> icon, then tap <strong>Add to Home Screen</strong>.</p>
                  <p><strong>Android (Chrome / Edge):</strong> Tap the <strong>⋮ menu</strong>, then tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E131D]">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenIntegration();
            }}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            Open full setup &amp; live preview
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
