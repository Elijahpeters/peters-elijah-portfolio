# OP/DC-01 — isolated operating point and DC sweeps

Research experiment only; **HOLD for CTO independent review**, not a product
capability, not A04.11 progression, not M6 qualification. The private roadmap
currently names A04.10b as active. Reconcile this research package with the
authoritative task register before any integration. No frozen M6 material used.

## Bounded domain

* Graph-first revision from the existing canonical schematic admission/compiler.
  Exactly one ground, 1–4 independent ideal constant voltage sources, each
  connected to ground at either terminal, one source per driven node. 1–10
  ideal 100 Ω–100 kΩ resistors, one to eight nonground nodes. Configured source
  magnitude 0–24 V; signed terminal polarity is preserved. All unknown voltage
  nodes require a resistive DC path to ground or a driven node. No local
  shorts, floating sources, ideal source conflicts, unknown parameters,
  model/part substitutions, raw commands, arbitrary subcircuits, hidden
  shunts or nonlinear/transient components. No hidden change to source values.
* OP: genuine ngspice `op` command, not the last transient sample. One scalar
  point; exact scale zero set separately as `op_point` (not a time or voltage).
* DC: genuine ngspice native `dc` command in compiler-generated control block.
  First sweep axis is inner (fast), second is outer (slow); each 2–101 points,
  at most 401 total. Integer tick axes: voltage mV −24000..24000 inclusive;
  resistance Ω 100..100000 inclusive; temperature °C −40..85 inclusive.
  Ascending exact end-inclusive grid; explicit units, integer step and component
  role required. Temperature axis inner-only because an outer thermal setting
  cannot be independently observed from constant zero-TC ideal parts. The
  ideal resistor is expressly zero TC1/TC2: **temperature sweep demonstrates
  solver axis behavior only, not actual component thermal characterization**.
  Nested source-source, source-resistor, resistor-source, resistor-resistor and
  temperature-source/resistor permitted subject to all bounds and validation.
  Duplicate component axes rejected.
* Explicit base temperature and `tnom=27 reltol=1e-6 abstol=1e-12 vntol=1e-9`
  in deck. Verify actual engine binary, ngspice version, solver row count and
  logged initial/nominal temperature. Reject errors/convergence fallback.
* Observe every nonground node voltage, signed branch current (P→N for source,
  one→two for resistor) and actual solver effective resistance for each resistor
  at each point. Device table derives terminal voltage and signed absorbed
  power P=V×I (negative means supplied). Ground is exactly 0 V by definition.
  No semiconductors: `gm`, `gds`, `vth`, `vdsat`, operating region or device
  temperature dependence remain unsupported. No generic transistor substituted.
* Full native scale must match each inner coordinate. Outer source settings are
  checked against both signed terminal potentials; outer resistor settings are
  checked against solver effective-resistance vectors. Independently solve
  linear nodal equations on original graph and expected axis values, check
  signed branch currents, KCL at every node including ground, and power
  balance. Comparison thresholds are controls, not mathematical universal error
  bounds. Independent Python Fraction reference checks all captured raw tables,
  per-device values and exported columns (separately implemented algorithm,
  not independent reviewer). Every outcome is `DESCRIPTIVE_ONLY` /
  `NOT_TESTED`, never a qualified mandatory-performance PASS.

## API for later integration

No changes to any existing public asset, ECE registry, provider, compiler or
fixture. This isolated adaptation follows AC-01's interface. Only after
independent review and integration scope approval, provide the three scripts
alongside the existing verified engine resources. No browser UI coded.

`globalThis.ohmspireDC.plan({svg,project},analysis,reviewPolicy.symbols)`
returns the deterministic deck and digest-bound approval; never accept raw
deck text from a user/provider. Example analyses:

```js
{ mode:'op', temperatureC:27 }
{ mode:'dc', temperatureC:27, axes:[
  {kind:'voltage',ref:'VSun',unit:'mV',start:-1000,stop:1000,step:500},
  {kind:'resistance',ref:'RLoad',unit:'ohm',start:1000,stop:3000,step:1000}
] }
```

Use `createOhmspireDcSession({gate,current,bank})` with the real independent
schematic geometry/deck integrity gate as `gate`, a function returning the
currently admitted schematic row as `current`, and the established verified
symbol policy as `bank`. Call `propose(analysis)`; present every explicit
setting, axes, interpretation, model and exact deck to user. Invoke
`approve(shown.approval)` only on actual approval interaction, then
`run(() => new Worker(<same-origin dc-worker URL>))`. Session performs gate
verification before proposal, approval, run, receipt and export, checking
revision and actual candidate bytes even if object mutates in place. It
limits dedicated worker lifetime to 10 s, terminates on timeout/cancel/finish,
invalidates earlier measurements and refuses stale results. Call
`invalidate()` immediately on any edit, changed analysis or revoked approval.
Display `result.data` as a distinct DC table or sweep family, not a
transient waveform. Preserve full precision internally. `exportResult`
supports `'json'`, `'csv'` and exact `'cir'` (not fake equivalent).
CSV observation names separate sweep coordinates, node voltages and device
voltages/currents/effective resistance to prevent ambiguous duplicate columns.

Approval binds graph, schematic revision, symbol policy, analysis, device and
observation identity including signed terminal directions, exact compiled
deck, engine version/hash and explicitly versioned numerical policy. Worker
rebuilds the plan from independent structural admission; result acceptance
recomputes digest, complete grid, electrical references and derived values.
This is consistency protection in an isolated client, **not cryptographic
attestation of a solver execution by a malicious client**. Actual worker
execution and geometric gate must be independently verified in browser.

## Run

Node 22. Use actual shipped binary, no installation necessary.

```sh
mkdir -p /tmp/ohmspire-dc-evidence
DC_EVIDENCE_DIR=/tmp/ohmspire-dc-evidence node --test tests/ohmspire-op-dc-pilot.test.mjs
python experiments/ohmspire-op-dc/verify-evidence.py /tmp/ohmspire-dc-evidence
node --test tests/ohmspire-*.test.mjs
```

The harness uses existing graph compiler, graph-admission code, real
ngspice47 WASM through a Node VM worker emulation, and explicitly simulated
worker lifecycle. The schematic gate in session tests is a structured
admission + digest surrogate; **actual browser SVG independent geometric
integrity gate and end-to-end Studio approval/export remain NOT TESTED**.
Native ngspice parity, semiconductor model validation and performance
uncertainty qualification remain outstanding. Do not display a production
capability badge or enable a measurement registry based on this pilot.
