import React, { useEffect, useState } from 'react';
import { Columns2, GitCompare, Layers, RefreshCw } from 'lucide-react';
import type { ScanRecord, VisualComparisonSummary, VisualDiffItem } from '../shared/types';
import { fetchComparisons, getDisplayHost, runComparisonApi } from '../lib/api';

interface VisualRegressionTabProps {
  currentScan: ScanRecord;
  allScans: ScanRecord[];
  onRescanSandboxV2?: () => void;
}

export function VisualRegressionTab({
  currentScan,
  allScans,
  onRescanSandboxV2,
}: VisualRegressionTabProps) {
  const candidates = allScans.filter((s) => s.id !== currentScan.id && s.status === 'completed');
  const [baselineId, setBaselineId] = useState<string>(
    currentScan.baselineScanId || candidates[0]?.id || ''
  );
  const [threshold, setThreshold] = useState<number>(0.5);
  const [comparisons, setComparisons] = useState<VisualComparisonSummary[]>([]);
  const [activeComparison, setActiveComparison] = useState<VisualComparisonSummary | null>(null);
  const [selectedItem, setSelectedItem] = useState<VisualDiffItem | null>(null);
  const [viewMode, setViewMode] = useState<'side-by-side' | 'overlay' | 'diff'>('side-by-side');
  const [overlaySplit, setOverlaySplit] = useState<number>(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchComparisons(currentScan.id)
      .then((res) => {
        setComparisons(res.comparisons);
        if (res.comparisons.length > 0) {
          setActiveComparison(res.comparisons[0]);
          setSelectedItem(res.comparisons[0].items[0] ?? null);
        }
      })
      .catch(() => {});
  }, [currentScan.id]);

  const handleRunCompare = async () => {
    if (!baselineId) return;
    setLoading(true);
    setError(null);
    try {
      const { comparison } = await runComparisonApi(currentScan.id, baselineId, threshold);
      setActiveComparison(comparison);
      setSelectedItem(comparison.items[0] ?? null);
      setComparisons((prev) => [comparison, ...prev.filter((c) => c.id !== comparison.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Visual Regression Comparison
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compare matched PNG screenshots pixel-by-pixel against a saved baseline scan. Visual changes are reported objectively and are not automatically labeled as defects.
            </p>
          </div>
          {currentScan.config.targetMode === 'sandbox-v1' && onRescanSandboxV2 && (
            <button
              type="button"
              onClick={onRescanSandboxV2}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Rescan Updated Sandbox (v2) & Compare</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-56">
            <label htmlFor="vr-baseline" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Baseline Scan
            </label>
            <select
              id="vr-baseline"
              value={baselineId}
              onChange={(e) => setBaselineId(e.target.value)}
              className="w-full h-9 px-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            >
              {candidates.length === 0 ? (
                <option value="">No other completed scans available yet</option>
              ) : (
                candidates.map((s) => (
                  <option key={s.id} value={s.id}>
                    {getDisplayHost(s.targetUrl)} · {s.id.slice(-8)} ({s.totalScreenshots} shots)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="w-36">
            <label htmlFor="vr-threshold" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Threshold (%)
            </label>
            <input
              id="vr-threshold"
              type="number"
              min={0.01}
              max={50}
              step={0.1}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value) || 0.5)}
              className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
            />
          </div>

          <button
            type="button"
            disabled={!baselineId || loading}
            onClick={handleRunCompare}
            className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md whitespace-nowrap"
          >
            <GitCompare className="h-3.5 w-3.5" />
            <span>{loading ? 'Comparing...' : 'Run Comparison'}</span>
          </button>
        </div>

        {error && (
          <div className="p-3 text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded">
            {error}
          </div>
        )}
      </div>

      {activeComparison ? (
        <div className="space-y-5">
          {/* Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-4">
              <div className="text-xs text-slate-500">Matched (within threshold)</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {activeComparison.matchedCount}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Visual Changes</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {activeComparison.changedCount}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Missing in Current</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-red-700 dark:text-red-400">
                {activeComparison.missingInCurrentCount}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">New in Current</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {activeComparison.newInCurrentCount}
              </div>
            </div>
          </div>

          {/* Item Selector & Visual Viewer */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Compared Captures ({activeComparison.items.length})
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
                {activeComparison.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      selectedItem?.id === item.id
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.pageSlug}
                      </span>
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          item.exceedsThreshold
                            ? 'text-amber-700 dark:text-amber-400'
                            : item.status === 'missing-in-current'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {item.status === 'missing-in-current'
                          ? 'missing'
                          : item.status === 'new-in-current'
                            ? 'new'
                            : `${item.changedPercent}%`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {item.viewportKey} · {item.screenshotType} · {item.status}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
              {selectedItem ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {selectedItem.pageSlug} ({selectedItem.viewportKey} · {selectedItem.screenshotType})
                      </div>
                      <div className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                        {selectedItem.diffPixels.toLocaleString()} / {selectedItem.totalPixels.toLocaleString()} pixels changed ({selectedItem.changedPercent}%)
                      </div>
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
                      {(
                        [
                          ['side-by-side', 'Side-by-Side', Columns2],
                          ['overlay', 'Overlay', Layers],
                          ['diff', 'Diff Image', GitCompare],
                        ] as const
                      ).map(([mode, label, Icon]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setViewMode(mode)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded inline-flex items-center gap-1.5 whitespace-nowrap ${
                            viewMode === mode
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {viewMode === 'side-by-side' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-500">Baseline</div>
                        {selectedItem.baselineScreenshotUrl ? (
                          <img
                            src={selectedItem.baselineScreenshotUrl}
                            alt="Baseline screenshot"
                            referrerPolicy="no-referrer"
                            className="w-full h-auto border border-slate-200 dark:border-slate-800 rounded"
                          />
                        ) : (
                          <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded">
                            Not present in baseline
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-500">Current</div>
                        {selectedItem.currentScreenshotUrl ? (
                          <img
                            src={selectedItem.currentScreenshotUrl}
                            alt="Current screenshot"
                            referrerPolicy="no-referrer"
                            className="w-full h-auto border border-slate-200 dark:border-slate-800 rounded"
                          />
                        ) : (
                          <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded">
                            Missing in current scan
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {viewMode === 'overlay' &&
                    selectedItem.baselineScreenshotUrl &&
                    selectedItem.currentScreenshotUrl && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                          <span>Baseline</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={overlaySplit}
                            aria-label="Overlay split percentage"
                            onChange={(e) => setOverlaySplit(Number(e.target.value))}
                            className="flex-1"
                          />
                          <span>Current ({overlaySplit}%)</span>
                        </div>
                        <div className="relative overflow-hidden border border-slate-200 dark:border-slate-800 rounded">
                          <img
                            src={selectedItem.baselineScreenshotUrl}
                            alt="Baseline layer"
                            referrerPolicy="no-referrer"
                            className="w-full h-auto block"
                          />
                          <div
                            className="absolute inset-0 overflow-hidden"
                            style={{ clipPath: `inset(0 0 0 ${100 - overlaySplit}%)` }}
                          >
                            <img
                              src={selectedItem.currentScreenshotUrl}
                              alt="Current layer"
                              referrerPolicy="no-referrer"
                              className="w-full h-auto block"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                  {viewMode === 'diff' && (
                    <div>
                      {selectedItem.diffImageUrl ? (
                        <img
                          src={selectedItem.diffImageUrl}
                          alt="Pixel difference map"
                          referrerPolicy="no-referrer"
                          className="w-full h-auto border border-slate-200 dark:border-slate-800 rounded"
                        />
                      ) : (
                        <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded">
                          Difference image unavailable because the page was missing in one of the scans.
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-500">Select a compared screenshot on the left to inspect differences.</p>
              )}
            </div>
          </div>

          {comparisons.length > 1 && (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {comparisons.length} saved comparison run(s) available for this scan.
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No comparison run yet</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Select a completed baseline scan above and run a pixel comparison, or use the "Rescan Updated Sandbox (v2) & Compare" button to see side-by-side layout and pixel diffs immediately.
          </p>
        </div>
      )}
    </div>
  );
}
