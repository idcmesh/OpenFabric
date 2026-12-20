import { base, Key, Project, project, parseProject, version } from './config.js';

// Explicitly opt in fields. New commercial fields do not become public by accident.
const basic: Key[] = [
  'preset',
  'quantity',
  'unit',
  'protocol',
  'topology',
  'media',
  'spare',
  'ratio',
  'down',
  'up',
  'back',
  'planes',
  'rails',
  'provision',
  'ports',
  'hostGroup',
  'cages',
  'nics',
  'gpus',
  'density',
  'reserve',
  'expansion',
];
const technical: Key[] = [
  ...basic,
  'pods',
  'redundancy',
  'leaf',
  'spine',
  'core',
  'radix',
  'group',
  'dac',
  'aoc',
  'aec',
  'access',
  'trunk',
  'backbone',
  'slack',
  'pmd',
  'upPmd',
  'corePmd',
  'fiber',
  'connector',
  'polish',
  'polarity',
  'strands',
  'panels',
  'attenuation',
  'loss',
  'other',
  'budget',
  'margin',
  'form',
  'thermal',
  'fec',
  'peerFec',
  'lane',
  'peerLane',
  'maxW',
  'moduleSpare',
  'switchSpare',
  'cableSpare',
  'minimum',
  'storage',
  'management',
  'networkDensity',
  'hours',
  'pue',
  'years',
];
function parameters(p: Project, fields: Key[]) {
  const params = new URLSearchParams({ rules: version.rules });
  for (const k of fields) params.set(k, String(p.config[k]));
  return params;
}
export function shareHash(p: Project) {
  const params = parameters(p, technical);
  params.set('hardware', version.hardware);
  if (p.patches?.length)
    params.set(
      'edits',
      JSON.stringify(
        p.patches.map(({ link, device, side, swap, meters, all }) => ({
          link,
          device,
          side,
          swap,
          meters,
          all,
        })),
      ),
    );
  return '#' + params;
}
export function fromHash(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (
    params.get('rules') !== version.rules ||
    (params.has('hardware') && params.get('hardware') !== version.hardware)
  )
    throw Error('Incompatible share version');
  const p = project(params.get('preset') ?? base.preset);
  for (const k of technical) {
    if (!params.has(k)) continue;
    const v = typeof base[k] === 'number' ? Number(params.get(k)) : params.get(k);
    if (v !== p.config[k]) p.custom.push(k);
    Object.assign(p.config, { [k]: v });
  }
  if (params.has('edits')) p.patches = JSON.parse(params.get('edits')!);
  const checked = parseProject(JSON.stringify({ version, project: p }));
  checked.imported = false;
  return checked;
}
