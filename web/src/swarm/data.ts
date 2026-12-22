// The 2,000 parcels. Category codes come from the contest's sample file; everything personal is invented here.
import raw from './parcels.json' with { type: 'json' };
import { CELL, SIZES } from './pack.ts';

export const N = 2000;
type Field = 'reason' | 'brand' | 'city' | 'language' | 'item' | 'amount' | 'attempt';

export const values = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v.values])) as Record<Field, (string | number)[]>;
export const codes = Object.fromEntries(
  Object.entries(raw).map(([k, v]) => [k, Uint8Array.from(v.codes, (c) => parseInt(c, 36))]),
) as Record<Field, Uint8Array>;

export const LABELS: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'Not reachable',
  ADDRESS_ISSUE: 'Address issue',
  FUTURE_DELIVERY_REQUESTED: 'Wants it later',
  CUSTOMER_REFUSED: 'Refused',
  COD_NOT_READY: 'Cash not ready',
  hi: 'Hindi', en: 'English', ta: 'Tamil', none: 'Not known',
};
export const label = (v: string | number) => LABELS[v] ?? String(v);

/** Size class of each parcel: the carton is as big as the product inside it. */
export const sizeList = Object.values(SIZES);
const sizeOfItem = values.item.map((name) => Object.keys(SIZES).indexOf(String(name)));
export const sizeOf = Uint8Array.from(codes.item, (i) => sizeOfItem[i]);

/** Floats per box in a pose buffer: x, y, z, visible, then rotation as a quaternion. */
export const STRIDE = 8;

/** Half length, height and width of every box in metres. A little smaller than its slot, so neighbours show a dark joint. */
const GAP = 0.004;
export const halfSizes = new Float32Array(N * 3);
for (let i = 0; i < N; i++) {
  const [l, w, h] = sizeList[sizeOf[i]];
  halfSizes.set([(l * CELL) / 2 - GAP, (h * CELL) / 2 - GAP, (w * CELL) / 2 - GAP], i * 3);
}

/** Small deterministic random numbers, so every visit shows the same 2,000 boxes. */
export function randomizer(seed: number) {
  let s = (seed * 48271 + 11) % 2147483647;
  return () => ((s = (s * 48271) % 2147483647) / 2147483647);
}
