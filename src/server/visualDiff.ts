import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import type { VisualComparisonSummary, VisualDiffItem } from '../shared/types';
import {
  SCANS_DIR,
  listPagesForScan,
  listScreenshotsForScan,
  saveVisualComparison,
} from './db';
import { assertPathWithin, sanitizeFilename } from './security';

export function padPngToDimensions(src: PNG, targetWidth: number, targetHeight: number): PNG {
  if (src.width === targetWidth && src.height === targetHeight) {
    return src;
  }
  const padded = new PNG({ width: targetWidth, height: targetHeight, fill: true });
  // Fill with subtle neutral gray background so added canvas space is distinct
  for (let i = 0; i < padded.data.length; i += 4) {
    padded.data[i] = 241;
    padded.data[i + 1] = 245;
    padded.data[i + 2] = 249;
    padded.data[i + 3] = 255;
  }
  PNG.bitblt(src, padded, 0, 0, src.width, src.height, 0, 0);
  return padded;
}

export function diffPngBuffers(
  baselineBuf: Buffer,
  currentBuf: Buffer,
  pixelThreshold = 0.12
): {
  diffBuffer: Buffer;
  diffPixels: number;
  totalPixels: number;
  changedPercent: number;
  baselineDims: { width: number; height: number };
  currentDims: { width: number; height: number };
  sizeMismatch: boolean;
} {
  const basePng = PNG.sync.read(baselineBuf);
  const currPng = PNG.sync.read(currentBuf);

  const width = Math.max(basePng.width, currPng.width);
  const height = Math.max(basePng.height, currPng.height);
  const sizeMismatch = basePng.width !== currPng.width || basePng.height !== currPng.height;

  const baseNorm = padPngToDimensions(basePng, width, height);
  const currNorm = padPngToDimensions(currPng, width, height);
  const diffPng = new PNG({ width, height });

  const diffPixels = pixelmatch(
    baseNorm.data,
    currNorm.data,
    diffPng.data,
    width,
    height,
    {
      threshold: pixelThreshold,
      includeAA: false,
      diffColor: [220, 38, 38],
      alpha: 0.2,
    }
  );

  const totalPixels = width * height;
  const changedPercent = totalPixels > 0 ? Number(((diffPixels / totalPixels) * 100).toFixed(2)) : 0;

  return {
    diffBuffer: PNG.sync.write(diffPng),
    diffPixels,
    totalPixels,
    changedPercent,
    baselineDims: { width: basePng.width, height: basePng.height },
    currentDims: { width: currPng.width, height: currPng.height },
    sizeMismatch,
  };
}

function getNormalizedPathKey(normalizedUrl: string): string {
  try {
    const u = new URL(normalizedUrl);
    let p = u.pathname;
    if (p.startsWith('/sandbox/v1')) p = p.slice('/sandbox/v1'.length) || '/';
    if (p.startsWith('/sandbox/v2')) p = p.slice('/sandbox/v2'.length) || '/';
    return `${p}${u.search}`;
  } catch {
    return normalizedUrl;
  }
}

