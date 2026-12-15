import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Grid2x2,
  LayoutGrid,
  Maximize2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  FindingCategory,
  FindingConfidence,
  PageRecord,
  ScanDetailResponse,
  ScanRecord,
  ScreenshotRecord,
} from '../shared/types';
import {
  fetchAiFixPrompt,
  fetchAuditMarkdown,
  formatBytes,
  formatDuration,
  formatTimestamp,
  getDisplayHost,
} from '../lib/api';
import { PageInspectorModal } from './PageInspectorModal';
import { VisualRegressionTab } from './VisualRegressionTab';

type ResultTab =
  | 'overview'
  | 'pages'
  | 'screenshots'
  | 'findings'
  | 'interactions'
  | 'regression'
  | 'exports';

interface ScanResultsViewProps {
  detail: ScanDetailResponse;
  allScans: ScanRecord[];
  onRescan: (scan: ScanRecord) => void;
  onRescanSandboxV2: (baselineScan: ScanRecord) => void;
}

export function ScanResultsView({
  detail,
  allScans,
  onRescan,
  onRescanSandboxV2,
}: ScanResultsViewProps) {
  const { scan, pages, screenshots, findings, interactions } = detail;
  const [tab, setTab] = useState<ResultTab>('overview');
  const [inspectedPage, setInspectedPage] = useState<PageRecord | null>(null);
  const [lightboxShot, setLightboxShot] = useState<ScreenshotRecord | null>(null);

  // Page inventory filter
  const [pageQuery, setPageQuery] = useState('');
  const [pageStatusFilter, setPageStatusFilter] = useState<string>('all');

  // Screenshots filter
  const [vpFilter, setVpFilter] = useState<string>('all');
  const [contactSheet, setContactSheet] = useState(false);

  // Findings filter
  const [findingQuery, setFindingQuery] = useState('');
  const [catFilter, setCatFilter] = useState<FindingCategory | 'all'>('all');
  const [confFilter, setConfFilter] = useState<FindingConfidence | 'all'>('all');

  // Exports state
  const [auditMd, setAuditMd] = useState<string | null>(null);
  const [fixPrompt, setFixPrompt] = useState<string | null>(null);
  const [loadingExport, setLoadingExport] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const pageById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const confirmedCount = findings.filter((f) => f.confidence === 'confirmed').length;
  const heuristicCount = findings.filter((f) => f.confidence === 'heuristic').length;
  const recommendationCount = findings.filter(
    (f) => f.confidence === 'recommendation' || f.confidence === 'unverified'
  ).length;

  const filteredPages = useMemo(() => {
    const q = pageQuery.trim().toLowerCase();
    return pages.filter((p) => {
      if (pageStatusFilter !== 'all' && p.status !== pageStatusFilter) return false;
      if (!q) return true;
      return (
        p.normalizedUrl.toLowerCase().includes(q) ||
        (p.title ?? '').toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q)
      );
    });
  }, [pages, pageQuery, pageStatusFilter]);

  const filteredShots = useMemo(() => {
    return screenshots.filter((s) => {
      if (vpFilter === 'all') return true;
      if (vpFilter === 'interactions') return s.screenshotType === 'interaction';
      return s.viewportKey === vpFilter && s.screenshotType !== 'interaction';
    });
  }, [screenshots, vpFilter]);

  const filteredFindings = useMemo(() => {
    const q = findingQuery.trim().toLowerCase();
    return findings.filter((f) => {
      if (catFilter !== 'all' && f.category !== catFilter) return false;
      if (confFilter !== 'all' && f.confidence !== confFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.pageUrl.toLowerCase().includes(q) ||
        (f.selector ?? '').toLowerCase().includes(q)
      );
    });
  }, [findings, findingQuery, catFilter, confFilter]);

  const handleLoadAuditMd = async () => {
    setLoadingExport(true);
    try {
      const md = await fetchAuditMarkdown(scan.id);
      setAuditMd(md);
    } finally {
      setLoadingExport(false);
    }
  };

  const handleGeneratePrompt = async () => {
    setLoadingExport(true);
    try {
      const prompt = await fetchAiFixPrompt(scan.id);
      setFixPrompt(prompt);
    } finally {
      setLoadingExport(false);
    }
  };

  const handleCopyPrompt = async () => {
    if (!fixPrompt) return;
    await navigator.clipboard.writeText(fixPrompt).catch(() => {});
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Scan Summary Header */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span
                className={`font-semibold capitalize ${
                  scan.status === 'completed'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : scan.status === 'failed'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {scan.status}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{scan.id}</span>
              <span aria-hidden="true">·</span>
              <span>{formatTimestamp(scan.startedAt)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatDuration(scan.startedAt, scan.completedAt)}</span>
            </div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100 truncate">
              {getDisplayHost(scan.targetUrl)}
            </h1>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
              {scan.targetUrl}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onRescan(scan)}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Rescan</span>
            </button>
            <a
              href={`/api/scans/${encodeURIComponent(scan.id)}/export/zip`}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download ZIP</span>
            </a>
          </div>
        </div>

        {/* Metrics Row */}
        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            ['Discovered', scan.totalDiscovered],
            ['Captured', scan.totalCaptured],
            ['Failed Pages', scan.totalFailed],
            ['Screenshots', screenshots.length],
            ['Confirmed Issues', confirmedCount],
            ['Heuristic / Recs', heuristicCount + recommendationCount],
          ].map(([label, val]) => (
            <div key={String(label)}>
              <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
              <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {val}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Results Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Scan results sections"
        className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800"
      >
        {(
          [
            ['overview', 'Overview'],
            ['pages', `Page Inventory (${pages.length})`],
            ['screenshots', `Screenshots (${screenshots.length})`],
            ['findings', `Findings (${findings.length})`],
            ['interactions', `Interactions (${interactions.length})`],
            ['regression', 'Visual Regression'],
            ['exports', 'Exports & AI Audit'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === id
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Findings Breakdown by Category
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {(
                [
                  ['functional', 'Functional, Broken Links, Images & Console'],
                  ['responsive', 'Responsive & Viewport Overflow (Heuristic)'],
                  ['accessibility', 'Accessibility (Automated axe-core)'],
                  ['seo', 'SEO Metadata, Titles & Headings'],
                  ['performance', 'Synthetic Performance Metrics'],
                ] as const
              ).map(([cat, title]) => {
                const list = findings.filter((f) => f.category === cat);
                const crit = list.filter((f) => f.severity === 'critical' || f.severity === 'high').length;
                return (
                  <div key={cat} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{title}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {list.length} total · {crit} critical/high
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCatFilter(cat);
                        setTab('findings');
                      }}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                    >
                      Inspect
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Evidence & Audit Standards
            </h2>
            <ul className="space-y-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <li>
                <strong className="text-slate-900 dark:text-slate-100">Confirmed vs Heuristic:</strong> Confirmed failures represent concrete HTTP errors, broken resources, runtime exceptions, or axe-core rule violations. Layout overflow and synthetic timing checks are labeled as heuristic for manual confirmation.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-100">Accessibility Scope:</strong> Automated axe-core testing surfaces common WCAG violations but does not replace a full manual screen-reader and keyboard audit.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-100">Source Code Context:</strong> SiteScope reports observable evidence per URL and selector; inspect source code before applying fixes.
              </li>
            </ul>
            <div className="pt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setTab('exports');
                  void handleGeneratePrompt();
                }}
                className="w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Generate AI Fix Prompt</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB: PAGE INVENTORY */}
      {tab === 'pages' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-56 max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pageQuery}
                onChange={(e) => setPageQuery(e.target.value)}
                placeholder="Search URL, title, or slug..."
                aria-label="Search discovered pages"
                className="w-full h-9 pl-9 pr-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
              {['all', 'captured', 'failed', 'excluded'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setPageStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded capitalize ${
                    pageStatusFilter === st
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="text-left py-2.5 px-5">Page & URL</th>
                  <th className="text-right py-2.5 px-3">HTTP</th>
                  <th className="text-left py-2.5 px-3">Status</th>
                  <th className="text-left py-2.5 px-3">Type / Source</th>
                  <th className="text-right py-2.5 px-3">Shots</th>
                  <th className="text-right py-2.5 px-3">Issues</th>
                  <th className="text-right py-2.5 px-5">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredPages.map((p) => {
                  const pShots = screenshots.filter((s) => s.pageId === p.id).length;
                  const pIssues = findings.filter((f) => f.pageId === p.id).length;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {p.title || p.slug}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-md">
                          {p.normalizedUrl}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                        {p.httpStatus ?? '—'}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold capitalize">
                        <span
                          className={
                            p.status === 'captured'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : p.status === 'failed'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-500'
                          }
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400">
                        {p.pageType ?? 'Page'} · {p.discoverySource} · d{p.crawlDepth}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">{pShots}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">{pIssues}</td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => setInspectedPage(p)}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                        >
                          Open Inspector
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: SCREENSHOT GALLERY */}
      {tab === 'screenshots' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md overflow-x-auto">
              {['all', 'desktop', 'laptop', 'tablet', 'mobile', 'interactions'].map((vp) => (
                <button
                  key={vp}
                  type="button"
                  onClick={() => setVpFilter(vp)}
                  className={`px-3 py-1.5 text-xs font-medium rounded capitalize whitespace-nowrap ${
                    vpFilter === vp
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {vp}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setContactSheet((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {contactSheet ? <LayoutGrid className="h-3.5 w-3.5" /> : <Grid2x2 className="h-3.5 w-3.5" />}
              <span>{contactSheet ? 'Standard Gallery' : 'Contact Sheet View'}</span>
            </button>
          </div>

          <div
            className={`grid gap-4 ${
              contactSheet
                ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
                : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {filteredShots.map((shot) => {
              const p = pageById.get(shot.pageId);
              return (
                <div
                  key={shot.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => setLightboxShot(shot)}
                    className={`relative block w-full overflow-hidden bg-slate-100 dark:bg-slate-950 ${
                      contactSheet ? 'h-40' : 'h-60'
                    }`}
                  >
                    <img
                      src={`/api/scans/${encodeURIComponent(scan.id)}/files/${encodeURIComponent(shot.filename)}`}
                      alt={`${p?.slug ?? shot.pageId} ${shot.viewportKey} ${shot.screenshotType}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  </button>
                  <div className="p-3.5 flex items-start justify-between gap-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {p?.title || p?.slug || shot.filename}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5 truncate">
                        {shot.viewportKey} · {shot.label || shot.screenshotType} · {shot.viewportWidth}×{shot.viewportHeight}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLightboxShot(shot)}
                      aria-label={`Inspect ${shot.filename} at full resolution`}
                      className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 shrink-0"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: ISSUE EXPLORER */}
      {tab === 'findings' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-52">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={findingQuery}
                onChange={(e) => setFindingQuery(e.target.value)}
                placeholder="Filter findings by title, selector, or URL..."
                aria-label="Filter findings"
                className="w-full h-9 pl-9 pr-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>

            <select
              aria-label="Filter by category"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as FindingCategory | 'all')}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="all">All categories</option>
              <option value="functional">Functional</option>
              <option value="responsive">Responsive</option>
              <option value="accessibility">Accessibility</option>
              <option value="seo">SEO</option>
              <option value="performance">Performance</option>
            </select>

            <select
              aria-label="Filter by confidence"
              value={confFilter}
              onChange={(e) => setConfFilter(e.target.value as FindingConfidence | 'all')}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              <option value="all">All confidence levels</option>
              <option value="confirmed">Confirmed failures</option>
              <option value="heuristic">Heuristic observations</option>
              <option value="recommendation">Recommendations</option>
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
            {filteredFindings.map((f) => {
              const targetPage = f.pageId ? pageById.get(f.pageId) : undefined;
              return (
                <div key={f.id} className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold uppercase ${
                          f.severity === 'critical' || f.severity === 'high'
                            ? 'text-red-700 dark:text-red-400'
                            : f.severity === 'medium'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {f.severity}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="capitalize font-medium text-slate-700 dark:text-slate-300">{f.category}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">{f.confidence}</span>
                    </div>
                    {targetPage && (
                      <button
                        type="button"
                        onClick={() => setInspectedPage(targetPage)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        Inspect Page
                      </button>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{f.title}</div>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{f.description}</p>
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 p-2.5 rounded break-all">
                    <div>URL: {f.pageUrl}</div>
                    <div>Evidence: {f.evidence}</div>
                    {f.selector && <div>Selector: {f.selector}</div>}
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300">
                    <strong>Recommended action:</strong> {f.recommendedFix}
                  </div>
                </div>
              );
            })}
            {filteredFindings.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No findings match the current filter criteria.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: INTERACTIONS */}
      {tab === 'interactions' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
          {interactions.map((intr) => {
            const p = pageById.get(intr.pageId);
            return (
              <div key={intr.id} className="p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{intr.elementType}</span>
                    <span className="text-slate-400">·</span>
                    <span
                      className={`font-semibold ${
                        intr.result === 'changed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : intr.result === 'skipped-unsafe'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {intr.result}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono text-slate-500">{p?.slug}</span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    "{intr.accessibleName}"
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {intr.selector} · {intr.initialState} → {intr.resultingState}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{intr.notes}</p>
                </div>
                {intr.screenshotUrl && (
                  <img
                    src={intr.screenshotUrl}
                    alt={`After clicking ${intr.accessibleName}`}
                    referrerPolicy="no-referrer"
                    className="w-56 h-auto border border-slate-200 dark:border-slate-800 rounded shrink-0"
                  />
                )}
              </div>
            );
          })}
          {interactions.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No interactive components were captured during this scan.
            </div>
          )}
        </section>
      )}

      {/* TAB: VISUAL REGRESSION */}
      {tab === 'regression' && (
        <VisualRegressionTab
          currentScan={scan}
          allScans={allScans}
          onRescanSandboxV2={() => onRescanSandboxV2(scan)}
        />
      )}

      {/* TAB: EXPORTS & AI AUDIT */}
      {tab === 'exports' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Developer & AI Coding-Agent Export Package
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Every archive contains verified evidence references, structured CSV/JSON reports, captured screenshots, logs, and AI_WEBSITE_AUDIT.md with zero session secrets.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export/zip`}
                className="h-10 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                <span>Download Complete ZIP Package</span>
              </a>
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export/html`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-4 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Open HTML Report</span>
              </a>
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export/json`}
                className="h-10 px-4 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <FileCode2 className="h-4 w-4" />
                <span>Download JSON Summary</span>
              </a>
              <button
                type="button"
                onClick={handleGeneratePrompt}
                disabled={loadingExport}
                className="h-10 px-4 inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
              >
                <Sparkles className="h-4 w-4" />
                <span>Generate AI Fix Prompt</span>
              </button>
              <button
                type="button"
                onClick={handleLoadAuditMd}
                disabled={loadingExport}
                className="h-10 px-4 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <span>Preview AI_WEBSITE_AUDIT.md</span>
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                Individual CSV Reports
              </div>
              <div className="flex flex-wrap gap-3 text-xs font-mono">
                {[
                  'pages.csv',
                  'broken_links.csv',
                  'console_errors.csv',
                  'ui_issues.csv',
                  'accessibility.csv',
                  'seo_issues.csv',
                  'performance.csv',
                ].map((csvName) => (
                  <a
                    key={csvName}
                    href={`/api/scans/${encodeURIComponent(scan.id)}/export/csv/${csvName}`}
                    className="text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {csvName}
                  </a>
                ))}
              </div>
            </div>
          </div>

          {fixPrompt && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  AI Coding-Agent Fix Prompt
                </h3>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copiedPrompt ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedPrompt ? 'Copied' : 'Copy Prompt'}</span>
                </button>
              </div>
              <pre className="p-4 text-xs font-mono whitespace-pre-wrap bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md max-h-96 overflow-y-auto text-slate-800 dark:text-slate-200">
                {fixPrompt}
              </pre>
            </div>
          )}

          {auditMd && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                AI_WEBSITE_AUDIT.md Preview
              </h3>
              <pre className="p-4 text-xs font-mono whitespace-pre-wrap bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md max-h-96 overflow-y-auto text-slate-800 dark:text-slate-200">
                {auditMd}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Page Inspector Modal */}
      {inspectedPage && (
        <PageInspectorModal
          scanId={scan.id}
          page={inspectedPage}
          screenshots={screenshots.filter((s) => s.pageId === inspectedPage.id)}
          findings={findings.filter((f) => f.pageId === inspectedPage.id)}
          interactions={interactions.filter((i) => i.pageId === inspectedPage.id)}
          onClose={() => setInspectedPage(null)}
        />
      )}

      {/* Gallery Full-Resolution Lightbox */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-60 bg-slate-950/90 flex flex-col p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="Full resolution screenshot preview"
        >
          <div className="flex items-center justify-between text-white pb-4">
            <div className="text-sm font-mono">
              {lightboxShot.filename} · {lightboxShot.viewportWidth}×{lightboxShot.viewportHeight} ·{' '}
              {formatBytes(lightboxShot.fileSize)}
            </div>
            <button
              type="button"
              onClick={() => setLightboxShot(null)}
              aria-label="Close full resolution preview"
              className="p-2 text-slate-300 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex-1 overflow-auto flex items-start justify-center">
            <img
              src={`/api/scans/${encodeURIComponent(scan.id)}/files/${encodeURIComponent(lightboxShot.filename)}`}
              alt={lightboxShot.filename}
              referrerPolicy="no-referrer"
              className="max-w-none border border-slate-700"
            />
          </div>
        </div>
      )}
    </div>
  );
}
