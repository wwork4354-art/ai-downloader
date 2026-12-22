import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  Copy,
  FileAudio,
  Film,
  Languages,
  Link2,
  Loader2,
  Play,
  Type,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DownloadJob,
  DubLanguageOption,
  DubOptionsResponse,
  DubResult,
  DubVoiceOption,
} from '../types';
import { formatBytes } from '../lib/format';
import { safeReadJson } from '../lib/http';

type DubInputMode = 'url' | 'file' | 'text';

interface DubStudioViewProps {
  initialUrl?: string;
  initialLang?: string;
  initialJob?: DownloadJob | null;
  onClearInitial?: () => void;
}

const FALLBACK_LANGUAGES: DubLanguageOption[] = [
  { code: 'en-US', name: 'English', nativeName: 'English' },
  { code: 'ur-PK', name: 'Urdu', nativeName: 'اردو' },
  { code: 'hi-IN', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ar-SA', name: 'Arabic', nativeName: 'العربية' },
  { code: 'es-ES', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr-FR', name: 'French', nativeName: 'Français' },
];

const FALLBACK_VOICES: DubVoiceOption[] = [
  { id: 'Kore', label: 'Kore', description: 'Clear & balanced' },
  { id: 'Puck', label: 'Puck', description: 'Warm & upbeat' },
  { id: 'Charon', label: 'Charon', description: 'Deep narrator' },
  { id: 'Fenrir', label: 'Fenrir', description: 'Crisp & energetic' },
  { id: 'Zephyr', label: 'Zephyr', description: 'Smooth & calm' },
];

const QUICK_LANG_CODES = ['en-US', 'ur-PK', 'hi-IN', 'ar-SA', 'es-ES', 'fr-FR'];
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export function DubStudioView({
  initialUrl = '',
  initialLang = 'en-US',
  initialJob = null,
  onClearInitial,
}: DubStudioViewProps) {
  const [options, setOptions] = useState<DubOptionsResponse | null>(null);
  const [mode, setMode] = useState<DubInputMode>('url');
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [textInput, setTextInput] = useState('');
  const [textTitle, setTextTitle] = useState('');
  const [targetLang, setTargetLang] = useState(initialLang || 'en-US');
  const [voice, setVoice] = useState<DubVoiceOption['id']>('Kore');
  const [activeJob, setActiveJob] = useState<DownloadJob | null>(initialJob);

  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<{ message: string; needsTool?: boolean } | null>(null);
  const [result, setResult] = useState<DubResult | null>(null);
  const [history, setHistory] = useState<DubResult[]>([]);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const languages = options?.languages?.length ? options.languages : FALLBACK_LANGUAGES;
  const voices = options?.voices?.length ? options.voices : FALLBACK_VOICES;

  useEffect(() => {
    fetch('/api/dub/options')
      .then(async (r) => {
        if (!r.ok) return null;
        const parsed = await safeReadJson(r);
        return parsed.isJson ? parsed.data : null;
      })
      .then((data: DubOptionsResponse | null) => {
        if (data) setOptions(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialUrl) {
      setMode('url');
      setUrlInput(initialUrl);
      setActiveJob(null);
      setError(null);
    }
  }, [initialUrl]);

  useEffect(() => {
    if (initialLang) {
      setTargetLang(initialLang);
    }
  }, [initialLang]);

  useEffect(() => {
    if (initialJob) {
      setActiveJob(initialJob);
      setError(null);
    }
  }, [initialJob]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, result]);

  const selectedLangObj = languages.find((l) => l.code === targetLang) || languages[0];

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard blocked in some embedded frames
    }
  };

  const applyResult = (next: DubResult) => {
    setResult(next);
    setHistory((prev) => [next, ...prev.filter((item) => item.id !== next.id)].slice(0, 8));
    window.setTimeout(() => {
      if (audioRef.current) {
        audioRef.current.playbackRate = playbackRate;
        audioRef.current.play().catch(() => {});
      }
    }, 120);
  };

  const handleGenerate = async () => {
    if (processing) return;
    setError(null);
    setProcessing(true);
    try {
      let res: Response;
      if (activeJob) {
        res = await fetch(`/api/dub/from-job/${encodeURIComponent(activeJob.id)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetLang, voice }),
        });
      } else if (mode === 'url') {
        const cleaned = urlInput.trim();
        if (!cleaned) {
          throw new Error('Paste a video or audio URL first.');
        }
        res = await fetch('/api/dub/from-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: cleaned, targetLang, voice }),
        });
      } else if (mode === 'file') {
        if (!selectedFile) {
          throw new Error('Select or drop a video or audio file first.');
        }
        const isVideo =
          selectedFile.type.startsWith('video/') ||
          /\.(mp4|mkv|webm|mov|avi|m4v|ts|flv)$/i.test(selectedFile.name);
        const qs = new URLSearchParams({
          filename: selectedFile.name,
          isVideo: isVideo ? '1' : '0',
          targetLang,
          voice,
        });
        res = await fetch(`/api/dub/from-file?${qs.toString()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: selectedFile,
        });
      } else {
        const cleaned = textInput.trim();
        if (!cleaned) {
          throw new Error('Paste a script, transcript, or song lyrics first.');
        }
        res = await fetch('/api/dub/from-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: cleaned,
            title: textTitle.trim() || 'Translated Audio',
            targetLang,
            voice,
          }),
        });
      }

      const parsed = await safeReadJson<any>(res);
      if (!parsed.isJson) {
        setError({
          message:
            'The translation server did not return valid JSON. Make sure the backend server is running.',
        });
        return;
      }
      const data = parsed.data;
      if (!res.ok) {
        setError({
          message: data?.error || 'Could not generate translated audio.',
          needsTool: Boolean(data?.needsTool),
        });
        return;
      }
      applyResult(data as DubResult);
    } catch (err: any) {
      setError({ message: err?.message || 'Unable to generate translated audio.' });
    } finally {
      setProcessing(false);
    }
  };

  const canSubmit = activeJob
    ? true
    : mode === 'url'
    ? urlInput.trim().length > 0
    : mode === 'file'
    ? Boolean(selectedFile)
    : textInput.trim().length > 0;

  return (
    <div className="space-y-6 animate-subtle-rise max-w-5xl">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Listen in Any Language
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Translate and listen to any connected video, downloaded file, or transcript in English, Urdu, Hindi, Arabic, or 14+ other languages with natural voice-over dubbing.
        </p>
      </div>

      {/* Main Studio Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 sm:p-6 space-y-6">
        {/* Source Mode Tabs OR Selected Download Job Banner */}
        {activeJob ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-blue-500/30 bg-blue-600/8 px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                {activeJob.category === 'video' ? (
                  <Film className="h-4 w-4" />
                ) : (
                  <FileAudio className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium text-blue-700 dark:text-blue-300">
                  Selected from your downloads
                </p>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeJob.filename}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveJob(null);
                onClearInitial?.();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0E131D] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              <span>Change source</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] p-1">
              {([
                { id: 'url', label: 'Video / Audio URL', icon: Link2 },
                { id: 'file', label: 'Upload File', icon: Upload },
                { id: 'text', label: 'Script / Lyrics', icon: Type },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setMode(tab.id);
                      setError(null);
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

            {mode === 'url' && (
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Video or audio link
                </label>
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2.5 focus-within:border-blue-500">
                  <Link2 className="h-4 w-4 shrink-0 text-slate-400" />
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Paste YouTube, Reddit, Instagram, TikTok, or direct MP4/MP3 URL…"
                    className="w-full min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                  />
                  {urlInput && (
                    <button
                      type="button"
                      onClick={() => setUrlInput('')}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label="Clear URL"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {options?.ytdlpAvailable
                    ? `Direct streams and social videos are supported (up to ${Math.round((options?.maxDurationSec || 180) / 60)} min per clip).`
                    : 'Direct MP4/MP3/WAV links dub straight from URL. For YouTube or protected social links on this host, upload the file or paste captions/lyrics.'}
                </p>
              </div>
            )}

            {mode === 'file' && (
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
                  if (dropped) {
                    setSelectedFile(dropped);
                    setError(null);
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-9 text-center cursor-pointer transition-colors ${
                  dragging
                    ? 'border-blue-500 bg-blue-600/8'
                    : 'border-slate-300 dark:border-slate-700 hover:border-blue-500/70 bg-slate-50/70 dark:bg-[#0B0F17]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*,audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] || null;
                    setSelectedFile(picked);
                    setError(null);
                  }}
                />
                <Upload className="h-6 w-6 text-slate-400" />
                {selectedFile ? (
                  <>
                    <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                      {selectedFile.name}
                    </p>
                    <p className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {formatBytes(selectedFile.size)} · Ready to dub
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                      Drop any video or audio file here, or click to browse
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Max 100 MB · First 3 minutes extracted and translated · Videos can also export with dubbed audio
                    </p>
                  </>
                )}
              </div>
            )}

            {mode === 'text' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Title (optional)
                  </label>
                  <input
                    type="text"
                    value={textTitle}
                    onChange={(e) => setTextTitle(e.target.value)}
                    placeholder="e.g. YouTube Tutorial or Song Chorus"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Paste transcript, captions, or lyrics
                    </label>
                    <span className="font-mono text-[11px] tabular-nums text-slate-400">
                      {textInput.length} / 6000
                    </span>
                  </div>
                  <textarea
                    rows={5}
                    maxLength={6000}
                    value={textInput}
                    onChange={(e) => {
                      setTextInput(e.target.value);
                      if (error) setError(null);
                    }}
                    dir="auto"
                    placeholder="Paste video speech, subtitles, or lyrics in any language to hear them translated aloud…"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none resize-y"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Language & Voice Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 border-t border-slate-200 dark:border-slate-800 pt-5">
          <div className="space-y-2.5">
            <label
              htmlFor="dub-lang-select"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <Languages className="h-3.5 w-3.5 text-blue-500" />
              <span>Listen in Language</span>
            </label>
            <select
              id="dub-lang-select"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} — {lang.nativeName}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_LANG_CODES.map((code) => {
                const lang = languages.find((l) => l.code === code);
                if (!lang) return null;
                const active = targetLang === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => setTargetLang(lang.code)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {lang.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <Volume2 className="h-3.5 w-3.5 text-blue-500" />
              <span>Narrator Voice</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {voices.map((v) => {
                const active = voice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVoice(v.id)}
                    className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-600/10 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span className="text-xs font-semibold">{v.label}</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                      {v.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Error Display */}
        {error && (
          <div className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/8 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error.message}</span>
            </div>
            {error.needsTool && (
              <div className="flex flex-wrap gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => {
                    setMode('file');
                    setError(null);
                  }}
                  className="rounded-md border border-red-500/35 bg-white dark:bg-[#0E131D] px-3 py-1.5 font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Switch to Upload File
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('text');
                    setError(null);
                  }}
                  className="rounded-md border border-red-500/35 bg-white dark:bg-[#0E131D] px-3 py-1.5 font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Switch to Script / Lyrics
                </button>
              </div>
            )}
          </div>
        )}

        {/* Generate Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Output: <span className="font-medium text-slate-700 dark:text-slate-200">{selectedLangObj.name}</span> · Voice <span className="font-medium text-slate-700 dark:text-slate-200">{voice}</span>
          </p>
          <button
            type="button"
            disabled={!canSubmit || processing}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {processing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Translating &amp; generating {selectedLangObj.name}…</span>
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" />
                <span>Translate &amp; Listen in {selectedLangObj.name}</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Output Audio Player & Side-by-Side Transcript */}
      {result && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden animate-subtle-rise">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E131D]">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {result.sourceLabel}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {result.language.name} ({result.language.nativeName}) · Voice {result.voice} · {formatBytes(result.audioSizeBytes)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`${result.audioUrl}&download=1`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                <span>Download WAV</span>
              </a>
              {result.mp3Url && (
                <a
                  href={`${result.mp3Url}&download=1`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  <span>MP3</span>
                </a>
              )}
              {result.muxedVideoUrl && (
                <a
                  href={`${result.muxedVideoUrl}&download=1`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
                >
                  <Film className="h-3.5 w-3.5" />
                  <span>Dubbed Video (.mp4)</span>
                </a>
              )}
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Built-in Player + Playback Speed */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3">
              <audio
                ref={audioRef}
                controls
                src={result.audioUrl}
                className="w-full h-10"
              />
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">Speed</span>
                {PLAYBACK_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`rounded-md px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                      playbackRate === rate
                        ? 'bg-blue-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {rate}×
                  </button>
                ))}
              </div>
            </div>

            {result.truncated && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Long transcript trimmed to the first 3,500 characters for voice generation.
              </p>
            )}

            {/* Side-by-side transcripts */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Original Transcript
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('orig', result.originalText)}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    {copiedKey === 'orig' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'orig' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p
                  dir="auto"
                  className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-64 overflow-y-auto"
                >
                  {result.originalText}
                </p>
              </div>

              <div className="rounded-lg border border-blue-500/25 bg-blue-600/5 p-4 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-blue-700 dark:text-blue-300">
                    {result.language.name} Translation
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('trans', result.translatedText)}
                    className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {copiedKey === 'trans' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'trans' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p
                  dir="auto"
                  className="text-sm leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap max-h-64 overflow-y-auto"
                >
                  {result.translatedText}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Session History */}
      {history.length > 1 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
            Recent Dubs This Session
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
            {history.map((item) => {
              const isCurrent = result?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setResult(item)}
                  className={`flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors ${
                    isCurrent
                      ? 'bg-blue-600/8'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Play className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.sourceLabel}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.language.name} · Voice {item.voice}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {formatBytes(item.audioSizeBytes)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
