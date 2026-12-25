# Professional analysis upgrade — integration review gate

**Disposition: HOLD.** Local engineering experiments and actual bounded solver
evidence only. No new public feature, production deployment, release
qualification or ECE milestone closure. Owner requested the 37 capabilities;
current private governance still registers A04.10b and requires an informed
architecture/stage amendment and independent technical review before product
integration (A04.11 and subsequent stages). Do not mistake an experiment for
authorized stage progression. Existing accepted ECE M1–M5, Stage D, M6 HOLD,
BOOK-REG-01, frozen benchmark and production-empty measurement registries remain
unchanged. No work is tuned against the frozen benchmark.

## Architecture: one electrical source of truth, one approval, typed plots

The bounded pilots intentionally have independent local entry points for review.
Do not ship them as competing arbitrary-SPICE interfaces or paste all their
registries into the application. Consolidate into the existing graph-first
pipeline using an independently reviewed common versioned analysis contract:

1. User request and ordered conversation → immutable typed requirements contract
   and review of every mandatory requirement; source provenance, explicit
   assumptions/delegated parameters, analysis mode, expected observations and
   limits. A subsequent instruction supersedes explicitly, never erases prior
   mandatory constraints. Keep existing ECE corrective evidence; the current
   public portfolio tree and ECE candidate are different histories. Reconcile
   before integration; do not assume the public tree contains the ECE.
2. Candidate graph → independent contract validation → existing verified model
   registry → deterministic compiler → **actual** geometry/netlist integrity
   gate. Approved graph is authoritative for every mode, model and terminal.
   Run a conservative mode-specific preflight; unsupported modes/parts should
   produce an explicit reason, not a different analysis or generic model.
3. Plan typed `tran|op|ac|dc|four|noise|pz|tf|sens` analyses. Temperature is a
   setting/typed sweep axis, not a substitute for analysis mode. Each plan
   specifies resource budgets, exact approved values, units, model/pin
   directions, input/output observation identities, solver settings, sampling
   plan, explicit assumptions and any requested targets. Validate every field
   even when the provider says it is valid. No free-form .control commands.
4. Freeze approval manifest over immutable requirement digest/revision, graph,
   admitted geometry, analysis, observation plan, model/version hashes, main
   and every observation-only probe deck hash, engine/compiler and numeric
   policy identities. **One actual user approval** binds the exact shown plan.
   Any edit (including edit→restore), mode/target/model/default change, or
   supersession invalidates prior approval and all output. Re-run with monotonic
   run identity and cancellation; no stale receipt or sample reuse as a fresh
   run. No silent downgrade of explicitly requested .op/.ac/.dc etc.
5. Execute exact regenerated deck bytes in dedicated fresh solver Worker.
   Independently verify every deck and result, output column identities,
   analysis mode, solver status/convergence, observation completeness, finite
   scalar/complex values, grid identity and physical checks. Never accept only
   on completion timestamp. Detect missing or altered secondary probes.
   Progress states are actual phases, not invented percentages. Budget all
   repeated runs and aggregate sample/signal/byte counts. Worker timeout/abort
   must terminate and reject late results.
6. Use a common tagged result envelope containing plan digest, run ID, current
   revision, solver version/config, exact deck + raw artifact hashes, observed
   plots, diagnostics and evidence status. Plot variants: windowless scalar
   operating point, scalar transfer/sensitivity, ordered complex frequency
   data, signed nested sweep axes, observed time series and Fourier harmonic
   rows, pole/zero list, noise density, batch collection of independently
   approved child plots. A plot never masquerades as a time trace. Separately
   sampled probe grids remain separate. Full precision stored; decimation
   strictly display-only. Do not infer general group delay, cutoff, periodic
   stability, THD or hardware accuracy from sampled interpolation.
7. Performance verification uses authoritative local qualified measurement
   registry and defensible uncertainty only. No qualified registry means
   UNSUPPORTED or NOT TESTED, never engineering PASS. If enabled in a future
   authorized domain, mandatory IDs/units/direction/tolerances must match
   exactly, and uncertainty interval contained/disjoint/overlap determines
   PASS/FAIL/NOT TESTED; missing target cannot disappear. Descriptive values
   and structural integrity are distinct from engineering performance.
