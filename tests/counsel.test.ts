import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PATIENCE, Patience, enclosed, ideas, plan, recruitmentHint } from '../client/src/counsel.ts';
import { DENIED } from '../client/src/text.ts';
import { CFG } from '../shared/config.ts';
import { CASTLES, useMap } from '../shared/map.ts';
import { Siege } from '../shared/siege.ts';
import type { Snapshot } from '../shared/types.ts';

useMap('realm'); const S = CFG.siege, C = CASTLES[0];
/** A town with everything the advisor asks for before walls. */
function town(...more: string[]) {
  const s = new Siege(5, S.start), put = (kind: string, x: number, z: number, rot = 0) => { const u = s.add(0, kind as 'wall', { x, z }); u.built = 1; u.rot = rot; return u; };
  ['hut', 'hut', 'farm', 'farm', 'barracks', 'mill', 'bakery', 'quarry', 'shaft', 'smithy', ...more].forEach((k, i) => put(k, C.x - 40 + (i % 5) * 14, C.z - 30 + Math.floor(i / 5) * 14));
  put('barn', C.x + 45, C.z - 40); put('depot', C.x + 45, C.z - 20);
  Object.assign(s.stock[0], { food: 200, wood: 500, stone: 0, bread: 100, arms: 9, gold: 0 });
  const ask = (change: Partial<Snapshot> = {}) => plan({ ...s.view(0), hamlets: s.view(0).hamlets.map((h) => ({ ...h, owner: 0 as const })), limit: 99, ...change }, (o) => o === 0, CASTLES[1]);
  return { s, put, ask };
}
/** A square of walls around the keep. */
const ring = (put: ReturnType<typeof town>['put'], skip = 0) => { const r = 24; for (let k = -r + 2; k < r; k += 4) for (const e of [-r, r]) { if (skip-- <= 0) put('wall', C.x + e, C.z + k); put('wall', C.x + k, C.z + e, Math.PI / 2); } };

test('a wall is advised only to those who have none', () => {
  const t = town(); assert.equal(t.ask().icon, 'wall'); t.put('wall', C.x + 24, C.z); assert.notEqual(t.ask().icon, 'wall');
  // A gate is missing only where the wall really shuts people in.
  const open = town(); ring(open.put, 2); assert.equal(enclosed(C, open.s.view(0).towers), false); assert.equal(open.ask().icon, 'tower');
  const shut = town(); ring(shut.put); assert.equal(enclosed(C, shut.s.view(0).towers), true); assert.equal(shut.ask().icon, 'gate');
});

test('the advisor says what is missing and leaves out what is under way', () => {
  const t = town('tower', 'tower'); t.put('wall', C.x + 24, C.z); const a = t.ask({ free: 3 }); assert.equal(a.icon, 'knight'); assert.equal(a.why, undefined);
  t.s.stock[0].bread = 0; assert.match(t.ask({ free: 3 }).why!, /^Brakuje: chleb/); assert.match(t.ask({ free: 0 }).why!, /^Brak wolnych/);
  assert.equal(t.ask({ limit: 5 }).icon, 'cottage'); t.put('cottage', C.x + 30, C.z + 30).built = 0.4; assert.notEqual(t.ask({ limit: 5 }).icon, 'cottage');
  t.s.stock[0].bread = 100; const queue = Array.from({ length: 12 }, () => ({ role: 'spear' as const, left: 5 })); assert.notEqual(t.ask({ queue }).icon, 'knight');
  Object.assign(t.s.stock[0], S.civic.upgrades[0]); assert.equal(t.ask({ queue }).icon, 'fort');
  const poor = town(); poor.s.stock[0].wood = 0; const v = poor.s.view(0); assert.match(plan({ ...v, towers: v.towers.filter((q) => q.kind === 'barn' || q.kind === 'depot' || q === v.towers.find((h) => h.kind === 'hut')) }, () => false, CASTLES[1]).why!, /^Brakuje: drewno/);
});

test('villages of allies are left alone', () => {
  const t = town(), v = t.s.view(0), all = v.hamlets.map((h) => ({ ...h, owner: 1 as const })); const ask = (ally: boolean) => plan({ ...v, limit: 99, hamlets: all }, (o) => o === 0 || (ally && o === 1), CASTLES[1]).icon;
  assert.equal(ask(false), 'flag'); assert.notEqual(ask(true), 'flag');
});

test('the houses for goods come first', () => {
  const s = new Siege(5, S.start), ask = () => plan(s.view(0), (o) => o === 0, CASTLES[1]), put = (kind: string, x: number) => { s.add(0, kind as 'barn', { x: C.x + x, z: C.z + 30 }).built = 1; };
  assert.equal(ask().icon, 'barn'); assert.equal(ask().why, undefined); put('barn', 0); assert.equal(ask().icon, 'depot'); put('depot', 20); assert.equal(ask().icon, 'hut');
});

test('a recruitment shortage calls for housing only when there is no space', () => {
  const t = town('tower', 'tower');
  t.put('wall', C.x + 24, C.z);
  const s = { ...t.s.view(0), free: 0 };
  assert.equal(t.ask({ free: 0 }).why, recruitmentHint(s));
  assert.match(recruitmentHint(s), /Nowi przychodzą/);
  s.stock.food = 0;
  assert.match(recruitmentHint(s), /jedzenia/);
  s.stock.apples = 12;
  assert.match(recruitmentHint(s), /Nowi przychodzą/);
  s.people = s.limit;
  assert.equal(recruitmentHint(s), DENIED.hands);
  t.put('cottage', C.x + 30, C.z + 30).built = 0.4;
  s.towers = t.s.view(0).towers;
  assert.match(recruitmentHint(s), /Powstają/);
  s.limit = s.people = S.roomDuel;
  assert.equal(recruitmentHint(s), DENIED.spent);
});

