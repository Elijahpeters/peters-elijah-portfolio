# Additional ngspice analyses — isolated pilot, HOLD

Private local experiment outside public application; no production, frontend, provider, AC pilot, transient or registry change. Existing schematic graph admission, real geometry gate interface and deterministic approval identity retained. No arbitrary SPICE or invented models.

## Narrow executable domain

Exactly one grounded ideal source, exactly two 1–20 kΩ resistors connected input-to-output and output-to-ground, one reference ground, optional 1 nF–1 µF shunt C. Explicit source polarity and named input/output. No additional parameters or modelPart. DC source 1–12 V. Explicit temperature −40..125 °C. This is a narrow electrical eligibility domain, not a circuit-specific natural-language patch.

| Mode | Actual ngspice command | Output and limitation |
|---|---|---|
| tf | tf v(nout) vsrc | DC gain V/V, input/output Ω, ideal linear divider only. |
| sens | sens v(nout) | Signed output V per Ω for each resistor and V/V source derivative; no general nonlinear or AC sensitivity. |
| noise | noise v(nout) vsrc dec | Actual output and input-referred voltage density V/√Hz, whole decades 10 Hz–1 MHz, 5–20 points/decade. Ideal resistor thermal noise and optional shunt C only; no integrated noise or vendor noise. |
| pz | pz nin 0 nout 0 vol pz | Actual first-order pole in rad/s and no finite zeros (checked actual inventory); requires shunt C. |
| four | tran then fourier | Native harmonic table DC, fundamental, harmonics 2–9 and THD%; full trace. Purely resistive circuit, explicit zero-offset sine 0.1–12 V peak, 100–10000 Hz, 4 periods at ≤T/1000 maximum step, last period Fourier. Phase null for negligible harmonics. THD is bounded harmonic index 0–9, not arbitrary bandwidth; no general waveform or alias qualification. |
| temperature | .temp, op | Input/output V, signed current entering source positive pin; ideal R is temperature invariant. Noise mode independently demonstrates true thermal noise variation. No vendor temperature model, self-heating, tempco or sweep orchestration. |

All results DESCRIPTIVE_ONLY and mandatory performance NOT_TESTED. Closed-form crosschecks are fixture tolerances, not a mathematical general uncertainty bound. No universal device support or physics validation.

## Exact deck/results and integration

extra-profile.js admits canonical graph against independent symbol bank, validates typed analysis, creates deterministic aliases, compiles and binds exact deck, graph/symbol policy/revision/compiler/numeric policy/solver digests and observation IDs. extra-worker.js validates original shipped ngspice47 WASM SHA, reconstructs plan and exact approval before actual execution; finite output, rows, columns, temperature, grid, log, pole inventory and analytical references checked. Output/log bounded, no unsupported solver fallback. Each mode has independent closed-form reference in JS; separate Python verifier uses actual raw data and original graph without importing JS. Both implementer-controlled, not independent human/CTO qualification. extra-session.js requires current row and supplied geometry gate before proposal, approval, begin, receipt and export; invalidates on changes, terminates worker on cancellation/timeout (≤10 s); re-verifies exact current plan before exporting .cir or JSON containing request, deck, raw results/log and hashes. Tests use structural-only gate surrogate, not actual DOM. Hash consistency is not proof of authenticity against hostile same-origin code.

After independent CTO review and CEO approval Claude can integrate with existing UI, never a second route. Copy three experimental JS files to approved scoped worker asset directory; use real DOM schematic gate and current admitted row. Show all parameters/limitations in proposal, obtain genuine user approval, call createOhmspireExtraSession({gate,current,bank:reviewPolicy.symbols}), propose, approve, run using dedicated same-origin worker. Invalidate every edit. Render verified mode-specific data, not time chart fields. Export current .cir or JSON only. Preserve empty production measurement registries and M6 HOLD. Request parser must explicitly refuse unsupported modes instead of silently converting to transient. Independent native/WASM and actual browser, real gate, build and regression verification mandatory before release. No claimed browser integration or native parity here.

## Reproduce

From repository root: mkdir -p /tmp/extra-analysis-evidence

EXTRA_EVIDENCE_DIR=/tmp/extra-analysis-evidence node --test tests/ohmspire-extra-analysis.test.mjs

python3 experiments/ohmspire-analysis-extra/verify-evidence.py /tmp/extra-analysis-evidence

node --test tests/ohmspire-*.test.mjs

Probe scripts in evidence show original raw WASM feasibility, not product qualification. No push/merge/deploy, expenditure, provider calls or frozen M6 access.
