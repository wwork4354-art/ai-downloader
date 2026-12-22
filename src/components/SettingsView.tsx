import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Moon,
  Sun,
  XCircle,
} from 'lucide-react';
import type { AppSettings, SystemCapabilities } from '../types';
import { testCobaltConnection, type CobaltTestResult } from '../lib/clientExtractor';

interface SettingsViewProps {
  settings: AppSettings;
  capabilities: SystemCapabilities | null;
  onUpdateSettings: (next: AppSettings) => void;
}

export function SettingsView({
  settings,
  capabilities,
  onUpdateSettings,
}: SettingsViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testingCobalt, setTestingCobalt] = useState(false);
  const [cobaltTestResult, setCobaltTestResult] = useState<CobaltTestResult | null>(null);

  const copyCommand = async (key: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleTestCobalt = async () => {
    if (testingCobalt) return;
    setTestingCobalt(true);
    setCobaltTestResult(null);
    try {
      const result = await testCobaltConnection(settings.customCobaltUrl || '');
      setCobaltTestResult(result);
    } catch (err: any) {
      setCobaltTestResult({
        ok: false,
        endpoint: settings.customCobaltUrl || 'Public pool',
        host: settings.customCobaltUrl || 'Public pool',
        latencyMs: 0,
        version: null,
        servicesCount: null,
        authStatus: 'unknown',
        message: err?.message || 'Connection test failed unexpectedly.',
      });
    } finally {
      setTestingCobalt(false);
    }
  };

  const installCmds = [
    { key: 'pip', label: 'Python (All OS)', cmd: 'pip install -U yt-dlp' },
    { key: 'win', label: 'Windows (Winget)', cmd: 'winget install yt-dlp.yt-dlp' },
    { key: 'mac', label: 'macOS (Homebrew)', cmd: 'brew install yt-dlp ffmpeg' },
  ];

  return (
    <div className="space-y-6 animate-subtle-rise max-w-4xl">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Settings
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Configure parallel HTTP connections, bandwidth limits, default download quality, and local engine setup.
        </p>
      </div>

      {/* Transfer Engine Controls */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] divide-y divide-slate-200 dark:divide-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Parallel connections per download
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Splits supported files into HTTP Range segments for faster transfers.
            </p>
          </div>
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden shrink-0">
            {[1, 4, 8, 16].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, maxConnections: n })}
                className={`px-3 py-1.5 font-mono text-xs tabular-nums transition-colors ${
                  settings.maxConnections === n
                    ? 'bg-blue-600 text-white font-medium'
                    : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Maximum simultaneous downloads
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Additional items stay queued until an active slot completes.
            </p>
          </div>
          <select
            value={settings.maxConcurrent}
            onChange={(e) =>
              onUpdateSettings({ ...settings, maxConcurrent: Number(e.target.value) })
            }
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 font-mono focus:border-blue-500 focus:outline-none"
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} at a time
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Speed limiter (KB/s)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Set to 0 for unlimited full-bandwidth speed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              max={1000000}
              step={128}
              value={settings.globalSpeedLimitKbps}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  globalSpeedLimitKbps: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-32 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">KB/s</span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Auto-fetch on paste
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Immediately inspect video, audio, and image quality options the moment you paste a link.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoFetchOnPaste}
            onClick={() =>
              onUpdateSettings({ ...settings, autoFetchOnPaste: !settings.autoFetchOnPaste })
            }
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              settings.autoFetchOnPaste ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                settings.autoFetchOnPaste ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Appearance
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Switch between dark studio mode and crisp daylight mode.
            </p>
          </div>
          <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-[#0B0F17] p-1">
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, theme: 'dark' })}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                settings.theme === 'dark'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, theme: 'light' })}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                settings.theme === 'light'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Custom Cobalt API URL (optional)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Tried first before automatic multi-server fallbacks (Cobalt pool, Piped, Invidious, TikWM &amp; CORS proxies). Leave blank to test the public pool.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <input
                type="url"
                value={settings.customCobaltUrl || ''}
                onChange={(e) => {
                  onUpdateSettings({ ...settings, customCobaltUrl: e.target.value });
                  if (cobaltTestResult) setCobaltTestResult(null);
                }}
                placeholder="https://your-cobalt-instance.com/"
                className="w-full sm:w-64 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={testingCobalt}
                onClick={() => void handleTestCobalt()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#0E131D] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {testingCobalt ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Activity className="h-3.5 w-3.5" />
                )}
                <span>{testingCobalt ? 'Testing…' : 'Test Connection'}</span>
              </button>
            </div>
          </div>

          {cobaltTestResult && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                !cobaltTestResult.ok
                  ? 'border-rose-500/30 bg-rose-500/8 text-rose-700 dark:text-rose-300'
                  : cobaltTestResult.authStatus === 'auth-required'
                  ? 'border-amber-500/30 bg-amber-500/8 text-amber-800 dark:text-amber-200'
                  : 'border-emerald-500/30 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {!cobaltTestResult.ok ? (
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
              ) : cobaltTestResult.authStatus === 'auth-required' ? (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{cobaltTestResult.message}</span>
            </div>
          )}
        </div>
      </div>

      {/* Host Engine Diagnostics */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Server Engine Capabilities
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            {capabilities?.ffmpegAvailable ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
            )}
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                FFmpeg Media Processor
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {capabilities?.ffmpegAvailable
                  ? `Installed · ${capabilities.ffmpegVersion}`
                  : 'Not detected on host'}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            {capabilities?.ytdlpAvailable ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
            )}
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                yt-dlp Social Extractor
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {capabilities?.ytdlpAvailable
                  ? `Installed · ${capabilities.ytdlpVersion}`
                  : 'Optional — needed for protected social 4K streams'}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Running Salman Jatt on your own computer? Install yt-dlp to enable full 4K/HD extraction across YouTube, Instagram, Facebook, Snapchat, TikTok, Reddit, X, and LinkedIn:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {installCmds.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => void copyCommand(item.key, item.cmd)}
                className="flex flex-col items-start rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-left hover:border-blue-500/60 transition-colors"
              >
                <span className="flex w-full items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{item.label}</span>
                  {copiedKey === item.key ? (
                    <Check className="h-3 w-3 text-emerald-500" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </span>
                <span className="mt-1 font-mono text-xs text-slate-800 dark:text-slate-200 truncate w-full">
                  {item.cmd}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
