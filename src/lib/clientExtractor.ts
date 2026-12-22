import type { FormatOption, MediaCategory, PlatformId, ProbeResult } from '../types';
import { fetchWithTimeout, safeReadJson } from './http';

const DEFAULT_COBALT_INSTANCES = [
  'https://api.cobalt.tools/',
  'https://cobalt-backend.canine.tools/',
  'https://capi.3kh0.net/',
];

const PIPED_INSTANCES = ['https://api.piped.private.coffee'];

interface PlatformDef {
  id: PlatformId;
  name: string;
  domains: string[];
}

const CLIENT_PLATFORMS: PlatformDef[] = [
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com'] },
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com', 'instagr.am'] },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com', 'fb.watch', 'm.facebook.com', 'fb.com'] },
  { id: 'snapchat', name: 'Snapchat', domains: ['snapchat.com', 'story.snapchat.com', 't.snapchat.com'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'] },
  { id: 'reddit', name: 'Reddit', domains: ['reddit.com', 'redd.it', 'v.redd.it', 'i.redd.it'] },
  { id: 'twitter', name: 'X / Twitter', domains: ['twitter.com', 'x.com', 't.co', 'mobile.twitter.com'] },
  { id: 'linkedin', name: 'LinkedIn', domains: ['linkedin.com', 'lnkd.in'] },
];

export function detectPlatformClient(urlStr: string): { id: PlatformId; name: string } {
  try {
    const host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, '');
    for (const p of CLIENT_PLATFORMS) {
      if (p.domains.some((d) => host === d || host.endsWith('.' + d))) {
        return { id: p.id, name: p.name };
      }
    }
  } catch {
    // Fall through
  }
  return { id: 'direct', name: 'Direct Link' };
}

function cleanFilename(input: string): string {
  const cleaned = input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || 'Media Download';
}

function guessMediaExt(urlStr: string): { category: MediaCategory; ext: string } | null {
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    const match = pathname.match(
      /\.(mp4|webm|mov|m4v|mkv|avi|mp3|m4a|wav|ogg|flac|aac|opus|jpg|jpeg|png|webp|gif|avif|exe|msi|apk|xapk|zip|rar|7z|iso|dmg|pkg|deb|rpm|appimage|tar|gz|bz2|xz|bin|img|pdf|doc|docx|xls|xlsx|ppt|pptx|csv|txt|epub|torrent)$/
    );
    if (!match) return null;
    const ext = match[1];
    if (['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac', 'opus'].includes(ext)) {
      return { category: 'audio', ext };
    }
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) {
      return { category: 'image', ext };
    }
    if (['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'].includes(ext)) {
      return { category: 'video', ext };
    }
    return { category: 'file', ext };
  } catch {
    return null;
  }
}

export function extractYouTubeId(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {
    // Ignore
  }
  return null;
}

function extractTweetId(urlStr: string): string | null {
  const m = urlStr.match(/(?:twitter\.com|x\.com)\/[^/]+\/status(?:es)?\/(\d+)/i);
  return m ? m[1] : null;
}

