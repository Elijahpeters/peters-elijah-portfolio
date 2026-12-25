# REPRO-01: reproducibility and trust pilot

**HOLD / implementer evidence only.** Local engineering trial atop AC-01
`a2736f9e1391f3f136e9ecdc57be10b949237c24`. No product/frontend file is
changed; no new public route, dependency, deployment, model registry or API use.
This is not roadmap progression or production activation. CTO/CEO review and
Claude's approved UI integration remain required.

## Existing behavior and gaps
- Studio already regenerates the netlist from an admitted graph and downloads
  SVG, PNG, JSON, LTspice .asc and waveform JSON/CSV. See
  `public/ohmspire/assets/engine/studio-generation.js:1320–1375`.
  That is not an exact `.cir` export and the current downloadable JSON has main
  provenance but no full deck or raw solver evidence.
- `series-worker.js:19–74` checks engine hash, profile identity and main deck
  hash. Secondary reference probes execute a generated extra deck, without a
  separately transmitted hash; probe failure is suppressed to null. The worker
  checks strictly ascending finite times and final time, not complete observation
  start and internal windows. Main/probe grids can legitimately differ.
- `simulation-ui.js` already verifies the current graph revision, cancels and
  times out workers at 10 s, checks returned run/provenance and clears stale output.
  The pilot does not remove any of those safeguards.
- The previous ECE R&D candidate contains distinct hardening. This is separately
  based on the public portfolio/AC branch and must not be confused for ECE
  progression or a replacement for that work.

## API

Load existing pinned `fixture-policy.js`, `graph-admission.js`, `series-rl.js`,
`simulation-profile.js` and these `repro-profile.js`, `repro-session.js` in a
reviewed same-origin environment. The future integration must invoke the
actual independent DOM/geometry gate and retain the current authoritative
admitted row. Only the real user approval event may call `approve`.

```js
const s=createOhmspireReproSession({gate,current,bank:reviewPolicy.symbols});
const preview=await s.propose();
// Show preview.approval, assumptions and both exact deck texts before approval.
await s.approve(preview.approval);
const deck=await s.exportFile('cir-main'); // text, MIME, filename, SHA-256
const probe=await s.exportFile('cir-probe'); // only when a second deck exists
const evidence=await s.run(()=>new Worker(sameOriginReviewedReproWorkerUrl));
const raw=await s.exportFile('raw-main');
const bundle=await s.exportFile('evidence'); // text and separately retainable pin
// On edit, replacement, mode/requirements change, call s.invalidate().
```

Worker requires same-origin immutable copies of precisely the pinned engine
files listed in sourceHashes. It hashes each existing source/binary before
loading; `importScripts` necessarily fetches the same immutable URL in the
browser. It does not authenticate a compromised origin or defend arbitrary
runtime replacement of the browser. Existing product CSP must be preserved.
A new worker instance is created per run, with 1–10,000 ms timeout and
termination; each deck uses a fresh WASM instance. Secondary-probe failure
prevents a completed receipt. Actual test harness uses Node VM with real shipped
WASM, not a real browser test.

The plan digest binds the exact revision, canonical design, symbol policy,
engine/WASM and compiler asset identities, exact main and optional probe decks,
raw observation column semantics, profile, assumptions, analysis command,
options, explicit start/stop/step/initialization and file mapping. The probe
deck must preserve the electrical preamble and solver controls byte-for-byte;
only observation commands may differ. `seed:null` explicitly indicates no
statistical analysis and no configured seed. Unspecified solver settings
remain pinned-build defaults (not user-selectable). No user-supplied SPICE
text is executed. Exported .cir content is exact internal text, including
absolute WASM virtual-filesystem output paths (do not execute on a host
without reviewing paths); the exact exported deck is not silently rewritten.

Raw text tables retain all emitted 16-digit numeric output without display
rounding. Each has independent SHA-256, column names and parsed table hash,
strict finite tokens, monotonic times, bounds, start and end coverage and
maximum sample gap. The raw data are ngspice **wrdata text .dat**, not native
ngspice binary .raw files. Raw data are descriptive: complete sampling and
matching hashes do not constitute measurement qualification or proof of
performance, and the solver precision is not a numerical uncertainty bound.
Adaptive reference and linearly resampled probe grids are kept separate.

