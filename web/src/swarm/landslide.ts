// Plays back the recorded landslide (landslide.bin): the physics of 2,000 falling boxes, worked out once beforehand. The script that recorded
// it is not in this repo, so the file cannot be made again from here.
import { STRIDE } from './data.ts';

export interface Landslide { seconds: number; straggler: number; sample: (t: number, pose: Float32Array) => void }
const FPS = 30;

export function readLandslide(file: ArrayBuffer): Landslide {
  // After the head: keyframes per box, frame steps, which part of the turn is left out, then six channels (x, y, z and three parts of the
  // turn), high bytes before low bytes. Everything is a difference from a guess, so it packs to 0.4 MB. Exact to 2 mm and 0.2 degrees.
  const v = new DataView(file), n = v.getUint32(0, true), K = v.getUint32(4, true), frames = v.getUint32(8, true), straggler = v.getUint32(12, true);
  const start = new Uint32Array(n + 1), frame = new Uint8Array(file, 16 + n, K).slice(), big = new Uint8Array(file, 16 + n + K, K);
  for (let i = 0; i < n; i++) { start[i + 1] = start[i] + v.getUint8(16 + i); for (let j = start[i] + 1; j < start[i + 1]; j++) frame[j] += frame[j - 1]; }
  const channel = (c: number) => {
    const at = 16 + n + K * (2 + 2 * c), high = new Uint8Array(file, at, K), low = new Uint8Array(file, at + K, K), q = new Uint16Array(K);
    for (let i = 0; i < n; i++) for (let a = start[i], j = a; j < start[i + 1]; j++) {
      const x = high[j] * 256 + low[j], off = x & 1 ? -(x + 1) / 2 : x / 2;
      const guess = c > 2 ? (big[j] === big[j - 1] ? q[j - 1] : 256) : q[j - 1] + (j - a < 2 ? 0 : Math.round(((q[j - 1] - q[j - 2]) * (frame[j] - frame[j - 1])) / (frame[j - 1] - frame[j - 2])));
      q[j] = j === a ? x : guess + off;
    }
    return q;
  };
  const [x, y, z, ...turn] = [0, 1, 2, 3, 4, 5].map(channel), pos = new Float32Array(K * 3), rot = new Float32Array(K * 4), LO = [-16, -0.5, -15];
  for (let j = 0; j < K; j++) {
    [x, y, z].forEach((q, k) => { pos[j * 3 + k] = ((q[j] * 4 + 1.5) / 65535) * 32 + LO[k]; });
    let sum = 0;
    for (let k = 3, part = 2; k >= 0; k--) if (k !== big[j]) { const c = (((turn[part--][j] * 2 + 0.5) / 1023) * 2 - 1) * Math.SQRT1_2; rot[j * 4 + k] = c; sum += c * c; }
    rot[j * 4 + big[j]] = Math.sqrt(Math.max(0, 1 - sum));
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
