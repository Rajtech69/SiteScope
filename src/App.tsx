import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, Plus } from 'lucide-react';
import {
  DEFAULT_SCAN_CONFIG,
  DEFAULT_VIEWPORTS,
  type AppSettings,
  type ScanConfig,
  type ScanDetailResponse,
  type ScanRecord,
} from './shared/types';
import {
  cancelScanApi,
  deleteScanApi,
  fetchScanDetail,
  fetchScans,
  fetchSettings,
  getDisplayHost,
  pauseScanApi,
  resumeScanApi,
  saveSettingsApi,
  startScan,
} from './lib/api';
import { Sidebar, type NavSection } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { ScanConfigForm } from './components/ScanConfigForm';
import { ScanProgressView } from './components/ScanProgressView';
import { ScanResultsView } from './components/ScanResultsView';
import { ReportsView, ScanHistoryView } from './components/HistoryAndReportsViews';
import { SettingsView } from './components/SettingsView';

const INITIAL_SETTINGS: AppSettings = {
  defaultMaxPages: DEFAULT_SCAN_CONFIG.maxPages,
  defaultMaxDepth: DEFAULT_SCAN_CONFIG.maxDepth,
  defaultConcurrency: DEFAULT_SCAN_CONFIG.concurrency,
  defaultRequestDelayMs: DEFAULT_SCAN_CONFIG.requestDelayMs,
  defaultNavigationTimeoutMs: DEFAULT_SCAN_CONFIG.navigationTimeoutMs,
  defaultRespectRobotsTxt: DEFAULT_SCAN_CONFIG.respectRobotsTxt,
  defaultViewports: DEFAULT_VIEWPORTS,
  theme: 'light',
};

