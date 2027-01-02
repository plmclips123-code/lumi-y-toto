import * as THREE from 'three';
import { PALETTE, clay, glossy } from '../scenes/materials.js';
import { add, group, sphere, capsule, rbox, torus, cylinder } from '../scenes/primitives.js';

const TAU = Math.PI * 2;

/**
 * TORTUGA 3D — personaje expresivo para episodios de animales.
 * Caparazón colorido, cabezita que asiente, aletas que nadan/caminan.
 * Determinista: update(t, s) con estado de coreografía.
 */
export class Tortuga {
  constructor() {
    this.root = group('Tortuga');
    this.root.position.set(0.6, 0, 0);
    this.root.scale.setScalar(0.9);
    this.seed = 789;
    this._buildShell();
    this._buildHead();
    this._buildLimbs();
    this.root.traverse((o) => {
      if (o.isMesh && o.material && o.material.transparent !== true) o.castShadow = true;
    });
  }

  _buildShell() {
    const shellMat = clay(0x8b4a2e, { roughness: 0.6, sheen: 0.3 });
    const shellDeep = clay(0x6d3a1f, { roughness: 0.7 });
    // Caparazón principal
    add(this.root, sphere(0.42, shellMat, { seg: 32, scale: [1, 0.55, 1] }), [0, 0.35, 0]);
    // Borde del caparazón
    add(this.root, torus(0.46, 0.05, shellDeep, { radialSeg: 16 }), [0, 0.35, 0], [Math.PI / 2, 0, 0]);
    // Patrones de colores en el caparazón
    const patternCols = [0xff6b9d, 0xffd166, 0x06d6a0, 0x118ab2];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      add(this.root, sphere(0.08, clay(patternCols[i], { roughness: 0.5 }), { seg: 14, scale: [1, 0.4, 1] }), [
        Math.cos(a) * 0.28, 0.38, Math.sin(a) * 0.28
      ]);
    }
    // Brillo del caparazón
    add(this.root, sphere(0.15, glossy(0xfff1d8, { roughness: 0.1 }), { seg: 16, scale: [1, 0.3, 1] }), [0, 0.48, 0.15]);
  }

  _buildHead() {
    const skin = clay(0x7fd3a0, { roughness: 0.6, sheen: 0.4 });
    const skinDeep = clay(0x5cb85c, { roughness: 0.7 });
    const eyeMat = glossy(0x1a0d20, { roughness: 0.05, clearcoat: 1 });
    const head = group('head', [0, 0.25, 0.45]);
    // Cabeza
    add(head, sphere(0.18, skin, { seg: 24, scale: [1, 0.9, 1] }), [0, 0, 0]);
    // Ojos
    for (const side of [-1, 1]) {
      const eye = group('eye', [side * 0.07, 0.02, 0.16]);
      add(eye, sphere(0.05, eyeMat, { seg: 16 }), [0, 0, 0]);
      add(eye, sphere(0.02, glossy(0xffffff, { toneMapped: false }), [0.015, -0.01, 0.02]));
      head.add(eye);
    }
    // Sonrisa
    const mouth = torus(0.05, 0.015, clay(0x4a2a33, { roughness: 0.2 }), { arc: Math.PI, radialSeg: 6 });
    add(head, mouth, [0, -0.04, 0.13], [0, 0, Math.PI]);
    this.root.add(head);
    this.head = head;
  }

  _buildLimbs() {
    const skin = clay(0x7fd3a0, { roughness: 0.6, sheen: 0.4 });
    this.arms = {};
    this.legs = {};
    // Aletas delanteras (brazos)
    for (const side of [-1, 1]) {
      const arm = group('arm', [side * 0.32, 0.28, 0.1]);
      add(arm, sphere(0.14, skin, { scale: [1.2, 0.7, 0.8] }), [0, 0, 0]);
      this.root.add(arm);
      this.arms[side < 0 ? 'L' : 'R'] = arm;
    }
    // Aletas traseras (piernas)
    for (const side of [-1, 1]) {
      const leg = group('leg', [side * 0.22, 0.12, 0.1]);
      add(leg, sphere(0.13, skin, { scale: [1, 0.8, 0.9] }), [0, 0, 0]);
      this.root.add(leg);
      this.legs[side < 0 ? 'L' : 'R'] = leg;
    }
    // Colita
    this.tail = group('tail', [0, 0.28, -0.25]);
    add(this.tail, sphere(0.1, skin, { seg: 16, scale: [0.8, 0.6, 0.6] }), [0, 0, 0]);
    this.root.add(this.tail);
  }

  update(t, s) {
    const jump = s.jump ?? 0;
    this.root.position.y = jump;
    this.root.rotation.y = s.rootYaw ?? 0;

    // Respiración
    const breath = Math.sin(t * 3.2 + this.seed) * 0.015;
    this.root.position.y += breath;

    // Cabeza asiente al ritmo
    const headNod = Math.sin(t * 4 + this.seed) * 0.08;
    this.head.rotation.x = headNod;
    this.head.position.y = 0.25 + Math.sin(t * 2.5) * 0.02;

    // Aletas delanteras (nado/caminar)
    const flip = Math.sin(t * 3.5);
    for (const k of ['L', 'R']) {
      const arm = this.arms[k];
      const side = k === 'R' ? 1 : -1;
      arm.rotation.z = side * (0.4 + 0.3 * Math.abs(flip));
      arm.rotation.x = Math.cos(t * 3.5 + side) * 0.2;
    }
    // Aletas traseras
    for (const k of ['L', 'R']) {
      const leg = this.legs[k];
      const side = k === 'R' ? 1 : -1;
      leg.rotation.z = side * (0.3 + 0.2 * Math.abs(Math.cos(t * 3.5)));
    }
    // Colita mueve
    this.tail.rotation.z = Math.sin(t * 2.8) * 0.15;
    this.tail.position.x = Math.cos(t * 2.8) * 0.03;
  }
}
