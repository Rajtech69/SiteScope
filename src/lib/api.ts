import type {
  AppSettings,
  ScanConfig,
  ScanDetailResponse,
  ScanRecord,
  VisualComparisonSummary,
} from '../shared/types';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchScans(): Promise<{
  scans: ScanRecord[];
  storage: { scanCount: number; totalBytes: number; dbBytes: number };
}> {
  return apiJson('/api/scans');
}

export async function startScan(
  targetUrl: string,
  config: ScanConfig
): Promise<{ scan: ScanRecord }> {
  return apiJson('/api/scans', {
    method: 'POST',
    body: JSON.stringify({ targetUrl, config }),
  });
}

export async function fetchScanDetail(scanId: string): Promise<ScanDetailResponse> {
  return apiJson(`/api/scans/${encodeURIComponent(scanId)}`);
}

export async function pauseScanApi(scanId: string): Promise<{ ok: boolean; scan: ScanRecord | null }> {
  return apiJson(`/api/scans/${encodeURIComponent(scanId)}/pause`, { method: 'POST' });
}

export async function resumeScanApi(scanId: string): Promise<{ ok: boolean; scan: ScanRecord | null }> {
  return apiJson(`/api/scans/${encodeURIComponent(scanId)}/resume`, { method: 'POST' });
}

export async function cancelScanApi(scanId: string): Promise<{ ok: boolean; scan: ScanRecord | null }> {
  return apiJson(`/api/scans/${encodeURIComponent(scanId)}/cancel`, { method: 'POST' });
}

export async function deleteScanApi(scanId: string): Promise<{ ok: boolean }> {
  return apiJson(`/api/scans/${encodeURIComponent(scanId)}`, { method: 'DELETE' });
}

export async function fetchComparisons(scanId: string): Promise<{ comparisons: VisualComparisonSummary[] }> {
  return apiJson(`/api/scans/${encodeURIComponent(scanId)}/comparisons`);
}

export async function runComparisonApi(
  currentScanId: string,
  baselineScanId: string,
  thresholdPercent: number
): Promise<{ comparison: VisualComparisonSummary }> {
  return apiJson(`/api/scans/${encodeURIComponent(currentScanId)}/compare`, {
    method: 'POST',
    body: JSON.stringify({ baselineScanId, thresholdPercent }),
  });
}

export async function fetchAuditMarkdown(scanId: string): Promise<string> {
  const res = await fetch(`/api/scans/${encodeURIComponent(scanId)}/export/audit`);
  if (!res.ok) throw new Error('Failed to load AI_WEBSITE_AUDIT.md');
  return res.text();
}

export async function fetchAiFixPrompt(scanId: string): Promise<string> {
  const data = await apiJson<{ prompt: string }>(`/api/scans/${encodeURIComponent(scanId)}/export/prompt`);
  return data.prompt;
}

export async function fetchSettings(): Promise<{
  settings: AppSettings;
  storage: { scanCount: number; totalBytes: number; dbBytes: number };
}> {
  return apiJson('/api/settings');
}

export async function saveSettingsApi(
  patch: Partial<AppSettings>
): Promise<{
  settings: AppSettings;
  storage: { scanCount: number; totalBytes: number; dbBytes: number };
}> {
  return apiJson('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(startedAt: string, completedAt: string | null): string {
  const start = new Date(startedAt).getTime();
  const end = completedAt ? new Date(completedAt).getTime() : Date.now();
  const diffSec = Math.max(0, Math.round((end - start) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${m}m ${s}s`;
}

export function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getDisplayHost(url: string): string {
  try {
    const u = new URL(url);
    if (u.pathname.startsWith('/sandbox/v1')) return 'Northstar Sandbox (v1)';
    if (u.pathname.startsWith('/sandbox/v2')) return 'Northstar Sandbox (v2)';
    return u.hostname + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return url;
  }
}
