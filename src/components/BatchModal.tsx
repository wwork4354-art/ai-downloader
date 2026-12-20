import { useState } from 'react';
import { ListPlus, X } from 'lucide-react';
import type { MediaCategory, QualityPresetId } from '../types';

interface BatchModalProps {
  defaultConnections: number;
  onClose: () => void;
  onSubmitBatch: (
    urls: string[],
    options: {
      category: MediaCategory;
      formatId: QualityPresetId;
      formatLabel: string;
      container: string;
      connections: number;
    }
  ) => Promise<void>;
}

const PRESETS: Array<{
  id: QualityPresetId;
  label: string;
  category: MediaCategory;
  container: string;
}> = [
  { id: '2160p', label: '4K MP4', category: 'video', container: 'mp4' },
  { id: '1440p', label: '2K MP4', category: 'video', container: 'mp4' },
  { id: '1080p', label: '1080p MP4', category: 'video', container: 'mp4' },
  { id: '720p', label: '720p MP4', category: 'video', container: 'mp4' },
  { id: 'audio_320', label: 'MP3 320k', category: 'audio', container: 'mp3' },
  { id: 'audio_m4a', label: 'M4A Audio', category: 'audio', container: 'm4a' },
  { id: 'image_orig', label: 'Original Image', category: 'image', container: 'jpg' },
];

export function BatchModal({ defaultConnections, onClose, onSubmitBatch }: BatchModalProps) {
  const [rawText, setRawText] = useState('');
  const [presetId, setPresetId] = useState<QualityPresetId>('1080p');
  const [connections, setConnections] = useState(defaultConnections);
  const [submitting, setSubmitting] = useState(false);

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^https?:\/\//i.test(l));

  const handleSubmit = async () => {
    if (!lines.length || submitting) return;
    const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[2];
    setSubmitting(true);
    try {
      await onSubmitBatch(lines, {
        category: preset.category,
        formatId: preset.id,
        formatLabel: preset.label,
        container: preset.container,
        connections,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-subtle-rise">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ListPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Batch Add URLs
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Paste one link per line (http:// or https://)
            </label>
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={6}
              placeholder={'https://example.com/video-1.mp4\nhttps://example.com/audio.mp3\nhttps://example.com/photo.jpg'}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Quality preset
              </label>
              <select
                value={presetId}
                onChange={(e) => setPresetId(e.target.value as QualityPresetId)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                {PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Connections per file
              </label>
              <select
                value={connections}
                onChange={(e) => setConnections(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none font-mono"
              >
                <option value={1}>1 connection</option>
                <option value={4}>4 connections</option>
                <option value={8}>8 connections</option>
                <option value={16}>16 connections</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0E131D]">
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {lines.length} valid URL{lines.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!lines.length || submitting}
              onClick={() => void handleSubmit()}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Queuing…' : `Queue ${lines.length || ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
