import React, { useState } from 'react';
import { Check, Save, ShieldCheck } from 'lucide-react';
import type { AppSettings } from '../shared/types';
import { formatBytes } from '../lib/api';

interface SettingsViewProps {
  settings: AppSettings;
  storage: { scanCount: number; totalBytes: number; dbBytes: number };
  onSave: (next: Partial<AppSettings>) => Promise<void>;
}

export function SettingsView({ settings, storage, onSave }: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      await onSave(draft);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Configure default crawl limits, viewport presets, appearance, and local storage policy.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Default Crawl & Browser Limits
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="set-max-pages" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Default max pages
              </label>
              <input
                id="set-max-pages"
                type="number"
                min={1}
                max={100}
                value={draft.defaultMaxPages}
                onChange={(e) => setDraft((d) => ({ ...d, defaultMaxPages: Number(e.target.value) || 12 }))}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="set-max-depth" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Default crawl depth
              </label>
              <input
                id="set-max-depth"
                type="number"
                min={0}
                max={5}
                value={draft.defaultMaxDepth}
                onChange={(e) => setDraft((d) => ({ ...d, defaultMaxDepth: Number(e.target.value) || 2 }))}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="set-delay" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Request delay (ms)
              </label>
              <input
                id="set-delay"
                type="number"
                min={0}
                max={3000}
                value={draft.defaultRequestDelayMs}
                onChange={(e) => setDraft((d) => ({ ...d, defaultRequestDelayMs: Number(e.target.value) || 0 }))}
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="set-timeout" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Navigation timeout (ms)
              </label>
              <input
                id="set-timeout"
                type="number"
                min={5000}
                max={60000}
                step={1000}
                value={draft.defaultNavigationTimeoutMs}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, defaultNavigationTimeoutMs: Number(e.target.value) || 20000 }))
                }
                className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.defaultRespectRobotsTxt}
              onChange={(e) => setDraft((d) => ({ ...d, defaultRespectRobotsTxt: e.target.checked }))}
            />
            <span>Respect robots.txt directives by default</span>
          </label>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Default Viewports
          </h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {draft.defaultViewports.map((vp) => (
              <div key={vp.key} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                <label className="flex items-center gap-2.5 cursor-pointer text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={vp.enabled}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        defaultViewports: d.defaultViewports.map((item) =>
                          item.key === vp.key ? { ...item, enabled: e.target.checked } : item
                        ),
                      }))
                    }
                  />
                  <span className="font-medium">{vp.label}</span>
                </label>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {vp.width} × {vp.height}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Appearance & Local Storage
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">Interface Theme</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Choose light or dark surfaces across the workspace.
              </div>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
              {(['light', 'dark'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, theme: t }))}
                  className={`px-3 py-1.5 text-xs font-medium rounded capitalize ${
                    draft.theme === t
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
            <span>SQLite database & screenshot artifacts stored locally</span>
            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {storage.scanCount} scans · {formatBytes(storage.totalBytes)} total (DB {formatBytes(storage.dbBytes)})
            </span>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Crawling Safety & Network Protections</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Public URL scans validate DNS resolution and every browser redirect to block localhost, loopback, RFC 1918 private networks, and cloud metadata endpoints. Destructive UI buttons are automatically skipped during interaction exploration, and exported ZIP archives exclude browser session cookies and credentials.
          </p>
        </section>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="h-10 px-5 inline-flex items-center gap-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md"
          >
            {saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            <span>{saving ? 'Saving...' : saved ? 'Settings Saved' : 'Save Settings'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
