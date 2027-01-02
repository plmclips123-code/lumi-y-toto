import * as THREE from 'three';
import { PALETTE, clay, glossy, glow, blobShadowTexture } from '../scenes/materials.js';
import { add, group, sphere, capsule, rbox, torus, plane } from '../scenes/primitives.js';
import { createMouth } from './mouth.js';

const TAU = Math.PI * 2;

/**
 * TOTO — Lumi's friendly cloud-dragon pet.
 * Original character design: round mint fluff-ball with a cream muzzle and belly,
 * tiny star-tipped sprout antenna, little cloud wings, stubby paws and a wagging puff tail.
 */
export class Toto {
  constructor() {
    this.root = group('Toto');
    this.baseX = 0.86;
    this.baseZ = 0.12;
    this.root.position.set(this.baseX, 0, this.baseZ);
    this.root.scale.setScalar(1.13);
    this.seed = 456; // semilla para animaciones deterministas propias

    const shadowMat = new THREE.MeshBasicMaterial({
      map: blobShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    });
    this.shadow = plane(1.95, 1.25, shadowMat, { rot: [-Math.PI / 2, 0, 0], pos: [0, 0.012, 0] });
    this.shadow.renderOrder = 1;
    this.root.add(this.shadow);

    this.body = group('TotoBody');
    this.root.add(this.body);

    this._buildBody();
    this._buildFace();
    this._buildAntenna();
    this._buildWings();
    this._buildLimbs();

    this.root.traverse((o) => {
      if (o.isMesh && o.material && o.material.transparent !== true) o.castShadow = true;
    });
  }

  _buildBody() {
    const mint = clay(PALETTE.mint, { roughness: 0.56, clearcoat: 0.28, sheen: 0.5 });
    const mintLight = clay(PALETTE.mintLight, { roughness: 0.6, clearcoat: 0.2 });

    // Main round body
    add(this.body, sphere(0.5, mint, { seg: 40 }), [0, 0.68, 0], [0, 0, 0], [1.05, 0.97, 1.0]);

    // Fluffy cloud-like bumps around the silhouette
    const puffs = [
      [0.0, 1.085, -0.03, 0.2],
      [-0.25, 1.045, -0.03, 0.18],
      [0.25, 1.045, -0.03, 0.18],
      [-0.43, 0.925, -0.05, 0.165],
      [0.43, 0.925, -0.05, 0.165],
      [-0.505, 0.71, -0.08, 0.15],
      [0.505, 0.71, -0.08, 0.15],
      [-0.43, 0.49, -0.04, 0.155],
      [0.43, 0.49, -0.04, 0.155],
      [0.0, 0.85, -0.38, 0.225],
      [-0.3, 0.64, -0.32, 0.2],
      [0.3, 0.64, -0.32, 0.2],
      [0.0, 0.43, -0.3, 0.19],
    ];
    puffs.forEach(([x, y, z, r], i) => {
      add(this.body, sphere(r, i % 3 === 1 ? mintLight : mint, { seg: 24 }), [x, y, z]);
    });

    // Cream belly patch
    add(this.body, sphere(0.3, clay(PALETTE.cream, { roughness: 0.62, clearcoat: 0.15 }), { seg: 28 }), [0, 0.47, 0.355], [0, 0, 0], [1.08, 0.92, 0.5]);
    // soft tummy crease
    add(this.body, torus(0.12, 0.018, clay(0xf2d7bb, { roughness: 0.75 })), [0, 0.44, 0.505], [0, 0, 0]);

    // round ears / nubs
    const mintDeep = clay(PALETTE.mintDeep, { roughness: 0.55 });
    for (const side of [-1, 1]) {
      add(this.body, sphere(0.125, mintDeep, { scale: [1.0, 1.08, 0.74] }), [side * 0.37, 1.03, 0.03], [0, 0, side * -0.25]);
      add(this.body, sphere(0.07, clay(0xffc2d2, { roughness: 0.7, scale: [1.0, 1.05, 0.5] })), [side * 0.38, 1.035, 0.115], [0, 0, side * -0.25]);
    }
  }

