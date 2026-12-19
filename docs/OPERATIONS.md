# Operations and configuration

Setup, configuration and deployment details for the portfolio and SkyETA.
For what the projects are and why they matter, see the [README](../README.md).

## Local development

Node.js 22.13 or newer is required.

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000/` for the portfolio or
`http://127.0.0.1:3000/skyeta` for the standalone SkyETA experience. The local
production launcher included with this workspace serves the same routes on
port `4177`.

Build and verify the site with:

```bash
npm run build
npm test
```

Run the verified production build locally with `npm start`. It listens on
`http://127.0.0.1:4177` by default; set `PORT` to override it.

## SkyETA source and model

The complete traveler-facing SkyETA product is maintained in this repository:
the interface lives in `app/skyeta`, its server endpoints in `app/api/skyeta`,
and shared fare/risk logic in `app/lib`. The separate
[SkyETA research repository](https://github.com/Elijahpeters/SkyETA) preserves
the reproducible U.S. BTS data-preparation and LightGBM work. Raw BTS downloads
and Python pickle artifacts are intentionally excluded from Git; the deployed
site receives only the browser-safe model tree, route presets and metadata.

## Optional live flight board

SkyETA can add real current route schedules and status from the
[AirLabs v9 Schedules API](https://airlabs.co/docs/schedules) without exposing
the provider key to the browser. Copy
`.env.example` to `.env.local`, add a free `AIRLABS_API_KEY`, then rebuild and
restart the site. Without a key, the interface reports that live lookup is not
configured and never substitutes invented flights.

AirLabs documents the live schedule window as the current service period up to
roughly ten hours ahead. These records are flight status data—not fares, seat
inventory, or booking availability.

## Real flight search and ticketing

SkyETA supports genuine provider-backed itinerary search, baggage details,
fare checking and delay-risk enrichment:

- Ignav supplies live fare snapshots and external airline/agency booking links
  for the current self-service integration. Its key stays server-side, searches
  use conservative durable quotas, and selected offers live only in short-lived
  D1 records. SkyETA never handles the travel payment or issues the ticket.
- Unverified price hints, self-transfer itineraries and unsafe external URLs are
  rejected instead of being presented as confirmed options.
- Worldwide results can request exact-flight, route-matched completed-flight
  history from AirLabs v10. SkyETA reports 15+, 30+ and 60+ minute late-arrival
  outlooks, typical late-arrival duration, sample window, uncertainty and
  confidence; fewer than five usable arrivals never produce a percentage.
- The worldwide historical outlook and the selected-U.S.-route LightGBM model
  remain visibly separate. Neither is presented as live status or a guarantee.
- The hardened Amadeus adapter remains in the codebase, but new Self-Service
  signup is no longer available and it is not the default provider.
- Duffel remains available for the separately gated airline-order workflow.
- Paystack Hosted Checkout keeps payment-card details away from this app.
- Passenger details are encrypted with authentication, bound to one
  booking attempt and deleted after a terminal result.
- Payment callbacks never issue tickets. A signed webhook is verified again
  against Paystack before an airline order can be submitted.
- Ambiguous airline responses enter manual review and are never blindly
  retried, preventing duplicate tickets.

Live ticket purchasing remains disabled unless the flight provider, payment
account, encryption key, approved currencies and canonical public origin are
all configured for production. Test inventory is never presented as a live
fare, and SkyETA never manufactures a booking reference.

The required server variables are documented in `.env.example`. Structured
booking state uses Cloudflare D1; credentials and passenger data must never be
committed.

## Contact-form delivery

The recruiter contact form posts from the browser to FormSubmit's AJAX
endpoint, using the same private alias as the Ohmspire feedback box, so the
inbox address never appears in the request code. FormSubmit emails each
enquiry; nothing is stored on this site. The page CSP allows
`connect-src https://formsubmit.co` for this. The button stays on "Sending…"
until FormSubmit answers (up to 60 seconds) and shows "Sent" only after
FormSubmit confirms success; any real failure shows an error with the
prepared-email fallback.

The older server route at `/api/contact` (Resend) is no longer called by the
form. It stays in the code, with its tests, and returns an honest "not
configured" answer while `RESEND_API_KEY`, `CONTACT_TO_EMAIL` and
`CONTACT_FROM_EMAIL` are unset.

## Privacy-friendly analytics

The portfolio supports optional Umami Cloud analytics after deployment. Set
`NEXT_PUBLIC_UMAMI_WEBSITE_ID` and `NEXT_PUBLIC_UMAMI_DOMAIN` on the host to
enable page, referrer, country, device/browser and one-time `section-view`
events for `projects`, `circuits`, `about`, `experience` and `contact`.

Tracking is absent when those values are unset, restricted to the configured
public hostname, and respects the browser's Do Not Track setting. The
integration does not use `umami.identify()`, cookies, form contents, contact
details, session replay or heatmaps.

## Deployment

The site runs as a Cloudflare Worker with static assets and one D1 database
(binding `DB`), both in the owner's Cloudflare account. The Worker settings
live in `vite.config.ts`.

- `npm run deploy` builds the site and publishes it with Wrangler.
- New database migrations in `db/migrations` are applied with
  `wrangler d1 execute peters-elijah-portfolio --remote --file <migration>`.
- Server secrets listed in `.env.example` are set with
  `wrangler secret put <NAME>` and are never committed. Features whose
  secrets are absent report that they are not configured.

## Repository notes

- Environment files, raw datasets, local build products, and deployment state
  are ignored.
- The public CV and contact details are intentional portfolio content.
- No SkyETA API credentials or AuraPass biometric records belong in
  this repository.
