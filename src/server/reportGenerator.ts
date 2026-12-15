import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type {
  FindingRecord,
  InteractionRecord,
  PageRecord,
  ScanEventRecord,
  ScanRecord,
  ScreenshotRecord,
  VisualComparisonSummary,
} from '../shared/types';
import { SCANS_DIR } from './db';
import { assertPathWithin, escapeHtml, sanitizeFilename } from './security';

export interface ExportBundleInput {
  scan: ScanRecord;
  pages: PageRecord[];
  screenshots: ScreenshotRecord[];
  findings: FindingRecord[];
  interactions: InteractionRecord[];
  events: ScanEventRecord[];
  comparison?: VisualComparisonSummary | null;
}

function csvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function buildCsvReports(input: ExportBundleInput): Record<string, string> {
  const { scan, pages, findings } = input;
  const files: Record<string, string> = {};

  files['pages.csv'] = toCsv(
    [
      'page_id',
      'slug',
      'normalized_url',
      'final_url',
      'canonical_url',
      'title',
      'http_status',
      'page_type',
      'discovery_source',
      'crawl_depth',
      'status',
      'processing_ms',
      'error_details',
    ],
    pages.map((p) => [
      p.id,
      p.slug,
      p.normalizedUrl,
      p.finalUrl,
      p.canonicalUrl,
      p.title,
      p.httpStatus,
      p.pageType,
      p.discoverySource,
      p.crawlDepth,
      p.status,
      p.processingMs,
      p.errorDetails,
    ])
  );

  if (scan.config.checks.functional) {
    const brokenLinkRows: Array<Array<unknown>> = [];
    const consoleRows: Array<Array<unknown>> = [];
    for (const p of pages) {
      for (const bl of p.brokenLinks) {
        brokenLinkRows.push([p.id, p.normalizedUrl, bl.href, bl.text, bl.status, bl.reason]);
      }
      for (const ce of p.consoleErrors) {
        consoleRows.push([p.id, p.normalizedUrl, ce.type, ce.text, ce.location ?? '']);
      }
    }
    files['broken_links.csv'] = toCsv(
      ['page_id', 'page_url', 'broken_href', 'link_text', 'http_status', 'reason'],
      brokenLinkRows
    );
    files['console_errors.csv'] = toCsv(
      ['page_id', 'page_url', 'error_type', 'message', 'location'],
      consoleRows
    );
  }

  if (scan.config.checks.responsive) {
    const uiFindings = findings.filter((f) => f.category === 'responsive' || f.category === 'interaction');
    files['ui_issues.csv'] = toCsv(
      ['finding_id', 'page_url', 'category', 'severity', 'confidence', 'title', 'selector', 'evidence', 'recommended_fix'],
      uiFindings.map((f) => [
        f.id,
        f.pageUrl,
        f.category,
        f.severity,
        f.confidence,
        f.title,
        f.selector ?? '',
        f.evidence,
        f.recommendedFix,
      ])
    );
  }

  if (scan.config.checks.accessibility) {
    const a11y = findings.filter((f) => f.category === 'accessibility');
    files['accessibility.csv'] = toCsv(
      ['finding_id', 'page_url', 'severity', 'confidence', 'title', 'selector', 'evidence', 'recommended_fix'],
      a11y.map((f) => [
        f.id,
        f.pageUrl,
        f.severity,
        f.confidence,
        f.title,
        f.selector ?? '',
        f.evidence,
        f.recommendedFix,
      ])
    );
  }

  if (scan.config.checks.seo) {
    const seo = findings.filter((f) => f.category === 'seo');
    files['seo_issues.csv'] = toCsv(
      ['finding_id', 'page_url', 'severity', 'confidence', 'title', 'evidence', 'recommended_fix'],
      seo.map((f) => [f.id, f.pageUrl, f.severity, f.confidence, f.title, f.evidence, f.recommendedFix])
    );
  }

  if (scan.config.checks.performance) {
    files['performance.csv'] = toCsv(
      [
        'page_id',
        'page_url',
        'fcp_ms',
        'lcp_ms',
        'cls',
        'dom_content_loaded_ms',
        'load_time_ms',
        'total_transfer_bytes',
        'request_count',
        'image_bytes',
        'script_bytes',
        'conditions',
      ],
      pages
        .filter((p) => p.performance !== null)
        .map((p) => [
          p.id,
          p.normalizedUrl,
          p.performance?.fcpMs,
          p.performance?.lcpMs,
          p.performance?.cls,
          p.performance?.domContentLoadedMs,
          p.performance?.loadTimeMs,
          p.performance?.totalTransferBytes,
          p.performance?.requestCount,
          p.performance?.imageBytes,
          p.performance?.scriptBytes,
          p.performance?.conditions,
        ])
    );
  }

  return files;
}

