import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { autoTiers, createModelUpdater, enabledTiers, followingTiers, selectModels } from '../auto-models.js';
import { DEFAULT_MODELS, pricingTableFromList } from '../models.js';
import type { ModelListEntry, ModelListResult } from '../model-list.js';
import type { Tier } from '../types.js';

const entry = (id: string, lifecycle?: string, input = 5): ModelListEntry => ({
  id,
  ...(lifecycle ? { lifecycle } : {}),
  pricing: { input, output: 25, cache_read: 0.5, cache_write_5m: 6, cache_write_1h: 10 },
});
const list = (entries: ModelListEntry[], source: ModelListResult['source'] = 'remote'): ModelListResult => ({
  source,
  entries,
  pricing: pricingTableFromList(entries),
});

const FLOORS: Record<Tier, string> = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
  opus: 'claude-opus-5-5',
  fable: 'claude-fable-5-1',
};
const ALL_ON: Record<Tier, boolean> = { haiku: true, sonnet: true, opus: true, fable: true };
const pick = (ids: Array<string | ModelListEntry>, floors: Partial<Record<Tier, string>> = {}, enabled = ALL_ON) =>
  selectModels({ ...FLOORS, ...floors }, ids.map((i) => (typeof i === 'string' ? entry(i) : i)), enabled);

describe('selectModels', () => {
  it('takes the highest version of the tier family, by id and not by list order', () => {
    const out = pick(['claude-sonnet-5-10', 'claude-sonnet-5-9', 'claude-sonnet-6', 'claude-opus-5-6']);
    assert.equal(out.sonnet, 'claude-sonnet-6');
    assert.equal(out.opus, 'claude-opus-5-6');
    assert.equal(out.haiku, 'claude-haiku-5-5');
  });

  it('reads a date as a date, never as a minor version', () => {
    assert.equal(pick(['claude-sonnet-4-20250514']).sonnet, 'claude-sonnet-5-5');
    assert.equal(pick(['claude-sonnet-4-20250514'], { sonnet: 'claude-sonnet-3-7' }).sonnet, 'claude-sonnet-4-20250514');
  });

  it('never moves to an older or equal version than the configured id', () => {
    assert.equal(pick(['claude-opus-5-6'], { opus: 'claude-opus-7' }).opus, 'claude-opus-7');
    assert.equal(pick(['claude-opus-5-5-20261001']).opus, 'claude-opus-5-5');
    assert.equal(pick(['claude-opus-5-5'], { opus: 'claude-opus-5-5-20260901' }).opus, 'claude-opus-5-5-20260901');
  });

  it('prefers the undated id over a dated one of the same version', () => {
    assert.equal(pick(['claude-opus-6-20270101', 'claude-opus-6']).opus, 'claude-opus-6');
    assert.equal(pick(['claude-opus-6', 'claude-opus-6-20270101']).opus, 'claude-opus-6');
  });

  it('skips deprecated and suffixed ids', () => {
    const out = pick([entry('claude-opus-6', 'deprecated'), 'claude-opus-6-fast', 'claude-opus-6-v1:0', entry('claude-opus-5-6', 'active')]);
    assert.equal(out.opus, 'claude-opus-5-6');
  });

  it('leaves a custom floor id alone', () => {
    assert.equal(pick(['claude-opus-6'], { opus: 'my-gateway/opus' }).opus, 'my-gateway/opus');
    assert.equal(pick(['claude-opus-6'], { opus: 'us.anthropic.claude-opus-5-5' }).opus, 'us.anthropic.claude-opus-5-5');
  });

  it('keeps an opted-out tier on the configured id', () => {
    const out = pick(['claude-opus-6', 'claude-sonnet-6'], {}, { ...ALL_ON, opus: false });
    assert.equal(out.opus, 'claude-opus-5-5');
    assert.equal(out.sonnet, 'claude-sonnet-6');
  });
});

describe('followingTiers', () => {
  it('counts an opted-out tier and a custom id as pinned', () => {
    const out = followingTiers({ ...FLOORS, sonnet: 'my-gateway/sonnet' }, { ...ALL_ON, opus: false });
    assert.deepEqual(out, { haiku: true, sonnet: false, opus: false, fable: true });
  });
});