For simple ideal V/R/L/C/ground graphs, additionally reject missing
noncapacitive DC paths and loops of ideal sources/inductors, conservative
for DC. Other topologies are explicitly NOT TESTED by this special preflight;
strict solver diagnostics still apply. This check may refuse otherwise
usable transient-only initial-condition networks in this pilot; do not widen
its claim or activate it in production without positive controls and review.

## Offline verification and fresh replay

On exact checkout with Node >=22, no installation is needed for the pilot:

```sh
node --test tests/ohmspire-repro-pilot.test.mjs
node --test tests/ohmspire-*.test.mjs
node experiments/ohmspire-repro/verify-bundle.mjs result.json retained-pin.json --replay
```

`verify-bundle.mjs` bounds file size before parse, independently hashes the
local pinned engine sources and reconstructs exact decks; matches an external
pin containing expected revision, approval, run identity, receipt and bundle
hash. It never executes arbitrary deck bytes loaded from JSON. `--replay`
uses a fresh pinned engine instance and verifies exact raw result bytes.
Reproducing raw bytes is expected for the golden cases, not guaranteed
universally across different builds/platforms. Only the actual browser gate
can independently verify SVG geometry, so a CLI structural reconstruction
cannot substitute for the visual gate.

**Security limit:** hashes are content identities, not digital signatures.
Keep trusted pins separately from downloaded bundle. A malicious origin
capable of manufacturing a new coherent raw table and all hashes could forge
a new receipt. Such a packet is rejected when checked against an already
retained external pin. Fresh deterministic replay verifies solver parity.
No data authenticity is claimed merely because an untrusted packet is
internally self-consistent. Importing a bundle restores nothing and executes
nothing by default; opt-in replay must use the trusted compiler.

## Pending
- Actual Studio browser gate, download and revision lifecycle tests, native
  ngspice parity if available, full portfolio build and independent review.
- Production deployment, CI wiring, UI, convergence-setting controls, native
  binary raw, generalized DC/PZ/noise/MC/deterministic AI or other analysis
  adapters remain open; existing behavior unchanged. ECE/model/measurement
  qualification and provider budgets remain separate.

## Item 31 deterministic behavior and item 37 sharing design (not activated)

**Same natural-language prompt is not a deterministic circuit identity.**
Model output, provider routing, conversation context, model revision and model
decisions can vary. Never cache by prompt alone or claim the AI's output is
deterministic. The deterministic guarantee here is narrower: the exact same
admitted project, approved analysis configuration, pinned compiler/model
definitions and solver assets regenerate the same exact deck text. A layout
edit changes approval revision even where electrical deck happens to remain
identical. Use the approval content digest as a cache lookup identity only
for a fully identical approved revision; bind any historical cache entry to
its original run ID, receipt, bundle digest and originating build. Cached
data must reverify against the retained pin, remain clearly historical, and
must not be relabelled as a fresh simulation or fresh user approval. No
persistent cache is implemented here.

A safe future permalink must be opt-in and never automatically upload
engineering designs, raw prompt transcripts or user data. Start with the
already supported evidence-file handoff: user explicitly chooses what to
share and with whom; a recipient verifies provenance and treats imported
content as untrusted. If hosted links are later authorized, define a
versioned, size-bounded export with exact approval/deck/result content IDs,
read-only snapshot, explicit privacy classification and access controls,
expiration and revocation, no credentials or provider response logs. Public
anonymous links require separate informed authorization. Do not claim
URL-fragment sharing is private merely because a fragment is not sent to
the HTTP server (browser history, extensions and recipients still see it).
On restoring, parse strictly and enter a quarantined draft; independently
rebuild geometry and deck through the real gate; require fresh approval
before simulation. Historical results require trusted external pin or
fresh replay and must be marked historical. No hosted service, database,
public share URL, automatic upload or import behavior is added in REPRO-01.
