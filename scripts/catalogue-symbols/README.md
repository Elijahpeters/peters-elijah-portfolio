# Catalogue symbol batch

The legacy importer converts single-unit rectangular drawings with visible pins. Production eligibility requires a separate manufacturer pin map and a live catalogue match for the exact part. The six reviewed timer variants come from Ohmspire's stored Digi-Key files; the manufacturer evidence is in the build manifest. The files use Digi-Key's CC BY-SA 4.0 with the design exception in the Studio notices. This is schematic support, not simulation-model qualification.

Run `node scripts/catalogue-symbols/build-pilot.mjs --write` to regenerate the browser compiler bank, independent gate bank, and server allowlist. The importer maps reviewed source aliases such as VCC to the canonical VDD role, without changing the pin number or anchor.

`sample-legacy-audit.json` is a geometry-only check of an intentionally varied 47-file sample of the stored Digi-Key subset. The sample covers all seven files in the timer folder plus the lexicographically first, middle and last (deduplicated) keys from 14 other categories. It is not a statistically representative coverage estimate. Run `node scripts/catalogue-symbols/audit-legacy.mjs /path/to/retrieved/files` against a local export retaining its original key paths. An eight-candidate result means eight files fit the geometry importer, not eight approved parts. Six have the reviewed 555-family mapping. TPL5110DDCT and LM337T_NRND are candidates only; the timer family rule must not be applied to either of them.

The next importer should target modern KiCad symbols, the largest stored format. Extend the drawing representation by supported shape and pin capabilities, not by special-casing part numbers. Keep geometry import, manufacturer pin matching, and SPICE qualification separate.
