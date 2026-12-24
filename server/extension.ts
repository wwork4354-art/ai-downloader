import fs from 'node:fs';
import path from 'node:path';
import { buildZipBuffer, type ZipEntry } from './zip.ts';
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
} from '../src/lib/extensionCode.ts';

export function normalizeAppOrigin(rawOrigin: string): string {
  return normalizeExtensionOrigin(rawOrigin);
}

export function buildUserscript(appOrigin: string): string {
  return buildUserscriptSource(normalizeAppOrigin(appOrigin));
}

function buildExtensionEntries(safeOrigin: string): ZipEntry[] {
  const iconPath = path.resolve(process.cwd(), 'public', 'pwa-192x192.png');
  const hasIcon = fs.existsSync(iconPath);

  const entries: ZipEntry[] = [
    { name: 'manifest.json', content: buildManifestJson(safeOrigin, hasIcon) },
    { name: 'page-bridge.js', content: buildPageBridgeJs() },
    { name: 'background.js', content: buildBackgroundJs(safeOrigin) },
    { name: 'content.js', content: buildContentScript(safeOrigin) },
    { name: 'popup.html', content: buildPopupHtml() },
    { name: 'popup.js', content: buildPopupJs(safeOrigin) },
    { name: 'README.txt', content: buildReadme(safeOrigin) },
  ];

  if (hasIcon) {
    entries.push({
      name: 'icon-192.png',
      content: fs.readFileSync(iconPath),
    });
  }

  return entries;
}

export function buildExtensionZip(appOrigin: string): Buffer {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  const rawEntries = buildExtensionEntries(safeOrigin);
  return buildZipBuffer(
    rawEntries.map((e) => ({ name: `salman-jatt-extension/${e.name}`, content: e.content }))
  );
}

export function buildPcSetupZip(appOrigin: string): Buffer {
  const safeOrigin = normalizeAppOrigin(appOrigin);
  const safeUrl = new URL(safeOrigin).origin;
  const rawEntries = buildExtensionEntries(safeUrl);
  const shortcutUrl = `[InternetShortcut]\r\nURL=${safeUrl}\r\n`;

  const entries: ZipEntry[] = [
    { name: 'Salman-Jatt-PC/Open-Salman-Jatt.url', content: shortcutUrl },
    ...rawEntries.map((e) => ({ name: `Salman-Jatt-PC/extension/${e.name}`, content: e.content })),
  ];

  return buildZipBuffer(entries);
}