test('village and assault advice never retask sentries, patrols or troops on the march', () => {
  const t = town('wall', 'tower', 'tower', 'playground');
  const v = t.s.view(0), soldier = v.units.find(u => u.role === 'knight')!;
  const units = [soldier, { ...soldier, id: 101, duty: C }, { ...soldier, id: 102, high: true },
    { ...soldier, id: 103, patrol: true }, { ...soldier, id: 104, stance: 'hold' as const },
    { ...soldier, id: 105, mode: 'walk' as const }, { ...soldier, id: 106, role: 'ram' as const },
    { ...soldier, id: 107, role: 'ram' as const, mode: 'walk' as const }];
  const village = t.ask({ units, hamlets: v.hamlets });
  assert.equal(village.icon, 'flag');
  assert.deepEqual(village.pick, [soldier.id]);
  const queue = Array.from({ length: 6 }, () => ({ role: 'spear' as const, left: 5 }));
  const assault = t.ask({ units, queue });
  assert.equal(assault.icon, 'fight');
  assert.deepEqual(assault.pick, [soldier.id, 106]);
});

test('a long walk calls for a road that can be laid at once, and only once', () => {
  const t = town('wall', 'tower', 'tower'), far = t.s.units.find((u) => u.role === 'shaft')!, depot = t.s.units.find((u) => u.role === 'depot')!;
  Object.assign(far, { x: C.x + 45, z: C.z + 32 }); t.s.stock[0].bread = 100;
  const look = () => { const v = t.s.view(0); v.hamlets = v.hamlets.map((h) => ({ ...h, owner: 0 as const })); v.limit = 99; v.free = 2; for (const q of v.towers) if (q.kind === 'shaft') { q.crew = [2, 2]; q.lack = undefined; q.shift = { seconds: 60, work: 20, travel: 75, output: 9 }; } else if (q.crew) q.crew = [q.crew[1], q.crew[1]]; return v; };
  const ask = () => ideas(look(), (o) => o === 0, CASTLES[1]), a = ask().find((q) => q.icon === 'road');
  assert.ok(a?.lay?.length, 'no road advised'); assert.match(a.text, /Kopalnia.*Skład/); assert.match(a.why!, /75%/);
  // It comes before walls and the army.
  assert.ok(ask().findIndex((q) => q.icon === 'road') < ask().findIndex((q) => q.icon === 'knight'));
  for (const r of a.lay) t.s.order(0, { t: 'road', ...r });
  const laid = t.s.view(0).roads!; assert.equal(laid.length, a.lay.length);
  assert.ok(laid.every((r) => Math.hypot(r.x - depot.x, r.z - depot.z) < 80)); assert.ok(!ask().some((q) => q.icon === 'road' && /Kopalnia/.test(q.text)));
});

test('the advisor looks at what piles up and at what a workshop waits for', () => {
  const t = town(), st = t.s.stock[0], crews = (v: Snapshot) => v.towers.map((q) => (q.crew ? { ...q, crew: [q.crew[1], q.crew[1]] as [number, number], lack: undefined } : q)), ask = () => { const v = t.s.view(0); return t.ask({ towers: crews(v), free: 2 }); };
  Object.assign(st, { bread: 0, flour: 60 }); assert.equal(ask().icon, 'bakery'); assert.match(ask().why!, /60/);
  Object.assign(st, { flour: 0, food: 300 }); assert.equal(ask().icon, 'mill');
  Object.assign(st, { flour: 0, food: 30 }); assert.equal(ask().icon, 'farm');
  // Iron without a smith is a reason of its own, before any wall.
  const s = town(); s.s.units.find((u) => u.role === 'smithy')!.alive = false; s.s.stock[0].iron = 20; assert.equal(s.ask().icon, 'smithy'); assert.match(s.ask().why!, /20/);
});

test('rivals on the way call for soldiers before workshops', () => {
  const t = town(), v = t.s.view(0), rider = (id: number) => ({ id: `f${id}`, x: C.x + 90, z: C.z + id, role: 'knight', side: 1, hp: 1, mode: 'walk' });
  const foes = [1, 2, 3, 4, 5, 6].map(rider) as unknown as Snapshot['foes'];
  t.s.units.filter((u) => u.role === 'quarry').forEach((u) => (u.alive = false));
  assert.equal(t.ask({ units: v.units.filter((u) => u.role === 'king') }).icon, 'quarry');
  const a = t.ask({ foes, units: v.units.filter((u) => u.role === 'king'), free: 3 }); assert.equal(a.icon, 'knight'); assert.match(a.why!, /90 m/);
});

test('advice that nobody follows makes room for the next one', () => {
  const t = town(), all = () => ideas({ ...t.s.view(0), limit: 99, hamlets: t.s.view(0).hamlets.map((h) => ({ ...h, owner: 0 as const })) }, (o) => o === 0, CASTLES[1]), p = new Patience();
  assert.equal(p.pick(all(), 100).icon, 'wall'); assert.equal(p.pick(all(), 101 + PATIENCE.shown).icon, 'wall');
  assert.notEqual(p.pick(all(), 102 + PATIENCE.shown).icon, 'wall'); assert.equal(p.pick(all(), 103 + PATIENCE.shown + PATIENCE.quiet).icon, 'wall');
  // A house nobody can do without is asked for again and again.
  const young = new Siege(5, S.start), q = new Patience(); for (let time = 0; time < 400; time += 10) assert.equal(q.pick(ideas(young.view(0), (o) => o === 0, CASTLES[1]), time).icon, 'barn');
});
