# Contributing

Start with Node 22.14+ and npm. Run **npm ci** and **npm run check**. Send a focused pull request with a reproducible command or a sanitized example. Keep inputs free of actual prices, private cable maps and customer information.

## Add hardware without UI changes

1. Add a GPU layout to data/gpus.json. Define GPUs per host or tray, density, NICs, physical cages, logical ports, ports per cage, rails and rackScale. Reference its key from a named template in data/presets.json.
2. Add switches to data/switches.json with protocol, slots, kind, vendor and logical port multiplicity per rate. A twin 800G switch uses two 800G ports per capable cage. Use CPO for integrated ends. The auto map controls CLI defaults.
3. Add optics to data/optics.json. Declare PMD lane count, active strands, connector, fiber, reach in meters, compatible rates and any exact part matches. Document measured conditions for watts. Include public vendor references with revision or publication dates and label assumptions.
4. Bump the hardware revision in data/switches.json when a calculation changes. Extend tests/community.test.ts with a positive case and an incompatible input. Only change core/reference.ts when the published comparison itself changes.
5. Update docs/methodology.md, run **npm run examples** and inspect the differences. Run **npm run check** again. Explain any change in the 11 reference counts or the example CSV.

Do not submit copied datasheets, photos, proprietary pinouts or vendor logos. Contributions are offered under the project MIT terms, subject to the existing third-party notices.