function buildFallbackFormats(
  category: MediaCategory,
  directUrl: string | null,
  container: string,
  sizeBytes: number | null,
  thumbnailUrl: string | null,
  audioUrl?: string | null
): FormatOption[] {
  const hasDirect = Boolean(directUrl);
  const videoFormats: FormatOption[] = [
    {
      id: '2160p',
      label: '4K Ultra HD (2160p)',
      shortLabel: '4K MP4',
      category: 'video',
      container: 'mp4',
      resolution: '3840×2160',
      sourceUrl: hasDirect && category === 'video' ? directUrl! : undefined,
      sizeBytes: category === 'video' ? sizeBytes : null,
      directMatch: hasDirect && category === 'video',
      needsTool: !hasDirect,
    },
    {
      id: '1080p',
      label: 'Full HD (1080p)',
      shortLabel: '1080p MP4',
      category: 'video',
      container: 'mp4',
      resolution: '1920×1080',
      sourceUrl: hasDirect && category === 'video' ? directUrl! : undefined,
      directMatch: false,
      needsTool: !hasDirect,
    },
    {
      id: '720p',
      label: 'HD Ready (720p)',
      shortLabel: '720p MP4',
      category: 'video',
      container: 'mp4',
      resolution: '1280×720',
      sourceUrl: hasDirect && category === 'video' ? directUrl! : undefined,
      directMatch: false,
      needsTool: !hasDirect,
    },
    {
      id: '480p',
      label: 'Standard (480p)',
      shortLabel: '480p MP4',
      category: 'video',
      container: 'mp4',
      resolution: '854×480',
      sourceUrl: hasDirect && category === 'video' ? directUrl! : undefined,
      directMatch: false,
      needsTool: !hasDirect,
    },
  ];

  if (hasDirect && category === 'video') {
    videoFormats.unshift({
      id: 'source_orig',
      label: `Direct Stream (${container.toUpperCase()})`,
      shortLabel: 'Direct MP4',
      category: 'video',
      container,
      resolution: 'Native',
      sourceUrl: directUrl!,
      sizeBytes,
      directMatch: true,
      needsTool: false,
    });
  }

  const audioSource = audioUrl || (category === 'audio' ? directUrl : null);
  const audioFormats: FormatOption[] = [
    {
      id: 'audio_320',
      label: 'MP3 High Quality',
      shortLabel: 'MP3 320k',
      category: 'audio',
      container: 'mp3',
      bitrate: '320 kbps',
      sourceUrl: audioSource || undefined,
      sizeBytes: category === 'audio' ? sizeBytes : null,
      directMatch: Boolean(audioSource),
      needsTool: !audioSource,
    },
    {
      id: 'audio_m4a',
      label: 'M4A AAC Audio',
      shortLabel: 'M4A',
      category: 'audio',
      container: 'm4a',
      bitrate: '256 kbps',
      sourceUrl: audioSource || undefined,
      directMatch: false,
      needsTool: !audioSource,
    },
  ];

  const imgSource = category === 'image' ? directUrl || thumbnailUrl : thumbnailUrl;
  const imageFormats: FormatOption[] = [
    {
      id: 'image_orig',
      label: category === 'image' ? 'Original Full Image' : 'Cover Thumbnail (Original)',
      shortLabel: 'Original IMG',
      category: 'image',
      container: category === 'image' ? container : 'jpg',
      resolution: 'Original',
      sourceUrl: imgSource || undefined,
      sizeBytes: category === 'image' ? sizeBytes : null,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource,
    },
    {
      id: 'image_jpg',
      label: 'JPG High Quality',
      shortLabel: 'JPG',
      category: 'image',
      container: 'jpg',
      resolution: '95% Quality',
      sourceUrl: imgSource || undefined,
      directMatch: Boolean(imgSource),
      needsTool: !imgSource,
    },
  ];

  if (category === 'file' && hasDirect) {
    return [
      {
        id: 'file_orig',
        label: `Direct File / App (${container.toUpperCase()})`,
        shortLabel: `${container.toUpperCase()} File`,
        category: 'file',
        container,
        resolution: 'Original',
        sourceUrl: directUrl!,
        sizeBytes,
        directMatch: true,
        needsTool: false,
      },
    ];
  }

  return [...videoFormats, ...audioFormats, ...imageFormats];
}

function normalizeCobaltEndpoint(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.pathname.endsWith('/')) u.pathname += '/';
    return u.toString();
  } catch {
    return null;
  }
}

