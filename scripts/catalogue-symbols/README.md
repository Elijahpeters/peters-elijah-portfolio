# Catalogue symbol batch

The legacy importer converts single-unit rectangular drawings with visible pins. Production eligibility requires a separate manufacturer pin map and a live catalogue match for the exact part. The six reviewed timer variants come from Ohmspire's stored Digi-Key files; the manufacturer evidence is in the build manifest. The files use Digi-Key's CC BY-SA 4.0 with the design exception in the Studio notices. This is schematic support, not simulation-model qualification.

Run `node scripts/catalogue-symbols/build-pilot.mjs --write` to regenerate the browser compiler bank, independent gate bank, and server allowlist. The importer maps reviewed source aliases such as VCC to the canonical VDD role, without changing the pin number or anchor.

`sample-legacy-audit.json` is a geometry-only check of an intentionally varied 47-file sample of the stored Digi-Key subset. The sample covers all seven files in the timer folder plus the lexicographically first, middle and last (deduplicated) keys from 14 other categories. It is not a statistically representative coverage estimate. Run `node scripts/catalogue-symbols/audit-legacy.mjs /path/to/retrieved/files` against a local export retaining its original key paths. An eight-candidate result means eight files fit the geometry importer, not eight approved parts. Six have the reviewed 555-family mapping. TPL5110DDCT and LM337T_NRND are candidates only; the timer family rule must not be applied to either of them.

The next importer should target modern KiCad symbols, the largest stored format. Extend the drawing representation by supported shape and pin capabilities, not by special-casing part numbers. Keep geometry import, manufacturer pin matching, and SPICE qualification separate.

## Catalogue-wide artwork candidate

The storage inventory at the time of this audit contained 13,114 symbol
source files: 10,597 KiCad, 808 SparkFun (KiCad format), 1,073 Digi-Key
(legacy KiCad), 429 LibrePCB and 207 Horizon. The 207 separate Horizon
unit maps are input data, not additional symbols. These are file counts,
not counts of distinct manufacturer parts.

The artwork renderer drew a 60-file sample fetched from the actual
bucket across the five sources. A separate sweep drew 10,585 matching
names from the locally installed KiCad libraries; this is a parser
compatibility test, not a scan of every stored file. The new lookup is
artwork-only: it does not add symbols to a circuit, route wires, or
unlock Simulate. A catalogue pin anchor is not proof of a package pinout.

The existing wired timer path remains limited to six reviewed MPNs. Its
test checks every physical pin-to-net assignment and asks the separate
integrity gate to reject missing wire geometry. The timer variants have
no approved models and stay outside ngspice. The simulator's existing five
fitted models run in its shipped ngspice 47 WASM, not as substitutes for
parts with unknown behavior. The bucket exposed one generic KiCad SPICE
file under `spice/` and no entries under `models/`; there is no matched
model collection at those paths.

Before rollout, review the sources and notices, run browser verification,
and keep the catalogue-wide acceptance criteria distinct: (1) draw from
the real asset, (2) wire and validate the actual pin map, (3) simulate
only when a compatible model and terminal mapping pass a bench check.
Mechanical, graphical and other non-electrical symbols have no
standalone electrical behavior to qualify.
