import React, { useState } from 'react';
import { Pause, Play, Square, Terminal } from 'lucide-react';
import type { ScanDetailResponse } from '../shared/types';
import { formatDuration, getDisplayHost } from '../lib/api';

interface ScanProgressViewProps {
  detail: ScanDetailResponse;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}

export function ScanProgressView({ detail, onPause, onResume, onCancel }: ScanProgressViewProps) {
  const { scan, pages, events } = detail;
  const [showLogs, setShowLogs] = useState(true);

  const isPaused = scan.status === 'paused';
  const totalKnown = Math.max(scan.totalDiscovered, 1);
  const progressRatio = Math.min(100, Math.round((scan.totalProcessed / totalKnown) * 100));

  return (
    <div className="space-y-6">
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-blue-600 dark:text-blue-400">
              Live Scan · {scan.status === 'discovering' ? 'Discovering routes' : scan.status === 'paused' ? 'Paused' : 'Exploring pages'}
            </div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
              {getDisplayHost(scan.targetUrl)}
            </h1>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
              {scan.currentUrl ? `Current URL: ${scan.currentUrl}` : scan.targetUrl}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isPaused ? (
              <button
                type="button"
                onClick={onResume}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Resume</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onPause}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-md whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        </div>

        {/* Real progress bar based on processed / discovered count */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            <span>
              Processed {scan.totalProcessed} of {scan.totalDiscovered} discovered pages (limit {scan.config.maxPages})
            </span>
            <span>Elapsed {formatDuration(scan.startedAt, scan.completedAt)}</span>
          </div>
          <div
            className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded overflow-hidden"
            role="progressbar"
            aria-valuenow={progressRatio}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Scan progress"
          >
            <div
              className="h-full bg-blue-600 transition-transform duration-300 origin-left"
              style={{ transform: `scaleX(${Math.max(0.03, progressRatio / 100)})` }}
            />
          </div>
        </div>

        {/* Live Counters */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {[
            ['Discovered', scan.totalDiscovered],
            ['Queued', scan.totalQueued],
            ['Captured', scan.totalCaptured],
            ['Failed', scan.totalFailed],
            ['Skipped', scan.totalSkipped],
            ['Screenshots', scan.totalScreenshots],
          ].map(([label, val]) => (
            <div key={String(label)}>
              <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
              <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {val}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Live Page Processing List */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Page Processing Queue ({pages.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>{showLogs ? 'Hide Logs' : 'View Logs'}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                <th className="text-left py-2.5 px-6">Page</th>
                <th className="text-left py-2.5 px-4">State</th>
                <th className="text-right py-2.5 px-4">HTTP</th>
                <th className="text-left py-2.5 px-4">Source</th>
                <th className="text-right py-2.5 px-6">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pages.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 px-6">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-md">
                      {p.title || p.slug}
                    </div>
                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-lg">
                      {p.normalizedUrl}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap text-xs font-semibold capitalize">
                    <span
                      className={
                        p.status === 'captured'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : p.status === 'failed'
                            ? 'text-red-700 dark:text-red-400'
                            : p.status === 'crawling'
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {p.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                    {p.httpStatus ?? '—'}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400">
                    {p.discoverySource} · d{p.crawlDepth}
                  </td>
                  <td className="py-2.5 px-6 text-right font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                    {p.processingMs !== null ? `${p.processingMs}ms` : '—'}
                  </td>
                </tr>
              ))}
              {pages.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Checking robots.txt, sitemaps, and seeding initial URL...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showLogs && (
        <section className="bg-slate-950 text-slate-200 border border-slate-800 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-400 mb-2">Live Crawler Activity Log</div>
          <div className="max-h-56 overflow-y-auto space-y-1 font-mono text-xs">
            {events.map((ev) => (
              <div key={ev.id} className="flex gap-2">
                <span className="text-slate-500 shrink-0 tabular-nums">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
                <span
                  className={
                    ev.eventType === 'error'
                      ? 'text-red-400'
                      : ev.eventType === 'warning'
                        ? 'text-amber-400'
                        : 'text-slate-300'
                  }
                >
                  {ev.message}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
