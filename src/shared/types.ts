export type ViewportKey = 'desktop' | 'laptop' | 'tablet' | 'mobile';

export interface ViewportPreset {
  key: ViewportKey;
  label: string;
  width: number;
  height: number;
  enabled: boolean;
}

export type QueryParamPolicy = 'strip-tracking' | 'keep-all' | 'strip-all';
export type ScreenshotFormat = 'png' | 'jpeg';
export type ScreenshotMode = 'full-page' | 'viewport' | 'both';
export type TargetMode = 'external' | 'sandbox-v1' | 'sandbox-v2';

export interface ScanConfig {
  targetMode: TargetMode;
  maxPages: number;
  maxDepth: number;
  sameOriginOnly: boolean;
  includeSubdomains: boolean;
  useSitemap: boolean;
  respectRobotsTxt: boolean;
  discoverJsRoutes: boolean;
  queryParamPolicy: QueryParamPolicy;
  includePatterns: string[];
  excludePatterns: string[];
  maxPaginationDepth: number;
  viewports: ViewportPreset[];
  screenshotMode: ScreenshotMode;
  screenshotFormat: ScreenshotFormat;
  renderDelayMs: number;
  checks: {
    functional: boolean;
    responsive: boolean;
    accessibility: boolean;
    seo: boolean;
    performance: boolean;
    interactions: boolean;
  };
  concurrency: number;
  requestDelayMs: number;
  navigationTimeoutMs: number;
  retryCount: number;
  baselineScanId?: string | null;
}

export type ScanStatus = 'queued' | 'discovering' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
export type PageStatus = 'discovered' | 'queued' | 'crawling' | 'captured' | 'failed' | 'skipped' | 'excluded';
export type FindingCategory =
  | 'functional'
  | 'responsive'
  | 'accessibility'
  | 'seo'
  | 'performance'
  | 'interaction';
export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type FindingConfidence = 'confirmed' | 'heuristic' | 'recommendation' | 'unverified';

export interface ScanRecord {
  id: string;
  targetUrl: string;
  status: ScanStatus;
  config: ScanConfig;
  startedAt: string;
  completedAt: string | null;
  totalDiscovered: number;
  totalQueued: number;
  totalProcessed: number;
  totalCaptured: number;
  totalFailed: number;
  totalSkipped: number;
  totalScreenshots: number;
  totalFindings: number;
  currentUrl: string | null;
  errorMessage: string | null;
  baselineScanId: string | null;
}

export interface PagePerformanceMetrics {
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number | null;
  domContentLoadedMs: number | null;
  loadTimeMs: number | null;
  totalTransferBytes: number;
  requestCount: number;
  imageBytes: number;
  scriptBytes: number;
  slowRequests: Array<{ url: string; durationMs: number; status: number }>;
  conditions: string;
}

export interface PageSeoSnapshot {
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  canonicalUrl: string | null;
  h1Texts: string[];
  headingOutline: Array<{ level: number; text: string }>;
  robotsMeta: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  hasStructuredData: boolean;
  hasFavicon: boolean;
  lang: string | null;
}

export interface PageRecord {
  id: string;
  scanId: string;
  slug: string;
  originalUrl: string;
  normalizedUrl: string;
  finalUrl: string | null;
  canonicalUrl: string | null;
  title: string | null;
  httpStatus: number | null;
  pageType: string | null;
  discoverySource: string;
  discoveredFrom: string | null;
  crawlDepth: number;
  status: PageStatus;
  errorDetails: string | null;
  processingMs: number | null;
  consoleErrors: Array<{ type: string; text: string; location?: string }>;
  failedRequests: Array<{ url: string; status: number | null; reason: string }>;
  brokenLinks: Array<{ href: string; text: string; status: number | null; reason: string }>;
  brokenImages: Array<{ src: string; alt: string; reason: string }>;
  seo: PageSeoSnapshot | null;
  performance: PagePerformanceMetrics | null;
}

