// Answering a call that also rings on my other devices (another tab, the
// phone app). The server lets only the first answer through: it confirms that
// device with a "call-accepted" echo and tells every other device
// "<type>-call-cancelled" (reason answered_elsewhere). All my devices join
// Agora under the same uid (a hash of my profile id), so a device that joined
// before hearing back could push the device that really answered out of the
// call. Callers join the channel only once this resolves to something other
// than "cancelled".

export const ANSWER_CONFIRM_TIMEOUT_MS = 4000;

// Goes with every answer and decline: this device is a website, not one of my
// phones, so the server tells all of them to stop ringing. (A phone sends its
// own push address here, and is left out.)
export const FROM_WEBSITE = { pushToken: "" };

/**
 * Sends `answer-call` and resolves with:
 * - "confirmed": this device answered the call;
 * - "cancelled": another device answered first, or the call ended meanwhile
 *   (the call screen's own cancel/end listener closes it);
 * - "timeout": no reply in time (lost event, slow reconnect). The device
 *   joins anyway rather than leaving the caller waiting.
 */
export function answerAndWaitForConfirm(
  socket,
  { to, channelName, isAudio },
  { timeoutMs = ANSWER_CONFIRM_TIMEOUT_MS } = {},
) {
  const type = isAudio ? "audio" : "video";
  const channel = String(channelName);
  let settle;
  const result = new Promise((resolve) => {
    settle = resolve;
  });
  let timer = null;
  let done = false;

  const onAccepted = (data = {}) => {
    if (String(data.channelName) === channel) finish("confirmed");
  };
  const onClosed = (data = {}) => {
    if (!data.channelName || String(data.channelName) === channel) finish("cancelled");
  };
  const events = [
    ["call-accepted", onAccepted],
    [`${type}-call-cancelled`, onClosed],
    [`${type}-call-ended`, onClosed],
  ];
  function finish(outcome) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    events.forEach(([event, handler]) => socket.off(event, handler));
    settle(outcome);
  }

  // Listen before sending, so a fast reply is never missed.
  events.forEach(([event, handler]) => socket.on(event, handler));
  timer = setTimeout(() => finish("timeout"), timeoutMs);
  socket.emit("answer-call", { to: String(to), channelName, isAudio: !!isAudio, ...FROM_WEBSITE });
  return result;
}
