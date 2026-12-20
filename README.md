# OpenFabric · GPU Fabric Planner

**How many transceivers do you need for your B300 GPUs?** In the dual-plane design below, **8,192** go into the racks and **8,603** go on the purchase order. OpenFabric shows where each module goes and how many spares to buy.

[![Open the IDCmesh GPU calculator](docs/demo.svg)](https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator)

Free to use · No sign-up · Runs in your browser · [CLI & API](#run-locally) · [Formulas & sources](docs/methodology.md)

[![Open the 2,048-GPU DGX B300 reference design in the IDCmesh calculator. 256 nodes connect to 64 leaf and 32 spine switches.](docs/b300-reference.svg)](https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator#rules=2.0.0&preset=DGX+B300+Spectrum-X&quantity=2048&spare=5)

## Where do the extra 411 modules come from?

The 256 hosts expose 4,096 logical 400G links. The leaf switches add another 4,096 links to the spine. Each twin-port transceiver serves two logical ports in this design. Counting the occupied cages at both ends gives 8,192 installed modules.

Apply a 5% spare allowance **to each part number** and round up before adding the rows.

| Transceiver SKU | Installed | Spares | Order |
|---|---:|---:|---:|
| `980-9I51A-00NS00` | 2,048 | 103 | 2,151 |
| `980-9I510-F4NS00` | 6,144 | 308 | 6,452 |
| **Total** | **8,192** | **411** | **8,603** |

**[Try the same design with zero spares →](https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator#rules=2.0.0&preset=DGX+B300+Spectrum-X&quantity=2048&spare=0)** Change **Spare ratio (%)** back to 5 and open **BOM**. The purchase count changes while the port map stays the same.

The [11 inventory checks](examples/table7.csv) match the compute quantities derived from [NVIDIA DGX B300 SuperPOD, Table 7](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300/latest/components.html). The spare policy is a planning assumption. Verify exact device revisions, optical reach and port modes before ordering.

## Plan your own cluster

| If you need to… | Start here |
|---|---|
| Size a new fabric | [Open a 1,024-GPU B300 InfiniBand design](https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator#rules=2.0.0&preset=DGX+B300+XDR&quantity=1024). Switch to **Engineering Mode** to adjust rails, oversubscription and cable lengths. |
| Compare two proposals | Use **Compare Designs** to lock design A. Change the topology or media in B and compare equipment, power and cost. |
| Check a supplier BOM | Load a CSV or Excel file in **BOM Audit**. Trace discrepancies to individual links in **Ports**. |
| Share a design | Copy a technical link or export a purchase CSV, 14-sheet Excel workbook, project JSON or SVG topology. |

Supports H100, H200, B200, B300, GB200, GB300 and Vera Rubin profiles. Model InfiniBand, RoCEv2, Spectrum-X or Ethernet at 100G through 1.6T. The 3.2T and 6.4T research estimates are separate from purchasing calculations.

## What changes at 1,024 requested GPUs?

These two-tier examples use full uplink provisioning and optical links. They count installed equipment before spares. Several inputs vary across rows, so the power figures describe each network design and cannot rank GPU efficiency.

<!-- generated:start -->
| GPU family | Fabric | Link | Installed GPUs | Links | Modules | Strands | Optics kW |
|---|---|---:|---:|---:|---:|---:|---:|
| H100 | InfiniBand | 400G | 1024 | 2048 | 2048 | 16384 | 32.768 |
| B300 | RoCEv2 | 800G | 1024 | 2048 | 4096 | 16384 | 65.536 |
| Vera Rubin | RoCEv2 | 1600G | 1080 | 2232 | 4464 | 35712 | 116.064 |
<!-- generated:end -->

The B300 example uses one 800G RoCE link per host cage. The Rubin example assumes 1.6T links and custom switches. Fifteen complete NVL72 racks provide 1,080 GPUs. Power covers installed optical modules and active cables, excluding GPUs, switch chassis and cooling.

[View the RoCE topology](docs/fabric.svg) · [Download the BOM](examples/b300-roce.csv) · [Comparison CSV](examples/comparison.csv) · [Model assumptions](docs/methodology.md)

## Run locally

Use Node.js 22.14+ and npm. From a source checkout, run

~~~sh
npm ci
npm run build
npm start
~~~

Open [the local planner](http://127.0.0.1:4175/) or double-click `dist/site/index.html` for offline use. The standalone app, CLI and TypeScript API share one calculation engine.

### CLI

~~~sh
# Reproduce the opening example and save a reusable project
node dist/cli.js --gpu B300 --count 2048 --spare 5 --save design.json --export bom.csv
node dist/cli.js --input design.json --export plan.xlsx

# Compare an 800G RoCE layout and a larger InfiniBand fabric
node dist/cli.js --gpu B300 --count 1024 --fabric roce --rate 800g --export roce.svg
node dist/cli.js --gpu H100 --count 2500 --tiers auto --json > summary.json
node dist/cli.js --research 6.4t
~~~

Use `--list` for templates and `--help` for flags. `--tiers auto` retries a two-tier capacity failure with three tiers. `--save` writes a project for import, `--json` writes a calculated report and `--share` prints a design fragment. Existing files require `--force`. Exit codes are 0 for success, 1 for input or file errors and 2 for an invalid design.

### TypeScript, JavaScript and Python

~~~js
import { plan, benchmark, shareHash } from './dist/index.js';

const { project, result } = plan({ gpu: 'B300', count: 2048, spare: 5 });
console.log(result.stats.modules, result.stats.purchase); // 8192 8603
console.table(benchmark(result));
console.log(shareHash(project));
~~~

Run `npm pack` in the source directory. Copy the archive to your application and run `npm install ./gpu-fabric-planner-2.0.0.tgz`. Import from `gpu-fabric-planner` there. For batch runs, try [the Python example](examples/batch.py). See [architecture and API](docs/architecture.md) for custom hardware and port assignments.

## Contribute a hardware profile

Have a switch mode or transceiver we missed? Start with the [hardware dictionaries](data/), include a public specification and add a test. Run `npm run check` and `npm run examples` to verify the calculations and regenerate the tables. [Contribution guide](CONTRIBUTING.md) · [Open an issue](https://github.com/idcmesh/OpenFabric/issues)

## From a BOM to a cable plan

OpenFabric is maintained by the [IDCmesh](https://idcmesh.com/) engineering team. For a review of breakout compatibility, MPO polarity or OS2 trunk lengths, [open the IDCmesh calculator](https://idcmesh.com/tools/ai-gpu-cluster-fiber-calculator) and choose **Request a Free Engineering Review**. For pricing, choose **Get a Quote for This BOM** and review the items before sending.

Calculations and file processing run locally. A shared link exposes network settings to anyone who has it. The standalone quote link passes basic sizing and hardware parameters when clicked. Prices, uploaded files and per-SKU overrides stay out of the link. Keep project JSON and priced workbooks private.

[License](LICENSE) · [Attribution](NOTICE) · [Security and privacy](SECURITY.md)