async function tryCobaltClient(
  targetUrl: string,
  platform: { id: PlatformId; name: string },
  customCobaltUrl?: string
): Promise<ProbeResult | null> {
  const candidates: string[] = [];
  if (customCobaltUrl) {
    const norm = normalizeCobaltEndpoint(customCobaltUrl);
    if (norm) candidates.push(norm);
  }
  for (const inst of DEFAULT_COBALT_INSTANCES) {
    if (!candidates.includes(inst)) candidates.push(inst);
  }

  for (const endpoint of candidates) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url: targetUrl,
            videoQuality: '1080',
            audioFormat: 'mp3',
            filenameStyle: 'pretty',
          }),
        },
        7000
      );

      const parsed = await safeReadJson<any>(res);
      if (!parsed.isJson || !parsed.data) continue;
      const d = parsed.data;
      if (d.status === 'error') continue;

      if ((d.status === 'tunnel' || d.status === 'redirect' || d.status === 'stream') && typeof d.url === 'string' && /^https?:\/\//i.test(d.url)) {
        const title = cleanFilename(
          typeof d.filename === 'string'
            ? d.filename.replace(/\.[a-z0-9]{2,5}$/i, '')
            : `${platform.name} Media`
        );
        const extGuess = typeof d.filename === 'string' ? d.filename.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() : null;
        const container = extGuess || 'mp4';
        const category: MediaCategory = ['mp3', 'm4a', 'wav', 'ogg', 'opus'].includes(container)
          ? 'audio'
          : ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(container)
          ? 'image'
          : 'video';

        return {
          url: targetUrl,
          platform: platform.id,
          platformName: platform.name,
          title,
          author: platform.name,
          durationSec: null,
          thumbnailUrl: null,
          category,
          isDirectMedia: true,
          supportsRanges: true,
          contentType: category === 'audio' ? 'audio/mpeg' : category === 'image' ? 'image/jpeg' : 'video/mp4',
          contentLength: null,
          suggestedFilename: `${title}.${container}`,
          formats: buildFallbackFormats(category, d.url, container, null, null, category === 'audio' ? d.url : null),
          engineUsed: 'cobalt',
          canDownloadDirectly: true,
          note: `Direct stream extracted via Cobalt (${new URL(endpoint).hostname}).`,
        };
      }

      if (d.status === 'picker' && Array.isArray(d.picker) && d.picker.length > 0) {
        const firstVideo = d.picker.find((p: any) => p.type === 'video' && typeof p.url === 'string');
        const firstPhoto = d.picker.find((p: any) => p.type === 'photo' && typeof p.url === 'string');
        const chosen = firstVideo || firstPhoto || d.picker[0];
        if (!chosen || typeof chosen.url !== 'string') continue;

        const isPhoto = chosen.type === 'photo';
        const category: MediaCategory = isPhoto ? 'image' : 'video';
        const container = isPhoto ? 'jpg' : 'mp4';
        const thumb = typeof chosen.thumb === 'string' ? chosen.thumb : isPhoto ? chosen.url : null;
        const audioUrl = typeof d.audio === 'string' ? d.audio : null;
        const title = cleanFilename(`${platform.name} ${isPhoto ? 'Photo' : 'Video'}`);

        const pickerFormats: FormatOption[] = d.picker
          .filter((item: any) => typeof item?.url === 'string')
          .slice(0, 8)
          .map((item: any, idx: number) => ({
            id: `picker_${idx}`,
            label: `${item.type === 'photo' ? 'Photo' : 'Video'} #${idx + 1}`,
            shortLabel: `${item.type === 'photo' ? 'Photo' : 'Video'} ${idx + 1}`,
            category: item.type === 'photo' ? 'image' : 'video',
            container: item.type === 'photo' ? 'jpg' : 'mp4',
            sourceUrl: item.url,
            directMatch: idx === 0,
            needsTool: false,
          }));

        if (audioUrl) {
          pickerFormats.push({
            id: 'audio_320',
            label: 'Audio Track (MP3)',
            shortLabel: 'MP3 Audio',
            category: 'audio',
            container: 'mp3',
            bitrate: '320 kbps',
            sourceUrl: audioUrl,
            directMatch: true,
            needsTool: false,
          });
        }

        return {
          url: targetUrl,
          platform: platform.id,
          platformName: platform.name,
          title,
          author: platform.name,
          durationSec: null,
          thumbnailUrl: thumb,
          category,
          isDirectMedia: true,
          supportsRanges: true,
          contentType: isPhoto ? 'image/jpeg' : 'video/mp4',
          contentLength: null,
          suggestedFilename: `${title}.${container}`,
          formats: pickerFormats.length > 0 ? pickerFormats : buildFallbackFormats(category, chosen.url, container, null, thumb, audioUrl),
          engineUsed: 'cobalt',
          canDownloadDirectly: true,
          note: `Extracted ${d.picker.length} media item${d.picker.length === 1 ? '' : 's'} via Cobalt (${new URL(endpoint).hostname}).`,
        };
      }
    } catch {
      // Try next Cobalt instance
    }
  }
  return null;
}

