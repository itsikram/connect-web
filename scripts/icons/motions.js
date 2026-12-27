/**
 * How each Connect icon moves. An icon moves once when it is used: on the
 * website when the pointer is on its button or when its tab or item becomes
 * the chosen one; in the app when its tab is chosen or when it changes to show
 * a new state (a filled heart, a muted speaker). Nothing loops, so pages stay
 * calm, and nothing moves for people who ask their device for less motion.
 *
 * build.js writes the website's connect-icons-motion.css and adds these to the
 * app's connectIcons.ts. Change motions here, never in those files.
 *
 * A motion: how long it takes (ms), the point it turns and grows around
 * (24 x 24 grid, the middle if left out) and key frames from 0 to 1 with how far
 * the icon is moved (x, y on the grid), turned (r, degrees), grown (s, or sx and
 * sy) and shown (o). A value left out is the icon at rest.
 */
const MOTIONS = {
  pop: { dur: 420, frames: [[0, {}], [0.35, { s: 1.22 }], [0.7, { s: 0.94 }], [1, {}]] },
  bounce: { dur: 520, origin: [12, 21], frames: [[0, {}], [0.3, { y: -3.2, sy: 1.05 }], [0.55, { sy: 0.92 }], [0.75, { y: -1 }], [1, {}]] },
  ring: { dur: 720, origin: [12, 3.5], frames: [[0, {}], [0.15, { r: 16 }], [0.3, { r: -14 }], [0.45, { r: 10 }], [0.6, { r: -6 }], [0.75, { r: 3 }], [1, {}]] },
  buzz: { dur: 600, frames: [[0, {}], [0.12, { r: -12 }], [0.24, { r: 12 }], [0.36, { r: -10 }], [0.48, { r: 10 }], [0.6, { r: -4 }], [1, {}]] },
  beat: { dur: 700, frames: [[0, {}], [0.15, { s: 1.25 }], [0.3, { s: 0.95 }], [0.45, { s: 1.15 }], [0.7, {}], [1, {}]] },
  spin: { dur: 700, frames: [[0, {}], [1, { r: 360 }]] },
  "spin-back": { dur: 700, frames: [[0, {}], [1, { r: -360 }]] },
  turn: { dur: 380, frames: [[0, {}], [1, { r: 90 }]] },
  "turn-half": { dur: 600, frames: [[0, {}], [1, { r: 180 }]] },
  fly: { dur: 700, frames: [[0, {}], [0.4, { x: 5, y: -5, s: 0.8, o: 0 }], [0.41, { x: -5, y: 5, s: 0.8, o: 0 }], [1, {}]] },
  tilt: { dur: 480, frames: [[0, {}], [0.3, { r: -14 }], [0.65, { r: 9 }], [1, {}]] },
  nod: { dur: 520, origin: [6, 20], frames: [[0, {}], [0.35, { r: -18, y: -0.6 }], [0.7, { r: 6 }], [1, {}]] },
  shake: { dur: 450, frames: [[0, {}], [0.15, { x: -2 }], [0.35, { x: 2 }], [0.55, { x: -1.5 }], [0.75, { x: 1.2 }], [1, {}]] },
  drop: { dur: 500, frames: [[0, {}], [0.35, { y: 3 }], [0.65, {}], [0.82, { y: 1 }], [1, {}]] },
  rise: { dur: 500, frames: [[0, {}], [0.35, { y: -3 }], [0.65, {}], [0.82, { y: -1 }], [1, {}]] },
  right: { dur: 460, frames: [[0, {}], [0.35, { x: 3 }], [0.65, {}], [0.82, { x: 1 }], [1, {}]] },
  left: { dur: 460, frames: [[0, {}], [0.35, { x: -3 }], [0.65, {}], [0.82, { x: -1 }], [1, {}]] },
  flash: { dur: 560, frames: [[0, {}], [0.3, { s: 1.25, r: -12 }], [0.6, { s: 0.95, r: 6 }], [1, {}]] },
  swing: { dur: 640, origin: [12, 2.5], frames: [[0, {}], [0.2, { r: 12 }], [0.45, { r: -9 }], [0.7, { r: 4 }], [1, {}]] },
  wave: { dur: 700, origin: [13, 21], frames: [[0, {}], [0.2, { r: 16 }], [0.4, { r: -8 }], [0.6, { r: 12 }], [0.8, { r: -4 }], [1, {}]] },
  blink: { dur: 380, frames: [[0, {}], [0.45, { sy: 0.1 }], [1, {}]] },
  snap: { dur: 440, frames: [[0, {}], [0.25, { s: 0.84 }], [0.6, { s: 1.14 }], [1, {}]] },
  pulse: { dur: 640, frames: [[0, {}], [0.25, { s: 1.16 }], [0.5, {}], [0.75, { s: 1.1 }], [1, {}]] },
  flicker: { dur: 600, origin: [12, 21], frames: [[0, {}], [0.25, { sx: 0.92, sy: 1.14 }], [0.5, { sx: 1.04, sy: 0.94 }], [0.75, { sx: 0.97, sy: 1.06 }], [1, {}]] },
  grow: { dur: 440, frames: [[0, {}], [0.4, { s: 1.24 }], [1, {}]] },
  shrink: { dur: 440, frames: [[0, {}], [0.4, { s: 0.78 }], [1, {}]] },
  tada: { dur: 760, frames: [[0, {}], [0.12, { s: 0.9, r: -4 }], [0.3, { s: 1.15, r: 6 }], [0.45, { s: 1.15, r: -6 }], [0.6, { s: 1.15, r: 4 }], [0.8, { s: 1.05 }], [1, {}]] },
  wiggle: { dur: 520, origin: [12, 20], frames: [[0, {}], [0.2, { r: -9 }], [0.45, { r: 7 }], [0.7, { r: -3 }], [1, {}]] },
};

