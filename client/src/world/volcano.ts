import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONE, FORDS, H, LAKES, bank, type Bridge } from '../../../shared/map.ts';
import { CFG } from '../../../shared/config.ts';
import { crust } from '../../../shared/ember.ts';
import { dragon } from './dragon.ts';
import { Geo, U, VIS_GLSL, rng, solidMat } from './geo.ts';

/** How firm the lava is at the two fords, from 0 to 1: west and east. */
export const CRUST = { uCrust: { value: new THREE.Vector2() }, /** The dragon breathes out, from 0 to 1. */ uBreath: { value: 0 } };
/** Where the top of a firm crust lies, and how deep the plates hide in the melt. */
export const CRUST_Y = -0.78;
const SUNK = -2.3;

/** Molten rock: dark plates that drift on a bright melt. Shared by the rivers, the crater and the falls. */
export const LAVA_GLSL = /* glsl */ `
  float lvH(vec2 p) { vec3 a = fract(p.xyx * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
  float lvN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(lvH(i), lvH(i + vec2(1, 0)), f.x), mix(lvH(i + vec2(0, 1)), lvH(i + 1.), f.x), f.y); }
  // Distance to the nearest joint between plates, and a number of the plate.
  vec2 lvPlates(vec2 p) {
    vec2 i = floor(p), f = fract(p); float a = 9., b = 9., id = 0.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), o = vec2(lvH(i + g), lvH(i + g + 17.)); float d = length(g + o * .82 + .09 - f);
      if (d < a) { b = a; a = d; id = lvH(i + g + 41.); } else if (d < b) b = d;
    }
    return vec2(b - a, id);
  }
  // rim: 1 at the bank. heat: 0 to 1, higher near the crater. firm: 1 where a crust carries people.
  vec3 lavaAt(vec2 p, vec2 flow, float rim, float heat, float firm) {
    vec2 q = p - flow * uTime ;
    vec2 bend = vec2(lvN(q * .33 + 7.), lvN(q * .33 + 19.)) - .5;
    vec2 wide = lvPlates((q + bend * 3.2) * .27), small = lvPlates((q + bend * 1.6) * .74 + 5.);
    float swell = lvN(q * .085 + vec2(uTime * .05, 3.)), grain = lvN(q * 2.3);
    float foot = length(fwidth(p)), close = 1. - smoothstep(.15, .6, foot);
    float joint = 1. - smoothstep(.02, .30 + .22 * swell, wide.x), vein = (1. - smoothstep(.0, .22, small.x)) * close;
    float glow = joint * .96 + vein * .30 * (.3 + swell) + smoothstep(.58, 1., swell + .25 * wide.y) * .42 + (grain - .5) * .16;
    glow = glow * (.56 + .46 * heat) - rim * (.50 - .22 * grain) ;
    glow *= .90 + .10 * sin(uTime * 1.3 + 9. * wide.y);
    glow = mix(glow, joint * .34 + vein * .05 + .02, firm);
    vec3 skin = mix(vec3(.034, .022, .026), vec3(.078, .052, .050), grain * .6 + wide.y * .4);
    vec3 c = mix(skin, vec3(.42, .030, .006), smoothstep(.10, .34, glow));
    c = mix(c, vec3(1.25, .235, .018), smoothstep(.30, .62, glow));
    return mix(c, vec3(1.95, .98, .22), smoothstep(.62, 1.08, glow));
  }`;