async function tryTikWmClient(targetUrl: string): Promise<ProbeResult | null> {
  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(targetUrl)}&hd=1`;
    const res = await fetchWithTimeout(apiUrl, {}, 9000);
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson || !parsed.data || parsed.data.code !== 0 || !parsed.data.data) return null;

    const item = parsed.data.data;
    const videoUrl = item.hdplay || item.play || item.wmplay;
    const audioUrl = item.music || item.music_info?.play || null;
    const images: string[] = Array.isArray(item.images) ? item.images.filter((s: any) => typeof s === 'string') : [];
    if (!videoUrl && images.length === 0) return null;

    const title = cleanFilename(item.title || 'TikTok Video');
    const author = item.author?.nickname || item.author?.unique_id || 'TikTok';
    const thumb = item.origin_cover || item.cover || images[0] || null;
    const durationSec = typeof item.duration === 'number' ? item.duration : null;
    const sizeBytes = typeof item.hd_size === 'number' && item.hd_size > 0 ? item.hd_size : typeof item.size === 'number' && item.size > 0 ? item.size : null;

    const formats: FormatOption[] = [];
    if (item.hdplay) {
      formats.push({
        id: '1080p',
        label: 'HD No Watermark (MP4)',
        shortLabel: 'HD MP4',
        category: 'video',
        container: 'mp4',
        resolution: 'HD',
        sourceUrl: item.hdplay,
        sizeBytes: typeof item.hd_size === 'number' && item.hd_size > 0 ? item.hd_size : null,
        directMatch: true,
        needsTool: false,
      });
    }
    if (item.play) {
      formats.push({
        id: '720p',
        label: 'No Watermark (MP4)',
        shortLabel: 'No-WM MP4',
        category: 'video',
        container: 'mp4',
        resolution: 'Standard',
        sourceUrl: item.play,
        sizeBytes: typeof item.size === 'number' && item.size > 0 ? item.size : null,
        directMatch: !item.hdplay,
        needsTool: false,
      });
    }
    if (item.wmplay) {
      formats.push({
        id: '480p',
        label: 'Original With Watermark',
        shortLabel: 'WM MP4',
        category: 'video',
        container: 'mp4',
        sourceUrl: item.wmplay,
        sizeBytes: typeof item.wm_size === 'number' && item.wm_size > 0 ? item.wm_size : null,
        directMatch: false,
        needsTool: false,
      });
    }
    if (audioUrl) {
      formats.push({
        id: 'audio_320',
        label: 'TikTok Sound (MP3)',
        shortLabel: 'MP3 Audio',
        category: 'audio',
        container: 'mp3',
        bitrate: '128 kbps',
        sourceUrl: audioUrl,
        directMatch: true,
        needsTool: false,
      });
    }
    if (images.length > 0) {
      images.slice(0, 6).forEach((imgUrl, idx) => {
        formats.push({
          id: `image_${idx}`,
          label: `Slide Photo #${idx + 1}`,
          shortLabel: `Photo ${idx + 1}`,
          category: 'image',
          container: 'jpg',
          sourceUrl: imgUrl,
          directMatch: idx === 0,
          needsTool: false,
        });
      });
    } else if (thumb) {
      formats.push({
        id: 'image_orig',
        label: 'Cover Thumbnail (Original)',
        shortLabel: 'Cover IMG',
        category: 'image',
        container: 'jpg',
        sourceUrl: thumb,
        directMatch: true,
        needsTool: false,
      });
    }

    const isSlideshow = images.length > 0 && !videoUrl;
    return {
      url: targetUrl,
      platform: 'tiktok',
      platformName: 'TikTok',
      title,
      author,
      durationSec,
      thumbnailUrl: thumb,
      category: isSlideshow ? 'image' : 'video',
      isDirectMedia: true,
      supportsRanges: true,
      contentType: isSlideshow ? 'image/jpeg' : 'video/mp4',
      contentLength: sizeBytes,
      suggestedFilename: `${title}.${isSlideshow ? 'jpg' : 'mp4'}`,
      formats,
      engineUsed: 'tikwm',
      canDownloadDirectly: true,
      note: 'Watermark-free TikTok video and audio streams ready to download.',
    };
  } catch {
    return null;
  }
}

