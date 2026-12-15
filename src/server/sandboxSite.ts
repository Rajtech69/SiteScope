import { Router } from 'express';

export function createSandboxRouter(): Router {
  const router = Router();

  const renderShell = (opts: {
    version: 'v1' | 'v2';
    title: string;
    description?: string;
    canonical?: string;
    body: string;
    extraStyles?: string;
    extraScript?: string;
  }) => {
    const base = `/sandbox/${opts.version}`;
    const isV2 = opts.version === 'v2';
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${opts.title}</title>
  ${opts.description ? `<meta name="description" content="${opts.description}" />` : ''}
  ${opts.canonical ? `<link rel="canonical" href="${opts.canonical}" />` : ''}
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: ${isV2 ? '#f8fafc' : '#ffffff'}; line-height: 1.5; }
    header { display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; border-bottom: 1px solid #e2e8f0; background: ${isV2 ? '#0f172a' : '#ffffff'}; color: ${isV2 ? '#f8fafc' : '#0f172a'}; }
    header a { color: inherit; text-decoration: none; font-size: 14px; font-weight: 500; }
    nav { display: flex; gap: 20px; flex-wrap: wrap; }
    main { max-width: 1080px; margin: 0 auto; padding: 36px 24px 64px; }
    .hero { padding: 36px; border-radius: 8px; background: ${isV2 ? '#1e293b' : '#f1f5f9'}; color: ${isV2 ? '#f8fafc' : '#0f172a'}; margin-bottom: 32px; }
    .hero h1 { margin: 0 0 12px; font-size: 32px; line-height: 1.2; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; margin-top: 24px; }
    .card { border: 1px solid #e2e8f0; border-radius: 6px; padding: 20px; background: #ffffff; color: #0f172a; }
    .tabs { display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; }
    .tabs button { padding: 8px 14px; border: 1px solid #cbd5e1; background: #fff; border-radius: 4px; cursor: pointer; font-weight: 500; }
    .tabs button[aria-selected="true"] { background: #2563eb; color: #fff; border-color: #2563eb; }
    details { border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px 16px; margin-bottom: 10px; background: #fff; }
    summary { cursor: pointer; font-weight: 600; }
    footer { border-top: 1px solid #e2e8f0; padding: 24px; text-align: center; font-size: 13px; color: #64748b; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,0.5); display: flex; align-items: center; justify-content: center; }
    .modal-backdrop[hidden] { display: none; }
    .modal-box { background: #fff; padding: 24px; border-radius: 8px; max-width: 420px; width: 90%; }
    ${opts.extraStyles || ''}
  </style>
</head>
<body>
  <header>
    <a href="${base}/" style="font-weight:700;font-size:16px;">Northstar Cloud ${isV2 ? '2.0' : ''}</a>
    <nav aria-label="Primary">
      <a href="${base}/">Overview</a>
      <a href="${base}/pricing">Pricing</a>
      <a href="${base}/docs">Docs</a>
      <a href="${base}/about">About</a>
      <a href="${base}/contact">Contact</a>
    </nav>
  </header>
  <main>${opts.body}</main>
  <footer>
    <span>Northstar Cloud Sandbox Fixture (${opts.version.toUpperCase()})</span>
  </footer>
  ${opts.extraScript ? `<script>${opts.extraScript}</script>` : ''}
</body>
</html>`;
  };

  router.get('/robots.txt', (req, res) => {
    const base = `${req.protocol}://${req.get('host')}`;
    res.type('text/plain').send(
      `User-agent: *\nAllow: /sandbox/\nDisallow: /sandbox/private-admin\nSitemap: ${base}/sandbox/v1/sitemap.xml\n`
    );
  });

  router.get('/assets/diagram.svg', (_req, res) => {
    res.type('image/svg+xml').send(
      `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="220" viewBox="0 0 480 220">
        <rect width="480" height="220" rx="8" fill="#0f172a"/>
        <rect x="28" y="34" width="120" height="64" rx="6" fill="#2563eb"/>
        <text x="48" y="72" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="600">Edge Router</text>
        <rect x="180" y="34" width="120" height="64" rx="6" fill="#1e293b" stroke="#64748b"/>
        <text x="200" y="72" fill="#e2e8f0" font-family="sans-serif" font-size="14">Worker Pool</text>
        <rect x="332" y="34" width="120" height="64" rx="6" fill="#059669"/>
        <text x="352" y="72" fill="#ffffff" font-family="sans-serif" font-size="14">Region DB</text>
        <line x1="148" y1="66" x2="180" y2="66" stroke="#94a3b8" stroke-width="2"/>
        <line x1="300" y1="66" x2="332" y2="66" stroke="#94a3b8" stroke-width="2"/>
        <text x="28" y="165" fill="#94a3b8" font-family="monospace" font-size="12">Latency p95: 18ms · 99.98% uptime</text>
      </svg>`
    );
  });

  for (const version of ['v1', 'v2'] as const) {
    const isV2 = version === 'v2';

    router.get(`/${version}/sitemap.xml`, (req, res) => {
      const origin = `${req.protocol}://${req.get('host')}`;
      const paths = ['', '/pricing', '/docs', '/about', '/contact'];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${origin}/sandbox/${version}${p || '/'}</loc></url>`).join('\n')}
</urlset>`;
      res.type('application/xml').send(xml);
    });

    router.get([`/${version}`, `/${version}/`], (req, res) => {
      const origin = `${req.protocol}://${req.get('host')}`;
      const html = renderShell({
        version,
        title: isV2 ? 'Northstar Cloud — Distributed Infrastructure Platform' : 'Northstar Cloud — Home',
        description: 'Fast global edge infrastructure for developer teams.',
        canonical: `${origin}/sandbox/${version}/`,
        body: `
          <section class="hero">
            <h1>${isV2 ? 'Deploy globally with predictable latency' : 'Ship web infrastructure in seconds'}</h1>
            <p>${isV2 ? 'Updated release with responsive billing grids, verified architecture diagrams, and zero console errors.' : 'Build, inspect, and scale modern applications across 35 edge regions.'}</p>
            <div style="margin-top:16px;display:flex;gap:12px;flex-wrap:wrap;">
              <a href="/sandbox/${version}/docs" style="padding:10px 16px;background:#2563eb;color:#fff;border-radius:4px;text-decoration:none;font-weight:600;">Read documentation</a>
              <button type="button" id="open-arch-modal" data-modal-trigger="true" style="padding:10px 16px;border:1px solid #94a3b8;background:#fff;color:#0f172a;border-radius:4px;cursor:pointer;">Inspect architecture</button>
              ${!isV2 ? `<a href="/sandbox/${version}/legacy-docs" style="padding:10px 16px;color:#334155;text-decoration:underline;">Migration guide</a>` : ''}
            </div>
          </section>

          <section aria-label="Architecture showcase">
            <h2>Platform Capabilities</h2>
            <div class="tabs" role="tablist">
              <button type="button" role="tab" id="tab-edge" aria-selected="true" aria-controls="panel-edge">Edge Routing</button>
              <button type="button" role="tab" id="tab-storage" aria-selected="false" aria-controls="panel-storage">Replicated Storage</button>
            </div>
            <div id="panel-edge" role="tabpanel" class="card">
              <h3>Zero-config anycast routing</h3>
              <p>Requests terminate at the nearest point of presence with automatic TLS certificate renewal.</p>
              <img src="/sandbox/assets/diagram.svg" ${isV2 ? 'alt="Northstar edge router to worker pool diagram"' : ''} width="480" height="220" style="max-width:100%;height:auto;" />
            </div>
            <div id="panel-storage" role="tabpanel" class="card" hidden>
              <h3>Multi-region SQLite replicas</h3>
              <p>Read replicas synchronize incrementally within 45 milliseconds across regions.</p>
            </div>
          </section>

          <section style="margin-top:32px;">
            <h2>Frequently Asked Questions</h2>
            <details>
              <summary>How does automatic failover work?</summary>
              <p>Traffic automatically drains from unhealthy nodes within 5 seconds of health-check failure.</p>
            </details>
            <details>
              <summary>Can I run local previews before deploying?</summary>
              <p>Yes, the CLI mirrors production routing and storage behavior on your workstation.</p>
            </details>
          </section>

          <div id="arch-modal" class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Architecture specification" hidden>
            <div class="modal-box">
              <h3>Cluster Specification</h3>
              <p>Every workspace provisions isolated worker sandboxes with deterministic cold-start budgets under 12ms.</p>
              <button type="button" id="close-arch-modal" style="padding:8px 14px;background:#0f172a;color:#fff;border:none;border-radius:4px;cursor:pointer;">Close</button>
            </div>
          </div>
        `,
        extraScript: `
          document.getElementById('tab-storage')?.addEventListener('click', () => {
            document.getElementById('tab-edge').setAttribute('aria-selected', 'false');
            document.getElementById('tab-storage').setAttribute('aria-selected', 'true');
            document.getElementById('panel-edge').hidden = true;
            document.getElementById('panel-storage').hidden = false;
          });
          document.getElementById('tab-edge')?.addEventListener('click', () => {
            document.getElementById('tab-edge').setAttribute('aria-selected', 'true');
            document.getElementById('tab-storage').setAttribute('aria-selected', 'false');
            document.getElementById('panel-edge').hidden = false;
            document.getElementById('panel-storage').hidden = true;
          });
          document.getElementById('open-arch-modal')?.addEventListener('click', () => {
            document.getElementById('arch-modal').hidden = false;
          });
          document.getElementById('close-arch-modal')?.addEventListener('click', () => {
            document.getElementById('arch-modal').hidden = true;
          });
        `,
      });
      res.type('text/html').send(html);
    });

    router.get(`/${version}/pricing`, (req, res) => {
      const origin = `${req.protocol}://${req.get('host')}`;
      const html = renderShell({
        version,
        title: 'Pricing — Northstar Cloud',
        description: 'Transparent usage-based pricing for startups and engineering teams.',
        canonical: `${origin}/sandbox/${version}/pricing`,
        extraStyles: isV2
          ? `.pricing-table-wrap { overflow-x: auto; max-width: 100%; } table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #e2e8f0; padding: 12px; text-align: left; }`
          : `.pricing-table-broken { width: 760px; border-collapse: collapse; } th, td { border: 1px solid #e2e8f0; padding: 12px; text-align: left; }`,
        body: `
          <h1>Simple, predictable pricing</h1>
          <p>Start free and scale compute, storage, and bandwidth with clear monthly caps.</p>
          <div class="${isV2 ? 'pricing-table-wrap' : ''}" style="margin-top:24px;">
            <table class="${isV2 ? '' : 'pricing-table-broken'}" id="plan-comparison-table">
              <thead>
                <tr><th>Feature</th><th>Starter ($0/mo)</th><th>Team ($49/mo)</th><th>Enterprise (Custom)</th></tr>
              </thead>
              <tbody>
                <tr><td>Monthly requests</td><td>1,000,000</td><td>25,000,000</td><td>Unlimited</td></tr>
                <tr><td>Edge regions</td><td>12 regions</td><td>35 regions</td><td>Dedicated PoPs</td></tr>
                <tr><td>Audit retention</td><td>7 days</td><td>90 days</td><td>365 days</td></tr>
              </tbody>
            </table>
          </div>
        `,
      });
      res.type('text/html').send(html);
    });

    router.get(`/${version}/docs`, (req, res) => {
      const origin = `${req.protocol}://${req.get('host')}`;
      const html = renderShell({
        version,
        title: 'Documentation — Northstar Cloud',
        description: isV2 ? 'Step-by-step developer guides and deployment reference.' : undefined,
        canonical: `${origin}/sandbox/${version}/docs`,
        body: `
          <h1>Developer Documentation</h1>
          <p>Configure deployments, inspect runtime metrics, and automate staging checks.</p>
          <div class="card" style="margin-top:20px;">
            <h2>Deployment Topology</h2>
            <p>Each deployment creates an immutable preview URL before promoting traffic to production.</p>
            <img src="${isV2 ? '/sandbox/assets/diagram.svg' : `/sandbox/${version}/assets/missing-diagram.png`}" alt="Deployment topology diagram" width="480" height="220" style="max-width:100%;height:auto;" />
          </div>
          <div style="margin-top:24px;">
            <button type="button" aria-expanded="false" id="cli-flags-toggle" style="padding:8px 14px;border:1px solid #cbd5e1;background:#fff;border-radius:4px;cursor:pointer;">Show CLI Flags</button>
            <pre id="cli-flags-panel" hidden style="background:#0f172a;color:#e2e8f0;padding:16px;border-radius:6px;margin-top:12px;">northstar deploy --region=auto --verify-health</pre>
          </div>
        `,
        extraScript: `
          ${!isV2 ? `console.error('Northstar telemetry initialization failed: missing tenantId');` : ''}
          document.getElementById('cli-flags-toggle')?.addEventListener('click', (e) => {
            const btn = e.currentTarget;
            const panel = document.getElementById('cli-flags-panel');
            const open = btn.getAttribute('aria-expanded') === 'true';
            btn.setAttribute('aria-expanded', open ? 'false' : 'true');
            panel.hidden = open;
          });
        `,
      });
      res.type('text/html').send(html);
    });

    router.get(`/${version}/about`, (req, res) => {
      const origin = `${req.protocol}://${req.get('host')}`;
      const html = renderShell({
        version,
        // Intentional duplicate title on v1! Fixed on v2!
        title: isV2 ? 'About Us — Northstar Cloud' : 'Northstar Cloud — Home',
        description: 'Engineering team building reliable local-first developer tools.',
        canonical: `${origin}/sandbox/${version}/about`,
        body: `
          <h1>About Northstar Cloud</h1>
          <p>Founded by systems engineers focused on transparent performance and verifiable reliability.</p>
          <div class="grid">
            <div class="card"><h3>Reliability</h3><p>Every deployment includes automated preflight verification.</p></div>
            <div class="card"><h3>Security</h3><p>Strict tenant isolation and zero credential leakage.</p></div>
          </div>
        `,
      });
      res.type('text/html').send(html);
    });

    router.get(`/${version}/contact`, (req, res) => {
      const origin = `${req.protocol}://${req.get('host')}`;
      const html = renderShell({
        version,
        title: 'Contact — Northstar Cloud',
        description: 'Reach our solutions engineering and support team.',
        canonical: `${origin}/sandbox/${version}/contact`,
        body: `
          <h1>Contact Engineering Support</h1>
          <p>Questions about enterprise migration, custom SLAs, or security questionnaires?</p>
          <details>
            <summary>Support Response Hours</summary>
            <p>Standard responses within 4 business hours; 24/7 incident escalation on Enterprise plans.</p>
          </details>
          <div style="margin-top:20px;display:flex;gap:12px;">
            <button type="button" aria-expanded="false" id="delete-workspace-btn" style="padding:8px 14px;border:1px solid #dc2626;color:#dc2626;background:#fff;border-radius:4px;cursor:pointer;">Delete Workspace</button>
          </div>
        `,
      });
      res.type('text/html').send(html);
    });

    // Intentional 404 route for broken link testing
    router.get(`/${version}/legacy-docs`, (_req, res) => {
      res.status(404).type('text/html').send('<h1>404 — Legacy Docs Removed</h1>');
    });
  }

  return router;
}
