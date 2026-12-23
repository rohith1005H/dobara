// All GLSL lives here. The frame is built in this order:
//   shadow map -> G-buffer (what is each pixel?) -> bounce light at half size -> lighting -> temporal smoothing -> print
// "G-buffer" means we first store colour, normal and motion per pixel, then light every pixel exactly once.
// That is what makes 2,000 overlapping boxes affordable on an integrated GPU.

export const BEVEL = 0.007;

/** What makes a box special. Flags add up, and travel in the fourth number of `iLook`. */
export const FLAG = {
  white: 1,        // a white carton with red tape: needs a person
  open: 2,         // the lid is off: its two flaps are drawn as separate boxes
  flapA: 4, flapB: 8,   // half a lid. Its outside carries exactly what the closed lid showed there: tape, seam, label
  plain: 16,       // bare board: inside walls and dust flaps
  paper: 32,       // the slip of paper inside
  address: 64,     // a large blank label on the lid, for the sign-in
};

const common = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
const float PI = 3.14159265;
float sq(float x) { return x * x; }
float hash1(float n) { return fract(sin(n * 78.233) * 43758.5453); }
// Interleaved gradient noise: cheap noise that the temporal pass averages away cleanly.
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 rotate(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec2 octEncode(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 e = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return e * 0.5 + 0.5;
}
vec3 octDecode(vec2 e) {
  e = e * 2.0 - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  float t = max(-n.z, 0.0);
  n.x += n.x >= 0.0 ? -t : t; n.y += n.y >= 0.0 ? -t : t;
  return normalize(n);
}
// A direction in four 8-bit channels (two bytes per axis). All zero means "this pixel is the room".
vec4 packNormal(vec3 n) { vec2 e = clamp(octEncode(n), 0.002, 0.998) * 255.0; return vec4(floor(e) / 255.0, fract(e)); }
bool isRoomPixel(vec4 t) { return t.x + t.y == 0.0; }
vec3 unpackNormal(vec4 t) { return octDecode((t.xy * 255.0 + t.zw) / 255.0); }
`;

/** Shared by every pass that needs to know where a pixel is. */
const camera = /* glsl */ `
uniform mat4 uViewProj, uInvViewProj, uViewProjClean, uPrevViewProjClean, uView;
uniform vec3 uEye;
uniform vec2 uSize;     // size of the full-resolution buffers in pixels
uniform float uFrame;
vec3 worldFromDepth(vec2 uv, float depth) {
  vec4 p = uInvViewProj * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
`;

/** How much of the lid a large address label covers. */
export const ADDRESS = [0.88, 0.84];
/** Where the printed address labels lie on the print sheet: step between them, y, width, height. */
export const ADDRESS_CELL = [408, 1792, 344, 256];

/** The room: a seamless painted cove. Floor, curve and wall are one surface, so its normal can be computed exactly. */
export const ROOM = { wall: -14.0, curve: 7.0 };
const room = /* glsl */ `
const float WALL_Z = ${ROOM.wall.toFixed(1)}, CURVE = ${ROOM.curve.toFixed(1)};
vec3 roomNormal(vec3 p) {
  vec2 c = vec2(WALL_Z + CURVE, CURVE);           // centre of the curve in (z, y)
  if (p.z > c.x) return vec3(0, 1, 0);
  if (p.y > c.y) return vec3(0, 0, 1);
  return normalize(vec3(0.0, c.y - p.y, c.x - p.z));
}
`;

// ------------------------------------------------------------------ boxes

const boxVertexCommon = /* glsl */ `
in vec3 corner;    // which of the 8 corners, as signs
in vec3 bevel;     // which face this vertex belongs to: gives soft rounded edges from 24 vertices
in vec4 iSize;     // half length, half height, half width, random
in vec4 iPos;      // position now, w = visible
in vec4 iQuat;     // rotation now
const float BEVEL = ${BEVEL};
vec3 localPosition() { float r = min(BEVEL, 0.4 * min(iSize.x, min(iSize.y, iSize.z))); return corner * (iSize.xyz - r) + bevel * r; }
`;

export const boxVertex = /* glsl */ `${common}
${boxVertexCommon}
uniform mat4 uViewProj, uViewProjClean, uPrevViewProjClean;
in vec4 iPos0;     // position and rotation one frame ago, for motion vectors
in vec4 iQuat0;
in vec4 iCode;     // brand, city, reason, amount
in vec4 iLook;     // item, tape kind, label face, special
out vec3 vLocal, vNormalL;
out vec4 vNow, vBefore;
flat out vec4 vSize, vCode, vLook, vQuat;
void main() {
  vec3 p = localPosition();
  vec3 world = iPos.xyz + rotate(iQuat, p) ;
  vec3 before = iPos0.xyz + rotate(iQuat0, p);
  vLocal = p; vNormalL = bevel;
  vSize = iSize; vCode = iCode; vLook = iLook; vQuat = iQuat;
  vNow = uViewProjClean * vec4(world, 1.0);
  vBefore = uPrevViewProjClean * vec4(before, 1.0);
  gl_Position = iPos.w > 0.5 ? uViewProj * vec4(world, 1.0) : vec4(0, 0, 2, 1);
}`;

export const boxFragment = /* glsl */ `${common}
uniform sampler2D uKraft;   // r: paper tone, g: blotches, ba: surface slope
uniform sampler2D uPrint;   // r: ink for labels and carton print
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;
layout(location = 2) out vec2 outMotion;
in vec3 vLocal, vNormalL;
in vec4 vNow, vBefore;
flat in vec4 vSize, vCode, vLook, vQuat;

// Reads one cell of the print sheet. \`cell\` is x, y, w, h in 1/2048ths, \`p\` runs 0..1 inside it.
float ink(vec4 cell, vec2 p, vec2 dx, vec2 dy) {
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 0.0;
  vec2 uv = (cell.xy + vec2(p.x, 1.0 - p.y) * cell.zw) / 2048.0;
  vec2 k = vec2(cell.z, -cell.w) / 2048.0;
  return textureGrad(uPrint, uv, dx * k, dy * k).r;
}
vec4 brandCell(float i)  { return vec4(mod(i, 2.0) * 512.0, floor(i / 2.0) * 96.0, 512, 96); }
vec4 cityCell(float i)   { return vec4(1024.0 + mod(i, 2.0) * 512.0, floor(i / 2.0) * 96.0, 512, 96); }
vec4 reasonCell(float i) { return vec4(mod(i, 4.0) * 512.0, 480.0 + floor(i / 4.0) * 64.0, 512, 64); }
vec4 amountCell(float i) { return vec4(mod(i, 8.0) * 256.0, 608.0 + floor(i / 8.0) * 64.0, 256, 64); }
vec4 barsCell(float i)   { return vec4(mod(i, 4.0) * 512.0, 864.0 + floor(i / 4.0) * 96.0, 512, 96); }
vec4 cartonCell(float i) { return vec4(mod(i, 4.0) * 512.0, 1056.0 + floor(i / 4.0) * 160.0, 512, 160); }
vec4 markCell(float i)   { return vec4(i * 256.0, 1536.0, 256, 256); }

uniform vec3 uOpenHalf;     // half size of the carton that is open right now

void main() {
  int flags = int(vLook.w + 0.5);
  bool white = (flags & 1) > 0, flap = (flags & 12) > 0, paperSlip = (flags & 32) > 0, address = (flags & 64) > 0;
  float seed = vSize.w;
  vec3 h = vSize.xyz;
  vec3 a = abs(vNormalL);
  // Which face are we on, and where on it, in metres from its centre?
  int axis = a.x > a.y && a.x > a.z ? 0 : a.y > a.z ? 1 : 2;
  float side = axis == 0 ? sign(vNormalL.x) : axis == 1 ? sign(vNormalL.y) : sign(vNormalL.z);
  vec2 p = axis == 0 ? vec2(vLocal.z * -side, vLocal.y) : axis == 1 ? vec2(vLocal.x, vLocal.z * -side) : vec2(vLocal.x * side, vLocal.y);
  vec2 b = axis == 0 ? vec2(h.z, h.y) : axis == 1 ? vec2(h.x, h.z) : vec2(h.x, h.y);
  float face = float(axis) * 2.0 + (side > 0.0 ? 1.0 : 0.0);
  bool lid = face == 3.0;
  if ((flags & 2) > 0 && lid) discard;
  if (flap && lid) { h = uOpenHalf; b = h.xz; p.y += (flags & 4) > 0 ? h.z * 0.5 : -h.z * 0.5; }     // look up the closed lid at this spot
  bool plain = (flags & 48) > 0 || (flap && !lid);
  float r1 = hash1(seed * 91.7 + face * 1.37), r2 = hash1(seed * 37.1 + face * 2.71), r3 = hash1(seed * 13.3 + 5.1);

  // --- paper
  vec2 kp = p * 1.9 + vec2(r1, r2) * 7.0;
  if (r1 > 0.5) kp = kp.yx;
  vec4 k = texture(uKraft, kp);
  vec4 kBig = texture(uKraft, p * 0.31 + vec2(r2, r1) * 3.0);
  float tone = mix(0.90, 1.08, hash1(seed * 17.0)) * (hash1(seed * 29.0) > 0.94 ? 0.80 : 1.0);                 // some cartons are fresher than others
  vec3 kraft = mix(vec3(0.565, 0.395, 0.205), vec3(0.475, 0.335, 0.190), hash1(seed * 53.0)) * tone;
  if (white) kraft = vec3(0.73, 0.81, 0.85) * mix(0.94, 1.02, tone);
  vec3 color = kraft * (white ? 0.88 + 0.22 * k.r : 0.72 + 0.56 * k.r) * (white ? 0.94 + 0.10 * kBig.g : 0.80 + 0.40 * kBig.g);
  float rough = 0.82;
  vec2 slope = (k.ba - 0.5) * 0.55 + (kBig.ba - 0.5) * 0.35;

  // Panels are never flat: they belly out a little, so each catches light as a gentle gradient.
  slope += (p / b) * mix(-0.02, 0.085, r2);
  if (paperSlip) { color = vec3(0.80, 0.89, 0.93) * (0.97 + 0.05 * k.r); slope = (kBig.ba - 0.5) * 0.10; rough = 0.7; }

  // --- wear along edges and corners
  vec2 e = b - abs(p);
  float edge = min(e.x, e.y);
  float cornerDist = length(max(vec2(0.035) - e, 0.0)) / 0.035;
  float worn = smoothstep(0.012, 0.0, edge - (kBig.r - 0.5) * 0.018 - (k.r - 0.5) * 0.01) * (paperSlip ? 0.0 : 1.0);
  if (plain && !paperSlip && min(b.x, b.y) < 0.006) {               // the cut edge of the board: two liners and the wave between them
    vec2 c = b.x < b.y ? p.yx : p; float half_ = min(b.x, b.y), wave = sin(c.x * 2.0 * PI / 0.0075) * half_ * 0.62;
    color *= mix(1.12, 0.50, smoothstep(0.0009, 0.0018, abs(c.y - wave)) * smoothstep(half_, half_ * 0.72, abs(c.y)));
  }
  color = mix(color, color * 1.28 + vec3(0.03, 0.025, 0.02), worn * mix(0.25, 0.75, r3));
  color *= 1.0 - 0.28 * smoothstep(0.75, 1.3, cornerDist) * step(0.45, r1);
  // An occasional long crease where the carton took a knock.
  float crease = abs(dot(p - b * (vec2(r1, r2) - 0.5), normalize(vec2(r2 - 0.5, r1 - 0.4)))) ;
  float creaseMask = smoothstep(0.004, 0.0, crease) * step(0.62, r2) * smoothstep(0.0, 0.05, kBig.g - 0.42);
  color *= 1.0 + 0.16 * creaseMask; slope += creaseMask * vec2(0.25, -0.2);

  // --- closing flaps and tape (top and bottom, folding over onto the two ends)
  float tapeHalf = min(0.026, b.y * 0.42);
  float across = axis == 1 ? p.y : p.x;
  float over = min(0.075, h.y * 0.75);
  bool onLid = axis == 1 && !plain;
  bool onEnd = axis == 0 && e.y < over && !plain;
  if (onLid) {                                                     // the seam where two flaps meet
    float seam = smoothstep(0.0024, 0.0006, abs(across + (r3 - 0.5) * 0.002));
    color *= 1.0 - 0.62 * seam;
  }
  if (axis == 0 && !plain) {                                       // the cut edge of the flaps, seen from the end
    float board = smoothstep(0.0016, 0.0004, abs(e.y - 0.0055)) * step(0.0, p.y);
    color *= 1.0 - 0.35 * board;
  }
  if (onLid || onEnd) {
    float skew = (r3 - 0.5) * 0.012;
    float d = tapeHalf - abs(across + skew + (onLid ? p.x * (r3 - 0.5) * 0.02 : 0.0));
    float ragged = onEnd ? (over - e.y) - 0.0025 * abs(fract(across * 260.0) - 0.5) : 1.0;
    float tape = smoothstep(0.0, 0.0010, min(d, ragged));
    if (tape > 0.0) {
      float brown = step(0.62, vLook.y);
      vec3 clearTape = color * vec3(0.80, 0.70, 0.56);
      vec3 brownTape = vec3(0.235, 0.115, 0.042) * (0.9 + 0.2 * k.r);
      if (white) { brown = 1.0; brownTape = vec3(0.52, 0.012, 0.040) * (0.92 + 0.16 * k.r); }
      vec3 t = mix(clearTape, brownTape, brown);
      float bubble = smoothstep(0.55, 0.75, kBig.r) * (1.0 - brown);
      t = mix(t, color * 1.06, bubble * 0.5);
      color = mix(color, t, tape);
      rough = mix(rough, mix(0.27, 0.36, brown) + 0.16 * kBig.g, tape);
      slope = mix(slope, (kBig.ba - 0.5) * 0.5 + vec2(sin(p.x * 90.0 + r1 * 20.0) * 0.012, 0.0), tape * 0.8);
      color *= 1.0 - 0.25 * smoothstep(0.0016, 0.0, d) * tape;       // the tape's own edge
    }
  }

  // --- print on the long sides: the brand, and handling marks
  vec2 dx = dFdx(p), dy = dFdy(p);
  if (axis == 2 && !plain) {
    float w = min(b.x * 1.15, b.y * 3.6);
    vec2 s = vec2(w, w * 0.3125);
    vec2 q = (p + vec2(b.x * 0.10 * (r1 - 0.5), 0.0)) / s + 0.5;
    if (r3 > 0.34) color *= mix(vec3(1.0), vec3(0.30, 0.22, 0.19), 0.86 * ink(cartonCell(vCode.x), q, dx / s, dy / s) * (0.75 + 0.35 * k.r));
  }
  if (axis == 0 && b.x > 0.08 && !plain) {
    float s = min(b.x, b.y) * 0.62;
    vec2 q = (p - vec2(b.x - s * 0.72, -b.y + s * 0.72)) / s + 0.5;
    if (r3 < 0.72) color *= mix(vec3(1.0), vec3(0.30, 0.22, 0.19), 0.84 * ink(markCell(floor(r3 * 11.0 / 3.0)), q, dx / s, dy / s));
  }

  // --- the shipping label: true to this parcel's own data
  bool labelHere = !plain && !address && (vLook.z < 0.5 ? lid : vLook.z < 1.5 ? face == 5.0 : face == 4.0);
  if (address && lid) {                                            // a large label. The words on the sign-in label are real HTML, the others are printed
    vec2 inside = b * vec2(${ADDRESS[0].toFixed(3)}, ${ADDRESS[1].toFixed(3)}) - abs(p);
    float on = smoothstep(0.0, 0.0008, min(inside.x, inside.y));
    color = mix(color, vec3(0.80, 0.88, 0.92) * (0.97 + 0.05 * kBig.g), on); rough = mix(rough, 0.5, on);
    slope = mix(slope, (kBig.ba - 0.5) * 0.14, on * 0.9);
    if (vLook.z > 9.5) {
      vec2 s = b * vec2(${(ADDRESS[0] * 2).toFixed(3)}, ${(ADDRESS[1] * 2).toFixed(3)});
      color = mix(color, vec3(0.032, 0.026, 0.030), on * 0.97 * ink(vec4((vLook.z - 10.0) * ${ADDRESS_CELL[0]}.0, ${ADDRESS_CELL.slice(1).map((v) => v + '.0').join(', ')}), p / s + 0.5, dx / s, dy / s));
    }
    color *= 1.0 - 0.25 * smoothstep(0.0016, 0.0, abs(min(inside.x, inside.y)));
  }
  if (labelHere) {
    float lw = min(0.165, min(b.x * 1.62, b.y * 2.35));
    vec2 l = vec2(lw, lw * 0.64) * 0.5;
    vec2 center = vec2((b.x - l.x) * mix(-0.75, 0.75, r1), (b.y - l.y) * mix(-0.55, 0.6, r2));
    float turn = (hash1(seed * 7.7) - 0.5) * 0.09;
    vec2 q = p - center; q = vec2(q.x * cos(turn) + q.y * sin(turn), -q.x * sin(turn) + q.y * cos(turn));
    vec2 inside = l - abs(q);
    float label = smoothstep(0.0, 0.0008, min(inside.x, inside.y));
    if (label > 0.0) {
      vec2 u = q / (l * 2.0) + 0.5;
      vec2 ux = dx / (l * 2.0), uy = dy / (l * 2.0);
      float t = 0.0;
      t = max(t, ink(brandCell(vCode.x),  (u - vec2(0.05, 0.76)) / vec2(0.52, 0.17), ux / vec2(0.52, 0.17), uy / vec2(0.52, 0.17)));
      t = max(t, ink(amountCell(vCode.w), (u - vec2(0.62, 0.77)) / vec2(0.34, 0.14), ux / vec2(0.34, 0.14), uy / vec2(0.34, 0.14)));
      t = max(t, ink(cityCell(vCode.y),   (u - vec2(0.05, 0.50)) / vec2(0.66, 0.21), ux / vec2(0.66, 0.21), uy / vec2(0.66, 0.21)));
      t = max(t, ink(barsCell(floor(hash1(seed * 3.3) * 8.0)), (u - vec2(0.05, 0.06)) / vec2(0.90, 0.20), ux / vec2(0.90, 0.20), uy / vec2(0.90, 0.20)));
      vec2 rq = (u - vec2(0.05, 0.30)) / vec2(0.90, 0.16);
      if (rq.x > 0.0 && rq.y > 0.0 && rq.x < 1.0 && rq.y < 1.0)
        t = 1.0 - ink(reasonCell(vCode.z), (u - vec2(0.07, 0.315)) / vec2(0.86, 0.13), ux / vec2(0.86, 0.13), uy / vec2(0.86, 0.13));
      t = max(t, step(abs(u.y - 0.735), 0.006) * step(0.05, u.x) * step(u.x, 0.95));
      vec3 paper = vec3(0.80, 0.785, 0.75) * (0.93 + 0.12 * kBig.g);
      vec3 printed = mix(paper, vec3(0.035, 0.032, 0.035), t * 0.96);
      color = mix(color, printed, label);
      rough = mix(rough, 0.46, label);
      slope = mix(slope, (kBig.ba - 0.5) * 0.22, label * 0.85);
      color *= 1.0 - 0.22 * smoothstep(0.0014, 0.0, min(inside.x, inside.y));
    }
  }

  // Slope is in face coordinates; turn it back into a 3D normal.
  vec3 n = normalize(vNormalL);
  vec3 tx = axis == 0 ? vec3(0, 0, -side) : axis == 1 ? vec3(1, 0, 0) : vec3(side, 0, 0);
  vec3 ty = axis == 1 ? vec3(0, 0, -side) : vec3(0, 1, 0);
  n = normalize(n - (tx * slope.x + ty * slope.y) * 0.5);

  outColor = vec4(sqrt(clamp(color, 0.0, 1.0)), rough);
  outNormal = packNormal(rotate(vQuat, n));
  outMotion = (vNow.xy / vNow.w - vBefore.xy / vBefore.w) * 0.5;
}`;

export const boxShadowVertex = /* glsl */ `${common}
${boxVertexCommon}
in vec4 iLook;
uniform mat4 uSun;
void main() {
  vec3 p = localPosition();
  if ((int(iLook.w + 0.5) & 2) > 0) p.y = min(p.y, iSize.y - 0.05);      // the lid is off, so light falls in
  gl_Position = iPos.w > 0.5 ? uSun * vec4(iPos.xyz + rotate(iQuat, p), 1.0) : vec4(0, 0, 2, 1);
}`;
export const emptyFragment = `precision highp float; void main() {}`;

// ------------------------------------------------------------------ room

export const roomVertex = /* glsl */ `${common}
uniform mat4 uViewProj, uViewProjClean, uPrevViewProjClean;
in vec3 position;
out vec4 vNow, vBefore;
void main() {
  vNow = uViewProjClean * vec4(position, 1.0);
  vBefore = uPrevViewProjClean * vec4(position, 1.0);
  gl_Position = uViewProj * vec4(position, 1.0);
}`;

export const roomFragment = /* glsl */ `${common}
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;
layout(location = 2) out vec2 outMotion;
in vec4 vNow, vBefore;
void main() {
  outColor = vec4(0, 0, 0, 0.9);
  outNormal = vec4(0.0);
  outMotion = (vNow.xy / vNow.w - vBefore.xy / vBefore.w) * 0.5;
}`;

// ------------------------------------------------------------------ light

export const screenVertex = /* glsl */ `
in vec3 position; out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Light that has bounced. Knows about the sun, the painted room, and how crowded the air is (a coarse 3D density map of all boxes). */
const light = /* glsl */ `
uniform sampler2D uShadow, uShadowNear;     // the whole room, and a sharp close-up around whatever the camera is looking at
uniform sampler3D uCrowd;
uniform mat4 uSun, uSunNear;
uniform float uNearSpan;                    // size of the close-up in metres, 0 when there is none
uniform vec3 uSunDir, uSunColor, uPaint, uAir;
uniform float uSunSoft, uSunSpan, uSunDepth, uFill;
uniform vec3 uCrowdMin, uCrowdSize;
uniform vec4 uGate;      // the opening the sun shines through, in metres as seen from the sun: left, right, slant, softness
uniform float uShade;    // the floor nearer than this z is in shadow
uniform vec3 uSunRight, uSunUp;

vec3 sunCoord(vec3 p) { return (uSun * vec4(p, 1.0)).xyz * 0.5 + 0.5; }
float gate(vec3 p) {
  float x = dot(p, uSunRight) + dot(p, uSunUp) * uGate.z;
  float z = p.z - p.y * uSunDir.z / uSunDir.y;      // where on the floor the sunlight through this point would land
  return smoothstep(uGate.x - uGate.w, uGate.x + uGate.w, x) * smoothstep(uGate.y + uGate.w, uGate.y - uGate.w, x) * smoothstep(uShade + 0.12, uShade - 0.12, z);
}
// One hard tap: is this point in the sun? Used for bounce light, where blur comes for free.
float sunTap(vec3 p) {
  vec3 c = sunCoord(p);
  if (any(lessThan(c.xy, vec2(0.0))) || any(greaterThan(c, vec3(1.0)))) return gate(p);
  return step(c.z - 0.0012, textureLod(uShadow, c.xy, 0.0).r) * gate(p);
}
`;

/**
 * Half-size pass. rgb: light arriving from the room and other boxes. a: fine contact occlusion.
 * Six wide cones are walked through the density map; a cone that leaves the crowd sees the painted room,
 * and if the paint it hits is in the sun, that patch throws its colour back.
 */
export const bounceFragment = /* glsl */ `${common}
${camera}${room}${light}
uniform sampler2D uDepth, uNormal;
uniform mat4 uProj;
uniform float uSlices;
in vec2 vUv;
out vec4 outColor;

float crowd(vec3 p, float lod) {
  vec3 c = (p - uCrowdMin) / uCrowdSize;
  if (any(lessThan(c, vec3(0.0))) || any(greaterThan(c, vec3(1.0)))) return 0.0;
  return textureLod(uCrowd, c, lod).r;
}
vec3 roomLight(vec3 p, vec3 d) {
  // Where does this ray meet the room?
  float tFloor = d.y < -0.02 ? -p.y / d.y : 1e3;
  float tWall = d.z < -0.02 ? (WALL_Z + 1.5 - p.z) / d.z : 1e3;
  float t = min(tFloor, tWall);
  // The unlit side of the studio. Behind the camera it is a little less red, so cardboard in shade still looks like cardboard.
  vec3 open = mix(uAir, vec3(0.215, 0.092, 0.070), smoothstep(-0.3, 0.9, d.z)) * mix(0.55, 1.0, d.y * 0.5 + 0.5);
  if (t > 40.0) return open;
  vec3 hit = p + d * t;
  float lit = sunTap(hit + vec3(0, 0.03, 0.03)) * max(dot(roomNormal(hit), uSunDir), 0.0);
  return mix(uPaint * (uSunColor * lit * 0.85 + uAir * 0.55), open, smoothstep(12.0, 40.0, t));
}
vec3 viewPos(vec2 uv) { return (uView * vec4(worldFromDepth(uv, textureLod(uDepth, uv, 0.0).r), 1.0)).xyz; }

// Ground-truth ambient occlusion (Jimenez et al.), small radius: the dark line where two boxes touch.
float contact(vec2 uv, vec3 P, vec3 N, float noiseA, float noiseB) {
  vec3 V = normalize(-P);
  const float R = 0.42;
  float px = clamp(R * uProj[1][1] * 0.5 / -P.z, 0.004, 0.22);
  float aspect = uSize.y / uSize.x, sum = 0.0;
  int slices = int(uSlices);
  for (int s = 0; s < slices; s++) {
    float phi = PI * (float(s) + noiseA) / float(slices);
    vec2 dir = vec2(cos(phi), sin(phi));
    vec3 D = vec3(dir, 0.0), ortho = D - dot(D, V) * V, axis = normalize(cross(D, V));
    vec3 pn = N - axis * dot(N, axis);
    float pl = length(pn) + 1e-5, cn = clamp(dot(pn, V) / pl, -1.0, 1.0), n = sign(dot(ortho, pn)) * acos(cn);
    vec2 hor = vec2(cos(n + PI * 0.5), cos(n - PI * 0.5));
    for (int i = 0; i < 4; i++) {
      float t = sq((float(i) + noiseB) / 4.0) + 0.012;
      vec2 o = dir * vec2(aspect, 1.0) * t * px;
      vec3 a = viewPos(uv + o) - P, b = viewPos(uv - o) - P;
      float la = length(a), lb = length(b);
      hor.x = max(hor.x, mix(cos(n + PI * 0.5), dot(a / la, V), clamp(2.0 - 2.0 * la / R, 0.0, 1.0)));
      hor.y = max(hor.y, mix(cos(n - PI * 0.5), dot(b / lb, V), clamp(2.0 - 2.0 * lb / R, 0.0, 1.0)));
    }
    float h1 = n + clamp(acos(hor.x) - n, -PI * 0.5, PI * 0.5), h0 = n + clamp(-acos(hor.y) - n, -PI * 0.5, PI * 0.5);
    sum += pl * 0.25 * ((cn + 2.0 * h0 * sin(n) - cos(2.0 * h0 - n)) + (cn + 2.0 * h1 * sin(n) - cos(2.0 * h1 - n)));
  }
  return clamp(sum / float(slices), 0.0, 1.0);
}

void main() {
  float depth = textureLod(uDepth, vUv, 0.0).r;
  if (depth >= 1.0) { outColor = vec4(uAir, 1.0); return; }
  vec3 p = worldFromDepth(vUv, depth);
  vec4 nt = textureLod(uNormal, vUv, 0.0);
  vec3 n = isRoomPixel(nt) ? roomNormal(p) : unpackNormal(nt);
  float noise = ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0)), noise2 = ign(gl_FragCoord.yx + 7.13 * mod(uFrame, 64.0) + 31.0);

  vec3 t = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0))), bt = cross(n, t);
  float spin = noise * 2.0 * PI;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 6; i++) {
    float w = i == 0 ? 0.25 : 0.15;
    float a = spin + float(i) * PI * 0.4;
    vec3 d = i == 0 ? n : normalize(n * 0.55 + (t * cos(a) + bt * sin(a)) * 0.83);
    float open = 1.0, dist = 0.30 + 0.12 * noise2;
    for (int j = 0; j < 5; j++) {
      float lod = log2(max(dist * 0.95 / 0.25, 1.0));
      open *= 1.0 - clamp(crowd(p + n * 0.06 + d * dist, lod) * 1.35, 0.0, 1.0) * mix(1.0, 0.55, float(j) / 4.0);
      dist *= 1.75;
    }
    // Blocked light is not black: it has already bounced off warm cardboard.
    vec3 fromBoxes = vec3(0.50, 0.29, 0.145) * (uSunColor * 0.085 + uAir * 0.34);
    sum += w * mix(fromBoxes, roomLight(p + n * 0.05, d), open);
    total += w;
  }
  vec3 P = (uView * vec4(p, 1.0)).xyz, N = mat3(uView) * n;
  outColor = vec4(sum / total * uFill, contact(vUv, P, N, noise, noise2));
  if (!(dot(outColor, vec4(1.0)) < 1e4)) outColor = vec4(uAir, 1.0);      // not a number: phone chips keep it where others drop it, and the blur would spread it
}`;

/** Quarter-size pass: how much sunlit air lies between the eye and each pixel. Shows the beam, and the shadows letters cast through it. */
export const beamFragment = /* glsl */ `${common}
${camera}${light}
uniform sampler2D uDepth;
in vec2 vUv; out vec4 outColor;
void main() {
  vec3 end = worldFromDepth(vUv, textureLod(uDepth, vUv, 0.0).r), ray = end - uEye;
  float far = min(length(ray), 34.0), sum = 0.0, noise = ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0));
  ray = normalize(ray);
  for (int i = 0; i < 14; i++) sum += sunTap(uEye + ray * far * (float(i) + noise) / 14.0);
  outColor = vec4(sum / 14.0 * far, 0.0, 0.0, 1.0);
}`;

/** Half-size pass: what the satin floor mirrors. It is blurred afterwards, which is also what satin does. */
export const mirrorFragment = /* glsl */ `${common}
${camera}
uniform sampler2D uDepth, uNormal, uHistory;
uniform vec2 uNearFar;
in vec2 vUv; out vec4 outColor;
float lin(float z) { z = z * 2.0 - 1.0; return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }
// The floor is satin paint: it holds a soft reflection of what stands on it. Walk the mirrored ray across the screen until it goes behind something.
vec4 reflection(vec3 p, vec3 v, float noise) {
  vec3 r = reflect(-v, vec3(0, 1, 0));
  r = normalize(r + (vec3(noise, fract(noise * 7.31), fract(noise * 13.7)) - 0.5) * vec3(0.10, 0.05, 0.10));
  float t = 0.05 + 0.06 * noise, before = 0.0;
  for (int i = 0; i < 16; i++) {
    vec3 q = p + r * t; vec4 c = uViewProj * vec4(q, 1.0); vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
    float gap = c.w - lin(textureLod(uDepth, uv, 0.0).r);
    if (gap > 0.0 && gap < 0.35 + (t - before) * 1.5) return vec4(textureLod(uHistory, uv, 0.0).rgb, exp(-t * 0.55) * smoothstep(0.0, 0.06, min(uv.x, 1.0 - uv.x)));
    before = t; t = t * 1.28 + 0.05;
  }
  return vec4(0.0);
}

void main() {
  float depth = textureLod(uDepth, vUv, 0.0).r;
  outColor = vec4(0.0);
  if (depth >= 1.0 || !isRoomPixel(textureLod(uNormal, vUv, 0.0))) return;
  vec3 p = worldFromDepth(vUv, depth);
  if (p.y > 0.02) return;
  vec4 m = reflection(p, normalize(uEye - p), ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0)));
  outColor = vec4(min(m.rgb, vec3(4.0)) * m.a, m.a);
}`;

/** Smooths the half-size bounce light without smearing it across edges. */
export const bounceBlurFragment = /* glsl */ `${common}
uniform sampler2D uMap, uDepth;
uniform vec2 uStep;
uniform vec2 uNearFar;
in vec2 vUv; out vec4 outColor;
float lin(vec2 uv) { float z = textureLod(uDepth, uv, 0.0).r * 2.0 - 1.0; return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }
void main() {
  float d0 = lin(vUv), sum = 0.0; vec4 c = vec4(0.0);
  for (int i = -2; i <= 2; i++) {
    vec2 uv = vUv + uStep * float(i);
    float w = exp(-abs(lin(uv) - d0) / (0.012 * d0)) * (i == 0 ? 1.0 : 0.8) + 1e-4;
    c += textureLod(uMap, uv, 0.0) * w; sum += w;
  }
  outColor = c / sum;
}`;

export const lightFragment = /* glsl */ `${common}
${camera}${room}${light}
uniform sampler2D uDepth, uNormal, uColor, uBounce, uBeam, uMirror, uWallText;
uniform float uHaze, uPolish;
uniform mat4 uWallView;    // lettering painted on the wall, projected from where the opening camera stands so it reads flat
uniform float uWallInk;
uniform vec2 uNearFar;
uniform float uTaps, uSunTexel;
in vec2 vUv;
out vec4 outColor;

float lin(float z) { z = z * 2.0 - 1.0; return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }

// Soft sun shadow: sharp where things touch, softer the further the shadow has travelled.
float shadowIn(sampler2D map, mat4 sun, float span, float texel, vec3 p, vec3 n, float noise) {
  vec3 c = (sun * vec4(p + n * texel * 1.3 + uSunDir * min(0.012, texel), 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(c.xy, vec2(0.0))) || any(greaterThan(c, vec3(1.0)))) return 1.0;    // outside the map: nothing in the way
  float bias = min(0.01, texel * 1.5) / uSunDepth, search = uSunSoft * 7.0 / span, blockers = 0.0, depth = 0.0;
  float turn = noise * 2.0 * PI;
  for (int i = 0; i < 6; i++) {
    float r = sqrt((float(i) + 0.5) / 6.0), a = float(i) * 2.399963 + turn;
    float z = textureLod(map, c.xy + vec2(cos(a), sin(a)) * r * search, 0.0).r;
    if (z < c.z - bias) { blockers += 1.0; depth += z; }
  }
  if (blockers < 0.5) return 1.0;
  float gap = (c.z - depth / blockers) * uSunDepth;
  float radius = clamp(gap * uSunSoft, texel * 1.9, 0.6) / span, lit = 0.0;
  int taps = int(uTaps);
  for (int i = 0; i < taps; i++) {
    float r = sqrt((float(i) + 0.5) / float(taps)), a = float(i) * 2.399963 + turn;
    vec2 within = fract(noise * vec2(7.13, 13.71) + float(i) * vec2(0.618034, 0.754878)) - 0.5;      // a random spot inside the map's grid square, or the grid shows as little steps
    lit += step(c.z - bias - r * radius * span * 0.45 / uSunDepth, textureLod(map, c.xy + vec2(cos(a), sin(a)) * r * radius + within * texel / span, 0.0).r);
  }
  return lit / float(taps);
}
float sunShadow(vec3 p, vec3 n, float noise) {
  if (uNearSpan > 0.0) {
    vec2 c = (uSunNear * vec4(p, 1.0)).xy;
    if (max(abs(c.x), abs(c.y)) < 0.94) return shadowIn(uShadowNear, uSunNear, uNearSpan, uNearSpan / 1024.0, p, n, noise);
  }
  return shadowIn(uShadow, uSun, uSunSpan, uSunTexel, p, n, noise);
}

vec4 bounceAt(float z) {
  // Pick the half-size neighbours that lie at the same depth as this pixel.
  vec2 half_ = uSize * 0.5, base = floor(vUv * half_ - 0.5), f = vUv * half_ - 0.5 - base;
  vec4 sum = vec4(0.0); float total = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1), uv = (base + o + 0.5) / half_;
    float w = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y);
    w *= exp(-abs(lin(textureLod(uDepth, uv, 0.0).r) - z) / (0.01 * z)); w += 1e-4;
    sum += textureLod(uBounce, uv, 0.0) * w; total += w;
  }
  return sum / total;
}

void main() {
  float depth = textureLod(uDepth, vUv, 0.0).r;
  vec3 fog = uPaint * uAir * 1.1, sunlitAir = (uPaint * 0.8 + 0.035) * uSunColor * texture(uBeam, vUv).r * uHaze;
  if (depth >= 1.0) { outColor = vec4(fog + sunlitAir, 1.0); return; }
  vec3 p = worldFromDepth(vUv, depth), v = normalize(uEye - p);
  vec4 g = textureLod(uColor, vUv, 0.0), nt = textureLod(uNormal, vUv, 0.0);
  bool isRoom = isRoomPixel(nt);
  vec3 n = isRoom ? roomNormal(p) : unpackNormal(nt);
  vec3 albedo = isRoom ? uPaint : g.rgb * g.rgb;
  float rough = g.a, noise = ign(gl_FragCoord.xy + 5.588238 * mod(uFrame, 64.0));

  if (isRoom && uWallInk > 0.0) {
    vec4 w = uWallView * vec4(p, 1.0); vec2 u = w.xy / w.w * 0.5 + 0.5;
    if (w.w > 0.0 && all(greaterThan(u, vec2(0.0))) && all(lessThan(u, vec2(1.0)))) albedo = mix(albedo, vec3(0.86, 0.94, 0.98), textureLod(uWallText, u, 0.0).r * uWallInk);
  }

  float nl = max(dot(n, uSunDir), 0.0);
  float sun = nl > 0.0 ? sunShadow(p, n, noise) * gate(p) : 0.0;
  vec4 bounce = bounceAt(lin(depth));
  // Occlusion between pale surfaces lifts and tints instead of going grey (Jimenez multi-bounce fit).
  vec3 ao = max(vec3(bounce.a), ((bounce.a * (2.0404 * albedo - 0.3324) - (4.7951 * albedo - 0.6417)) * bounce.a + (2.7552 * albedo + 0.6903)) * bounce.a);

  vec3 color = albedo * (uSunColor * nl * sun + bounce.rgb * ao);

  if (isRoom && p.y < 0.02) {
    vec4 m = texture(uMirror, vUv);
    float f = (0.05 + 0.75 * pow(1.0 - max(v.y, 0.0), 4.0)) * uPolish;
    color = color * (1.0 - m.a * f) + m.rgb * f;
  }

  // Gloss: only tape and labels have much of it.
  if (!isRoom) {
    vec3 hv = normalize(v + uSunDir);
    float a2 = sq(rough * rough), nh = max(dot(n, hv), 0.0), nv = max(dot(n, v), 0.02);
    float D = a2 / (PI * sq(nh * nh * (a2 - 1.0) + 1.0));
    float F = 0.04 + 0.96 * pow(1.0 - max(dot(v, hv), 0.0), 5.0);
    float V = 0.25 / mix(nl * nv, 1.0, rough * 0.5 + 0.1);
    color += uSunColor * nl * sun * min(D * F * V, 6.0);
    vec3 r = reflect(-v, n);
    float Fe = 0.04 + (max(1.0 - rough, 0.04) - 0.04) * pow(1.0 - nv, 5.0);
    float strip = smoothstep(0.35, 0.75, r.y) * smoothstep(1.0, 0.6, r.y);   // a long soft light overhead, for the tape to catch
    color += Fe * bounce.a * (uPaint * 0.35 + strip * vec3(1.6, 1.45, 1.35) * (1.0 - rough)) * smoothstep(0.75, 0.25, rough);
  }

  // Air. Distance settles into the colour of the room.
  float far = length(uEye - p);
  color = mix(color, fog, 1.0 - exp(-max(far - 7.0, 0.0) * 0.010)) + sunlitAir;
  if (!(dot(color, vec3(1.0)) < 1e4)) color = fog;      // one bad pixel would stay in the history for good
  outColor = vec4(color, 1.0);
}`;

/** Temporal smoothing: each frame is slightly offset; blending the history gives film-like edges and shadows. */
export const temporalFragment = /* glsl */ `${common}
uniform sampler2D uNow, uHistory, uMotion, uDepth;
uniform vec2 uSize;
uniform float uBlend;
in vec2 vUv; out vec4 outColor;
vec3 toYCo(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 fromYCo(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }
vec3 squash(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3); }
vec3 history(vec2 uv) {   // Catmull-Rom in 5 taps, so repeated reads do not blur
  vec2 s = uv * uSize, c = floor(s - 0.5) + 0.5, f = s - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, p0 = (c - 1.0) / uSize, p3 = (c + 2.0) / uSize, p12 = (c + w2 / w12) / uSize;
  vec4 r = vec4(textureLod(uHistory, vec2(p12.x, p0.y), 0.0).rgb, 1.0) * (w12.x * w0.y)
         + vec4(textureLod(uHistory, vec2(p0.x, p12.y), 0.0).rgb, 1.0) * (w0.x * w12.y)
         + vec4(textureLod(uHistory, p12, 0.0).rgb, 1.0) * (w12.x * w12.y)
         + vec4(textureLod(uHistory, vec2(p3.x, p12.y), 0.0).rgb, 1.0) * (w3.x * w12.y)
         + vec4(textureLod(uHistory, vec2(p12.x, p3.y), 0.0).rgb, 1.0) * (w12.x * w3.y);
  return max(r.rgb / r.w, 0.0);
}
void main() {
  // Follow the motion of the nearest surface around this pixel, so moving silhouettes stay clean.
  vec2 px = 1.0 / uSize, best = vec2(0.0); float near = 2.0;
  vec3 m1 = vec3(0.0), m2 = vec3(0.0), now = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(i, j) * px;
    float d = textureLod(uDepth, vUv + o, 0.0).r;
    if (d < near) { near = d; best = o; }
    vec3 c = toYCo(squash(textureLod(uNow, vUv + o, 0.0).rgb));
    if (i == 0 && j == 0) now = c;
    m1 += c; m2 += c * c;
  }
  vec2 motion = textureLod(uMotion, vUv + best, 0.0).xy, from = vUv - motion;
  if (uBlend >= 1.0 || any(lessThan(from, vec2(0.0))) || any(greaterThan(from, vec2(1.0)))) { outColor = vec4(unsquash(fromYCo(now)), 1.0); return; }
  m1 /= 9.0; vec3 dev = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
  float still = 1.0 - smoothstep(0.0, 0.5, length(motion * uSize));
  vec3 past = toYCo(squash(history(from))), box = dev * mix(1.0, 3.5, still) + 0.002;
  past = clamp(past, m1 - box, m1 + box);
  outColor = vec4(unsquash(fromYCo(mix(past, now, max(uBlend, mix(0.12, 0.0, still))))), 1.0);
}`;

/** Final print: exposure, a film-like curve that keeps the paint's hue, and fine grain so big flat colour never bands. */
export const printFragment = /* glsl */ `${common}
uniform sampler2D uMap, uMotion;
uniform vec2 uSize;
uniform float uExposure, uFrame, uSharp, uBlur;
in vec2 vUv; out vec4 outColor;
vec3 curve(vec3 c) {
  // Khronos "neutral": leaves mid-tones alone, compresses only highlights.
  float x = min(c.r, min(c.g, c.b)), o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o;
  float peak = max(c.r, max(c.g, c.b)); const float start = 0.8 - 0.04;
  if (peak < start) return c;
  float d = 1.0 - start, np = 1.0 - d * d / (peak + d - start); c *= np / peak;
  return mix(c, vec3(np), 1.0 - 1.0 / (0.15 * (peak - np) + 1.0));
}
void main() {
  vec2 px = 1.0 / uSize;
  vec3 c = textureLod(uMap, vUv, 0.0).rgb;
  // Motion blur along each box's own path. A quick box also smears over whatever is beside it, so look around for the quickest neighbour.
  vec2 own = textureLod(uMotion, vUv, 0.0).xy * uBlur, motion = own;
  float n = fract(sin(dot(gl_FragCoord.xy + uFrame, vec2(12.9898, 78.233))) * 43758.5453);      // plain random: looks like film grain, not like a grid
  for (int i = 0; i < 8; i++) {
    float a = (float(i) + n) * PI * 0.25, r = (i & 1) == 0 ? 0.005 : 0.013;
    vec2 m = textureLod(uMotion, vUv + vec2(cos(a) * uSize.y / uSize.x, sin(a)) * r, 0.0).xy * uBlur;
    if (dot(m * uSize, m * uSize) > dot(motion * uSize, motion * uSize)) motion = m;
  }
  float quick = length(motion * uSize);
  if (quick > 1.5) {
    vec3 s = vec3(0.0); bool moving = length(own * uSize) > quick * 0.5;
    for (int i = 0; i < 10; i++) {
      vec2 uv = vUv + motion * ((float(i) + n) / 10.0 - 0.5);
      s += moving || length(textureLod(uMotion, uv, 0.0).xy * uBlur * uSize) > quick * 0.5 ? textureLod(uMap, uv, 0.0).rgb : c;      // what stands still stays sharp
    }
    c = s / 10.0;
  } else {
    vec3 a = textureLod(uMap, vUv + vec2(px.x, 0), 0.0).rgb, b = textureLod(uMap, vUv - vec2(px.x, 0), 0.0).rgb;
    vec3 d = textureLod(uMap, vUv + vec2(0, px.y), 0.0).rgb, e = textureLod(uMap, vUv - vec2(0, px.y), 0.0).rgb;
    vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
    c = clamp(c + (c - (a + b + d + e) * 0.25) * uSharp, lo, hi);
  }
  c = curve(c * uExposure);
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float grain = (hash1(dot(gl_FragCoord.xy, vec2(0.0127, 0.0311)) + fract(uFrame * 0.137)) + ign(gl_FragCoord.xy + uFrame * 2.7) - 1.0);
  outColor = vec4(c + grain * 0.011, 1.0);
}`;

/** Paints the tiling paper texture once, at start-up. */
export const kraftFragment = /* glsl */ `${common}
in vec2 vUv; out vec4 outColor;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p, vec2 period) {   // repeats exactly, so the texture tiles
  vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, period), b = mod(i + 1.0, period);
  return mix(mix(h2(a), h2(vec2(b.x, a.y)), f.x), mix(h2(vec2(a.x, b.y)), h2(b), f.x), f.y);
}
// Paper fibres: noise stretched long and thin, in several directions (whole-number shears keep it tileable).
float fibres(vec2 u) {
  float s = 0.0;
  s += pow(noise(vec2(u.x * 76.0 + u.y * 38.0, u.y * 440.0 - u.x * 88.0), vec2(38.0, 88.0)), 4.0);
  s += pow(noise(vec2(u.x * 68.0 - u.y * 34.0, u.y * 400.0 + u.x * 200.0) + 40.0, vec2(34.0, 200.0)), 4.0);
  s += pow(noise(vec2(u.y * 72.0 + u.x * 36.0, u.x * 460.0 - u.y * 92.0) + 90.0, vec2(36.0, 92.0)), 5.0) * 0.7;
  return s;
}
float blotch(vec2 u) {
  return noise(u * 5.0, vec2(5.0)) * 0.5 + noise(u * 11.0 + 3.0, vec2(11.0)) * 0.3 + noise(u * 27.0 + 7.0, vec2(27.0)) * 0.2;
}
float height(vec2 u) {
  float flute = sin(u.x * 2.0 * PI * 74.0) * 0.5 + 0.5;              // the wavy core showing through the liner
  return fibres(u) * 0.16 + blotch(u) * 1.7 + flute * 0.11 + noise(u * 150.0, vec2(150.0)) * 0.16;
}
void main() {
  vec2 u = vUv; const float e = 1.0 / 1024.0;
  float h0 = height(u), hx = height(u + vec2(e, 0)), hy = height(u + vec2(0, e));
  float flecks = smoothstep(0.80, 0.93, noise(u * 230.0, vec2(230.0))) * 0.5 - smoothstep(0.86, 0.95, noise(u * 190.0 + 50.0, vec2(190.0))) * 0.7;
  float tone = 0.5 + (fibres(u) - 0.5) * 0.20 + flecks * 0.24 + (noise(u * 90.0, vec2(90.0)) - 0.5) * 0.12;
  outColor = vec4(clamp(tone, 0.0, 1.0), blotch(u), clamp(0.5 + vec2(h0 - hx, h0 - hy) * 2.2, 0.0, 1.0));
}`;
