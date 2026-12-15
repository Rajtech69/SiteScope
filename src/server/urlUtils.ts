import type { QueryParamPolicy, ScanConfig } from '../shared/types';
import { sanitizeFilename } from './security';

const TRACKING_PARAM_PREFIXES = ['utm_', 'mc_', 'pk_', 'mtm_'];
const TRACKING_PARAM_EXACT = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'yclid',
  'ref',
  'ref_src',
  '_ga',
  '_gl',
  'igshid',
]);

const NON_HTML_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.bmp',
  '.avif',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.rar',
  '.7z',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.css',
  '.js',
  '.mjs',
  '.map',
  '.json',
  '.xml',
  '.rss',
  '.atom',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
]);

export function normalizeUrl(rawUrl: string, policy: QueryParamPolicy = 'strip-tracking'): string {
  const parsed = new URL(rawUrl);
  parsed.hash = '';
  parsed.protocol = parsed.protocol.toLowerCase();
  parsed.hostname = parsed.hostname.toLowerCase();

  if (
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443')
  ) {
    parsed.port = '';
  }

  // Collapse multiple slashes in pathname
  let pathname = parsed.pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }
  parsed.pathname = pathname || '/';

  if (policy === 'strip-all') {
    parsed.search = '';
  } else {
    const entries: Array<[string, string]> = [];
    parsed.searchParams.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (policy === 'strip-tracking') {
        if (
          TRACKING_PARAM_EXACT.has(lower) ||
          TRACKING_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix))
        ) {
          return;
        }
      }
      entries.push([key, value]);
    });
    entries.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const nextParams = new URLSearchParams();
    for (const [k, v] of entries) {
      nextParams.append(k, v);
    }
    const qs = nextParams.toString();
    parsed.search = qs ? `?${qs}` : '';
  }

  return parsed.toString();
}

