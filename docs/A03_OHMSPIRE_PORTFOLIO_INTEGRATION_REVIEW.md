# Ohmspire A03 — portfolio static integration (review only)

**Date:** 2026-12-14  
**Owner approval:** Approved the A03 *private preview's* content and visuals at Ohmspire commit `a641d256185b7d86b547eae12d08de12b9662d1f`. Separately authorized **only a review branch and draft PR** in the portfolio repository for integration testing. This is not permission to merge, publish, change DNS or enable feedback.  
**Portfolio baseline:** `main` at `a65cb0c970a4f88723582e4c6689a375087bf79e`.  
**Ohmspire source:** [A03 report and verification](https://github.com/Elijahpeters/ohmspire-ai/blob/a641d256185b7d86b547eae12d08de12b9662d1f/docs/A03_PORTFOLIO_PREVIEW.md).

## Change boundary

- Copy the **exact 12 approved files** from `prototypes/a03-portfolio-preview/ohmspire/` in the private Ohmspire PR to `public/ohmspire/` in this portfolio. All 12 Git blob hashes were checked equal at copy time; the source-byte SHA-256 values are pinned in `tests/ohmspire-static-preview.test.mjs`.
- Add one ordinary `/ohmspire/` development-preview link inside the homepage **Featured Engineering Projects** section. Existing SiteHeader navigation, homepage project cards, SkyETA routes, APIs, profile, CV, analytics setup, and sitemap remain unchanged.
- The preview has one local `theme.js` script and a stylesheet and WebP/SVG assets under `./assets/`. No script, embedded form, feedback destination, API request, tracking or solver is added.
- Its <meta name="robots" content="noindex, nofollow"> is **not access control**. This branch is in a **public** GitHub repository, so the PR and files are publicly inspectable before merge. A deployed `/ohmspire/` page was not authorized and is not verified.

## Intended integration architecture

The portfolio builds with `vinext build` and the Cloudflare Vite plugin; its current `vite.config.ts` provides `assets: { binding: "ASSETS" }`, and `worker/index.ts` delegates normal application requests to vinext. The isolated `public/ohmspire/index.html` is designed to be copied into the built static asset output, then served directly through Cloudflare's static asset priority, **not** as a Next/React route; this avoids inheriting the root `app/layout.tsx` Umami injection.

Cloudflare Workers documentation describes default `auto-trailing-slash` handling for a `folder/index.html` asset: request `/folder` redirects to `/folder/`; request `/folder/` serves the index. See https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/. **These are documented expectations, not evidence of this particular vinext/Cloudflare build.** If the compiled asset output omits the file or the Worker intercepts `/ohmspire/` and injects layout/analytics, STOP and propose a narrow correction on this draft branch. Do not change the global Worker/analytics settings silently.

## Validation evidence (do not inflate)

**Passed before this portfolio integration:**
- Original Ohmspire A03 revision: 384 Chromium assertions across six desktop/mobile-emulated profiles, no automated axe violations/incompletes, theme persistence and fallback checks. Source and limits are in the linked A03 report; no physical Android/iOS device was tested.
- Local assembly of `public/ohmspire/` from the approved private bundle: 12 files; index file SHA-256 `72a080d6ab412ca59051c5cd4098925085e8032cfd7e477ef934c55a0fc9009a` matches the final-copy source.
- Dependency-free static/integrity validation: **6/6 passes** with `node --test tests/ohmspire-static-preview.test.mjs` using the local assembly.

**Blocked / not yet verified:**
- Attempted fresh Chromium browser navigation to the local test server was **blocked by the execution environment** (`net::ERR_BLOCKED_BY_ADMINISTRATOR`). Do not claim that browser check passed.
- Full portfolio dependency install, `vinext build`, lint, typecheck, entire preexisting portfolio test suite and production build output inspection were **NOT RUN** in this execution environment; the repository was inspected through GitHub rather than a cloned, dependency-installed checkout.
- Cloudflare request routing, `/ohmspire` → `/ohmspire/` redirect, static-asset inclusion, CSP/no-referrer at the actual host, zero analytics at actual host, original route regressions, physical mobile and public URL were **NOT TESTED**. Existing Next.js Circuit Studio production security diagnostic in the *different Ohmspire repo* is still unresolved and is not a blocker to reviewing this static page, but blocks live-app readiness.

## Required next checks — separate review in an isolated checkout

1. Checkout this **draft branch**. Run `npm ci`, `node --test tests/ohmspire-static-preview.test.mjs`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, then preexisting tests. Use only approved free/local facilities; avoid pushing deployments or cloud builds.
2. Inspect `dist/client/ohmspire/index.html` and all referenced `dist/client/ohmspire/assets/*` (or the exact equivalent emitted asset root). Verify the static copy did not get rewritten or bundled into the React layout.
3. Via an **approved local-only** vinext/Worker emulation, verify `/ohmspire/` response 200, `/ohmspire` canonicalization, all assets 200 with correct MIME, no external requests, no Umami, no interactive simulation, no feedback collection. Ensure the homepage Projects link resolves correctly and that existing `/`, `/readme`, `/projects/circuits`, `/skyeta`, and contact/navigation smoke checks still pass.
4. Repeat desktop 1440 px and narrow 390/320 px readability, light/dark, keyboard/screen-reader spot checks where supported. Confirm no horizontal overflow.
5. Return actual command logs, build manifest, screenshots, checksums, failure/NOT TESTED results and a refreshed draft PR for explicit owner review. **Do not merge or publish.**

## Approval gates

This branch and draft PR are a review artifact. The owner still needs to approve any merge, any deployment/public route, any portfolio launch link, any feedback channel, any indexing change and any A03 DONE / A04 transition. `docs/MASTER_PRODUCT_ROADMAP.md` in the private Ohmspire repo remains authoritative and is unchanged by this PR.