async function tryFxTwitterClient(targetUrl: string): Promise<ProbeResult | null> {
  const tweetId = extractTweetId(targetUrl);
  if (!tweetId) return null;
  try {
    const res = await fetchWithTimeout(
      `https://api.fxtwitter.com/i/status/${tweetId}`,
      {},
      8000
    );
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson || !parsed.data?.tweet) return null;
    const tweet = parsed.data.tweet;
    const videos: any[] = Array.isArray(tweet.media?.videos) ? tweet.media.videos : [];
    const photos: any[] = Array.isArray(tweet.media?.photos) ? tweet.media.photos : [];
    const rawText = typeof tweet.text === 'string' ? tweet.text.replace(/https?:\/\/\S+/g, '').trim() : '';
    const title = cleanFilename(rawText || `X Post ${tweetId}`);
    const author = tweet.author?.name ? `${tweet.author.name} (@${tweet.author.screen_name})` : 'X / Twitter';

    if (videos.length > 0) {
      const first = videos[0];
      const thumb = first.thumbnail_url || photos[0]?.url || null;
      const variants: any[] = Array.isArray(first.variants) ? first.variants : [];
      const mp4Variants = variants
        .filter((v) => typeof v?.url === 'string' && String(v?.content_type || '').includes('mp4'))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

      const formats: FormatOption[] = [];
      if (mp4Variants.length > 0) {
        mp4Variants.slice(0, 4).forEach((v, idx) => {
          const kbps = v.bitrate ? `${Math.round(v.bitrate / 1000)} kbps` : undefined;
          formats.push({
            id: idx === 0 ? '1080p' : idx === 1 ? '720p' : `480p_${idx}`,
            label: idx === 0 ? 'Best Quality MP4' : `MP4 Variant ${idx + 1}`,
            shortLabel: idx === 0 ? 'Best MP4' : kbps || `MP4 ${idx + 1}`,
            category: 'video',
            container: 'mp4',
            bitrate: kbps,
            sourceUrl: v.url,
            directMatch: idx === 0,
            needsTool: false,
          });
        });
      } else if (typeof first.url === 'string') {
        formats.push({
          id: '1080p',
          label: 'Direct Video (MP4)',
          shortLabel: 'HD MP4',
          category: 'video',
          container: 'mp4',
          resolution: first.width && first.height ? `${first.width}×${first.height}` : 'HD',
          sourceUrl: first.url,
          directMatch: true,
          needsTool: false,
        });
      }

      if (thumb) {
        formats.push({
          id: 'image_orig',
          label: 'Video Thumbnail (JPG)',
          shortLabel: 'Cover IMG',
          category: 'image',
          container: 'jpg',
          sourceUrl: thumb,
          directMatch: true,
          needsTool: false,
        });
      }

      if (formats.length === 0) return null;
      return {
        url: targetUrl,
        platform: 'twitter',
        platformName: 'X / Twitter',
        title,
        author,
        durationSec: typeof first.duration === 'number' ? first.duration : null,
        thumbnailUrl: thumb,
        category: 'video',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'video/mp4',
        contentLength: null,
        suggestedFilename: `${title}.mp4`,
        formats,
        engineUsed: 'fxtwitter',
        canDownloadDirectly: true,
        note: 'Direct MP4 video extracted from X / Twitter.',
      };
    }

    if (photos.length > 0) {
      const thumb = photos[0].url;
      const formats: FormatOption[] = photos.slice(0, 6).map((p, idx) => ({
        id: `image_${idx}`,
        label: `Post Photo #${idx + 1}`,
        shortLabel: `Photo ${idx + 1}`,
        category: 'image',
        container: 'jpg',
        resolution: p.width && p.height ? `${p.width}×${p.height}` : 'Original',
        sourceUrl: p.url,
        directMatch: idx === 0,
        needsTool: false,
      }));
      return {
        url: targetUrl,
        platform: 'twitter',
        platformName: 'X / Twitter',
        title,
        author,
        durationSec: null,
        thumbnailUrl: thumb,
        category: 'image',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'image/jpeg',
        contentLength: null,
        suggestedFilename: `${title}.jpg`,
        formats,
        engineUsed: 'fxtwitter',
        canDownloadDirectly: true,
        note: 'Full-resolution image(s) extracted from X / Twitter.',
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function tryPipedYouTubeClient(targetUrl: string): Promise<ProbeResult | null> {
  const videoId = extractYouTubeId(targetUrl);
  if (!videoId) return null;

  for (const base of PIPED_INSTANCES) {
    try {
      const res = await fetchWithTimeout(
        `${base}/streams/${videoId}`,
        {},
        9000
      );
      const parsed = await safeReadJson<any>(res);
      if (!parsed.isJson || !parsed.data || parsed.data.error) continue;
      const d = parsed.data;
      const videoStreams: any[] = Array.isArray(d.videoStreams) ? d.videoStreams : [];
      const audioStreams: any[] = Array.isArray(d.audioStreams) ? d.audioStreams : [];
      const muxed = videoStreams.filter(
        (v) => !v.videoOnly && typeof v.url === 'string' && String(v.mimeType || '').includes('mp4')
      );
      const audioSorted = audioStreams
        .filter((a) => typeof a.url === 'string')
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

      if (muxed.length === 0 && audioSorted.length === 0) continue;

      const title = cleanFilename(d.title || 'YouTube Video');
      const author = d.uploader || 'YouTube';
      const thumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const durationSec = typeof d.duration === 'number' && d.duration > 0 ? d.duration : null;

      const formats: FormatOption[] = [];
      muxed.slice(0, 5).forEach((v, idx) => {
        const len = typeof v.contentLength === 'number' && v.contentLength > 0 ? v.contentLength : null;
        formats.push({
          id: v.quality && !formats.some((f) => f.id === String(v.quality).toLowerCase()) ? String(v.quality).toLowerCase() : `yt_mux_${idx}`,
          label: `MP4 Stream (${v.quality || 'Standard'})`,
          shortLabel: `${v.quality || 'MP4'} MP4`,
          category: 'video',
          container: 'mp4',
          resolution: v.quality || 'MP4',
          fps: typeof v.fps === 'number' ? v.fps : undefined,
          sizeBytes: len,
          sourceUrl: v.url,
          directMatch: idx === 0,
          needsTool: false,
        });
      });

      audioSorted.slice(0, 2).forEach((a, idx) => {
        const len = typeof a.contentLength === 'number' && a.contentLength > 0 ? a.contentLength : null;
        const container = String(a.format || 'm4a').toLowerCase().includes('webm') ? 'webm' : 'm4a';
        formats.push({
          id: idx === 0 ? 'audio_m4a' : 'audio_192',
          label: `Audio (${a.quality || 'Best'})`,
          shortLabel: `${a.quality || 'Audio'} ${container.toUpperCase()}`,
          category: 'audio',
          container,
          bitrate: a.quality || undefined,
          sizeBytes: len,
          sourceUrl: a.url,
          directMatch: idx === 0,
          needsTool: false,
        });
      });

      formats.push({
        id: 'image_orig',
        label: 'HD Thumbnail (JPG)',
        shortLabel: 'Cover IMG',
        category: 'image',
        container: 'jpg',
        resolution: '1280×720',
        sourceUrl: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
        directMatch: true,
        needsTool: false,
      });

      return {
        url: targetUrl,
        platform: 'youtube',
        platformName: 'YouTube',
        title,
        author,
        durationSec,
        thumbnailUrl: thumb,
        category: 'video',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'video/mp4',
        contentLength: formats[0]?.sizeBytes ?? null,
        suggestedFilename: `${title}.mp4`,
        formats,
        engineUsed: 'piped',
        canDownloadDirectly: true,
        note: 'Direct YouTube stream extracted via Piped fallback.',
      };
    } catch {
      // Continue
    }
  }
  return null;
}

async function tryRedditClient(targetUrl: string): Promise<ProbeResult | null> {
  try {
    const u = new URL(targetUrl);
    if (!u.hostname.includes('reddit.com')) return null;
    const jsonUrl = `https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json?raw_json=1`;
    const res = await fetchWithTimeout(jsonUrl, {}, 8000);
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson) return null;
    const post = parsed.data?.[0]?.data?.children?.[0]?.data;
    if (!post) return null;

    const title = cleanFilename(post.title || 'Reddit Media');
    const author = post.author ? `u/${post.author}` : 'Reddit';
    const thumb =
      post.preview?.images?.[0]?.source?.url ||
      (typeof post.thumbnail === 'string' && post.thumbnail.startsWith('http') ? post.thumbnail : null);
    const redditVideo =
      post.secure_media?.reddit_video?.fallback_url || post.media?.reddit_video?.fallback_url;

    if (redditVideo) {
      return {
        url: targetUrl,
        platform: 'reddit',
        platformName: 'Reddit',
        title,
        author,
        durationSec: post.secure_media?.reddit_video?.duration ?? null,
        thumbnailUrl: thumb,
        category: 'video',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: 'video/mp4',
        contentLength: null,
        suggestedFilename: `${title}.mp4`,
        formats: buildFallbackFormats('video', redditVideo, 'mp4', null, thumb),
        engineUsed: 'reddit-json',
        canDownloadDirectly: true,
        note: 'Direct MP4 stream extracted from Reddit post JSON.',
      };
    }

    if (
      typeof post.url_overridden_by_dest === 'string' &&
      /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(post.url_overridden_by_dest)
    ) {
      const imgUrl = post.url_overridden_by_dest;
      const ext = guessMediaExt(imgUrl)?.ext || 'jpg';
      return {
        url: targetUrl,
        platform: 'reddit',
        platformName: 'Reddit',
        title,
        author,
        durationSec: null,
        thumbnailUrl: imgUrl,
        category: 'image',
        isDirectMedia: true,
        supportsRanges: true,
        contentType: `image/${ext === 'jpg' ? 'jpeg' : ext}`,
        contentLength: null,
        suggestedFilename: `${title}.${ext}`,
        formats: buildFallbackFormats('image', imgUrl, ext, null, imgUrl),
        engineUsed: 'reddit-json',
        canDownloadDirectly: true,
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function tryNoEmbedMetadata(
  targetUrl: string
): Promise<{ title?: string; author?: string; thumbnailUrl?: string } | null> {
  try {
    const res = await fetchWithTimeout(
      `https://noembed.com/embed?url=${encodeURIComponent(targetUrl)}`,
      {},
      6500
    );
    const parsed = await safeReadJson<any>(res);
    if (!parsed.isJson || !parsed.data || parsed.data.error) return null;
    return {
      title: typeof parsed.data.title === 'string' ? parsed.data.title : undefined,
      author: typeof parsed.data.author_name === 'string' ? parsed.data.author_name : undefined,
      thumbnailUrl: typeof parsed.data.thumbnail_url === 'string' ? parsed.data.thumbnail_url : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Full client-side extraction pipeline used on static hosting (Cloudflare Workers/Pages)
 * or whenever `/api/probe` returns empty/non-JSON output.
 */
export async function extractMediaClient(
  rawUrl: string,
  customCobaltUrl?: string
): Promise<ProbeResult> {
  const targetUrl = rawUrl.trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    throw new Error('Please enter a valid http:// or https:// media URL.');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  const platform = detectPlatformClient(targetUrl);

  // 1. Direct media or File / Game / App URL
  const extInfo = guessMediaExt(targetUrl);
  if (platform.id === 'direct' && extInfo) {
    const rawName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'download');
    const title = cleanFilename(rawName.replace(/\.[a-z0-9]{2,8}$/i, '') || 'Direct Download');
    let contentLength: number | null = null;
    let supportsRanges = true;
    let contentType =
      extInfo.category === 'audio'
        ? `audio/${extInfo.ext}`
        : extInfo.category === 'image'
        ? `image/${extInfo.ext === 'jpg' ? 'jpeg' : extInfo.ext}`
        : extInfo.category === 'file'
        ? 'application/octet-stream'
        : `video/${extInfo.ext}`;

    // Best-effort quick HEAD check to display real file size & Range support
    try {
      const headRes = await fetchWithTimeout(targetUrl, { method: 'HEAD' }, 3500);
      if (headRes.ok) {
        const cl = headRes.headers.get('content-length');
        if (cl && /^\d+$/.test(cl)) contentLength = Number(cl);
        const ar = (headRes.headers.get('accept-ranges') || '').toLowerCase();
        supportsRanges = ar.includes('bytes');
        const ct = headRes.headers.get('content-type');
        if (ct) contentType = ct;
      }
    } catch {
      // CORS may block HEAD — Turbo downloader handles direct browser fallback automatically
    }

    return {
      url: targetUrl,
      platform: 'direct',
      platformName: 'Direct Link',
      title,
      author: parsedUrl.hostname,
      durationSec: null,
      thumbnailUrl: extInfo.category === 'image' ? targetUrl : null,
      category: extInfo.category,
      isDirectMedia: true,
      supportsRanges,
      contentType,
      contentLength,
      suggestedFilename: `${title}.${extInfo.ext}`,
      formats: buildFallbackFormats(
        extInfo.category,
        targetUrl,
        extInfo.ext,
        contentLength,
        extInfo.category === 'image' ? targetUrl : null
      ),
      engineUsed: 'direct-http',
      canDownloadDirectly: true,
      note:
        extInfo.category === 'file'
          ? `Direct ${extInfo.ext.toUpperCase()} download ready for multi-connection Turbo transfer (with automatic browser fallback if CORS restricts ranges).`
          : undefined,
    };
  }

  // 1b. Non-social URL without obvious extension — quick HEAD check for direct binary/archive/PDF downloads
  if (platform.id === 'direct') {
    try {
      const headRes = await fetchWithTimeout(targetUrl, { method: 'HEAD' }, 4000);
      const ct = (headRes.headers.get('content-type') || '').toLowerCase();
      if (
        headRes.ok &&
        ct &&
        /^(video|audio|image)\/|application\/(octet-stream|zip|x-rar|x-7z|pdf|vnd\.android|x-msdownload|x-apple-diskimage|gzip|x-tar)/i.test(
          ct
        )
      ) {
        const cl = headRes.headers.get('content-length');
        const contentLength = cl && /^\d+$/.test(cl) ? Number(cl) : null;
        const ar = (headRes.headers.get('accept-ranges') || '').toLowerCase();
        const rawName = decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'file');
        const ext = ct.includes('pdf')
          ? 'pdf'
          : ct.includes('android')
          ? 'apk'
          : ct.includes('zip')
          ? 'zip'
          : ct.includes('rar')
          ? 'rar'
          : ct.includes('msdownload')
          ? 'exe'
          : ct.includes('mp4')
          ? 'mp4'
          : ct.includes('mpeg')
          ? 'mp3'
          : 'bin';
        const category: MediaCategory = ct.startsWith('audio/')
          ? 'audio'
          : ct.startsWith('image/')
          ? 'image'
          : ct.startsWith('video/')
          ? 'video'
          : 'file';
        const title = cleanFilename(rawName.replace(/\.[a-z0-9]{2,8}$/i, '') || 'Direct Download');
        return {
          url: targetUrl,
          platform: 'direct',
          platformName: 'Direct Link',
          title,
          author: parsedUrl.hostname,
          durationSec: null,
          thumbnailUrl: category === 'image' ? targetUrl : null,
          category,
          isDirectMedia: true,
          supportsRanges: ar.includes('bytes'),
          contentType: ct,
          contentLength,
          suggestedFilename: `${title}.${ext}`,
          formats: buildFallbackFormats(category, targetUrl, ext, contentLength, category === 'image' ? targetUrl : null),
          engineUsed: 'direct-http',
          canDownloadDirectly: true,
        };
      }
    } catch {
      // Fall through to metadata probe
    }
  }

  // 2. Platform-specific fast CORS-friendly extractors
  if (platform.id === 'tiktok') {
    const tik = await tryTikWmClient(targetUrl);
    if (tik) return tik;
  }
  if (platform.id === 'twitter') {
    const fx = await tryFxTwitterClient(targetUrl);
    if (fx) return fx;
  }
  if (platform.id === 'reddit') {
    const red = await tryRedditClient(targetUrl);
    if (red) return red;
  }
  if (platform.id === 'youtube') {
    const piped = await tryPipedYouTubeClient(targetUrl);
    if (piped) return piped;
  }

  // 3. Cobalt API instances (user custom instance first, then public fallbacks)
  if (platform.id !== 'direct') {
    const cobalt = await tryCobaltClient(targetUrl, platform, customCobaltUrl);
    if (cobalt) return cobalt;
  }

  // 4. Metadata fallback (noembed + YouTube thumbnail) so we never fail with JSON errors
  const meta = await tryNoEmbedMetadata(targetUrl);
  const ytId = platform.id === 'youtube' ? extractYouTubeId(targetUrl) : null;
  const fallbackThumb = meta?.thumbnailUrl || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null);
  const finalTitle = cleanFilename(meta?.title || `${platform.name} Media Link`);

  return {
    url: targetUrl,
    platform: platform.id,
    platformName: platform.name,
    title: finalTitle,
    author: meta?.author || platform.name,
    durationSec: null,
    thumbnailUrl: fallbackThumb,
    category: 'video',
    isDirectMedia: false,
    supportsRanges: false,
    contentType: null,
    contentLength: null,
    suggestedFilename: `${finalTitle}.mp4`,
    formats: buildFallbackFormats('video', null, 'mp4', null, fallbackThumb),
    engineUsed: meta ? 'oembed' : 'client',
    canDownloadDirectly: false,
    note:
      platform.id === 'instagram' || platform.id === 'facebook' || platform.id === 'snapchat' || platform.id === 'linkedin'
        ? `Loaded ${platform.name} link. Public Cobalt instances currently require Turnstile/API auth — add your own Cobalt API URL in Settings for instant browser downloads, or run Salman Jatt PC Setup (yt-dlp).`
        : `Metadata loaded cleanly via browser fallback. To download full 4K/HD streams, add a personal Cobalt API URL in Settings or use the PC Setup (yt-dlp).`,
  };
}

/**
 * Triggers a safe browser download via anchor click (avoids window.open).
 */
export function triggerClientDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => a.remove(), 250);
}
