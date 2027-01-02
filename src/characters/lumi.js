import * as THREE from 'three';
import { PALETTE, clay, glossy, glow, bubbleFilm, blobShadowTexture } from '../scenes/materials.js';
import { add, group, sphere, capsule, rbox, torus, cylinder, starMesh, plane } from '../scenes/primitives.js';
import { createMouth } from './mouth.js';

const TAU = Math.PI * 2;

/**
 * LUMI — curious, warm 4-year-old girl.
 * Original character design: plum space buns with sunny scrunchies, yellow tee,
 * teal overalls with a heart pocket, coral sneakers, big glossy brown eyes.
 */
export class Lumi {
  constructor() {
    this.root = group('Lumi');
    this.baseX = -0.78;
    this.baseZ = 0.08;
    this.root.position.set(this.baseX, 0, this.baseZ);
    this.seed = 123; // semilla para animaciones deterministas propias

    // Soft fake contact shadow (in addition to real shadow maps).
    const shadowMat = new THREE.MeshBasicMaterial({
      map: blobShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    this.shadow = plane(2.1, 1.3, shadowMat, { rot: [-Math.PI / 2, 0, 0], pos: [0, 0.012, 0] });
    this.shadow.renderOrder = 1;
    this.root.add(this.shadow);

    this.body = group('LumiBody');
    this.root.add(this.body);

    this._buildLegs();
    this._buildTorso();
    this._buildArms();
    this._buildHead();

    this.root.traverse((o) => {
      if (o.isMesh && o.material && o.material.transparent !== true) o.castShadow = true;
    });
  }

  _buildLegs() {
    const skin = clay(PALETTE.skin, { roughness: 0.55 });
    const teal = clay(PALETTE.teal, { roughness: 0.5 });
    const tealDeep = clay(PALETTE.tealDeep, { roughness: 0.5 });
    const shoe = glossy(PALETTE.coral, { roughness: 0.22 });
    const sole = clay(PALETTE.cream, { roughness: 0.6 });

    for (const side of [-1, 1]) {
      const leg = group('leg', [side * 0.185, 0, 0.02]);
      // rolled-up overall leg
      add(leg, capsule(0.118, 0.26, teal), [0, 0.47, 0]);
      add(leg, torus(0.12, 0.032, tealDeep), [0, 0.33, 0], [Math.PI / 2, 0, 0]);
      // little shin
      add(leg, capsule(0.085, 0.16, skin), [0, 0.27, 0]);
      // sneaker: chunky rounded shoe with a cream sole
      add(leg, sphere(0.17, shoe, { scale: [1.08, 0.72, 1.42] }), [0, 0.125, 0.075]);
      add(leg, rbox(0.345, 0.07, 0.5, 0.035, sole), [0, 0.045, 0.075]);
      // tiny cream toe cap + lace
      add(leg, sphere(0.082, sole, { scale: [1.15, 0.6, 0.85] }), [0, 0.135, 0.29]);
      add(leg, rbox(0.17, 0.035, 0.045, 0.017, sole), [0, 0.2, 0.19]);
      this.body.add(leg);
    }
  }

  _buildTorso() {
    const teal = clay(PALETTE.teal, { roughness: 0.5 });
    const tealDeep = clay(PALETTE.tealDeep, { roughness: 0.5 });
    const yellow = clay(PALETTE.yellow, { roughness: 0.55 });
    const cream = clay(PALETTE.cream, { roughness: 0.6 });
    const sun = glossy(PALETTE.sunDeep, { roughness: 0.25 });

    // yellow tee tummy & shoulders
    add(this.body, sphere(0.37, yellow, { scale: [0.98, 0.74, 0.84] }), [0, 1.14, 0.0]);
    // overalls: rounded teal tummy
    add(this.body, sphere(0.39, teal, { scale: [0.99, 0.9, 0.82] }), [0, 0.83, 0.0]);
    // overalls bib
    const bib = rbox(0.46, 0.36, 0.14, 0.075, teal);
    add(this.body, bib, [0, 0.99, 0.225], [-0.06, 0, 0]);
    // bib pocket with a tiny cream heart patch (rounded box + two spheres)
    const pocket = rbox(0.25, 0.17, 0.05, 0.04, tealDeep);
    add(this.body, pocket, [0, 0.94, 0.295], [-0.06, 0, 0]);
    const heartMat = glossy(PALETTE.coral, { roughness: 0.3 });
    const heart = group('heartPatch', [0, 0.955, 0.327]);
    heart.rotation.x = -0.06;
    add(heart, sphere(0.04, heartMat), [-0.032, 0.015, 0]);
    add(heart, sphere(0.04, heartMat), [0.032, 0.015, 0]);
    add(heart, sphere(0.052, heartMat, { scale: [1, 1.05, 0.55] }), [0, -0.02, 0], [0, 0, Math.PI / 4]);
    this.body.add(heart);
    // straps
    for (const side of [-1, 1]) {
      add(this.body, rbox(0.085, 0.36, 0.07, 0.032, teal), [side * 0.175, 1.21, 0.225], [-0.14, side * -0.08, side * -0.06]);
      add(this.body, sphere(0.048, sun, { scale: [1, 1, 0.55] }), [side * 0.16, 1.105, 0.31]);
    }
    // cream collar peeking from tee
    add(this.body, torus(0.145, 0.04, cream), [0, 1.39, 0.03], [Math.PI / 2, 0, 0]);
    // neck
    add(this.body, capsule(0.11, 0.1, clay(PALETTE.skin)), [0, 1.48, 0]);

    // little rounded backpack straps peeking (colour accent)
    add(this.body, rbox(0.3, 0.28, 0.08, 0.04, clay(PALETTE.sun, { roughness: 0.6 })), [0, 1.08, -0.3]);
  }

  _buildArms() {
    const yellow = clay(PALETTE.yellow, { roughness: 0.55 });
    const skin = clay(PALETTE.skin, { roughness: 0.55 });
    const cream = glossy(PALETTE.cream, { roughness: 0.3 });
    const coral = glossy(PALETTE.coral, { roughness: 0.25 });

    this.arms = {};
    for (const side of [-1, 1]) {
      const arm = group('arm', [side * 0.39, 1.3, 0.0]);
      // short puffy sleeve
      add(arm, sphere(0.135, yellow, { scale: [1, 1.05, 1] }), [side * 0.02, -0.02, 0]);
      add(arm, capsule(0.092, 0.16, yellow), [side * 0.04, -0.14, 0]);
      // forearm
      add(arm, capsule(0.076, 0.22, skin), [side * 0.05, -0.36, 0.01]);
      // rounded hand
      add(arm, sphere(0.108, skin, { scale: [1, 0.95, 0.92] }), [side * 0.055, -0.56, 0.02]);
      // tiny thumb bump
      add(arm, sphere(0.045, skin), [side * 0.13, -0.53, 0.055]);
      // cuff bracelet
      add(arm, torus(0.078, 0.022, cream), [side * 0.052, -0.46, 0.012], [Math.PI / 2, 0, 0]);
      this.body.add(arm);
      this.arms[side < 0 ? 'L' : 'R'] = arm;
    }

    // Bubble wand in the right hand (shown while Lumi blows bubbles).
    const wand = group('wand', [0.055, -0.56, 0.06]);
    add(wand, cylinder(0.022, 0.022, 0.38, clay(PALETTE.cream, { roughness: 0.5 })), [0, -0.19, 0]);
    add(wand, torus(0.105, 0.032, coral), [0, -0.43, 0]);
    add(wand, torus(0.072, 0.012, cream), [0, -0.43, 0]);
    add(wand, sphere(0.028, glossy(PALETTE.sun, { roughness: 0.2 })), [0, 0.03, 0]);
    // a film of soapy bubble inside the wand ring
    const film = new THREE.Mesh(new THREE.CircleGeometry(0.085, 24), bubbleFilm(0xbfefff, 0.35));
    film.position.set(0, -0.43, 0);
    wand.add(film);
    wand.visible = false;
    this.wand = wand;
    this.arms.R.add(wand);
  }

  _buildHead() {
    this.head = group('LumiHead', [0, 1.74, 0]);
    this.head.rotation.order = 'YXZ';
    this.body.add(this.head);

    const skin = clay(PALETTE.skin, { roughness: 0.52, sheen: 0.45 });
    const skinLight = clay(PALETTE.skinLight, { roughness: 0.55 });
    const hair = clay(PALETTE.hair, { roughness: 0.48, clearcoat: 0.42, sheen: 0.5 });
    const hairLight = clay(PALETTE.hairLight, { roughness: 0.45, clearcoat: 0.45 });
    const white = glossy(PALETTE.white, { roughness: 0.06, clearcoat: 1 });
    const brown = glossy(0x7d4427, { roughness: 0.08, clearcoat: 1, emissive: 0x3a1c0c, emissiveIntensity: 0.25 });
    const pupilMat = glossy(0x1a0d20, { roughness: 0.05, clearcoat: 1 });
    const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const blushMat = clay(PALETTE.blush, { roughness: 0.8, clearcoat: 0, sheen: 0, transparent: true, opacity: 0.58 });

    // back hair volume
    add(this.head, sphere(0.592, hair, { seg: 40 }), [0, 0.07, -0.085], [0, 0, 0], [1.03, 0.99, 0.95]);
    // head
    add(this.head, sphere(0.56, skin, { seg: 44 }), [0, 0, 0], [0, 0, 0], [1.03, 0.97, 0.98]);

    // ears
    for (const side of [-1, 1]) {
      add(this.head, sphere(0.105, skin, { scale: [0.55, 1, 0.8] }), [side * 0.555, 0.0, 0.005]);
      add(this.head, sphere(0.06, clay(0xffb59c), { scale: [0.4, 1, 0.8] }), [side * 0.6, 0.0, 0.02]);
    }

    // ---------------- Eyes ----------------
    this.eyes = {};
    for (const side of [-1, 1]) {
      const eye = group('eye', [side * 0.215, 0.085, 0.492]);
      // sclera
      add(eye, sphere(0.13, white, { seg: 28 }), [0, 0, 0], [0, 0, 0], [1.0, 1.13, 0.56]);
      // iris / pupil / highlights grouped so gaze can shift together
      const gaze = group('gaze');
      add(gaze, sphere(0.078, brown, { seg: 24 }), [0, 0, 0.062], [0, 0, 0], [1.0, 1.08, 0.36]);
      add(gaze, sphere(0.046, pupilMat, { seg: 20 }), [0, 0, 0.084], [0, 0, 0], [1.0, 1.08, 0.3]);
      const hl1 = sphere(0.023, highlightMat, { cast: false, receive: false }), hl2 = sphere(0.011, highlightMat, { cast: false, receive: false });
      hl1.position.set(-0.026, 0.04, 0.097);
      hl2.position.set(0.03, -0.024, 0.097);
      gaze.add(hl1, hl2);
      eye.add(gaze);
      this.head.add(eye);

      this.eyes[side < 0 ? 'L' : 'R'] = { group: eye, gaze };

      // eyebrow (a soft rounded capsule)
      const brow = capsule(0.022, 0.105, hair, { radialSeg: 12, capSeg: 6 });
      brow.rotation.z = Math.PI / 2 + side * -0.12;
      brow.position.set(side * 0.215, 0.285, 0.492);
      brow.userData.baseZ = brow.rotation.z;
      brow.userData.baseY = 0.285;
      brow.userData.side = side;
      this.head.add(brow);
      this.eyes[side < 0 ? 'L' : 'R'].brow = brow;
    }

    // ---------------- Nose & cheeks ----------------
    add(this.head, sphere(0.043, clay(0xffb693, { roughness: 0.55 }), { scale: [1, 0.88, 0.8] }), [0, -0.028, 0.58]);

    for (const side of [-1, 1]) {
      const cheek = add(this.head, sphere(0.115, blushMat, { cast: false, scale: [1.12, 0.78, 0.24] }), [side * 0.355, -0.125, 0.43]);
      cheek.rotation.y = side * 0.5;
      // tiny freckle trio
      const freckleMat = clay(0xd98563, { roughness: 0.8 });
      for (let i = 0; i < 3; i++) {
        add(this.head, sphere(0.012, freckleMat, { cast: false }), [side * (0.33 + i * 0.035), -0.105 - (i % 2) * 0.028, 0.497 - Math.abs(i - 1) * 0.012]);
      }
    }

    // ---------------- Mouth ----------------
    this.mouth = createMouth({ width: 0.47, height: 0.235 });
    this.mouth.mesh.position.set(0, -0.195, 0.573);
    this.mouth.mesh.rotation.x = -0.05;
    this.head.add(this.mouth.mesh);

    // ---------------- Hair: bangs, side locks, space buns ----------------
    const bangs = [
      [-0.38, 0.37, 0.34, 0.17, 0.62, 0.44, 0.42],
      [-0.2, 0.435, 0.415, 0.18, 0.6, 0.42, 0.2],
      [0.0, 0.465, 0.45, 0.19, 0.56, 0.4, 0.0],
      [0.2, 0.435, 0.415, 0.18, 0.6, 0.42, -0.2],
      [0.38, 0.37, 0.34, 0.17, 0.62, 0.44, -0.42],
    ];
    for (const [x, y, z, r, sy, sz, ry] of bangs) {
      add(this.head, sphere(r, hair, { seg: 24, scale: [1.05, sy, sz] }), [x, y, z], [0, ry, 0]);
    }
    // side locks framing the face
    for (const side of [-1, 1]) {
      add(this.head, capsule(0.085, 0.27, hair, { scale: [1, 1, 0.72] }), [side * 0.49, -0.03, 0.16], [0.12, 0, side * 0.14]);
      add(this.head, sphere(0.115, hair, { scale: [0.9, 1, 0.8] }), [side * 0.47, 0.19, 0.27], [0, side * 0.3, 0]);
    }
    // space buns + sunny scrunchies + a little star clip
    for (const side of [-1, 1]) {
      add(this.head, sphere(0.235, hair, { seg: 32, scale: [1, 0.96, 1] }), [side * 0.37, 0.57, -0.035]);
      add(this.head, sphere(0.17, hairLight, { seg: 24, scale: [0.9, 0.55, 0.4] }), [side * 0.37, 0.68, 0.11]);
      add(this.head, torus(0.13, 0.048, glossy(side < 0 ? PALETTE.sun : PALETTE.coral, { roughness: 0.3 })), [side * 0.35, 0.435, -0.01], [1.15, 0, side * 0.28]);
    }
    const starClip = starMesh(0.095, 0.035, glossy(PALETTE.sun, { roughness: 0.25 }), { pos: [0.55, 0.61, 0.1], rot: [0.1, 0.2, 0.35] });
    this.head.add(starClip);

    // subtle hair shine streaks on the crown
    add(this.head, sphere(0.2, hairLight, { cast: false, scale: [1.1, 0.18, 0.42] }), [-0.08, 0.525, 0.2], [0.25, 0, -0.2]);
  }

  /**
   * @param {number} t seconds (for idle oscillations)
   * @param {object} s performance state, see performance.js
   */
  update(t, s) {
    // Root placement + shadow
    this.root.position.x = this.baseX + (s.xOffset ?? 0);
    this.root.position.z = this.baseZ + (s.zOffset ?? 0);
    this.root.rotation.y = s.rootYaw ?? 0.06;
    const jump = s.jump ?? 0;
    this.shadow.material.opacity = THREE.MathUtils.clamp(0.56 - jump * 0.22, 0.18, 0.56);
    const sc = 1 - jump * 0.1;
    this.shadow.scale.setScalar(THREE.MathUtils.clamp(sc, 0.72, 1.05));

    // Squash & stretch around the feet + jumps + body lean
    const squash = s.squash ?? 0;
    this.body.position.y = jump + (s.bob ?? 0);
    this.body.scale.set(1 - squash * 0.55, 1 + squash * 0.9, 1 - squash * 0.55);
    this.body.rotation.z = s.lean ?? 0;
    this.body.rotation.x = s.leanX ?? 0;
    this.body.rotation.y = s.bodyTurn ?? 0;

    // Head
    this.head.rotation.z = s.headTilt ?? 0;
    this.head.rotation.x = s.headNod ?? 0;
    this.head.rotation.y = s.headTurn ?? 0;
    this.head.position.y = 1.74 + (s.headBob ?? 0);

    // Breathing (subtle chest rise/fall)
    const breath = Math.sin(t * 3.2 + this.seed * 0.7) * 0.025;
    this.body.position.y += breath;

    // Blinking (1 = closed) — más natural con pausa variable
    const blink = THREE.MathUtils.clamp(s.blink ?? 0, 0, 1);
    const eyeScale = Math.max(0.075, 1 - blink * 0.93);
    const happySquint = s.smileEyes ?? 0;
    for (const k of ['L', 'R']) {
      const e = this.eyes[k];
      e.group.scale.y = eyeScale * (1 - 0.18 * happySquint);
      e.group.scale.x = 1 + 0.04 * happySquint;
      const lx = THREE.MathUtils.clamp((s.look?.x ?? 0) * 0.035, -0.045, 0.045);
      const ly = THREE.MathUtils.clamp((s.look?.y ?? 0) * 0.022, -0.025, 0.025);
      e.gaze.position.set(lx, ly, 0);
    }
    // Eyebrows
    const brow = s.browRaise ?? 0;
    const browTilt = s.browTilt ?? 0;
    for (const k of ['L', 'R']) {
      const b = this.eyes[k].brow;
      const side = b.userData.side;
      b.position.y = b.userData.baseY + brow * 0.038;
      b.rotation.z = b.userData.baseZ + side * (brow * 0.1 + browTilt * 0.22);
    }

    // Mouth (lip-sync + expression with visemes)
    const m = s.mouth ?? { open: 0, smile: 0.85, width: 1, pucker: 0 };
    this.mouth.draw({
      open: m.open ?? 0,
      smile: m.smile ?? 0.85,
      width: m.width ?? 1,
      pucker: m.pucker ?? 0,
      viseme: m.viseme ?? null,
      tone: m.tone ?? 1,
    });

    // Arms: raise = lift sideways/up, fwd = swing forward, wave = oscillate
    const armState = s.arms ?? {};
    const waveT = s.waveT ?? t;
    for (const k of ['L', 'R']) {
      const arm = this.arms[k];
      const side = k === 'R' ? 1 : -1;
      const a = armState[k] ?? {};
      const raise = a.raise ?? 0.12;
      const fwd = a.fwd ?? 0.0;
      const wave = a.wave ?? 0;
      const twist = a.twist ?? 0;
      arm.rotation.z = side * raise - side * Math.sin(waveT * TAU * 2.1) * 0.26 * wave;
      arm.rotation.x = -fwd + Math.cos(waveT * TAU * 2.1) * 0.08 * wave;
      arm.rotation.y = twist;
    }
    this.wand.visible = !!s.showWand;
  }
}