8. Netlist transparency as exact compiled .cir and source/observation mapping;
   raw wrdata, evidence bundle and optional native raw format only if qualified.
   Share only explicitly selected evidence via opt-in; no default public
   circuit storage or private-data leakage. A link is never an authorization
   token. On import, restore into a new draft and re-admit/reapprove; never
   trust an imported PASS, arbitrary attached executable netlist or hash alone.
   Hashes protect consistency, not authenticity. A trusted retained pin or
   signed identity and fresh replay distinguish coherent forged substitutions.
   Deterministic replay is same approved graph/settings/models/compiler, **not**
   guarantee that independent LLM calls for the same sentence yield same graph.

## Integration sequence (requires CTO independent review and CEO authorization)

A. Trust foundation: correct first-line netlist omission prospectively tested
   in curated-model pilot; fix exact parser and verify all unsupported syntax
   and units/timing are not silently dropped. Integrate REPRO-01 with actual
   Studio gate and exact main/probe workers; add build-connected regression
   policy and permanent evidence. Preserve prior ECE gate and existing
   simulations. Do not modify frontend design or live site yet.

B. First professional features: .op, .ac, .dc with typed contract and scalar/
   complex/nested views. Integrate only bounded, independently admitted domains;
   extend actual device-bias metadata and true manufacturer/part port mapping
   individually. A resistor's power is not a MOSFET operating-region result.
   Claude to wire approved controls, bias table, Bode chart, nested curves,
   native export button and accurate badges into **existing** Studio. No new
   permanent route and no other frontend design implementer.

C. Extend typed analysis registry one verified mode at a time. Positive,
   negative, boundary, mutation and exact raw replay tests on each. Retain
   mode-specific numerical domain restrictions. Coordinate group-delay UI:
   AC-02 estimates at knots using neighboring slopes; METRIC-01 uses interval
   estimates; do not expose two unlabeled versions as the same measure. Select
   and qualify one definition or distinguish explicitly. Neither qualifies
   mandatory performance. Add temperature behavior only for qualified models.

D. Multi-plot/parameter sweeps, Monte Carlo and corner collections. Extend
   BATCH-01 beyond narrow AC passive mode only via reviewed typed adapters.
   Statistical distributions, correlations, weighted yield and worst-case
   extrema require separate definitions and evidence; never turn sampled min/
   max into proof of global optimum. Every variation re-admitted; one explicit
   batch approval, internally monotonic session identity, actual Worker cancel.

E. Curated model provenance/subcircuit admission (coordinate existing CTO
   component work). Do not add arbitrary .include/.lib, user-executable
   expressions or a new unlicensed model source. Record explicit rights,
   version and original source; independently verify symbol, ordered pins,
   model scope and numeric behavior. Approved control-source/switch types
   require actual Studio symbol/geometry/port review. Do not conflate generic
   teaching subcircuits or fitted models with exact manufacturer devices.

F. Typed measurement integration and uncertainty qualification. Current
   METRIC-01 primitive evidence is descriptive; certified measurement domain
   work remains separate under Stage D/D7 and prior M5 expectations. Actual
   sampling/anti-alias/event regularity, solver uncertainty, direction, power
   loss, target completeness and numerical stability required. Actual hardware
   qualification is separate. No production registry enablement without formal
   review.

G. Scale incrementally: 50 parts first, then 100/200/500, after unified
   resource policy, actual layout, geometry, graph admission, editing,
   mobile/desktop memory, probe selection, timeout/cancel and export checks.
   Scale-01 proves solver feasibility for original passive workloads, **not**
   product-scale readiness. No cap increase from the isolated test alone.

## Cross-cutting acceptance gates

- Reconstruct exact source and all raw evidence from the supplied bundles;
  inspect original and corrected mutation logs, compare existing graph,
  compiler, gate, solver and provider assets against baseline.
- Independently reproduce all golden references and deliberately corrupt
  requirement values, analysis mode, pin direction, topology, model identity,
  deck/hash, grids, source/observation mapping, batch ordering, approval, stale
  receipts and exported evidence. Test valid unfamiliar positive controls.
- Actual native/WASM parity where available; actual browser/Studio proposal to
  approval, real geometry gate, simulation, control edits/reapproval, invalid
  proposals, charts/scalars, cancellation, export, import and viewport
  workflows. Test supported modes and refusals in normal UI (Claude).
- Existing full portfolio build/test and exact Ohmspire suite pass; no timeouts
  suppressed or tolerance weakened to make pass. Triggered CI on an explicitly
  approved review branch and release policy; no unreviewed push to main.
- No public release until independent technical acceptance, owner acceptance,
  exact version/rollback, protected preview workflow, resource evidence and
  release authorization. No fees, provider calls or hidden benchmark access
  during these experiments.

Electronically signed: Dot | Lead Systems Engineering | 2026-12-24 (Africa/Lagos).