  _buildFace() {
    const cream = clay(PALETTE.cream, { roughness: 0.6, clearcoat: 0.15 });
    const dark = glossy(0x122c37, { roughness: 0.06, clearcoat: 1 });
    const iris = glossy(0x2e9aa0, { roughness: 0.08, clearcoat: 1, emissive: 0x0d4b55, emissiveIntensity: 0.35 });
    const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const blushMat = clay(PALETTE.blush, { roughness: 0.8, clearcoat: 0, sheen: 0, transparent: true, opacity: 0.55 });
    const mintDeep = clay(PALETTE.mintDeep, { roughness: 0.55 });

    // cream muzzle
    add(this.body, sphere(0.235, cream, { seg: 32 }), [0, 0.6, 0.43], [0, 0, 0], [1.16, 0.8, 0.55]);

    // eyes
    this.eyes = {};
    for (const side of [-1, 1]) {
      const eye = group('eye', [side * 0.195, 0.835, 0.465]);
      add(eye, sphere(0.108, dark, { seg: 28 }), [0, 0, 0], [0, 0, 0], [1.0, 1.12, 0.55]);
      const gaze = group('gaze');
      add(gaze, sphere(0.078, iris, { seg: 22 }), [0, -0.012, 0.036], [0, 0, 0], [1.0, 1.05, 0.38]);
      add(gaze, sphere(0.052, dark, { seg: 20 }), [0, 0.002, 0.064], [0, 0, 0], [1.0, 1.08, 0.34]);
      const hl1 = sphere(0.03, highlightMat, { cast: false, receive: false });
      const hl2 = sphere(0.014, highlightMat, { cast: false, receive: false });
      hl1.position.set(-0.03, 0.046, 0.084);
      hl2.position.set(0.034, -0.026, 0.084);
      gaze.add(hl1, hl2);
      eye.add(gaze);
      this.body.add(eye);
      this.eyes[side < 0 ? 'L' : 'R'] = { group: eye, gaze };

      const brow = capsule(0.02, 0.09, mintDeep, { radialSeg: 10, capSeg: 6 });
      brow.rotation.z = Math.PI / 2 + side * -0.2;
      brow.position.set(side * 0.2, 1.01, 0.49);
      brow.userData.baseZ = brow.rotation.z;
      brow.userData.baseY = 1.01;
      brow.userData.side = side;
      this.body.add(brow);
      this.eyes[side < 0 ? 'L' : 'R'].brow = brow;
    }

    // cheeks
    for (const side of [-1, 1]) {
      const cheek = add(this.body, sphere(0.1, blushMat, { cast: false, scale: [1.12, 0.78, 0.24] }), [side * 0.345, 0.655, 0.36]);
      cheek.rotation.y = side * 0.55;
    }

    // tiny nostrils on the muzzle
    for (const side of [-1, 1]) {
      add(this.body, sphere(0.016, clay(0xc99b82, { roughness: 0.75 }), { cast: false, scale: [1, 0.8, 0.5] }), [side * 0.035, 0.64, 0.552]);
    }

    // mouth
    this.mouth = createMouth({ width: 0.35, height: 0.175, canvasW: 256, canvasH: 128 });
    this.mouth.mesh.position.set(0, 0.558, 0.548);
    this.mouth.mesh.rotation.x = -0.03;
    this.body.add(this.mouth.mesh);
  }

