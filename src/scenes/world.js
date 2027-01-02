import * as THREE from 'three';
import { gradientTexture } from './materials.js';
import { buildEnvironments } from './environments.js';
import { BubbleField, BubbleStream, SparkleField, NoteField, ConfettiSystem } from './particles.js';
import { DecorField } from './decor.js';
import { atmosphereForEnv, normalizeTheme } from './theme.js';

export const WIDTH = 1280;
export const HEIGHT = 720;

/**
 * World: renderer + camera + lights + the four environments + ambient particles.
 * Everything is driven by an explicit time value so live playback and offline
 * frame-by-frame rendering produce identical images.
 *
 * `opts.theme`  → paleta/humor del episodio (fondo, niebla, luces, decoración)
 * `opts.lite`   → modo rápido para render en CPU (sin sombras ni antialias)
 */
export class World {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.theme = normalizeTheme(opts.theme);
    this.lite = !!opts.lite;
    const scale = Math.min(1, Math.max(0.5, Number(opts.renderScale) || 1));
    this.renderW = Math.round(WIDTH * scale);
    this.renderH = Math.round(HEIGHT * scale);
    this.scale = scale;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: opts.antialias ?? !this.lite,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    renderer.setSize(this.renderW, this.renderH, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = !this.lite;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.autoClear = false;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(opts.cameraFov ?? 35, WIDTH / HEIGHT, 0.1, 140);
    if (opts.cameraPos) this.camera.position.set(...opts.cameraPos);
    else this.camera.position.set(0, 2.0, 7.4);
    if (opts.cameraLook) this.camera.lookAt(...opts.cameraLook);
    else this.camera.lookAt(0, 1.5, 0);

    // --- Lights (shared, re-tinted per environment + theme) ---
    this.hemi = new THREE.HemisphereLight(0xe4f6ff, 0xffe1c8, 1.15);
    this.scene.add(this.hemi);

    this.dir = new THREE.DirectionalLight(0xfff1d8, 3.2);
    this.dir.position.set(-4.2, 9.5, 7.5);
    this.dir.target.position.set(0, 1.1, 0);
    this.dir.castShadow = !this.lite;
    this.dir.shadow.mapSize.set(this.lite ? 512 : 2048, this.lite ? 512 : 2048);
    this.dir.shadow.camera.near = 0.8;
    this.dir.shadow.camera.far = 32;
    this.dir.shadow.camera.left = -8;
    this.dir.shadow.camera.right = 8;
    this.dir.shadow.camera.top = 8;
    this.dir.shadow.camera.bottom = -6;
    this.dir.shadow.bias = -0.0005;
    this.dir.shadow.normalBias = 0.025;
    this.dir.shadow.radius = 2;
    this.scene.add(this.dir);
    this.scene.add(this.dir.target);

    this.fill = new THREE.DirectionalLight(0xffd7e6, 0.9);
    this.fill.position.set(5, 5, 7);
    this.scene.add(this.fill);

    this.point = new THREE.PointLight(0xffd8a6, 1.2, 20, 1.8);
    this.scene.add(this.point);

    // --- Environments ---
    this.envs = buildEnvironments();
    this.envObjects = {};
    for (const [key, env] of Object.entries(this.envs)) {
      env.group.visible = false;
      this.scene.add(env.group);
      this.envObjects[key] = env;
    }
    this.bgCache = new Map();
    this.atmoCache = new Map();
    this.currentEnv = null;

    // --- Ambient particles ---
    this.particles = new THREE.Group();
    this.particles.name = 'AmbientParticles';
    this.scene.add(this.particles);

    const bubbleColors = [0xffffff, 0xc5efff, 0xffd6ea, 0xfff3bf, 0xd6f8e8, 0xe2d4ff];
    this.bubbles = new BubbleField({
      count: 26,
      seed: 7,
      bounds: { x: [-5.4, 5.4], y: [0.25, 6.1], z: [-3.4, 0.85] },
      size: [0.065, 0.25],
      colors: bubbleColors,
      opacity: 0.34,
    });
    this.particles.add(this.bubbles.group);

    this.sparkles = new SparkleField({
      count: 38,
      seed: 11,
      bounds: { x: [-5.6, 5.6], y: [0.6, 5.5], z: [-5.2, 0.5] },
      size: [0.15, 0.42],
    });
    this.particles.add(this.sparkles.group);

    this.notes = new NoteField({
      count: 8,
      seed: 31,
      bounds: { x: [-4.3, 4.3], y: [1.2, 4.7], z: [-2.4, 0.35] },
      size: [0.32, 0.56],
    });
    this.particles.add(this.notes.group);

    this.stream = new BubbleStream({
      origin: [-0.72, 1.72, 0.62],
      count: 16,
      seed: 21,
      colors: [0xffffff, 0xc5efff, 0xffd6ea, 0xfff3bf, 0xd6f8e8, 0xe2d4ff],
    });
    this.particles.add(this.stream.group);

    this.confetti = new ConfettiSystem({ count: this.lite ? 120 : 190, seed: 99 });
    this.particles.add(this.confetti.group);

    // Decoración temática del episodio (corazones, estrellas, flores…)
    this.decor = new DecorField({
      decor: this.theme.decor,
      colors: this.theme.bubbles,
      seed: opts.seed ?? 1,
      count: 12,
    });
    this.particles.add(this.decor.group);

    // Big celebration bubbles (coloured, used for verse 2 / bridge highlight moments)
    this.colorBubbles = [];
    const cbColors = [0xff6b7f, 0xffd447, 0x58b8ff, 0x63d79b, 0xff8fbd, 0xb185f5];
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshPhysicalMaterial({
        color: cbColors[i], roughness: 0.05, metalness: 0, transparent: true, opacity: 0,
        clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.9, iridescenceIOR: 1.3,
        iridescenceThicknessRange: [140, 480], depthWrite: false,
      }));
      mesh.renderOrder = 5;
      mesh.visible = false;
      this.particles.add(mesh);
      this.colorBubbles.push({ mesh, color: cbColors[i] });
    }

    this.setEnvironment('garden');
    this._tmpLook = new THREE.Vector3();
  }

  _atmo(envId) {
    if (!this.atmoCache.has(envId)) {
      this.atmoCache.set(envId, atmosphereForEnv(this.theme, envId));
    }
    return this.atmoCache.get(envId);
  }

  setEnvironment(envId) {
    if (this.currentEnv === envId) return;
    this.currentEnv = envId;
    for (const [key, env] of Object.entries(this.envObjects)) {
      env.group.visible = key === envId;
    }
    const atmo = this._atmo(envId);
    const cacheKey = `${envId}:${this.theme.mood}:${atmo.background.map((s) => s[1]).join('')}`;
    if (!this.bgCache.has(cacheKey)) {
      this.bgCache.set(cacheKey, gradientTexture(atmo.background, 16, 512));
    }
    this.scene.background = this.bgCache.get(cacheKey);
    if (!this.scene.fog) this.scene.fog = new THREE.Fog(atmo.fog.color, atmo.fog.near, atmo.fog.far);
    this.scene.fog.color.setHex(atmo.fog.color);
    this.scene.fog.near = atmo.fog.near;
    this.scene.fog.far = atmo.fog.far;
    this.renderer.toneMappingExposure = atmo.exposure;
    this.hemi.color.setHex(atmo.hemi.sky);
    this.hemi.groundColor.setHex(atmo.hemi.ground);
    this.hemi.intensity = atmo.hemi.intensity;
    this.dir.color.setHex(atmo.dir.color);
    this.dir.intensity = atmo.dir.intensity;
    this.dir.position.set(...atmo.dir.pos);
    if (atmo.point) {
      this.point.color.setHex(atmo.point.color);
      this.point.intensity = atmo.point.intensity;
      this.point.distance = atmo.point.distance;
      this.point.position.set(...atmo.point.pos);
    } else {
      this.point.intensity = 0;
    }
  }

  /**
   * @param {number} t seconds
   * @param {object} s frame state from timeline.js
   */
  update(t, s) {
    this.setEnvironment(s.env);
    const env = this.envs[s.env];
    if (env) env.update(t);

    // Camera: position, look target, subtle handheld feel, beat punch-in
    const cam = s.camera;
    const beat = s.pulse ?? 0;
    const fov = (cam.fov ?? 35) - beat * (cam.punch ?? 0.7);
    if (Math.abs(this.camera.fov - fov) > 0.001) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Variedad de encuadre por sección (planos generales, medios, contraplanos)
    const sid = s.ctx?.sid;
    const camOffX = (() => {
      switch (sid) {
        case 'verse1': return 0.5;   // plano medio ligeramente a la derecha
        case 'verse2': return -0.6;  // plano medio a la izquierda
        case 'bridge': return 0.0;   // plano general centrado
        case 'chorus3': return 0.3;  // primer plano cercano
        case 'outro': return -0.4;   // plano medio izquierdo
        default: return 0.0;
      }
    })();
    const camOffZ = (() => {
      switch (sid) {
        case 'chorus3': return -0.8; // más cerca en el coro final
        case 'bridge': return 0.4;   // un poco más lejos en el puente
        default: return 0.0;
      }
    })();
    const shakeX = (s.shake ?? 0) * Math.sin(t * 53.0);
    const shakeY = (s.shake ?? 0) * Math.cos(t * 47.0);
    this.camera.position.set(cam.pos[0] + camOffX + shakeX, cam.pos[1] + shakeY, cam.pos[2] + camOffZ + (cam.zoom ?? 0));
    this._tmpLook.set(cam.look[0] + camOffX * 0.5 + shakeX * 1.2, cam.look[1] + shakeY * 1.2, cam.look[2] ?? 0);
    this.camera.lookAt(this._tmpLook);
    if (cam.roll) this.camera.rotation.z += cam.roll + Math.sin(t * 0.7) * 0.006;

    // Particles
    this.bubbles.update(t, s.bubbles?.count ?? 1);
    this.bubbles.group.visible = (s.bubbles?.intensity ?? 1) > 0.02;
    if (s.bubbles) {
      const inten = s.bubbles.intensity ?? 1;
      for (const b of this.bubbles.items) {
        if (b.mesh.visible) b.mesh.material.opacity = Math.min(0.6, 0.34 * inten * (0.8 + 0.4 * Math.abs(Math.sin(t * 0.5 + b.phase))));
      }
    }
    this.sparkles.update(t, s.sparkle ?? 0);
    this.sparkles.group.visible = (s.sparkleIntensity ?? 1) > 0.02;
    this.notes.update(t, s.notes ?? 0);
    this.stream.update(t, s.stream ?? 0);
    if (s.streamOrigin) {
      const [ox, oy, oz] = s.streamOrigin;
      this.stream.origin = [ox, oy, oz];
    }
    this.confetti.update(t, s.confetti ?? 0);
    this.decor.update(t, s.decor ?? 1);

    // Big coloured highlight bubbles (verse 2 / bridge); colour comes from the episode palette
    const cbs = s.colorBubbles ?? [];
    for (let i = 0; i < this.colorBubbles.length; i++) {
      const cb = this.colorBubbles[i];
      const state = cbs[i];
      if (!state || state.alpha <= 0.005) {
        cb.mesh.visible = false;
        cb.mesh.material.opacity = 0;
        continue;
      }
      cb.mesh.visible = true;
      if (state.hex && cb._hex !== state.hex) {
        cb._hex = state.hex;
        cb.mesh.material.color.set(state.hex);
      }
      cb.mesh.position.set(state.x, state.y, state.z ?? -0.6);
      cb.mesh.scale.setScalar(state.scale);
      cb.mesh.rotation.y = t * 0.6 + i;
      cb.mesh.material.opacity = state.alpha * 0.62;
    }
  }

  render(hud) {
    const r = this.renderer;
    r.clear();
    r.render(this.scene, this.camera);
    if (hud) {
      r.clearDepth();
      r.render(hud.scene, hud.camera);
    }
  }
}
