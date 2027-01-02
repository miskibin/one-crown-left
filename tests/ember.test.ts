import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CFG } from '../shared/config.ts';
import { crust, firm } from '../shared/ember.ts';
import { BRIDGES, CASTLES, FORDS, HAMLETS, HOMES, HOUSES, ORES, ROADS, ROCKS, SITES, bank, choice, dist, fiery, onFord, useMap } from '../shared/map.ts';
import { HARD, blocked, cell, clear, findPath, newFence } from '../shared/path.ts';
import { Room } from '../shared/room.ts';
import type { P } from '../shared/types.ts';
import { Siege, fits, snap } from '../shared/siege.ts';
import { Warlord } from '../shared/warlord.ts';

const C = CFG.siege.crust, turn = C.rest + C.open;
const land = () => { const sim = new Siege(5, CFG.siege.start, ['even', 'even', 'even', 'even'], [0, 0, 1, 1], 'ember'); return sim; };
const until = (sim: Siege, time: number) => { while (sim.time < time - 1e-6) sim.step(); };
const length = (from: P, path: P[]) => path.reduce<[P, number]>(([at, sum], p) => [p, sum + dist(at, p)], [from, 0])[1];

test('the volcano is a land for four, with one pair of castles on each shore of the lava', () => {
  useMap('ember');
  assert.ok(choice(4).includes('ember') && !choice(3).includes('ember') && !choice(2).includes('ember'));
  assert.equal(Math.sign(CASTLES[0].z), Math.sign(CASTLES[1].z)); assert.equal(Math.sign(CASTLES[2].z), Math.sign(CASTLES[3].z)); assert.notEqual(Math.sign(CASTLES[0].z), Math.sign(CASTLES[2].z));
  for (const b of BRIDGES) { assert.ok(bank(b) < 0 && fiery(b)); for (let i = -b.w / 2 + 1; i < b.w / 2; i++) { const a = { x: b.x + i, z: b.z - b.len / 2 }, z = { x: b.x + i, z: b.z + b.len / 2 }; assert.ok(bank(a) > 1 && bank(z) > 1 && clear(a, z)); } }
  for (const f of FORDS) assert.ok(bank(f) < 0 && bank({ x: f.x, z: f.z - f.len / 2 }) > 1 && bank({ x: f.x, z: f.z + f.len / 2 }) > 1);
  for (const road of ROADS) for (let i = 1; i < road.length; i++) assert.ok(clear(road[i - 1], road[i]), JSON.stringify(road[i]));
  // Warm springs are water, not lava.
  assert.ok(bank({ x: 0, z: -194 }) < 0 && !fiery({ x: 0, z: -194 }));
});

test('every castle on the volcano has the same way to each kind of goods', () => {
  useMap('ember');
  assert.ok([...HOUSES, ...HAMLETS, ...SITES].every((p) => !blocked(p)));
  for (const p of ROCKS) assert.ok(fits(snap('quarry', p)));
  for (const p of ORES) assert.ok(fits(snap('shaft', p)));
  for (const list of [ROCKS, ORES.filter((p) => !p.rich), ORES.filter((p) => p.rich), HAMLETS]) { const near = CASTLES.map((c) => Math.min(...list.map((p) => dist(c, p)))); assert.ok(Math.max(...near) - Math.min(...near) < 1); }
  for (const home of HOMES) for (const p of HAMLETS) assert.ok(dist(findPath(home, p).at(-1)!, p) < 1);
});

test('with the bridges blocked and the crusts molten an army can still walk around the lava', () => {
  useMap('ember'); const shut = newFence();
  for (const b of [...BRIDGES, ...FORDS]) for (let x = b.x - b.w / 2; x <= b.x + b.w / 2; x++) for (let z = -2; z <= 2; z++) shut[cell({ x, z })] = HARD;
  const from = HAMLETS[0], to = HAMLETS.find((h) => h.x === from.x && h.z === -from.z)!, path = findPath(from, to, shut, HARD);
  assert.ok(dist(path.at(-1)!, to) < 1); assert.ok(length(from, path) > 1.5 * length(from, findPath(from, to)));
});

test('the crusts set by turns, warn before they melt, and never both hold', () => {
  for (let t = 0; t < C.first + 6 * turn; t += 0.5) {
    const [w, e] = [crust(0, t), crust(1, t)]; assert.ok(!(w.open && e.open)); assert.equal(firm(t), (w.open ? 1 : 0) | (e.open ? 2 : 0));
    for (const [i, c] of [w, e].entries()) { assert.ok(c.left > 0 && c.firm >= 0 && c.firm <= 1); assert.equal(c.cracks, c.open && c.left < C.warn); assert.equal(crust(i, t + c.left + 0.01).open, !c.open); }
    if (t < C.first) assert.equal(firm(t), 0);
  }
  assert.equal(firm(C.first + 1), 1); assert.equal(firm(C.first + turn + 1), 2);
});