/** The colour of the lava and the warm springs of this land, for the water shader: sets `c` and `own`, which says how much of it glows by itself. */
export const EMBER_WATER = /* glsl */ `
  if (abs(vW.z) < 60.) {
    float side = vW.x < 0. ? uCrust.x : uCrust.y, off = abs(abs(vW.x) - 56.), solid2 = side * (1. - smoothstep(5.6, 9.2, off + 2.4 * (lvN(vW.xz * .5) - .5)));
    vec3 melt = lavaAt(vW.xz, vec2(sign(vW.x) * .95, 0.), smoothstep(-2.6, -.05, vB + .8 * (lvN(vW.xz * .7) - .5)), 1. - smoothstep(30., 175., abs(vW.x)), solid2);
    c = mix(c, melt, 1. - vS); own = .62 * (1. - vS);
  } else if (vS < 1.) {
    // Milky turquoise over chalk, paler at the rim.
    float shelf = smoothstep(-7.5, -.3, vB + (broad - .5) * 2.5);
    vec3 warm = mix(vec3(.018, .235, .330), vec3(.20, .62, .58), shelf);
    warm *= .86 + .24 * broad + .16 * lit; warm += vec3(.14, .15, .13) * smoothstep(.70, .9, dab) * .5;
    warm = mix(warm, vec3(.80, .76, .64), clamp(smoothstep(-.9, -.1, vB + .3 * (mid2 - .5)), 0., .85));
    c = mix(c, warm * mix(vec3(1.), vec3(.25, .36, .55), uDusk), 1. - vS);
  }`;

const uniforms = () => ({ ...U, ...CRUST });

/** The lake in the crater and the two falls that leave it. `ground` is the height of the land. */
function melt(ground: (x: number, z: number) => number) {
  const parts: THREE.BufferGeometry[] = [new THREE.CircleGeometry(CONE.rim + 1.4, 40).rotateX(-Math.PI / 2).translate(0, CONE.lava, 0)], lake = parts[0].attributes.position, n0 = lake.count;
  parts[0].setAttribute('aFall', new THREE.Float32BufferAttribute(new Float32Array(n0), 1));
  for (const k of [-1, 1]) {
    const g = new THREE.PlaneGeometry(1, 1, 44, 8), p = g.attributes.position, fall = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) + 0.5, v = p.getY(i) * 2, r = CONE.rim - 2.5 + t * (40 - CONE.rim), w = 3.4 + 0.11 * r, x = k * r, z = -k * v * w;
      // Round in the middle, so that the stream looks thick, and under the rock at both sides.
      const bed = Math.max(ground(x, 0), ground(x, 0.9), ground(x, -0.9)), y = Math.max(-1.3, Math.min(CONE.lava, bed + 0.7)) - 0.9 * v ** 4;
      p.setXYZ(i, x, y, z); fall[i] = 1;
    }
    g.setAttribute('aFall', new THREE.Float32BufferAttribute(fall, 1)); parts.push(g);
  }
  const mat = new THREE.ShaderMaterial({
    uniforms: uniforms(), side: THREE.DoubleSide,
    vertexShader: 'attribute float aFall; varying vec3 vW; varying float vF; void main() { vW = position; vF = aFall; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vW; varying float vF; ${VIS_GLSL} ${LAVA_GLSL}
      void main() {
        float r = length(vW.xz); vec3 c;
        if (vF > .5) c = lavaAt(vec2(r * .62, vW.z * 1.25), vec2(2.1, 0.), smoothstep(.72, 1.05, abs(vW.z) / (3.4 + .11 * r)) * .8, 1.1, 0.);
        else { float a = atan(vW.z, vW.x); c = lavaAt(vW.xz * 1.1 + 2.5 * vec2(sin(uTime * .11), cos(uTime * .09)), vec2(.12, .2), smoothstep(${(CONE.rim - 3.4).toFixed(1)}, ${CONE.rim.toFixed(1)}, r + .6 * sin(a * 7.)) * .7, 1.25, 0.); }
        gl_FragColor = vec4(mix(dusk(c, vW), c, .7), uPlain);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); return g; })), mat);
}

