// Made-up lesions for the POC. They are pinned to face-mesh landmarks so they land on skin,
// but they are NOT detected from the photo. Replace with the AcneDetNet response later.

import type { AcneClass } from "./acne";
import type { Segment, Shot } from "./regions";

export interface Lesion {
  id: string;
  cls: AcneClass;
  /** Photo pixels, like the model output */
  x: number;
  y: number;
  r: number;
}

// [landmark, class, radius as a fraction of the face height]
type Spot = [number, AcneClass, number];

const SPOTS: Record<Segment, Spot[]> = {
  front: [
    [151, "papule", 0.016],
    [69, "closed_comedo", 0.011],
    [104, "closed_comedo", 0.011],
    [299, "closed_comedo", 0.011],
    [333, "pustule", 0.016],
    [5, "open_comedo", 0.009],
    [45, "open_comedo", 0.009],
    [275, "open_comedo", 0.009],
    [199, "pustule", 0.016],
  ],
  left: [
    [280, "papule", 0.017],
    [425, "pustule", 0.017],
    [352, "closed_comedo", 0.012],
    [411, "papule", 0.016],
    [435, "nodule", 0.028],
    [347, "closed_comedo", 0.011],
    [394, "papule", 0.016],
  ],
  right: [
    [50, "papule", 0.016],
    [187, "pustule", 0.017],
    [123, "closed_comedo", 0.012],
    [101, "open_comedo", 0.01],
    [213, "papule", 0.017],
    [135, "closed_comedo", 0.012],
  ],
};

export function simulateLesions(shot: Shot): Lesion[] {
  const { image, mask, landmarks: lm, segment } = shot;
  const { width: w, height: h } = image;
  const faceH = Math.hypot((lm[10].x - lm[152].x) * w, (lm[10].y - lm[152].y) * h);
  const ctx = mask.getContext("2d")!;
  return SPOTS[segment]
    .map(([i, cls, r]) => ({ id: `${segment}-${i}`, cls, x: lm[i].x * w, y: lm[i].y * h, r: r * faceH }))
    .filter(({ x, y }) => ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data[3] > 128);
}
