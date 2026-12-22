// Automatic model updates: pick the newest model of each tier's family from the published list. Proxy only.
import { TIER_ORDER, type WarnFn } from './models.js';
import type { ModelListEntry, ModelListResult } from './model-list.js';
import type { ModelPricing, Tier } from './types.js';

export type AutoTiers = Record<Tier, boolean>;

// A date is eight digits and a minor at most two, so `-4-20250514` is version 4.0.
const ID = /^claude-(haiku|sonnet|opus|fable)-(\d+)(?:-(\d{1,2}))?(?:-(\d{8}))?$/;

function parseId(id: string): { family: string; version: number; dated: boolean } | undefined {
  const m = ID.exec(id);
  if (!m) return undefined;
  return { family: m[1]!, version: Number(m[2]) * 100 + Number(m[3] ?? 0), dated: m[4] !== undefined };
}

/** The `autoUpdateModels` config value, resolved per tier. An invalid value counts as off: whoever wrote it most likely wanted to opt out. */
export function autoTiers(setting: unknown, warn: WarnFn = console.warn): AutoTiers {
  const all = (on: boolean) => Object.fromEntries(TIER_ORDER.map((t) => [t, on])) as AutoTiers;
  const invalid = (key: string, value: unknown) =>
    warn(`[claude-router] config ${key}: ${JSON.stringify(value)} is not true or false; automatic model updates are off for it.`);
  if (setting === undefined || setting === true) return all(true);
  if (setting === false) return all(false);
  if (typeof setting !== 'object' || setting === null || Array.isArray(setting)) {
    invalid('autoUpdateModels', setting);
    return all(false);
  }
  const out = all(true);
  for (const tier of TIER_ORDER) {
    const value = (setting as Record<string, unknown>)[tier];
    if (value === undefined || value === true) continue;
    out[tier] = false;
    if (value !== false) invalid(`autoUpdateModels.${tier}`, value);
  }
  return out;
}

/** Bedrock and Vertex ids and account access differ, so only the first-party API updates automatically. */
export function enabledTiers(provider: string, setting: unknown, warn?: WarnFn): AutoTiers {
  return autoTiers(provider === 'anthropic' ? setting : false, warn);
}

/** The tiers that actually follow the list: enabled, and configured with a plain id of their own family. */
export function followingTiers(floors: Record<Tier, string>, enabled: AutoTiers): AutoTiers {
  return Object.fromEntries(
    TIER_ORDER.map((t) => [t, enabled[t] && parseId(floors[t] ?? '')?.family === t]),
  ) as AutoTiers;
}

/**
 * Per tier, the newest active model of the family when its version is strictly
 * higher than the floor's, else the floor. A floor id that is not a plain id of
 * that family (gateway or custom id) is a deliberate choice and stays.
 */
export function selectModels(
  floors: Record<Tier, string>,
  entries: ModelListEntry[],
  enabled: AutoTiers,
): Record<Tier, string> {
  const out = { ...floors };
  const following = followingTiers(floors, enabled);
  for (const tier of TIER_ORDER) {
    if (!following[tier]) continue;
    const floor = parseId(floors[tier])!;
    let best: { id: string; version: number; dated: boolean } | undefined;
    for (const e of entries) {
      const p = parseId(e.id);
      if (p?.family !== tier || p.version <= floor.version) continue;
      if (e['lifecycle'] !== undefined && e['lifecycle'] !== 'active') continue;
      if (!best || p.version > best.version || (p.version === best.version && best.dated && !p.dated)) {
        best = { id: e.id, version: p.version, dated: p.dated };
      }
    }
    if (best) out[tier] = best.id;
  }
  return out;
}

export interface LiveModelConfig {
  models: Record<Tier, string>;
  pricing?: Record<string, ModelPricing>;
  defaultModel: string;
}

/**
 * Owns the live choice on a running proxy. It reassigns `models`, `pricing` and
 * `defaultModel` on the same config object; each request copies it once.
 */
export function createModelUpdater(
  config: LiveModelConfig,
  options: {
    floors: Record<Tier, string>;
    enabled: AutoTiers;
    userPricing?: Record<string, ModelPricing>;
    log?: WarnFn;
  },
) {
  const { floors, enabled, userPricing, log = console.log } = options;
  const rejected = new Set<string>();
  let entries: ModelListEntry[] | undefined;

  // Always from the floor, so a withdrawn or rejected model falls back to it and not to the runner-up.
  const choose = () => {
    const next = entries ? selectModels(floors, entries, enabled) : { ...floors };
    for (const tier of TIER_ORDER) {
      if (rejected.has(next[tier])) next[tier] = floors[tier];
      if (next[tier] !== config.models[tier]) {
        log(`[claude-router] model update: ${tier} ${config.models[tier]} -> ${next[tier]}`);
      }
    }
    config.models = next;
    config.defaultModel = next.sonnet;
  };

  const apply = (list: ModelListResult) => {
    // The snapshot has no entries: it prices, it never chooses.
    if (list.entries) entries = list.entries;
    config.pricing = { ...list.pricing, ...userPricing };
    choose();
  };

  return {
    apply,
    /** Never throws: it runs on a timer, where a rejection would kill the daemon. */
    async refresh(load: () => Promise<ModelListResult>): Promise<void> {
      try {
        const list = await load();
        if (list.source !== 'remote') return;
        rejected.clear();
        apply(list);
      } catch (err) {
        log(`[claude-router] model list refresh failed: ${String(err)}`);
      }
    },
    reject(id: string): void {
      rejected.add(id);
      choose();
    },
  };
}
