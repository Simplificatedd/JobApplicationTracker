<div align="center">

# 📋 Job Application Tracker

**A private, self-hosted command center for internship and job applications.**

Track every application, follow-up, interview, and offer in one place, hosted on
your own Cloudflare account where only the people you allow can sign in.

[![CI](https://github.com/Simplificatedd/JobApplicationTracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Simplificatedd/JobApplicationTracker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![React](https://img.shields.io/github/package-json/dependency-version/Simplificatedd/JobApplicationTracker/react?logo=react&logoColor=white&color=61DAFB&label=React)
![TypeScript](https://img.shields.io/github/package-json/dependency-version/Simplificatedd/JobApplicationTracker/dev/typescript?label=TypeScript&logo=typescript&logoColor=white&color=3178C6)
![Cloudflare Pages](https://img.shields.io/badge/Cloudflare-Pages-F38020?logo=cloudflare&logoColor=white)
![Private by default](https://img.shields.io/badge/access-private-2ea44f)

[Features](#-features) · [Deployment](#-production-deployment) · [Local development](#-local-development) · [Docs](#-documentation) · [FAQ](#-faq)

<img src="docs/images/applications.png" alt="Applications table with statuses, follow-ups, and quick actions" width="900">

</div>

## ✨ Features

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🗂️ Applications table</h3>
      Search, filter, and sort with a sticky header, pinned columns, quick-edit
      popovers, resizable columns, and mobile cards. Keep contacts per
      application, and archive or restore entries.
    </td>
    <td width="33%" valign="top">
      <h3>🔔 Reminders</h3>
      Follow-ups, interview and assessment deadlines, and pending offers
      surface in a notification bell and a <em>Needs attention</em> focus mode.
    </td>
    <td width="33%" valign="top">
      <h3>📊 Analytics (beta)</h3>
      Key metrics, date ranges, and charts you can switch between views:
      bars, treemaps, donuts, timelines, a status flow, and more. Turn it on
      in <strong>Settings → Notifications and labs</strong>.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>🗓️ Interviews &amp; assessments</h3>
      Multiple interview rounds and online assessments per application, each
      with its own schedule and deadline, plus assessment progress and
      results.
    </td>
    <td width="33%" valign="top">
      <h3>📄 Resume library</h3>
      Upload PDF and DOCX resumes and cover letters, label versions, and link
      them to the applications that used them.
    </td>
    <td width="33%" valign="top">
      <h3>🔐 Private &amp; portable</h3>
      Sign-in through Cloudflare Access, per-user data isolation, full JSON
      backups, and CSV export.
    </td>
  </tr>
</table>

**📱 Works on phones.** Below 768px the tracker switches to a phone layout: a
bottom navigation bar with a **More** sheet, compact application rows and
summary tiles, full-screen details, forms and notifications, 44px touch
targets, and charts that respond to taps. Tablet and desktop layouts stay the
same. Before a release, run the [mobile device testing](docs/mobile-device-testing.md)
checklist on real devices.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/analytics.png" alt="Analytics dashboard with metrics, timelines, a pipeline treemap, and a status flow"></td>
    <td width="50%" valign="top"><img src="docs/images/settings.png" alt="Settings page with color-coded sections"></td>
  </tr>
  <tr>
    <td align="center"><sub>Analytics dashboard</sub></td>
    <td align="center"><sub>Settings</sub></td>
  </tr>
</table>

<sub>Screenshots use fictional demo data.</sub>

**🧭 Compact sidebar.** At 1280px and wider with the side navbar, the chevron just
below the top-left toggle collapses it to a 64px icon rail (with tooltips) to
give the workspace more room. The top-left toggle still hides and shows it.
Your choice is saved in this browser only.

## 🚀 Production deployment

The tracker needs **one Cloudflare Pages project, one application D1 database,
and one private R2 bucket**, protected by Cloudflare Access.

**First time self-hosting? Start with the [installation guide](docs/installation.md).**
It walks through creating your own resources, initializing D1, setting up sign-in
and configuring your fork's GitHub Actions. You do not need the maintainer's
Cloudflare account, resource IDs or GitHub secrets.

For an existing installation, follow the [deployment and update checklist](docs/deployment.md)
and reuse your production resources. Code deployment does not migrate or replace
their data. No control database, bootstrap, drain ledger, or hosted preview
storage is required.

```mermaid
flowchart LR
    You([You]) --> Access[Cloudflare Access]
    Access --> Pages[Your Pages app + API]
    Pages --> D1[(Your application D1)]
    Pages --> R2[(Your private R2)]
```

GitHub CI checks pull requests and main without deployment credentials. When CI
passes on a push to main, the **Production deployment** workflow deploys that
exact commit to the existing project, after checking the resource bindings.
Deployments are serialized and never run migrations: a release that changes
`migrations/`, or isn't ahead of what production runs, stops and needs a manual
dispatch. Preview publishing is disabled; do not bind preview code to production
storage.

## 💻 Local development

Use Node.js 22.23.4 and its bundled npm 10.9.9 (see `.nvmrc`).
Local sign-in uses `LOCAL_DEV_AUTH_EMAIL`, which
only works on `localhost`. The placeholder database ID in the example config is
fine locally; production uses the existing verified application database and
bucket, with dashboard bindings rather than a committed local config.

```bash
nvm install
nvm use
npm ci
cp wrangler.example.jsonc wrangler.jsonc
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply job-application-tracker --local
npm run dev            # app + API at http://localhost:8788
```

Local development uses local D1/R2 emulation; do not use remote flags or connect
local tests to production resources. No admission setup is required.

`npm run dev:ui` starts only the Vite frontend for isolated UI work. Before
committing or deploying, run the same gate as CI:

```bash
npm run check          # typecheck, lint, tests, and production builds
```

Never commit real resumes, exported backups, `.dev.vars`, or `wrangler.jsonc`.

## 📚 Documentation

| Guide | What it covers |
| --- | --- |
| [First-time installation](docs/installation.md) | Your own Cloudflare resources, initial schema, Access sign-in and first manual deployment |
| [Deployment guide](docs/deployment.md) | Existing production resources, short setup checklist, automatic and manual deployment, and recovery |
| [Privacy, security, and limits](docs/privacy-and-security.md) | How sign-in and storage work, privacy notes, and usage guardrails |
| [Data model](docs/data-model.md) | How follow-ups, statuses, deadlines, deletion, and resumes behave |
| [Backups and recovery](docs/backups.md) | Restore limits, recovery archives, and oversized legacy-file extraction |
| [Online assessments](docs/online-assessments.md) | How assessments work, plus their storage, migration, and backup compatibility |
| [Troubleshooting](docs/troubleshooting.md) | Common deployment problems and fixes |
| [Mobile device testing](docs/mobile-device-testing.md) | A checklist for checking the phone layout on real devices before a release |

## ❓ FAQ

<details>
<summary><strong>Is it really free?</strong></summary>

For personal use, yes. Pages, D1, R2 (Standard storage), and Access on the
Zero Trust free plan all have free allowances, and the app enforces its own
conservative limits so it fails safely instead of running up usage. Cloudflare
may still ask for a payment method to enable some products. See
[usage limits](docs/privacy-and-security.md#cost-and-usage-guardrails).

</details>

<details>
<summary><strong>Can friends or classmates use my deployment?</strong></summary>

Yes. Add their emails to the Access Allow policy. Each person's tracker data and
files are kept separate by their verified sign-in, so other users can't see
anyone else's applications in the app.

Two things to tell them first:

- As the Cloudflare account owner, you can read everyone's tracker data and
  files in the Cloudflare dashboard (D1 and R2).
- Everyone shares one set of storage limits. Each person can store up to
  100 MiB of resumes, but the 5 GiB resume total, the 512 MiB tracker data total
  and the monthly R2 read and write budgets cover the whole deployment, so one
  heavy user can use up room the others need. See
  [usage limits](docs/privacy-and-security.md#cost-and-usage-guardrails).

</details>

<details>
<summary><strong>How do I get updates?</strong></summary>

Review updates in a PR and export a backup before merging. Merging to `main`
deploys automatically once CI passes. Deployment never runs migrations: an update
that changes `migrations/` stops before uploading, so apply the reviewed migration
first and then start the deployment manually. The first deployment of an empty
project is also manual. See [deployment](docs/deployment.md#deployment).

</details>

<details>
<summary><strong>How do I move my data to a new deployment?</strong></summary>

Open **Settings → Backup and export → Full backup** on the old site, then import
that file from the same section after signing in to the new one.

</details>

## 🤝 Contributing

Issues and pull requests are welcome. Keep commits small and focused, and make
sure `npm run check` passes before opening a pull request.

Write UI text in sentence case: "Job title", "No follow-up", "Job title is
required." Small uppercase labels, such as table headers, get their capitals
from CSS (`uppercase`), not from the text. Application statuses ("Awaiting
Response", "Online Assessment") are stored values, so they keep their
capitals.

### Tech stack and source layout

The frontend uses React, TypeScript, Vite and Tailwind CSS, with Lucide icons.
Cloudflare Pages serves the app and Pages Functions API. Cloudflare Access
provides sign-in; the API verifies identity and isolates each user's D1 records
and private R2 documents. IndexedDB caches cloud data in the browser.

- `src/features/` — applications, resumes, settings and optional analytics.
- `src/components/`, `src/hooks/`, `src/lib/` — shared UI, hooks and domain helpers.
- `src/store/`, `src/storage/` — tracker actions, cloud API, browser cache and restore logic.
- `functions/` — API routes, authentication, validation and storage limits.
- `migrations/` — application D1 schema; code deployment does not apply migrations.
- `scripts/` — offline recovery and deployment verification utilities.
- `docs/` — existing [data model](docs/data-model.md), [security](docs/privacy-and-security.md),
  [backup](docs/backups.md) and [deployment](docs/deployment.md) guides.

Vitest tests live beside the code they cover; shared test helpers are in
`src/test/`. `npm run check` runs typecheck, lint, tests and builds. CI also runs
`python3 -B -m unittest discover -s scripts -p 'test_*.py'` for recovery and workflow checks.

## 📄 License

[MIT](LICENSE)
