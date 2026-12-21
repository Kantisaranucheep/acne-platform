// The 3-segment logic from idea-test/capture_prototype.py, for the browser.
//
// The prototype flips the webcam frame first. Here landmarks come from the raw, un-mirrored
// frame, so landmark 454 is on the person's LEFT and 234 on their RIGHT. "left" and "right"
// always mean the person's own side.

export type Segment = "front" | "left" | "right";
export interface Point {
  x: number;
  y: number;
}
/** MediaPipe also gives depth, in about the same scale as x */
export interface Point3 extends Point {
  z: number;
}

export const SEGMENTS: Segment[] = ["front", "left", "right"];
export const SEGMENT_LABEL: Record<Segment, string> = {
  front: "Front",
  left: "Left cheek",
  right: "Right cheek",
};

// --- Thresholds ----------------------------------------------------------------------
const FRONT_TOLERANCE = 0.15;
// Cheeks use the turn angle instead of the prototype's ratio (1.5 / 0.6): past about 30 degrees
// the nose crosses the temple in the picture and the ratio stops making sense.
const CHEEK_TURN_MIN = 24;
const CHEEK_TURN_MAX = 50;
const MAX_TILT_DEG = 12;
// Face height compared with the on-screen oval. The prototype's limits were fractions of a
// landscape webcam frame and don't carry over to a portrait phone.
const SIZE_MIN = 0.72;
const SIZE_MAX = 1.12;
const MAX_OFFSET = 0.17;
const BRIGHTNESS_MIN = 70;
const BRIGHTNESS_MAX = 205;

// --- Landmarks -----------------------------------------------------------------------
const NOSE_TIP = 1;
const TEMPLE_RIGHT = 234;
const TEMPLE_LEFT = 454;
const FOREHEAD = 10;
const CHIN = 152;
const BROWS = [105, 334, 107, 336];

const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150,
  136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const FRONT_STRIP = [
  10, 337, 336, 285, 417, 351, 419, 399, 420, 360, 344, 438, 327, 326, 423, 426, 436, 434, 432, 424, 418, 421, 200,
  201, 194, 204, 216, 212, 206, 203, 98, 97, 64, 48, 49, 131, 198, 174, 196, 122, 193, 55, 107, 108,
];
// Forehead to chin down the middle. Splitting along it, instead of at the nose tip's x like the
// prototype, keeps the right half when the head is turned far.
const MIDLINE = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 17, 18, 200, 199, 175, 152];
const LEFT_HALF = [...FACE_OVAL.slice(0, FACE_OVAL.indexOf(CHIN) + 1), ...MIDLINE.slice(1, -1).reverse()];
const RIGHT_HALF = [...FACE_OVAL.slice(FACE_OVAL.indexOf(CHIN)), ...MIDLINE.slice(0, -1)];
const HOLES = [
  [249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466, 263],
  [7, 33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163],
  [0, 37, 39, 40, 185, 61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267],
];

// --- Checks --------------------------------------------------------------------------

export interface Pose {
  /** Symmetry ratio from the prototype: nose-to-left-temple / nose-to-right-temple */
  ratio: number;
  /** Head turn in degrees. Positive = turned to the person's right, so the left cheek shows */
  turn: number;
}

export function headPose(lm: Point3[]): Pose {
  const [nose, left, right] = [lm[NOSE_TIP], lm[TEMPLE_LEFT], lm[TEMPLE_RIGHT]];
  return {
    ratio: Math.abs(nose.x - left.x) / Math.max(Math.abs(nose.x - right.x), 1e-6),
    turn: (Math.atan2(right.z - left.z, left.x - right.x) * 180) / Math.PI,
  };
}

export interface Check {
  ok: boolean;
  message: string;
}

export function checkPose(segment: Segment, { ratio, turn }: Pose): Check {
  if (segment === "front") {
    if (Math.abs(ratio - 1) <= FRONT_TOLERANCE && Math.abs(turn) < CHEEK_TURN_MIN) return { ok: true, message: "Hold still" };
    return { ok: false, message: `Face forward, turn slightly ${turn > 0 ? "left" : "right"}` };
  }
  const toward = segment === "left" ? turn : -turn;
  if (toward < CHEEK_TURN_MIN) return { ok: false, message: `Turn your head to the ${segment === "left" ? "right" : "left"}` };
  if (toward > CHEEK_TURN_MAX) return { ok: false, message: "Too far, turn back a little" };
  return { ok: true, message: "Hold still" };
}

/** `lm` in screen pixels, oval given by its centre and height. */
export function checkPlacement(lm: Point[], oval: { cx: number; cy: number; h: number }): Check {
  const top = lm[FOREHEAD];
  const chin = lm[CHIN];
  const size = Math.hypot(top.x - chin.x, top.y - chin.y) / oval.h;
  if (size < SIZE_MIN) return { ok: false, message: "Move closer" };
  if (size > SIZE_MAX) return { ok: false, message: "Move back a little" };
  const cx = (lm[TEMPLE_LEFT].x + lm[TEMPLE_RIGHT].x) / 2;
  const cy = (top.y + chin.y) / 2;
  if (Math.hypot(cx - oval.cx, cy - oval.cy) > MAX_OFFSET * oval.h)
    return { ok: false, message: "Center your face in the oval" };
  return { ok: true, message: "Distance OK" };
}

