import { webmAddDuration } from "../callRecording/callRecorderEngine";
import { askForScreen } from "./capturePage";

/* A short video of the screen, without sound. The browser asks what to show. */

export const MAX_VIDEO_MS = 2 * 60 * 1000;
const FORMATS = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
// Two minutes stay far below the 100 MB the server takes.
const BITS_PER_SECOND = 2500000;

export const canRecordScreen = () =>
  typeof navigator.mediaDevices?.getDisplayMedia === "function" && typeof window.MediaRecorder === "function";

// Browsers write no length into a WebM; without one the player can't jump.
async function withLength(blob, durationMs) {
  if (!/webm/.test(blob.type)) return blob;
  try {
    const added = webmAddDuration(new Uint8Array(await blob.arrayBuffer()), durationMs);
    return added ? new Blob([added.bytes], { type: blob.type }) : blob;
  } catch {
    return blob;
  }
}

/**
 * Starts recording. Resolves once the person has chosen the screen, with
 * { stop, cancel, result }: `result` resolves with { blob, durationMs } after
 * stop(), after the browser's own "Stop sharing", or after two minutes.
 */
export async function startScreenRecording() {
  const stream = await askForScreen(20);
  const mimeType = FORMATS.find((format) => window.MediaRecorder.isTypeSupported?.(format)) || "";
  let recorder;
  try {
    recorder = new window.MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: BITS_PER_SECOND,
    });
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  const chunks = [];
  let cancelled = false;
  let timer = null;
  const startedAt = Date.now();

  const stop = () => {
    clearTimeout(timer);
    if (recorder.state !== "inactive") recorder.stop();
  };
  const result = new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => event.data?.size && chunks.push(event.data);
    recorder.onerror = (event) => reject(event.error || new Error("The recording stopped."));
    recorder.onstop = async () => {
      clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      stream.getTracks().forEach((track) => track.stop());
      if (cancelled) return resolve(null);
      if (!chunks.length) return reject(new Error("Nothing was recorded."));
      const type = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
      return resolve({ blob: await withLength(new Blob(chunks, { type }), durationMs), durationMs });
    };
  });
  stream.getVideoTracks().forEach((track) => track.addEventListener("ended", stop));
  recorder.start(1000);
  timer = setTimeout(stop, MAX_VIDEO_MS);
  return {
    startedAt,
    stop,
    cancel: () => {
      cancelled = true;
      stop();
    },
    result,
  };
}
