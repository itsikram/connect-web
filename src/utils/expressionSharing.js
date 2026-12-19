/**
 * Sends this person's expression to the friend whose chat is open.
 *
 * - Only changes are sent, at most one per interval, and the latest always
 *   goes out.
 * - Nothing is queued while offline: a backlog of old expressions is worth
 *   nothing to the friend. They get the current one after the reconnect.
 * - When sharing ends (a call, the setting, another chat, a hidden tab) the
 *   friend is told with emotion_stop, so an old expression never looks live.
 */
export const SHARE_INTERVAL_MS = 200;

const keyOf = (item) => `${item.label}|${item.expression}`;

export function createExpressionSharer(socket, { intervalMs = SHARE_INTERVAL_MS } = {}) {
  let latest = null; // what the camera shows now
  let target = null; // { profileId, connectId }
  let sentKey = null;
  let sentTo = null; // the friend who sees an expression of ours
  let sentAt = 0;
  let timer = null;
  let paused = false;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const takeBack = () => {
    // Kept by socket.io while offline and sent first after the reconnect.
    if (sentTo) socket.emit("emotion_stop", { connectId: sentTo });
    sentTo = null;
    sentKey = null;
  };

  const send = () => {
    if (paused || !latest || !target?.profileId || !target?.connectId || !socket.connected) return;
    if (sentTo && sentTo !== target.connectId) takeBack();
    if (keyOf(latest) === sentKey) return;
    sentKey = keyOf(latest);
    sentTo = target.connectId;
    sentAt = Date.now();
    const confidence = Math.round((Number(latest.confidence) || 0) * 100) / 100;
    socket.emit(
      "emotion_change",
      {
        profileId: target.profileId,
        connectId: target.connectId,
        emotion: `${latest.emoji} ${latest.label}`,
        emotionText: latest.label,
        emoji: latest.emoji,
        confidence,
        quality: confidence,
        expression: latest.expression || "none",
        source: "device",
      },
      (ack) => {
        if (!ack?.ok) {
          console.warn("[expressions] the friend did not get this expression:", ack?.error || ack);
        }
      },
    );
  };

  return {
    /** A new expression of mine: { label, expression, emoji, confidence }. */
    share(item, nextTarget) {
      latest = item;
      target = nextTarget;
      if (timer) return;
      const wait = intervalMs - (Date.now() - sentAt);
      if (wait <= 0) {
        send();
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        send();
      }, wait);
    },
    /** The face-service fallback sent one itself: take it back on stop. */
    sentElsewhere(connectId) {
      sentTo = connectId;
    },
    /** The tab is hidden: the camera is not read, so nothing is live. */
    pause() {
      paused = true;
      clearTimer();
      takeBack();
    },
    resume() {
      paused = false;
      send();
    },
    /** The server may have ended the sharing while we were offline. */
    reconnected() {
      sentKey = null;
      send();
    },
    /** The camera is off. */
    stop() {
      clearTimer();
      takeBack();
      latest = null;
      sentAt = 0;
    },
  };
}
