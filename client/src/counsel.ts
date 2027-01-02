import { CFG } from '../../shared/config.ts';
import { helps, linkRoad, yardCost } from '../../shared/frontier.ts';
import { CASTLES, FORESTS, HAMLETS, NEAR_WOOD, ORES, ROCKS, SITES, dist } from '../../shared/map.ts';
import { blocked } from '../../shared/path.ts';
import { crowded, enlist, half, isShop, isWall, overbuilt, populationCap, priceOf, storeOf } from '../../shared/siege.ts';
import type { Buyable, Goods, P, Side, Snapshot, TowerView } from '../../shared/types.ts';
import type { Advice } from './game.ts';
import { tr } from './lang.ts';
import { availableSoldier } from './recruitment.ts';
import { DENIED, GOODS, ROLE } from './text.ts';

type Build = keyof typeof CFG.siege.cost;
const S = CFG.siege, SOLDIERS = ['knight', 'templar', 'rider', 'spear', 'bomber', 'archer'];
/** How far from the keep a wall can still count as one around the castle. */
const FAR = 84;
/** Can nobody walk from the keep to the open land? Rivers and cliffs close a wall too, and a gate counts as a piece of it. */
export function enclosed(home: P, works: readonly TowerView[]): boolean {
  const n = FAR * 2 + 1, shut = new Uint8Array(n * n), at = (x: number, z: number) => (x + FAR) * n + z + FAR;
  for (const t of works) {
    if ((!isWall(t.kind) && t.kind !== 'tower') || t.built < 1) continue;
    // A little is added, so that a thin wall covers a whole row of cells and pieces that meet leave no hole.
    const [w, d] = half(t).map((q) => q + 0.3);
    for (let x = Math.ceil(t.x - w - home.x); x <= t.x + w - home.x; x++) for (let z = Math.ceil(t.z - d - home.z); z <= t.z + d - home.z; z++) if (Math.abs(x) <= FAR && Math.abs(z) <= FAR) shut[at(x, z)] = 1;
  }
  const walk: [number, number][] = [[0, 0]]; shut[at(0, 0)] = 1;
  while (walk.length) {
    const [x, z] = walk.pop()!;
    for (const [a, b] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
      if (Math.abs(a) > FAR || Math.abs(b) > FAR) return false; if (shut[at(a, b)]) continue; shut[at(a, b)] = 1;
      // The keep itself is solid, but people do come out of it.
      if (Math.hypot(a, b) < 9 || !blocked({ x: home.x + a, z: home.z + b })) walk.push([a, b]);
    }
  }
  return true;
}
let ring = { key: '', shut: false };
/** The answer changes only when a piece is built or lost, so it is kept. */
function closed(home: P, own: readonly TowerView[]) {
  const key = `${home.x},${home.z}:${own.filter((t) => t.built >= 1 && (isWall(t.kind) || t.kind === 'tower')).map((t) => t.key).join()}`;
  if (key !== ring.key) ring = { key, shut: enclosed(home, own) }; return ring.shut;
}

/** Shared by the barracks and the advisor. A full roster of workers does not imply full housing. */
export function recruitmentHint(s: Snapshot) {
  if (s.people < s.limit) return !s.stock.food && !s.stock.apples
    ? tr('Brak wolnych ludzi. Uzupełnij zapas jedzenia')
    : tr('Brak wolnych ludzi. Nowi przychodzą sami');
  if (s.limit >= populationCap(s.out)) return DENIED.spent;
  if (s.towers.some(t => t.side === s.side && t.kind === 'cottage' && (t.built < 1 || t.up)))
    return tr('Brak wolnych ludzi. Powstają nowe miejsca');
  return DENIED.hands;
}

/** How long somebody may walk past an idea before the advisor turns to the next one, and for how long he then keeps quiet about it. Seconds of the match. */
export const PATIENCE = { shown: 60, quiet: 240, /** Advice never changes faster than this while it still holds. */ steady: 15 };
/** Never more than this is asked for before the town can feed it: how many soldiers a young town should have by now. */
const guard = (time: number) => Math.min(12, Math.floor(time / 40));
/** From this share of the time on the road a workshop counts as badly placed. */
const TREK = 55, /** A woodcutter always walks a lot, from tree to tree. */ STROLL = 68;

