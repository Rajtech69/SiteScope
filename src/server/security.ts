import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = (value << 8) | num;
  }
  return value >>> 0;
}

function inCidrV4(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isPrivateIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return true;

  const v4Int = ipv4ToInt(ip);
  if (v4Int !== null) {
    return (
      inCidrV4(v4Int, '0.0.0.0', 8) ||
      inCidrV4(v4Int, '10.0.0.0', 8) ||
      inCidrV4(v4Int, '100.64.0.0', 10) ||
      inCidrV4(v4Int, '127.0.0.0', 8) ||
      inCidrV4(v4Int, '169.254.0.0', 16) ||
      inCidrV4(v4Int, '172.16.0.0', 12) ||
      inCidrV4(v4Int, '192.0.0.0', 24) ||
      inCidrV4(v4Int, '192.0.2.0', 24) ||
      inCidrV4(v4Int, '192.168.0.0', 16) ||
      inCidrV4(v4Int, '198.18.0.0', 15) ||
      inCidrV4(v4Int, '198.51.100.0', 24) ||
      inCidrV4(v4Int, '203.0.113.0', 24) ||
      inCidrV4(v4Int, '224.0.0.0', 4) ||
      inCidrV4(v4Int, '240.0.0.0', 4)
    );
  }

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateIpAddress(mapped);
    }
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const reconstructed = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateIpAddress(reconstructed);
    }
  }

  // IPv6 loopback, unspecified, ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  if (ip === '::1' || ip === '::' || ip === '0:0:0:0:0:0:0:1' || ip === '0:0:0:0:0:0:0:0') {
    return true;
  }
  const clean = ip.replace(/^\[|\]$/g, '').split('%')[0];
  if (
    clean.startsWith('fc') ||
    clean.startsWith('fd') ||
    clean.startsWith('fe8') ||
    clean.startsWith('fe9') ||
    clean.startsWith('fea') ||
    clean.startsWith('feb') ||
    clean.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export function validateUrlSyntax(
  rawUrl: string
): { valid: true; url: URL } | { valid: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a website URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Invalid URL format. Include the full protocol, such as https://example.com.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: `Unsupported protocol "${parsed.protocol}". Only http:// and https:// URLs are allowed.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'Embedded URL credentials are not permitted for security reasons.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { valid: false, error: 'URL must include a valid hostname.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return {
      valid: false,
      error: `Access to local or internal hostname "${host}" is blocked by default security policy.`,
    };
  }

  if (net.isIP(host) && isPrivateIpAddress(host)) {
    return {
      valid: false,
      error: `Access to private, loopback, or metadata IP address "${host}" is blocked by default security policy.`,
    };
  }

  return { valid: true, url: parsed };
}

export async function validateExternalUrl(
  rawUrl: string
): Promise<{ valid: true; url: URL; resolvedIps: string[] } | { valid: false; error: string }> {
  const syntax = validateUrlSyntax(rawUrl);
  if (!syntax.valid) return syntax;

  const host = syntax.url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      return {
        valid: false,
        error: `Access to private or restricted IP "${host}" is blocked.`,
      };
    }
    return { valid: true, url: syntax.url, resolvedIps: [host] };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      return { valid: false, error: `Could not resolve DNS for "${host}".` };
    }
    const ips = records.map((r) => r.address);
    for (const ip of ips) {
      if (isPrivateIpAddress(ip)) {
        return {
          valid: false,
          error: `Destination "${host}" resolves to a private or restricted network address (${ip}) and is blocked.`,
        };
      }
    }
    return { valid: true, url: syntax.url, resolvedIps: ips };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'DNS resolution failed';
    return { valid: false, error: `Host "${host}" could not be resolved: ${msg}` };
  }
}

export function sanitizeId(id: string): string {
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(id)) {
    throw new Error('Invalid identifier format.');
  }
  return id;
}

export function sanitizeFilename(name: string): string {
  const base = path.basename(name);
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+/, '')
    .slice(0, 120);
  return cleaned || 'artifact';
}

export function assertPathWithin(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Blocked path outside allowed workspace directory.');
  }
  return resolvedTarget;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeHttpHref(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
