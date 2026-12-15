# SiteScope

**Local-first Website Crawling, Automated QA, Multi-Viewport Visual Inspection & Audit Platform.**

![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-Chromium-2EAD33?style=flat-square&logo=playwright&logoColor=white)
![axe-core](https://img.shields.io/badge/Accessibility-axe--core-005A9C?style=flat-square)
![SQLite](https://img.shields.io/badge/Storage-Local%20SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)

SiteScope crawls any public website in headless Chromium, discovers internal routes from sitemaps and rendered links, captures full-page and viewport screenshots across Desktop, Laptop, Tablet, and Mobile breakpoints, runs automated QA audits, compares visual diffs across rescans, and exports developer-ready ZIP archives and AI fix prompts—all stored locally with **zero external API keys required**.

![SiteScope Dashboard](docs/images/dashboard.png)

---

## How It Works

![How SiteScope Works — Doodle Diagram](docs/images/how-it-works-doodle.jpg)

---

## Key Features

- **Automated Route Discovery** — Discovers internal pages via `robots.txt`, `sitemap.xml` (including `<sitemapindex>`), and live DOM navigation links with URL canonicalization, deduplication, depth limits, and configurable exclude patterns.
- **Multi-Viewport Screenshot Capture** — Captures full-page and above-the-fold PNG screenshots across Desktop (`1440×900`), Laptop (`1280×800`), Tablet (`768×1024`), and Mobile (`390×844`) viewports with customizable dimensions.
- **Automated QA & Audit Engine**
  - **Functional Checks:** Broken internal links, failed images, HTTP 4xx/5xx responses, console errors, and uncaught runtime page exceptions.
  - **Accessibility Audits:** Real `axe-core` rule evaluation with WCAG impact levels, selectors, and remediation guidance.
  - **Responsive Overflow Heuristics:** Detects horizontal overflow across breakpoints and identifies offending DOM selectors and bounding boxes.
  - **SEO & Metadata Checks:** Validates titles, meta descriptions, heading hierarchy, canonical tags, Open Graph tags, and cross-page duplicate titles.
  - **Synthetic Performance Telemetry:** Captures navigation timing, DOM content loaded, load time, and transfer/resource summaries.
- **Safe Interactive Exploration** — Tests safe UI controls (tabs, accordions, disclosures, modal triggers) while automatically skipping destructive actions (`Delete`, `Remove`, `Logout`, `Checkout`, `Submit`, `Pay`, etc.).
- **Pixel-Level Visual Regression Diffing** — Compares rescans against any saved baseline using `pixelmatch`, reporting exact pixel-change percentages, size mismatches, added/removed routes, and Side-by-Side, Overlay Slider, and Diff Image viewers.
- **Developer & AI-Ready Exports** — Generates `AI_WEBSITE_AUDIT.md`, a structured 10-step **AI Fix Prompt**, standalone HTML report, JSON summary, conditional CSV tables, and a complete `SiteScope_Report.zip` archive with a verified `manifest.json`.
- **Built-In Sandbox Test Sites (`v1` & `v2`)** — Test multi-page crawling, QA bug detection, and before/after visual regression immediately offline without relying on external sites.

---

## Screenshots

### Automated QA Audit & Scan Overview
Inspect discovered routes, capture counts, confirmed vs. heuristic issue breakdowns, and one-click AI Fix Prompt generation.

![SiteScope Scan Results](docs/images/scan-results.png)

### Visual Regression Comparison
Compare rescans pixel-by-pixel against a baseline scan with Side-by-Side, Overlay, and Diff Image inspection modes.

![SiteScope Visual Regression](docs/images/visual-regression.png)

### Light & Dark Themes
Switch between crisp light mode and obsidian dark mode with preferences persisted locally in SQLite.

![SiteScope Dark Mode](docs/images/dark-mode.png)

---

## Built-In Demo Sandbox (`v1` vs `v2`)

SiteScope ships with two isolated, multi-page demo targets mounted on the local server so you can verify every capability out of the box:

1. **Sandbox v1** — A 5-route site with intentional QA issues (broken internal link, broken image, console error, mobile horizontal overflow, duplicate titles, missing `alt` attributes, and a destructive `Delete Workspace` button that the crawler safely skips).
2. **Sandbox v2** — An updated release of the same site with bugs resolved, a redesigned dark header, and a removed legacy route—ideal for testing **Visual Regression Comparison** against a `Sandbox v1` baseline.

---

## Security & Safety Architecture

- **Private Network Protection:** Public URL scans validate hostnames, resolved DNS records, and redirect chains to block loopback (`127.0.0.1`, `::1`), RFC 1918 private networks, link-local / cloud metadata (`169.254.169.254`), and non-HTTP(S) protocols.
- **Strict Origin Scoping & Robots Compliance:** Crawls stay within the target origin and respect `robots.txt` directives.
- **Path Confinement & Parameterized SQL:** All SQLite queries use prepared statements, file serving enforces directory confinement against path traversal, and exported reports escape untrusted page content and exclude session secrets.

---

## Quick Start

### Prerequisites

- **Node.js 22+** (uses built-in `node:sqlite`)
- **npm** or **bun**
- **Chromium** (installed via Playwright or an existing local Chromium binary)

### 1. Clone & Install

```bash
git clone <your-repo-url>
cd sitescope
npm install
```

Install Playwright Chromium if you do not already have a local Chromium binary:

```bash
npx playwright-core install chromium
```

### 2. Configure Environment (Optional)

Copy `.env.example` to `.env` if you want to customize the port or point to a specific Chromium executable:

```bash
cp .env.example .env
```

```env
PORT=3000
CHROMIUM_EXECUTABLE_PATH=
```

### 3. Run in Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Build & Run in Production

```bash
npm run build
npm start
```

### 5. Run Type Checks & Unit Tests

```bash
npm run lint
npx tsx --test src/server/core.test.ts
```

---

## REST API Overview

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/validate-url` | Validates a target URL and checks network safety rules |
| `GET` | `/api/scans` | Lists all recorded scans and workspace summary stats |
| `POST` | `/api/scans` | Starts a new crawl & QA scan |
| `GET` | `/api/scans/:id` | Retrieves full scan details, pages, screenshots, findings, and events |
| `POST` | `/api/scans/:id/pause` | Pauses an active scan |
| `POST` | `/api/scans/:id/resume` | Resumes a paused scan |
| `POST` | `/api/scans/:id/cancel` | Cancels an active scan |
| `DELETE` | `/api/scans/:id` | Deletes a scan and its local screenshot artifacts |
| `POST` | `/api/scans/:id/compare` | Runs pixel-level visual comparison against a baseline scan |
| `GET` | `/api/scans/:id/export/zip` | Downloads the full `SiteScope_Report.zip` archive |
| `GET` | `/api/scans/:id/export/ai-audit` | Downloads `AI_WEBSITE_AUDIT.md` |
| `GET` | `/api/scans/:id/export/ai-prompt` | Downloads the structured 10-step AI Fix Prompt |
| `GET` | `/api/scans/:id/export/html` | Downloads the standalone HTML audit report |
| `GET` | `/api/scans/:id/export/json` | Downloads the machine-readable JSON audit summary |
| `GET` / `PUT` | `/api/settings` | Reads or updates persisted workspace settings and theme |

---

## Project Structure

```text
.
├── docs/
│   └── images/                  # README screenshots
├── src/
│   ├── components/              # React dashboard, scan config, live progress, inspector & visual diff UI
│   ├── lib/                     # Typed frontend API client
│   ├── server/
│   │   ├── crawlerEngine.ts     # Headless Chromium crawler, screenshot capture, axe-core & QA runner
│   │   ├── db.ts                # Local SQLite persistence (node:sqlite)
│   │   ├── reportGenerator.ts   # Markdown, AI prompt, HTML, JSON, CSV & ZIP archive builder
│   │   ├── sandboxSite.ts       # Built-in Northstar Cloud v1 & v2 test fixtures
│   │   ├── security.ts          # SSRF/DNS checks, path confinement & HTML escaping
│   │   ├── urlUtils.ts          # URL normalization, scoping, robots.txt & sitemap parsing
│   │   ├── visualDiff.ts        # pngjs + pixelmatch visual regression engine
│   │   └── core.test.ts         # Unit test suite
│   └── shared/
│       └── types.ts             # Shared TypeScript interfaces
├── server.ts                    # Express API server & Vite middleware entry point
├── .env.example                 # Optional local environment variables
├── .gitignore                   # Excludes local SQLite data, screenshots, secrets & build artifacts
└── package.json
```

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Vite
- **Backend:** Express, TypeScript (`tsx`), Node.js native SQLite (`node:sqlite`)
- **Browser & QA Engine:** Playwright Core (`playwright-core`), `axe-core`, `pngjs`, `pixelmatch`, `jszip`
