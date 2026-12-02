// ============================================================
// 客舱几何构建:机身截面挤出 + 布局实例化
// 所有受光表面共用自定义 lit 材质;灯带用发光材质表现光源本体
// ============================================================

import * as THREE from 'three';
import type {
  AircraftModel,
  CabinLayout,
  Luminaire,
  SeatInstance,
  SeatSpec,
  Vec3,
} from '../types';
import {
  binGeometry,
  crownY,
  deriveSeats,
  halfWidthAtY,
  sectionOutline,
  windowZPositions,
} from '../core/geometry';
import { EMITTER_FRAG, EMITTER_VERT, FRAG_GLSL, SKY_FRAG, SKY_VERT, VERT_GLSL } from './shaders';

// ---------- 材质工厂(每次 buildCabin 独立缓存,避免跨机型 uniform 残留) ----------

export interface MaterialFactory {
  lit: (albedoHex: string) => THREE.ShaderMaterial;
  emitter: () => THREE.ShaderMaterial;
  sky: () => THREE.ShaderMaterial;
}

function createMaterialFactory(): MaterialFactory {
  const litCache = new Map<string, THREE.ShaderMaterial>();
  return {
    lit(albedoHex: string): THREE.ShaderMaterial {
      const cached = litCache.get(albedoHex);
      if (cached) return cached;
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT_GLSL,
        fragmentShader: FRAG_GLSL,
        uniforms: {
          uAlbedo: { value: new THREE.Color(albedoHex) },
          uSkyHorizonLinear: { value: new THREE.Color('#33415c') },
        },
      });
      litCache.set(albedoHex, mat);
      return mat;
    },
    emitter: emitterMaterial,
    sky: skyMaterial,
  };
}

export function emitterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: EMITTER_VERT,
    fragmentShader: EMITTER_FRAG,
    uniforms: {
      uEmissive: { value: new THREE.Color('#ffffff') },
      uIntensity: { value: 1 },
    },
  });
}

export function skyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      uTop: { value: new THREE.Color('#2a6fd6') },
      uHorizon: { value: new THREE.Color('#bfe0ff') },
      uGround: { value: new THREE.Color('#4a5a70') },
      uSunColor: { value: new THREE.Color('#ffd9a0') },
      uSunIntensity: { value: 0.8 },
      uSunElev: { value: 30 },
    },
  });
}

// ---------- 几何工具 ----------

function quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const verts = new Float32Array([
    a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  g.computeVertexNormals();
  return g;
}

function box(w: number, h: number, d: number, center: Vec3): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(center.x, center.y, center.z);
  return g;
}