test('paths take a crust only while it holds', () => {
  const sim = land(), f = FORDS[0], a = { x: f.x, z: f.z - f.len / 2 - 2 }, z = { x: f.x, z: f.z + f.len / 2 + 2 }, straight = () => length(a, findPath(a, z, sim['fence'], HARD)) < dist(a, z) * 1.3;
  until(sim, C.first - 1); assert.ok(!straight()); until(sim, C.first + 1); assert.ok(straight()); until(sim, C.first + C.open + 1); assert.ok(!straight());
});

test('who stands on a melting crust is burnt and thrown ashore, but never killed by it', () => {
  const sim = land(), f = FORDS[0]; until(sim, C.first + C.open - 1);
  const strong = sim.add(0, 'knight', { x: f.x, z: f.z - 1 }), weak = sim.add(1, 'knight', { x: f.x + 2, z: f.z + 1 }), dry = sim.add(0, 'knight', { x: f.x, z: f.z - 30 }); weak.hp = 1; const full = strong.hp, safe = dry.hp;
  until(sim, C.first + C.open + 0.3);
  assert.ok(strong.alive && Math.abs(strong.hp - full * (1 - C.hurt)) < full * 0.1, `${strong.hp} of ${full}`); assert.ok(weak.alive && weak.hp >= 1); assert.equal(dry.hp, safe);
  for (const u of [strong, weak]) assert.ok(bank(u) >= 0.6 || !onFord(u), 'on the shore');
});

test('hard rulers use the bridges, the crusts and the shores around, and nobody is left standing in lava', () => {
  const sim = land(), teams = [0, 0, 1, 1]; let seed = 3, stuck = 0; const ways = { ford: 0, bridge: 0, flank: 0 }, bank0 = new Map<number, number>(), sunk = new Map<number, number>();
  const bots = sim.sides.map((side) => new Warlord(side, 'hard', () => (seed = seed * 16807 % 2147483647) / 2147483647, teams, 'baron', 'ember', 4)); for (const b of bots) b.kin = sim.sides.slice();
  while (!sim.over && sim.time < 420) {
    sim.step(); for (const side of sim.sides) if (!sim.out[side] && bots[side].due(sim.time)) for (const o of bots[side].think(sim.view(side))) sim.order(side, o);
    for (const u of sim.units) {
      if (!u.alive) continue; const way = Math.sign(u.z), was = bank0.get(u.id); if (was && way && was !== way) ways[Math.abs(u.x) > 170 ? 'flank' : Math.abs(u.x) > 80 ? 'bridge' : 'ford']++; if (way) bank0.set(u.id, way);
      const on = onFord(u), wet = on && bank(u) < 0 && !(firm(sim.time) & (1 << FORDS.indexOf(on.b))), n = wet ? (sunk.get(u.id) ?? 0) + 1 : 0; sunk.set(u.id, n); stuck = Math.max(stuck, n);
    }
  }
  assert.ok(ways.ford > 0 && ways.bridge > 0 && ways.flank > 0, JSON.stringify(ways)); assert.ok(stuck <= 6, `${stuck} steps in lava`);
});

test('at the volcano a pair keeps one shore in every round, and everybody gets every corner', () => {
  const seen = [0, 1, 2, 3].map(() => new Set<number>());
  for (let round = 0; round < 4; round++) {
    const room = new Room('abcd', 'table'); room.join('A', () => {}, 'ta'); room.handle(0, { m: 'game', game: 'siege' }); room.land = 'ember'; room['rounds'] = round; room['reckon'] = 'server';
    for (const seat of [1, 2, 3]) room.handle(0, { m: 'chair', seat, kind: 'hard' }); room.seats.forEach((s, i) => { s.team = i % 2; }); room.handle(0, { m: 'ready', on: true });
    const sim = room.sim as Siege; assert.ok(sim, 'the match has started'); const at = room['sideOf'];
    assert.equal(Math.sign(CASTLES[at[0]].z), Math.sign(CASTLES[at[2]].z)); assert.equal(Math.sign(CASTLES[at[1]].z), Math.sign(CASTLES[at[3]].z)); assert.ok(sim.friend(at[0] as 0, at[2] as 0)); at.forEach((side, seat) => seen[seat].add(side));
  }
  for (const q of seen) assert.equal(q.size, 4);
});

test('a match saved while a crust holds goes on just the same', () => {
  const sim = land(); sim.add(0, 'knight', { x: FORDS[0].x, z: FORDS[0].z }); until(sim, C.first + 5);
  const copy = land(); copy.restore(structuredClone(sim.checkpoint())); until(sim, C.first + C.open + 5); until(copy, C.first + C.open + 5);
  assert.equal(JSON.stringify(copy.view(0)), JSON.stringify(sim.view(0)));
});