export interface ScreenshotRecord {
  id: string;
  scanId: string;
  pageId: string;
  viewportKey: ViewportKey;
  filename: string;
  relativePath: string;
  viewportWidth: number;
  viewportHeight: number;
  imageWidth: number;
  imageHeight: number;
  screenshotType: 'full-page' | 'viewport' | 'interaction' | 'error';
  format: ScreenshotFormat;
  fileSize: number;
  capturedAt: string;
  label?: string | null;
}

export interface FindingRecord {
  id: string;
  scanId: string;
  pageId: string | null;
  pageUrl: string;
  category: FindingCategory;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  title: string;
  description: string;
  evidence: string;
  selector?: string | null;
  boundingBox?: { x: number; y: number; width: number; height: number } | null;
  recommendedFix: string;
  createdAt: string;
}

export interface InteractionRecord {
  id: string;
  scanId: string;
  pageId: string;
  elementType: string;
  accessibleName: string;
  selector: string;
  interactionType: string;
  initialState: string;
  resultingState: string;
  screenshotId: string | null;
  screenshotUrl: string | null;
  result: 'changed' | 'unchanged' | 'error' | 'skipped-unsafe';
  notes: string;
}

export interface ScanEventRecord {
  id: number;
  scanId: string;
  eventType: 'info' | 'discovery' | 'capture' | 'check' | 'warning' | 'error';
  message: string;
  pageUrl: string | null;
  timestamp: string;
}

export interface VisualDiffItem {
  id: string;
  pageSlug: string;
  normalizedUrl: string;
  viewportKey: ViewportKey;
  screenshotType: string;
  status: 'matched' | 'changed' | 'missing-in-current' | 'new-in-current' | 'size-mismatch';
  baselineScreenshotUrl: string | null;
  currentScreenshotUrl: string | null;
  diffImageUrl: string | null;
  diffPixels: number;
  totalPixels: number;
  changedPercent: number;
  exceedsThreshold: boolean;
  baselineDims: { width: number; height: number } | null;
  currentDims: { width: number; height: number } | null;
}

export interface VisualComparisonSummary {
  id: string;
  baselineScanId: string;
  currentScanId: string;
  thresholdPercent: number;
  createdAt: string;
  matchedCount: number;
  changedCount: number;
  missingInCurrentCount: number;
  newInCurrentCount: number;
  items: VisualDiffItem[];
}

export interface ScanDetailResponse {
  scan: ScanRecord;
  pages: PageRecord[];
  screenshots: ScreenshotRecord[];
  findings: FindingRecord[];
  interactions: InteractionRecord[];
  events: ScanEventRecord[];
}

export interface AppSettings {
  defaultMaxPages: number;
  defaultMaxDepth: number;
  defaultConcurrency: number;
  defaultRequestDelayMs: number;
  defaultNavigationTimeoutMs: number;
  defaultRespectRobotsTxt: boolean;
  defaultViewports: ViewportPreset[];
  theme: 'light' | 'dark';
}

export const DEFAULT_VIEWPORTS: ViewportPreset[] = [
  { key: 'desktop', label: 'Desktop', width: 1440, height: 900, enabled: true },
  { key: 'laptop', label: 'Laptop', width: 1366, height: 768, enabled: false },
  { key: 'tablet', label: 'Tablet', width: 768, height: 1024, enabled: false },
  { key: 'mobile', label: 'Mobile', width: 390, height: 844, enabled: true },
];

export const DEFAULT_SCAN_CONFIG: ScanConfig = {
  targetMode: 'external',
  maxPages: 12,
  maxDepth: 2,
  sameOriginOnly: true,
  includeSubdomains: false,
  useSitemap: true,
  respectRobotsTxt: true,
  discoverJsRoutes: true,
  queryParamPolicy: 'strip-tracking',
  includePatterns: [],
  excludePatterns: [],
  maxPaginationDepth: 3,
  viewports: DEFAULT_VIEWPORTS,
  screenshotMode: 'both',
  screenshotFormat: 'png',
  renderDelayMs: 250,
  checks: {
    functional: true,
    responsive: true,
    accessibility: true,
    seo: true,
    performance: true,
    interactions: true,
  },
  concurrency: 1,
  requestDelayMs: 150,
  navigationTimeoutMs: 20000,
  retryCount: 1,
  baselineScanId: null,
};
