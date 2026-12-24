import JSZip from 'jszip';
import {
  buildBackgroundJs,
  buildContentScript,
  buildManifestJson,
  buildPageBridgeJs,
  buildPopupHtml,
  buildPopupJs,
  buildReadme,
  buildUserscriptSource,
  normalizeExtensionOrigin,
} from './extensionCode';

async function fetchIconBytes(): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch('/pwa-192x192.png');
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('image/png')) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function generateExtensionZipBlob(
  rawOrigin?: string,
  includePcScripts = false
): Promise<Blob> {
  const appOrigin = normalizeExtensionOrigin(rawOrigin);
  const iconBytes = await fetchIconBytes();
  const hasIcon = Boolean(iconBytes && iconBytes.byteLength > 0);

  const zip = new JSZip();
  zip.file('manifest.json', buildManifestJson(appOrigin, hasIcon));
  zip.file('page-bridge.js', buildPageBridgeJs());
  zip.file('background.js', buildBackgroundJs(appOrigin));
  zip.file('content.js', buildContentScript(appOrigin));
  zip.file('popup.html', buildPopupHtml());
  zip.file('popup.js', buildPopupJs(appOrigin));
  zip.file('README.txt', buildReadme(appOrigin));

  if (hasIcon && iconBytes) {
    zip.file('icon-192.png', iconBytes);
  }

  if (includePcScripts) {
    zip.file('Open-Salman-Jatt.url', `[InternetShortcut]\r\nURL=${appOrigin}\r\n`);
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: 'application/zip',
  });
}

export async function downloadExtensionZip(rawOrigin?: string): Promise<void> {
  const blob = await generateExtensionZipBlob(rawOrigin, false);
  triggerBlobDownload(blob, 'salman-jatt-extension.zip');
}

export async function downloadPcSetupZip(rawOrigin?: string): Promise<void> {
  const blob = await generateExtensionZipBlob(rawOrigin, true);
  triggerBlobDownload(blob, 'salman-jatt-pc-setup.zip');
}

export function downloadUserscript(rawOrigin?: string): void {
  const appOrigin = normalizeExtensionOrigin(rawOrigin);
  const script = buildUserscriptSource(appOrigin);
  const blob = new Blob([script], { type: 'text/javascript;charset=utf-8' });
  triggerBlobDownload(blob, 'salman-jatt.user.js');
}