/** 沿 z 挤出截面轮廓(开放管,内壁) */
function extrudeSection(ac: AircraftModel): THREE.BufferGeometry {
  const outline = sectionOutline(ac.crossSection, 28);
  const z0 = -ac.cabinLength / 2;
  const z1 = ac.cabinLength / 2;
  const positions: number[] = [];
  for (let i = 0; i < outline.length - 1; i++) {
    const p = outline[i];
    const q = outline[i + 1];
    positions.push(
      p.x, p.y, z0, q.x, q.y, z0, q.x, q.y, z1,
      p.x, p.y, z0, q.x, q.y, z1, p.x, p.y, z1,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- 构建结果 ----------

export interface CabinScene {
  group: THREE.Group;
  seats: SeatInstance[];
  windowMeshes: THREE.Mesh[];
  emitterMeshes: { mesh: THREE.Mesh; luminaireId: string; material: THREE.ShaderMaterial }[];
  litMaterials: THREE.ShaderMaterial[];
  windowZs: number[];
}

export function buildCabin(
  ac: AircraftModel,
  layout: CabinLayout,
  specs: SeatSpec[],
  luminaires: Luminaire[],
): CabinScene {
  const group = new THREE.Group();
  const matFactory = createMaterialFactory();
  const litMats: THREE.ShaderMaterial[] = [];
  const track = (m: THREE.ShaderMaterial) => {
    litMats.push(m);
    return m;
  };

  // 机身内壁(浅灰塑材)
  const shellMat = track(matFactory.lit('#b8bcc4'));
  const shell = new THREE.Mesh(extrudeSection(ac), shellMat);
  group.add(shell);

  // 地板
  const floorMat = track(matFactory.lit('#5d626b'));
  const floor = new THREE.Mesh(
    box(ac.crossSection.halfWidth * 2 - 0.06, 0.06, ac.cabinLength, {
      x: 0,
      y: -0.03,
      z: 0,
    }),
    floorMat,
  );
  group.add(floor);

  // 两端隔板
  const bulkMat = track(matFactory.lit('#a9adb5'));
  for (const z of [-ac.cabinLength / 2, ac.cabinLength / 2]) {
    const g = new THREE.CircleGeometry(ac.crossSection.halfWidth * 0.98, 40);
    g.rotateY(Math.PI / 2);
    g.translate(0, crownY(ac.crossSection) / 2, z);
    group.add(new THREE.Mesh(g, bulkMat));
  }

  // 舷窗发光面(嵌在侧壁内侧,共享天空材质)
  const windowZs = windowZPositions(ac);
  const windowMeshes: THREE.Mesh[] = [];
  const sharedSky = matFactory.sky();
  const winGeo = new THREE.PlaneGeometry(ac.window.width, ac.window.height);
  for (const side of [-1, 1]) {
    for (const z of windowZs) {
      const g = winGeo.clone();
      const x = side * (halfWidthAtY(ac.crossSection, ac.window.sillY) - 0.02);
      g.rotateY(Math.PI / 2);
      g.translate(x, ac.window.sillY, z);
      const m = new THREE.Mesh(g, sharedSky);
      windowMeshes.push(m);
      group.add(m);
    }
  }

  // 行李架:两侧(双通道按截面加宽)长条箱体
  const bin = binGeometry(ac, layout);
  const binMat = track(matFactory.lit('#d8d4cc'));
  for (const side of [-1, 1]) {
    const xCenter = side * (ac.crossSection.halfWidth - layout.binWidth / 2);
    const h = bin.yTop - bin.yBottom;
    const b = new THREE.Mesh(
      box(layout.binWidth, h, ac.cabinLength - 1.2, {
        x: xCenter,
        y: bin.yBottom + h / 2,
        z: 0,
      }),
      binMat,
    );
    group.add(b);
  }

  // 厨房/厕所模块
  for (const mod of layout.modules) {
    const mat = track(matFactory.lit(mod.color));
    const m = new THREE.Mesh(
      box(mod.width, crownY(ac.crossSection) * 0.82, mod.length, {
        x: 0,
        y: crownY(ac.crossSection) * 0.41,
        z: mod.zCenter,
      }),
      mat,
    );
    group.add(m);
  }

  // 座椅
  const seats = deriveSeats(layout, specs);
  const specMatCache = new Map<string, { cushion: THREE.ShaderMaterial; shell: THREE.ShaderMaterial }>();
  const matFor = (spec: SeatSpec) => {
    const cached = specMatCache.get(spec.id);
    if (cached) return cached;
    const made = {
      cushion: track(matFactory.lit(spec.cushionColor)),
      shell: track(matFactory.lit(spec.shellColor)),
    };
    specMatCache.set(spec.id, made);
    return made;
  };

  for (const seat of seats) {
    const mats = matFor(seat.spec);
    const p = seat.position;
    // 坐垫
    const cushion = new THREE.Mesh(
      box(seat.spec.seatWidth * 0.94, 0.12, seat.spec.pitch * 0.62, {
        x: p.x,
        y: p.y,
        z: p.z + 0.02,
      }),
      mats.cushion,
    );
    group.add(cushion);
    // 靠背(向 -z 倾)
    const backH = 0.62;
    const back = new THREE.Mesh(
      box(seat.spec.seatWidth * 0.94, backH, 0.1, {
        x: p.x,
        y: p.y + backH / 2 + 0.04,
        z: p.z - seat.spec.pitch * 0.3,
      }),
      mats.cushion,
    );
    back.rotation.x = -(seat.spec.recline * Math.PI) / 180;
    group.add(back);
    // 扶手
    const arm = new THREE.Mesh(
      box(0.05, 0.07, seat.spec.pitch * 0.55, {
        x: p.x + seat.spec.seatWidth / 2 - 0.02,
        y: p.y + 0.12,
        z: p.z,
      }),
      mats.shell,
    );
    group.add(arm);
    // 座椅支腿
    const leg = new THREE.Mesh(
      box(seat.spec.seatWidth * 0.7, 0.4, 0.08, { x: p.x, y: 0.2, z: p.z - 0.05 }),
      mats.shell,
    );
    group.add(leg);
  }

  // 灯带发光体:沿 start->end 的细管
  const emitterMeshes: CabinScene['emitterMeshes'] = [];
  for (const lum of luminaires) {
    const mat = matFactory.emitter();
    const s = new THREE.Vector3(lum.start.x, lum.start.y, lum.start.z);
    const e = new THREE.Vector3(lum.end.x, lum.end.y, lum.end.z);
    const len = s.distanceTo(e);
    let mesh: THREE.Mesh;
    if (len < 0.02) {
      const g = new THREE.SphereGeometry(0.035, 10, 8);
      g.translate(s.x, s.y, s.z);
      mesh = new THREE.Mesh(g, mat);
    } else {
      const g = new THREE.CylinderGeometry(0.018, 0.018, len, 8, 1, true);
      const mid = s.clone().add(e).multiplyScalar(0.5);
      g.translate(mid.x, mid.y, mid.z);
      const dir = e.clone().sub(s).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      g.applyQuaternion(q);
      mesh = new THREE.Mesh(g, mat);
    }
    emitterMeshes.push({ mesh, luminaireId: lum.id, material: mat });
    group.add(mesh);
  }

  return { group, seats, windowMeshes, emitterMeshes, litMaterials: litMats, windowZs };
}
