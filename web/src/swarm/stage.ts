// The stage: one room, one sun, 2,000 boxes. Turns box positions into a finished picture.
import * as THREE from 'three';
import * as S from './shaders.ts';
import { N, STRIDE, codes, halfSizes, randomizer } from './data.ts';
import { fullscreen, makeKraft, makePrint, printLabels } from './textures.ts';

/** 24 vertices: four per face, pulled in from the edges. The strips between faces become soft, light-catching edges. */
function boxGeometry() {
  const corner: number[] = [], bevel: number[] = [], index: number[] = [];
  const id = new Map<string, number>();
  for (const axis of [0, 1, 2]) for (const s of [-1, 1]) for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const c = [0, 0, 0], n = [0, 0, 0];
    c[axis] = s; c[(axis + 1) % 3] = a; c[(axis + 2) % 3] = b; n[axis] = s;
    id.set(`${axis}|${c}`, corner.length / 3); corner.push(...c); bevel.push(...n);
  }
  const at = (axis: number, c: number[]) => id.get(`${axis}|${c}`)!;
  // Add a polygon and make sure it faces outwards.
  const add = (ids: number[]) => {
    const P = ids.map((i) => new THREE.Vector3(...[0, 1, 2].map((k) => corner[i * 3 + k] + bevel[i * 3 + k] * 0.1) as [number, number, number]));
    const normal = P[1].clone().sub(P[0]).cross(P[2].clone().sub(P[0]));
    if (normal.dot(P[0].clone().add(P[1]).add(P[2])) < 0) ids.reverse();
    for (let i = 1; i < ids.length - 1; i++) index.push(ids[0], ids[i], ids[i + 1]);
  };
  for (const axis of [0, 1, 2]) for (const s of [-1, 1]) {
    const v = (a: number, b: number) => { const c = [0, 0, 0]; c[axis] = s; c[(axis + 1) % 3] = a; c[(axis + 2) % 3] = b; return at(axis, c); };
    add([v(-1, -1), v(1, -1), v(1, 1), v(-1, 1)]);
  }
  for (const axis of [0, 1, 2]) for (const s of [-1, 1]) for (const t of [-1, 1]) {   // 12 edges
    const p = (axis + 1) % 3, q = (axis + 2) % 3;
    const v = (face: number, e: number) => { const c = [0, 0, 0]; c[axis] = e; c[p] = s; c[q] = t; return at(face, c); };
    add([v(p, -1), v(p, 1), v(q, 1), v(q, -1)]);
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) add([at(0, [x, y, z]), at(1, [x, y, z]), at(2, [x, y, z])]);

  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 3));
  g.setAttribute('bevel', new THREE.Float32BufferAttribute(bevel, 3));
  g.setIndex(index);
  return g;
}

