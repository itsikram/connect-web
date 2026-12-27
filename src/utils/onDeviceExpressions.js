/**
 * Runs MediaPipe Face Landmarker on a camera <video> in this browser and
 * reports expression changes from expressionClassifier.js.
 *
 * The wasm runtime (~2 MB compressed) and the model (~3.7 MB) come from
 * public CDNs. The runtime is cached by the browser for a year, but the
 * model's host only allows one hour, so the model is kept in Cache Storage
 * (FACE_MODEL_CACHE) and downloaded once per device, not once per visit.
 * Runtime and model load side by side, and one landmarker is shared by
 * everything in this tab.
 *
 * Resource rules (the camera page must not slow down or fight anything else):
 * - Only one detection runs per tab: starting one stops the previous one.
 * - While the tab is hidden nothing runs (no timers, no inference); the loop
 *   waits for the tab to come back.
 * - The landmarker (wasm heap + WebGL context) is closed a while after the
 *   last detection stopped, so switching chats reuses it but leaving the
 *   chat frees it.
 * - A model that failed to load is not fetched again on every chat open:
 *   later attempts fail fast until a growing back-off has passed, so the
 *   caller falls back to the face service at once.
 */
import {
  blendshapeMap,
  createExpressionClassifier,
  poseFromLandmarks,
} from "./expressionClassifier";
import { loadFaceProfile } from "./faceProfile";

// Must match the installed @mediapipe/tasks-vision (web/package.json): the
// wasm runtime and the JS bundle are one release.
export const TASKS_VISION_VERSION = "0.10.22-rc.20250304";
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
// The runtime's program runs with all rights of the page, so it has to be
// exactly this release's (hashes of the package's own files). The wasm and the
// model it works with can't touch the page.
export const RUNTIME_HASHES = {
  "vision_wasm_internal.js": "sha384-MMmkTwRjsrcocMM4i/voctUk/2bgv860D1e8/H8lZlWQwII8hBPhO8nZRfVDWErY",
  "vision_wasm_nosimd_internal.js": "sha384-g90rCTza6aOztJiHE5UTse0pbLcL9wWpcX94gyP0IEM2DfePVB1CJI55pN46T7m3",
};
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
// public/sw.js deletes caches it does not know: the name must be listed there.
export const FACE_MODEL_CACHE = "connect-face-model-v1";
// A cached copy smaller than this is a broken download, not the model.
const MIN_MODEL_BYTES = 1000000;
// 20 frames a second on a device that needs little time per frame, ~15 on
// others: enough to see speech and quick expressions, without keeping a
// laptop or phone CPU busy for a hidden camera.
const FAST_FRAME_INTERVAL_MS = 50;
const FRAME_INTERVAL_MS = 66;
const FAST_DEVICE_MS = 16;
// The camera had no new frame yet: look again soon instead of a whole
// interval later.
const NO_NEW_FRAME_RETRY_MS = 10;
const STALLED_AFTER_MS = 1000;
const MAX_CONSECUTIVE_ERRORS = 5;
// Kept this long after the last detection stopped (switching chats, a short
// call) before the landmarker is closed.
export const IDLE_CLOSE_MS = 60000;
// After a failed load: wait this long before trying again, doubling per
// failure up to the maximum.
export const LOAD_RETRY_BASE_MS = 30000;
export const LOAD_RETRY_MAX_MS = 10 * 60000;

let landmarkerPromise = null;
let useCpu = false;
let users = 0;
let idleTimer = null;
let loadFailures = 0;
let retryAt = 0;
let lastLoadError = null;
let activeSession = null;

const closeLandmarker = (landmarker) => {
  try {
    landmarker?.close?.();
  } catch (_) {
    /* already closed */
  }
};

/** Closes the shared landmarker now (or once its pending load finishes). */
function dropLandmarker() {
  const pending = landmarkerPromise;
  landmarkerPromise = null;
  if (pending) pending.then(closeLandmarker, () => {});
}

function scheduleIdleClose() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (users === 0) dropLandmarker();
  }, IDLE_CLOSE_MS);
}

