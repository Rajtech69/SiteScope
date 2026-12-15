import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_SCAN_CONFIG,
  DEFAULT_VIEWPORTS,
  type ScanConfig,
  type ViewportPreset,
} from './src/shared/types';
import {
  SCANS_DIR,
  deleteScanById,
  getAppSettings,
  getScanById,
  getStorageStats,
  listEventsForScan,
  listFindingsForScan,
  listInteractionsForScan,
  listPagesForScan,
  listScans,
  listScreenshotsForScan,
  listVisualComparisonsForScan,
  reconcileInterruptedScans,
  updateAppSettings,
} from './src/server/db';
import { cancelScan, pauseScan, resumeScan, startScanJob } from './src/server/crawlerEngine';
import {
  buildCsvReports,
  generateAiFixPrompt,
  generateAiWebsiteAuditMarkdown,
  generateHtmlReport,
  generateZipArchive,
} from './src/server/reportGenerator';
import { createSandboxRouter } from './src/server/sandboxSite';
import {
  assertPathWithin,
  sanitizeFilename,
  sanitizeId,
  validateExternalUrl,
} from './src/server/security';
import { runVisualComparison } from './src/server/visualDiff';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

reconcileInterruptedScans();

function sanitizeScanConfig(raw: Partial<ScanConfig> | undefined): ScanConfig {
  const settings = getAppSettings();
  const base: ScanConfig = {
    ...DEFAULT_SCAN_CONFIG,
    maxPages: settings.defaultMaxPages,
    maxDepth: settings.defaultMaxDepth,
    concurrency: settings.defaultConcurrency,
    requestDelayMs: settings.defaultRequestDelayMs,
    navigationTimeoutMs: settings.defaultNavigationTimeoutMs,
    respectRobotsTxt: settings.defaultRespectRobotsTxt,
    viewports: settings.defaultViewports,
  };

  if (!raw || typeof raw !== 'object') return base;

  const targetMode: ScanConfig['targetMode'] =
    raw.targetMode === 'sandbox-v1' || raw.targetMode === 'sandbox-v2' ? raw.targetMode : 'external';

  const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  };

  const viewports: ViewportPreset[] = Array.isArray(raw.viewports) && raw.viewports.length > 0
    ? raw.viewports.slice(0, 6).map((v, idx) => {
        const fallback = DEFAULT_VIEWPORTS[idx] ?? DEFAULT_VIEWPORTS[0];
        return {
          key:
            v.key === 'desktop' || v.key === 'laptop' || v.key === 'tablet' || v.key === 'mobile'
              ? v.key
              : fallback.key,
          label: typeof v.label === 'string' && v.label.trim() ? v.label.trim().slice(0, 24) : fallback.label,
          width: clamp(v.width, 320, 2560, fallback.width),
          height: clamp(v.height, 480, 2000, fallback.height),
          enabled: Boolean(v.enabled),
        };
      })
    : base.viewports;

  return {
    targetMode,
    maxPages: clamp(raw.maxPages, 1, 100, base.maxPages),
    maxDepth: clamp(raw.maxDepth, 0, 5, base.maxDepth),
    sameOriginOnly: raw.sameOriginOnly !== undefined ? Boolean(raw.sameOriginOnly) : base.sameOriginOnly,
    includeSubdomains: Boolean(raw.includeSubdomains),
    useSitemap: raw.useSitemap !== undefined ? Boolean(raw.useSitemap) : base.useSitemap,
    respectRobotsTxt: raw.respectRobotsTxt !== undefined ? Boolean(raw.respectRobotsTxt) : base.respectRobotsTxt,
    discoverJsRoutes: raw.discoverJsRoutes !== undefined ? Boolean(raw.discoverJsRoutes) : base.discoverJsRoutes,
    queryParamPolicy:
      raw.queryParamPolicy === 'keep-all' || raw.queryParamPolicy === 'strip-all'
        ? raw.queryParamPolicy
        : 'strip-tracking',
    includePatterns: Array.isArray(raw.includePatterns)
      ? raw.includePatterns.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    excludePatterns: Array.isArray(raw.excludePatterns)
      ? raw.excludePatterns.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    maxPaginationDepth: clamp(raw.maxPaginationDepth, 1, 20, base.maxPaginationDepth),
    viewports,
    screenshotMode:
      raw.screenshotMode === 'full-page' || raw.screenshotMode === 'viewport' || raw.screenshotMode === 'both'
        ? raw.screenshotMode
        : base.screenshotMode,
    screenshotFormat: raw.screenshotFormat === 'jpeg' ? 'jpeg' : 'png',
    renderDelayMs: clamp(raw.renderDelayMs, 0, 3000, base.renderDelayMs),
    checks: {
      functional: raw.checks?.functional !== undefined ? Boolean(raw.checks.functional) : true,
      responsive: raw.checks?.responsive !== undefined ? Boolean(raw.checks.responsive) : true,
      accessibility: raw.checks?.accessibility !== undefined ? Boolean(raw.checks.accessibility) : true,
      seo: raw.checks?.seo !== undefined ? Boolean(raw.checks.seo) : true,
      performance: raw.checks?.performance !== undefined ? Boolean(raw.checks.performance) : true,
      interactions: raw.checks?.interactions !== undefined ? Boolean(raw.checks.interactions) : true,
    },
    concurrency: clamp(raw.concurrency, 1, 3, base.concurrency),
    requestDelayMs: clamp(raw.requestDelayMs, 0, 3000, base.requestDelayMs),
    navigationTimeoutMs: clamp(raw.navigationTimeoutMs, 5000, 60000, base.navigationTimeoutMs),
    retryCount: clamp(raw.retryCount, 0, 3, base.retryCount),
    baselineScanId:
      typeof raw.baselineScanId === 'string' && raw.baselineScanId.trim()
        ? sanitizeId(raw.baselineScanId.trim())
        : null,
  };
}

