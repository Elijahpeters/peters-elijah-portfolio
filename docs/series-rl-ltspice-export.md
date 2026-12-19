# Series RL LTspice ASC exporter — engineering handoff

## Scope

Series RL only, from the exact existing simulation-admitted canonical graph. The existing schematic integrity gate revalidates the active revision on export. After loading the exporter the handler rechecks that the same revision and selection epoch are still active. The exporter reconstructs the ASC file's geometry independently before returning any bytes. Other circuits, unvalidated drafts and superseded operations have no ASC download path.

No HTML, CSS, export menu, solver binary, profile, ngspice deck or circuit graph changes. The branch implements the backend/adapter. The approved Export menu has no ASC option; the real-browser harness adds a test-only button to the HTTP response to exercise the existing `data-export="asc"` contract. Adding a visitor-facing control is a separate decision for Claude and the CEO. Do not merge or deploy before independent acceptance.

## Installed symbol provenance

Coordinates and SpiceOrder were inspected in the actual stock library from [Analog Devices' Windows LTspice 24.1.9 installer](https://ltspice.analog.com/download/24.1.9/LTspice64.msi), SHA-256 `af93f7916fe70cdf7d99b4e4943ae67a0737c1f2286ad9900bc1de028a1e987f`. These are R0 offsets from each symbol's instance origin:

| Library name | Pin order, native offsets → graph roles | SHA-256 of installed definition |
|---|---|---|
| voltage | 1: + (0,16) → P; 2: − (0,96) → N | `940d0db25631013b23b4fcac00f5d55815616d853036fa1b810c47b7556f36c2` |
| ind | 1: A (16,16) → one; 2: B (16,96) → two | `9f8b83724e9b7147cef39529ec31da234ed0427d870bb3e5b42004afc23f63f2` |
| res | 1: A (16,16) → one; 2: B (16,96) → two | `228e75e841b1b239fbe8cea04c9ae86e84eac492faf88501fa21bbee88d7eb96` |
| built-in ground | one `FLAG x y 0`, at an explicit wire endpoint | not an ASY file |

Only symbol references (not vendor symbol files, artwork, executable or proprietary models) are distributed. The three devices are built-in primitives and need no external models. `Rser=0` explicitly prevents LTspice’s usual 1 mΩ inductor series default; see [Analog Devices’ LTspice getting-started guide](https://www.analog.com/media/en/simulation-models/spice-models/LTspiceGettingStartedGuide.pdf#page=22). The schematic has one ground, seven continuous explicit wire segments, no net labels, and no crossings. Independent geometry readback checks terminal contact, net partition, opens/shorts, body collisions, symbol identity, ordered roles, values, and the only permitted analysis directive. The output is ASCII with CRLF line endings.

Expected electrical net partition (LTspice may assign different internal net names):

| Canonical net | Terminals |
|---|---|
| SUPPLY | VRAIL.P, LSTORE.one |
| LOAD_FEED | LSTORE.two, RDAMP.one |
| 0 | VRAIL.N, RDAMP.two, REFZ.REF |

The qualified inputs are 6 V DC, 470 µH, and 39 Ω. Export uses the LTspice transient form `.tran 0 100u 0 0.10u uic` for 100 µs, maximum step 0.10 µs, and zero initial state. Output sampling is engine-specific; no LTspice sample-count match is claimed.

## Reproduce

From this branch at the reviewed candidate:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
node --test tests/ohmspire-ltspice-asc.test.mjs
# Python with Playwright; use an installed Chrome or Chromium.
CHROMIUM=/absolute/path/to/chrome ASC_DOWNLOAD=/tmp/Ohmspire-Series-RL.asc \
  python scripts/check-ohmspire-ltspice-export.py
```

A tracked reference schematic is at `tests/fixtures/series-rl.ltspice.asc`. Its lines are stored as LF for Git; the live exporter emits equivalent CRLF bytes. Use the downloaded file or the attached CRLF file when checking exact bytes.

## Native acceptance still pending

**NOT TESTED in LTspice:** stock Windows/Mac runtime was unavailable. Windows LTspice was obtained for stock library inspection; Wine 10 aborted at initialization before LTspice could run. A structural readback test is not an actual LTspice netlist or run.

In an installed LTspice desktop application, open the downloaded ASC and inspect the source polarity and wire anchors. Use **View → SPICE Netlist** (or the documented [batch netlist mode](https://www.analog.com/media/en/news-marketing-collateral/solutions-bulletins-brochures/ltspice-keyboard-shortcuts-ink-saver.pdf#page=2)). Save the generated .net file outside this repository, then run:

```sh
python scripts/check-ltspice-series-rl-netlist.py Ohmspire-Series-RL.net
```

Run the transient and inspect `I(LSTORE)` at 100 µs. For the ideal network, the analytical reference is `6/39 * (1 - exp(-39*100e-6/470e-6))` amperes. Record the LTspice version, waveform, exact measurement and any discrepancy before claiming compatibility. Do not prescribe a native solver sample count or claim independent acceptance from browser results.
