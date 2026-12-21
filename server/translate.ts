import 'dotenv/config';
import { spawn } from 'node:child_process';
import { GoogleGenAI } from '@google/genai';
import type { DubLanguageOption, DubVoiceOption } from '../src/types.ts';

// Module-scope Gemini clients (server-side only; never expose GEMINI_API_KEY to clients)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Audio transcription and TTS require v1beta (@google/genai >= 3.0 defaults to v1).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const DUB_LANGUAGES: DubLanguageOption[] = [
  { code: 'en-US', name: 'English', nativeName: 'English' },
  { code: 'ur-PK', name: 'Urdu', nativeName: 'اردو' },
  { code: 'hi-IN', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ar-SA', name: 'Arabic', nativeName: 'العربية' },
  { code: 'pa-PK', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ / پنجابی' },
  { code: 'es-ES', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr-FR', name: 'French', nativeName: 'Français' },
  { code: 'de-DE', name: 'German', nativeName: 'Deutsch' },
  { code: 'tr-TR', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'pt-BR', name: 'Portuguese', nativeName: 'Português' },
  { code: 'zh-CN', name: 'Chinese', nativeName: '中文' },
  { code: 'ja-JP', name: 'Japanese', nativeName: '日本語' },
  { code: 'ko-KR', name: 'Korean', nativeName: '한국어' },
  { code: 'ru-RU', name: 'Russian', nativeName: 'Русский' },
  { code: 'id-ID', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'bn-BD', name: 'Bengali', nativeName: 'বাংলা' },
  { code: 'it-IT', name: 'Italian', nativeName: 'Italiano' },
  { code: 'fa-IR', name: 'Persian', nativeName: 'فارسی' },
];

export const DUB_VOICES: DubVoiceOption[] = [
  { id: 'Kore', label: 'Kore', description: 'Clear & balanced' },
  { id: 'Puck', label: 'Puck', description: 'Warm & upbeat' },
  { id: 'Charon', label: 'Charon', description: 'Deep narrator' },
  { id: 'Fenrir', label: 'Fenrir', description: 'Crisp & energetic' },
  { id: 'Zephyr', label: 'Zephyr', description: 'Smooth & calm' },
];

const LANGUAGE_MAP = new Map(DUB_LANGUAGES.map((l) => [l.code, l]));
const VOICE_SET = new Set(DUB_VOICES.map((v) => v.id));

export const MAX_DUB_TEXT_CHARS = 3500;
export const MAX_DUB_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB compressed MP3 payload limit
export const MAX_DUB_DURATION_SEC = 180; // Cap extracted clip at 3 minutes for responsive dubbing

export function resolveDubLanguage(rawCode: unknown): DubLanguageOption {
  const code = String(rawCode || 'en-US').trim();
  const exact = LANGUAGE_MAP.get(code);
  if (exact) return exact;
  // Support matching by language prefix or English name (e.g. "en", "english", "urdu")
  const lower = code.toLowerCase();
  for (const lang of DUB_LANGUAGES) {
    if (
      lang.code.toLowerCase().startsWith(lower + '-') ||
      lang.code.toLowerCase() === lower ||
      lang.name.toLowerCase() === lower
    ) {
      return lang;
    }
  }
  return DUB_LANGUAGES[0];
}

export function resolveDubVoice(rawVoice: unknown): DubVoiceOption['id'] {
  const voice = String(rawVoice || 'Kore').trim() as DubVoiceOption['id'];
  return VOICE_SET.has(voice) ? voice : 'Kore';
}

export function ensureGeminiConfigured() {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
    const err = new Error(
      'Audio translation service is not configured on this server (missing GEMINI_API_KEY).'
    );
    (err as any).statusCode = 503;
    throw err;
  }
}

export function formatGeminiError(err: any): { status: number; message: string } {
  const raw = String(err?.message || 'Audio translation failed.');
  const statusHint = Number(err?.statusCode || err?.status || 0);
  if (statusHint === 503 || /GEMINI_API_KEY/i.test(raw)) {
    return { status: 503, message: raw };
  }
  if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(raw)) {
    return {
      status: 429,
      message: 'Audio translation quota is temporarily busy. Please try again in a moment.',
    };
  }
  if (/401|403|API_KEY_INVALID|permission/i.test(raw)) {
    return {
      status: 403,
      message: 'Server audio translation credentials were rejected by the provider.',
    };
  }
  return {
    status: statusHint >= 400 && statusHint < 600 ? statusHint : 500,
    message: raw.length > 260 ? raw.slice(0, 260) + '…' : raw,
  };
}

