# Curated subcircuit pilot — independent review required (HOLD)

This isolated engineering experiment is not loaded by any product route. It
implements only original ideal linear resistor teaching fixtures, not licensed
vendor model admission, device family qualification or catalogue activation.
Real manufacturer-model selection, arbitrary B/E/F/G/H/S/W/X admission,
external .include/.lib, model parameters, nested subcircuits, new symbols,
AC/transient/sweep execution or a production measurement registry are outside
this candidate. Preserve CTO's separate component work and M6 hold.

## Interface and invariants

- `catalogue()` yields copies of two original synthetic definitions. Their
  provenance states experiment-only, not manufacturer MPNs or physical
  ratings. SHA-256 hashes bind exact definition bytes and normalized model
  record (including port order and descriptive metadata). The second model's
  SPICE formal port list deliberately differs from the first.
- `makePlan(graph)`: strict typed graph with one grounded 100–12000 mV source,
  1–4 known X instances, at most 4 explicit 100–20000 Ω resistors, 3–10 total
  nodes, no disconnected ground-sharing islands, exact model ID + record
  digest, no missing/same-net ordered pins and grounded REF. Canonical ordered
  refs, stable JSON, exact aliases, emitted primitive expansion and X pin order
  bound into a manifest, including source identity, whole graph identity,
  registry/model identity, solver/analysis policy, expected output columns and
  exact deck bytes. All SPICE is emitted by code, no untrusted SPICE/path
  interpolation. No arbitrary source expressions, user-defined .subckt or
  model parameters. Same graph ordering yields the same hash. No partial
  execution on unsupported data.
- `verifyPlan(plan, approvedDigest)`: reconstructs the entire manifest,
  graph and deck, requires unchanged independently held approval digest.
  This is integrity binding, not cryptographic authentication against a
  hostile process that controls the runtime and user's approved digest.
- `solveApproved` in Node harness verifies the unmodified shipped WASM hash
  and ngspice-47 version, constructs a fresh instance, executes real .op,
  checks log and raw table shape, verifies finite values, independently solves
  resistor nodal equations and checks signed current. The response labels
  descriptive only, performance NOT_TESTED. An actual browser worker,
  termination/time/memory policy, genuine user approval, exact revision
  binding to the actual DOM Schematic Integrity Gate, model registry
  activation, model rights and artifact export qualification remain future
  separate steps; no such completion is claimed here.
- `verifyResult`: recomputes from the exact current approved graph and raw
  sample bytes, rejects forged/stale or changed output. A receipt is not
  evidence by itself; actual solver trace/log and independent reference are
  essential.
- A secondary test expands two model graphs into existing resistor symbols
  via the real existing automatic-layout/compiler and independent
  structural graph admission. It is not a new hierarchical symbol, not a
  manufacturer symbol, not browser/DOM geometric integrity verification and
  not an integrated graph revision gate. The model graph is the underlying
  source of truth for the pilot expansion; before any integration, bind
  the exact expanded SVG and graph to the approved X manifest and test the
  independent actual gate. Better long-term: accurate verified hierarchical
  symbol + pin and package mappings; no invented glyphs.

## Reproduction

From the exact local candidate, rooted in a2736f9:
```sh
mkdir -p /tmp/model-pilot-evidence
MODEL_EVIDENCE_DIR=/tmp/model-pilot-evidence node --test tests/ohmspire-curated-model-pilot.test.mjs
python3 experiments/ohmspire-curated-model/verify-evidence.py /tmp/model-pilot-evidence
node --test tests/ohmspire-*.test.mjs
node experiments/ohmspire-curated-model/audit-importer.mjs
# Proposed importer change: apply ONLY to disposable source copy, never product.
base=public/ohmspire/assets/engine/netlist-input.js
tmp=$(mktemp -d); cp "$base" "$tmp/baseline.js"; cp "$base" "$tmp/candidate.js"
git apply --check experiments/ohmspire-curated-model/importer-proposed.patch
patch "$tmp/candidate.js" experiments/ohmspire-curated-model/importer-proposed.patch
node experiments/ohmspire-curated-model/check-importer-proposal.mjs "$tmp/baseline.js" "$tmp/candidate.js"
```
The exact-rational Python verifier parses model definition records and X lines
from each actual emitted deck, checks their correspondence to source graph and
independently evaluates complete resistor network currents and voltages.
It is a second implementation method, not an independent reviewer.

## Critical importer audit — existing product defect (separate review)

On the baseline, an unsupported first device in titleless pasted input is
silently consumed as an implicit title, e.g.:
```spice
X1 IN OUT UNKNOWN
V1 IN 0 DC 1
R1 IN OUT 1k
R2 OUT 0 1k
.end
```
Actual parse returns a V, two R and GND, title "X1 IN OUT UNKNOWN", and empty
notes. A real title preceding the same X line causes refusal; B/E/F/G/H/S
also reproduce. This is unacceptable silent omission of a circuit device.
The review-only patch is **not** applied to the real importer. It proposes a
narrow fail-closed first-line ambiguity check covering B/E/F/G/H/S/W/X,
including numbered malformed refs and plausible unnumbered devices. Require
explicit .title for ambiguous title-like text and preserve benign titles and
titleless supported lines. Some ambiguous ordinary titles intentionally
require .title, rather than silently losing an actual device. This does not
claim complete SPICE grammar or detect all malformed unnumbered or additional
unsupported SPICE letters. Existing netlist auto-detection, directive
semantics, omitted analyses and model substitutions need independent review.
Before adopting the patch, exercise real Studio paste, canonical admission,
approval, simulation and export, plus malformed directives and all known
device-like first lines; evaluate any title usability regression. No
production edits or deployment for this experiment.