/** The face model's bytes: from this device if it was downloaded before. */
async function loadModelBytes() {
  let cache = null;
  try {
    cache = await caches.open(FACE_MODEL_CACHE);
    const saved = await cache.match(MODEL_URL);
    if (saved) {
      const bytes = new Uint8Array(await saved.arrayBuffer());
      if (bytes.length >= MIN_MODEL_BYTES) return bytes;
    }
  } catch (_) {
    /* no Cache Storage (private window, old browser): download it */
  }
  const response = await fetch(MODEL_URL, { credentials: "omit" });
  if (!response.ok) throw new Error(`face model download failed (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (cache && bytes.length >= MIN_MODEL_BYTES) {
    cache.put(MODEL_URL, new Response(bytes)).catch(() => {});
  }
  return bytes;
}

/**
 * MediaPipe loads its program without checking it, unless it gets no path for
 * it: then it uses the one that is there already, a single time.
 */
const withCheckedRuntime = (fileset) =>
  new Promise((resolve, reject) => {
    const integrity = RUNTIME_HASHES[String(fileset.wasmLoaderPath).split("/").pop()];
    const failed = () => reject(new Error("the face runtime could not be loaded"));
    if (!integrity) {
      failed();
      return;
    }
    const script = document.createElement("script");
    Object.assign(script, { src: fileset.wasmLoaderPath, integrity, crossOrigin: "anonymous" });
    script.onload = () => resolve({ ...fileset, wasmLoaderPath: "" });
    script.onerror = failed;
    document.head.appendChild(script);
    script.remove();
  });

async function createLandmarker() {
  // Started first, so it downloads while the runtime does. If it fails,
  // MediaPipe gets the address and tries for itself.
  const modelBytes = loadModelBytes().catch(() => null);
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  // MediaPipe asks for the wasm only after its loader script and the model:
  // put it in the browser's cache meanwhile.
  if (fileset?.wasmBinaryPath && typeof fetch === "function") {
    fetch(fileset.wasmBinaryPath)
      .then((response) => response.arrayBuffer())
      .catch(() => {});
  }
  const bytes = await modelBytes;
  const options = (delegate) => ({
    baseOptions: bytes
      ? { modelAssetBuffer: bytes, delegate }
      : { modelAssetPath: MODEL_URL, delegate },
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
      return await FaceLandmarker.createFromOptions(await withCheckedRuntime(fileset), options("GPU"));
    } catch (error) {
      console.warn("[expressions] GPU face landmarker unavailable, using CPU:", error?.message || error);
      useCpu = true;
    }
  }
  return FaceLandmarker.createFromOptions(await withCheckedRuntime(fileset), options("CPU"));
}

/**
 * The shared landmarker. A failed load is retried only after a back-off
 * (offline, CDN blocked): until then this rejects at once, unless the person
 * asked for it themself ('retryNow').
 */
export function loadFaceLandmarker(retryNow = false) {
  if (landmarkerPromise) return landmarkerPromise;
  const now = Date.now();
  if (!retryNow && now < retryAt) {
    const error = new Error(
      `face model unavailable, next try in ${Math.ceil((retryAt - now) / 1000)} s: ${
        lastLoadError?.message || lastLoadError || "load failed"
      }`,
    );
    error.code = "EXPRESSIONS_BACKOFF";
    error.cause = lastLoadError;
    return Promise.reject(error);
  }
  const promise = createLandmarker().then(
    (landmarker) => {
      loadFailures = 0;
      retryAt = 0;
      lastLoadError = null;
      // Dropped while loading (idle close, GPU -> CPU switch): do not leak it.
      if (landmarkerPromise !== promise) closeLandmarker(landmarker);
      return landmarker;
    },
    (error) => {
      if (landmarkerPromise === promise) landmarkerPromise = null;
      loadFailures += 1;
      lastLoadError = error;
      retryAt =
        Date.now() + Math.min(LOAD_RETRY_MAX_MS, LOAD_RETRY_BASE_MS * 2 ** (loadFailures - 1));
      throw error;
    },
  );
  landmarkerPromise = promise;
  return promise;
}

/**
 * Gets the model ready before the camera is: call it when detection is about
 * to be needed (a chat with face mode on, or the emotion detector, opens). Never throws, and the model
 * is closed again if nothing uses it.
 */
export function preloadFaceLandmarker() {
  return loadFaceLandmarker().then(
    () => {
      if (users === 0 && !idleTimer) scheduleIdleClose();
    },
    () => {},
  );
}

/** Stops the detection running in this tab, if any (the camera is the caller's). */
export function stopOnDeviceExpressionDetection() {
  activeSession?.stop();
}

/** Whether a detection loop is running in this tab. */
export function isOnDeviceExpressionDetectionRunning() {
  return !!activeSession;
}

/**
 * Start detecting on `video` (a playing camera stream).
 * `onChange({ label, expression, emoji, confidence })` runs when the shown
 * expression changes; `onError(error)` when detection had to stop.
 * `onFrame({ result, inspect, landmarks, blendshapes, ms, at, delegate,
 * width, height })` runs after every analysed frame (emotion detector and
 * heart rate pages only).
 * `retryNow`: they pressed Start, so try even right after a failed load.
 * `pace(spentMs)`: returns the wait before the next frame in ms, in place of
 * the usual ~15 a second (heart rate page: detection must leave most of the
 * time to sampling the camera).
 * What the person taught about their own face (utils/faceProfile.js) is used.
 * Resolves to { stop, setFaceProfile } once the model is ready; rejects if it
 * cannot load.
 * Starting a detection stops the one already running in this tab.
 */
export async function startOnDeviceExpressionDetection(
  video,
  { onChange, onError, onFrame, retryNow, pace } = {},
) {
  users += 1;
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  let landmarker;
  try {
    landmarker = await loadFaceLandmarker(retryNow);
  } catch (error) {
    users -= 1;
    if (users === 0) scheduleIdleClose();
    throw error;
  }

  const classifier = createExpressionClassifier({ profile: loadFaceProfile() });
  let stopped = false;
  let timer = null;
  let waitingForVisible = false;
  let lastVideoTime = -1;
  let errors = 0;
  let averageMs = FAST_DEVICE_MS;
  let lastFrameAt = -Infinity;

  const onVisibilityChange = () => {
    if (document.hidden || stopped) return;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    waitingForVisible = false;
    if (!timer) tick();
  };

  const session = {
    stop() {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (waitingForVisible) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
        waitingForVisible = false;
      }
      if (activeSession === session) activeSession = null;
      users -= 1;
      if (users === 0) scheduleIdleClose();
    },
  };

  const fail = (error) => {
    session.stop();
    onError?.(error);
  };

  async function tick() {
    timer = null;
    if (stopped) return;
    // Hidden tab: no timers and no inference until it is visible again.
    if (document.hidden) {
      if (!waitingForVisible) {
        waitingForVisible = true;
        document.addEventListener("visibilitychange", onVisibilityChange);
      }
      return;
    }
    const startedAt = performance.now();
    const ready =
      video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== lastVideoTime;
    if (ready) {
      lastVideoTime = video.currentTime;
      lastFrameAt = startedAt;
      try {
        // Timestamps must only increase for the shared landmarker.
        const result = landmarker.detectForVideo(video, startedAt);
        errors = 0;
        const landmarks = result?.faceLandmarks?.[0];
        const categories = result?.faceBlendshapes?.[0]?.categories;
        const frame =
          landmarks && categories
            ? {
                blendshapes: blendshapeMap(categories),
                landmarks,
                aspect: video.videoHeight / video.videoWidth,
                pose: poseFromLandmarks(landmarks),
              }
            : null;
        const out = classifier.update(frame, startedAt);
        if (out.changed && out.label && !stopped) {
          try {
            onChange?.(out);
          } catch (callbackError) {
            console.error("[expressions] onChange failed:", callbackError);
          }
        }
        if (onFrame && !stopped) {
          try {
            onFrame({
              result: out,
              inspect: classifier.inspect(),
              landmarks: landmarks || null,
              blendshapes: frame ? frame.blendshapes : null,
              ms: performance.now() - startedAt,
              at: startedAt,
              delegate: useCpu ? "CPU" : "GPU",
              width: video.videoWidth,
              height: video.videoHeight,
            });
          } catch (callbackError) {
            console.error("[expressions] onFrame failed:", callbackError);
          }
        }
      } catch (error) {
        errors += 1;
        console.warn("[expressions] detection failed:", error?.message || error);
        if (errors >= MAX_CONSECUTIVE_ERRORS) {
          if (useCpu) {
            fail(error);
            return;
          }
          // A GPU context can be lost on some machines; try once on the CPU.
          useCpu = true;
          dropLandmarker();
          try {
            landmarker = await loadFaceLandmarker();
            errors = 0;
          } catch (loadError) {
            if (!stopped) fail(loadError);
            return;
          }
        }
      }
    }
    if (stopped) return;
    if (!ready) {
      // A camera that stopped sending frames is not asked 100 times a second.
      const stalled = startedAt - lastFrameAt > STALLED_AFTER_MS;
      timer = setTimeout(tick, stalled ? FRAME_INTERVAL_MS : NO_NEW_FRAME_RETRY_MS);
      return;
    }
    const spent = performance.now() - startedAt;
    averageMs += (spent - averageMs) * 0.1;
    const interval = averageMs <= FAST_DEVICE_MS ? FAST_FRAME_INTERVAL_MS : FRAME_INTERVAL_MS;
    // Slow devices get a breather instead of a busy loop.
    timer = setTimeout(tick, pace ? Math.max(10, Number(pace(spent)) || 0) : Math.max(interval - spent, spent * 0.5, 10));
  }

  // One detection per tab (several chat windows, a remount racing the old one).
  if (activeSession) activeSession.stop();
  activeSession = session;
  tick();
  return { stop: session.stop, setFaceProfile: classifier.setProfile };
}

/** Test helper: forget the shared landmarker, back-off and running detection. */
export function __resetOnDeviceExpressionsForTests() {
  activeSession?.stop();
  activeSession = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  landmarkerPromise = null;
  useCpu = false;
  users = 0;
  loadFailures = 0;
  retryAt = 0;
  lastLoadError = null;
}
