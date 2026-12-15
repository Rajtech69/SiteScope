import React, { useState } from 'react';
import { ExternalLink, Maximize2, X } from 'lucide-react';
import type {
  FindingRecord,
  InteractionRecord,
  PageRecord,
  ScreenshotRecord,
} from '../shared/types';
import { formatBytes, isSafeHttpUrl } from '../lib/api';

interface PageInspectorModalProps {
  scanId: string;
  page: PageRecord;
  screenshots: ScreenshotRecord[];
  findings: FindingRecord[];
  interactions: InteractionRecord[];
  onClose: () => void;
}

export function PageInspectorModal({
  scanId,
  page,
  screenshots,
  findings,
  interactions,
  onClose,
}: PageInspectorModalProps) {
  const [lightboxShot, setLightboxShot] = useState<ScreenshotRecord | null>(null);
  const [activeTab, setActiveTab] = useState<'screenshots' | 'findings' | 'network' | 'seo' | 'interactions'>('screenshots');

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect page ${page.slug}`}
    >
      <div className="w-full max-w-4xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {page.slug} · HTTP {page.httpStatus ?? '—'} · Depth {page.crawlDepth} · {page.discoverySource}
            </div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
              {page.title || 'Untitled page'}
            </h2>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate">
                {page.normalizedUrl}
              </span>
              {isSafeHttpUrl(page.normalizedUrl) && (
                <a
                  href={page.normalizedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 text-xs shrink-0"
                >
                  <span>Open</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close page inspector"
            className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Inspector Sub-Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['screenshots', `Screenshots (${screenshots.length})`],
              ['findings', `Findings (${findings.length})`],
              ['network', `Console & Network (${page.consoleErrors.length + page.failedRequests.length + page.brokenLinks.length + page.brokenImages.length})`],
              ['seo', 'SEO & Performance'],
              ['interactions', `Interactions (${interactions.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === id
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {page.errorDetails && (
            <div className="p-3.5 text-sm text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-md">
              <strong>Page Error:</strong> {page.errorDetails}
            </div>
          )}

          {activeTab === 'screenshots' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {screenshots.map((shot) => (
                <div
                  key={shot.id}
                  className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50 dark:bg-slate-950"
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
                    <div className="text-xs text-slate-700 dark:text-slate-300 truncate">
                      <span className="font-semibold capitalize">{shot.viewportKey}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span>{shot.label || shot.screenshotType}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {shot.viewportWidth}×{shot.viewportHeight}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLightboxShot(shot)}
                      aria-label={`View full resolution ${shot.filename}`}
                      className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLightboxShot(shot)}
                    className="block w-full text-left max-h-80 overflow-hidden bg-slate-100 dark:bg-slate-950"
                  >
                    <img
                      src={`/api/scans/${encodeURIComponent(scanId)}/files/${encodeURIComponent(shot.filename)}`}
                      alt={`${page.slug} ${shot.viewportKey} ${shot.screenshotType}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-auto object-cover object-top"
                    />
                  </button>
                </div>
              ))}
              {screenshots.length === 0 && (
                <p className="text-sm text-slate-500 dark:text-slate-400 col-span-2">
                  No screenshots captured for this page.
                </p>
              )}
            </div>
          )}

          {activeTab === 'findings' && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
              {findings.map((f) => (
                <div key={f.id} className="p-4 space-y-1.5">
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
                    <span className="capitalize text-slate-700 dark:text-slate-300">{f.category}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-slate-400">{f.confidence}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{f.title}</div>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{f.description}</p>
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 p-2 rounded">
                    Evidence: {f.evidence}
                    {f.selector ? ` | Selector: ${f.selector}` : ''}
                    {f.boundingBox
                      ? ` | Box: (${f.boundingBox.x}, ${f.boundingBox.y}) ${f.boundingBox.width}×${f.boundingBox.height}`
                      : ''}
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300">
                    <strong>Recommended fix:</strong> {f.recommendedFix}
                  </div>
                </div>
              ))}
              {findings.length === 0 && (
                <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                  No issues detected on this page.
                </div>
              )}
            </div>
          )}

          {activeTab === 'network' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Console & Runtime Errors ({page.consoleErrors.length})
                </h3>
                {page.consoleErrors.length === 0 ? (
                  <p className="text-xs text-slate-500">None recorded.</p>
                ) : (
                  <ul className="space-y-2">
                    {page.consoleErrors.map((ce, i) => (
                      <li
                        key={i}
                        className="p-3 text-xs font-mono bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded"
                      >
                        <div className="font-semibold text-red-700 dark:text-red-400">{ce.type}</div>
                        <div className="mt-1 text-slate-800 dark:text-slate-200 break-all">{ce.text}</div>
                        {ce.location && <div className="mt-1 text-slate-500">{ce.location}</div>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Broken Internal Links ({page.brokenLinks.length})
                </h3>
                {page.brokenLinks.length === 0 ? (
                  <p className="text-xs text-slate-500">None detected.</p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded text-xs">
                    {page.brokenLinks.map((bl, i) => (
                      <li key={i} className="p-3 flex justify-between gap-4">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{bl.text || '(No link text)'}</div>
                          <div className="font-mono text-slate-500 truncate">{bl.href}</div>
                        </div>
                        <span className="font-mono text-red-700 dark:text-red-400 shrink-0">
                          {bl.status ?? bl.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Broken Images ({page.brokenImages.length})
                </h3>
                {page.brokenImages.length === 0 ? (
                  <p className="text-xs text-slate-500">All rendered images loaded cleanly.</p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded text-xs">
                    {page.brokenImages.map((img, i) => (
                      <li key={i} className="p-3">
                        <div className="font-mono text-red-700 dark:text-red-400 break-all">{img.src}</div>
                        <div className="text-slate-500 mt-0.5">{img.reason}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Failed Network Requests ({page.failedRequests.length})
                </h3>
                {page.failedRequests.length === 0 ? (
                  <p className="text-xs text-slate-500">None recorded.</p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded text-xs">
                    {page.failedRequests.map((fr, i) => (
                      <li key={i} className="p-3 flex justify-between gap-4">
                        <span className="font-mono text-slate-700 dark:text-slate-300 break-all">{fr.url}</span>
                        <span className="font-mono text-red-700 dark:text-red-400 shrink-0">{fr.reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {activeTab === 'seo' && (
            <div className="space-y-6">
              {page.seo ? (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  <div className="p-3.5 grid grid-cols-3 gap-4">
                    <span className="text-slate-500">Title ({page.seo.titleLength} chars)</span>
                    <span className="col-span-2 font-medium">{page.seo.title ?? 'Missing'}</span>
                  </div>
                  <div className="p-3.5 grid grid-cols-3 gap-4">
                    <span className="text-slate-500">Meta Description ({page.seo.metaDescriptionLength})</span>
                    <span className="col-span-2">{page.seo.metaDescription ?? 'Missing'}</span>
                  </div>
                  <div className="p-3.5 grid grid-cols-3 gap-4">
                    <span className="text-slate-500">Canonical URL</span>
                    <span className="col-span-2 font-mono text-xs break-all">{page.seo.canonicalUrl ?? 'Not set'}</span>
                  </div>
                  <div className="p-3.5 grid grid-cols-3 gap-4">
                    <span className="text-slate-500">H1 Headings ({page.seo.h1Texts.length})</span>
                    <span className="col-span-2">{page.seo.h1Texts.join(' · ') || 'None'}</span>
                  </div>
                  <div className="p-3.5 grid grid-cols-3 gap-4">
                    <span className="text-slate-500">Language / Favicon / JSON-LD</span>
                    <span className="col-span-2 text-xs font-mono">
                      lang={page.seo.lang ?? 'unset'} · favicon={page.seo.hasFavicon ? 'yes' : 'no'} · structured-data={page.seo.hasStructuredData ? 'yes' : 'no'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-500">SEO check was not enabled for this scan.</p>
              )}

              {page.performance && (
                <div className="space-y-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Synthetic performance telemetry ({page.performance.conditions}) — synthetic lab readings, not real-user visitor metrics.
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      ['FCP', page.performance.fcpMs !== null ? `${page.performance.fcpMs} ms` : '—'],
                      ['LCP', page.performance.lcpMs !== null ? `${page.performance.lcpMs} ms` : '—'],
                      ['CLS', page.performance.cls !== null ? String(page.performance.cls) : '—'],
                      ['Page Weight', formatBytes(page.performance.totalTransferBytes)],
                      ['Requests', String(page.performance.requestCount)],
                      ['Images', formatBytes(page.performance.imageBytes)],
                      ['Scripts', formatBytes(page.performance.scriptBytes)],
                      ['DOM Ready', page.performance.domContentLoadedMs !== null ? `${page.performance.domContentLoadedMs} ms` : '—'],
                    ].map(([label, val]) => (
                      <div key={label} className="p-3 border border-slate-200 dark:border-slate-800 rounded-md">
                        <div className="text-xs text-slate-500">{label}</div>
                        <div className="mt-1 font-mono text-sm font-semibold tabular-nums">{val}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'interactions' && (
            <div className="space-y-4">
              {interactions.map((intr) => (
                <div
                  key={intr.id}
                  className="p-4 border border-slate-200 dark:border-slate-800 rounded-md space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {intr.elementType}: {intr.accessibleName}
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        intr.result === 'changed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : intr.result === 'skipped-unsafe'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {intr.result}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {intr.selector} · {intr.initialState} → {intr.resultingState}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{intr.notes}</p>
                  {intr.screenshotUrl && (
                    <img
                      src={intr.screenshotUrl}
                      alt={`Interaction result for ${intr.accessibleName}`}
                      referrerPolicy="no-referrer"
                      className="mt-2 max-h-56 w-auto border border-slate-200 dark:border-slate-800 rounded"
                    />
                  )}
                </div>
              ))}
              {interactions.length === 0 && (
                <p className="text-sm text-slate-500">No safe interactive controls captured on this page.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Full-Resolution Lightbox */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-60 bg-slate-950/90 flex flex-col p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="Full resolution screenshot preview"
        >
          <div className="flex items-center justify-between text-white pb-4">
            <div className="text-sm font-mono">
              {lightboxShot.filename} · {lightboxShot.viewportWidth}×{lightboxShot.viewportHeight} · {formatBytes(lightboxShot.fileSize)}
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
              src={`/api/scans/${encodeURIComponent(scanId)}/files/${encodeURIComponent(lightboxShot.filename)}`}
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
