import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { PNG } from 'pngjs';
import type {
  FindingRecord,
  InteractionRecord,
  PagePerformanceMetrics,
  PageRecord,
  PageSeoSnapshot,
  ScanConfig,
  ScanRecord,
  ScreenshotRecord,
} from '../shared/types';
import {
  SCANS_DIR,
  createScanRecord,
  getScanById,
  insertFindingRecord,
  insertInteractionRecord,
  insertScanEvent,
  insertScreenshotRecord,
  listFindingsForScan,
  listPagesForScan,
  updateScanFields,
  upsertPageRecord,
} from './db';
import { assertPathWithin, sanitizeFilename, validateExternalUrl } from './security';
import {
  extractSitemapUrls,
  inferPageType,
  isAllowedByRobots,
  isUrlAllowedByScope,
  makePageSlug,
  normalizeUrl,
  parseRobotsTxt,
  type RobotsRules,
} from './urlUtils';
import { runVisualComparison } from './visualDiff';

const DEFAULT_CHROMIUM_PATH = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

interface ActiveJobControl {
  paused: boolean;
  cancelled: boolean;
}

const activeJobs = new Map<string, ActiveJobControl>();

function getChromiumExecutablePath(): string | undefined {
  if (process.env.CHROMIUM_EXECUTABLE_PATH && fs.existsSync(process.env.CHROMIUM_EXECUTABLE_PATH)) {
    return process.env.CHROMIUM_EXECUTABLE_PATH;
  }
  if (fs.existsSync(DEFAULT_CHROMIUM_PATH)) {
    return DEFAULT_CHROMIUM_PATH;
  }
  return undefined;
}

function getAxeCoreSource(): string {
  const axePath = path.resolve(process.cwd(), 'node_modules/axe-core/axe.min.js');
  if (fs.existsSync(axePath)) {
    return fs.readFileSync(axePath, 'utf-8');
  }
  return '';
}

const AXE_SOURCE_CACHE = getAxeCoreSource();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitWhilePaused(scanId: string, control: ActiveJobControl): Promise<void> {
  while (control.paused && !control.cancelled) {
    await sleep(250);
  }
  if (!control.cancelled) {
    const scan = getScanById(scanId);
    if (scan && scan.status === 'paused') {
      updateScanFields(scanId, { status: 'running' });
    }
  }
}

export function pauseScan(scanId: string): boolean {
  const ctrl = activeJobs.get(scanId);
  if (!ctrl) return false;
  ctrl.paused = true;
  updateScanFields(scanId, { status: 'paused' });
  insertScanEvent(scanId, 'info', 'Scan paused by user.');
  return true;
}

export function resumeScan(scanId: string): boolean {
  const ctrl = activeJobs.get(scanId);
  if (!ctrl) return false;
  ctrl.paused = false;
  updateScanFields(scanId, { status: 'running' });
  insertScanEvent(scanId, 'info', 'Scan resumed by user.');
  return true;
}

export function cancelScan(scanId: string): boolean {
  const ctrl = activeJobs.get(scanId);
  if (!ctrl) return false;
  ctrl.cancelled = true;
  ctrl.paused = false;
  updateScanFields(scanId, { status: 'cancelled', completedAt: new Date().toISOString(), currentUrl: null });
  insertScanEvent(scanId, 'warning', 'Scan cancelled by user. Completed page evidence retained.');
  return true;
}

async function safeFetchText(
  urlStr: string,
  targetMode: ScanConfig['targetMode'],
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; text: string }> {
  if (targetMode === 'external') {
    const check = await validateExternalUrl(urlStr);
    if (!check.valid) return { ok: false, status: 0, text: '' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(urlStr, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'SiteScope-Crawler/1.0 (+local-audit)' },
    });
    if (targetMode === 'external' && res.url) {
      const finalCheck = await validateExternalUrl(res.url);
      if (!finalCheck.valid) return { ok: false, status: 0, text: '' };
    }
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch {
    return { ok: false, status: 0, text: '' };
  } finally {
    clearTimeout(timer);
  }
}

async function checkLinkStatus(
  urlStr: string,
  targetMode: ScanConfig['targetMode']
): Promise<{ status: number | null; ok: boolean; reason: string }> {
  if (targetMode === 'external') {
    const valid = await validateExternalUrl(urlStr);
    if (!valid.valid) {
      return { status: null, ok: true, reason: 'Skipped restricted host' };
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(urlStr, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'SiteScope-LinkCheck/1.0' },
    });
    if (res.status === 405 || res.status === 501) {
      const getRes = await fetch(urlStr, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'SiteScope-LinkCheck/1.0' },
      });
      return { status: getRes.status, ok: getRes.status < 400, reason: `HTTP ${getRes.status}` };
    }
    return { status: res.status, ok: res.status < 400, reason: `HTTP ${res.status}` };
  } catch (err) {
    return { status: null, ok: false, reason: err instanceof Error ? err.message : 'Request failed' };
  } finally {
    clearTimeout(timer);
  }
}