describe('enabledTiers', () => {
  it('is off for bedrock and vertex whatever the config says', () => {
    for (const provider of ['bedrock', 'vertex']) assert.equal(Object.values(enabledTiers(provider, true)).some(Boolean), false);
    assert.deepEqual(enabledTiers('anthropic', undefined), ALL_ON);
  });
});

describe('autoTiers', () => {
  const run = (setting: unknown) => {
    const warnings: string[] = [];
    return { tiers: autoTiers(setting, (m) => warnings.push(m)), warnings };
  };

  it('is on for every tier when the key is absent or true, off when false', () => {
    assert.deepEqual(run(undefined).tiers, ALL_ON);
    assert.deepEqual(run(true).tiers, ALL_ON);
    assert.deepEqual(run(false).tiers, { haiku: false, sonnet: false, opus: false, fable: false });
  });

  it('switches single tiers off', () => {
    assert.deepEqual(run({ opus: false }).tiers, { ...ALL_ON, opus: false });
  });

  it('counts an invalid value as off for the scope it covers, with a warning', () => {
    const all = run('false');
    assert.deepEqual(all.tiers, { haiku: false, sonnet: false, opus: false, fable: false });
    assert.equal(all.warnings.length, 1);
    const one = run({ opus: 'no' });
    assert.deepEqual(one.tiers, { ...ALL_ON, opus: false });
    assert.match(one.warnings[0]!, /autoUpdateModels\.opus/);
  });
});

describe('createModelUpdater', () => {
  function setup(userPricing?: Record<string, { input: number; output: number }>) {
    const config = { models: { ...FLOORS }, pricing: {} as Record<string, { input: number; output: number }>, defaultModel: FLOORS.sonnet };
    const lines: string[] = [];
    const updater = createModelUpdater(config, { floors: FLOORS, enabled: ALL_ON, userPricing, log: (m) => lines.push(m) });
    return { config, updater, lines };
  }

  it('reassigns models, pricing and baseline on the same config object and logs each change', () => {
    const { config, updater, lines } = setup({ 'claude-sonnet-6': { input: 1, output: 2 } });
    updater.apply(list([entry('claude-sonnet-6')]));
    assert.equal(config.models.sonnet, 'claude-sonnet-6');
    assert.equal(config.defaultModel, 'claude-sonnet-6');
    assert.deepEqual(config.pricing['claude-sonnet-6'], { input: 1, output: 2 });
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /sonnet.*claude-sonnet-5-5.*claude-sonnet-6/);
  });

  it('uses the cache at start, the snapshot for prices only', () => {
    const cached = setup();
    cached.updater.apply(list([entry('claude-opus-6')], 'cache'));
    assert.equal(cached.config.models.opus, 'claude-opus-6');
    const offline = setup();
    offline.updater.apply({ source: 'snapshot', pricing: pricingTableFromList([entry('claude-opus-6')]) });
    assert.equal(offline.config.models.opus, 'claude-opus-5-5');
    assert.ok(offline.config.pricing['claude-opus-6']);
  });

  it('applies a refresh only when the remote fetch succeeded, and drops a withdrawn model', async () => {
    const { config, updater } = setup();
    updater.apply(list([entry('claude-opus-6')]));
    await updater.refresh(async () => list([entry('claude-opus-5-5')], 'cache'));
    assert.equal(config.models.opus, 'claude-opus-6');
    await updater.refresh(async () => list([entry('claude-opus-5-5')]));
    assert.equal(config.models.opus, 'claude-opus-5-5');
  });

  it('a failing refresh never throws', async () => {
    const { updater, lines } = setup();
    await updater.refresh(async () => { throw new Error('boom'); });
    assert.match(lines.join('\n'), /boom/);
  });

  it('holds a rejected model on the floor until the next successful refresh', async () => {
    const { config, updater } = setup();
    const entries = [entry('claude-opus-5-6'), entry('claude-opus-6')];
    updater.apply(list(entries));
    updater.reject('claude-opus-6');
    assert.equal(config.models.opus, 'claude-opus-5-5');
    await updater.refresh(async () => list(entries, 'cache'));
    assert.equal(config.models.opus, 'claude-opus-5-5');
    await updater.refresh(async () => list(entries));
    assert.equal(config.models.opus, 'claude-opus-6');
  });

  it('floors are the built-in defaults when nothing is configured', () => {
    assert.equal(DEFAULT_MODELS.opus, FLOORS.opus);
  });
});
