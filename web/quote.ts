import pkg from '../package.json' with { type: 'json' };
import type { Project } from '../core/config';
import { version } from '../core/config';

export const calculatorUrl = pkg.homepage;

// The companion site understands this subset. Keep the entire handoff in the
// fragment, excluding custom SKU fields, port edits, files and financial inputs.
export function quoteUrl(p: Project) {
  const params = new URLSearchParams({ rules: version.rules });
  for (const k of [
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
    'leaf',
    'spine',
    'core',
    'radix',
    'group',
    'pmd',
    'upPmd',
    'corePmd',
    'pods',
    'redundancy',
    'dac',
    'aec',
    'aoc',
    'attenuation',
  ] as const) {
    params.set(k, String(p.config[k]));
  }
  return calculatorUrl + '?intent=pricing#' + params;
}