/**
 * What a stronghold could do next, the best first. An idea follows from what happens in the town: who walks far, what piles up, and what a workshop waits for.
 * `friend` tells allies, `foe` is the closest rival castle.
 */
export function ideas(s: Snapshot, friend: (side: Side) => boolean, foe: P): Advice[] {
  const home = CASTLES[s.side], own = s.towers.filter((t) => t.side === s.side), all = (k: string) => own.filter((t) => t.kind === k), has = (k: string) => all(k).length, rising = (k: string) => own.some((t) => t.kind === k && t.built < 1);
  const ready = (k: string) => all(k).filter((t) => t.built >= 1 && !t.paused), stock = (k: Goods) => s.stock[k] ?? 0;
  const troops = s.units.filter((u) => SOLDIERS.includes(u.role)), idle = troops.filter(availableSoldier).map((u) => u.id), queued = (r?: string) => s.queue.filter((q) => (r ? q.role === r : SOLDIERS.includes(q.role))).length;
  const missing = (cost: Partial<Record<string, number>>) => { for (const [k, v] of Object.entries(cost)) { const n = Math.ceil(v! - (s.stock[k as 'wood'] ?? 0)); if (n > 0) return tr('Brakuje: {what} {n}', { what: GOODS[k as 'wood'][0].toLowerCase(), n }); } return undefined; };
  const needs = (k: Build) => missing(priceOf(k, has(k))), rich = (k: Build) => !needs(k) && has(k) < S.max[k], room = (k: Build) => has(k) < S.max[k] && !rising(k) && !s.banned?.includes(k as 'farm');
  const build = (icon: Build & Advice['icon'], text: string, at: P | null = home, reason?: string): Advice => ({ icon, text, at, why: needs(icon) ?? reason, short: !!needs(icon) });
  /** The closest place of this kind where nobody has built yet. */
  const spare = (list: readonly P[]) => list.filter((p) => !s.towers.some((t) => dist(t, p) < 9)).sort((a, b) => dist(a, home) - dist(b, home))[0];
  const packed = crowded(s.side, s.out, all('cottage')), mine = s.hamlets.filter((h) => h.owner === s.side).length;
  // Villages of allies are left alone, and so is one that is being taken already.
  const near = HAMLETS.map((h, i) => ({ h, v: s.hamlets[i] })).filter(({ v }) => (v.owner === null || !friend(v.owner)) && v.flag?.side !== s.side).sort((a, b) => dist(a.h, home) - dist(b.h, home))[0]?.h, taking = s.hamlets.some((h) => h.flag?.side === s.side && h.owner !== s.side);
  const list: Advice[] = [], say = (...a: Advice[]) => { list.push(...a); };
  /** Goods are kept in the house for them, or in the yard of the keep. */
  const store = (k: Goods) => own.find((t) => t.kind === storeOf(k) && t.built >= 1) ?? (storeOf(k) === 'armory' ? own.find((t) => t.kind === 'depot' && t.built >= 1) : undefined);

  // Until there are houses for goods, everybody carries them all the way to the keep.
  if (!has('barn')) say(build('barn', tr('Postaw spichlerz. Wybierz miejsce blisko farm')));
  if (!has('depot')) say(build('depot', tr('Postaw skład. Wybierz miejsce blisko lasu')));
  if (has('hut') < 2) say(build('hut', tr('Postaw chatę drwala przy lesie (L)'), SITES[NEAR_WOOD[s.side]]));
  if (!has('farm')) say(build('farm', tr('Postaw farmę (O)')));
  if (s.stock.food < 15 && s.time > 60 && (s.flow?.food ?? 0) <= 0 && !rising('farm') && has('farm') < S.max.farm) say({ ...build('farm', tr('Brakuje zboża. Postaw farmę (O)')), urgent: true });
  // A wall closed without a gate locks everybody in.
  if (has('wall') && !has('gate') && closed(home, own)) say(build('gate', tr('Wstaw bramę (J)')));
  if (!has('barracks')) say(build('barracks', tr('Postaw koszary (U)')));
  if (mine < 1 && near && idle.length && !taking) say({ icon: 'flag', text: tr('Zajmij wioskę'), at: near, pick: idle });
  if (s.people >= s.limit - 1 && !packed && !rising('cottage') && has('cottage') < S.max.cottage) say(build('cottage', tr('Postaw chatę dla ludzi (I)'), home, tr('Wszystkie miejsca są zajęte: {n}.', { n: s.limit })));

  const force = troops.length + queued();
  /** Which soldier can be hired, or what stands in the way of the cheapest one. */
  const hire = (icon: 'knight' | 'archer' | 'ram', text: string, roles: Buyable[], reason?: string): Advice => {
    const bar = all('barracks').every((t) => t.built < 1) ? DENIED.barracks : !s.free ? recruitmentHint(s) : roles.some((r) => !missing(enlist(r, s.stock).cost)) ? undefined : missing(enlist(roles[0], s.stock).cost);
    return { icon, text, at: null, why: bar ?? reason, short: !!bar };
  };
  const ANY: Buyable[] = ['spear', 'knight', 'archer', 'bomber'];
  // Rivals on the way matter more than another workshop.
  const army = s.foes.filter((f) => SOLDIERS.includes(f.role ?? '') && !friend(f.side) && dist(f, home) < 135);
  if (army.length > 2 && force < army.length + 3) {
    say({ ...hire('knight', tr('Najmij obrońców'), ANY, tr('Wrogie wojsko jest {n} m od zamku.', { n: Math.round(Math.min(...army.map((f) => dist(f, home))) / 5) * 5 })), hot: true });
    if (ready('tower').length < 2 && rich('tower')) say(build('tower', tr('Postaw basztę (B)'), home, tr('Wrogie wojsko jest blisko. Łucznicy z baszty strzelają sami.')));
  }
  if (has('farm') < 2) say(build('farm', tr('Postaw drugą farmę (O)')));
  if (!has('mill')) say(build('mill', tr('Postaw młyn (T)')));
  if (!has('bakery')) say(build('bakery', tr('Postaw piekarnię (C)')));

  // ---------- the town as it works ----------
  const bake = S.jobs.bakery.take, grind = S.spare + S.jobs.mill.take, chain = ready('mill').length && ready('bakery').length, busy = (k: string) => ready(k).every((t) => !t.crew || t.crew[0] >= t.crew[1]);
  // Bread pays for soldiers, so the narrowest place of its way is the first one to widen.
  if (chain && stock('bread') < 20) {
    if (stock('flour') >= bake * 3 && room('bakery') && busy('bakery')) say(build('bakery', tr('Postaw kolejną piekarnię (C)'), store('bread') ?? home, tr('Mąka czeka ({n}), a chleba brakuje.', { n: Math.floor(stock('flour')) })));
    else if (stock('flour') < bake && stock('food') >= grind + 40 && room('mill') && busy('mill')) say(build('mill', tr('Postaw kolejny młyn (T)'), store('food') ?? home, tr('Zboże czeka ({n}), a mąki brakuje.', { n: Math.floor(stock('food')) })));
    else if (stock('food') < grind && room('farm') && busy('farm')) say(build('farm', tr('Postaw kolejną farmę (O)'), store('food') ?? home, tr('Młyn stoi, bo brakuje zboża.')));
  }
  const rock = spare(ROCKS), ore = spare(ORES), ban = (k: Build) => s.banned?.includes(k as 'shaft');
  if (!has('quarry') && rock && !ban('quarry')) say(build('quarry', tr('Postaw kamieniołom na skałach (P)'), rock, tr('Kamień wzmacnia mury i baszty. Potrzebujesz go też do rozbudowy zamku.')));
  if (!has('smithy') && !ban('smithy') && stock('iron') >= S.jobs.smithy.take * 2) say(build('smithy', tr('Postaw kuźnię (.)'), store('iron') ?? home, tr('Żelazo czeka na kowala ({n}).', { n: Math.floor(stock('iron')) })));
  if (!has('shaft') && ore && !ban('shaft')) say(build('shaft', tr('Postaw kopalnię na rudzie (,)'), ore));
  if (!has('smithy') && !ban('smithy') && has('shaft')) say(build('smithy', tr('Postaw kuźnię (.)'), store('iron') ?? home));
  // Damaged defences heal by themselves, but not without goods.
  const torn = own.find((t) => t.lack && (isWall(t.kind) || t.kind === 'tower')); if (torn) say({ icon: torn.lack === 'stone' ? 'stone' : 'wood', text: torn.lack === 'stone' ? tr('Mury czekają na kamień') : tr('Mury czekają na drewno'), at: torn });
  if (force < guard(s.time)) say(hire('knight', tr('Najmij żołnierzy ({n} z 12)', { n: force }), ANY, tr('Tak mała straż nie obroni zamku.')));
  if (mine < 2 && near && idle.length && !taking) say({ icon: 'flag', text: tr('Zajmij drugą wioskę'), at: near, pick: idle });
  // Who spends the day on the road? A long walk calls for a road, or for a workshop in a better place.
  const felled = new Map(s.forests), wood = store('wood') ?? home;
  const grove = FORESTS.filter((_, i) => (felled.get(i) ?? 0) < CFG.trees * 0.6).sort((a, b) => dist(a, wood) + dist(a, home) * 0.5 - dist(b, wood) - dist(b, home) * 0.5)[0];
  const bare = ready('hut').find((t) => t.lack); if (bare && room('hut') && grove) say(build('hut', tr('Postaw chatę drwala bliżej drzew (L)'), grove, tr('Drwal nie ma już czego ścinać.')));
  const tired = own.filter((t) => isShop(t.kind) && t.built >= 1 && !t.paused && !t.lack && !t.full && t.crew?.[0] === t.crew?.[1] && (t.shift?.seconds ?? 0) >= 30 && t.shift!.travel >= (t.kind === 'hut' ? STROLL : TREK)).sort((a, b) => b.shift!.travel - a.shift!.travel);
  let taken: ReturnType<typeof overbuilt> | undefined; const roads = s.roads ?? [], limit = S.logistics.roads;
  /** A road between a place and the house its goods go to, unless there is one already. */
  const link = (from: P, good: Goods, text: string, reason: string) => {
    const to = store(good) ?? home; if (roads.length >= limit - 1 || dist(from, to) < 22 || helps(from, to, roads)) return false;
    const lay = linkRoad(to, from, s.side, s.hamlets, (taken ??= overbuilt(own))); if (!lay.length) return false;
    const cost = lay.reduce((n, r) => n + yardCost(r, roads).wood, 0); say({ icon: 'road', text, at: { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 }, why: missing({ wood: cost }) ?? reason, short: cost > s.stock.wood, lay }); return true;
  };
  for (const t of tired) {
    const good = S.jobs[t.kind as 'hut'].makes, name = ROLE[t.kind], n = t.shift!.travel, to = store(good) ?? home;
    if (link(t, good, tr('Połącz drogą: {a} i {b}', { a: name, b: to === home ? tr('zamek') : ROLE[storeOf(good) === 'armory' && (to as TowerView).kind === 'depot' ? 'depot' : storeOf(good)] }), tr('Ludzie spędzają w drodze {n}% czasu. Kliknij, aby ją położyć.', { n }))) break;
    if (t.kind === 'hut' && grove && room('hut') && dist(grove, t) > 14) { say(build('hut', tr('Postaw chatę drwala bliżej drzew (L)'), grove, tr('Drwal spędza w drodze {n}% czasu.', { n }))); break; }
    if ((t.kind === 'farm' || t.kind === 'mill' || t.kind === 'bakery') && dist(t, to) > 34 && room(t.kind)) { say(build(t.kind, tr('{name}: postaw kolejny budynek bliżej spichlerza', { name }), to, tr('Ludzie spędzają w drodze {n}% czasu.', { n }))); break; }
  }
  // Hands without work, and workshops that wait for something nobody makes.
  if (ready('smithy').some((t) => t.lack === 'iron') && has('shaft') && ore && room('shaft') && !ban('shaft')) say(build('shaft', tr('Postaw drugą kopalnię (,)'), ore, tr('Kuźnia stoi, bo brakuje żelaza.')));
  if (ready('smithy').length && !ready('smithy').some((t) => t.full) && stock('iron') >= 24 && stock('arms') < 6 && room('smithy') && busy('smithy')) say(build('smithy', tr('Postaw drugą kuźnię (.)'), store('iron') ?? home, tr('Żelazo czeka na kowala ({n}).', { n: Math.floor(stock('iron')) })));
  if (s.free >= 5 && chain && own.every((t) => t.paused || !t.crew || t.built < 1 || t.crew[0] >= t.crew[1])) {
    const reason = tr('Ludzie bez zajęcia: {n}.', { n: s.free });
    if (s.stock.wood < 60 && room('hut') && grove) say(build('hut', tr('Postaw kolejną chatę drwala (L)'), grove, reason));
    else if (stock('bread') < 40 && room('farm') && has('farm') < (has('mill') + has('bakery')) * 2) say(build('farm', tr('Postaw kolejną farmę (O)'), store('food') ?? home, reason));
  }
  const next = S.civic.upgrades[s.castle];
  if (next && !missing(next)) say({ icon: 'fort', text: s.castle ? tr('Rozbuduj zamek do Cytadeli') : tr('Rozbuduj zamek do Warowni'), at: null });
  // Villages send their goods on foot.
  const far = HAMLETS.filter((_, i) => s.hamlets[i]?.owner === s.side).sort((a, b) => dist(b, home) - dist(a, home))[0];
  if (far && chain && s.stock.wood > 90) link(far, 'food', tr('Połącz wioskę drogą ze spichlerzem'), tr('Wieśniacy noszą zapasy {n} m. Kliknij, aby położyć drogę.', { n: Math.round(dist(far, store('food') ?? home) / 5) * 5 }));

  // ---------- defences and war ----------
  // Whoever has begun a wall knows about walls. How much of it he wants is up to him.
  if (!has('wall') && rich('gate')) say(build('wall', tr('Otocz się murem (N)')));
  if (has('tower') < 2 && rich('tower')) say(build('tower', tr('Postaw basztę (B)')));
  if (force < 12) say(hire('knight', tr('Najmij żołnierzy ({n} z 12)', { n: force }), ANY));
  if (!has('playground') && rich('playground')) say(build('playground', tr('Postaw plac zabaw (/)')));
  if (has('wall') > 6 && !s.units.some((u) => u.role === 'archer') && !queued('archer')) say(hire('archer', tr('Najmij łuczników na mury'), ['archer']));
  if (!s.units.some((u) => u.role === 'ram') && !queued('ram')) say(hire('ram', tr('Zbuduj taran'), ['ram']));
  if (!idle.length) { say({ icon: 'king', text: tr('Pokonaj wrogiego władcę'), at: foe }); return list; }
  // Count the whole attacking force, but only select those without orders.
  const pick = [...idle]; let host = 0, arrived = 0;
  for (const u of s.units) {
    if (u.role === 'ram') {
      if (!u.guard && u.mode === 'idle' && !u.aim && !u.route?.length) pick.push(u.id);
    } else if (u.high || u.guard || !SOLDIERS.includes(u.role)) continue;
    host++;
    if (dist(u, foe) < 60) arrived++;
  }
  say(arrived > host / 2 ? { icon: 'king', text: tr('Pokonaj wrogiego władcę'), at: foe } : { icon: 'fight', text: tr('Szturmuj wrogi zamek'), at: foe, pick });
  return list;
}
/** The best of them. */
export const plan = (s: Snapshot, friend: (side: Side) => boolean, foe: P): Advice => ideas(s, friend, foe)[0];

/** An idea nobody follows gives way to the next one for a while: how to play is up to the player. What a town cannot live without stays. */
export class Patience {
  private since = -1; private last = ''; private quiet = new Map<string, number>();
  private key = (a: Advice) => a.icon + a.text.replace(/\d+/g, '');
  pick(all: readonly Advice[], time: number): Advice {
    if (time < this.since) { this.quiet.clear(); this.last = ''; }
    const live = all.filter((a) => a.urgent || KEEP.has(a.icon) || (this.quiet.get(this.key(a)) ?? -1) <= time), held = live.find((a) => this.key(a) === this.last), top = live[0] ?? all[all.length - 1], best = held && !top.urgent && !top.hot && time - this.since < PATIENCE.steady ? held : top, key = this.key(best);
    if (key !== this.last) { this.last = key; this.since = time; }
    // Whoever cannot afford it yet is not ignoring anybody, so he gets more time.
    else if (time - this.since > PATIENCE.shown * (best.short ? 3 : 1) && live.length > 1) this.quiet.set(key, time + PATIENCE.quiet);
    return best;
  }
}
const KEEP: ReadonlySet<string> = new Set(['barn', 'depot', 'barracks', 'food']);
