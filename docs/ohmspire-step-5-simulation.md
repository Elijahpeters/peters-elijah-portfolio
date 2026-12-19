# Step 5 — bounded graph-based simulation

Admission requires an independently checked schematic revision, then supported
components, electrical topology, units/ranges and a trusted analysis/model
contract. The Worker repeats admission and deck hashing; it never accepts a
deck string or SPICE commands from the user. Circuit IDs and titles do not
select an analysis. Net names and references are bounded SPICE-safe tokens.
Unsupported drawings remain schematic-only. Production layout, compiler,
integrity gate, WASM, homepage, routes and CSS are out of scope.

* Series RL: preserve the original 6 V, 470 µH, 39 Ω ideal model, exact reference
  deck, 1,011 samples and 153.808 mA at 100 µs; names are not admission criteria.
* Bridge: exactly a differential AC source, four silicon diodes wired as a
  full-wave bridge, a parallel reservoir capacitor and load, and one reference
  on output return. Supported values: 8–10 V RMS, 80–120 µF, 0.8–1.2 kΩ.
  Use an assumed 50 Hz ideal sine source and a generic mathematical silicon
  diode (.model DGEN D(IS=1e-9 N=1.8 RS=0.1 CJO=20p)), not a manufacturer model.
  The junction-capacitance assumption and Gear integration are explicit: the
  original static-only model aborted with a timestep error on the floating AC
  pair. No hidden shunt, wire, or extra graph component was added.
  Use zero initial capacitor voltage, 0.1 ms max step, 100 ms duration, and
  measure voltage across the same validated load terminals. Voltage is
  illustrative simulation output, not hardware qualification or design PASS.
  Report the model/frequency assumption with the result.

Before accepting: test native and WASM ngspice 47 on the exact bridge graph
and the range corners; equal sample count, pointwise time ≤1 ns and voltage
≤10 µV, endpoint 100 ms ±1 ns. Check positive output (6–15 V in the final
20 ms) with two peaks separated by 9–11 ms to rule out a half-wave result.
Reject topology and polarity changes, unsupported values, model substitutions
and unsafe tokens. Test a renamed/reordered valid graph, including a changed
in-range value. Browser: approval and independent check before Simulate,
real bridge waveform/units and all seven exported provenance fields, rejection
of a tampered schematic, clearing on new input, Series RL unchanged, and
unsupported circuit still drawing-only. No physical-device claim without one.


## Reproduce

- `npm ci --no-audit --no-fund && npm test` (Node 22.13+).
- Concatenate both exact shipped `ngspice-47.tar.gz.part*` files in
  `public/ohmspire/assets/engine/build-source/`. Verify SHA-256
  `894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f`.
  Unpack and build the native executable with
  `./configure --without-x --with-readline=no --with-fftw3=no --disable-openmp --disable-debug --disable-osdi --disable-klu --disable-xspice CFLAGS="-O2 -DOPT_ENH_RSHUNT=108"`
  then `make -j8`. Run
  `NGSPICE_47=/absolute/path/to/src/ngspice node --test tests/ohmspire-engine-reference.test.mjs`.
- Desktop Chromium, with Python Playwright and a working installed browser:
  `CHROMIUM=/absolute/path/to/chromium python scripts/check-ohmspire-chat.py`.
  Manual equivalent: open Studio, type **bridge rectifier**, press Send,
  approve the proposal, then click Simulate after the schematic check. Inspect
  the downloaded JSON; submit a new prompt and confirm the old result is gone.

## Scope correction — shared graph-to-deck admission

The sample names above are not the product capability boundary. Retain the two
reference decks, then use a shared typed component translator for new graphs.
Recheck schematic geometry before sending the graph to the worker; independently
reconstruct the deck and digest in the worker. No raw SPICE, model text, commands,
paths or waveform expressions from inputs. Stay within the current deadline and
waveform budget. Only bounded single-domain transient analyses are admitted.

Acceptance fixed before implementation:

* The amplifier, Schmitt oscillator, P-channel buck, motor driver, AND gate,
  bridge and RL all draw after approval and run only after geometry verification.
  Keep the existing sample results byte-for-byte. No layout or symbol changes.
* Independently exercise new passive topologies not named in chat, changed
  values and relabeled graphs. Reject unknown parts, invalid units, floating
  islands, dangling nets, malformed sources, conflicting ideal sources and
  out-of-budget analyses rather than silently substituting an example.
* Functional checks: amplifier produces an inverted, amplified AC output;
  oscillator traverses both thresholds repeatedly; buck produces a positive
  average below its supply; motor draws forward current when driven and decays
  with flyback; AND output follows all four input combinations. Simple RC and
  divider results are also checked against closed-form values.
* Compare native and WASM ngspice 47 for every admitted representative graph.
  Same sample count and sample times within 1 ns, amplitudes within 10 µV or
  10 µA. A timing or model difference is not hardware qualification.
* Unspecified stimuli and generic/functional model assumptions must be shown
  before simulation and bound to its exported provenance. Functional IC models
  approximate logic, not branded-device timing, power or full datasheet
  behavior. Generic motor, BJT, MOSFET and diode models are illustrative, not
  fitted to manufacturer parts. No use of an ideal switch to represent a MOSFET.
