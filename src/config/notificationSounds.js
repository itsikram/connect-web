import config from "./config.json";
import ringtones from "./ringtones.json";

// Message notification sounds a person can pick for one connection
// (chat → User information → Sounds). Ids match the server
// (server/utils/connectSounds.js) and the app's res/raw/msg_<id>.wav files.
export const NOTIFICATION_SOUNDS = [
  {
    id: "default",
    name: "Connect default",
    src: config?.defaultNotificationSound || "/assets/audio/notification_sound.wav",
  },
  { id: "chime", name: "Chime", src: "/assets/audio/notify-chime.wav" },
  { id: "ping", name: "Ping", src: "/assets/audio/notify-ping.wav" },
  { id: "pop", name: "Pop", src: "/assets/audio/notify-pop.wav" },
  { id: "bell", name: "Bell", src: "/assets/audio/notify-bell.wav" },
  { id: "bubble", name: "Bubble", src: "/assets/audio/notify-bubble.wav" },
  { id: "none", name: "Silent", src: null },
];

// Calling ringtones (ringtones.json lists id 1 twice; the first one is used).
export const CONNECT_RINGTONES = ringtones.filter(
  (tone, index, list) =>
    tone.id >= 1 &&
    tone.id <= 5 &&
    list.findIndex((other) => other.id === tone.id) === index,
);

/** 1-5, or null = use my default ringtone. */
export const normalizeConnectRingtone = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : null;
};

/** A sound id, or null = Connect default. */
export const normalizeConnectNotificationSound = (value) => {
  const id = String(value || "").trim().toLowerCase();
  if (!id || id === "default") return null;
  return NOTIFICATION_SOUNDS.some((sound) => sound.id === id) ? id : null;
};

export const getNotificationSound = (id) =>
  NOTIFICATION_SOUNDS.find((sound) => sound.id === (id || "default")) ||
  NOTIFICATION_SOUNDS[0];
