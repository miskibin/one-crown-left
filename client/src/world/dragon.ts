import * as THREE from 'three';
import { Geo, duskify, solidMat } from './geo.ts';

const hide = '#56282a', back = '#3c1f26', belly = '#b9773f', scale = '#6d3330', horn = '#ead9b4', claw = '#2b2428';

/** The dragon under the volcano, as far as anybody has ever seen it: a neck out of the lava, a head asleep on the rim and two paws that hold on to it.
 * Local +z looks down the slope. The head and the lower jaw are parts of their own. */
export function dragonParts() {
  const body = new Geo(711), head = new Geo(712), jaw = new Geo(713), eyes = new Geo(714);
  // The neck rises out of the melt in one bend, with plates along its back.
  const spine = [[1.6, -7.5, -9.5, 1.9, 1.8], [1.3, -4, -8, 1.95, 1.8], [0.7, -0.8, -6, 1.75, 1.6], [0.2, 1.1, -3.6, 1.5, 1.35], [0, 1.35, -1.4, 1.35, 1.15], [0, 1, 0.4, 1.2, 1]];
  body.loft(spine, 10, hide, belly, 0.16);
  for (let i = 0; i < 11; i++) {
    const t = (i / 11) * (spine.length - 1.3), k = Math.floor(t), f = t - k, p = spine[k].map((v, j) => v + (spine[k + 1][j] - v) * f), q = spine[k + 1], dx = q[1] - spine[k][1], dz = q[2] - spine[k][2], l = Math.hypot(dx, dz), ny = dz / l, nz = -dx / l, s = 0.75 + 0.45 * Math.sin((i / 11) * Math.PI);
    const at = (along: number, up: number, x = 0) => [p[0] + x, p[1] + (dx / l) * along + ny * up, p[2] + (dz / l) * along + nz * up], root = p[4] * 0.86, tip = at(-0.75 * s, root + 1.25 * s);
    for (const [a, b] of [[-0.14, 0.14], [0.14, -0.14]]) body.quad(at(0.5 * s, root, a), at(-0.5 * s, root, a), tip, at(0.3 * s, root + 0.5 * s, 0), b > 0 ? '#c85a2c' : '#a8441f');
  }
  // Scales in staggered rows, over the back and down both sides.
  const scales = (g: Geo, path: number[][], rows: number, size: number, from: number, to: number) => {
    for (let i = 0; i < rows; i++) {
      const t = from + (i / rows) * (to - from), k = Math.min(path.length - 2, Math.floor(t)), f = t - k, p = path[k].map((v, j) => v + (path[k + 1][j] - v) * f), q = path[k + 1], dy = q[1] - path[k][1], dz = q[2] - path[k][2], l = Math.hypot(dy, dz), ny = dz / l, nz = -dy / l;
      for (let j = -3; j <= 3; j++) {
        const a = (j + (i & 1 ? 0.5 : 0)) * 0.42; if (Math.abs(a) < 0.16) continue; const c = Math.cos(a), x = p[0] + Math.sin(a) * p[3], o = (v: number, w: number, h: number) => [x + w * c, p[1] + (dy / l) * v + ny * (c * p[4] + h), p[2] + (dz / l) * v + nz * (c * p[4] + h) ];
        const s = size * (0.85 + 0.3 * c), tip = o(-s * 0.9, 0, 0.13), e = o(s * 0.55, 0, 0.02), L = o(-s * 0.1, -s * 0.55, 0.05), R = o(-s * 0.1, s * 0.55, 0.05), tone = (i * 5 + j * 3) % 4 ? scale : '#86402f'; g.tri(e, R, tip, tone); g.tri(tip, L, e, tone); g.tri(e, tip, R, tone); g.tri(tip, e, L, tone);
      }
    }
  };
  scales(body, spine, 16, 0.5, 0.8, 4.9);
  // Paws: a broad foot over the edge, and four claws that dig in.
  for (const k of [-1, 1]) {
    body.loft([[k * 5, -6, -5.5, 1, 1], [k * 4.9, -1.7, -2.9, 0.95, 0.9], [k * 4.5, 0.1, -0.9, 0.85, 0.7], [k * 4.3, 0.15, 0.7, 0.95, 0.5], [k * 4.3, -0.2, 1.6, 0.8, 0.35]], 8, hide, belly, 0.16);
    scales(body, [[k * 4.9, -1.7, -2.9, 0.95, 0.9], [k * 4.5, 0.1, -0.9, 0.85, 0.7], [k * 4.3, 0.15, 0.7, 0.95, 0.5], [k * 4.3, -0.1, 1.4, 0.8, 0.35]], 7, 0.3, 0.9, 3);
    for (let i = 0; i < 4; i++) { const x = k * 4.3 + (i - 1.5) * 0.52; body.loft([[x, 0.02, 1.3, 0.3, 0.3], [x + (i - 1.5) * 0.12, -0.25, 2.2, 0.27, 0.26], [x + (i - 1.5) * 0.15, -0.8, 2.75, 0.17, 0.17]], 6, back); body.loft([[x + (i - 1.5) * 0.14, -0.7, 2.66, 0.17, 0.17], [x + (i - 1.5) * 0.17, -1.25, 3, 0.11, 0.11], [x + (i - 1.5) * 0.17, -1.75, 3, 0.015, 0.015]], 5, claw); }
  }
  // The head, from the nape to the nostrils.
  head.loft([[0, 0.1, -0.9, 1.15, 0.95], [0, 0.45, 0.2, 1.62, 1.05], [0, 0.4, 1.3, 1.55, 0.95], [0, 0.18, 2.5, 1.12, 0.66], [0, 0.1, 3.8, 0.98, 0.5], [0, 0.12, 4.7, 0.95, 0.52], [0, 0.02, 5.2, 0.55, 0.3]], 10, hide, undefined, 0.16);
  for (const k of [-1, 1]) {
    // Brows, horns that sweep back, a frill behind the jaw.
    head.loft([[k * 0.5, 1.2, 0.3, 0.3, 0.2], [k * 0.95, 1.28, 1.2, 0.36, 0.26], [k * 0.86, 0.92, 2.15, 0.2, 0.14]], 6, back);
    head.loft([[k * 0.85, 0.95, -0.1, 0.42, 0.42], [k * 1.35, 1.65, -1.2, 0.34, 0.34], [k * 1.75, 2.0, -2.5, 0.23, 0.23], [k * 1.8, 2.5, -3.7, 0.1, 0.1], [k * 1.65, 3.05, -4.4, 0.01, 0.01]], 7, horn);
    head.loft([[k * 1.35, 0.3, 0, 0.26, 0.26], [k * 2.0, 0.45, -0.9, 0.18, 0.18], [k * 2.4, 0.75, -1.8, 0.01, 0.01]], 6, horn);
    for (let i = 0; i < 3; i++) { const a = [k * 1.3, 0.2 - i * 0.28, 0.1], b = [k * 1.3, -0.08 - i * 0.28, 0.35], c = [k * (2.35 - i * 0.16), 0.1 - i * 0.42, -1.2 + i * 0.16]; if (k > 0) { head.tri(a, b, c, '#c85a2c'); head.tri(b, a, c, '#8e3a20'); } else { head.tri(b, a, c, '#c85a2c'); head.tri(a, b, c, '#8e3a20'); } }
    head.loft([[k * 0.48, 0.5, 4.45, 0.26, 0.2], [k * 0.52, 0.62, 4.85, 0.24, 0.2], [k * 0.48, 0.5, 5.15, 0.1, 0.08]], 6, back); head.ball(0.13, '#1a1113', k * 0.5, 0.56, 5.05, 1);
    for (let i = 0; i < 6; i++) { const z = 2 + i * 0.52, x = 1.0 - Math.max(0, i - 3) * 0.1; head.cone(0.1, i % 2 ? 0.42 : 0.3, 5, '#f6edd8', k * x, -0.38, z, [Math.PI, 0, 0]); }
    eyes.shine(() => eyes.ball(0.27, '#ffc22e', k * 1.12, 0.78, 1.5, 1, 0.8)); eyes.box(0.06, 0.36, 0.09, '#1b0f0e', k * 1.37, 0.78, 1.58, [0, k * 0.3, 0]);
  }
  for (let i = 0; i < 5; i++) head.cone(0.24 - i * 0.02, 0.85 - i * 0.11, 4, '#c85a2c', 0, 1.45 - i * 0.16, 0.1 + i * 0.62, [-0.5, 0, 0]);
  scales(head, [[0, 0.45, 0.2, 1.62, 1.05], [0, 0.4, 1.3, 1.55, 0.95], [0, 0.18, 2.5, 1.12, 0.66], [0, 0.1, 3.8, 0.98, 0.5], [0, 0.12, 4.7, 0.95, 0.52]], 12, 0.33, 0, 3.7);
  // The jaw turns about its joint under the ears.
  jaw.loft([[0, -0.15, -0.2, 1.1, 0.42], [0, -0.3, 1, 1.15, 0.42], [0, -0.3, 2.4, 0.85, 0.32], [0, -0.24, 3.8, 0.74, 0.27], [0, -0.16, 4.7, 0.45, 0.2]], 9, back, belly); jaw.shine(() => jaw.box(1, 0.05, 3.4, '#d8401a', 0, 0.06, 2.5, [0.02, 0, 0]));
  for (const k of [-1, 1]) for (let i = 0; i < 5; i++) jaw.cone(0.09, 0.34, 5, '#f6edd8', k * (0.74 - i * 0.05), 0.12, 2.2 + i * 0.5);
  return { body: body.build(), head: head.build(), jaw: jaw.build(), eyes: eyes.build() };
}