export async function startScanJob(targetUrl: string, config: ScanConfig): Promise<ScanRecord> {
  const scanId = `scan_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const normalizedTarget = normalizeUrl(targetUrl, config.queryParamPolicy);

  const scan: ScanRecord = {
    id: scanId,
    targetUrl: normalizedTarget,
    status: 'discovering',
    config,
    startedAt: new Date().toISOString(),
    completedAt: null,
    totalDiscovered: 0,
    totalQueued: 0,
    totalProcessed: 0,
    totalCaptured: 0,
    totalFailed: 0,
    totalSkipped: 0,
    totalScreenshots: 0,
    totalFindings: 0,
    currentUrl: normalizedTarget,
    errorMessage: null,
    baselineScanId: config.baselineScanId ?? null,
  };

  createScanRecord(scan);
  const scanDir = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, scanId));
  fs.mkdirSync(path.join(scanDir, 'screenshots'), { recursive: true });

  const control: ActiveJobControl = { paused: false, cancelled: false };
  activeJobs.set(scanId, control);

  insertScanEvent(scanId, 'info', `Scan initialized for ${normalizedTarget} (mode: ${config.targetMode}).`, normalizedTarget);

  // Run asynchronously in background without blocking API response
  void executeScan(scanId, normalizedTarget, config, control).finally(() => {
    activeJobs.delete(scanId);
  });

  return scan;
}

interface QueueItem {
  pageId: string;
  slug: string;
  originalUrl: string;
  normalizedUrl: string;
  depth: number;
  discoverySource: string;
  discoveredFrom: string | null;
}

async function executeScan(
  scanId: string,
  rootUrl: string,
  config: ScanConfig,
  control: ActiveJobControl
): Promise<void> {
  const scanDir = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, scanId));
  const shotsDir = path.join(scanDir, 'screenshots');
  const seenNormalized = new Set<string>();
  const queue: QueueItem[] = [];
  let pageSeq = 0;

  let totalCaptured = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalProcessed = 0;
  let totalScreenshots = 0;
  let totalFindings = 0;

  const syncCounters = (currentUrl: string | null = null): void => {
    updateScanFields(scanId, {
      totalDiscovered: seenNormalized.size,
      totalQueued: queue.length,
      totalProcessed,
      totalCaptured,
      totalFailed,
      totalSkipped,
      totalScreenshots,
      totalFindings,
      currentUrl,
    });
  };

  const recordFinding = (f: Omit<FindingRecord, 'id' | 'scanId' | 'createdAt'>): void => {
    totalFindings += 1;
    insertFindingRecord({
      ...f,
      id: `fnd_${crypto.randomBytes(4).toString('hex')}`,
      scanId,
      createdAt: new Date().toISOString(),
    });
  };

  let robotsRules: RobotsRules = { disallows: [], allows: [], sitemaps: [] };

  const enqueueUrl = (
    rawUrl: string,
    depth: number,
    discoverySource: string,
    discoveredFrom: string | null
  ): boolean => {
    let norm: string;
    try {
      norm = normalizeUrl(rawUrl, config.queryParamPolicy);
    } catch {
      return false;
    }

    if (seenNormalized.has(norm)) return false;

    const scope = isUrlAllowedByScope(norm, rootUrl, config);
    if (!scope.allowed) return false;

    const parsed = new URL(norm);
    if (config.respectRobotsTxt && !isAllowedByRobots(parsed.pathname, robotsRules)) {
      seenNormalized.add(norm);
      pageSeq += 1;
      totalSkipped += 1;
      upsertPageRecord({
        id: `pg_${pageSeq}_${crypto.randomBytes(3).toString('hex')}`,
        scanId,
        slug: makePageSlug(pageSeq, norm),
        originalUrl: rawUrl,
        normalizedUrl: norm,
        finalUrl: null,
        canonicalUrl: null,
        title: null,
        httpStatus: null,
        pageType: null,
        discoverySource,
        discoveredFrom,
        crawlDepth: depth,
        status: 'excluded',
        errorDetails: 'Excluded by robots.txt policy.',
        processingMs: null,
        consoleErrors: [],
        failedRequests: [],
        brokenLinks: [],
        brokenImages: [],
        seo: null,
        performance: null,
      });
      insertScanEvent(scanId, 'info', 'Skipped URL disallowed by robots.txt.', norm);
      return false;
    }

    if (queue.length + totalProcessed >= config.maxPages) {
      return false;
    }

    seenNormalized.add(norm);
    pageSeq += 1;
    const pageId = `pg_${pageSeq}_${crypto.randomBytes(3).toString('hex')}`;
    const slug = makePageSlug(pageSeq, norm);

    upsertPageRecord({
      id: pageId,
      scanId,
      slug,
      originalUrl: rawUrl,
      normalizedUrl: norm,
      finalUrl: null,
      canonicalUrl: null,
      title: null,
      httpStatus: null,
      pageType: null,
      discoverySource,
      discoveredFrom,
      crawlDepth: depth,
      status: 'queued',
      errorDetails: null,
      processingMs: null,
      consoleErrors: [],
      failedRequests: [],
      brokenLinks: [],
      brokenImages: [],
      seo: null,
      performance: null,
    });

    queue.push({ pageId, slug, originalUrl: rawUrl, normalizedUrl: norm, depth, discoverySource, discoveredFrom });
    return true;
  };

  let browser: Browser | null = null;

  try {
    const parsedRoot = new URL(rootUrl);
    const robotsUrl =
      config.targetMode === 'external'
        ? `${parsedRoot.origin}/robots.txt`
        : `${parsedRoot.origin}/sandbox/robots.txt`;

    // 1. Check robots.txt
    if (config.respectRobotsTxt || config.useSitemap) {
      const robotsRes = await safeFetchText(robotsUrl, config.targetMode);
      if (robotsRes.ok && robotsRes.text.trim()) {
        robotsRules = parseRobotsTxt(robotsRes.text);
        insertScanEvent(
          scanId,
          'discovery',
          `Parsed robots.txt (${robotsRules.disallows.length} disallow rules, ${robotsRules.sitemaps.length} sitemap declarations).`,
          robotsUrl
        );
      }
    }

    // Seed root URL first
    enqueueUrl(rootUrl, 0, 'seed', null);

    // 2. Sitemap discovery
    if (config.useSitemap && !control.cancelled) {
      const sitemapCandidates = new Set<string>(robotsRules.sitemaps);
      if (config.targetMode === 'external') {
        sitemapCandidates.add(`${parsedRoot.origin}/sitemap.xml`);
      } else {
        const versionSeg = config.targetMode === 'sandbox-v2' ? 'v2' : 'v1';
        sitemapCandidates.add(`${parsedRoot.origin}/sandbox/${versionSeg}/sitemap.xml`);
      }

      const visitedSitemaps = new Set<string>();
      const sitemapQueue = [...sitemapCandidates];
      while (sitemapQueue.length > 0 && visitedSitemaps.size < 6 && !control.cancelled) {
        const smUrl = sitemapQueue.shift()!;
        if (visitedSitemaps.has(smUrl)) continue;
        visitedSitemaps.add(smUrl);
        const smRes = await safeFetchText(smUrl, config.targetMode);
        if (!smRes.ok || !smRes.text.includes('<')) continue;
        const { urls, nestedSitemaps } = extractSitemapUrls(smRes.text);
        for (const nested of nestedSitemaps.slice(0, 5)) {
          if (!visitedSitemaps.has(nested)) sitemapQueue.push(nested);
        }
        let added = 0;
        for (const u of urls) {
          if (enqueueUrl(u, 1, 'sitemap', smUrl)) {
            added += 1;
          }
        }
        if (added > 0) {
          insertScanEvent(scanId, 'discovery', `Imported ${added} eligible URLs from sitemap.`, smUrl);
        }
      }
    }

    updateScanFields(scanId, { status: 'running' });
    syncCounters(queue[0]?.normalizedUrl ?? rootUrl);

    // 3. Launch headless Chromium
    const executablePath = getChromiumExecutablePath();
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });

    const enabledViewports = config.viewports.filter((v) => v.enabled);
    const viewportsToCapture =
      enabledViewports.length > 0
        ? enabledViewports
        : [{ key: 'desktop' as const, label: 'Desktop', width: 1440, height: 900, enabled: true }];

    const primaryViewport = viewportsToCapture[0];

    // 4. Process crawl queue one page at a time with full error isolation
    while (queue.length > 0) {
      if (control.cancelled) break;
      await waitWhilePaused(scanId, control);
      if (control.cancelled) break;

      const item = queue.shift()!;
      const startTime = Date.now();
      syncCounters(item.normalizedUrl);

      const pageRecord: PageRecord = {
        id: item.pageId,
        scanId,
        slug: item.slug,
        originalUrl: item.originalUrl,
        normalizedUrl: item.normalizedUrl,
        finalUrl: null,
        canonicalUrl: null,
        title: null,
        httpStatus: null,
        pageType: null,
        discoverySource: item.discoverySource,
        discoveredFrom: item.discoveredFrom,
        crawlDepth: item.depth,
        status: 'crawling',
        errorDetails: null,
        processingMs: null,
        consoleErrors: [],
        failedRequests: [],
        brokenLinks: [],
        brokenImages: [],
        seo: null,
        performance: null,
      };
      upsertPageRecord(pageRecord);
      insertScanEvent(scanId, 'capture', `Exploring page (depth ${item.depth})...`, item.normalizedUrl);

      const context = await browser.newContext({
        viewport: { width: primaryViewport.width, height: primaryViewport.height },
        ignoreHTTPSErrors: false,
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 SiteScope/1.0',
      });

      const page = await context.newPage();

      // Enforce SSRF protection on all requests and redirects for external scans
      if (config.targetMode === 'external') {
        await page.route('**/*', async (route) => {
          const reqUrl = route.request().url();
          if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl.startsWith('about:')) {
            await route.continue();
            return;
          }
          const check = await validateExternalUrl(reqUrl);
          if (!check.valid) {
            await route.abort('blockedbyclient');
            return;
          }
          await route.continue();
        });
      } else {
        // Sandbox mode: strictly allow only requests to our own localhost /sandbox/* or static assets
        await page.route('**/*', async (route) => {
          const reqUrl = route.request().url();
          if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl.startsWith('about:')) {
            await route.continue();
            return;
          }
          try {
            const u = new URL(reqUrl);
            if (u.origin === parsedRoot.origin && u.pathname.startsWith('/sandbox')) {
              await route.continue();
              return;
            }
          } catch {
            // fall through to abort
          }
          await route.abort('blockedbyclient');
        });
      }

      const consoleErrors: PageRecord['consoleErrors'] = [];
      const failedRequests: PageRecord['failedRequests'] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const loc = msg.location();
          consoleErrors.push({
            type: 'console.error',
            text: msg.text().slice(0, 400),
            location: loc?.url ? `${loc.url}:${loc.lineNumber}` : undefined,
          });
        }
      });

      page.on('pageerror', (err) => {
        consoleErrors.push({
          type: 'pageerror',
          text: (err.message || String(err)).slice(0, 400),
        });
      });

      page.on('response', (res) => {
        if (res.status() >= 400) {
          failedRequests.push({
            url: res.url(),
            status: res.status(),
            reason: `HTTP ${res.status()} ${res.statusText()}`.trim(),
          });
        }
      });

      page.on('requestfailed', (req) => {
        const failure = req.failure()?.errorText ?? 'Request failed';
        if (failure !== 'net::ERR_BLOCKED_BY_CLIENT') {
          failedRequests.push({
            url: req.url(),
            status: null,
            reason: failure,
          });
        }
      });

      try {
        // Inject lightweight LCP & CLS observers before navigation
        await page.addInitScript(() => {
          (window as unknown as Record<string, unknown>).__ssMetrics = { lcp: null, cls: 0 };
          try {
            new PerformanceObserver((list) => {
              const entries = list.getEntries();
              const last = entries[entries.length - 1];
              if (last) {
                (window as unknown as Record<string, { lcp: number | null; cls: number }>).__ssMetrics.lcp =
                  Math.round(last.startTime);
              }
            }).observe({ type: 'largest-contentful-paint', buffered: true });
          } catch {}
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
                if (!entry.hadRecentInput && typeof entry.value === 'number') {
                  (window as unknown as Record<string, { lcp: number | null; cls: number }>).__ssMetrics.cls +=
                    entry.value;
                }
              }
            }).observe({ type: 'layout-shift', buffered: true });
          } catch {}
        });

        let response = null;
        let navError: unknown = null;
        for (let attempt = 0; attempt <= config.retryCount; attempt++) {
          try {
            response = await page.goto(item.normalizedUrl, {
              waitUntil: 'domcontentloaded',
              timeout: config.navigationTimeoutMs,
            });
            await page.waitForLoadState('networkidle', { timeout: 4500 }).catch(() => {});
            navError = null;
            break;
          } catch (err) {
            navError = err;
            if (attempt < config.retryCount) await sleep(400);
          }
        }

        if (navError) {
          throw navError;
        }

        // Wait for fonts & rendering settle
        await page.evaluate(() => document.fonts?.ready).catch(() => {});
        if (config.renderDelayMs > 0) {
          await sleep(Math.min(config.renderDelayMs, 2000));
        }

        const httpStatus = response?.status() ?? null;
        const finalUrl = page.url();
        const title = (await page.title().catch(() => '')) || null;

        pageRecord.httpStatus = httpStatus;
        pageRecord.finalUrl = finalUrl;
        pageRecord.title = title;
        pageRecord.pageType = inferPageType(item.normalizedUrl, title);

        if (httpStatus && httpStatus >= 400) {
          recordFinding({
            pageId: item.pageId,
            pageUrl: item.normalizedUrl,
            category: 'functional',
            severity: httpStatus >= 500 ? 'critical' : 'high',
            confidence: 'confirmed',
            title: `Page returned HTTP ${httpStatus}`,
            description: `Navigating to ${item.normalizedUrl} resulted in an error HTTP status code.`,
            evidence: `HTTP ${httpStatus} returned on document navigation.`,
            recommendedFix: 'Verify server routing, fix broken route handlers, or update internal links pointing to this URL.',
          });
        }

        // Extract links for further discovery (when below maxDepth)
        const extractedLinks = await page.evaluate(() => {
          const links: Array<{ href: string; text: string }> = [];
          document.querySelectorAll('a[href]').forEach((el) => {
            const href = (el as HTMLAnchorElement).href;
            const text = (el.textContent || '').trim().slice(0, 80);
            if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
              links.push({ href, text });
            }
          });
          document.querySelectorAll('button[data-href], [data-route]').forEach((el) => {
            const raw = el.getAttribute('data-href') || el.getAttribute('data-route');
            if (raw) {
              try {
                const abs = new URL(raw, window.location.href).toString();
                links.push({ href: abs, text: (el.textContent || '').trim().slice(0, 80) });
              } catch {}
            }
          });
          return links;
        });

        if (item.depth < config.maxDepth) {
          let newlyAdded = 0;
          for (const lk of extractedLinks) {
            if (enqueueUrl(lk.href, item.depth + 1, 'internal-link', item.normalizedUrl)) {
              newlyAdded += 1;
            }
          }
          if (newlyAdded > 0) {
            insertScanEvent(scanId, 'discovery', `Discovered ${newlyAdded} new internal link(s).`, item.normalizedUrl);
          }
        }

        // Capture screenshots across all configured viewports & run responsive checks
        for (const vp of viewportsToCapture) {
          if (control.cancelled) break;
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await sleep(160);

          const saveShot = async (
            type: ScreenshotRecord['screenshotType'],
            fullPage: boolean,
            label?: string
          ): Promise<ScreenshotRecord | null> => {
            try {
              const ext = config.screenshotFormat === 'jpeg' ? 'jpg' : 'png';
              const suffix = label ? `_${sanitizeFilename(label)}` : '';
              const filename = sanitizeFilename(`${item.slug}_${vp.key}_${type}${suffix}.${ext}`);
              const relPath = path.join('screenshots', filename);
              const fullDiskPath = assertPathWithin(shotsDir, path.join(shotsDir, filename));
              const buffer = await page.screenshot({
                fullPage,
                type: config.screenshotFormat,
                quality: config.screenshotFormat === 'jpeg' ? 85 : undefined,
                timeout: 15000,
              });
              fs.writeFileSync(fullDiskPath, buffer);

              let imgW = vp.width;
              let imgH = vp.height;
              if (config.screenshotFormat === 'png') {
                try {
                  const parsedPng = PNG.sync.read(buffer);
                  imgW = parsedPng.width;
                  imgH = parsedPng.height;
                } catch {}
              }

              const shot: ScreenshotRecord = {
                id: `shot_${crypto.randomBytes(4).toString('hex')}`,
                scanId,
                pageId: item.pageId,
                viewportKey: vp.key,
                filename,
                relativePath: relPath,
                viewportWidth: vp.width,
                viewportHeight: vp.height,
                imageWidth: imgW,
                imageHeight: imgH,
                screenshotType: type,
                format: config.screenshotFormat,
                fileSize: buffer.length,
                capturedAt: new Date().toISOString(),
                label: label ?? null,
              };
              insertScreenshotRecord(shot);
              totalScreenshots += 1;
              return shot;
            } catch (shotErr) {
              recordFinding({
                pageId: item.pageId,
                pageUrl: item.normalizedUrl,
                category: 'functional',
                severity: 'medium',
                confidence: 'confirmed',
                title: `Screenshot capture failed (${vp.label} ${type})`,
                description: shotErr instanceof Error ? shotErr.message : 'Screenshot error',
                evidence: `Viewport ${vp.width}x${vp.height}`,
                recommendedFix: 'Check if page height or rendering stalled beyond timeout.',
              });
              return null;
            }
          };

          if (config.screenshotMode === 'viewport' || config.screenshotMode === 'both') {
            await saveShot('viewport', false);
          }
          if (config.screenshotMode === 'full-page' || config.screenshotMode === 'both') {
            await saveShot('full-page', true);
          }

          // Responsive UI inspection on this viewport
          if (config.checks.responsive) {
            const respIssues = await page.evaluate((vpWidth) => {
              const results: Array<{
                kind: string;
                title: string;
                selector: string;
                evidence: string;
                box: { x: number; y: number; width: number; height: number } | null;
              }> = [];

              const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
              if (docOverflow > 3) {
                let offenderSel = 'html';
                let offenderBox: { x: number; y: number; width: number; height: number } | null = null;
                let maxRight = window.innerWidth;

                const allEls = document.querySelectorAll('body *');
                for (let i = 0; i < Math.min(allEls.length, 400); i++) {
                  const el = allEls[i] as HTMLElement;
                  const r = el.getBoundingClientRect();
                  if (r.width === 0 || r.height === 0) continue;
                  if (r.right > maxRight + 2) {
                    maxRight = r.right;
                    const idPart = el.id ? `#${el.id}` : '';
                    const clsPart =
                      typeof el.className === 'string' && el.className.trim()
                        ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`
                        : '';
                    offenderSel = `${el.tagName.toLowerCase()}${idPart}${clsPart}`;
                    offenderBox = {
                      x: Math.round(r.x),
                      y: Math.round(r.y),
                      width: Math.round(r.width),
                      height: Math.round(r.height),
                    };
                  }
                }

                results.push({
                  kind: 'overflow',
                  title: `Horizontal overflow detected at ${vpWidth}px viewport`,
                  selector: offenderSel,
                  evidence: `Document scrollWidth (${document.documentElement.scrollWidth}px) exceeds viewport width (${window.innerWidth}px) by ${docOverflow}px.`,
                  box: offenderBox,
                });
              }

              // Check image overflow
              document.querySelectorAll('img').forEach((img) => {
                const r = img.getBoundingClientRect();
                if (r.width > 0 && r.right > window.innerWidth + 4) {
                  results.push({
                    kind: 'img-overflow',
                    title: `Image overflows viewport at ${vpWidth}px`,
                    selector: img.id ? `img#${img.id}` : `img[src="${(img.getAttribute('src') || '').slice(0, 40)}"]`,
                    evidence: `Image right edge at ${Math.round(r.right)}px exceeds ${window.innerWidth}px viewport.`,
                    box: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
                  });
                }
              });

              return results;
            }, vp.width);

            for (const ri of respIssues.slice(0, 5)) {
              recordFinding({
                pageId: item.pageId,
                pageUrl: item.normalizedUrl,
                category: 'responsive',
                severity: ri.kind === 'overflow' ? 'high' : 'medium',
                confidence: 'heuristic',
                title: `${ri.title} (${vp.label})`,
                description: 'Potential responsive layout issue detected by automated bounding-box inspection.',
                evidence: ri.evidence,
                selector: ri.selector,
                boundingBox: ri.box,
                recommendedFix: 'Apply responsive width constraints (max-w-full, overflow-x-auto on tables, or flexible grid/flex wrapping) for this breakpoint.',
              });
            }
          }
        }

        // Restore primary desktop viewport for DOM/SEO/A11y/Interaction checks
        await page.setViewportSize({ width: primaryViewport.width, height: primaryViewport.height });
        await sleep(100);

        // Functional checks: broken images, blank page, broken internal links
        if (config.checks.functional) {
          const domFunc = await page.evaluate(() => {
            const brokenImages: Array<{ src: string; alt: string; reason: string }> = [];
            document.querySelectorAll('img').forEach((img) => {
              if (img.complete && img.naturalWidth === 0) {
                brokenImages.push({
                  src: img.getAttribute('src') || img.src || '(empty src)',
                  alt: img.alt || '',
                  reason: 'Image failed to load (naturalWidth === 0)',
                });
              }
            });
            const bodyTextLen = (document.body?.innerText || '').trim().length;
            return { brokenImages, bodyTextLen };
          });

          pageRecord.brokenImages = domFunc.brokenImages;
          for (const img of domFunc.brokenImages) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'functional',
              severity: 'high',
              confidence: 'confirmed',
              title: 'Broken image resource',
              description: `Image "${img.src}" failed to render on the page.`,
              evidence: img.reason,
              selector: `img[src="${img.src.slice(0, 80)}"]`,
              recommendedFix: 'Verify the image URL, asset build path, or server response and add a resilient fallback.',
            });
          }

          if (domFunc.bodyTextLen < 20) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'functional',
              severity: 'high',
              confidence: 'heuristic',
              title: 'Potentially blank or empty page',
              description: 'Rendered document body contains fewer than 20 characters of visible text.',
              evidence: `Visible body text length: ${domFunc.bodyTextLen} characters.`,
              recommendedFix: 'Confirm client-side hydration completed without runtime errors or missing API data.',
            });
          }

          // Check up to 12 internal links on this page for broken responses
          const uniqueInternalLinks = new Map<string, string>();
          for (const lk of extractedLinks) {
            try {
              const u = new URL(lk.href);
              if (u.origin === parsedRoot.origin && !uniqueInternalLinks.has(u.toString())) {
                uniqueInternalLinks.set(u.toString(), lk.text);
              }
            } catch {}
          }
          const brokenLinks: PageRecord['brokenLinks'] = [];
          let checkedLinks = 0;
          for (const [href, text] of uniqueInternalLinks.entries()) {
            if (checkedLinks >= 12) break;
            checkedLinks += 1;
            const res = await checkLinkStatus(href, config.targetMode);
            if (!res.ok) {
              brokenLinks.push({ href, text, status: res.status, reason: res.reason });
              recordFinding({
                pageId: item.pageId,
                pageUrl: item.normalizedUrl,
                category: 'functional',
                severity: 'high',
                confidence: 'confirmed',
                title: `Broken internal link (${res.status ?? 'network error'})`,
                description: `Link "${text || href}" points to an unreachable destination.`,
                evidence: `Target ${href} returned ${res.reason}.`,
                selector: `a[href*="${href.slice(-30)}"]`,
                recommendedFix: 'Update the link destination or restore the missing target route.',
              });
            }
          }
          pageRecord.brokenLinks = brokenLinks;
        }

        // Record console errors and failed network requests
        pageRecord.consoleErrors = consoleErrors;
        pageRecord.failedRequests = failedRequests;

        if (config.checks.functional) {
          for (const ce of consoleErrors.slice(0, 8)) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'functional',
              severity: ce.type === 'pageerror' ? 'critical' : 'high',
              confidence: 'confirmed',
              title: `Browser ${ce.type}`,
              description: ce.text,
              evidence: ce.location ? `At ${ce.location}` : 'Logged in Chromium console during page load.',
              recommendedFix: 'Inspect the browser stack trace in source code and fix the underlying runtime exception.',
            });
          }
          for (const fr of failedRequests.slice(0, 8)) {
            if (fr.url === item.normalizedUrl) continue;
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'functional',
              severity: (fr.status ?? 500) >= 500 ? 'high' : 'medium',
              confidence: 'confirmed',
              title: `Failed resource request (${fr.status ?? 'network'})`,
              description: `Subresource request to ${fr.url} failed.`,
              evidence: fr.reason,
              recommendedFix: 'Check asset availability, CORS headers, or API endpoint health.',
            });
          }
        }

        // SEO inspection (FR-09)
        if (config.checks.seo) {
          const seo: PageSeoSnapshot = await page.evaluate(() => {
            const titleText = document.title?.trim() || null;
            const metaDesc =
              document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() || null;
            const canonical =
              document.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || null;
            const robotsMeta =
              document.querySelector('meta[name="robots"]')?.getAttribute('content')?.trim() || null;
            const ogTitle =
              document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || null;
            const ogDescription =
              document.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() || null;
            const ogImage =
              document.querySelector('meta[property="og:image"]')?.getAttribute('content')?.trim() || null;
            const hasStructuredData = document.querySelectorAll('script[type="application/ld+json"]').length > 0;
            const hasFavicon = document.querySelector('link[rel~="icon"]') !== null;
            const lang = document.documentElement.getAttribute('lang')?.trim() || null;

            const h1Texts: string[] = [];
            const headingOutline: Array<{ level: number; text: string }> = [];
            document.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
              const level = Number(h.tagName.slice(1));
              const text = (h.textContent || '').trim().slice(0, 120);
              headingOutline.push({ level, text });
              if (level === 1 && text) h1Texts.push(text);
            });

            return {
              title: titleText,
              titleLength: titleText ? titleText.length : 0,
              metaDescription: metaDesc,
              metaDescriptionLength: metaDesc ? metaDesc.length : 0,
              canonicalUrl: canonical,
              h1Texts,
              headingOutline,
              robotsMeta,
              ogTitle,
              ogDescription,
              ogImage,
              hasStructuredData,
              hasFavicon,
              lang,
            };
          });

          pageRecord.seo = seo;
          pageRecord.canonicalUrl = seo.canonicalUrl;

          if (!seo.title) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'seo',
              severity: 'high',
              confidence: 'confirmed',
              title: 'Missing page <title>',
              description: 'Document does not declare a non-empty <title> element.',
              evidence: 'document.title is empty.',
              recommendedFix: 'Add a unique, descriptive 30–60 character <title> tag in <head>.',
            });
          } else if (seo.titleLength > 65 || seo.titleLength < 10) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'seo',
              severity: 'low',
              confidence: 'recommendation',
              title: `Page title length (${seo.titleLength} chars) outside typical 10–65 range`,
              description: `Title "${seo.title}" may be truncated or under-descriptive in search results.`,
              evidence: `Title length: ${seo.titleLength} characters.`,
              recommendedFix: 'Refine the page title to clearly summarize page intent within 30–60 characters.',
            });
          }

          if (!seo.metaDescription) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'seo',
              severity: 'medium',
              confidence: 'confirmed',
              title: 'Missing meta description',
              description: 'No <meta name="description"> tag found in document head.',
              evidence: 'meta[name="description"] not present.',
              recommendedFix: 'Add a concise 120–160 character meta description summarizing this page.',
            });
          }

          if (seo.h1Texts.length === 0) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'seo',
              severity: 'medium',
              confidence: 'confirmed',
              title: 'Missing primary <h1> heading',
              description: 'No visible <h1> heading found on the page.',
              evidence: 'h1 count: 0.',
              recommendedFix: 'Add a single descriptive <h1> heading representing the main subject of the page.',
            });
          } else if (seo.h1Texts.length > 1) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'seo',
              severity: 'low',
              confidence: 'recommendation',
              title: `Multiple <h1> headings (${seo.h1Texts.length})`,
              description: 'Page contains more than one <h1> heading.',
              evidence: `Found ${seo.h1Texts.length} <h1> elements: ${seo.h1Texts.slice(0, 3).join(' | ')}`,
              recommendedFix: 'Consolidate to one primary <h1> and use <h2>–<h6> for section hierarchy.',
            });
          }

          if (!seo.canonicalUrl) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'seo',
              severity: 'low',
              confidence: 'recommendation',
              title: 'Missing canonical link tag',
              description: 'Document does not specify a <link rel="canonical"> URL.',
              evidence: 'link[rel="canonical"] not found.',
              recommendedFix: 'Add a self-referencing canonical link tag to reduce duplicate indexing risk.',
            });
          }
        }

        // Accessibility audit using real axe-core (FR-08)
        if (config.checks.accessibility && AXE_SOURCE_CACHE) {
          try {
            await page.addScriptTag({ content: AXE_SOURCE_CACHE });
            const axeResult = await page.evaluate(async () => {
              const axeGlobal = (window as unknown as { axe?: { run: () => Promise<{ violations: Array<{ id: string; impact?: string; help: string; description: string; helpUrl: string; nodes: Array<{ target: string[]; failureSummary?: string }> }> }> } }).axe;
              if (!axeGlobal) return null;
              return axeGlobal.run();
            });

            if (axeResult && Array.isArray(axeResult.violations)) {
              for (const v of axeResult.violations.slice(0, 15)) {
                const impactToSeverity: Record<string, FindingRecord['severity']> = {
                  critical: 'critical',
                  serious: 'high',
                  moderate: 'medium',
                  minor: 'low',
                };
                const firstNode = v.nodes[0];
                const selector = firstNode?.target?.join(' ') || null;
                recordFinding({
                  pageId: item.pageId,
                  pageUrl: item.normalizedUrl,
                  category: 'accessibility',
                  severity: impactToSeverity[v.impact ?? 'moderate'] ?? 'medium',
                  confidence: 'confirmed',
                  title: `${v.help} (${v.id})`,
                  description: `${v.description} (Automated axe-core check; does not replace a full manual audit.)`,
                  evidence: `${v.nodes.length} element(s) affected. ${firstNode?.failureSummary?.slice(0, 220) ?? ''}`.trim(),
                  selector,
                  recommendedFix: `Resolve axe rule "${v.id}". Reference: ${v.helpUrl}`,
                });
              }
            }
          } catch (axeErr) {
            insertScanEvent(
              scanId,
              'warning',
              `Accessibility check skipped on page: ${axeErr instanceof Error ? axeErr.message : 'axe-core error'}`,
              item.normalizedUrl
            );
          }
        }

        // Performance measurement (FR-10)
        if (config.checks.performance) {
          const perf: PagePerformanceMetrics = await page.evaluate((vpLabel) => {
            const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
            const paints = performance.getEntriesByType('paint');
            const fcp = paints.find((p) => p.name === 'first-contentful-paint');
            const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
            const custom = (window as unknown as { __ssMetrics?: { lcp: number | null; cls: number } }).__ssMetrics;

            let totalTransferBytes = nav?.transferSize || 0;
            let imageBytes = 0;
            let scriptBytes = 0;
            const slowRequests: Array<{ url: string; durationMs: number; status: number }> = [];

            for (const r of resources) {
              const size = r.transferSize || r.encodedBodySize || 0;
              totalTransferBytes += size;
              if (r.initiatorType === 'img') imageBytes += size;
              if (r.initiatorType === 'script') scriptBytes += size;
              if (r.duration > 800) {
                slowRequests.push({
                  url: r.name.slice(0, 140),
                  durationMs: Math.round(r.duration),
                  status: (r as unknown as { responseStatus?: number }).responseStatus ?? 200,
                });
              }
            }

            return {
              fcpMs: fcp ? Math.round(fcp.startTime) : null,
              lcpMs: custom?.lcp ?? null,
              cls: custom ? Number(custom.cls.toFixed(3)) : null,
              domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
              loadTimeMs: nav ? Math.round(nav.loadEventEnd) : null,
              totalTransferBytes,
              requestCount: resources.length + 1,
              imageBytes,
              scriptBytes,
              slowRequests: slowRequests.slice(0, 8),
              conditions: `Headless Chromium · ${vpLabel} · Local synthetic run`,
            };
          }, `${primaryViewport.width}x${primaryViewport.height}`);

          pageRecord.performance = perf;

          if (perf.lcpMs !== null && perf.lcpMs > 2500) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'performance',
              severity: perf.lcpMs > 4000 ? 'high' : 'medium',
              confidence: 'heuristic',
              title: `Slow Largest Contentful Paint (${perf.lcpMs}ms)`,
              description: `Synthetic LCP exceeded 2500ms under ${perf.conditions}.`,
              evidence: `LCP: ${perf.lcpMs}ms, FCP: ${perf.fcpMs ?? '—'}ms, Transfer: ${(perf.totalTransferBytes / 1024).toFixed(1)} KB.`,
              recommendedFix: 'Preload hero assets, optimize above-the-fold images, and minimize render-blocking scripts.',
            });
          }

          if (perf.cls !== null && perf.cls > 0.1) {
            recordFinding({
              pageId: item.pageId,
              pageUrl: item.normalizedUrl,
              category: 'performance',
              severity: 'medium',
              confidence: 'heuristic',
              title: `Elevated Cumulative Layout Shift (CLS ${perf.cls})`,
              description: 'Visible elements shifted during page rendering.',
              evidence: `Measured CLS: ${perf.cls} under ${perf.conditions}.`,
              recommendedFix: 'Set explicit width/height or aspect-ratio on media and reserve space for dynamically loaded blocks.',
            });
          }
        }

        // Safe Interactive Exploration (FR-05)
        if (config.checks.interactions) {
          await exploreSafeInteractions(
            page,
            scanId,
            item.pageId,
            item.slug,
            item.normalizedUrl,
            shotsDir,
            primaryViewport,
            config.screenshotFormat,
            () => {
              totalScreenshots += 1;
            }
          );
        }

        pageRecord.status = 'captured';
        pageRecord.processingMs = Date.now() - startTime;
        upsertPageRecord(pageRecord);
        totalCaptured += 1;
        totalProcessed += 1;
        insertScanEvent(
          scanId,
          'check',
          `Captured page in ${pageRecord.processingMs}ms (HTTP ${httpStatus ?? '—'}).`,
          item.normalizedUrl
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected page exploration failure';
        pageRecord.status = 'failed';
        pageRecord.errorDetails = msg;
        pageRecord.processingMs = Date.now() - startTime;
        pageRecord.consoleErrors = consoleErrors;
        pageRecord.failedRequests = failedRequests;
        upsertPageRecord(pageRecord);
        totalFailed += 1;
        totalProcessed += 1;
        insertScanEvent(scanId, 'error', `Page failed (isolated): ${msg}`, item.normalizedUrl);
        recordFinding({
          pageId: item.pageId,
          pageUrl: item.normalizedUrl,
          category: 'functional',
          severity: 'high',
          confidence: 'confirmed',
          title: 'Page navigation or rendering failed',
          description: msg,
          evidence: `Failed after ${pageRecord.processingMs}ms while exploring ${item.normalizedUrl}.`,
          recommendedFix: 'Verify the route responds within timeout and does not crash headless browser rendering.',
        });
      } finally {
        await context.close().catch(() => {});
        syncCounters(queue[0]?.normalizedUrl ?? null);
      }

      if (config.requestDelayMs > 0 && queue.length > 0 && !control.cancelled) {
        await sleep(Math.min(config.requestDelayMs, 3000));
      }
    }

    // 5. Cross-page SEO check: duplicate titles
    if (config.checks.seo && !control.cancelled) {
      const capturedPages = listPagesForScan(scanId).filter((p) => p.status === 'captured' && p.title);
      const titleGroups = new Map<string, PageRecord[]>();
      for (const p of capturedPages) {
        const key = (p.title || '').trim().toLowerCase();
        if (!key) continue;
        const arr = titleGroups.get(key) ?? [];
        arr.push(p);
        titleGroups.set(key, arr);
      }
      for (const [, group] of titleGroups.entries()) {
        if (group.length > 1) {
          recordFinding({
            pageId: group[0].id,
            pageUrl: group[0].normalizedUrl,
            category: 'seo',
            severity: 'medium',
            confidence: 'confirmed',
            title: `Duplicate page title across ${group.length} pages`,
            description: `Title "${group[0].title}" is shared by multiple discovered routes.`,
            evidence: group.map((p) => p.normalizedUrl).join(', '),
            recommendedFix: 'Give each unique route a distinct <title> describing its specific content.',
          });
        }
      }
    }

    const finalFindingsCount = listFindingsForScan(scanId).length;
    totalFindings = finalFindingsCount;

    if (!control.cancelled) {
      updateScanFields(scanId, {
        status: 'completed',
        completedAt: new Date().toISOString(),
        currentUrl: null,
        totalDiscovered: seenNormalized.size,
        totalQueued: 0,
        totalProcessed,
        totalCaptured,
        totalFailed,
        totalSkipped,
        totalScreenshots,
        totalFindings,
      });
      insertScanEvent(
        scanId,
        'info',
        `Scan completed: ${totalCaptured} captured, ${totalFailed} failed, ${totalScreenshots} screenshots, ${totalFindings} findings.`
      );

      // Run automatic visual comparison if a baseline scan was linked
      if (config.baselineScanId) {
        try {
          const cmp = runVisualComparison(config.baselineScanId, scanId, 0.5);
          insertScanEvent(
            scanId,
            'check',
            `Visual regression comparison completed against ${config.baselineScanId}: ${cmp.changedCount} changed, ${cmp.matchedCount} matched.`
          );
        } catch (cmpErr) {
          insertScanEvent(
            scanId,
            'warning',
            `Visual regression skipped: ${cmpErr instanceof Error ? cmpErr.message : 'comparison error'}`
          );
        }
      }
    }
  } catch (fatalErr) {
    const msg = fatalErr instanceof Error ? fatalErr.message : 'Fatal scan engine error';
    updateScanFields(scanId, {
      status: 'failed',
      completedAt: new Date().toISOString(),
      currentUrl: null,
      errorMessage: msg,
    });
    insertScanEvent(scanId, 'error', `Scan failed: ${msg}`);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

const UNSAFE_ACTION_RE =
  /\b(buy|purchase|checkout|pay|order|delete|remove|destroy|publish|submit|send|password|sign\s*out|log\s*out|unsubscribe|cancel\s*plan)\b/i;

async function exploreSafeInteractions(
  page: Page,
  scanId: string,
  pageId: string,
  pageSlug: string,
  pageUrl: string,
  shotsDir: string,
  vp: { key: 'desktop' | 'laptop' | 'tablet' | 'mobile'; width: number; height: number },
  format: 'png' | 'jpeg',
  onScreenshotSaved: () => void
): Promise<void> {
  let candidates: Array<{
    elementType: string;
    accessibleName: string;
    selector: string;
    initialState: string;
  }> = [];

  try {
    candidates = await page.evaluate(() => {
      const found: Array<{
        elementType: string;
        accessibleName: string;
        selector: string;
        initialState: string;
      }> = [];

      const groups: Array<{ query: string; type: string; initialState: string }> = [
        { query: '[role="tab"][aria-selected="false"]', type: 'Tab', initialState: 'aria-selected=false' },
        { query: 'details:not([open]) > summary', type: 'Accordion', initialState: 'collapsed' },
        { query: 'button[aria-expanded="false"]', type: 'Disclosure / Dropdown', initialState: 'aria-expanded=false' },
        { query: 'button[data-modal-trigger]', type: 'Modal Trigger', initialState: 'closed' },
      ];

      for (const group of groups) {
        const nodes = document.querySelectorAll(group.query);
        for (let idx = 0; idx < nodes.length; idx++) {
          if (found.length >= 4) break;
          const el = nodes[idx];
          const htmlEl = el as HTMLElement;
          const rect = htmlEl.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const name = (
            el.getAttribute('aria-label') ||
            el.textContent ||
            el.getAttribute('title') ||
            ''
          )
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 60);
          if (!name) continue;
          let selector = '';
          if (el.id) {
            selector = `#${CSS.escape(el.id)}`;
          } else if (el.getAttribute('data-testid')) {
            selector = `[data-testid="${el.getAttribute('data-testid')}"]`;
          } else if (el.getAttribute('aria-controls')) {
            selector = `[aria-controls="${el.getAttribute('aria-controls')}"]`;
          } else if (el.tagName.toLowerCase() === 'summary') {
            const allSummaries = Array.from(document.querySelectorAll('summary'));
            const sIdx = allSummaries.indexOf(htmlEl);
            selector = `summary >> nth=${sIdx}`;
          } else if (el.getAttribute('role') === 'tab') {
            const allTabs = Array.from(document.querySelectorAll('[role="tab"]'));
            const tIdx = allTabs.indexOf(el);
            selector = `[role="tab"] >> nth=${tIdx}`;
          }
          if (!selector) continue;
          found.push({
            elementType: group.type,
            accessibleName: name,
            selector,
            initialState: group.initialState,
          });
        }
      }

      return found;
    });
  } catch {
    return;
  }

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (UNSAFE_ACTION_RE.test(c.accessibleName)) {
      insertInteractionRecord({
        id: `intr_${crypto.randomBytes(4).toString('hex')}`,
        scanId,
        pageId,
        elementType: c.elementType,
        accessibleName: c.accessibleName,
        selector: c.selector,
        interactionType: 'click',
        initialState: c.initialState,
        resultingState: c.initialState,
        screenshotId: null,
        screenshotUrl: null,
        result: 'skipped-unsafe',
        notes: 'Skipped automatically because control label matches a potentially state-changing or destructive action.',
      });
      continue;
    }

    try {
      const beforeUrl = page.url();
      const beforeHtmlLen = await page.evaluate(() => document.body.innerHTML.length);
      const locator = page.locator(c.selector).first();
      await locator.click({ timeout: 3000 });
      await sleep(220);

      const afterState = await page.evaluate(
        ({ sel, prevLen }) => {
          const el = sel.includes('>>') ? null : document.querySelector(sel);
          const expanded = el?.getAttribute('aria-expanded');
          const selected = el?.getAttribute('aria-selected');
          const openDetails = document.querySelectorAll('details[open]').length;
          const dialogVisible = document.querySelector('[role="dialog"]:not([hidden])') !== null;
          const htmlDelta = Math.abs(document.body.innerHTML.length - prevLen);
          return {
            expanded,
            selected,
            openDetails,
            dialogVisible,
            htmlDelta,
          };
        },
        { sel: c.selector, prevLen: beforeHtmlLen }
      );

      const stateLabel =
        afterState.expanded === 'true'
          ? 'aria-expanded=true'
          : afterState.selected === 'true'
            ? 'aria-selected=true'
            : afterState.dialogVisible
              ? 'dialog-open'
              : afterState.openDetails > 0
                ? 'expanded'
                : afterState.htmlDelta > 10
                  ? 'dom-updated'
                  : 'unchanged';

      const changed = stateLabel !== 'unchanged' || page.url() !== beforeUrl;

      let shotId: string | null = null;
      let shotUrl: string | null = null;
      if (changed) {
        const ext = format === 'jpeg' ? 'jpg' : 'png';
        const filename = sanitizeFilename(`${pageSlug}_interaction_${i + 1}_${c.elementType.toLowerCase()}.${ext}`);
        const diskPath = assertPathWithin(shotsDir, path.join(shotsDir, filename));
        const buf = await page.screenshot({ fullPage: false, type: format, timeout: 10000 });
        fs.writeFileSync(diskPath, buf);
        shotId = `shot_${crypto.randomBytes(4).toString('hex')}`;
        shotUrl = `/api/scans/${scanId}/files/${encodeURIComponent(filename)}`;
        insertScreenshotRecord({
          id: shotId,
          scanId,
          pageId,
          viewportKey: vp.key,
          filename,
          relativePath: path.join('screenshots', filename),
          viewportWidth: vp.width,
          viewportHeight: vp.height,
          imageWidth: vp.width,
          imageHeight: vp.height,
          screenshotType: 'interaction',
          format,
          fileSize: buf.length,
          capturedAt: new Date().toISOString(),
          label: `${c.elementType}: ${c.accessibleName}`,
        });
        onScreenshotSaved();
      }

      insertInteractionRecord({
        id: `intr_${crypto.randomBytes(4).toString('hex')}`,
        scanId,
        pageId,
        elementType: c.elementType,
        accessibleName: c.accessibleName,
        selector: c.selector,
        interactionType: 'click',
        initialState: c.initialState,
        resultingState: stateLabel,
        screenshotId: shotId,
        screenshotUrl: shotUrl,
        result: changed ? 'changed' : 'unchanged',
        notes: changed
          ? `Safe interaction transitioned component from ${c.initialState} to ${stateLabel}.`
          : 'Clicked safely without observable DOM or ARIA state transition.',
      });

      // Attempt to close modal / restore state cleanly
      if (afterState.dialogVisible) {
        await page.keyboard.press('Escape').catch(() => {});
        await sleep(100);
      }
    } catch (err) {
      insertInteractionRecord({
        id: `intr_${crypto.randomBytes(4).toString('hex')}`,
        scanId,
        pageId,
        elementType: c.elementType,
        accessibleName: c.accessibleName,
        selector: c.selector,
        interactionType: 'click',
        initialState: c.initialState,
        resultingState: 'error',
        screenshotId: null,
        screenshotUrl: null,
        result: 'error',
        notes: err instanceof Error ? err.message : 'Interaction error',
      });
      insertScanEvent(scanId, 'warning', `Interaction failed on "${c.accessibleName}".`, pageUrl);
    }
  }
}
