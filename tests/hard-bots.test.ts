import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CFG } from '../shared/config.ts';
import { Siege } from '../shared/siege.ts';
import { Warlord, buildingPlan } from '../shared/warlord.ts';

const isWall = (kind: string) => kind === 'wall' || kind === 'gate' || kind === 'bastion';

test('a hard ruler plans the town before the curtain', () => {
  for (const style of [0, 1, 2, 3] as const) {
    const plan = buildingPlan(style, 'baron', 4, 'hard'), first = plan.findIndex((p) => p.kind === 'wall'), before = plan.slice(0, first).map((p) => p.kind as string), count = (kind: string) => before.filter((k) => k === kind).length;
    assert.ok(first > 0, 'there are walls in the plan');
    for (const kind of ['farm', 'mill', 'bakery', 'cottage', 'barracks']) assert.ok(count(kind) > 0, kind);
    assert.ok(count('bakery') >= CFG.bots.town.bakery, 'bread for an army comes before stone');
  }
});

test('two hard allies raise a bigger town than the old order did, two houses at a time', () => {
  const teams = [0, 0, 1, 1], sim = new Siege(7, CFG.siege.start, teams.map(() => 'even'), teams, 'crown'); let seed = 7, most = 0;
  const bots = sim.sides.map((side) => new Warlord(side, 'hard', () => (seed = seed * 16807 % 2147483647) / 2147483647, teams, 'baron', 'crown', 4)); for (const b of bots) b.kin = sim.sides.slice();
  while (!sim.over && sim.time < 300) {
    sim.step(); for (const side of sim.sides) if (!sim.out[side] && bots[side].due(sim.time)) for (const o of bots[side].think(sim.view(side))) sim.order(side, o);
    for (const side of sim.sides) most = Math.max(most, sim.works(side).filter((t) => t.built < 1 && !isWall(t.role) && t.role !== 'barn' && t.role !== 'depot').length);
  }
  assert.equal(most, 2, 'two sites at once, never more');
  for (const side of sim.sides) { const own = sim.works(side).filter((t) => t.built === 1); assert.ok(own.filter((t) => t.role === 'bakery').length >= 2, `bakeries of ${side}`); assert.ok(own.some((t) => t.role === 'wall'), `walls of ${side}`); }
});
