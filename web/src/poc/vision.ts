// MediaPipe in the browser. Photos never leave the device; only the models are downloaded.

import { FaceLandmarker, ImageSegmenter } from "@mediapipe/tasks-vision";
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";

import type { SkinMask } from "./regions";

const FILES = { wasmLoaderPath, wasmBinaryPath };
const FACE_MODEL = "/models/face_landmarker.task";
// 16 MB, so not in the repo. Same model as capture_prototype.py.
const SKIN_MODEL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";
const FACE_SKIN = 3;

let landmarker: Promise<FaceLandmarker> | null = null;
let segmenter: Promise<ImageSegmenter | null> | null = null;

export function loadLandmarker(): Promise<FaceLandmarker> {
  const create = (delegate: "GPU" | "CPU") =>
    FaceLandmarker.createFromOptions(FILES, {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate },
      runningMode: "VIDEO",
      numFaces: 1,
    });
  landmarker ??= create("GPU")
    .catch(() => create("CPU"))
    .catch((e) => {
      landmarker = null; // allow another try
      throw e;
    });
  return landmarker;
}

/** Resolves to null when the model can't load; the forehead then comes from the mesh only. */
export function loadSegmenter(): Promise<ImageSegmenter | null> {
  segmenter ??= ImageSegmenter.createFromOptions(FILES, {
    baseOptions: { modelAssetPath: SKIN_MODEL, delegate: "CPU" },
    runningMode: "IMAGE",
    outputCategoryMask: true,
    outputConfidenceMasks: false,
  }).catch((e) => {
    console.warn("Skin model unavailable, using the face mesh for the forehead", e);
    segmenter = null;
    return null;
  });
  return segmenter;
}

export async function skinMask(image: HTMLCanvasElement, timeoutMs: number): Promise<SkinMask | null> {
  const model = await Promise.race([
    loadSegmenter(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
  if (!model) return null;
  try {
    const result = model.segment(image);
    const mask = result.categoryMask;
    if (!mask) return null;
    const skin = { data: mask.getAsUint8Array().map((c) => (c === FACE_SKIN ? 1 : 0)), width: mask.width, height: mask.height };
    result.close();
    return skin;
  } catch (e) {
    console.warn("Skin segmentation failed", e);
    return null;
  }
}