export function generateAiWebsiteAuditMarkdown(input: ExportBundleInput): string {
  const { scan, pages, screenshots, findings, interactions, comparison } = input;
  const confirmed = findings.filter((f) => f.confidence === 'confirmed');
  const heuristic = findings.filter((f) => f.confidence === 'heuristic');
  const recommendations = findings.filter((f) => f.confidence === 'recommendation' || f.confidence === 'unverified');

  const lines: string[] = [];
  lines.push(`# SiteScope AI Website Audit`);
  lines.push('');
  lines.push(`- **Target URL:** ${scan.targetUrl}`);
  lines.push(`- **Scan ID:** ${scan.id}`);
  lines.push(`- **Status:** ${scan.status}`);
  lines.push(`- **Started:** ${scan.startedAt}`);
  lines.push(`- **Completed:** ${scan.completedAt ?? 'In progress'}`);
  lines.push(
    `- **Pages:** ${scan.totalDiscovered} discovered · ${scan.totalCaptured} captured · ${scan.totalFailed} failed · ${scan.totalSkipped} skipped`
  );
  lines.push(`- **Screenshots Captured:** ${screenshots.length}`);
  lines.push(
    `- **Findings:** ${findings.length} total (${confirmed.length} confirmed failures, ${heuristic.length} heuristic observations, ${recommendations.length} recommendations)`
  );
  lines.push('');
  lines.push('> **Evidence & Scope Note:** Automated accessibility checks (axe-core) do not replace a complete manual accessibility audit. Synthetic performance timings reflect local headless Chromium conditions rather than real-user visitor metrics. Source-code root causes cannot be inferred solely from rendered screenshots; inspect the application source code alongside this evidence.');
  lines.push('');

  lines.push('## 1. Discovered Routes & Page Inventory');
  lines.push('');
  lines.push('| Slug | URL | HTTP | Status | Depth | Discovery Source | Title |');
  lines.push('|---|---|---:|---|---:|---|---|');
  for (const p of pages) {
    lines.push(
      `| \`${p.slug}\` | ${p.normalizedUrl} | ${p.httpStatus ?? '—'} | ${p.status} | ${p.crawlDepth} | ${p.discoverySource} | ${(p.title ?? 'Untitled').replace(/\|/g, '\\|')} |`
    );
  }
  lines.push('');

  lines.push('## 2. Prioritized Findings');
  lines.push('');
  const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  const sortedFindings = [...findings].sort(
    (a, b) => (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9)
  );

  if (sortedFindings.length === 0) {
    lines.push('No issues were detected by the configured automated checks.');
    lines.push('');
  } else {
    for (const f of sortedFindings) {
      lines.push(`### [${f.severity.toUpperCase()} · ${f.confidence}] ${f.title}`);
      lines.push(`- **Category:** ${f.category}`);
      lines.push(`- **Page:** ${f.pageUrl}`);
      if (f.selector) lines.push(`- **Selector:** \`${f.selector}\``);
      lines.push(`- **Description:** ${f.description}`);
      lines.push(`- **Evidence:** ${f.evidence}`);
      lines.push(`- **Recommended Action:** ${f.recommendedFix}`);
      lines.push('');
    }
  }

  lines.push('## 3. Page-by-Page Observations & Screenshot References');
  lines.push('');
  for (const p of pages) {
    const pageShots = screenshots.filter((s) => s.pageId === p.id);
    const pageFindings = findings.filter((f) => f.pageId === p.id);
    const pageInteractions = interactions.filter((i) => i.pageId === p.id);
    lines.push(`### ${p.slug} — ${p.title ?? p.normalizedUrl}`);
    lines.push(`- **URL:** ${p.normalizedUrl}`);
    lines.push(`- **Status:** ${p.status} (HTTP ${p.httpStatus ?? 'N/A'})`);
    if (p.errorDetails) lines.push(`- **Error:** ${p.errorDetails}`);
    if (pageShots.length > 0) {
      lines.push('- **Screenshots:**');
      for (const s of pageShots) {
        const folder = s.screenshotType === 'interaction' ? 'interactions' : s.viewportKey;
        lines.push(
          `  - \`screenshots/${folder}/${s.filename}\` (${s.viewportWidth}x${s.viewportHeight}, ${s.screenshotType})`
        );
      }
    }
    if (p.performance) {
      lines.push(
        `- **Synthetic Performance (${p.performance.conditions}):** FCP ${p.performance.fcpMs ?? '—'}ms · LCP ${p.performance.lcpMs ?? '—'}ms · CLS ${p.performance.cls ?? '—'} · Requests ${p.performance.requestCount} · Weight ${(p.performance.totalTransferBytes / 1024).toFixed(1)} KB`
      );
    }
    if (pageInteractions.length > 0) {
      lines.push(`- **Safe Interactions Inspected:** ${pageInteractions.length}`);
      for (const intr of pageInteractions) {
        lines.push(`  - ${intr.elementType} "${intr.accessibleName}" (${intr.result}): ${intr.notes}`);
      }
    }
    lines.push(`- **Page Findings:** ${pageFindings.length}`);
    lines.push('');
  }

  if (comparison) {
    lines.push('## 4. Visual Regression Summary');
    lines.push('');
    lines.push(
      `Compared baseline \`${comparison.baselineScanId}\` against \`${comparison.currentScanId}\` (threshold ${comparison.thresholdPercent}%): ${comparison.changedCount} changed, ${comparison.matchedCount} matched, ${comparison.missingInCurrentCount} missing, ${comparison.newInCurrentCount} new.`
    );
    lines.push('');
    for (const item of comparison.items) {
      lines.push(
        `- \`${item.pageSlug}\` (${item.viewportKey}, ${item.screenshotType}): **${item.status}** — ${item.changedPercent}% pixels changed`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function generateAiFixPrompt(input: ExportBundleInput): string {
  const { scan, pages, findings } = input;
  const criticalAndHigh = findings.filter((f) => f.severity === 'critical' || f.severity === 'high');
  const topLines = criticalAndHigh
    .slice(0, 12)
    .map(
      (f, idx) =>
        `${idx + 1}. [${f.severity.toUpperCase()} / ${f.category} / ${f.confidence}] ${f.title} on ${f.pageUrl}${f.selector ? ` (selector: ${f.selector})` : ''} — Evidence: ${f.evidence}`
    );

  return [
    `You are tasked with auditing and fixing issues identified by SiteScope on ${scan.targetUrl} (Scan ID: ${scan.id}).`,
    '',
    `Summary of captured evidence:`,
    `- Discovered pages: ${pages.length} (${scan.totalCaptured} captured, ${scan.totalFailed} failed)`,
    `- Total findings: ${findings.length} (${criticalAndHigh.length} critical/high priority)`,
    '',
    topLines.length > 0 ? 'Priority findings to inspect first:' : 'No critical/high findings recorded; review medium/low recommendations in AI_WEBSITE_AUDIT.md.',
    ...topLines,
    '',
    'Follow this exact engineering workflow:',
    '1. Inspect the supplied website source code before diagnosing any root cause—do not guess source-code root causes from screenshots alone.',
    '2. Examine the captured desktop, mobile, and interaction screenshots in `screenshots/` alongside `AI_WEBSITE_AUDIT.md`.',
    '3. Read the structured CSV and JSON issue reports in `reports/` and `scan_summary.json`, distinguishing confirmed failures from heuristic observations.',
    '4. Identify underlying root causes in layout, routing, markup, assets, or scripts rather than applying superficial patches.',
    '5. Prioritize critical and high-severity functional, accessibility, and responsive overflow issues first.',
    '6. Preserve all existing working functionality and accessible interactions while making changes.',
    '7. Implement clean, minimal, maintainable corrections in the website source code.',
    '8. Run appropriate unit, build, and browser verification tests.',
    '9. Re-run SiteScope against the updated site to capture new desktop and mobile screenshots.',
    '10. Compare the new screenshots against the original baseline using SiteScope Visual Regression and confirm regressions are resolved without introducing unintended changes.',
  ].join('\n');
}

export function generateHtmlReport(input: ExportBundleInput): string {
  const { scan, pages, screenshots, findings } = input;
  const confirmedCount = findings.filter((f) => f.confidence === 'confirmed').length;
  const heuristicCount = findings.filter((f) => f.confidence === 'heuristic').length;
  const recCount = findings.filter((f) => f.confidence === 'recommendation' || f.confidence === 'unverified').length;

  const pageRows = pages
    .map(
      (p) => `<tr>
        <td><code>${escapeHtml(p.slug)}</code></td>
        <td><a href="${escapeHtml(p.normalizedUrl)}" rel="noopener noreferrer">${escapeHtml(p.normalizedUrl)}</a></td>
        <td class="num">${p.httpStatus ?? '—'}</td>
        <td>${escapeHtml(p.status)}</td>
        <td>${escapeHtml(p.discoverySource)}</td>
        <td>${escapeHtml(p.title ?? 'Untitled')}</td>
      </tr>`
    )
    .join('\n');

  const findingRows = findings
    .map(
      (f) => `<tr>
        <td><strong>${escapeHtml(f.severity.toUpperCase())}</strong></td>
        <td>${escapeHtml(f.confidence)}</td>
        <td>${escapeHtml(f.category)}</td>
        <td>${escapeHtml(f.title)}<div class="muted">${escapeHtml(f.description)}</div></td>
        <td><code>${escapeHtml(f.pageUrl)}</code>${f.selector ? `<div class="muted"><code>${escapeHtml(f.selector)}</code></div>` : ''}</td>
        <td>${escapeHtml(f.evidence)}</td>
      </tr>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SiteScope Audit Report — ${escapeHtml(scan.targetUrl)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px; line-height: 1.5; }
    .container { max-width: 1180px; margin: 0 auto; }
    h1, h2 { margin: 0 0 12px; letter-spacing: -0.02em; }
    .meta { color: #475569; font-size: 14px; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 32px; }
    .stat { background: #fff; border: 1px solid #e2e8f0; padding: 16px; border-radius: 6px; }
    .stat-label { font-size: 12px; color: #64748b; }
    .stat-val { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; margin-top: 4px; }
    section { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 20px; margin-bottom: 24px; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    th { font-weight: 600; color: #334155; background: #f8fafc; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .muted { color: #64748b; font-size: 12px; margin-top: 4px; }
    code { font-family: ui-monospace, monospace; font-size: 12px; word-break: break-all; }
    .note { background: #f1f5f9; border: 1px solid #cbd5e1; padding: 12px 16px; border-radius: 6px; font-size: 13px; color: #334155; margin-bottom: 24px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>SiteScope Website Audit Report</h1>
    <div class="meta">Target: <strong>${escapeHtml(scan.targetUrl)}</strong> · Scan ID: <code>${escapeHtml(scan.id)}</code> · Completed: ${escapeHtml(scan.completedAt ?? 'In progress')}</div>
    <div class="note">
      Automated accessibility findings (axe-core) do not replace a complete manual accessibility audit. Heuristic UI checks are labeled as <strong>heuristic</strong> and should be manually confirmed. Synthetic performance values reflect local headless browser conditions.
    </div>
    <div class="grid">
      <div class="stat"><div class="stat-label">Pages Discovered</div><div class="stat-val">${scan.totalDiscovered}</div></div>
      <div class="stat"><div class="stat-label">Pages Captured</div><div class="stat-val">${scan.totalCaptured}</div></div>
      <div class="stat"><div class="stat-label">Screenshots</div><div class="stat-val">${screenshots.length}</div></div>
      <div class="stat"><div class="stat-label">Confirmed Failures</div><div class="stat-val">${confirmedCount}</div></div>
      <div class="stat"><div class="stat-label">Heuristic Findings</div><div class="stat-val">${heuristicCount}</div></div>
      <div class="stat"><div class="stat-label">Recommendations</div><div class="stat-val">${recCount}</div></div>
    </div>
    <section>
      <h2>Page Inventory (${pages.length})</h2>
      <table>
        <thead><tr><th>Slug</th><th>URL</th><th class="num">HTTP</th><th>Status</th><th>Discovery</th><th>Title</th></tr></thead>
        <tbody>${pageRows || '<tr><td colspan="6">No pages recorded.</td></tr>'}</tbody>
      </table>
    </section>
    <section>
      <h2>Audit Findings (${findings.length})</h2>
      <table>
        <thead><tr><th>Severity</th><th>Confidence</th><th>Category</th><th>Finding</th><th>Page / Selector</th><th>Evidence</th></tr></thead>
        <tbody>${findingRows || '<tr><td colspan="6">No findings recorded.</td></tr>'}</tbody>
      </table>
    </section>
  </div>
</body>
</html>`;
}

export async function generateZipArchive(input: ExportBundleInput): Promise<Buffer> {
  const { scan, pages, screenshots, findings, interactions, events, comparison } = input;
  const zip = new JSZip();
  const root = zip.folder('SiteScope_Report');
  if (!root) throw new Error('Failed to initialize ZIP archive.');

  const manifestFiles: string[] = [];
  const addTextFile = (relPath: string, content: string): void => {
    root.file(relPath, content);
    manifestFiles.push(`SiteScope_Report/${relPath}`);
  };

  const readme = [
    '# SiteScope Audit Package',
    '',
    `Target URL: ${scan.targetUrl}`,
    `Scan ID: ${scan.id}`,
    `Exported At: ${new Date().toISOString()}`,
    '',
    '## Package Contents',
    '- `AI_WEBSITE_AUDIT.md`: Structured audit report formatted for developers and AI coding agents.',
    '- `scan_report.html`: Standalone human-readable HTML report.',
    '- `scan_summary.json`: Complete structured JSON export of pages, findings, interactions, and metadata.',
    '- `manifest.json`: Index of every exported artifact in this ZIP archive.',
    '- `pages/`: Per-page metadata JSON records.',
    '- `screenshots/`: Captured viewport, full-page, and interaction screenshots.',
    '- `reports/`: CSV tables for enabled test suites.',
    '- `logs/`: Crawler activity and explicit failed-page explanations.',
    '',
    'No authentication credentials or browser session secrets are included in this archive.',
  ].join('\n');

  addTextFile('README.md', readme);
  addTextFile('AI_WEBSITE_AUDIT.md', generateAiWebsiteAuditMarkdown(input));
  addTextFile('scan_report.html', generateHtmlReport(input));

  // Per-page folders
  for (const p of pages) {
    const safeSlug = sanitizeFilename(p.slug);
    const pageMeta = {
      ...p,
      screenshots: screenshots
        .filter((s) => s.pageId === p.id)
        .map((s) => ({
          id: s.id,
          viewportKey: s.viewportKey,
          screenshotType: s.screenshotType,
          file: `screenshots/${s.screenshotType === 'interaction' ? 'interactions' : s.viewportKey}/${s.filename}`,
          viewportWidth: s.viewportWidth,
          viewportHeight: s.viewportHeight,
        })),
      findings: findings.filter((f) => f.pageId === p.id),
      interactions: interactions.filter((i) => i.pageId === p.id),
    };
    addTextFile(`pages/${safeSlug}/metadata.json`, JSON.stringify(pageMeta, null, 2));
  }

  // Screenshots
  const scanDir = assertPathWithin(SCANS_DIR, path.join(SCANS_DIR, scan.id));
  for (const s of screenshots) {
    const diskPath = assertPathWithin(scanDir, path.join(scanDir, s.relativePath));
    if (fs.existsSync(diskPath)) {
      const folder = s.screenshotType === 'interaction' ? 'interactions' : s.viewportKey;
      const safeName = sanitizeFilename(s.filename);
      const rel = `screenshots/${folder}/${safeName}`;
      root.file(rel, fs.readFileSync(diskPath));
      manifestFiles.push(`SiteScope_Report/${rel}`);
    }
  }

  // Visual regression artifacts if present
  if (comparison) {
    for (const item of comparison.items) {
      if (item.diffImageUrl) {
        const diffName = sanitizeFilename(path.basename(item.diffImageUrl));
        const diffDisk = assertPathWithin(scanDir, path.join(scanDir, 'diffs', diffName));
        if (fs.existsSync(diffDisk)) {
          const rel = `visual_regression/differences/${diffName}`;
          root.file(rel, fs.readFileSync(diffDisk));
          manifestFiles.push(`SiteScope_Report/${rel}`);
        }
      }
    }
    addTextFile('visual_regression/comparison_summary.json', JSON.stringify(comparison, null, 2));
  }

  // CSV reports (only for enabled checks)
  const csvMap = buildCsvReports(input);
  for (const [filename, content] of Object.entries(csvMap)) {
    addTextFile(`reports/${filename}`, content);
  }

  // Logs
  const crawlerLog = events
    .map((e) => `[${e.timestamp}] [${e.eventType.toUpperCase()}] ${e.pageUrl ? `(${e.pageUrl}) ` : ''}${e.message}`)
    .join('\n');
  addTextFile('logs/crawler.log', `${crawlerLog}\n`);

  const failedPages = pages.filter((p) => p.status === 'failed');
  const failedLog =
    failedPages.length === 0
      ? 'No failed pages recorded during this scan.\n'
      : failedPages
          .map((p) => `${p.normalizedUrl} | HTTP ${p.httpStatus ?? 'N/A'} | ${p.errorDetails ?? 'Unknown failure'}`)
          .join('\n') + '\n';
  addTextFile('logs/failed_pages.log', failedLog);

  const summaryPayload = {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    scan,
    counts: {
      pagesDiscovered: scan.totalDiscovered,
      pagesCaptured: scan.totalCaptured,
      pagesFailed: scan.totalFailed,
      screenshots: screenshots.length,
      findings: findings.length,
      interactions: interactions.length,
    },
    pages,
    screenshots,
    findings,
    interactions,
    comparison: comparison ?? null,
  };
  addTextFile('scan_summary.json', JSON.stringify(summaryPayload, null, 2));

  const manifestPayload = {
    schemaVersion: '1.0',
    scanId: scan.id,
    targetUrl: scan.targetUrl,
    generatedAt: new Date().toISOString(),
    fileCount: manifestFiles.length + 1,
    files: [...manifestFiles, 'SiteScope_Report/manifest.json'].sort(),
  };
  root.file('manifest.json', JSON.stringify(manifestPayload, null, 2));

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