export function hasNonHtmlExtension(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const lowerPath = parsed.pathname.toLowerCase();
    for (const ext of NON_HTML_EXTENSIONS) {
      if (lowerPath.endsWith(ext)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function extractPaginationNumber(urlStr: string): number | null {
  try {
    const parsed = new URL(urlStr);
    const pageParam = parsed.searchParams.get('page') ?? parsed.searchParams.get('p');
    if (pageParam && /^\d+$/.test(pageParam)) {
      return Number(pageParam);
    }
    const pathMatch = /\/page\/(\d+)(?:\/|$)/i.exec(parsed.pathname);
    if (pathMatch) {
      return Number(pathMatch[1]);
    }
    return null;
  } catch {
    return null;
  }
}

function matchesPattern(urlStr: string, pattern: string): boolean {
  const clean = pattern.trim();
  if (!clean) return false;
  // Treat patterns safely as glob-like wildcards (never arbitrary unescaped regex DoS)
  const escaped = clean.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  try {
    return new RegExp(escaped, 'i').test(urlStr);
  } catch {
    return urlStr.toLowerCase().includes(clean.toLowerCase());
  }
}

export function isUrlAllowedByScope(
  candidateUrl: string,
  rootUrl: string,
  config: Pick<
    ScanConfig,
    'sameOriginOnly' | 'includeSubdomains' | 'includePatterns' | 'excludePatterns' | 'maxPaginationDepth' | 'targetMode'
  >
): { allowed: boolean; reason?: string } {
  let candidate: URL;
  let root: URL;
  try {
    candidate = new URL(candidateUrl);
    root = new URL(rootUrl);
  } catch {
    return { allowed: false, reason: 'Invalid URL' };
  }

  if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') {
    return { allowed: false, reason: 'Unsupported protocol' };
  }

  if (hasNonHtmlExtension(candidateUrl)) {
    return { allowed: false, reason: 'Non-HTML asset extension' };
  }

  // Strict path confinement for built-in sandbox targets (isolated per version)
  if (config.targetMode !== 'external') {
    const requiredPrefix = config.targetMode === 'sandbox-v2' ? '/sandbox/v2' : '/sandbox/v1';
    const matchesVersion =
      candidate.pathname === requiredPrefix || candidate.pathname.startsWith(`${requiredPrefix}/`);
    if (candidate.origin !== root.origin || !matchesVersion) {
      return { allowed: false, reason: 'Outside sandbox version scope' };
    }
  } else if (config.sameOriginOnly) {
    if (config.includeSubdomains) {
      const rootHost = root.hostname.replace(/^www\./i, '').toLowerCase();
      const candHost = candidate.hostname.toLowerCase();
      const sameOrSub = candHost === rootHost || candHost.endsWith(`.${rootHost}`);
      if (!sameOrSub) {
        return { allowed: false, reason: 'External domain' };
      }
    } else if (candidate.origin !== root.origin) {
      return { allowed: false, reason: 'Cross-origin URL' };
    }
  }

  const pageNum = extractPaginationNumber(candidateUrl);
  if (pageNum !== null && config.maxPaginationDepth > 0 && pageNum > config.maxPaginationDepth) {
    return { allowed: false, reason: `Exceeds max pagination depth (${config.maxPaginationDepth})` };
  }

  if (config.excludePatterns.length > 0) {
    for (const pat of config.excludePatterns) {
      if (pat.trim() && matchesPattern(candidateUrl, pat)) {
        return { allowed: false, reason: `Matched exclude pattern "${pat}"` };
      }
    }
  }

  if (config.includePatterns.length > 0) {
    const nonEmpty = config.includePatterns.filter((p) => p.trim().length > 0);
    if (nonEmpty.length > 0 && candidate.pathname !== root.pathname) {
      const matched = nonEmpty.some((pat) => matchesPattern(candidateUrl, pat));
      if (!matched) {
        return { allowed: false, reason: 'Did not match include patterns' };
      }
    }
  }

  return { allowed: true };
}

export interface RobotsRules {
  disallows: string[];
  allows: string[];
  sitemaps: string[];
}

export function parseRobotsTxt(content: string): RobotsRules {
  const lines = content.split(/\r?\n/);
  const disallows: string[] = [];
  const allows: string[] = [];
  const sitemaps: string[] = [];
  let activeForWildcard = false;

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (directive === 'sitemap' && value) {
      sitemaps.push(value);
    } else if (directive === 'user-agent') {
      const ua = value.toLowerCase();
      activeForWildcard = ua === '*' || ua.includes('sitescope');
    } else if (activeForWildcard && directive === 'disallow' && value) {
      disallows.push(value);
    } else if (activeForWildcard && directive === 'allow' && value) {
      allows.push(value);
    }
  }

  return { disallows, allows, sitemaps };
}

export function isAllowedByRobots(pathname: string, rules: RobotsRules): boolean {
  let bestDisallow = '';
  for (const d of rules.disallows) {
    if (pathname.startsWith(d) && d.length > bestDisallow.length) {
      bestDisallow = d;
    }
  }
  if (!bestDisallow) return true;

  let bestAllow = '';
  for (const a of rules.allows) {
    if (pathname.startsWith(a) && a.length > bestAllow.length) {
      bestAllow = a;
    }
  }
  return bestAllow.length >= bestDisallow.length;
}

export function extractSitemapUrls(xml: string): { urls: string[]; nestedSitemaps: string[] } {
  const urls: string[] = [];
  const nestedSitemaps: string[] = [];

  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  const locRegex = /<loc>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/loc>|<loc>([\s\S]*?)<\/loc>/gi;

  let match: RegExpExecArray | null;
  while ((match = locRegex.exec(xml)) !== null) {
    const raw = (match[1] ?? match[2] ?? '').trim();
    if (!raw) continue;
    const decoded = raw
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');
    if (isIndex) {
      nestedSitemaps.push(decoded);
    } else {
      urls.push(decoded);
    }
  }

  return { urls, nestedSitemaps };
}

export function makePageSlug(index: number, normalizedUrl: string): string {
  const padded = String(index).padStart(3, '0');
  try {
    const parsed = new URL(normalizedUrl);
    let pathPart = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (/^sandbox\/v[12](?:\/|$)/.test(pathPart)) {
      pathPart = pathPart.replace(/^sandbox\/v[12]\/?/, '');
    } else if (pathPart.startsWith('sandbox/')) {
      pathPart = pathPart.slice('sandbox/'.length);
    } else if (pathPart === 'sandbox') {
      pathPart = '';
    }
    if (!pathPart) {
      return `${padded}_homepage`;
    }
    const clean = sanitizeFilename(pathPart.replace(/\//g, '_')).toLowerCase().slice(0, 48);
    return `${padded}_${clean || 'page'}`;
  } catch {
    return `${padded}_page`;
  }
}

export function inferPageType(normalizedUrl: string, title: string | null): string {
  try {
    const p = new URL(normalizedUrl).pathname.toLowerCase();
    const t = (title || '').toLowerCase();
    if (p === '/' || p === '/sandbox' || p === '/sandbox/') return 'Homepage';
    if (p.includes('pricing') || t.includes('pricing')) return 'Pricing';
    if (p.includes('about') || t.includes('about')) return 'About';
    if (p.includes('contact') || t.includes('contact')) return 'Contact';
    if (p.includes('blog') || p.includes('article') || p.includes('post')) return 'Article / Blog';
    if (p.includes('docs') || p.includes('documentation') || p.includes('guide')) return 'Documentation';
    if (p.includes('product') || p.includes('feature') || p.includes('catalog')) return 'Product';
    if (p.includes('faq') || p.includes('help') || p.includes('support')) return 'Support / FAQ';
    return 'Content Page';
  } catch {
    return 'Content Page';
  }
}
