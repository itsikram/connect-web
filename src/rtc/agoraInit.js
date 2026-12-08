import AgoraRTC from "agora-rtc-sdk-ng";

// 0 DEBUG, 1 INFO, 2 WARNING, 3 ERROR, 4 NONE
// Support can raise it on one browser: localStorage.agoraLogLevel = "1"
let level = 3;
try {
  const raw = localStorage.getItem("agoraLogLevel");
  const saved = raw == null || raw === "" ? NaN : Number(raw);
  if (Number.isInteger(saved) && saved >= 0 && saved <= 4) level = saved;
} catch (_) {
  /* storage blocked */
}
AgoraRTC.setLogLevel(level);

export default AgoraRTC;
