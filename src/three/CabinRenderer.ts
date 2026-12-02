// ============================================================
// 客舱预览渲染器
// 每帧只做:由外部给定的 ScenarioState 原地写入动态 uniform
// 不持有任何播放时间状态 -> 同一 state 渲染结果一致
// ============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  AircraftModel,
  CabinLayout,
  Luminaire,
  ScenarioState,
  SeatInstance,
  SeatSpec,
  SkyState,
} from '../types';
import { hexToLinear } from '../core/color';
import { buildCabin, type CabinScene } from './cabin';
import { MAX_LIGHTS, MAX_WINDOWS } from './shaders';

function colorLinear(hex: string): THREE.Color {
  const [r, g, b] = hexToLinear(hex);
  return new THREE.Color(r, g, b);
}

interface LightGpuBuffers {
  starts: THREE.Vector3[];
  deltas: THREE.Vector3[];
  aims: THREE.Vector3[];
  colors: THREE.Color[];
  segments: Int32Array;
  kinds: Int32Array;
  levels: Float32Array;
  flux: Float32Array;
  sharps: Float32Array;
  cosHalves: Float32Array;
}

export class CabinRenderer {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private cabin: CabinScene | null = null;
  private raf = 0;
  private luminaires: Luminaire[] = [];
  private ac: AircraftModel | null = null;
  private currentState: ScenarioState | null = null;
  private buffers: LightGpuBuffers | null = null;
  private resizeObs: ResizeObserver;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.debug.checkShaderErrors = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 300);
    this.camera.position.set(0, 1.7, -6);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 1.4, 0);
    this.controls.maxPolarAngle = Math.PI * 0.95;

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
    this.loop();
  }

  private resize() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 500;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  loadCabin(ac: AircraftModel, layout: CabinLayout, specs: SeatSpec[], luminaires: Luminaire[]) {
    if (this.cabin) {
      this.scene.remove(this.cabin.group);
      this.disposeGroup(this.cabin.group);
    }
    this.ac = ac;
    this.luminaires = luminaires.slice().sort((a, b) => a.id.localeCompare(b.id));
    if (this.luminaires.length > MAX_LIGHTS) {
      console.warn(`灯具数 ${this.luminaires.length} 超过 shader 上限 ${MAX_LIGHTS},超出部分忽略`);
      this.luminaires = this.luminaires.slice(0, MAX_LIGHTS);
    }
    this.cabin = buildCabin(ac, layout, specs, this.luminaires);
    this.scene.add(this.cabin.group);
    this.controls.target.set(0, 1.4, 0);
    this.buildBuffers();
    this.bindStaticUniforms();
    if (this.currentState) this.applyState(this.currentState);
  }

  /**
   * 静态几何/光学参数只构建一次。
   * 注意:three.js 上传 vec3 数组 uniform 时按 shader 中 active location 的 size
   * (即声明长度 MAX_LIGHTS)读取,因此 vec3/Color 数组必须补齐到声明长度,
   * 标量 typed array 则按自身长度上传,无需补齐。
   */
  private buildBuffers() {
    const n = this.luminaires.length;
    const starts: THREE.Vector3[] = [];
    const deltas: THREE.Vector3[] = [];
    const aims: THREE.Vector3[] = [];
    const colors: THREE.Color[] = [];
    for (let i = 0; i < MAX_LIGHTS; i++) {
      starts.push(new THREE.Vector3());
      deltas.push(new THREE.Vector3());
      aims.push(new THREE.Vector3(0, -1, 0));
      colors.push(new THREE.Color(0, 0, 0));
    }
    const segments = new Int32Array(n);
    const kinds = new Int32Array(n);
    const levels = new Float32Array(n);
    const flux = new Float32Array(n);
    const sharps = new Float32Array(n);
    const cosHalves = new Float32Array(n);

    this.luminaires.forEach((lum, i) => {
      starts[i].set(lum.start.x, lum.start.y, lum.start.z);
      deltas[i].set(lum.end.x - lum.start.x, lum.end.y - lum.start.y, lum.end.z - lum.start.z);
      aims[i].set(lum.aim.x, lum.aim.y, lum.aim.z).normalize();
      segments[i] = Math.min(Math.max(1, lum.segments), 32);
      kinds[i] = lum.kind === 'reading' || lum.kind === 'spot' ? 1 : 0;
      flux[i] = lum.lumens;
      const cosHalf = Math.cos((lum.beamAngleDeg * Math.PI) / 360);
      cosHalves[i] = cosHalf;
      sharps[i] = Math.log(0.5) / Math.log(Math.max(cosHalf, 1e-4));
    });

    this.buffers = { starts, deltas, aims, colors, segments, kinds, levels, flux, sharps, cosHalves };
  }

  /** 把静态 uniform 绑定到每一个受光材质 */
  private bindStaticUniforms() {
    if (!this.cabin || !this.buffers || !this.ac) return;
    const b = this.buffers;
    const windowZs = new Float32Array(MAX_WINDOWS);
    this.cabin.windowZs.slice(0, MAX_WINDOWS).forEach((z, i) => { windowZs[i] = z; });

    for (const mat of this.cabin.litMaterials) {
      const u = mat.uniforms;
      u.uLightCount = { value: this.luminaires.length };
      u.uLightStart = { value: b.starts };
      u.uLightDelta = { value: b.deltas };
      u.uLightAim = { value: b.aims };
      u.uLightColor = { value: b.colors };
      u.uLightSegments = { value: b.segments };
      u.uLightKind = { value: b.kinds };
      u.uLightLevel = { value: b.levels };
      u.uLightFlux = { value: b.flux };
      u.uLightSharp = { value: b.sharps };
      u.uLightCosHalf = { value: b.cosHalves };
      u.uWindowCount = { value: Math.min(this.cabin.windowZs.length, MAX_WINDOWS) };
      u.uWindowZ = { value: windowZs };
      u.uWindowX = { value: this.ac.crossSection.halfWidth };
      u.uWindowY = { value: this.ac.window.sillY };
      u.uSkyIntensity = { value: 0 };
      u.uSkyHorizonLinear = { value: new THREE.Color(0.05, 0.07, 0.12) };
    }
  }

  get seats(): SeatInstance[] {
    return this.cabin?.seats ?? [];
  }

  /** 进入指定座位的第一人称视角(眼睛位于坐垫上方 0.78m,朝机头 +Z) */
  gotoSeat(seat: SeatInstance) {
    const eye = new THREE.Vector3(seat.position.x, seat.position.y + 0.78, seat.position.z - 0.05);
    this.camera.position.copy(eye);
    this.controls.target.set(seat.position.x, seat.position.y + 0.7, seat.position.z + 4);
    this.controls.update();
  }

  gotoOverview() {
    if (!this.ac) return;
    this.camera.position.set(this.ac.crossSection.halfWidth * 1.6, 2.4, -this.ac.cabinLength * 0.32);
    this.controls.target.set(0, 1.2, 0);
    this.controls.update();
  }

  /** 上传某时刻的灯光/天空状态(确定性,无内部累加;原地写缓冲,零逐帧分配) */
  applyState(state: ScenarioState) {
    this.currentState = state;
    if (!this.cabin || !this.ac || !this.buffers) return;
    const b = this.buffers;
    const stateById = new Map(state.luminaires.map((s) => [s.luminaireId, s]));

    this.luminaires.forEach((lum, i) => {
      const st = stateById.get(lum.id);
      const level = st?.level ?? 0;
      b.levels[i] = level;
      if (st) b.colors[i].setRGB(st.colorLinear[0], st.colorLinear[1], st.colorLinear[2]);
      else b.colors[i].copy(colorLinear(lum.color));
    });

    const skyLin = colorLinear(state.sky.horizonColor);
    for (const mat of this.cabin.litMaterials) {
      mat.uniforms.uSkyIntensity.value = state.sky.sunIntensity;
      mat.uniforms.uSkyHorizonLinear.value.copy(skyLin);
    }

    this.applySky(state.sky);

    for (const em of this.cabin.emitterMeshes) {
      const st = stateById.get(em.luminaireId);
      const level = st?.level ?? 0;
      em.material.uniforms.uIntensity.value = level;
      if (st) em.material.uniforms.uEmissive.value.setRGB(st.colorLinear[0], st.colorLinear[1], st.colorLinear[2]);
    }
  }

  private applySky(sky: SkyState) {
    if (!this.cabin || this.cabin.windowMeshes.length === 0) return;
    const mat = this.cabin.windowMeshes[0].material as THREE.ShaderMaterial;
    (mat.uniforms.uTop.value as THREE.Color).copy(colorLinear(sky.topColor));
    (mat.uniforms.uHorizon.value as THREE.Color).copy(colorLinear(sky.horizonColor));
    (mat.uniforms.uGround.value as THREE.Color).copy(colorLinear(sky.groundColor));
    mat.uniforms.uSunIntensity.value = sky.sunIntensity;
    mat.uniforms.uSunElev.value = sky.sunElevation;
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private disposeGroup(group: THREE.Group) {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