function runSpawn(cmd: string, args: string[], timeoutMs = 120000): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGTERM');
      reject(new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split('\n').pop() || `${cmd} exited with code ${code}`));
    });
  });
}

export async function extractCompressedAudio(
  inputPath: string,
  outputMp3Path: string,
  maxDurationSec = MAX_DUB_DURATION_SEC
): Promise<void> {
  await runSpawn(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-t',
      String(Math.max(10, Math.min(300, maxDurationSec))),
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '48k',
      '-f',
      'mp3',
      outputMp3Path,
    ],
    120000
  );
}

export async function convertWavToMp3(wavPath: string, mp3Path: string): Promise<void> {
  await runSpawn(
    'ffmpeg',
    ['-y', '-i', wavPath, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', mp3Path],
    90000
  );
}

export async function muxDubbedAudioIntoVideo(
  videoPath: string,
  dubWavPath: string,
  outMp4Path: string
): Promise<void> {
  try {
    await runSpawn(
      'ffmpeg',
      [
        '-y',
        '-i',
        videoPath,
        '-i',
        dubWavPath,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-shortest',
        '-movflags',
        '+faststart',
        outMp4Path,
      ],
      120000
    );
  } catch {
    // Re-encode video stream when source codec cannot be stream-copied into MP4
    await runSpawn(
      'ffmpeg',
      [
        '-y',
        '-i',
        videoPath,
        '-i',
        dubWavPath,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-shortest',
        '-movflags',
        '+faststart',
        outMp4Path,
      ],
      180000
    );
  }
}

export async function transcribeAudioBuffer(audioBuf: Buffer, mimeType = 'audio/mp3'): Promise<string> {
  ensureGeminiConfigured();
  if (audioBuf.length === 0) {
    throw new Error('Extracted audio track is empty.');
  }
  if (audioBuf.length > MAX_DUB_AUDIO_BYTES) {
    throw new Error('Audio clip exceeds the 25 MB translation limit. Try a shorter video or audio clip.');
  }

  const base64Audio = audioBuf.toString('base64');
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: base64Audio,
        mime_type: mimeType,
      },
      {
        type: 'text',
        text: 'Transcribe the spoken words in this audio accurately in its original language. Return only the transcript text.',
      },
    ],
    store: false,
  });

  const transcript = (interaction.output_text || '').trim();
  if (!transcript) {
    throw new Error('No clear speech could be detected in this audio track.');
  }
  return transcript;
}

export async function translateTranscript(text: string, targetLang: DubLanguageOption): Promise<string> {
  ensureGeminiConfigured();
  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error('There is no text to translate.');
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: `You are a natural voice-over translator. Translate the user's transcript into ${targetLang.name} (${targetLang.nativeName}). Keep the tone, emotion, and meaning faithful so it sounds smooth when read aloud as dubbed video audio. Output ONLY the translated spoken script — no quotes, no headings, no explanations, no markdown.`,
    input: cleaned,
    generation_config: {
      thinking_level: 'low',
    },
    store: false,
  });

  const translated = (interaction.output_text || '').trim();
  if (!translated) {
    throw new Error(`Could not translate this script into ${targetLang.name}.`);
  }
  return translated;
}

export async function synthesizeSpeechWav(
  text: string,
  targetLang: DubLanguageOption,
  voice: DubVoiceOption['id']
): Promise<Buffer> {
  ensureGeminiConfigured();
  const spokenText = text.trim().slice(0, MAX_DUB_TEXT_CHARS);
  if (!spokenText) {
    throw new Error('No translated script available to speak.');
  }

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: spokenText,
        annotations: [
          {
            type: 'speech_metadata',
            style: `Clear, natural, engaging video dubbing narrator speaking ${targetLang.name}`,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: targetLang.code,
          voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Voice synthesis returned empty audio.');
  }

  // Unary default from gemini-3.8-flash-lite-tts is a complete RIFF WAV file (24kHz mono 16-bit).
  return Buffer.from(audio.data, 'base64');
}