/** Sparks over the lava and smoke over the crater. Each grain finds its place from the time alone. */
function sparks() {
  const r = rng(906), at: number[] = [], seed: number[] = [], kind: number[] = [];
  const put = (x: number, y: number, z: number, k: number) => { at.push(x, y, z); seed.push(r(), r(), r()); kind.push(k); };
  for (let i = 0; i < 130; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 10; put(Math.cos(a) * d, CONE.lava, Math.sin(a) * d, 0); }
  for (let i = 0, n = 0; i < 4000 && n < 210; i++) { const p = { x: (r() * 2 - 1) * 175, z: (r() * 2 - 1) * 14 }; if (Math.abs(p.x) > 36 && bank(p) < -1.5) { put(p.x, -1.2, p.z, 0); n++; } }
  for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 7; put(Math.cos(a) * d, CONE.lava + 1, Math.sin(a) * d, 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), 190);
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: uniforms(), transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `uniform float uTime, uDusk, uBreath; attribute vec3 aSeed; attribute float aKind; varying float vA, vK, vT;
      void main() {
        float speed = aKind > .5 ? .045 + .02 * aSeed.y : .10 + .16 * aSeed.y, t = fract(aSeed.x + uTime * speed); vec3 p = position;
        float high = aKind > .5 ? 25. : 4. + 9. * aSeed.z + .22 * max(0., position.y);
        p.y += high * t; p.x += (aKind > .5 ? 9. * t * t : 0.) + (.5 + 1.6 * t) * sin(uTime * (.5 + aSeed.y) + aSeed.z * 30.); p.z += (.5 + t) * cos(uTime * (.4 + aSeed.z) + aSeed.y * 30.);
        vec4 eye = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * eye; float size = aKind > .5 ? 5. + 8. * t : .16 + .16 * aSeed.z;
        gl_PointSize = clamp(size * projectionMatrix[1][1] * 540. / max(1., -eye.z), 1.6, 340.);
        vK = aKind; vT = t; vA = aKind > .5 ? smoothstep(0., .18, t) * (1. - t) * (1. - t) * (.40 + .45 * uBreath) : smoothstep(0., .08, t) * (1. - smoothstep(.55, 1., t)) * (.5 + .5 * sin(uTime * 9. + aSeed.x * 60.) * .5 + .2) * (.55 + .45 * uDusk);
      }`,
    fragmentShader: `uniform float uDusk; varying float vA, vK, vT;
      void main() {
        float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; float a = vA * (1. - smoothstep(.1, 1., d));
        if (vK > .5) { vec3 c = mix(vec3(.95, .34, .09), mix(vec3(.24, .21, .22), vec3(.085, .07, .10), uDusk), smoothstep(0., .32, vT + .25 * (.5 - gl_PointCoord.y))); gl_FragColor = vec4(c * a, a); }
        else gl_FragColor = vec4(vec3(2.1, .78, .14) * a, 0.);
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = 7; return m;
}

/** One column of basalt with six sides, its top a little worn. */
export function hexagon(seed = 3) {
  const g = new Geo(620 + seed), r = 0.93, side = ['#453d42', '#3b3439', '#4f464a'], top = ['#6a5f62', '#756a6b', '#5f5558'][seed % 3];
  const at = (i: number, q: number, y: number) => [Math.sin(i * Math.PI / 3) * q, y, Math.cos(i * Math.PI / 3) * q];
  for (let i = 0; i < 6; i++) { g.quad(at(i, r, -1.5), at(i + 1, r, -1.5), at(i + 1, r, -0.1), at(i, r, -0.1), side[i % 3]); g.quad(at(i, r, -0.1), at(i + 1, r, -0.1), at(i + 1, r - 0.14, 0), at(i, r - 0.14, 0), '#857a79'); g.tri([0, -0.02, 0], at(i, r - 0.14, 0), at(i + 1, r - 0.14, 0), top, 0.94 + 0.12 * (i % 2)); }
  return g.build();
}

/** The causeway of a ford: columns that rise out of the lava when the dragon breathes out, those at the banks first. */
class Causeway {
  readonly mesh: THREE.InstancedMesh; private cols: { x: number; z: number; y: number; late: number; turn: number }[] = []; private was = -1; private o = new THREE.Object3D();
  constructor(f: Bridge, seed: number) {
    const r = rng(77 + seed), dx = 1.66, dz = 1.44;
    for (let j = -12; j <= 12; j++) for (let i = -6; i <= 6; i++) {
      const x = f.x + (i + (j & 1 ? 0.5 : 0)) * dx, z = f.z + j * dz, d = bank({ x, z }); if (Math.abs(x - f.x) > f.w / 2 + 0.5 || Math.abs(z - f.z) > f.len / 2 || d > 1.2) continue;
      // A ragged edge: some columns beside the way stay under.
      const edge = Math.abs(x - f.x) > f.w / 2 - 0.9; if (edge && r() < 0.35) continue;
      this.cols.push({ x, z, y: CRUST_Y + (r() - 0.5) * 0.14 - (edge ? 0.22 + r() * 0.2 : 0), late: Math.min(1, Math.max(0, -d) / 7) * 0.45 + r() * 0.2, turn: Math.floor(r() * 6) * Math.PI / 3 + (r() - 0.5) * 0.07 });
    }
    this.mesh = new THREE.InstancedMesh(hexagon(seed), solidMat(), this.cols.length); this.mesh.castShadow = false; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.set(0);
  }
  set(firm: number) {
    const k = Math.round(firm * 200) / 200; if (k === this.was) return; this.was = k; this.mesh.visible = k > 0;
    this.cols.forEach((c, i) => { const t = Math.max(0, Math.min(1, (k - c.late * 0.75) / 0.42)), e = t * t * (3 - 2 * t); this.o.position.set(c.x, SUNK + (c.y - SUNK) * e, c.z); this.o.rotation.set((1 - e) * 0.3 * Math.sin(i), c.turn, (1 - e) * 0.3 * Math.cos(i * 1.7)); this.o.updateMatrix(); this.mesh.setMatrixAt(i, this.o.matrix); });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Basins of chalk, one above the other, each with a scalloped rim. The warm water runs over from the top one down to the pool. */
export function terraces(seed = 0) {
  const g = new Geo(640 + seed), r = rng(41 + seed), water: number[] = [], rim: number[] = [], drop: number[] = [], run: number[] = [], N = 60;
  const tiers = [{ r: 9.6, y: -0.55 }, { r: 7.7, y: 0.35 }, { r: 6, y: 1.35 }, { r: 4.5, y: 2.45 }, { r: 3.1, y: 3.6 }, { r: 1.8, y: 4.7 }].map((t, i) => ({ ...t, x: Math.sin(i * 2.1 + seed) * 0.55 * i * 0.5, z: Math.cos(i * 1.7 + seed) * 0.5 * i * 0.5, a: r() * 6, b: r() * 6 }));
  tiers.forEach((t, i) => {
    const out = (a: number, q = 1, y = 0) => { const lobes = 1 + 0.075 * Math.sin(5 * a + t.a) + 0.05 * Math.sin(9 * a + t.b) + 0.03 * Math.abs(Math.sin(14 * a)), d = t.r * lobes * q; return [t.x + Math.cos(a) * d, t.y + y, t.z + Math.sin(a) * d]; }, low = i ? tiers[i - 1].y - t.y - 0.15 : -1.2;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2, b = ((k + 1) / N) * Math.PI * 2, rib = k % 3 === 0 ? 0.9 : 1, tone = ['#f4ead9', '#ecdcc2', '#f8f1e4', '#e6cfae'][(k + i) % 4], stain = ['#dca878', '#c98f63', '#e3bd8f'][(k * 7 + i) % 3];
      // The wall bulges under the rim like wax that has run down.
      g.quad(out(b, 1.03, 0.16), out(a, 1.03, 0.16), out(a, 1.06, low * 0.45), out(b, 1.06, low * 0.45), tone, rib); g.quad(out(b, 1.06, low * 0.45), out(a, 1.06, low * 0.45), out(a, 1.0, low), out(b, 1.0, low), i ? stain : tone, rib * 0.94);
      g.quad(out(b, 0.91, 0.17), out(a, 0.91, 0.17), out(a, 1.03, 0.16), out(b, 1.03, 0.16), '#fffaf0'); g.quad(out(b, 0.89, -0.1), out(a, 0.89, -0.1), out(a, 0.91, 0.17), out(b, 0.91, 0.17), '#e9dcc4');
      water.push(t.x, t.y + 0.07, t.z, ...out(b, 0.91, 0.07), ...out(a, 0.91, 0.07)); rim.push(0, 1, 1);
      // Thin veils of water over every other lobe.
      if (i && Math.sin(5 * a + t.a) > 0.35 + 0.25 * r()) { const A = out(a, 1.045, 0.2), B = out(b, 1.045, 0.2), C = out(b, 1.085, low + 0.2), D = out(a, 1.085, low + 0.2); drop.push(...B, ...A, ...D, ...B, ...D, ...C); run.push(a * 4, 0, a * 4 - 0.4, 0, a * 4 - 0.4, 1, a * 4, 0, a * 4 - 0.4, 1, a * 4, 1); }
    }
  });
  const pool = new THREE.BufferGeometry(); pool.setAttribute('position', new THREE.Float32BufferAttribute([...water, ...drop], 3)); pool.setAttribute('aRim', new THREE.Float32BufferAttribute([...rim.flatMap((v) => [v, 0, 0]), ...Array.from({ length: run.length / 2 }, (_, i) => [run[i * 2], run[i * 2 + 1], 1]).flat()], 3));
  return { body: g.build(), pool };
}
export const poolMat = () => new THREE.ShaderMaterial({
  uniforms: uniforms(), transparent: true, side: THREE.DoubleSide,
  vertexShader: 'attribute vec3 aRim; varying vec3 vW, vR; void main() { vR = aRim; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `varying vec3 vW, vR; ${VIS_GLSL} ${LAVA_GLSL}
    void main() {
      vec3 c; float a = 1.;
      if (vR.z > .5) { float s = lvN(vec2(vR.x * 5., vR.y * 2.2 - uTime * 1.5)); c = mix(vec3(.42, .80, .80), vec3(.97, 1., .98), smoothstep(.35, .8, s)); a = smoothstep(.25, .7, s) * .8; }
      else {
        float w = lvN(vW.xz * 1.5 + vec2(uTime * .22, -uTime * .16)), v = lvN(vW.xz * 3.4 - vec2(uTime * .3, 0.));
        c = mix(vec3(.05, .42, .50), vec3(.34, .80, .74), smoothstep(.15, .98, vR.x + .2 * (w - .5))); c += vec3(.24, .26, .22) * smoothstep(.66, .84, w * .55 + v * .45); c = mix(c, vec3(.93, .95, .88), smoothstep(.90, 1., vR.x + .08 * (v - .5)));
      }
      c *= mix(vec3(1.), vec3(.30, .42, .60), uDusk); gl_FragColor = vec4(dusk(c, vW), a);
      #include <colorspace_fragment>
    }`,
});
/** Steam over the basins. */
function steam(at: THREE.Vector3[]) {
  const r = rng(333), pos: number[] = [], seed: number[] = []; for (const p of at) for (let i = 0; i < 15; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 9; pos.push(p.x + Math.cos(a) * d, 0.2 + (1 - d / 9) * 4.4, p.z + Math.sin(a) * d); seed.push(r(), r(), r()); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: uniforms(), transparent: true, depthWrite: false,
    vertexShader: `uniform float uTime; attribute vec3 aSeed; varying float vA; void main() { float t = fract(aSeed.x + uTime * (.05 + .05 * aSeed.y)); vec3 p = position + vec3(2.2 * t * sin(aSeed.z * 20. + uTime * .2) + 1.5 * t, 6.5 * t, 1.5 * t * cos(aSeed.y * 20.)); vec4 eye = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * eye; gl_PointSize = clamp((2.2 + 4.5 * t) * projectionMatrix[1][1] * 540. / max(1., -eye.z), 1., 260.); vA = smoothstep(0., .2, t) * (1. - t) * .20; }`,
    fragmentShader: `uniform float uDusk; varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(mix(vec3(.93, .97, .98), vec3(.42, .48, .68), uDusk), vA * (1. - smoothstep(.0, 1., d)));
      #include <colorspace_fragment>
    }`,
  })); m.renderOrder = 6; return m;
}

/** Everything that moves on the land of the volcano. */
export class Volcano {
  readonly group = new THREE.Group(); /** Time of the match, or null while nobody plays. */ clock: number | null = null; private ways: Causeway[]; private idle = 0; private beast = dragon(); private awake = 0;
  constructor(ground: (x: number, z: number) => number) {
    this.ways = FORDS.map((f, i) => new Causeway(f, i)); this.group.add(melt(ground), sparks(), ...this.ways.map((w) => w.mesh));
    const springs = LAKES.filter((l) => Math.abs(l[0].z) > H / 4).map((l) => new THREE.Vector3(l.reduce((n, p) => n + p.x, 0) / l.length, 0, l.reduce((n, p) => n + p.z, 0) / l.length));
    springs.forEach((p, i) => { const t = terraces(i), body = new THREE.Mesh(t.body, solidMat()), pool = new THREE.Mesh(t.pool, poolMat()); body.castShadow = body.receiveShadow = true; for (const m of [body, pool]) { m.position.copy(p); m.position.y = -0.2; } pool.renderOrder = 2; this.group.add(body, pool); });
    this.group.add(steam(springs));
    const top = ground(0, CONE.rim), d = this.beast.root; d.position.set(0, Math.max(top, ground(0, CONE.rim + 2)) + 0.35, CONE.rim - 0.3); d.scale.setScalar(1.25); this.group.add(d);
  }
  /** Without a match the fords follow the clock of the page, so that the picture behind the menu breathes as well. */
  update(dt: number) {
    this.idle += dt; const t = this.clock ?? 100 + this.idle;
    // It wakes when a crossing sets or melts, and dozes off again.
    const busy = FORDS.some((_, i) => { const c = crust(i, t); return c.open ? c.left < 5 || c.left > CFG.siege.crust.open - 9 : c.left < 5; });
    this.awake += ((busy ? 1 : 0) - this.awake) * Math.min(1, dt * 1.1); CRUST.uBreath.value = this.awake; this.beast.update(this.idle, this.awake);
    FORDS.forEach((_, i) => { const k = crust(i, t).firm; this.ways[i].set(k); if (i) CRUST.uCrust.value.y = k; else CRUST.uCrust.value.x = k; });
  }
}

/** A bridge of black basalt over the lava: two ribbed vaults, a deck of six-sided stones, posts with chains between them, and a bowl of fire at each corner. */
export function lavaBridge(g: Geo, b: Bridge): void {
  const h = b.len / 2 + 0.4, edge = b.w / 2 + 0.55, deck = (z: number) => 1.5 - 1.15 * (z / h) ** 2, r = rng(91 + Math.round(b.x));
  const dark = '#45352f', mid = '#5d483f', pale = '#8a7060', iron = '#2e2b31', hot = '#a8401c';
  // Vaults, glowing from below where the heat reaches them.
  for (const s of [-1, 1]) for (let i = 0; i < 12; i++) {
    const at = (k: number, o: number) => { const t = Math.PI * k / 12, m = s * h / 2; return [m - (h / 2 - 0.5 + o * 0.5) * Math.cos(t), -1.7 + (deck(m - h / 2 * Math.cos(t)) + 0.95 + o * 0.4) * Math.sin(t)]; };
    const [za, ya] = at(i, 0), [zb, yb] = at(i + 1, 0), [zc, yc] = at(i, 1), [zd, yd] = at(i + 1, 1), key = i === 5 || i === 6;
    g.quad([-edge, ya, za], [edge, ya, za], [edge, yb, zb], [-edge, yb, zb], hot, 0.5 + 0.5 * Math.abs(i - 5.5) / 5.5);
    for (const q of [-1, 1]) { const x = q * edge, A = [x, ya, za], B = [x, yc, zc], C = [x, yd, zd], D = [x, yb, zb], E = [x, deck(zc) - 0.03, zc], F = [x, deck(zd) - 0.03, zd], tone = key ? pale : i % 2 ? mid : dark; if (q > 0) { g.quad(A, B, C, D, tone); g.quad(B, E, F, C, '#4f3e36'); } else { g.quad(D, C, B, A, tone); g.quad(C, F, E, B, '#4a4146'); } }
  }
  g.box(edge * 2, 2.6, 1.3, dark, 0, -0.7, 0); for (const s of [-1, 1]) g.box(edge * 2 - 0.02, 2.2, 1, dark, 0, -0.75, s * (h - 0.5));
  // Six-sided stones of the deck over a bed of mortar.
  const n = 18; for (let i = 0; i < n; i++) { const a = h * (2 * i / n - 1), c = h * (2 * (i + 1) / n - 1); g.quad([-edge, deck(a) - 0.06, a], [-edge, deck(c) - 0.06, c], [edge, deck(c) - 0.06, c], [edge, deck(a) - 0.06, a], '#4a2a1c'); }
  const q = 0.72, dx = q * Math.sqrt(3), dz = q * 1.5; for (let j = -Math.ceil(h / dz); j <= Math.ceil(h / dz); j++) for (let i = -6; i <= 6; i++) {
    const x = (i + (j & 1 ? 0.5 : 0)) * dx, z = j * dz; if (Math.abs(x) > edge - 0.45 || Math.abs(z) > h - 0.35) continue; const tone = ['#75645e', '#675650', '#807068', '#6d5c56'][Math.floor(r() * 4)], y = deck(z) + r() * 0.02;
    for (let k = 0; k < 6; k++) { const p = (m: number) => { const Z = z + Math.cos(m * Math.PI / 3) * (q - 0.05); return [x + Math.sin(m * Math.PI / 3) * (q - 0.05), y + deck(Z) - deck(z), Z]; }; g.tri([x, y, z], p(k), p(k + 1), tone, 0.96 + 0.08 * (k % 2)); }
  }
  // Posts, and chains that sag from one to the next.
  const posts = 6; for (const s of [-1, 1]) {
    const x = s * (edge - 0.02), z = (i: number) => -h + 0.5 + (2 * h - 1) * i / posts;
    for (let i = 0; i <= posts; i++) { const y = deck(z(i)), end = i === 0 || i === posts; if (end) continue; g.loft([[x, y - 0.5, z(i), 0.34, 0.34], [x, y + 0.9, z(i), 0.25, 0.25], [x, y + 1.25, z(i), 0.03, 0.03]], 4, i % 2 ? mid : dark); }
    for (let i = 0; i < posts; i++) { const a = z(i), c = z(i + 1), links = 9; for (let k = 0; k < links; k++) { const t = (k + 0.5) / links, zz = a + (c - a) * t, y = deck(zz) + 0.86 - 0.34 * Math.sin(Math.PI * t); g.box(k % 2 ? 0.15 : 0.06, k % 2 ? 0.06 : 0.15, 0.27, iron, x, y, zz, [(Math.cos(Math.PI * t) * 0.34 * Math.PI) / (c - a), 0, 0]); } }
    for (const e of [-1, 1]) g.at(x, deck(e * (h - 0.5)), e * (h - 0.5), 0, () => {
      g.loft([[0, -1.6, 0, 0.85, 0.85], [0, 0.2, 0, 0.66, 0.66], [0, 1.5, 0, 0.44, 0.44]], 6, dark); g.cyl(0.62, 0.4, 0.3, 6, pale, 0, 1.62, 0); g.cyl(0.66, 0.34, 0.5, 8, iron, 0, 2, 0);
      g.lump(0.42, '#221a1a', 0, 2.24, 0, 0.1, 1, 0.5); g.shine(() => { for (let k = 0; k < 5; k++) { const a = k * 1.257, d = k ? 0.2 : 0, tall = k ? 0.55 + 0.12 * (k % 3) : 1.05; g.loft([[Math.cos(a) * d, 2.2, Math.sin(a) * d, 0.2], [Math.cos(a) * d * 1.1, 2.2 + tall * 0.45, Math.sin(a) * d * 1.1, 0.17], [Math.cos(a + 1) * d * 0.7, 2.2 + tall, Math.sin(a + 1) * d * 0.7, 0.01]], 5, k ? '#ff7a1c' : '#ffc24a'); } });
      // Dragon claws hold the bowl.
      for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5, cx = Math.cos(a), cz = Math.sin(a); g.loft([[cx * 0.42, 1.55, cz * 0.42, 0.11], [cx * 0.76, 1.95, cz * 0.76, 0.1], [cx * 0.7, 2.42, cz * 0.7, 0.025]], 5, '#8a5a34'); }
    });
  }
}