function roomGeometry() {
  const { wall, curve } = S.ROOM;
  const line: [number, number][] = [[60, 0], [20, 0], [wall + curve, 0]];
  for (let i = 1; i < 24; i++) { const a = (i / 24) * Math.PI * 0.5; line.push([wall + curve - Math.sin(a) * curve, curve - Math.cos(a) * curve]); }
  line.push([wall, curve], [wall, 60]);
  const pos: number[] = [], idx: number[] = [];
  line.forEach(([z, y], i) => {
    pos.push(-300, y, z, 300, y, z);
    if (i) { const a = i * 2 - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return g;
}

/** The part of the room that boxes use: corners in metres. Phones build taller and narrower. */
const SPACE = { wide: { min: [-16, 0, -6], max: [16, 8, 10], sun: [[-14, 14], [0, 8.5], [-5, 14]] }, tall: { min: [-10, 0, -6], max: [10, 12, 14], sun: [[-9.5, 9.5], [0, 10.5], [-5, 15]] } };

/** During the landslide boxes come from far above, and their shadows run down the back wall. */
const FALLING = [[-14, 17], [0, 24], [-14, 14]];

export class Stage {
  /** Is the landslide on? Then the sun's shadow map covers more of the room, a little less sharply. */
  falling = false;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
  /** Everything a designer would want to turn. */
  readonly look = {
    paint: new THREE.Color(0.52, 0.010, 0.042), air: new THREE.Color(0.26, 0.034, 0.080),     // crimson paint, wine-dark air
    sun: new THREE.Color(3.5, 3.15, 2.65), sunDir: new THREE.Vector3(0.72, 0.48, 0.52).normalize(),
    sunSoft: 0.016, fill: 1, exposure: 0.78, gate: new THREE.Vector4(-30, 30, 0, 0.5), shade: 1e3, wallInk: 0, haze: 0.0028, polish: 0.8,
    motionBlur: 0.5, sharp: 0.35,
    shift: 0,   // an architect's shift lens: slides the picture up or down so vertical lines stay vertical
  };
  private scale = 1;
  private frame = 0;
  private still = 0;
  private size = new THREE.Vector2(1, 1);
  private U: Record<string, THREE.IUniform>;
  private boxes: THREE.InstancedBufferGeometry;
  private now: THREE.InstancedInterleavedBuffer;
  private before: THREE.InstancedInterleavedBuffer;
  private looks: THREE.InstancedBufferAttribute;
  private space: typeof SPACE.wide;
  private cells: number[];               // the crowd map: one cell is 25 cm
  private crowd: Uint8Array<ArrayBuffer>;
  private crowdSum: Float32Array;
  private crowdMap: THREE.Data3DTexture;
  private scene = new THREE.Scene();
  private shadowScene = new THREE.Scene();
  private sunCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private screen = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  private screenScene = new THREE.Scene();
  private screenCamera = new THREE.Camera();
  private T!: { g: THREE.WebGLRenderTarget; half: THREE.WebGLRenderTarget[]; mirror: THREE.WebGLRenderTarget[]; beam: THREE.WebGLRenderTarget[]; lit: THREE.WebGLRenderTarget; past: THREE.WebGLRenderTarget[] };
  private shadow: THREE.WebGLRenderTarget;
  private shadowNear: THREE.WebGLRenderTarget;
  private nearCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** Where fine shadows matter most: x, y, z and the size of the area in metres. Size 0 turns it off. */
  readonly focus = new THREE.Vector4(0, 0, 0, 0);
  private focused = new THREE.Vector4();
  private M: Record<'bounce' | 'mirror' | 'beam' | 'blur' | 'light' | 'temporal' | 'print', THREE.RawShaderMaterial>;
  private viewProjClean = new THREE.Matrix4();
  /** Called when there is something new to draw. */
  onMoved = () => {};
  private get moved() { return this.fresh; }
  private set moved(yes) { this.fresh = yes; if (yes) this.onMoved(); }
  private fresh = true;
  /** All shaders are built. Until then a first picture would hold up the whole page. */
  readonly ready: Promise<unknown>;
  private broken = '';

  constructor(canvas: HTMLCanvasElement, private tall: boolean) {
    this.space = tall ? SPACE.tall : SPACE.wide;
    this.cells = [0, 1, 2].map((k) => (this.space.max[k] - this.space.min[k]) * 4);
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }));
    r.debug.onShaderError = (gl, program) => { this.broken ||= 'shader: ' + (gl.getProgramInfoLog(program) || 'does not link').trim().slice(0, 200); };
    r.autoClear = false; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.screen.frustumCulled = false; this.screenScene.add(this.screen);

    this.boxes = boxGeometry();
    this.boxes.instanceCount = N;
    this.now = new THREE.InstancedInterleavedBuffer(new Float32Array(N * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    this.before = new THREE.InstancedInterleavedBuffer(new Float32Array(N * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    const g = this.boxes;
    g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(this.now, 4, 0));
    g.setAttribute('iQuat', new THREE.InterleavedBufferAttribute(this.now, 4, 4));
    g.setAttribute('iPos0', new THREE.InterleavedBufferAttribute(this.before, 4, 0));
    g.setAttribute('iQuat0', new THREE.InterleavedBufferAttribute(this.before, 4, 4));
    const rnd = randomizer(3), size = new Float32Array(N * 4), code = new Float32Array(N * 4), look = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      size.set([halfSizes[i * 3], halfSizes[i * 3 + 1], halfSizes[i * 3 + 2], rnd()], i * 4);
      code.set([codes.brand[i], codes.city[i], codes.reason[i], codes.amount[i]], i * 4);
      const f = rnd(); look.set([codes.item[i], rnd(), f < 0.55 ? 0 : f < 0.85 ? 1 : 2, 0], i * 4);
    }
    g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 4));
    g.setAttribute('iCode', new THREE.InstancedBufferAttribute(code, 4));
    g.setAttribute('iLook', (this.looks = new THREE.InstancedBufferAttribute(look, 4)));

    const [cx, cy, cz] = this.cells;
    this.crowd = new Uint8Array(cx * cy * cz); this.crowdSum = new Float32Array(cx * cy * cz);
    this.crowdMap = new THREE.Data3DTexture(this.crowd, cx, cy, cz);
    Object.assign(this.crowdMap, { format: THREE.RedFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, unpackAlignment: 1 });

    const shadowSize = 2048;
    this.shadow = new THREE.WebGLRenderTarget(shadowSize, shadowSize, { depthTexture: new THREE.DepthTexture(shadowSize, shadowSize, THREE.UnsignedIntType), format: THREE.RedFormat });
    this.shadowNear = new THREE.WebGLRenderTarget(1024, 1024, { depthTexture: new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType), format: THREE.RedFormat });
    for (const t of [this.shadow, this.shadowNear]) t.depthTexture!.minFilter = t.depthTexture!.magFilter = THREE.NearestFilter;

    const v = (value: unknown): THREE.IUniform => ({ value });
    this.U = {
      uViewProj: v(new THREE.Matrix4()), uInvViewProj: v(new THREE.Matrix4()), uViewProjClean: v(this.viewProjClean), uPrevViewProjClean: v(new THREE.Matrix4()),
      uView: v(this.camera.matrixWorldInverse), uProj: v(new THREE.Matrix4()), uEye: v(this.camera.position), uSize: v(this.size), uFrame: v(0),
      uNearFar: v(new THREE.Vector2(this.camera.near, this.camera.far)),
      uKraft: v(null), uPrint: v(null), uShadow: v(this.shadow.depthTexture), uCrowd: v(this.crowdMap),
      uCrowdMin: v(new THREE.Vector3(...this.space.min)), uCrowdSize: v(new THREE.Vector3(cx / 4, cy / 4, cz / 4)), uSun: v(new THREE.Matrix4()),
      uSunDir: v(this.look.sunDir), uSunColor: v(this.look.sun), uPaint: v(this.look.paint), uAir: v(this.look.air), uGate: v(this.look.gate), uShade: v(1e3),
      uSunRight: v(new THREE.Vector3()), uSunUp: v(new THREE.Vector3()), uSunSoft: v(0), uSunSpan: v(1), uSunDepth: v(1), uFill: v(1), uSlices: v(2), uTaps: v(10),
      uDepth: v(null), uNormal: v(null), uColor: v(null), uMotion: v(null), uBounce: v(null), uMap: v(null), uStep: v(new THREE.Vector2()),
      uNow: v(null), uHistory: v(null), uMirror: v(null), uBlend: v(1), uExposure: v(1), uSharp: v(0), uBlur: v(0),
      uWallText: v(null), uWallView: v(new THREE.Matrix4()), uWallInk: v(0), uOpenHalf: v(new THREE.Vector3(1, 1, 1)), uBeam: v(null), uHaze: v(0), uPolish: v(0), uSunTexel: v(0.01), uShadowNear: v(this.shadowNear.depthTexture), uSunNear: v(new THREE.Matrix4()), uNearSpan: v(0),
    };

    const solid = (vertexShader: string, fragmentShader: string, extra = {}) =>
      new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: this.U, ...extra });
    const boxMesh = new THREE.Mesh(this.boxes, solid(S.boxVertex, S.boxFragment));
    const roomMesh = new THREE.Mesh(roomGeometry(), solid(S.roomVertex, S.roomFragment, { side: THREE.DoubleSide }));
    boxMesh.frustumCulled = roomMesh.frustumCulled = false; boxMesh.renderOrder = 0; roomMesh.renderOrder = 1;
    this.scene.add(boxMesh, roomMesh);
    const caster = new THREE.Mesh(this.boxes, solid(S.boxShadowVertex, S.emptyFragment, { colorWrite: false }));
    caster.frustumCulled = false; this.shadowScene.add(caster);
    this.M = {
      bounce: fullscreen(S.bounceFragment, this.U), mirror: fullscreen(S.mirrorFragment, this.U), beam: fullscreen(S.beamFragment, this.U), blur: fullscreen(S.bounceBlurFragment, this.U), light: fullscreen(S.lightFragment, this.U),
      temporal: fullscreen(S.temporalFragment, this.U), print: fullscreen(S.printFragment, this.U),
    };
    this.U.uKraft.value = makeKraft(r, (m, t) => this.draw(m, t));
    this.U.uPrint.value = makePrint(r);
    this.U.uWallText.value = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    // Ask for all shaders now: the graphics driver builds them side by side while the physics starts, instead of one by one in the first picture.
    const built = [this.scene, this.shadowScene].map((s) => r.compileAsync(s, this.camera));
    for (const m of Object.values(this.M)) { this.screen.material = m; built.push(r.compileAsync(this.screenScene, this.screenCamera)); }
    this.ready = Promise.all(built);
  }

  private draw(material: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    this.screen.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.screenScene, this.screenCamera);
  }

  /** Blurs a pair of targets sideways and then upwards, stopping at edges. The result ends up in the first. */
  private soften([a, b]: THREE.WebGLRenderTarget[], step: number) {
    this.U.uMap.value = a.texture; this.U.uStep.value.set(step / a.width, 0); this.draw(this.M.blur, b);
    this.U.uMap.value = b.texture; this.U.uStep.value.set(0, step / a.height); this.draw(this.M.blur, a);
  }

  /** `scale` is rendered pixels per CSS pixel. */
  resize(width: number, height: number, scale: number) {
    this.scale = scale;
    const w = Math.max(2, Math.round(width * scale)), h = Math.max(2, Math.round(height * scale));
    this.camera.aspect = width / height;
    if (this.size.x === w && this.size.y === h) return;
    this.size.set(w, h);
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false);
    if (this.T) [this.T.g, ...this.T.half, ...this.T.mirror, ...this.T.beam, this.T.lit, ...this.T.past].forEach((t) => t.dispose());
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false } as const;
    const g = new THREE.WebGLRenderTarget(w, h, { ...nearest, count: 3, depthBuffer: true, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    g.textures[2].type = THREE.HalfFloatType; g.textures[2].format = THREE.RGFormat;
    const hdr = (ww: number, hh: number) => new THREE.WebGLRenderTarget(ww, hh, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2), qw = Math.ceil(w / 4), qh = Math.ceil(h / 4);
    this.T = { g, half: [hdr(hw, hh), hdr(hw, hh)], mirror: [hdr(hw, hh), hdr(hw, hh)], beam: [hdr(qw, qh), hdr(qw, qh)], lit: hdr(w, h), past: [hdr(w, h), hdr(w, h)] };
    this.still = 0; this.moved = true;
  }

  /** Marks a box as special. See FLAG in shaders.ts. */
  flag(i: number, flags: number) { this.looks.setW(i, flags); this.looks.needsUpdate = true; this.moved = true; }
  flags(i: number) { return this.looks.getW(i); }
  /** Prints new names on the five large labels. */
  async labels(people: { name: string; why: string }[]) { await printLabels(this.U.uPrint.value, people, this.tall); this.moved = true; }
  /** An ordinary brown box again. */
  plain(i: number) { this.looks.setZ(i, 0); this.flag(i, 0); }
  /** Gives a box the k-th printed address label. */
  address(i: number, k: number) { this.looks.setZ(i, 10 + k); this.flag(i, this.flags(i) | S.FLAG.address); }
  /** Something changed that is not a box: draw again. */
  refresh() { this.moved = true; }
  /** Give the stage new box positions. Call once per frame, only while something moves. */
  setPoses(pose: Float32Array, cut = false) {
    this.before.array.set(this.now.array);
    this.now.array.set(pose);
    if (cut) this.before.array.set(this.now.array);
    this.before.needsUpdate = this.now.needsUpdate = true;
    this.moved = true;
  }

  /** Fits the sun's shadow map around the part of the room where boxes can be. */
  private aimSun() {
    const dir = this.look.sunDir, c = this.sunCamera;
    c.position.copy(dir).multiplyScalar(40); c.lookAt(0, 0, 0); c.updateMatrixWorld();
    this.U.uSunRight.value.setFromMatrixColumn(c.matrixWorld, 0); this.U.uSunUp.value.setFromMatrixColumn(c.matrixWorld, 1);
    const box = new THREE.Box3(), p = new THREE.Vector3();
    const [xs, ys, zs] = this.falling ? FALLING : this.space.sun;
    for (const x of xs) for (const y of ys) for (const z of zs) box.expandByPoint(p.set(x, y, z).applyMatrix4(c.matrixWorldInverse));
    // One shared span keeps blur circular.
    const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) / 2, mx = (box.max.x + box.min.x) / 2, my = (box.max.y + box.min.y) / 2;
    c.left = mx - span; c.right = mx + span; c.bottom = my - span; c.top = my + span; c.near = -box.max.z - 1; c.far = -box.min.z + 1;
    c.updateProjectionMatrix();
    this.U.uSun.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const f = this.focus, n = this.nearCamera;
    p.set(f.x, f.y, f.z).applyMatrix4(c.matrixWorldInverse);
    n.position.copy(c.position); n.quaternion.copy(c.quaternion); n.updateMatrixWorld();
    n.left = p.x - f.w / 2; n.right = p.x + f.w / 2; n.bottom = p.y - f.w / 2; n.top = p.y + f.w / 2; n.near = c.near; n.far = c.far; n.updateProjectionMatrix();
    this.U.uSunNear.value.multiplyMatrices(n.projectionMatrix, n.matrixWorldInverse); this.U.uNearSpan.value = f.w;
    this.U.uSunSpan.value = span * 2; this.U.uSunTexel.value = (span * 2) / this.shadow.width; this.U.uSunDepth.value = c.far - c.near;
  }

  /** Counts how full each 25 cm cube of air is. The bounce light reads this to know where the crowd is thick. */
  private measureCrowd() {
    const [cx, cy, cz] = this.cells, [x0, y0, z0] = this.space.min, sum = this.crowdSum, a = this.now.array;
    sum.fill(0);
    for (let i = 0; i < N; i++) {
      const o = i * STRIDE; if (a[o + 3] < 0.5) continue;
      const hx = halfSizes[i * 3], hy = halfSizes[i * 3 + 1], hz = halfSizes[i * 3 + 2];
      const qx = a[o + 4], qy = a[o + 5], qz = a[o + 6], qw = a[o + 7];
      const nx = hx > 0.13 ? 2 : 1, ny = hy > 0.13 ? 2 : 1, nz = hz > 0.13 ? 2 : 1, share = (8 * hx * hy * hz) / (nx * ny * nz) / 0.015625;
      for (let u = 0; u < nx; u++) for (let v = 0; v < ny; v++) for (let w = 0; w < nz; w++) {
        const lx = nx > 1 ? (u - 0.5) * hx : 0, ly = ny > 1 ? (v - 0.5) * hy : 0, lz = nz > 1 ? (w - 0.5) * hz : 0;
        const tx = 2 * (qy * lz - qz * ly), ty = 2 * (qz * lx - qx * lz), tz = 2 * (qx * ly - qy * lx);
        const gx = (a[o] + lx + qw * tx + qy * tz - qz * ty - x0) * 4 - 0.5;
        const gy = (a[o + 1] + ly + qw * ty + qz * tx - qx * tz - y0) * 4 - 0.5;
        const gz = (a[o + 2] + lz + qw * tz + qx * ty - qy * tx - z0) * 4 - 0.5;
        const ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz), fx = gx - ix, fy = gy - iy, fz = gz - iz;
        for (let k = 0; k < 8; k++) {
          const X = ix + (k & 1), Y = iy + ((k >> 1) & 1), Z = iz + (k >> 2);
          if (X < 0 || Y < 0 || Z < 0 || X >= cx || Y >= cy || Z >= cz) continue;
          sum[(Z * cy + Y) * cx + X] += share * (k & 1 ? fx : 1 - fx) * ((k >> 1) & 1 ? fy : 1 - fy) * (k >> 2 ? fz : 1 - fz);
        }
      }
    }
    for (let i = 0; i < sum.length; i++) this.crowd[i] = sum[i] >= 1 ? 255 : sum[i] * 255;
    this.crowdMap.needsUpdate = true;
  }

  render() {
    const { U, T, look, camera, renderer: r } = this;
    camera.updateMatrixWorld(); camera.updateProjectionMatrix(); camera.projectionMatrix.elements[9] = look.shift;
    const clean = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cameraMoved = !clean.equals(this.viewProjClean);
    U.uPrevViewProjClean.value.copy(this.frame ? this.viewProjClean : clean);
    this.viewProjClean.copy(clean);
    this.still = this.moved || cameraMoved ? 0 : this.still + 1;

    // Shift the picture by a fraction of a pixel each frame; the temporal pass adds the frames up.
    const halton = (i: number, b: number) => { let f = 1, x = 0; while (i > 0) { f /= b; x += f * (i % b); i = Math.floor(i / b); } return x; };
    const j = (this.frame % 32) + 1, P = U.uProj.value.copy(camera.projectionMatrix);
    P.elements[8] += ((halton(j, 2) - 0.5) * 2) / this.size.x; P.elements[9] += ((halton(j, 3) - 0.5) * 2) / this.size.y;
    U.uViewProj.value.multiplyMatrices(P, camera.matrixWorldInverse);
    U.uInvViewProj.value.copy(U.uViewProj.value).invert();
    U.uFrame.value = this.frame;
    U.uSunSoft.value = look.sunSoft; U.uFill.value = look.fill; U.uShade.value = look.shade; U.uExposure.value = look.exposure; U.uWallInk.value = look.wallInk; U.uHaze.value = look.haze; U.uPolish.value = look.polish; U.uSharp.value = look.sharp; U.uBlur.value = look.motionBlur;
    U.uBlend.value = this.frame === 0 ? 1 : Math.max(1 / (this.still + 2), this.still ? 0.016 : 0.1);

    this.aimSun();
    if (this.moved) {
      this.measureCrowd();
      r.setRenderTarget(this.shadow); r.clear(true, true, false); r.render(this.shadowScene, this.sunCamera);
    }
    if (this.focus.w > 0 && (this.moved || !this.focus.equals(this.focused))) {
      this.U.uSun.value.copy(this.U.uSunNear.value);      // the caster shader reads uSun
      r.setRenderTarget(this.shadowNear); r.clear(true, true, false); r.render(this.shadowScene, this.nearCamera);
      this.aimSun(); this.focused.copy(this.focus);
    }
    r.setRenderTarget(T.g); r.clear(true, true, false); r.render(this.scene, camera);
    [U.uColor.value, U.uNormal.value, U.uMotion.value] = T.g.textures; U.uDepth.value = T.g.depthTexture;
    const [to, from] = this.frame % 2 ? [T.past[1], T.past[0]] : [T.past[0], T.past[1]];
    U.uHistory.value = from.texture;
    this.draw(this.M.bounce, T.half[0]); this.soften(T.half, 1);
    this.draw(this.M.mirror, T.mirror[0]); this.soften(T.mirror, 1); this.soften(T.mirror, 3);
    this.draw(this.M.beam, T.beam[0]); this.soften(T.beam, 1);
    U.uBounce.value = T.half[0].texture; U.uMirror.value = T.mirror[0].texture; U.uBeam.value = T.beam[0].texture; this.draw(this.M.light, T.lit);
    U.uNow.value = T.lit.texture; this.draw(this.M.temporal, to);
    U.uMap.value = to.texture; this.draw(this.M.print, null);
    this.frame++;
    // Boxes that did not move this frame must not keep last frame's motion.
    if (this.moved) { this.before.array.set(this.now.array); this.before.needsUpdate = true; this.moved = false; }
  }
  /** Nothing has changed for a while and the picture is as clean as it gets: no need to draw. */
  get settled() { return !this.moved && this.still > 90; }
  /** For slow graphics chips: the same picture with coarser shadows. */
  lighten() {
    if (this.light) return; this.light = true;
    this.shadow.setSize(1024, 1024); this.U.uTaps.value = 5; this.U.uSlices.value = 1; this.moved = true;
  }
  light = false;
  /** What keeps this chip from drawing the picture, or nothing. Ask right after `render`. */
  trouble() {
    const r = this.renderer, gl = r.getContext(), bad: string[] = [];
    if (gl.isContextLost()) return 'the graphics chip was taken away';
    if (this.broken) return this.broken;
    // Is there a picture at all? The room is never black.
    const pixel = new Uint8Array(4); let red = 0;
    r.setRenderTarget(null);
    for (const [x, y] of [[0.5, 0.1], [0.5, 0.5], [0.2, 0.8], [0.8, 0.7]]) { gl.readPixels(Math.floor(this.size.x * x), Math.floor(this.size.y * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); red = Math.max(red, pixel[0]); }
    for (const [name, t] of Object.entries({ shadow: this.shadow, near: this.shadowNear, ...this.T })) for (const one of [t].flat()) {
      r.setRenderTarget(one); const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) bad.push(`${name} 0x${s.toString(16)}`);
    }
    r.setRenderTarget(null);
    return bad.length ? 'buffers: ' + bad.join(', ') : red < 16 ? 'the picture stays black' : '';
  }
  get resolution() { return `${this.size.x}x${this.size.y} (${this.scale.toFixed(2)}x)`; }
}
