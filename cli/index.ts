import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import {
  calculateFabric,
  plan,
  parseProject,
  serialize,
  summarize,
  workbook,
  inventory,
  bomHeader,
  csv,
  topologySvg,
  research,
  presets,
  version,
  shareHash,
} from '../core/index.js';
import { optics } from '../core/config.js';

const usage = [
  'GPU Fabric Planner ' + version.engine,
  'gpu-fabric-planner --gpu B300 --count 1024 --fabric roce --rate 800g --export bom.csv',
  '  --list                         List templates',
  '  --gpu NAME | --preset NAME     GPU family or exact template name',
  '  --count N                      Requested GPUs',
  '  --fabric ib|roce|ethernet|spectrum-x',
  '  --rate 100g|200g|400g|800g|1.6t   Logical link rate on all tiers',
  '  --tiers auto|2|3               Default: preset. Auto retries capacity failures.',
  '  --spare PERCENT --ratio N      Example: --spare 5 --ratio 2',
  '  --export FILE                  .csv purchase BOM, .json report, .xlsx or .svg',
  '  --save FILE                    Save a reusable project JSON',
  '  --input FILE                   Load a project instead of specifying parameters',
  '  --json | --share               Write report JSON or share fragment to stdout',
  '  --research 3.2t|6.4t           Optical engine estimate only (JSON)',
  '  --force                        Permit overwriting output files',
].join('\n');
function number(text: string | undefined, name: string) {
  if (text === undefined) return undefined;
  if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(Number(text))) throw Error('Invalid --' + name);
  return Number(text);
}
function rate(text: string | undefined) {
  if (text === undefined) return undefined;
  const match = /^(\d+(?:\.\d+)?)([gt]?)$/i.exec(text);
  if (!match) throw Error('Invalid link rate');
  return Number(match[1]) * (match[2].toLowerCase() === 't' ? 1000 : 1);
}
async function run() {
  const { values: o } = parseArgs({
    options: {
      gpu: { type: 'string' },
      preset: { type: 'string' },
      count: { type: 'string' },
      rate: { type: 'string' },
      fabric: { type: 'string' },
      tiers: { type: 'string' },
      ratio: { type: 'string' },
      spare: { type: 'string' },
      export: { type: 'string' },
      save: { type: 'string' },
      input: { type: 'string' },
      research: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      list: { type: 'boolean' },
      json: { type: 'boolean' },
      share: { type: 'boolean' },
      force: { type: 'boolean' },
    },
  });
  if (o.help) return console.log(usage);
  if (o.list) return console.log(Object.keys(presets).join('\n'));
  if (o.research !== undefined) {
    const speed = rate(o.research)!,
      { lane, waves, energy, rates } = optics.research;
    if (!rates.includes(speed) || Object.keys(o).some((k) => !['research', 'json'].includes(k)))
      throw Error('Research mode accepts only --research 3.2t or 6.4t and --json');
    return console.log(
      JSON.stringify({
        speedGbps: speed,
        laneGbps: lane,
        waves,
        pJPerBit: energy,
        ...research(speed, lane, waves, energy),
      }),
    );
  }
  if (o.json && o.share) throw Error('Choose --json or --share');
  if (
    o.input !== undefined &&
    Object.keys(o).some((k) => !['input', 'export', 'save', 'json', 'force', 'share'].includes(k))
  )
    throw Error('Cannot override an imported project');
  const fmt = extname(o.export ?? '').toLowerCase();
  if (o.export !== undefined && !['.csv', '.svg', '.json', '.xlsx'].includes(fmt))
    throw Error('Unsupported --export file extension');
  if (o.save !== undefined && (!o.save.endsWith('.json') || o.save === o.export))
    throw Error('Use a separate .json path for --save');
  const { project: p, result: r } =
    o.input !== undefined
      ? ((p) => ({ project: p, result: calculateFabric(p) }))(
          parseProject(readFileSync(o.input, 'utf8')),
        )
      : plan({
          gpu: o.gpu,
          preset: o.preset,
          count: number(o.count, 'count'),
          fabric: o.fabric,
          rate: rate(o.rate),
          tiers: o.tiers as '2' | '3' | 'auto' | undefined,
          spare: number(o.spare, 'spare'),
          ratio: number(o.ratio, 'ratio'),
        });
  const json = () => JSON.stringify(summarize(r), null, 2);
  if (o.json) console.log(json());
  if (r.status === 'INVALID') {
    for (const issue of r.issues.filter((i) => i.level === 'Critical'))
      console.error(issue.id + ' ' + issue.message);
    process.exitCode = 2;
    return;
  }
  const write = (file: string, data: string | Uint8Array) =>
    writeFileSync(file, data, { flag: o.force ? 'w' : 'wx' });
  if (o.export) {
    const output =
      fmt === '.csv'
        ? csv([bomHeader, ...inventory(r)])
        : fmt === '.svg'
          ? topologySvg(r)
          : fmt === '.xlsx'
            ? new Uint8Array(await workbook(r, p))
            : json() + '\n';
    write(o.export, output);
  }
  if (o.save) write(o.save, serialize(p) + '\n');
  if (o.share) console.log(shareHash(p));
  else if (!o.json) {
    const s = r.stats;
    console.log(
      [
        r.label + ' · ' + r.status,
        r.config.preset +
          ' · ' +
          r.config.protocol +
          ' · ' +
          r.config.topology +
          ' · ' +
          r.config.down +
          'G access',
        r.topology.size.requested + ' GPUs requested, ' + s.gpus + ' installed, ' + s.nodes + ' nodes',
        s.leaf + ' leaf, ' + s.spine + ' spine, ' + s.core + ' core, ' + s.links + ' links',
        s.modules + ' modules + ' + s.spares + ' spares, ' + s.installed + ' installed strands',
        s.typical + ' kW optics and active cables' + (r.power.cpo ? ' (partial, excludes CPO)' : ''),
      ].join('\n'),
    );
  }
}
run().catch((error) => {
  console.error('gpu-fabric-planner: ' + error.message);
  process.exitCode = 1;
});
