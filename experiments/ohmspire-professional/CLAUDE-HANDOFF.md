# Ohmspire frontend handoff — 24 December 2026

**Read before implementing:** current portfolio baseline `3a30e2c2f2bbbafdaa3676bf818dab8fb87804f0`; exact tested engineering review commit `77e14c34d1e9c9c856b084e4583b611c1114a7b2`. The combined candidate passed 218/218 Ohmspire Node regression tests in serial. All additions are isolated experiments and tests, not live Studio capabilities. The production frontend, Worker, compiler, solver, routes and existing features are unchanged. Full build, native parity and fresh integrated browser qualification remain outstanding. See INTEGRATION-REVIEW.md, FEATURE-TRACEABILITY.csv, each experiment README, and CEO's evidence ZIP for raw results and original commits.

## Ownership and work order

Claude owns frontend implementation. Dot owns the engineering integration: one revision-bound graph/approval/deck/result/export interface and the actual solver execution. CTO independently reviews the source and qualification before release. Work in a separate branch; main triggers production deployment. Do not move pilot files into the public route or enable unsupported modes merely to make the UI appear complete. Preserve applicable governance, accepted ECE work, native model provenance, both disabled production measurement registries, and existing component work; no approval or capability broadening by implication.

### Phase 1 — Credibility and first-run UI (items 1–16)

Implement the founder/About page (Elijah Peters, B.Eng Electrical & Electronics Engineering, Olabisi Onabanjo University; factual motivation, no invented accolades); plain-language privacy (verify actual AI provider request content, storage, analytics and feedback routing before statements); limitations (models, simulation vs physical tests, thermal and PCB parasitics only where supported); real verified owner contact; dated evidence-based changelog; hero proposition and audience; preserve current noindex pending explicit owner decision (do not change silently). Make examples/netlist paste visible, provide describe → approve → simulate guidance, reveal advanced options progressively, provide a non-AI path. Remove animated count-up on technical numbers, repetitive Ask copy and unqualified permanent free promise; preserve genuine waveform motion. Every number and badge must have an exact run, deck, engine/settings, date, criterion and limit or disclose absence. Do not imply a reference example validates a user's circuit.

### Phase 2 — Analysis surfaces (items 17–25)

Build UI against clearly marked deterministic fixtures from the pilot interfaces first. Analysis picker and typed controls; dec/oct/lin frequency with explicit excitation separate from source DC; signed nested DC axes, temperature, batch count and tolerances; bifurcated Bode magnitude dB and phase, log axis, cursor, sampled -3 dB marker only if bracketed; gain/phase margin only if qualified/applicable; DC curve families with units and tagged local slope; sortable windowless OP table grouped by device, display only fields actually supported, no invented gm/gds/region; measurement panel with explicit units/definitions/limits and verdicts; Monte Carlo histogram and run count with sampled percentiles/yield only for actually measured, qualified specifications, otherwise NOT TESTED; overlay independent versioned runs; PNG/SVG chart export, retaining source provenance. Distinguish actual data from fixtures, and do not expose fixture values in live results.

Pilot source mappings: ohmspire-ac/ac-profile.js, ac-session.js, ac-worker.js and ac-derived.js; ohmspire-op-dc/dc-profile.js, dc-session.js and dc-worker.js; ohmspire-analysis-extra/extra-*; ohmspire-batch/batch.js; ohmspire-metrics/metrics.mjs and ac-metrics.mjs. These are bounded experiment interfaces, not frozen public API. Coordinate one tagged result envelope with Dot; do not create competing simulation pathways.

### Phase 3 — Schematic and interaction (items 26–32)

Show exact generated netlist inline and export bytes, with per-run provenance; never show unrelated example deck. Mark idealized model elements, allow selecting a device and trace with linked highlight, signed current directions and magnitudes at a cursor only from verified mapped signals on the correct time grid. Use one engineering notation/significant-figures policy (full precision internals), colour-blind-safe legend and keyboard/accessibility tests, screen-reader summaries and responsive controls. A missing signal is not zero.

### Phase 4 — Teaching surfaces (items 33–37)

Guided examples with independently calculated expected results and limits; annotations for observed quantities with correct labels and uncertainty; reproducible case library of original/corrected examples; lab report export including graph, exact netlist, raw/derived results, run identity, assumptions, model and solver provenance, and scope limitations; opt-in privacy-safe permalink only after approved sharing/storage design. Restore imported/shared projects as drafts requiring fresh admission/approval, never trust imported PASS.

### Phase 5 — Resilience and polish (items 38–41)

Local versioned draft persistence with safe restoration and no private automatic sharing; progress based on actual execution stages and cancellation that terminates Worker work and rejects late results; plain-language diagnostic mapping with next step; loading, empty, error, unsupported, stale and degraded states for every panel. Edits invalidate approval, results and exports immediately even if restored to a prior value. No fabricated estimates or percentages.

## First vertical slice for joint acceptance

Prioritize exact netlist/provenance, then genuine DC OP, AC Bode and nested DC sweep, before any other advanced surface. RC control: ideal AC excitation 1 V, series R=1 kΩ, C=100 nF to ground. Analytical cutoff 1591.55 Hz, -3.0103 dB and -45° at cutoff. Change C to 220 nF; former result and export are stale until fresh approval/run; new analytical cutoff 723.43 Hz. Check actual compiled deck, source mapping, geometry integrity, solver output, plotting, stale/cancel behavior and exported bytes. Additional unfamiliar independent controls are required; this is a reference fixture, not completed browser evidence.

Release gate: reconcile actual latest main and accepted ECE history, implement shared engineering API, execute full regression/build and actual desktop/mobile hosted workflows, independently verify numerical outputs and raw deck hashes, and receive CTO and CEO release authorization. No production deployment or qualified-performance claim from this handoff.
