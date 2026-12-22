// Plays back the recorded landslide (see scripts/bake-landslide.mjs for how it was made).
import { STRIDE } from './data.ts';

export interface Landslide { seconds: number; straggler: number; sample: (t: number, pose: Float32Array) => void }
const FPS = 30;

export function readLandslide(file: ArrayBuffer): Landslide {
  const v = new DataView(file), n = v.getUint32(0, true), K = v.getUint32(4, true), frames = v.getUint32(8, true), straggler = v.getUint32(12, true);
  const start = new Uint32Array(n + 1), frame = new Uint8Array(file, 16 + n, K);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + v.getUint8(16 + i);
  const pos = new Float32Array(K * 3), rot = new Float32Array(K * 4), LO = [-16, -0.5, -15];
  for (let j = 0; j < K; j++) {
    for (let k = 0; k < 3; k++) pos[j * 3 + k] = (v.getUint16(16 + n + K + (K * k + j) * 2, true) / 65535) * 32 + LO[k];
    let packed = v.getUint32(16 + n + K * 7 + j * 4, true), sum = 0;
    const big = Math.floor(packed / 2 ** 30);
    packed %= 2 ** 30;
    for (let k = 3; k >= 0; k--) if (k !== big) { const c = ((packed % 1024) / 1023 * 2 - 1) * Math.SQRT1_2; packed = Math.floor(packed / 1024); rot[j * 4 + k] = c; sum += c * c; }
    rot[j * 4 + big] = Math.sqrt(Math.max(0, 1 - sum));
  }
  const cursor = start.slice(0, n);
  return {
    seconds: (frames - 1) / FPS, straggler,
    sample(t, pose) {
      const f = Math.min(Math.max(t * FPS, 0), frames - 1.001);
      for (let i = 0; i < n; i++) {
        let j = cursor[i];
        if (frame[j] > f) j = start[i];
        while (j + 2 < start[i + 1] && frame[j + 1] <= f) j++;
        cursor[i] = j;
        const u = (f - frame[j]) / Math.max(1, frame[j + 1] - frame[j]), o = i * STRIDE, a = j * 3, b = j * 4;
        for (let k = 0; k < 3; k++) pose[o + k] = pos[a + k] + (pos[a + 3 + k] - pos[a + k]) * u;
        pose[o + 3] = 1;
        let dot = 0, len = 0;
        for (let k = 0; k < 4; k++) dot += rot[b + k] * rot[b + 4 + k];
        const s = dot < 0 ? -u : u;
        for (let k = 0; k < 4; k++) { const q = rot[b + k] * (1 - u) + rot[b + 4 + k] * s; pose[o + 4 + k] = q; len += q * q; }
        len = 1 / Math.sqrt(len);
        for (let k = 4; k < 8; k++) pose[o + k] *= len;
      }
    },
  };
}