export function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [activeScanId, setActiveScanId] = useState<string | null>(null);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [storage, setStorage] = useState({ scanCount: 0, totalBytes: 0, dbBytes: 0 });
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [scanDetail, setScanDetail] = useState<ScanDetailResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const loadScans = useCallback(async () => {
    try {
      const data = await fetchScans();
      setScans(data.scans);
      setStorage(data.storage);
    } catch {
      // Keep current state on transient poll error
    }
  }, []);

  useEffect(() => {
    void loadScans();
    fetchSettings()
      .then((res) => {
        setSettings(res.settings);
        setStorage(res.storage);
      })
      .catch(() => {});
  }, [loadScans]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Poll active scan detail while open (fast while active, once when settled)
  useEffect(() => {
    setScanDetail(null);
    if (!activeScanId) {
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const detail = await fetchScanDetail(activeScanId);
        if (cancelled) return;
        setScanDetail(detail);
        const isLive =
          detail.scan.status === 'queued' ||
          detail.scan.status === 'discovering' ||
          detail.scan.status === 'running' ||
          detail.scan.status === 'paused';
        if (isLive) {
          timer = setTimeout(poll, 1100);
        } else {
          void loadScans();
        }
      } catch {
        if (!cancelled) timer = setTimeout(poll, 2000);
      }
    };

    void poll();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeScanId, loadScans]);

  const defaultConfigFromSettings = useMemo<ScanConfig>(
    () => ({
      ...DEFAULT_SCAN_CONFIG,
      maxPages: settings.defaultMaxPages,
      maxDepth: settings.defaultMaxDepth,
      concurrency: settings.defaultConcurrency,
      requestDelayMs: settings.defaultRequestDelayMs,
      navigationTimeoutMs: settings.defaultNavigationTimeoutMs,
      respectRobotsTxt: settings.defaultRespectRobotsTxt,
      viewports: settings.defaultViewports,
    }),
    [settings]
  );

  const handleStartScan = async (targetUrl: string, config: ScanConfig) => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const { scan } = await startScan(targetUrl, config);
      setActiveScanId(scan.id);
      void loadScans();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to start scan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRescan = async (baselineScan: ScanRecord) => {
    const nextConfig: ScanConfig = {
      ...baselineScan.config,
      baselineScanId: baselineScan.id,
    };
    await handleStartScan(baselineScan.targetUrl, nextConfig);
  };

  const handleRescanSandboxV2 = async (baselineScan: ScanRecord) => {
    const nextConfig: ScanConfig = {
      ...baselineScan.config,
      targetMode: 'sandbox-v2',
      baselineScanId: baselineScan.id,
    };
    await handleStartScan('', nextConfig);
  };

  const handleDeleteScan = async (scanId: string) => {
    await deleteScanApi(scanId);
    if (activeScanId === scanId) {
      setActiveScanId(null);
    }
    void loadScans();
  };

  const handleToggleTheme = async () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    setSettings((s) => ({ ...s, theme: nextTheme }));
    try {
      await saveSettingsApi({ theme: nextTheme });
    } catch {}
  };

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    const res = await saveSettingsApi(patch);
    setSettings(res.settings);
    setStorage(res.storage);
  };

  const handleSelectNav = (nav: NavSection) => {
    setActiveNav(nav);
    setActiveScanId(null);
    setSubmitError(null);
  };

  const breadcrumb = useMemo(() => {
    if (activeScanId && scanDetail) {
      return `Scan / ${getDisplayHost(scanDetail.scan.targetUrl)}`;
    }
    switch (activeNav) {
      case 'dashboard':
        return 'Dashboard';
      case 'new-scan':
        return 'New Scan';
      case 'history':
        return 'Scan History';
      case 'reports':
        return 'Reports';
      case 'settings':
        return 'Settings';
    }
  }, [activeNav, activeScanId, scanDetail]);

  const isScanLive =
    scanDetail &&
    (scanDetail.scan.status === 'queued' ||
      scanDetail.scan.status === 'discovering' ||
      scanDetail.scan.status === 'running' ||
      scanDetail.scan.status === 'paused');

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        theme={settings.theme}
        onToggleTheme={() => void handleToggleTheme()}
        storageBytes={storage.totalBytes}
        scanCount={storage.scanCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar: Breadcrumb left, 1 primary action right */}
        <header className="h-14 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="Breadcrumb" className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <button
                type="button"
                onClick={() => handleSelectNav('dashboard')}
                className="hover:text-slate-900 dark:hover:text-slate-100"
              >
                SiteScope
              </button>
              <span className="mx-2 text-slate-300 dark:text-slate-600">/</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">{breadcrumb}</span>
            </nav>
          </div>

          <div className="shrink-0">
            {activeNav !== 'new-scan' && (
              <button
                type="button"
                onClick={() => handleSelectNav('new-scan')}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Scan</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeScanId ? (
            !scanDetail || scanDetail.scan.id !== activeScanId ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 space-y-3">
                <div className="h-5 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-4 w-80 bg-slate-100 dark:bg-slate-800/70 rounded" />
                <div className="text-xs text-slate-500 dark:text-slate-400 pt-2">
                  Loading scan state...
                </div>
              </div>
            ) : isScanLive ? (
              <ScanProgressView
                detail={scanDetail}
                onPause={() => void pauseScanApi(scanDetail.scan.id)}
                onResume={() => void resumeScanApi(scanDetail.scan.id)}
                onCancel={() => void cancelScanApi(scanDetail.scan.id)}
              />
            ) : (
              <ScanResultsView
                detail={scanDetail}
                allScans={scans}
                onRescan={(s) => void handleRescan(s)}
                onRescanSandboxV2={(s) => void handleRescanSandboxV2(s)}
              />
            )
          ) : activeNav === 'dashboard' ? (
            <DashboardView
              scans={scans}
              defaultConfig={defaultConfigFromSettings}
              submitting={submitting}
              error={submitError}
              onStartScan={(url, cfg) => void handleStartScan(url, cfg)}
              onOpenScan={(id) => setActiveScanId(id)}
              onRescan={(s) => void handleRescan(s)}
              onNavigateHistory={() => handleSelectNav('history')}
            />
          ) : activeNav === 'new-scan' ? (
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  Configure New Scan
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Customize crawl scope, viewports, automated QA modules, and visual comparison baseline before starting.
                </p>
              </div>
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6">
                <ScanConfigForm
                  initialConfig={defaultConfigFromSettings}
                  showAdvancedByDefault
                  existingScans={scans}
                  submitting={submitting}
                  error={submitError}
                  onSubmit={(url, cfg) => void handleStartScan(url, cfg)}
                />
              </section>
            </div>
          ) : activeNav === 'history' ? (
            <ScanHistoryView
              scans={scans}
              onOpenScan={(id) => setActiveScanId(id)}
              onRescan={(s) => void handleRescan(s)}
              onDeleteScan={(id) => void handleDeleteScan(id)}
            />
          ) : activeNav === 'reports' ? (
            <ReportsView scans={scans} onOpenScan={(id) => setActiveScanId(id)} />
          ) : (
            <SettingsView
              settings={settings}
              storage={storage}
              onSave={handleSaveSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
}
