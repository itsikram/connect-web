// Opens the microphone and camera for a video call without letting a camera
// that never answers silence the whole call. Asking for both at once gives one
// permission question, but the browser then answers only when both are ready:
// on a busy computer a stuck camera meant a call that sent neither picture nor
// voice, with no word about it.

import { queryPermission } from "../utils/mediaPermissions";

export const SLOW_DEVICE_MS = 5000;
// After this long it will not start by itself: seen when the computer had run
// out of memory; every page of the browser then waits until it is restarted.
export const STUCK_DEVICE_MS = 20000;
export const MIC_SLOW_NOTE = "Your microphone is not starting yet";
export const MIC_STUCK_NOTE = "Your microphone is not answering. Restart your browser to fix it";

const LATE = Symbol("late");
const lateAfter = (ms) => new Promise((resolve) => setTimeout(() => resolve(LATE), ms));

/** False while the browser's permission question may still be open (or can't tell). */
export const devicesAllowed = async (names) =>
  (await Promise.all(names.map((name) => queryPermission(name)))).every((state) => state === "granted");

/**
 * openBoth(): both tracks in one request; openMicrophone(): the microphone only.
 * Resolves with the tracks to use: both, or the microphone alone when the
 * camera takes longer than slowMs. A camera that comes later is handed to
 * onLateCamera(track), or null when it fails after all. onSlow() is called when neither has started by then.
 * close(tracks) releases whatever is not needed.
 */
export async function openCallDevices({
  openBoth,
  openMicrophone,
  onLateCamera,
  onSlow = () => {},
  close,
  slowMs = SLOW_DEVICE_MS,
  allowed = () => devicesAllowed(["microphone", "camera"]),
}) {
  const both = openBoth();
  both.catch(() => {}); // awaited below; never unhandled
  if ((await Promise.race([both, lateAfter(slowMs)])) !== LATE) return both;
  // They may still be reading the permission question: a second request would
  // only ask them again.
  if (!(await allowed())) return both;
  onSlow();
  const microphone = openMicrophone();
  return new Promise((resolve, reject) => {
    let settled = false;
    let failures = 0;
    const failed = (error) => {
      failures += 1;
      if (failures === 2 && !settled) reject(error);
    };
    const cameraFailed = (error) => (settled ? onLateCamera(null) : failed(error));
    both.then((tracks) => {
      if (!settled) {
        settled = true;
        resolve(tracks);
        microphone.then((track) => close([track]), () => {});
        return;
      }
      const camera = tracks.find((track) => track.trackMediaType === "video");
      close(tracks.filter((track) => track !== camera));
      onLateCamera(camera || null);
    }, cameraFailed);
    microphone.then((track) => {
      if (settled) return;
      settled = true;
      resolve([track]);
    }, failed);
  });
}
