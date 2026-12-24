import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Small helpers to build chunky, toy-like geometry with very little code. */

export function group(name = '', pos = [0, 0, 0]) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(...pos);
  return g;
}

export function add(parent, child, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  child.position.set(pos[0], pos[1], pos[2]);
  if (Array.isArray(rot)) child.rotation.set(rot[0], rot[1], rot[2]);
  else child.rotation.set(rot.x, rot.y, rot.z);
  if (typeof scale === 'number') child.scale.setScalar(scale);
  else child.scale.set(scale[0], scale[1], scale[2]);
  parent.add(child);
  return child;
}

export function shade(obj, cast = true, receive = true) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return obj;
}

export function sphere(radius, material, opts = {}) {
  const seg = opts.seg ?? 32;
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, seg, Math.max(12, Math.round(seg * 0.75))), material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.scale) {
    if (typeof opts.scale === 'number') m.scale.setScalar(opts.scale);
    else m.scale.set(...opts.scale);
  }
  if (opts.rot) m.rotation.set(...opts.rot);
  return m;
}

export function dome(radius, material, opts = {}) {
  // Hemisphere-ish flattened sphere (cheaper than half-sphere seam management).
  const m = sphere(radius, material, opts);
  return m;
}

export function capsule(radius, length, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, opts.capSeg ?? 8, opts.radialSeg ?? 24), material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}

export function rbox(width, height, depth, radius, material, opts = {}) {
  const seg = opts.seg ?? 4;
  const geo = new RoundedBoxGeometry(width, height, depth, seg, Math.min(radius, width / 2, height / 2, depth / 2));
  const m = new THREE.Mesh(geo, material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}

export function box(width, height, depth, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}

export function cylinder(rTop, rBottom, height, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, height, opts.seg ?? 32, 1, opts.open ?? false), material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}

export function cone(radius, height, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(radius, height, opts.seg ?? 24), material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}

export function torus(radius, tube, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, opts.radialSeg ?? 12, opts.tubularSeg ?? 36, opts.arc ?? Math.PI * 2), material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}

export function torusArc(radius, tube, material, arc = Math.PI, opts = {}) {
  return torus(radius, tube, material, { ...opts, arc });
}

export function plane(width, height, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  m.castShadow = opts.cast ?? false;
  m.receiveShadow = opts.receive ?? false;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  return m;
}

/** Rounded 2D star shape (used as extrusions or canvas drawing). */
export function starShape(outer = 1, inner = 0.48, points = 5) {
  const shape = new THREE.Shape();
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = i * step - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

export function starMesh(outer, depth, material, opts = {}) {
  const geo = new THREE.ExtrudeGeometry(starShape(outer, outer * 0.5, opts.points ?? 5), {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: outer * 0.12,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geo.center();
  const m = new THREE.Mesh(geo, material);
  m.castShadow = opts.cast ?? true;
  m.receiveShadow = opts.receive ?? true;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}

/** Rounded flat disc facing +Z (for cheeks, buttons, badges). */
export function disc(radius, material, opts = {}) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(radius, opts.seg ?? 28), material);
  m.castShadow = opts.cast ?? false;
  m.receiveShadow = opts.receive ?? false;
  if (opts.pos) m.position.set(...opts.pos);
  if (opts.rot) m.rotation.set(...opts.rot);
  if (opts.scale) m.scale.set(...opts.scale);
  return m;
}
