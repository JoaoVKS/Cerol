// Procedural reflection environments, prefiltered with PMREMGenerator so glass and chrome
// have something to reflect/refract without loading an external HDR.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const ENVIRONMENTS = ['studio', 'room'];

/**
 * "Studio": a gradient dome ringed by colored light bars. The bars surround the scene in
 * every direction, so from any orbit angle glass has bright detail behind it to bend and
 * chrome has sharp highlights to reflect. Emissive values > 1 stay HDR in the float PMREM
 * target (crisp highlights that also feed the bloom).
 */
function buildStudioScene() {
  const scene = new THREE.Scene();
  const disposables = [];

  // Dome with a vertical gradient baked into vertex colors (dark floor → dusky violet top).
  const domeGeo = new THREE.SphereGeometry(16, 48, 24);
  const bottom = new THREE.Color(0x020203);
  const horizon = new THREE.Color(0x121628);
  const top = new THREE.Color(0x231a38);
  const pos = domeGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / 16; // -1..1
    if (h < 0) c.copy(horizon).lerp(bottom, Math.min(1, -h * 1.6));
    else c.copy(horizon).lerp(top, h);
    c.toArray(colors, i * 3);
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  scene.add(new THREE.Mesh(domeGeo, domeMat));
  disposables.push(domeGeo, domeMat);

  const stripGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(stripGeo);
  const strip = (color, intensity, pos, scale) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(stripGeo, mat);
    mesh.position.set(...pos);
    mesh.scale.set(...scale, 1);
    mesh.lookAt(0, pos[1], 0); // face the center, stay vertical
    scene.add(mesh);
    disposables.push(mat);
  };

  // Ring of vertical light bars at varying heights and colors.
  const palette = [0xffffff, 0x7fd8ff, 0xff7ad9, 0xb59cff, 0xffd29a, 0x6effc8];
  const BARS = 14;
  for (let i = 0; i < BARS; i++) {
    const a = (i / BARS) * Math.PI * 2 + 0.2;
    const r = 10 + (i % 3) * 1.2;
    const h = 4 + (i % 4) * 1.5;
    const y = ((i * 37) % 5) - 1.5;
    strip(palette[i % palette.length], 2.2 + (i % 3) * 0.9, [Math.cos(a) * r, y, Math.sin(a) * r], [0.35 + (i % 2) * 0.3, h]);
  }

  // Soft overhead key (well above the usual view, so it lights without dominating the backdrop).
  const keyMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(3.5), side: THREE.DoubleSide });
  const key = new THREE.Mesh(stripGeo, keyMat);
  key.position.set(0, 9, 0);
  key.scale.set(8, 8, 1);
  key.rotation.x = Math.PI / 2;
  scene.add(key);
  disposables.push(keyMat);

  return { scene, dispose: () => disposables.forEach((d) => d.dispose()) };
}

export class EnvironmentManager {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.target = null;
    this.kind = null;
  }

  get texture() { return this.target ? this.target.texture : null; }

  set(kind) {
    if (kind === this.kind) return;
    let built;
    if (kind === 'room') {
      const room = new RoomEnvironment();
      built = { scene: room, dispose: () => room.dispose?.() };
    } else {
      built = buildStudioScene();
    }
    const next = this.pmrem.fromScene(built.scene, 0.04);
    built.dispose();

    if (this.target) this.target.dispose();
    this.target = next;
    this.kind = kind;
    this.scene.environment = next.texture;
  }

  dispose() {
    if (this.target) this.target.dispose();
    this.pmrem.dispose();
  }
}