export function runVisualComparison(
  baselineScanId: string,
  currentScanId: string,
  thresholdPercent = 0.5
): VisualComparisonSummary {
  const basePages = listPagesForScan(baselineScanId);
  const currPages = listPagesForScan(currentScanId);
  const baseShots = listScreenshotsForScan(baselineScanId).filter(
    (s) => s.screenshotType === 'full-page' || s.screenshotType === 'viewport'
  );
  const currShots = listScreenshotsForScan(currentScanId).filter(
    (s) => s.screenshotType === 'full-page' || s.screenshotType === 'viewport'
  );

  const basePageById = new Map(basePages.map((p) => [p.id, p]));
  const currPageById = new Map(currPages.map((p) => [p.id, p]));

  type ShotKeyEntry = {
    pageSlug: string;
    normalizedUrl: string;
    viewportKey: VisualDiffItem['viewportKey'];
    screenshotType: string;
    shotId: string;
    filename: string;
    filePath: string;
    scanId: string;
  };

  const baseMap = new Map<string, ShotKeyEntry>();
  for (const s of baseShots) {
    const page = basePageById.get(s.pageId);
    if (!page || s.format !== 'png') continue;
    const key = `${getNormalizedPathKey(page.normalizedUrl)}::${s.viewportKey}::${s.screenshotType}`;
    const fullPath = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, baselineScanId, s.relativePath));
    baseMap.set(key, {
      pageSlug: page.slug,
      normalizedUrl: page.normalizedUrl,
      viewportKey: s.viewportKey,
      screenshotType: s.screenshotType,
      shotId: s.id,
      filename: s.filename,
      filePath: fullPath,
      scanId: baselineScanId,
    });
  }

  const currMap = new Map<string, ShotKeyEntry>();
  for (const s of currShots) {
    const page = currPageById.get(s.pageId);
    if (!page || s.format !== 'png') continue;
    const key = `${getNormalizedPathKey(page.normalizedUrl)}::${s.viewportKey}::${s.screenshotType}`;
    const fullPath = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, currentScanId, s.relativePath));
    currMap.set(key, {
      pageSlug: page.slug,
      normalizedUrl: page.normalizedUrl,
      viewportKey: s.viewportKey,
      screenshotType: s.screenshotType,
      shotId: s.id,
      filename: s.filename,
      filePath: fullPath,
      scanId: currentScanId,
    });
  }

  const diffDir = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, currentScanId, 'diffs'));
  fs.mkdirSync(diffDir, { recursive: true });

  const allKeys = new Set([...baseMap.keys(), ...currMap.keys()]);
  const items: VisualDiffItem[] = [];
  let matchedCount = 0;
  let changedCount = 0;
  let missingInCurrentCount = 0;
  let newInCurrentCount = 0;

  for (const key of allKeys) {
    const base = baseMap.get(key);
    const curr = currMap.get(key);
    const itemId = crypto.randomUUID().slice(0, 12);

    if (base && !curr) {
      missingInCurrentCount += 1;
      items.push({
        id: itemId,
        pageSlug: base.pageSlug,
        normalizedUrl: base.normalizedUrl,
        viewportKey: base.viewportKey,
        screenshotType: base.screenshotType,
        status: 'missing-in-current',
        baselineScreenshotUrl: `/api/scans/${baselineScanId}/files/${encodeURIComponent(base.filename)}`,
        currentScreenshotUrl: null,
        diffImageUrl: null,
        diffPixels: 0,
        totalPixels: 0,
        changedPercent: 0,
        exceedsThreshold: false,
        baselineDims: null,
        currentDims: null,
      });
      continue;
    }

    if (!base && curr) {
      newInCurrentCount += 1;
      items.push({
        id: itemId,
        pageSlug: curr.pageSlug,
        normalizedUrl: curr.normalizedUrl,
        viewportKey: curr.viewportKey,
        screenshotType: curr.screenshotType,
        status: 'new-in-current',
        baselineScreenshotUrl: null,
        currentScreenshotUrl: `/api/scans/${currentScanId}/files/${encodeURIComponent(curr.filename)}`,
        diffImageUrl: null,
        diffPixels: 0,
        totalPixels: 0,
        changedPercent: 0,
        exceedsThreshold: false,
        baselineDims: null,
        currentDims: null,
      });
      continue;
    }

    if (base && curr && fs.existsSync(base.filePath) && fs.existsSync(curr.filePath)) {
      const baseBuf = fs.readFileSync(base.filePath);
      const currBuf = fs.readFileSync(curr.filePath);
      const diff = diffPngBuffers(baseBuf, currBuf);

      const diffFilename = sanitizeFilename(
        `diff_${curr.pageSlug}_${curr.viewportKey}_${curr.screenshotType}_${baselineScanId.slice(0, 6)}.png`
      );
      const diffFullPath = assertPathWithin(diffDir, path.join(diffDir, diffFilename));
      fs.writeFileSync(diffFullPath, diff.diffBuffer);

      const exceedsThreshold = diff.changedPercent >= thresholdPercent;
      if (exceedsThreshold) {
        changedCount += 1;
      } else {
        matchedCount += 1;
      }

      items.push({
        id: itemId,
        pageSlug: curr.pageSlug,
        normalizedUrl: curr.normalizedUrl,
        viewportKey: curr.viewportKey,
        screenshotType: curr.screenshotType,
        status: exceedsThreshold
          ? diff.sizeMismatch
            ? 'size-mismatch'
            : 'changed'
          : 'matched',
        baselineScreenshotUrl: `/api/scans/${baselineScanId}/files/${encodeURIComponent(base.filename)}`,
        currentScreenshotUrl: `/api/scans/${currentScanId}/files/${encodeURIComponent(curr.filename)}`,
        diffImageUrl: `/api/scans/${currentScanId}/diffs/${encodeURIComponent(diffFilename)}`,
        diffPixels: diff.diffPixels,
        totalPixels: diff.totalPixels,
        changedPercent: diff.changedPercent,
        exceedsThreshold,
        baselineDims: diff.baselineDims,
        currentDims: diff.currentDims,
      });
    }
  }

  const summary: VisualComparisonSummary = {
    id: `cmp_${baselineScanId.slice(0, 8)}_${currentScanId.slice(0, 8)}`,
    baselineScanId,
    currentScanId,
    thresholdPercent,
    createdAt: new Date().toISOString(),
    matchedCount,
    changedCount,
    missingInCurrentCount,
    newInCurrentCount,
    items: items.sort((a, b) => b.changedPercent - a.changedPercent),
  };

  saveVisualComparison(summary);
  return summary;
}
