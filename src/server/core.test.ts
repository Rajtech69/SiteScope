import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import {
  assertPathWithin,
  escapeHtml,
  isPrivateIpAddress,
  sanitizeFilename,
  validateUrlSyntax,
} from './security';
import {
  extractSitemapUrls,
  isAllowedByRobots,
  isUrlAllowedByScope,
  makePageSlug,
  normalizeUrl,
  parseRobotsTxt,
} from './urlUtils';
import { diffPngBuffers } from './visualDiff';
import {
  buildCsvReports,
  generateAiFixPrompt,
  generateAiWebsiteAuditMarkdown,
  generateZipArchive,
} from './reportGenerator';
import { DEFAULT_SCAN_CONFIG, type ScanRecord } from '../shared/types';

test('SSRF and private IP range detection blocks loopback, RFC1918, metadata, and IPv6 local addresses', () => {
  const blocked = [
    '127.0.0.1',
    '127.0.1.1',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1',
    'fc00::1',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateIpAddress(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowed = ['93.184.216.34', '1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:2800:220:1:248:1893:25c8:1946'];
  for (const ip of allowed) {
    assert.equal(isPrivateIpAddress(ip), false, `Expected ${ip} to be allowed`);
  }
});

test('URL syntax validation rejects unsupported protocols, credentials, localhost, and private IPs', () => {
  assert.equal(validateUrlSyntax('https://example.com/about').valid, true);
  assert.equal(validateUrlSyntax('http://localhost:3000').valid, false);
  assert.equal(validateUrlSyntax('http://127.0.0.1:8080').valid, false);
  assert.equal(validateUrlSyntax('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateUrlSyntax('file:///etc/passwd').valid, false);
  assert.equal(validateUrlSyntax('javascript:alert(1)').valid, false);
  assert.equal(validateUrlSyntax('https://user:pass@example.com').valid, false);
});

test('Path confinement and filename sanitization prevent path traversal', () => {
  const base = path.resolve('/tmp/sitescope-test-base');
  assert.equal(
    assertPathWithin(base, path.join(base, 'screenshots/home.png')),
    path.join(base, 'screenshots/home.png')
  );
  assert.throws(() => assertPathWithin(base, path.join(base, '../secret.txt')));
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.equal(escapeHtml('<script>"x"&\'</script>'), '&lt;script&gt;&quot;x&quot;&amp;&#39;&lt;/script&gt;');
});

test('URL normalization deduplicates tracking params, fragments, default ports, and trailing slashes', () => {
  const a = normalizeUrl('HTTPS://Example.COM:443/docs/?utm_source=x&b=2&a=1#section', 'strip-tracking');
  const b = normalizeUrl('https://example.com/docs?a=1&b=2&fbclid=abc', 'strip-tracking');
  assert.equal(a, b);
  assert.equal(a, 'https://example.com/docs?a=1&b=2');
  assert.equal(normalizeUrl('https://example.com/docs?a=1&b=2', 'strip-all'), 'https://example.com/docs');
});

test('robots.txt parsing and sitemap XML extraction work on urlset and sitemapindex', () => {
  const rules = parseRobotsTxt(`
    User-agent: *
    Disallow: /private
    Allow: /private/public-doc
    Sitemap: https://example.com/sitemap.xml
  `);
  assert.equal(isAllowedByRobots('/about', rules), true);
  assert.equal(isAllowedByRobots('/private/secret', rules), false);
  assert.equal(isAllowedByRobots('/private/public-doc', rules), true);
  assert.deepEqual(rules.sitemaps, ['https://example.com/sitemap.xml']);

  const urlset = extractSitemapUrls(
    `<urlset><url><loc>https://example.com/</loc></url><url><loc>https://example.com/pricing</loc></url></urlset>`
  );
  assert.deepEqual(urlset.urls, ['https://example.com/', 'https://example.com/pricing']);
  assert.deepEqual(urlset.nestedSitemaps, []);

  const index = extractSitemapUrls(
    `<sitemapindex><sitemap><loc>https://example.com/sitemap-blog.xml</loc></sitemap></sitemapindex>`
  );
  assert.deepEqual(index.nestedSitemaps, ['https://example.com/sitemap-blog.xml']);
});

test('Crawl scope enforcement handles origin, exclude patterns, pagination depth, and binary assets', () => {
  const cfg = {
    ...DEFAULT_SCAN_CONFIG,
    excludePatterns: ['/admin*'],
    maxPaginationDepth: 2,
  };
  assert.equal(isUrlAllowedByScope('https://example.com/pricing', 'https://example.com/', cfg).allowed, true);
  assert.equal(isUrlAllowedByScope('https://other.com/pricing', 'https://example.com/', cfg).allowed, false);
  assert.equal(isUrlAllowedByScope('https://example.com/admin/users', 'https://example.com/', cfg).allowed, false);
  assert.equal(isUrlAllowedByScope('https://example.com/blog?page=3', 'https://example.com/', cfg).allowed, false);
  assert.equal(isUrlAllowedByScope('https://example.com/logo.png', 'https://example.com/', cfg).allowed, false);
  assert.equal(makePageSlug(1, 'https://example.com/'), '001_homepage');
  assert.equal(makePageSlug(2, 'https://example.com/docs/intro'), '002_docs_intro');
});

test('PNG visual regression diffing reports 0% for identical images and detects pixel and size changes', () => {
  const makeSolidPng = (w: number, h: number, r: number, g: number, b: number): Buffer => {
    const png = new PNG({ width: w, height: h });
    for (let i = 0; i < png.data.length; i += 4) {
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = 255;
    }
    return PNG.sync.write(png);
  };

  const base = makeSolidPng(20, 20, 255, 255, 255);
  const same = diffPngBuffers(base, base);
  assert.equal(same.diffPixels, 0);
  assert.equal(same.changedPercent, 0);

  const altered = makeSolidPng(20, 20, 0, 0, 0);
  const diff = diffPngBuffers(base, altered);
  assert.equal(diff.diffPixels, 400);
  assert.equal(diff.changedPercent, 100);

  const taller = makeSolidPng(20, 30, 255, 255, 255);
  const resized = diffPngBuffers(base, taller);
  assert.equal(resized.sizeMismatch, true);
  assert.equal(resized.totalPixels, 600);
});

test('Report generator produces valid AI audit Markdown, AI fix prompt, CSVs, and readable ZIP manifest', async () => {
  const scan: ScanRecord = {
    id: 'scan_unit_test_01',
    targetUrl: 'https://example.com/',
    status: 'completed',
    config: DEFAULT_SCAN_CONFIG,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    totalDiscovered: 1,
    totalQueued: 0,
    totalProcessed: 1,
    totalCaptured: 1,
    totalFailed: 0,
    totalSkipped: 0,
    totalScreenshots: 0,
    totalFindings: 1,
    currentUrl: null,
    errorMessage: null,
    baselineScanId: null,
  };

  const bundle = {
    scan,
    pages: [
      {
        id: 'pg_1',
        scanId: scan.id,
        slug: '001_homepage',
        originalUrl: 'https://example.com/',
        normalizedUrl: 'https://example.com/',
        finalUrl: 'https://example.com/',
        canonicalUrl: 'https://example.com/',
        title: 'Example Domain',
        httpStatus: 200,
        pageType: 'Homepage',
        discoverySource: 'seed',
        discoveredFrom: null,
        crawlDepth: 0,
        status: 'captured' as const,
        errorDetails: null,
        processingMs: 420,
        consoleErrors: [],
        failedRequests: [],
        brokenLinks: [],
        brokenImages: [],
        seo: null,
        performance: null,
      },
    ],
    screenshots: [],
    findings: [
      {
        id: 'fnd_1',
        scanId: scan.id,
        pageId: 'pg_1',
        pageUrl: 'https://example.com/',
        category: 'seo' as const,
        severity: 'medium' as const,
        confidence: 'confirmed' as const,
        title: 'Missing meta description',
        description: 'No meta description tag found.',
        evidence: 'meta[name="description"] not present.',
        selector: null,
        boundingBox: null,
        recommendedFix: 'Add meta description.',
        createdAt: new Date().toISOString(),
      },
    ],
    interactions: [],
    events: [
      {
        id: 1,
        scanId: scan.id,
        eventType: 'info' as const,
        message: 'Scan completed.',
        pageUrl: null,
        timestamp: new Date().toISOString(),
      },
    ],
  };

  const md = generateAiWebsiteAuditMarkdown(bundle);
  assert.ok(md.includes('Missing meta description'));
  assert.ok(md.includes('001_homepage'));

  const prompt = generateAiFixPrompt(bundle);
  assert.ok(prompt.includes('Inspect the supplied website source code'));

  const csvs = buildCsvReports(bundle);
  assert.ok(csvs['pages.csv'].includes('001_homepage'));
  assert.ok(csvs['seo_issues.csv'].includes('Missing meta description'));

  const zipBuf = await generateZipArchive(bundle);
  const loadedZip = await JSZip.loadAsync(zipBuf);
  const manifestRaw = await loadedZip.file('SiteScope_Report/manifest.json')?.async('string');
  assert.ok(manifestRaw, 'manifest.json must exist inside ZIP');
  const manifest = JSON.parse(manifestRaw) as { files: string[] };
  for (const filePath of manifest.files) {
    assert.ok(loadedZip.file(filePath), `Manifest entry ${filePath} must exist inside ZIP`);
  }
});
