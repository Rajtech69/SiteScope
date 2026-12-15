import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Play, ShieldCheck } from 'lucide-react';
import {
  DEFAULT_SCAN_CONFIG,
  type QueryParamPolicy,
  type ScanConfig,
  type ScanRecord,
  type ScreenshotFormat,
  type ScreenshotMode,
} from '../shared/types';

interface ScanConfigFormProps {
  initialConfig?: ScanConfig;
  initialUrl?: string;
  showAdvancedByDefault?: boolean;
  existingScans?: ScanRecord[];
  submitting: boolean;
  error: string | null;
  onSubmit: (targetUrl: string, config: ScanConfig) => void;
}

export function ScanConfigForm({
  initialConfig = DEFAULT_SCAN_CONFIG,
  initialUrl = '',
  showAdvancedByDefault = false,
  existingScans = [],
  submitting,
  error,
  onSubmit,
}: ScanConfigFormProps) {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [config, setConfig] = useState<ScanConfig>(initialConfig);
  const [advancedOpen, setAdvancedOpen] = useState(showAdvancedByDefault);
  const [includeText, setIncludeText] = useState(initialConfig.includePatterns.join(', '));
  const [excludeText, setExcludeText] = useState(initialConfig.excludePatterns.join(', '));
  const [localError, setLocalError] = useState<string | null>(null);

  const completedScans = existingScans.filter((s) => s.status === 'completed');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (config.targetMode === 'external') {
      const trimmed = urlInput.trim();
      if (!trimmed) {
        setLocalError('Enter a website URL starting with https:// or http://, or pick the built-in sandbox fixture.');
        return;
      }
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          setLocalError(`Unsupported protocol "${parsed.protocol}". Use http:// or https://.`);
          return;
        }
      } catch {
        setLocalError('Invalid URL format. Include the full protocol, e.g. https://example.com');
        return;
      }
    }

    const nextConfig: ScanConfig = {
      ...config,
      includePatterns: includeText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      excludePatterns: excludeText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };

    onSubmit(urlInput.trim(), nextConfig);
  };

  const toggleViewport = (key: string) => {
    setConfig((prev) => ({
      ...prev,
      viewports: prev.viewports.map((vp) => (vp.key === key ? { ...vp, enabled: !vp.enabled } : vp)),
    }));
  };

  const updateViewportDim = (key: string, field: 'width' | 'height', value: number) => {
    setConfig((prev) => ({
      ...prev,
      viewports: prev.viewports.map((vp) => (vp.key === key ? { ...vp, [field]: value } : vp)),
    }));
  };

  const displayError = localError || error;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor="sitescope-target-url"
            className="text-sm font-medium text-slate-900 dark:text-slate-100"
          >
            Website URL
          </label>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md max-w-full" role="group" aria-label="Target mode">
            <button
              type="button"
              onClick={() => setConfig((c) => ({ ...c, targetMode: 'external' }))}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                config.targetMode === 'external'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Public URL
            </button>
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                setConfig((c) => ({ ...c, targetMode: 'sandbox-v1' }));
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                config.targetMode === 'sandbox-v1'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Sandbox v1
            </button>
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                setConfig((c) => ({ ...c, targetMode: 'sandbox-v2' }));
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                config.targetMode === 'sandbox-v2'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Sandbox v2
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {config.targetMode === 'external' ? (
            <input
              id="sitescope-target-url"
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder="https://example.com"
              className="w-full sm:flex-1 h-11 px-3.5 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          ) : (
            <div className="w-full sm:flex-1 min-h-11 px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-md flex items-center justify-between gap-2">
              <span className="font-mono text-xs truncate">
                {config.targetMode === 'sandbox-v1'
                  ? 'Built-in Fixture: Northstar Cloud v1 (5 routes + sitemap + intentional QA bugs)'
                  : 'Built-in Fixture: Northstar Cloud v2 (updated layout for visual regression diff)'}
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="h-11 px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="h-4 w-4" />
            <span>{submitting ? 'Starting Scan...' : 'Start Scan'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            Local-first Chromium crawler · Private networks & loopback blocked for public URLs · robots.txt respected
          </span>
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
          >
            <span>Advanced Settings</span>
            {advancedOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {displayError && (
          <div
            role="alert"
            className="p-3 text-sm text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-md"
          >
            {displayError}
          </div>
        )}
      </div>

      {advancedOpen && (
        <div className="pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Crawling */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Crawling & Discovery</h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-max-pages" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Maximum pages
                </label>
                <input
                  id="cfg-max-pages"
                  type="number"
                  min={1}
                  max={100}
                  value={config.maxPages}
                  onChange={(e) => setConfig((c) => ({ ...c, maxPages: Number(e.target.value) || 1 }))}
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="cfg-max-depth" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Crawl depth
                </label>
                <input
                  id="cfg-max-depth"
                  type="number"
                  min={0}
                  max={5}
                  value={config.maxDepth}
                  onChange={(e) => setConfig((c) => ({ ...c, maxDepth: Number(e.target.value) || 0 }))}
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-query-policy" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Query parameter policy
                </label>
                <select
                  id="cfg-query-policy"
                  value={config.queryParamPolicy}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, queryParamPolicy: e.target.value as QueryParamPolicy }))
                  }
                  className="w-full h-9 px-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  <option value="strip-tracking">Strip tracking params</option>
                  <option value="keep-all">Keep all query params</option>
                  <option value="strip-all">Strip all query params</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-pagination" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Max pagination depth
                </label>
                <input
                  id="cfg-pagination"
                  type="number"
                  min={1}
                  max={20}
                  value={config.maxPaginationDepth}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, maxPaginationDepth: Number(e.target.value) || 1 }))
                  }
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
            </div>

            <div className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.useSitemap}
                  onChange={(e) => setConfig((c) => ({ ...c, useSitemap: e.target.checked }))}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                <span>Import URLs from sitemap.xml and robots.txt</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.respectRobotsTxt}
                  onChange={(e) => setConfig((c) => ({ ...c, respectRobotsTxt: e.target.checked }))}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                <span>Respect robots.txt disallow directives</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.sameOriginOnly}
                  onChange={(e) => setConfig((c) => ({ ...c, sameOriginOnly: e.target.checked }))}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                <span>Restrict crawl to same origin</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeSubdomains}
                  onChange={(e) => setConfig((c) => ({ ...c, includeSubdomains: e.target.checked }))}
                  className="rounded border-slate-300 dark:border-slate-600"
                />
                <span>Allow subdomains of target host</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-include" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Include patterns (comma-separated)
                </label>
                <input
                  id="cfg-include"
                  type="text"
                  value={includeText}
                  onChange={(e) => setIncludeText(e.target.value)}
                  placeholder="/docs*, /pricing"
                  className="w-full h-9 px-2.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="cfg-exclude" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Exclude patterns (comma-separated)
                </label>
                <input
                  id="cfg-exclude"
                  type="text"
                  value={excludeText}
                  onChange={(e) => setExcludeText(e.target.value)}
                  placeholder="/admin*, /logout"
                  className="w-full h-9 px-2.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* Screenshots, Checks & Performance */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Viewports & Testing Modules</h3>

            <div className="space-y-2">
              {config.viewports.map((vp) => (
                <div
                  key={vp.key}
                  className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100 dark:border-slate-800/80 text-sm"
                >
                  <label className="flex items-center gap-2.5 cursor-pointer text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={vp.enabled}
                      onChange={() => toggleViewport(vp.key)}
                    />
                    <span className="font-medium w-18">{vp.label}</span>
                  </label>
                  <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
                    <input
                      type="number"
                      aria-label={`${vp.label} width`}
                      value={vp.width}
                      min={320}
                      max={2560}
                      onChange={(e) => updateViewportDim(vp.key, 'width', Number(e.target.value) || vp.width)}
                      className="w-18 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                    <span className="text-slate-400">×</span>
                    <input
                      type="number"
                      aria-label={`${vp.label} height`}
                      value={vp.height}
                      min={480}
                      max={2000}
                      onChange={(e) => updateViewportDim(vp.key, 'height', Number(e.target.value) || vp.height)}
                      className="w-18 h-8 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cfg-shot-mode" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Screenshot mode
                </label>
                <select
                  id="cfg-shot-mode"
                  value={config.screenshotMode}
                  onChange={(e) => setConfig((c) => ({ ...c, screenshotMode: e.target.value as ScreenshotMode }))}
                  className="w-full h-9 px-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  <option value="both">Full-page + Viewport</option>
                  <option value="full-page">Full-page only</option>
                  <option value="viewport">Viewport only</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-shot-fmt" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Image format
                </label>
                <select
                  id="cfg-shot-fmt"
                  value={config.screenshotFormat}
                  onChange={(e) => setConfig((c) => ({ ...c, screenshotFormat: e.target.value as ScreenshotFormat }))}
                  className="w-full h-9 px-2.5 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  <option value="png">PNG (required for pixel diff)</option>
                  <option value="jpeg">JPEG (smaller archive)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-sm text-slate-700 dark:text-slate-300">
              {(
                [
                  ['functional', 'Functional & broken links'],
                  ['responsive', 'Responsive overflow'],
                  ['accessibility', 'Accessibility (axe-core)'],
                  ['seo', 'SEO metadata & headings'],
                  ['performance', 'Synthetic performance'],
                  ['interactions', 'Safe component exploration'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.checks[key]}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        checks: { ...c.checks, [key]: e.target.checked },
                      }))
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="cfg-delay" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Request delay (ms)
                </label>
                <input
                  id="cfg-delay"
                  type="number"
                  min={0}
                  max={3000}
                  value={config.requestDelayMs}
                  onChange={(e) => setConfig((c) => ({ ...c, requestDelayMs: Number(e.target.value) || 0 }))}
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="cfg-timeout" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Timeout (ms)
                </label>
                <input
                  id="cfg-timeout"
                  type="number"
                  min={5000}
                  max={60000}
                  step={1000}
                  value={config.navigationTimeoutMs}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, navigationTimeoutMs: Number(e.target.value) || 20000 }))
                  }
                  className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="cfg-baseline" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Visual baseline
                </label>
                <select
                  id="cfg-baseline"
                  value={config.baselineScanId ?? ''}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, baselineScanId: e.target.value || null }))
                  }
                  className="w-full h-9 px-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  <option value="">None</option>
                  {completedScans.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.id.slice(-8)} · {s.targetUrl.slice(0, 28)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
