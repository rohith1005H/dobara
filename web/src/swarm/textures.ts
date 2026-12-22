// Two textures, both made at start-up so nothing has to be downloaded: the paper, and everything printed on it.
import * as THREE from 'three';
import { ADDRESS_CELL, kraftFragment, screenVertex } from './shaders.ts';
import { label, values } from './data.ts';
import { FAMILY } from './pack.ts';

export function fullscreen(fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: screenVertex, fragmentShader, uniforms,
    depthTest: false, depthWrite: false,
  });
}

export function makeKraft(renderer: THREE.WebGLRenderer, draw: (m: THREE.Material, t: THREE.WebGLRenderTarget) => void) {
  const target = new THREE.WebGLRenderTarget(1024, 1024, {
    depthBuffer: false, generateMipmaps: true, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  });
  const material = fullscreen(kraftFragment, {});
  draw(material, target);
  material.dispose();
  return target.texture;
}

const writer = (g: CanvasRenderingContext2D) => (s: string, x: number, y: number, w: number, h: number, size: number, weight: number, stretch = 'normal', center = false) => {
  g.font = `${weight} ${size}px ${FAMILY}`;
  g.fontStretch = stretch as CanvasFontStretch;
  const width = g.measureText(s).width, k = Math.min(1, (w - 8) / width);
  g.save();
  g.translate(center ? x + w / 2 - (width * k) / 2 : x + 4, y + h / 2 + size * 0.04);
  g.scale(k, 1); g.fillText(s, 0, 0); g.restore();
};

/** The print sheet: brand, city, reason and amount in every value the data has. Each box looks up its own four cells. */
export function makePrint(renderer: THREE.WebGLRenderer) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 2048);
  g.fillStyle = g.strokeStyle = '#fff';
  g.textBaseline = 'middle';

  const text = writer(g);

  values.brand.forEach((b, i) => {
    text(String(b), (i % 2) * 512, Math.floor(i / 2) * 96, 512, 96, 92, 800);
    // The same name again, larger, as printed on the side of the carton.
    text(String(b), (i % 4) * 512, 1056 + Math.floor(i / 4) * 160, 512, 160, 150, i % 3 === 0 ? 800 : i % 3 === 1 ? 600 : 700, i % 2 ? 'condensed' : 'expanded', true);
  });
  values.city.forEach((c, i) => text(String(c).toUpperCase(), 1024 + (i % 2) * 512, Math.floor(i / 2) * 96, 512, 96, 100, 700, 'condensed'));
  values.reason.forEach((r, i) => text(label(r), (i % 4) * 512, 480 + Math.floor(i / 4) * 64, 512, 64, 58, 600));
  values.amount.forEach((a, i) => text(`COD ₹${a}`, (i % 8) * 256, 608 + Math.floor(i / 8) * 64, 256, 64, 56, 600));

  // Barcodes.
  let s = 9; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 8; i++) {
    const x0 = (i % 4) * 512, y0 = 864 + Math.floor(i / 4) * 96;
    for (let x = 6; x < 500;) { const w = 3 + Math.floor(rnd() * 4) * 3; g.fillRect(x0 + x, y0 + 4, w, 88); x += w + 3 + Math.floor(rnd() * 3) * 3; }
  }

  // Handling marks: this way up, fragile, keep dry.
  g.lineWidth = 13; g.lineJoin = 'round'; g.lineCap = 'round';
  const mark = (i: number, draw: () => void) => { g.save(); g.translate(i * 256, 1536); g.strokeRect(14, 14, 228, 228); draw(); g.restore(); };
  mark(0, () => { for (const x of [84, 172]) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x + 36, 96); g.lineTo(x - 36, 96); g.fill(); g.fillRect(x - 12, 92, 24, 84); } g.fillRect(44, 196, 168, 16); });
  mark(1, () => { g.beginPath(); g.moveTo(74, 44); g.lineTo(182, 44); g.quadraticCurveTo(182, 132, 128, 138); g.quadraticCurveTo(74, 132, 74, 44); g.fill(); g.fillRect(120, 130, 16, 66); g.fillRect(84, 194, 88, 16); });
  mark(2, () => { g.beginPath(); g.arc(128, 128, 78, Math.PI, 0); g.fill(); g.fillRect(122, 120, 12, 70); g.beginPath(); g.arc(144, 190, 16, 0, Math.PI); g.stroke(); });

  const texture = new THREE.CanvasTexture(canvas);
  texture.format = THREE.RedFormat;
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

/** Prints the five large labels: who it is and what is wrong. See ADDRESS_CELL in shaders.ts. */
export async function printLabels(texture: THREE.CanvasTexture, people: { name: string; why: string }[], tall: boolean) {
  await Promise.all([800, 600].map((w) => document.fonts.load(`${w} 40px ${FAMILY}`, people.map((p) => p.name + p.why).join(''))));
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!, text = writer(g), [step, y, w, h] = ADDRESS_CELL, size = tall ? 46 : 37;      // phones show these labels smaller, so the words are set larger
  people.forEach(({ name, why }, i) => {
    const x = i * step;
    g.fillStyle = '#000'; g.fillRect(x, y, w, h); g.fillStyle = '#fff'; g.textBaseline = 'middle';
    g.font = `800 62px ${FAMILY}`; g.fontStretch = 'condensed';
    text(name, x + 14, y + 16, w - 28, 62, Math.max(40, 62 * Math.min(1, (1.25 * (w - 36)) / g.measureText(name).width)), 800, 'condensed');      // a long name is set smaller before it is squeezed
    g.fillRect(x + 18, y + 86, w - 36, 5);
    g.font = `600 ${size}px ${FAMILY}`; g.fontStretch = tall ? 'condensed' : 'semi-condensed';
    let line = '', row = 0;
    for (const word of [...why.split(' '), '']) {
      const longer = line ? `${line} ${word}` : word;
      if (word && g.measureText(longer).width < w - 36) { line = longer; continue; }
      g.fillText(line, x + 18, y + 100 + size * 0.65 + row++ * size * 1.1); line = word;
    }
  });
  texture.needsUpdate = true;
}
