export type PlatformId =
  | 'youtube'
  | 'instagram'
  | 'facebook'
  | 'snapchat'
  | 'tiktok'
  | 'reddit'
  | 'twitter'
  | 'linkedin'
  | 'direct';

export type MediaCategory = 'video' | 'audio' | 'image' | 'file';

export type DownloadStatus =
  | 'queued'
  | 'probing'
  | 'downloading'
  | 'merging'
  | 'paused'
  | 'completed'
  | 'error';

export type QualityPresetId =
  | '2160p'
  | '1440p'
  | '1080p'
  | '720p'
  | '480p'
  | '360p'
  | '240p'
  | '144p'
  | 'audio_320'
  | 'audio_192'
  | 'audio_128'
  | 'audio_m4a'
  | 'audio_wav'
  | 'image_orig'
  | 'image_png'
  | 'image_webp'
  | 'image_jpg';

export interface FormatOption {
  id: QualityPresetId | string;
  label: string;
  shortLabel: string;
  category: MediaCategory;
  container: string;
  resolution?: string;
  fps?: number;
  bitrate?: string;
  sizeBytes?: number | null;
  sourceUrl?: string;
  audioUrl?: string;
  ytdlpFormat?: string;
  directMatch?: boolean;
  needsTool?: boolean;
}

export interface ProbeResult {
  url: string;
  platform: PlatformId;
  platformName: string;
  title: string;
  author: string;
  durationSec: number | null;
  thumbnailUrl: string | null;
  category: MediaCategory;
  isDirectMedia: boolean;
  supportsRanges: boolean;
  contentType: string | null;
  contentLength: number | null;
  suggestedFilename: string;
  formats: FormatOption[];
  engineUsed:
    | 'yt-dlp'
    | 'reddit-json'
    | 'direct-http'
    | 'oembed'
    | 'opengraph'
    | 'cobalt'
    | 'tikwm'
    | 'fxtwitter'
    | 'piped'
    | 'invidious'
    | 'cors-proxy'
    | 'client'
    | 'fallback';
  serverUsed?: string;
  extractionTrace?: string[];
  note?: string;
  canDownloadDirectly: boolean;
}

export interface SegmentState {
  index: number;
  start: number;
  end: number;
  downloaded: number;
  status: 'idle' | 'receiving' | 'paused' | 'complete' | 'error';
  speedBps: number;
}

export interface SpeedSample {
  t: number;
  bps: number;
}

export interface DownloadJob {
  id: string;
  url: string;
  resolvedUrl: string | null;
  audioUrl?: string | null;
  filename: string;
  title: string;
  platform: PlatformId;
  category: MediaCategory;
  formatId: string;
  formatLabel: string;
  container: string;
  thumbnailUrl: string | null;
  status: DownloadStatus;
  totalBytes: number;
  downloadedBytes: number;
  progress: number;
  speedBps: number;
  etaSec: number | null;
  connections: number;
  resumable: boolean;
  segments: SegmentState[];
  speedHistory: SpeedSample[];
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  errorMessage: string | null;
  engine: 'direct-http' | 'yt-dlp' | 'ffmpeg-convert';
  hasOutputFile: boolean;
  localOnly?: boolean;
  blobUrl?: string;
  mimeType?: string;
  openedInMirror?: boolean;
  mirrorUrl?: string;
}

export interface SystemCapabilities {
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  ytdlpAvailable: boolean;
  ytdlpVersion: string | null;
  maxConnectionsPerJob: number;
  maxConcurrentJobs: number;
  globalSpeedLimitKbps: number;
  supportedPlatforms: Array<{
    id: PlatformId;
    name: string;
    domains: string[];
    supports: MediaCategory[];
    directApiMode: string;
  }>;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  maxConnections: number;
  maxConcurrent: number;
  globalSpeedLimitKbps: number;
  defaultCategory: MediaCategory;
  defaultVideoQuality: QualityPresetId;
  defaultAudioQuality: QualityPresetId;
  defaultImageQuality: QualityPresetId;
  autoStartDownload: boolean;
  autoFetchOnPaste: boolean;
  customCobaltUrl?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  maxConnections: 16,
  maxConcurrent: 4,
  globalSpeedLimitKbps: 0,
  defaultCategory: 'video',
  defaultVideoQuality: '2160p',
  defaultAudioQuality: 'audio_320',
  defaultImageQuality: 'image_orig',
  autoStartDownload: true,
  autoFetchOnPaste: true,
  customCobaltUrl: '',
};

export interface DubLanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

export interface DubVoiceOption {
  id: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  label: string;
  description: string;
}

export interface DubOptionsResponse {
  languages: DubLanguageOption[];
  voices: DubVoiceOption[];
  ffmpegAvailable: boolean;
  ytdlpAvailable: boolean;
  maxDurationSec: number;
  maxTextChars: number;
}

export interface DubResult {
  id: string;
  sourceLabel: string;
  language: DubLanguageOption;
  voice: DubVoiceOption['id'];
  originalText: string;
  translatedText: string;
  truncated: boolean;
  audioUrl: string;
  mp3Url: string | null;
  muxedVideoUrl: string | null;
  audioSizeBytes: number;
  createdAt: number;
}