/** Sleeps, breathes, and wakes when the lava sets. `wake` goes from 0 to 1. */
export function dragon() {
  const q = dragonParts(), root = new THREE.Group(), skull = new THREE.Group(), lit = duskify(new THREE.MeshLambertMaterial({ vertexColors: true }), { alive: true }), mesh = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
  const jaw = mesh(q.jaw, lit), eyes = mesh(q.eyes, lit), lids = [-1, 1].map((k) => { const g = new Geo(715); g.ball(0.31, back, 0, 0, 0, 1, 0.84); const o = mesh(g.build(), solidMat()); o.position.set(k * 1.1, 0.78, 1.5); return o; });
  skull.add(mesh(q.head, solidMat()), jaw, eyes, ...lids); skull.position.set(0, 1, 0.4); jaw.position.set(0, -0.35, 0); root.add(mesh(q.body, solidMat()), skull);
  return { root, update(time: number, wake: number) {
    const sigh = Math.sin(time * 0.9) * (1 - wake), e = wake * wake * (3 - 2 * wake);
    skull.position.y = 1 + 0.06 * sigh + 0.75 * e; skull.rotation.set(0.20 + 0.012 * sigh - 0.34 * e, 0.28 * e * Math.sin(time * 0.55), 0.03 * Math.sin(time * 0.31)); jaw.rotation.x = 0.015 + 0.02 * Math.max(0, sigh) + e * (0.36 + 0.05 * Math.sin(time * 7));
    eyes.visible = wake > 0.03; for (const l of lids) { l.scale.y = Math.max(0.05, 1 - e * 0.95); l.position.y = 0.78 + 0.25 * e; }
  } };
}
