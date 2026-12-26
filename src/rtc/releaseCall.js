const closeTrack = (track) => {
  try {
    track.getMediaStreamTrack?.()?.stop();
  } catch (_) {}
  try {
    track.close();
  } catch (_) {}
};

/**
 * Lets go of a call's camera, microphone and Agora client. The camera and
 * microphone go off first: leaving waits for the network.
 *
 * The caller must already have dropped its own references, so the next call
 * can start while this one is still leaving. `leave()` is called in every
 * connection state: a client left alone while RECONNECTING came back into the
 * finished call by itself.
 */
export async function releaseCall(client, tracks = []) {
  (tracks || []).forEach(closeTrack);
  if (!client) return;
  try {
    client.removeAllListeners();
  } catch (_) {}
  try {
    await client.leave();
  } catch (error) {
    console.warn("Leaving the call channel failed:", error?.message || error);
  }
}