  _buildAntenna() {
    const stem = clay(PALETTE.leafDeep, { roughness: 0.5 });
    const leaf = clay(0x7be0a8, { roughness: 0.5, sheen: 0.4 });
    this.antenna = group('antenna', [0, 1.14, -0.02]);
    add(this.antenna, capsule(0.034, 0.26, stem), [0, 0.15, 0]);
    add(this.antenna, sphere(0.105, leaf, { scale: [1.25, 0.42, 0.45] }), [-0.115, 0.25, 0.0], [0, 0, 0.55]);
    add(this.antenna, sphere(0.09, leaf, { scale: [1.25, 0.42, 0.45] }), [0.1, 0.32, 0.0], [0, 0, -0.5]);
    this.bulb = sphere(0.09, glow(PALETTE.sun, 1.5, { roughness: 0.25 }), { seg: 24 });
    this.bulb.position.set(0, 0.41, 0);
    this.antenna.add(this.bulb);
    // warm tiny halo around the bulb (sprite, cheap)
    const haloCan = document.createElement('canvas');
    haloCan.width = haloCan.height = 128;
    const hc = haloCan.getContext('2d');
    const grad = hc.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,236,160,0.85)');
    grad.addColorStop(0.45, 'rgba(255,210,90,0.28)');
    grad.addColorStop(1, 'rgba(255,210,90,0)');
    hc.fillStyle = grad;
    hc.fillRect(0, 0, 128, 128);
    const haloMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(haloCan), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.bulbHalo = new THREE.Sprite(haloMat);
    this.bulbHalo.scale.set(0.55, 0.55, 1);
    this.bulbHalo.position.set(0, 0.41, 0);
    this.antenna.add(this.bulbHalo);
    this.body.add(this.antenna);
  }

  _buildWings() {
    const feather = clay(PALETTE.mintLight, { roughness: 0.55, sheen: 0.5 });
    const feather2 = clay(0xffffff, { roughness: 0.6, sheen: 0.4 });
    this.wings = {};
    for (const side of [-1, 1]) {
      const wing = group('wing', [side * 0.4, 0.93, -0.26]);
      add(wing, sphere(0.21, feather, { scale: [1.15, 0.36, 0.9] }), [side * 0.19, 0.05, -0.07], [0.18, side * -0.35, side * 0.42]);
      add(wing, sphere(0.16, feather2, { scale: [1.05, 0.32, 0.85] }), [side * 0.2, -0.07, -0.03], [0.1, side * -0.25, side * 0.5]);
      add(wing, sphere(0.13, feather, { scale: [1.05, 0.3, 0.85] }), [side * 0.14, -0.13, 0.03], [0.05, 0, side * 0.42]);
      this.body.add(wing);
      this.wings[side < 0 ? 'L' : 'R'] = wing;
    }
  }

  _buildLimbs() {
    const mint = clay(PALETTE.mint, { roughness: 0.56, clearcoat: 0.28, sheen: 0.5 });
    const mintDeep = clay(PALETTE.mintDeep, { roughness: 0.55 });
    const cream = clay(PALETTE.cream, { roughness: 0.62 });

    // arms
    this.arms = {};
    for (const side of [-1, 1]) {
      const arm = group('arm', [side * 0.46, 0.73, 0.16]);
      add(arm, sphere(0.11, mint, { scale: [1, 1.02, 1] }), [side * 0.01, -0.03, 0]);
      add(arm, capsule(0.075, 0.15, mint), [side * 0.03, -0.15, 0.02]);
      add(arm, sphere(0.093, mint, { scale: [1, 0.95, 0.95] }), [side * 0.04, -0.27, 0.03]);
      // little paw pads
      add(arm, sphere(0.034, cream, { cast: false }), [side * 0.04, -0.28, 0.115]);
      this.body.add(arm);
      this.arms[side < 0 ? 'L' : 'R'] = arm;
    }

    // feet
    for (const side of [-1, 1]) {
      add(this.body, sphere(0.16, mintDeep, { scale: [1.0, 0.66, 1.35] }), [side * 0.235, 0.115, 0.14]);
      for (let i = 0; i < 3; i++) {
        add(this.body, sphere(0.04, cream, { cast: false }), [side * 0.235 + (i - 1) * 0.07, 0.105, 0.345 - Math.abs(i - 1) * 0.035]);
      }
    }

    // tail: a chain of fluff puffs with a light tip
    this.tail = group('tail', [0, 0.48, -0.4]);
    add(this.tail, sphere(0.15, mint, { seg: 22 }), [0.02, -0.02, -0.12]);
    add(this.tail, sphere(0.12, mint, { seg: 22 }), [0.2, 0.0, -0.28]);
    add(this.tail, sphere(0.1, mint, { seg: 22 }), [0.37, 0.06, -0.4]);
    add(this.tail, sphere(0.14, clay(PALETTE.mintLight, { roughness: 0.55, sheen: 0.5 })), [0.5, 0.14, -0.5]);
    add(this.tail, sphere(0.085, clay(0xffffff, { roughness: 0.6, sheen: 0.4 })), [0.59, 0.23, -0.55]);
    this.body.add(this.tail);
  }

  update(t, s) {
    this.root.position.x = this.baseX + (s.xOffset ?? 0);
    this.root.position.z = this.baseZ + (s.zOffset ?? 0);
    this.root.rotation.y = s.rootYaw ?? -0.1;
    const jump = s.jump ?? 0;
    this.shadow.material.opacity = THREE.MathUtils.clamp(0.52 - jump * 0.2, 0.16, 0.52);
    this.shadow.scale.setScalar(THREE.MathUtils.clamp(1 - jump * 0.11, 0.7, 1.06));

    const squash = s.squash ?? 0;
    this.body.position.y = jump + (s.bob ?? 0) + Math.sin(t * 3.0 + this.seed * 0.9) * 0.02;
    this.body.scale.set(1 - squash * 0.55, 1 + squash * 0.9, 1 - squash * 0.55);
    this.body.rotation.z = s.lean ?? 0;
    this.body.rotation.x = s.leanX ?? 0;
    this.body.rotation.y = s.bodyTurn ?? 0;

    // antenna sways with a springy lag
    const sway = s.antennaSway ?? Math.sin(t * 2.3) * 0.1;
    this.antenna.rotation.z = sway + Math.sin(t * 2.0 + 0.6) * 0.05;
    this.antenna.rotation.x = Math.cos(t * 1.7) * 0.06 + (s.antennaNod ?? 0);
    const pulse = 1 + 0.09 * Math.sin(t * 5.2) + (s.bulbPulse ?? 0);
    this.bulb.scale.setScalar(pulse);
    this.bulbHalo.scale.setScalar(0.52 + 0.08 * Math.sin(t * 5.2) + (s.bulbPulse ?? 0) * 0.4);

    // blinking
    const blink = THREE.MathUtils.clamp(s.blink ?? 0, 0, 1);
    const eyeScale = Math.max(0.08, 1 - blink * 0.92);
    const happy = s.smileEyes ?? 0;
    for (const k of ['L', 'R']) {
      const e = this.eyes[k];
      e.group.scale.y = eyeScale * (1 - 0.2 * happy);
      e.group.scale.x = 1 + 0.05 * happy;
      const lx = THREE.MathUtils.clamp((s.look?.x ?? 0) * 0.032, -0.04, 0.04);
      const ly = THREE.MathUtils.clamp((s.look?.y ?? 0) * 0.02, -0.024, 0.024);
      e.gaze.position.set(lx, ly, 0);
    }
    const brow = s.browRaise ?? 0;
    const browTilt = s.browTilt ?? 0;
    for (const k of ['L', 'R']) {
      const b = this.eyes[k].brow;
      const side = b.userData.side;
      b.position.y = b.userData.baseY + brow * 0.035;
      b.rotation.z = b.userData.baseZ + side * (brow * 0.12 + browTilt * 0.22);
    }

    const m = s.mouth ?? { open: 0, smile: 0.9, width: 1, pucker: 0 };
    this.mouth.draw({
      open: m.open ?? 0,
      smile: m.smile ?? 0.9,
      width: m.width ?? 1,
      pucker: m.pucker ?? 0,
      viseme: m.viseme ?? null,
      tone: m.tone ?? 1,
    });

    // wings flap
    const flap = s.wings ?? 0.35;
    const ft = s.flapT ?? t;
    const flapWave = Math.sin(ft * TAU * 1.9);
    this.wings.R.rotation.z = -0.12 - flap * 0.55 * (0.55 + 0.45 * flapWave);
    this.wings.L.rotation.z = 0.12 + flap * 0.55 * (0.55 + 0.45 * flapWave);
    this.wings.R.rotation.y = -0.25 - flap * 0.18 * flapWave;
    this.wings.L.rotation.y = 0.25 + flap * 0.18 * flapWave;

    // tail wag
    this.tail.rotation.y = (s.tailWag ?? 0) + Math.sin(t * 3.1) * 0.22;
    this.tail.rotation.z = Math.sin(t * 2.4 + 0.8) * 0.08 + (s.tailLift ?? 0);

    // arms (same interface as Lumi; base outward tilt for short pet arms)
    const armState = s.arms ?? {};
    const waveT = s.waveT ?? t;
    for (const k of ['L', 'R']) {
      const arm = this.arms[k];
      const side = k === 'R' ? 1 : -1;
      const a = armState[k] ?? {};
      const raise = a.raise ?? 0.25;
      const fwd = a.fwd ?? 0.0;
      const wave = a.wave ?? 0;
      arm.rotation.z = side * (raise + 0.22) - side * Math.sin(waveT * TAU * 2.1) * 0.24 * wave;
      arm.rotation.x = -fwd + Math.cos(waveT * TAU * 2.1) * 0.07 * wave;
    }
  }
}
