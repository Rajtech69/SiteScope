import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_SCAN_CONFIG,
  DEFAULT_VIEWPORTS,
  type AppSettings,
  type FindingRecord,
  type InteractionRecord,
  type PageRecord,
  type ScanConfig,
  type ScanEventRecord,
  type ScanRecord,
  type ScreenshotRecord,
  type VisualComparisonSummary,
} from '../shared/types';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const SCANS_DIR = path.join(DATA_DIR, 'scans');
const DB_PATH = path.join(DATA_DIR, 'sitescope.db');

fs.mkdirSync(SCANS_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS scans (
    id TEXT PRIMARY KEY,
    target_url TEXT NOT NULL,
    status TEXT NOT NULL,
    configuration TEXT NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    total_discovered INTEGER NOT NULL DEFAULT 0,
    total_queued INTEGER NOT NULL DEFAULT 0,
    total_processed INTEGER NOT NULL DEFAULT 0,
    total_captured INTEGER NOT NULL DEFAULT 0,
    total_failed INTEGER NOT NULL DEFAULT 0,
    total_skipped INTEGER NOT NULL DEFAULT 0,
    total_screenshots INTEGER NOT NULL DEFAULT 0,
    total_findings INTEGER NOT NULL DEFAULT 0,
    current_url TEXT,
    error_message TEXT,
    baseline_scan_id TEXT
  );

  CREATE TABLE IF NOT EXISTS pages (
    id TEXT PRIMARY KEY,
    scan_id TEXT NOT NULL,
    slug TEXT NOT NULL,
    original_url TEXT NOT NULL,
    normalized_url TEXT NOT NULL,
    final_url TEXT,
    canonical_url TEXT,
    title TEXT,
    http_status INTEGER,
    page_type TEXT,
    discovery_source TEXT NOT NULL,
    discovered_from TEXT,
    crawl_depth INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    error_details TEXT,
    processing_ms INTEGER,
    console_errors TEXT NOT NULL DEFAULT '[]',
    failed_requests TEXT NOT NULL DEFAULT '[]',
    broken_links TEXT NOT NULL DEFAULT '[]',
    broken_images TEXT NOT NULL DEFAULT '[]',
    seo_json TEXT,
    performance_json TEXT,
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_pages_scan_id ON pages(scan_id);
  CREATE INDEX IF NOT EXISTS idx_pages_normalized ON pages(scan_id, normalized_url);

  CREATE TABLE IF NOT EXISTS screenshots (
    id TEXT PRIMARY KEY,
    scan_id TEXT NOT NULL,
    page_id TEXT NOT NULL,
    viewport_key TEXT NOT NULL,
    filename TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    viewport_width INTEGER NOT NULL,
    viewport_height INTEGER NOT NULL,
    image_width INTEGER NOT NULL DEFAULT 0,
    image_height INTEGER NOT NULL DEFAULT 0,
    screenshot_type TEXT NOT NULL,
    format TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    captured_at TEXT NOT NULL,
    label TEXT,
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE,
    FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_screenshots_scan ON screenshots(scan_id);
  CREATE INDEX IF NOT EXISTS idx_screenshots_page ON screenshots(page_id);

  CREATE TABLE IF NOT EXISTS findings (
    id TEXT PRIMARY KEY,
    scan_id TEXT NOT NULL,
    page_id TEXT,
    page_url TEXT NOT NULL,
    category TEXT NOT NULL,
    severity TEXT NOT NULL,
    confidence TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    evidence TEXT NOT NULL,
    selector TEXT,
    bounding_box_json TEXT,
    recommended_fix TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_findings_scan ON findings(scan_id);

  CREATE TABLE IF NOT EXISTS interactions (
    id TEXT PRIMARY KEY,
    scan_id TEXT NOT NULL,
    page_id TEXT NOT NULL,
    element_type TEXT NOT NULL,
    accessible_name TEXT NOT NULL,
    selector TEXT NOT NULL,
    interaction_type TEXT NOT NULL,
    initial_state TEXT NOT NULL,
    resulting_state TEXT NOT NULL,
    screenshot_id TEXT,
    screenshot_url TEXT,
    result TEXT NOT NULL,
    notes TEXT NOT NULL,
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE,
    FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_interactions_scan ON interactions(scan_id);

  CREATE TABLE IF NOT EXISTS scan_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scan_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    message TEXT NOT NULL,
    page_url TEXT,
    timestamp TEXT NOT NULL,
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_events_scan ON scan_events(scan_id);

  CREATE TABLE IF NOT EXISTS visual_comparisons (
    id TEXT PRIMARY KEY,
    baseline_scan_id TEXT NOT NULL,
    current_scan_id TEXT NOT NULL,
    threshold_percent REAL NOT NULL,
    summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (baseline_scan_id) REFERENCES scans(id) ON DELETE CASCADE,
    FOREIGN KEY (current_scan_id) REFERENCES scans(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );
`);

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToScan(row: Record<string, unknown>): ScanRecord {
  return {
    id: String(row.id),
    targetUrl: String(row.target_url),
    status: String(row.status) as ScanRecord['status'],
    config: parseJson<ScanConfig>(row.configuration, DEFAULT_SCAN_CONFIG),
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
    totalDiscovered: Number(row.total_discovered ?? 0),
    totalQueued: Number(row.total_queued ?? 0),
    totalProcessed: Number(row.total_processed ?? 0),
    totalCaptured: Number(row.total_captured ?? 0),
    totalFailed: Number(row.total_failed ?? 0),
    totalSkipped: Number(row.total_skipped ?? 0),
    totalScreenshots: Number(row.total_screenshots ?? 0),
    totalFindings: Number(row.total_findings ?? 0),
    currentUrl: row.current_url ? String(row.current_url) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    baselineScanId: row.baseline_scan_id ? String(row.baseline_scan_id) : null,
  };
}

function rowToPage(row: Record<string, unknown>): PageRecord {
  return {
    id: String(row.id),
    scanId: String(row.scan_id),
    slug: String(row.slug),
    originalUrl: String(row.original_url),
    normalizedUrl: String(row.normalized_url),
    finalUrl: row.final_url ? String(row.final_url) : null,
    canonicalUrl: row.canonical_url ? String(row.canonical_url) : null,
    title: row.title ? String(row.title) : null,
    httpStatus: row.http_status !== null && row.http_status !== undefined ? Number(row.http_status) : null,
    pageType: row.page_type ? String(row.page_type) : null,
    discoverySource: String(row.discovery_source),
    discoveredFrom: row.discovered_from ? String(row.discovered_from) : null,
    crawlDepth: Number(row.crawl_depth ?? 0),
    status: String(row.status) as PageRecord['status'],
    errorDetails: row.error_details ? String(row.error_details) : null,
    processingMs: row.processing_ms !== null && row.processing_ms !== undefined ? Number(row.processing_ms) : null,
    consoleErrors: parseJson(row.console_errors, []),
    failedRequests: parseJson(row.failed_requests, []),
    brokenLinks: parseJson(row.broken_links, []),
    brokenImages: parseJson(row.broken_images, []),
    seo: parseJson(row.seo_json, null),
    performance: parseJson(row.performance_json, null),
  };
}

function rowToScreenshot(row: Record<string, unknown>): ScreenshotRecord {
  return {
    id: String(row.id),
    scanId: String(row.scan_id),
    pageId: String(row.page_id),
    viewportKey: String(row.viewport_key) as ScreenshotRecord['viewportKey'],
    filename: String(row.filename),
    relativePath: String(row.relative_path),
    viewportWidth: Number(row.viewport_width),
    viewportHeight: Number(row.viewport_height),
    imageWidth: Number(row.image_width ?? 0),
    imageHeight: Number(row.image_height ?? 0),
    screenshotType: String(row.screenshot_type) as ScreenshotRecord['screenshotType'],
    format: String(row.format) as ScreenshotRecord['format'],
    fileSize: Number(row.file_size ?? 0),
    capturedAt: String(row.captured_at),
    label: row.label ? String(row.label) : null,
  };
}

function rowToFinding(row: Record<string, unknown>): FindingRecord {
  return {
    id: String(row.id),
    scanId: String(row.scan_id),
    pageId: row.page_id ? String(row.page_id) : null,
    pageUrl: String(row.page_url),
    category: String(row.category) as FindingRecord['category'],
    severity: String(row.severity) as FindingRecord['severity'],
    confidence: String(row.confidence) as FindingRecord['confidence'],
    title: String(row.title),
    description: String(row.description),
    evidence: String(row.evidence),
    selector: row.selector ? String(row.selector) : null,
    boundingBox: parseJson(row.bounding_box_json, null),
    recommendedFix: String(row.recommended_fix),
    createdAt: String(row.created_at),
  };
}

function rowToInteraction(row: Record<string, unknown>): InteractionRecord {
  return {
    id: String(row.id),
    scanId: String(row.scan_id),
    pageId: String(row.page_id),
    elementType: String(row.element_type),
    accessibleName: String(row.accessible_name),
    selector: String(row.selector),
    interactionType: String(row.interaction_type),
    initialState: String(row.initial_state),
    resultingState: String(row.resulting_state),
    screenshotId: row.screenshot_id ? String(row.screenshot_id) : null,
    screenshotUrl: row.screenshot_url ? String(row.screenshot_url) : null,
    result: String(row.result) as InteractionRecord['result'],
    notes: String(row.notes),
  };
}

function rowToEvent(row: Record<string, unknown>): ScanEventRecord {
  return {
    id: Number(row.id),
    scanId: String(row.scan_id),
    eventType: String(row.event_type) as ScanEventRecord['eventType'],
    message: String(row.message),
    pageUrl: row.page_url ? String(row.page_url) : null,
    timestamp: String(row.timestamp),
  };
}

export function createScanRecord(scan: ScanRecord): void {
  db.prepare(
    `INSERT INTO scans (
      id, target_url, status, configuration, started_at, completed_at,
      total_discovered, total_queued, total_processed, total_captured,
      total_failed, total_skipped, total_screenshots, total_findings,
      current_url, error_message, baseline_scan_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    scan.id,
    scan.targetUrl,
    scan.status,
    JSON.stringify(scan.config),
    scan.startedAt,
    scan.completedAt,
    scan.totalDiscovered,
    scan.totalQueued,
    scan.totalProcessed,
    scan.totalCaptured,
    scan.totalFailed,
    scan.totalSkipped,
    scan.totalScreenshots,
    scan.totalFindings,
    scan.currentUrl,
    scan.errorMessage,
    scan.baselineScanId
  );
}

export function updateScanFields(scanId: string, patch: Partial<ScanRecord>): void {
  const current = getScanById(scanId);
  if (!current) return;
  const merged = { ...current, ...patch };
  db.prepare(
    `UPDATE scans SET
      status = ?,
      completed_at = ?,
      total_discovered = ?,
      total_queued = ?,
      total_processed = ?,
      total_captured = ?,
      total_failed = ?,
      total_skipped = ?,
      total_screenshots = ?,
      total_findings = ?,
      current_url = ?,
      error_message = ?,
      baseline_scan_id = ?
     WHERE id = ?`
  ).run(
    merged.status,
    merged.completedAt,
    merged.totalDiscovered,
    merged.totalQueued,
    merged.totalProcessed,
    merged.totalCaptured,
    merged.totalFailed,
    merged.totalSkipped,
    merged.totalScreenshots,
    merged.totalFindings,
    merged.currentUrl,
    merged.errorMessage,
    merged.baselineScanId,
    scanId
  );
}

export function listScans(): ScanRecord[] {
  const rows = db.prepare('SELECT * FROM scans ORDER BY started_at DESC').all() as Record<string, unknown>[];
  return rows.map(rowToScan);
}

export function getScanById(scanId: string): ScanRecord | null {
  const row = db.prepare('SELECT * FROM scans WHERE id = ?').get(scanId) as Record<string, unknown> | undefined;
  return row ? rowToScan(row) : null;
}

export function deleteScanById(scanId: string): void {
  db.prepare('DELETE FROM scans WHERE id = ?').run(scanId);
  const scanDir = path.join(SCANS_DIR, scanId);
  if (fs.existsSync(scanDir)) {
    fs.rmSync(scanDir, { recursive: true, force: true });
  }
}

export function upsertPageRecord(page: PageRecord): void {
  db.prepare(
    `INSERT INTO pages (
      id, scan_id, slug, original_url, normalized_url, final_url, canonical_url,
      title, http_status, page_type, discovery_source, discovered_from, crawl_depth,
      status, error_details, processing_ms, console_errors, failed_requests,
      broken_links, broken_images, seo_json, performance_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      final_url = excluded.final_url,
      canonical_url = excluded.canonical_url,
      title = excluded.title,
      http_status = excluded.http_status,
      page_type = excluded.page_type,
      status = excluded.status,
      error_details = excluded.error_details,
      processing_ms = excluded.processing_ms,
      console_errors = excluded.console_errors,
      failed_requests = excluded.failed_requests,
      broken_links = excluded.broken_links,
      broken_images = excluded.broken_images,
      seo_json = excluded.seo_json,
      performance_json = excluded.performance_json`
  ).run(
    page.id,
    page.scanId,
    page.slug,
    page.originalUrl,
    page.normalizedUrl,
    page.finalUrl,
    page.canonicalUrl,
    page.title,
    page.httpStatus,
    page.pageType,
    page.discoverySource,
    page.discoveredFrom,
    page.crawlDepth,
    page.status,
    page.errorDetails,
    page.processingMs,
    JSON.stringify(page.consoleErrors),
    JSON.stringify(page.failedRequests),
    JSON.stringify(page.brokenLinks),
    JSON.stringify(page.brokenImages),
    page.seo ? JSON.stringify(page.seo) : null,
    page.performance ? JSON.stringify(page.performance) : null
  );
}

export function listPagesForScan(scanId: string): PageRecord[] {
  const rows = db
    .prepare('SELECT * FROM pages WHERE scan_id = ? ORDER BY slug ASC')
    .all(scanId) as Record<string, unknown>[];
  return rows.map(rowToPage);
}

export function insertScreenshotRecord(shot: ScreenshotRecord): void {
  db.prepare(
    `INSERT INTO screenshots (
      id, scan_id, page_id, viewport_key, filename, relative_path,
      viewport_width, viewport_height, image_width, image_height,
      screenshot_type, format, file_size, captured_at, label
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    shot.id,
    shot.scanId,
    shot.pageId,
    shot.viewportKey,
    shot.filename,
    shot.relativePath,
    shot.viewportWidth,
    shot.viewportHeight,
    shot.imageWidth,
    shot.imageHeight,
    shot.screenshotType,
    shot.format,
    shot.fileSize,
    shot.capturedAt,
    shot.label ?? null
  );
}

export function listScreenshotsForScan(scanId: string): ScreenshotRecord[] {
  const rows = db
    .prepare('SELECT * FROM screenshots WHERE scan_id = ? ORDER BY captured_at ASC')
    .all(scanId) as Record<string, unknown>[];
  return rows.map(rowToScreenshot);
}

export function insertFindingRecord(finding: FindingRecord): void {
  db.prepare(
    `INSERT INTO findings (
      id, scan_id, page_id, page_url, category, severity, confidence,
      title, description, evidence, selector, bounding_box_json,
      recommended_fix, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    finding.id,
    finding.scanId,
    finding.pageId,
    finding.pageUrl,
    finding.category,
    finding.severity,
    finding.confidence,
    finding.title,
    finding.description,
    finding.evidence,
    finding.selector ?? null,
    finding.boundingBox ? JSON.stringify(finding.boundingBox) : null,
    finding.recommendedFix,
    finding.createdAt
  );
}

export function listFindingsForScan(scanId: string): FindingRecord[] {
  const rows = db
    .prepare('SELECT * FROM findings WHERE scan_id = ? ORDER BY created_at ASC')
    .all(scanId) as Record<string, unknown>[];
  return rows.map(rowToFinding);
}

export function insertInteractionRecord(interaction: InteractionRecord): void {
  db.prepare(
    `INSERT INTO interactions (
      id, scan_id, page_id, element_type, accessible_name, selector,
      interaction_type, initial_state, resulting_state, screenshot_id,
      screenshot_url, result, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    interaction.id,
    interaction.scanId,
    interaction.pageId,
    interaction.elementType,
    interaction.accessibleName,
    interaction.selector,
    interaction.interactionType,
    interaction.initialState,
    interaction.resultingState,
    interaction.screenshotId,
    interaction.screenshotUrl,
    interaction.result,
    interaction.notes
  );
}

export function listInteractionsForScan(scanId: string): InteractionRecord[] {
  const rows = db
    .prepare('SELECT * FROM interactions WHERE scan_id = ?')
    .all(scanId) as Record<string, unknown>[];
  return rows.map(rowToInteraction);
}

export function insertScanEvent(
  scanId: string,
  eventType: ScanEventRecord['eventType'],
  message: string,
  pageUrl: string | null = null
): void {
  db.prepare(
    `INSERT INTO scan_events (scan_id, event_type, message, page_url, timestamp)
     VALUES (?, ?, ?, ?, ?)`
  ).run(scanId, eventType, message, pageUrl, new Date().toISOString());
}

export function listEventsForScan(scanId: string, limit = 250): ScanEventRecord[] {
  const rows = db
    .prepare('SELECT * FROM scan_events WHERE scan_id = ? ORDER BY id DESC LIMIT ?')
    .all(scanId, limit) as Record<string, unknown>[];
  return rows.reverse().map(rowToEvent);
}

export function saveVisualComparison(summary: VisualComparisonSummary): void {
  db.prepare(
    `INSERT INTO visual_comparisons (id, baseline_scan_id, current_scan_id, threshold_percent, summary_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       threshold_percent = excluded.threshold_percent,
       summary_json = excluded.summary_json,
       created_at = excluded.created_at`
  ).run(
    summary.id,
    summary.baselineScanId,
    summary.currentScanId,
    summary.thresholdPercent,
    JSON.stringify(summary),
    summary.createdAt
  );
}

export function listVisualComparisonsForScan(scanId: string): VisualComparisonSummary[] {
  const rows = db
    .prepare(
      'SELECT summary_json FROM visual_comparisons WHERE current_scan_id = ? OR baseline_scan_id = ? ORDER BY created_at DESC'
    )
    .all(scanId, scanId) as Record<string, unknown>[];
  return rows
    .map((r) => parseJson<VisualComparisonSummary | null>(r.summary_json, null))
    .filter((x): x is VisualComparisonSummary => x !== null);
}

export function getAppSettings(): AppSettings {
  const defaults: AppSettings = {
    defaultMaxPages: DEFAULT_SCAN_CONFIG.maxPages,
    defaultMaxDepth: DEFAULT_SCAN_CONFIG.maxDepth,
    defaultConcurrency: DEFAULT_SCAN_CONFIG.concurrency,
    defaultRequestDelayMs: DEFAULT_SCAN_CONFIG.requestDelayMs,
    defaultNavigationTimeoutMs: DEFAULT_SCAN_CONFIG.navigationTimeoutMs,
    defaultRespectRobotsTxt: DEFAULT_SCAN_CONFIG.respectRobotsTxt,
    defaultViewports: DEFAULT_VIEWPORTS,
    theme: 'light',
  };
  const row = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('global') as Record<string, unknown> | undefined;
  if (!row) return defaults;
  return { ...defaults, ...parseJson<Partial<AppSettings>>(row.value_json, {}) };
}

export function updateAppSettings(patch: Partial<AppSettings>): AppSettings {
  const next = { ...getAppSettings(), ...patch };
  db.prepare(
    `INSERT INTO app_settings (key, value_json) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
  ).run('global', JSON.stringify(next));
  return next;
}

export function getStorageStats(): { scanCount: number; totalBytes: number; dbBytes: number } {
  const scans = listScans();
  let totalBytes = 0;
  function walk(dir: string): void {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const st = fs.statSync(full);
      if (st.isDirectory()) walk(full);
      else totalBytes += st.size;
    }
  }
  walk(SCANS_DIR);
  const dbBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  return { scanCount: scans.length, totalBytes: totalBytes + dbBytes, dbBytes };
}

export function reconcileInterruptedScans(): void {
  db.prepare(
    `UPDATE scans SET status = 'failed', error_message = 'Server restarted while scan was in progress.', completed_at = ?
     WHERE status IN ('queued', 'discovering', 'running', 'paused')`
  ).run(new Date().toISOString());
}
