# Batch-01 experimental repeated AC runs
Not served by any public route. Extends the AC-01 isolated pilot, which is still under review. Each plotted result comes from a separately compiled, admitted schematic and an individually bound genuine ngspice AC deck. No arbitrary SPICE command loops, mutable solver carryover, or silent changes to the approved nominal circuit.

- Nested explicit parameter sweeps: one or two R/C/L axes, strictly ordered values encoded as integer nano-SI units, Cartesian product at most 24 runs. Existing AC domain limits apply. Nano-SI excludes some valid smaller values; no rounding accepted for nominal/end point quantities.
- Corner enumeration: all endpoint combinations of one or two independently specified tolerances, 1–200000 ppm, exact representable endpoint. Extremes describe only those sampled corners, not a guaranteed worst-case bound over arbitrary nonlinear or resonant response.
- Seeded Monte Carlo: 2–24 runs, explicit uint32 nonzero xorshift seed; uniform draw over up to 1001 indexed discrete points within each independent tolerance interval (integer floor between endpoints, explicitly part of policy), rejection sampling to avoid modulo bias. This is not a model of manufacturing distributions. Identical seed/spec yields identical values. No Gaussian, correlated tolerance or verified yield.
- One typed indexed AC gain observation; each plot contains original raw complex table, derived data and exact individual receipt. Summary min/max/mean/histogram are descriptive (5 buckets, last inclusive); NOT_TESTED for mandatory performance; no verified yield or measurement activation.
- Max 3000 aggregate frequency points. Entire immutable batch manifest binds base graph, analysis settings, run count, deterministic axis values, every child approval and deck identity. Re-derive every child from base spec before execution/acceptance; reject omitted/reordered/substituted child and receipt mutations.
- Browser integration must supply the *actual* integrity gate for base and every child, and trusted dedicated worker lifecycle with timeout and AbortSignal termination. Caller must bind actual user approval to exact displayed batch digest and supply a unique monotonic positive executionId for each attempted run; child receipt run IDs derive from it and independent acceptance requires the expected current executionId; currentRevision must return current admitted base revision, and edits invalidate it. Tests exercise callback lifecycle and actual WASM worker handlers in Node with an independent structural admission and digest surrogate, not real DOM/browser. No production export/activation; raw evidence JSON can be reviewed independently.
- Actual runner uses bounded separate calls to existing AC pilot. This deliberately avoids accepting arbitrary .control code from AI/user. Other analyses need typed per-mode result adapters before enabling repeated runs.

Reproduce:
```sh
mkdir -p /tmp/batch
BATCH_EVIDENCE_DIR=/tmp/batch node --test tests/ohmspire-batch-pilot.test.mjs
node --test tests/ohmspire-*.test.mjs
```

Post cross-review: use `createSession({bank,gate,currentRevision,run})` for application integration. The low-level `execute` accepts explicit identities for offline qualification only; the stateful session generates monotonic execution IDs, serializes active attempts, binds displayed approval and refuses retired receipts. Call `invalidate()` immediately on every relevant edit, even if the original values are restored; this aborts the active signal and clears approval/results. Worker callback must honor abort and terminate, and all gates must be actual Studio gates (not the test surrogate).