async function createApp(): Promise<express.Express> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Built-in safe sandbox fixture for deterministic multi-page testing & visual diff
  app.use('/sandbox', createSandboxRouter());

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, storage: getStorageStats() });
  });

  // URL & SSRF validation preview
  app.post('/api/validate-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const result = await validateExternalUrl(rawUrl);
    if (!result.valid) {
      res.status(400).json({ valid: false, error: result.error });
      return;
    }
    res.json({ valid: true, normalizedUrl: result.url.toString(), resolvedIps: result.resolvedIps });
  });

  // List scans
  app.get('/api/scans', (_req, res) => {
    res.json({ scans: listScans(), storage: getStorageStats() });
  });

  // Start new scan
  app.post('/api/scans', async (req, res) => {
    try {
      const config = sanitizeScanConfig(req.body?.config);
      let targetUrl = typeof req.body?.targetUrl === 'string' ? req.body.targetUrl.trim() : '';

      if (config.targetMode === 'sandbox-v1') {
        targetUrl = `http://127.0.0.1:${PORT}/sandbox/v1/`;
      } else if (config.targetMode === 'sandbox-v2') {
        targetUrl = `http://127.0.0.1:${PORT}/sandbox/v2/`;
      } else {
        const validation = await validateExternalUrl(targetUrl);
        if (!validation.valid) {
          res.status(400).json({ error: validation.error });
          return;
        }
        targetUrl = validation.url.toString();
      }

      if (config.baselineScanId && !getScanById(config.baselineScanId)) {
        config.baselineScanId = null;
      }

      const scan = await startScanJob(targetUrl, config);
      res.status(201).json({ scan });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start scan.' });
    }
  });

  // Get full scan details
  app.get('/api/scans/:id', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const scan = getScanById(id);
      if (!scan) {
        res.status(404).json({ error: 'Scan not found.' });
        return;
      }
      res.json({
        scan,
        pages: listPagesForScan(id),
        screenshots: listScreenshotsForScan(id),
        findings: listFindingsForScan(id),
        interactions: listInteractionsForScan(id),
        events: listEventsForScan(id),
      });
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  // Scan controls
  app.post('/api/scans/:id/pause', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const ok = pauseScan(id);
      res.json({ ok, scan: getScanById(id) });
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.post('/api/scans/:id/resume', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const ok = resumeScan(id);
      res.json({ ok, scan: getScanById(id) });
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.post('/api/scans/:id/cancel', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const ok = cancelScan(id);
      res.json({ ok, scan: getScanById(id) });
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.delete('/api/scans/:id', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      cancelScan(id);
      deleteScanById(id);
      res.json({ ok: true });
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  // Serve screenshot file safely
  app.get('/api/scans/:id/files/:filename', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const safeName = sanitizeFilename(req.params.filename);
      const shotsBase = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, id, 'screenshots'));
      const fullPath = assertPathWithin(shotsBase, path.join(shotsBase, safeName));
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Screenshot not found.' });
        return;
      }
      res.sendFile(fullPath);
    } catch {
      res.status(400).json({ error: 'Invalid screenshot request.' });
    }
  });

  // Serve visual diff image safely
  app.get('/api/scans/:id/diffs/:filename', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const safeName = sanitizeFilename(req.params.filename);
      const diffsBase = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, id, 'diffs'));
      const fullPath = assertPathWithin(diffsBase, path.join(diffsBase, safeName));
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Difference image not found.' });
        return;
      }
      res.sendFile(fullPath);
    } catch {
      res.status(400).json({ error: 'Invalid diff image request.' });
    }
  });

  // Visual regression comparisons
  app.get('/api/scans/:id/comparisons', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      res.json({ comparisons: listVisualComparisonsForScan(id) });
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.post('/api/scans/:id/compare', (req, res) => {
    try {
      const currentId = sanitizeId(req.params.id);
      const baselineId = sanitizeId(String(req.body?.baselineScanId ?? ''));
      const threshold = Math.min(50, Math.max(0.01, Number(req.body?.thresholdPercent ?? 0.5)));

      if (!getScanById(currentId) || !getScanById(baselineId)) {
        res.status(404).json({ error: 'Baseline or current scan not found.' });
        return;
      }
      const comparison = runVisualComparison(baselineId, currentId, threshold);
      res.json({ comparison });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Comparison failed.' });
    }
  });

  // Exports
  const loadBundleInput = (id: string) => {
    const scan = getScanById(id);
    if (!scan) return null;
    const comparisons = listVisualComparisonsForScan(id);
    return {
      scan,
      pages: listPagesForScan(id),
      screenshots: listScreenshotsForScan(id),
      findings: listFindingsForScan(id),
      interactions: listInteractionsForScan(id),
      events: listEventsForScan(id, 500),
      comparison: comparisons[0] ?? null,
    };
  };

  app.get('/api/scans/:id/export/zip', async (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const bundle = loadBundleInput(id);
      if (!bundle) {
        res.status(404).json({ error: 'Scan not found.' });
        return;
      }
      const zipBuffer = await generateZipArchive(bundle);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="SiteScope_Report_${id}.zip"`);
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'ZIP export failed.' });
    }
  });

  app.get('/api/scans/:id/export/audit', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const bundle = loadBundleInput(id);
      if (!bundle) {
        res.status(404).json({ error: 'Scan not found.' });
        return;
      }
      const markdown = generateAiWebsiteAuditMarkdown(bundle);
      res.type('text/markdown; charset=utf-8').send(markdown);
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.get('/api/scans/:id/export/prompt', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const bundle = loadBundleInput(id);
      if (!bundle) {
        res.status(404).json({ error: 'Scan not found.' });
        return;
      }
      res.json({ prompt: generateAiFixPrompt(bundle) });
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.get('/api/scans/:id/export/html', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const bundle = loadBundleInput(id);
      if (!bundle) {
        res.status(404).json({ error: 'Scan not found.' });
        return;
      }
      res.type('text/html; charset=utf-8').send(generateHtmlReport(bundle));
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.get('/api/scans/:id/export/json', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const bundle = loadBundleInput(id);
      if (!bundle) {
        res.status(404).json({ error: 'Scan not found.' });
        return;
      }
      res.setHeader('Content-Disposition', `attachment; filename="scan_summary_${id}.json"`);
      res.json(bundle);
    } catch {
      res.status(400).json({ error: 'Invalid scan ID.' });
    }
  });

  app.get('/api/scans/:id/export/csv/:name', (req, res) => {
    try {
      const id = sanitizeId(req.params.id);
      const bundle = loadBundleInput(id);
      if (!bundle) {
        res.status(404).json({ error: 'Scan not found.' });
        return;
      }
      const csvMap = buildCsvReports(bundle);
      const requested = sanitizeFilename(req.params.name);
      const csv = csvMap[requested];
      if (!csv) {
        res.status(404).json({ error: 'Requested CSV report not generated for this scan.' });
        return;
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${requested}"`);
      res.send(csv);
    } catch {
      res.status(400).json({ error: 'Invalid export request.' });
    }
  });

  // Settings
  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getAppSettings(), storage: getStorageStats() });
  });

  app.put('/api/settings', (req, res) => {
    const body = req.body ?? {};
    const updated = updateAppSettings({
      defaultMaxPages:
        typeof body.defaultMaxPages === 'number'
          ? Math.min(100, Math.max(1, Math.round(body.defaultMaxPages)))
          : undefined,
      defaultMaxDepth:
        typeof body.defaultMaxDepth === 'number'
          ? Math.min(5, Math.max(0, Math.round(body.defaultMaxDepth)))
          : undefined,
      defaultConcurrency:
        typeof body.defaultConcurrency === 'number'
          ? Math.min(3, Math.max(1, Math.round(body.defaultConcurrency)))
          : undefined,
      defaultRequestDelayMs:
        typeof body.defaultRequestDelayMs === 'number'
          ? Math.min(3000, Math.max(0, Math.round(body.defaultRequestDelayMs)))
          : undefined,
      defaultNavigationTimeoutMs:
        typeof body.defaultNavigationTimeoutMs === 'number'
          ? Math.min(60000, Math.max(5000, Math.round(body.defaultNavigationTimeoutMs)))
          : undefined,
      defaultRespectRobotsTxt:
        typeof body.defaultRespectRobotsTxt === 'boolean' ? body.defaultRespectRobotsTxt : undefined,
      defaultViewports: Array.isArray(body.defaultViewports) ? body.defaultViewports : undefined,
      theme: body.theme === 'dark' || body.theme === 'light' ? body.theme : undefined,
    });
    res.json({ settings: updated, storage: getStorageStats() });
  });

  // Mount Vite middleware in dev or serve built dist/ in production
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

createApp()
  .then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`SiteScope server running at http://0.0.0.0:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start SiteScope server:', err);
    process.exit(1);
  });
