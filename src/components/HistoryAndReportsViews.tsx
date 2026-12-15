import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { ScanRecord } from '../shared/types';
import { formatDuration, formatTimestamp, getDisplayHost } from '../lib/api';

interface ScanHistoryViewProps {
  scans: ScanRecord[];
  onOpenScan: (scanId: string) => void;
  onRescan: (scan: ScanRecord) => void;
  onDeleteScan: (scanId: string) => void;
}

export function ScanHistoryView({
  scans,
  onOpenScan,
  onRescan,
  onDeleteScan,
}: ScanHistoryViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scans.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.targetUrl.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        getDisplayHost(s.targetUrl).toLowerCase().includes(q)
      );
    });
  }, [scans, query, statusFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Scan History
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Inspect previous crawl runs, compare against saved baselines, or remove old local archives.
        </p>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-52 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search scans by URL or ID..."
              aria-label="Search scan history"
              className="w-full h-9 pl-9 pr-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
            {['all', 'completed', 'running', 'cancelled', 'failed'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded capitalize ${
                  statusFilter === st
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
                <th className="text-left py-2.5 px-5">Target & Scan ID</th>
                <th className="text-left py-2.5 px-3">Status</th>
                <th className="text-right py-2.5 px-3">Captured</th>
                <th className="text-right py-2.5 px-3">Screenshots</th>
                <th className="text-right py-2.5 px-3">Findings</th>
                <th className="text-right py-2.5 px-3">Duration</th>
                <th className="text-right py-2.5 px-5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((scan) => (
                <tr key={scan.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-5">
                    <button
                      type="button"
                      onClick={() => onOpenScan(scan.id)}
                      className="text-left group"
                    >
                      <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                        {getDisplayHost(scan.targetUrl)}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {formatTimestamp(scan.startedAt)} · {scan.id}
                      </div>
                    </button>
                  </td>
                  <td className="py-3 px-3 text-xs font-semibold capitalize">
                    <span
                      className={
                        scan.status === 'completed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : scan.status === 'failed'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }
                    >
                      {scan.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                    {scan.totalCaptured}/{scan.totalDiscovered}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                    {scan.totalScreenshots}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                    {scan.totalFindings}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-500">
                    {formatDuration(scan.startedAt, scan.completedAt)}
                  </td>
                  <td className="py-3 px-5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-3 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => onOpenScan(scan.id)}
                        className="text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => onRescan(scan)}
                        className="text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Rescan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteScan(scan.id)}
                        aria-label={`Delete scan ${scan.id}`}
                        className="text-red-600 dark:text-red-400 hover:text-red-800 inline-flex items-center"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No scans found matching your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface ReportsViewProps {
  scans: ScanRecord[];
  onOpenScan: (scanId: string) => void;
}

export function ReportsView({ scans, onOpenScan }: ReportsViewProps) {
  const completed = scans.filter((s) => s.status === 'completed' || s.status === 'cancelled');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Audit Reports & Exports
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Download structured ZIP packages, standalone HTML audit reports, JSON summaries, or AI-ready Markdown files.
        </p>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
        {completed.map((scan) => (
          <div
            key={scan.id}
            className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => onOpenScan(scan.id)}
                className="font-semibold text-sm text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-left"
              >
                {getDisplayHost(scan.targetUrl)}
              </button>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5 tabular-nums">
                {formatTimestamp(scan.startedAt)} · {scan.totalCaptured} pages · {scan.totalScreenshots} screenshots · {scan.totalFindings} findings
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export/zip`}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>ZIP Package</span>
              </a>
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export/html`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>HTML</span>
              </a>
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export/audit`}
                download={`AI_WEBSITE_AUDIT_${scan.id}.md`}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <span>AI Audit MD</span>
              </a>
              <a
                href={`/api/scans/${encodeURIComponent(scan.id)}/export/json`}
                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <span>JSON</span>
              </a>
            </div>
          </div>
        ))}

        {completed.length === 0 && (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Completed scans will appear here with ready-to-download ZIP, HTML, JSON, CSV, and AI audit artifacts.
          </div>
        )}
      </section>
    </div>
  );
}