// Which icon moves how; any other icon pops.
const GROUPS = {
  bounce: "home user user-plus user-check user-circle users user-friends user-heart user-tag user-doctor child robot ghost rabbit smile laugh smile-stars neutral sad sad-tear angry surprised store building hospital gamepad dice ball cricket chess chess-knight drop water mushroom",
  ring: "bell bell-ring alarm-light snooze",
  buzz: "phone phone-ring phone-alert walkie-talkie mobile sos",
  beat: "heart heart-solid heart-pulse heart-plus heart-hand handshake",
  spin: "cog sync redo repeat life-ring compass user-cog",
  "spin-back": "undo history",
  turn: "plus plus-circle close close-circle sun",
  "turn-half": "hourglass swap",
  fly: "paper-plane",
  tilt: "search search-off zoom-in zoom-out edit pen pen-fancy user-edit comment comment-dots message message-box comments key magic hand-pointer globe link spelling title quote language palette brain",
  nod: "thumbs-up thumbs-up-solid check check-double check-circle check-square verified clipboard-check calendar-check",
  shake: "trash ban warning exclamation bug phone-end phone-missed lock shield-alert user-minus user-close minus minus-circle robot-off cannabis-off",
  drop: "download cloud-download arrow-down chevron-down caret-down inbox archive thumbs-down",
  rise: "upload cloud-upload file-upload arrow-up chevron-up sign-in share",
  right: "arrow-right chevron-right caret-right sign-out external-link next forward fast-forward directions location-arrow route play play-circle play-box tv-play",
  left: "arrow-left chevron-left reply prev",
  flash: "flash star star-solid sparkles lightbulb gem premium award shield-star calendar-star",
  swing: "bookmark bookmark-solid flag flag-checkered pin",
  wave: "hand hand-fist",
  blink: "eye eye-slash",
  snap: "camera camera-plus camera-flip image images image-plus video-plus scan focus fingerprint",
  pulse: "volume-up volume-down speaker microphone voice-over waves equalizer music vinyl wifi bluetooth bluetooth-search radar battery-charging plug broadcast-tower",
  flicker: "fire smoke",
  grow: "expand expand-arrows",
  shrink: "compress compress-arrows",
  tada: "trophy party graduation-cap coins money",
  wiggle: "bars grip ellipsis-h ellipsis-v sliders filter filters bed sofa cup mug wine-glass bottle",
};
// Spinners already turn by themselves (fa-spin), and dots and digits have nothing to show.
const STILL = "spinner circle dot dot-circle square digit-1 digit-2 digit-3 digit-4 digit-5 digit-6 digit-7 digit-8 digit-9";

const MOTION_OF = {};
Object.entries(GROUPS).forEach(([motion, names]) =>
  names.split(" ").forEach((name) => {
    if (!MOTION_OF[name]) MOTION_OF[name] = motion;
  }),
);
STILL.split(" ").forEach((name) => {
  MOTION_OF[name] = null;
});

/** The motion of a drawing: a name from MOTIONS, or null for none. */
const motionOf = (drawing) => (drawing in MOTION_OF ? MOTION_OF[drawing] : "pop");

module.exports = { MOTIONS, GROUPS, STILL, motionOf };
