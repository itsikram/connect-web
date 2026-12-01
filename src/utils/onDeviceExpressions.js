/**
 * Runs MediaPipe Face Landmarker on a camera <video> in this browser and
 * reports expression changes from expressionClassifier.js.
 *
 * The wasm runtime (~9.5 MB) and the model (~3.7 MB) come from public CDNs
 * that browsers cache, and one landmarker is shared by every chat opened
 * in this tab, so only the first chat of a visit waits for the download.
 */
import {
  blendshapeMap,
  createExpressionClassifier,
  poseFromLandmarks,
} from "./expressionClassifier";

// Must match the installed @mediapipe/tasks-vision (web/package.json): the
// wasm runtime and the JS bundle are one release.
export const TASKS_VISION_VERSION = "0.10.22-rc.20250304";
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
// ~15 frames a second: enough to see speech and quick expressions, without
// keeping a laptop or phone CPU busy for a hidden camera.
const FRAME_INTERVAL_MS = 66;
const MAX_CONSECUTIVE_ERRORS = 5;

let landmarkerPromise = null;
let useCpu = false;

async function createLandmarker() {
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: false,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  if (!useCpu) {
    try {
      return await FaceLandmarker.createFromOptions(fileset, options("GPU"));
    } catch (error) {
      console.warn("[expressions] GPU face landmarker unavailable, using CPU:", error?.message || error);
      useCpu = true;
    }
  }
  return FaceLandmarker.createFromOptions(fileset, options("CPU"));
}

/** The shared landmarker; a failed load is retried on the next call. */
export function loadFaceLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker().catch((error) => {
      landmarkerPromise = null;
      throw error;
    });
  }
  return landmarkerPromise;
}

/**
 * Start detecting on `video` (a playing camera stream).
 * `onChange({ label, expression, emoji, confidence })` runs when the shown
 * expression changes; `onError(error)` when detection had to stop.
 * Resolves to { stop } once the model is ready; rejects if it cannot load.
 */
export async function startOnDeviceExpressionDetection(video, { onChange, onError } = {}) {
  let landmarker = await loadFaceLandmarker();
  const classifier = createExpressionClassifier();
  let stopped = false;
  let timer = null;
  let lastVideoTime = -1;
  let errors = 0;

  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const tick = async () => {
    timer = null;
    if (stopped) return;
    const startedAt = performance.now();
    const ready =
      !document.hidden &&
      video.readyState >= 2 &&
      video.videoWidth > 0 &&
      video.currentTime !== lastVideoTime;
    if (ready) {
      lastVideoTime = video.currentTime;
      try {
        // Timestamps must only increase for the shared landmarker.
        const result = landmarker.detectForVideo(video, startedAt);
        errors = 0;
        const landmarks = result?.faceLandmarks?.[0];
        const categories = result?.faceBlendshapes?.[0]?.categories;
        const frame =
          landmarks && categories
            ? { blendshapes: blendshapeMap(categories), pose: poseFromLandmarks(landmarks) }
            : null;
        const out = classifier.update(frame, startedAt);
        if (out.changed && out.label && !stopped) {
          try {
            onChange?.(out);
          } catch (callbackError) {
            console.error("[expressions] onChange failed:", callbackError);
          }
        }
      } catch (error) {
        errors += 1;
        console.warn("[expressions] detection failed:", error?.message || error);
        if (errors >= MAX_CONSECUTIVE_ERRORS) {
          // A GPU context can be lost on some machines; try once on the CPU.
          if (!useCpu) {
            useCpu = true;
            landmarkerPromise = null;
            try {
              landmarker = await loadFaceLandmarker();
              errors = 0;
            } catch (loadError) {
              stop();
              onError?.(loadError);
              return;
            }
          } else {
            stop();
            onError?.(error);
            return;
          }
        }
      }
    }
    if (stopped) return;
    const spent = performance.now() - startedAt;
    // Slow devices get a breather instead of a busy loop.
    timer = setTimeout(tick, Math.max(FRAME_INTERVAL_MS - spent, spent * 0.5, 15));
  };

  tick();
  return { stop };
}
