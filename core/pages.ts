import { base, Config, project } from './config.js';
import scenarios from '../data/scenarios.json' with { type: 'json' };
export const root = 'ai-gpu-cluster-fiber-calculator';
export const pages: Record<string, { title: string; config: Partial<Config>; mode: string }> = scenarios;
export function initial(slug: string) {
  const patch = pages[slug]?.config ?? {};
  const p = project(patch.preset ?? base.preset);
  Object.assign(p.config, patch);
  return p;
}