export function checkTilt(lm: Point[]): Check {
  const deg = (Math.atan2(lm[CHIN].x - lm[FOREHEAD].x, lm[CHIN].y - lm[FOREHEAD].y) * 180) / Math.PI;
  return { ok: Math.abs(deg) <= MAX_TILT_DEG, message: "Keep your head upright" };
}

export function checkLight(brightness: number): Check {
  if (brightness < BRIGHTNESS_MIN) return { ok: false, message: "Too dark, find more light" };
  if (brightness > BRIGHTNESS_MAX) return { ok: false, message: "Too bright, move out of direct light" };
  return { ok: true, message: "Light OK" };
}

// --- Region masks --------------------------------------------------------------------

/** Face-skin pixels from the selfie segmenter (1 = skin). */
export interface SkinMask {
  data: Uint8Array;
  width: number;
  height: number;
}

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

/**
 * Mask of one segment (opaque = inside) at w x h. `lm` is normalised to 0..1.
 *  front       = centre strip + forehead
 *  left, right = that half of the face, minus the centre strip, cut at the brow line
 * Eyes and lips are removed everywhere.
 */
export function regionMask(lm: Point[], segment: Segment, w: number, h: number, skin?: SkinMask | null) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  const polygon = (ids: number[]) => {
    ctx.beginPath();
    ids.forEach((id, i) => ctx[i ? "lineTo" : "moveTo"](lm[id].x * w, lm[id].y * h));
    ctx.closePath();
  };
  const browY = Math.min(...BROWS.map((i) => lm[i].y)) * h;

  ctx.save();
  if (segment === "front") {
    polygon(FACE_OVAL);
    ctx.clip();
    polygon(FRONT_STRIP);
    ctx.fill();
    ctx.fillRect(0, 0, w, browY + 1);
  } else {
    polygon(segment === "left" ? LEFT_HALF : RIGHT_HALF);
    ctx.clip();
    ctx.fillRect(0, browY, w, h);
  }
  ctx.restore();
  if (segment !== "front") {
    // outside the clip, or its soft edge would leave a faint line down the nose
    ctx.globalCompositeOperation = "destination-out";
    polygon(FRONT_STRIP);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
  }

  if (segment === "front" && skin) {
    const forehead = foreheadMask(lm, skin);
    if (forehead) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, browY + 1);
      ctx.clip();
      ctx.drawImage(forehead, 0, 0, w, h);
      ctx.restore();
    }
  }

  ctx.globalCompositeOperation = "destination-out";
  ctx.lineWidth = w * 0.012;
  ctx.lineJoin = "round";
  for (const ring of HOLES) {
    polygon(ring);
    ctx.fill();
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  return canvas;
}

/** Skin above the brows and between the temples, connected to the middle of the forehead. */
function foreheadMask(lm: Point[], skin: SkinMask): HTMLCanvasElement | null {
  const { data, width: w, height: h } = skin;
  const browY = Math.round(Math.min(...BROWS.map((i) => lm[i].y)) * h);
  const xs = [lm[TEMPLE_LEFT].x * w, lm[TEMPLE_RIGHT].x * w];
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(...xs)));
  const start = { x: Math.round(lm[FOREHEAD].x * w), y: Math.round(((lm[FOREHEAD].y + lm[BROWS[2]].y) / 2) * h) };
  const at = start.y * w + start.x;
  if (start.y < 0 || start.x < x0 || start.x > x1 || !data[at]) return null;

  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  const out = ctx.createImageData(w, h);
  const stack = [at];
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    if (x < x0 || x > x1 || y > browY || !data[i] || out.data[i * 4 + 3]) continue;
    out.data[i * 4 + 3] = 255;
    if (x > 0) stack.push(i - 1);
    if (x < w - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - w);
    if (y < h - 1) stack.push(i + w);
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

/** The mask filled with one colour, plus a solid outline. */
export function tintedRegion(mask: HTMLCanvasElement, color: string, fillAlpha: number, line: number) {
  const { width: w, height: h } = mask;
  const solid = makeCanvas(w, h);
  const s = solid.getContext("2d")!;
  s.drawImage(mask, 0, 0);
  s.globalCompositeOperation = "source-in";
  s.fillStyle = color;
  s.fillRect(0, 0, w, h);

  const out = makeCanvas(w, h);
  const o = out.getContext("2d")!;
  for (let a = 0; a < 8; a++)
    o.drawImage(solid, Math.cos((a * Math.PI) / 4) * line, Math.sin((a * Math.PI) / 4) * line);
  o.globalCompositeOperation = "destination-out";
  o.drawImage(mask, 0, 0);
  o.globalCompositeOperation = "source-over";
  o.globalAlpha = fillAlpha;
  o.drawImage(solid, 0, 0);
  return out;
}

// --- Captured photo ------------------------------------------------------------------

export interface Shot {
  segment: Segment;
  /** Full frame, not mirrored */
  image: HTMLCanvasElement;
  landmarks: Point3[];
  mask: HTMLCanvasElement;
}
