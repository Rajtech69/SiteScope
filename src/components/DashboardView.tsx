import React from 'react';
import { ArrowRight, Download, RefreshCw } from 'lucide-react';
import type { ScanConfig, ScanRecord } from '../shared/types';
import { formatDuration, formatTimestamp, getDisplayHost } from '../lib/api';
import { ScanConfigForm } from './ScanConfigForm';

interface DashboardViewProps {
  scans: ScanRecord[];
  defaultConfig: ScanConfig;
  submitting: boolean;
  error: string | null;
  onStartScan: (url: string, config: ScanConfig) => void;
  onOpenScan: (scanId: string) => void;
  onRescan: (scan: ScanRecord) => void;
  onNavigateHistory: () => void;
}

function statusLabelClass(status: ScanRecord['status']): string {
  switch (status) {
    case 'completed':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'failed':
      return 'text-red-700 dark:text-red-400';
    case 'running':
    case 'discovering':
      return 'text-blue-700 dark:text-blue-400';
    case 'paused':
    case 'cancelled':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function DashboardView({
  scans,
  defaultConfig,
  submitting,
  error,
  onStartScan,
  onOpenScan,
  onRescan,
  onNavigateHistory,
}: DashboardViewProps) {
  const totalPagesCaptured = scans.reduce((acc, s) => acc + s.totalCaptured, 0);
  const totalScreenshots = scans.reduce((acc, s) => acc + s.totalScreenshots, 0);
  const totalFindings = scans.reduce((acc, s) => acc + s.totalFindings, 0);
  const recentScans = scans.slice(0, 8);

  return (
    <div className="space-y-8">
      {/* Primary Scan Launcher */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
        <div className="mb-5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Crawl, inspect, and audit any website
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Discover internal pages via sitemaps and rendered links, capture multi-viewport screenshots in headless Chromium, run automated QA checks, and export a developer-ready ZIP archive.
          </p>
        </div>

        <ScanConfigForm
          initialConfig={defaultConfig}
          existingScans={scans}
          submitting={submitting}
          error={error}
          onSubmit={onStartScan}
        />
      </section>

      {/* Summary Metrics Strip */}
      <section aria-label="Workspace summary metrics" className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Recorded Scans</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {scans.length}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Pages Captured</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {totalPagesCaptured}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Screenshots Stored</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {totalScreenshots}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Audit Findings</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {totalFindings}
          </div>
        </div>
      </section>

      {/* Recent Scans Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Scans
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Persisted locally in SQLite with full page inventory and screenshot artifacts.
            </p>
          </div>
          {scans.length > 0 && (
            <button
              type="button"
              onClick={onNavigateHistory}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              View all scans
            </button>
          )}
        </div>

        {recentScans.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No scans recorded yet</p>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Enter a public website URL above, or switch the target selector to Demo Sandbox (v1) to test multi-page crawling, axe-core accessibility audits, responsive overflow checks, and ZIP exports immediately.
            </p>
            <button
              type="button"
              onClick={() => onStartScan('', { ...defaultConfig, targetMode: 'sandbox-v1' })}
              disabled={submitting}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
            >
              <span>Run Demo Sandbox Scan</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="text-left py-2.5 px-6">Target</th>
                  <th className="text-left py-2.5 px-4">Status</th>
                  <th className="text-right py-2.5 px-4">Pages</th>
                  <th className="text-right py-2.5 px-4">Shots</th>
                  <th className="text-right py-2.5 px-4">Findings</th>
                  <th className="text-right py-2.5 px-4">Duration</th>
                  <th className="text-right py-2.5 px-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {recentScans.map((scan) => (
                  <tr
                    key={scan.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-6">
                      <button
                        type="button"
                        onClick={() => onOpenScan(scan.id)}
                        className="text-left group"
                      >
                        <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                          {getDisplayHost(scan.targetUrl)}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {formatTimestamp(scan.startedAt)} · {scan.id.slice(-8)}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-semibold capitalize ${statusLabelClass(scan.status)}`}>
                        {scan.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {scan.totalCaptured}/{scan.totalDiscovered}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {scan.totalScreenshots}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {scan.totalFindings}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatDuration(scan.startedAt, scan.completedAt)}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-medium">
                        <button
                          type="button"
                          onClick={() => onOpenScan(scan.id)}
                          className="text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Inspect
                        </button>
                        {scan.status === 'completed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onRescan(scan)}
                              title="Rescan and compare against this baseline"
                              className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>Rescan</span>
                            </button>
                            <a
                              href={`/api/scans/${encodeURIComponent(scan.id)}/export/zip`}
                              className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>ZIP</span>
                            </a>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
