# Methodology and evidence

## Scope

This is an engineering estimate of scale-out compute networking. It counts logical links, physical switch interfaces, plug-in modules and simple cable assemblies separately. It excludes scale-up NVLink, GPU power, cooling hardware, switch chassis power, tax and labor. Storage and management default to zero. When enabled, each is a 100G access-only model. Network rack density zero means unknown.

## Evidence

The linked documents describe hardware families and specific deployments. Template settings beyond those facts are reproducible design assumptions. Source links checked 2026-12-21. No vendor endorsement or certified interoperability is implied.

| Inputs | Reference and interpretation |
|---|---|
| DGX B300 Spectrum-X baseline | [Components, Table 7](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300/latest/components.html) and [Network fabrics](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300/latest/network-fabrics.html). Use only compute rows of the four-unit system. Eight twin ports per node, 16 logical 400G links, plane and rail order reproduce the published inventory. Exact slot order is inferred. |
| DGX H100, H200 and B200 | [H100/H200 system guide](https://docs.nvidia.com/dgx/dgxh100-user-guide/introduction-to-dgxh100.html) and [B200 system guide](https://docs.nvidia.com/dgx/dgxb200-user-guide/introduction-to-dgxb200.html). Four OSFP interfaces serve eight 400G network cards. The 2026.12.21 catalog corrects earlier H100/H200 single-port defaults. Full 2026.12.20 V2 project files retain their saved inputs. |
| GB200 and GB300 NVL72 | [GB200 and GB300 architecture](https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/network-logical-architecture) and [node configurations](https://docs.nvidia.com/reference-architectures/nvl72-ai-factory/appendix-node-configurations). Model 18 trays of four GPUs. Per-tray link layouts, rails and tier selection are scenario inputs. |
| Vera Rubin NVL72 | [System layout](https://docs.nvidia.com/dccpu/vera-mn-perf-tuning-guide/system.html) and [networking](https://docs.nvidia.com/dccpu/vera-mn-perf-tuning-guide/networking.html). The default represents eight scale-out NIC ASICs per tray using paired 800G links. The 1.6T comparison collapses a pair to one logical port with a custom 64-slot switch. This is a what-if layout. |
| InfiniBand | [Quantum-2 QM97xx](https://networking-docs.nvidia.com/qm97x0hw) and [Quantum-X800 Q34xx](https://docs.nvidia.com/nvidia-q32xx-and-q34xx-xdr-800gb-s-infiniband-switch-systems-user-manual.pdf). One cage can present multiple logical ports. B300 XDR and HGX Custom are scenario models. |
| Ethernet | [SN5000 family](https://docs.nvidia.com/nvidia-spectrum-4-sn5000-2u-switch-systems-hardware-user-manual.pdf) and [SN6000 specifications](https://networking-docs.nvidia.com/sn6000hw/specifications). Switch templates expose selected modes. CPO entries represent equivalent optical endpoints. Check each suffix, speed and fiber combination. |
| RoCE | [Meta engineering](https://engineering.fb.com/2024/08/05/data-center-engineering/roce-network-distributed-ai-training-at-scale/) describes deliberate oversubscription. The Meta-style 2:1 example is our scenario assumption. No measured Meta cluster is reconstructed. |
| Line rates and optical paths | [IEEE 802.3bs](https://www.ieee802.org/3/bs/), [802.3df](https://www.ieee802.org/3/df/) and [P802.3dj](https://www.ieee802.org/3/dj/) describe relevant Ethernet work. [LinkX guide](https://docs.nvidia.com/linkx-user-guide-for-400gbps-100g-pam4-osfp-qsfp112-based-cables-and-transceivers.pdf) provides device context. The PMD table is a simplified engineering lookup. The IEEE links do not specify our power, reach or connector defaults. |

## Clos

Requested GPUs equal the input count times GPUs per unit. Nodes round up to complete hosts. NVL72 configurations round to complete groups of 18 trays by default. Host endpoints are nodes × logical ports. The engine partitions by plane, rail and pod before integer allocation.

For each switch, usable slots equal physical slots minus ceil(slots × reserve / 100). Try decreasing downlink cage counts. Take the first split that meets the minimum uplink count and **(downlinks × downstream rate) / (uplinks × upstream rate) ≤ ratio**. Port multiplicity is applied per cage.

Full provisioning starts with ceil(children × uplinks / parent capacity) parents. Increase to an integer divisor of uplinks that fits every parent and meets the redundancy minimum. Active Only derives demand from populated ports and preserves parent reachability. A third tier groups pods through corresponding spine positions. CLI **--tiers auto** first tries two tiers, then retries a VAL-16 capacity failure with three. Explicit layouts and all other errors stay visible.

For the B300 fixture, 256 × 16 = 4,096 node links. Full 1:1 adds 4,096 trunk links. Each end uses one side of a two-port module. This yields 8,192 physical modules and 8,192 cables. The test fixture in core/reference.ts is independent of the solver.

## Optical paths

A logical endpoint consumes one side of a device-local cage. An optical cage with one or more occupied sides counts once. Integrated DAC, AEC and AOC links consume a cable assembly without separate pluggables. A CPO end consumes no removable module. Mixed media allocate entire shared-cage groups. Breakout harness procurement may require manual consolidation.

Parallel optics use two active strands per lane. Duplex WDM uses two per link. Installed strands are the user count when specified or the active count otherwise. Cable lengths round up to the next modeled stock length after slack. Margin in dB equals budget minus attenuation × length in km, minus (2 + 2 × panels) × connector loss, other losses and engineering margin. A negative result is a conflict. Verify polarity, patch leads, link training, FEC, minimum reach, Tx/Rx limits, electrical lanes and actual part specifications separately.

## Purchasing and power

Aggregate installed quantities by SKU. Exact manual spares take precedence. Otherwise spares equal max(minimum, ceil(installed × rate / 100)). The rate falls back from SKU to category to project. A negative category override inherits the project rate. Purchase quantity includes spares. Installed power excludes them.

Typical interconnect kW = sum(installed quantity × typical W) / 1,000. The 10/16/26 W optical bins by aggregate 400/800/1,600G capacity and 1.25 peak multiplier are planning assumptions. The same applies to 8/12 W AEC and 10/15 W AOC estimates. Replace these with measured SKU data. Annual kWh = typical kW × hours. Annual facility energy cost = annual kWh × PUE × local tariff. Unset tariff or CPO power yields no total energy cost. CPO and laser power are missing from the reported partial load. CAPEX requires every unit price. TCO = CAPEX + years × (annual energy cost + annual maintenance) + replacement cost.

Future Lab estimates lanes as ceil(capacity / lane rate), strands as 2 × ceil(lanes / wavelengths) and one-way W as Tb/s × pJ/bit. The assumed 5 pJ/bit, 200G lanes, one wavelength and 3.2/6.4T capacities are research inputs. Bidirectional mode doubles the traffic term before adding any external laser load. [CPO context](https://developer.nvidia.com/blog/scaling-ai-factories-with-co-packaged-optics-for-better-power-efficiency/). No procurement SKU or measured performance is inferred.

## Base input ledger

Generated from data/defaults.json. Platform and switch-specific overrides are in data/gpus.json, data/presets.json and data/switches.json. Optical modes, reach, stock lengths and wattage are in data/optics.json. Values marked as policy or assumptions must be supplied or confirmed locally. Zero means disabled, automatic or unknown according to the associated field. Electricity −1 means no tariff.

<!-- generated:start -->
| Configuration key | Base value | Basis |
|---|---|---|
| preset | DGX B300 Spectrum-X | [B300 reference](#evidence) · baseline only |
| unit | GPUs | [Clos](#clos) · layout policy |
| quantity | 2048 | [B300 reference](#evidence) · baseline only |
| gpus | 8 | [B300 reference](#evidence) · baseline only |
| density | 4 | [Clos](#clos) · layout policy |
| nics | 8 | [Port model](#evidence) · derived mapping |
| cages | 8 | [Port model](#evidence) · derived mapping |
| ports | 16 | [Port model](#evidence) · derived mapping |
| hostGroup | 2 | [Port model](#evidence) · derived mapping |
| protocol | Spectrum-X | [B300 reference](#evidence) · baseline only |
| topology | 2-Tier | [B300 reference](#evidence) · baseline only |
| planes | 2 | [B300 reference](#evidence) · baseline only |
| rails | 8 | [Port model](#evidence) · derived mapping |
| pods | 0 | [Clos](#clos) · layout policy |
| ratio | 1 | [Clos](#clos) · layout policy |
| reserve | 0 | [Clos](#clos) · layout policy |
| expansion | 0 | [Clos](#clos) · layout policy |
| provision | Full | [Clos](#clos) · layout policy |
| redundancy | 2 | [Clos](#clos) · layout policy |
| leaf | SN5600 | [B300 reference](#evidence) · baseline only |
| spine | SN5600 | [B300 reference](#evidence) · baseline only |
| core | SN5600 | [Clos](#clos) · layout policy |
| radix | 64 | [Clos](#clos) · layout policy |
| group | 1 | [Clos](#clos) · layout policy |
| down | 400 | [Port model](#evidence) · derived mapping |
| up | 400 | [Port model](#evidence) · derived mapping |
| back | 400 | [Clos](#clos) · layout policy |
| media | Optical | [Optical paths](#optical-paths) · editable assumptions |
| dac | 30 | [Optical paths](#optical-paths) · editable assumptions |
| aoc | 20 | [Optical paths](#optical-paths) · editable assumptions |
| aec | 0 | [Optical paths](#optical-paths) · editable assumptions |
| access | 30 | [Optical paths](#optical-paths) · editable assumptions |
| trunk | 30 | [Optical paths](#optical-paths) · editable assumptions |
| backbone | 30 | [Optical paths](#optical-paths) · editable assumptions |
| slack | 0 | [Optical paths](#optical-paths) · editable assumptions |
| pmd | SR4 | [Optical paths](#optical-paths) · editable assumptions |
| upPmd | SR4 | [Optical paths](#optical-paths) · editable assumptions |
| corePmd | Auto | [Optical paths](#optical-paths) · editable assumptions |
| fiber | Auto | [Optical paths](#optical-paths) · editable assumptions |
| connector | Auto | [Optical paths](#optical-paths) · editable assumptions |
| polish | Auto | [Optical paths](#optical-paths) · editable assumptions |
| polarity | B | [Optical paths](#optical-paths) · editable assumptions |
| strands | 0 | [Optical paths](#optical-paths) · editable assumptions |
| panels | 0 | [Optical paths](#optical-paths) · editable assumptions |
| attenuation | 3 | [Optical paths](#optical-paths) · editable assumptions |
| loss | 0.35 | [Optical paths](#optical-paths) · editable assumptions |
| other | 0 | [Optical paths](#optical-paths) · editable assumptions |
| budget | 2 | [Optical paths](#optical-paths) · editable assumptions |
| margin | 0.3 | [Optical paths](#optical-paths) · editable assumptions |
| form | OSFP | [Port model](#evidence) · derived mapping |
| thermal | Auto | [Optical paths](#optical-paths) · editable assumptions |
| fec | Auto | [Optical paths](#optical-paths) · editable assumptions |
| peerFec | Auto | [Optical paths](#optical-paths) · editable assumptions |
| lane | 0 | [Optical paths](#optical-paths) · editable assumptions |
| peerLane | 0 | [Optical paths](#optical-paths) · editable assumptions |
| maxW | 0 | [Optical paths](#optical-paths) · editable assumptions |
| spare | 5 | [Purchasing and power](#purchasing-and-power) · user policy |
| moduleSpare | -1 | [Purchasing and power](#purchasing-and-power) · user policy |
| cableSpare | -1 | [Purchasing and power](#purchasing-and-power) · user policy |
| switchSpare | -1 | [Purchasing and power](#purchasing-and-power) · user policy |
| minimum | 0 | [Purchasing and power](#purchasing-and-power) · user policy |
| hours | 8760 | [Purchasing and power](#purchasing-and-power) · user policy |
| pue | 1.3 | [Purchasing and power](#purchasing-and-power) · user policy |
| electricity | -1 | [Purchasing and power](#purchasing-and-power) · user policy |
| currency | USD | [Purchasing and power](#purchasing-and-power) · user policy |
| years | 5 | [Purchasing and power](#purchasing-and-power) · user policy |
| maintenance | 0 | [Purchasing and power](#purchasing-and-power) · user policy |
| replacement | 0 | [Purchasing and power](#purchasing-and-power) · user policy |
| storage | 0 | [Scope](#scope) · optional inputs |
| management | 0 | [Scope](#scope) · optional inputs |
| networkDensity | 0 | [Scope](#scope) · optional inputs |
<!-- generated:end -->
