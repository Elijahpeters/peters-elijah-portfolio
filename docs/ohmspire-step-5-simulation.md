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
  diode (.model DGEN D(IS=1e-9 N=1.8 RS=0.1)), not a manufacturer model.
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
