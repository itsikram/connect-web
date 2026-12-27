/**
 * Writes the Connect icon set where the website and the app use it:
 *   node scripts/icons/build.js [path to the connect-app checkout]
 */
const fs = require("fs");
const path = require("path");
const { ICONS } = require("./connectIcons");
const { FA, FA_SOLID, APP, COMMUNITY, INLINE, BOXES } = require("./names");
const { MOTIONS, motionOf } = require("./motions");

const STROKE = 1.8;
const TINT = 0.2;
// 4.500 -> 4.5, 0.6 -> .6
const tidy = (d) => d.replace(/\d*\.\d+/g, (v) => String(Number(v)).replace(/^0\./, "."));
const icon = (name) => {
  if (!ICONS[name]) throw new Error(`No drawing called "${name}"`);
  return Object.fromEntries(Object.entries(ICONS[name]).map(([part, d]) => [part, tidy(d)]));
};
for (const map of [FA, FA_SOLID, APP, COMMUNITY]) Object.values(map).forEach(icon);
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const svg = ({ b, s, f }) => {
  const parts = [
    b && `<path d='${b}' fill-opacity='${TINT}'/>`,
    s && `<path d='${s}' fill='none'/>`,
    f && `<path d='${f}' stroke='none'/>`,
  ];
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' stroke='#000' stroke-width='${STROKE}' stroke-linecap='round' stroke-linejoin='round'>${parts.filter(Boolean).join("")}</svg>`;
};
const uri = (name) =>
  `url("data:image/svg+xml,${svg(icon(name)).replace(/[<>#%]/g, encodeURIComponent)}")`;

// Website -------------------------------------------------------------------
const byIcon = new Map();
Object.entries(FA).forEach(([name, target]) =>
  byIcon.set(target, [...(byIcon.get(target) || []), `.fa-${name}`]),
);
const STYLES = [".fa", ".fas", ".far", ".fal", ".fad"];
const own = [...STYLES, ".fab.fa-bluetooth-b"];
const css = `/* Made by scripts/icons/build.js from scripts/icons/connectIcons.js. Do not edit. */
/* For style rules that draw an icon as a box: mask: var(--icon-...). */
:root{${BOXES.map((name) => `--icon-${name}:${uri(name)}`).join(";")}}
${own.join(",")}{font-family:inherit;--connect-icon:${uri("dot-circle")}}
${own.map((s) => `${s}[class*="fa-"]::before`).join(",")}{content:"";display:inline-block;width:1.25em;height:1.25em;margin:-.125em -.075em;vertical-align:-.125em;background:currentColor;-webkit-mask:var(--connect-icon) center/contain no-repeat;mask:var(--connect-icon) center/contain no-repeat}
${[...byIcon].map(([target, names]) => `${names.map((c) => `${c}${c}`).join(",")}{--connect-icon:${uri(target)}}`).join("\n")}
${Object.entries(FA_SOLID).map(([name, target]) => `.fas.fa-${name}.fa-${name},.fa.fa-${name}.fa-${name}{--connect-icon:${uri(target)}}`).join("\n")}
@media (forced-colors:active){${own.map((s) => `${s}::before`).join(",")}{background:CanvasText;forced-color-adjust:none}}
`;
const cssFile = path.join(__dirname, "../../src/assets/css/connect-icons.css");
write(cssFile, css);
const glyphs = `// Made by scripts/icons/build.js from scripts/icons/connectIcons.js. Do not edit.
export const GLYPHS = {
${INLINE.map((name) => `  ${JSON.stringify(name)}: ${JSON.stringify(icon(name))},`).join("\n")}
};
`;
write(path.join(__dirname, "../../src/components/icons/glyphs.js"), glyphs);
write(
  path.join(__dirname, "../../src/components/icons/communityGlyphs.js"),
  `// Made by scripts/icons/build.js from scripts/icons/connectIcons.js. Do not edit.
// The fitness and recovery pages: their icon names, as in the app.
export const COMMUNITY_GLYPHS = {
${Object.keys(COMMUNITY).sort().map((name) => `  ${JSON.stringify(name)}: ${JSON.stringify(icon(COMMUNITY[name]))},`).join("\n")}
};
`,
);
console.log(`website: ${Object.keys(FA).length} names, ${(css.length / 1024).toFixed(0)} KB`);

// Website motion --------------------------------------------------------------
// Grid units to em: the drawing's 24 units fill the 1.25em box of each icon.
const em = (v) => `${Number(((v * 1.25) / 24).toFixed(4))}em`;
const pct = (v) => `${Number(((v / 24) * 100).toFixed(2))}%`;
// Every frame of a motion names the same transforms in the same order, so the
// browser eases each number on its own (a turn of 360 degrees stays a turn).
const usesOf = (frames) => {
  const keys = new Set(frames.flatMap(([, f]) => Object.keys(f)));
  return { t: keys.has("x") || keys.has("y"), r: keys.has("r"), s: ["s", "sx", "sy"].some((k) => keys.has(k)) };
};
const transformOf = (f, unit, use) => {
  const parts = [];
  if (use.t) parts.push(`translate(${unit(f.x || 0)},${unit(f.y || 0)})`);
  if (use.r) parts.push(`rotate(${f.r || 0}deg)`);
  if (use.s) parts.push(`scale(${f.sx ?? f.s ?? 1},${f.sy ?? f.s ?? 1})`);
  return parts.join(" ") || "none";
};
const keyframes = (name, { frames }, unit) => {
  const fades = frames.some(([, f]) => "o" in f);
  const use = usesOf(frames);
  return `@keyframes ci-${name}{${frames
    .map(([t, f]) => `${Number((t * 100).toFixed(2))}%{transform:${transformOf(f, unit, use)}${fades ? `;opacity:${f.o ?? 1}` : ""}}`)
    .join("")}}`;
};
const ICON = `:is(${own.join(",")})[class*="fa-"]:not(.fa-spin,.fa-pulse)`;
const BEFORE = `${ICON}::before,svg.connect-icon`;
const inside = (scope) => `${scope} ${ICON}::before,${scope} svg.connect-icon`;
const CLICKABLE = ':is(a,button,label,summary,[role="button"],[role="tab"],[role="menuitem"],[role="option"],[role="switch"],.button,.btn)';
const CHOSEN = ':is(a,button,li,[role="tab"],[role="button"],[role="menuitem"],[role="option"],.nav-item,.nav-link,.tab):is(.active,.selected,[aria-current="page"],[aria-selected="true"],[aria-pressed="true"],[aria-checked="true"])';
const byMotion = new Map();
Object.entries({ ...FA, ...FA_SOLID }).forEach(([name, target]) => {
  const motion = motionOf(target);
  if (motion !== "pop") byMotion.set(motion, [...(byMotion.get(motion) || []), name]);
});
const motionVars = (motion) => {
  const { dur, origin } = MOTIONS[motion] || {};
  return motion
    ? `--ci-motion:ci-${motion};--ci-dur:${dur}ms${origin ? `;--ci-origin:${pct(origin[0])} ${pct(origin[1])}` : ""}`
    : "--ci-motion:none";
};
const motionCss = `/* Made by scripts/icons/build.js from scripts/icons/motions.js. Do not edit. */
/* An icon moves once: when the pointer is on its button, or when its item becomes the chosen one. */
@media (prefers-reduced-motion:no-preference){
${Object.entries(MOTIONS).map(([name, m]) => keyframes(name, m, em)).join("\n")}
${BEFORE}{transform-origin:var(--ci-origin,50% 50%);transition:transform .16s cubic-bezier(.3,1.4,.6,1)}
${[...byMotion].map(([motion, names]) => `${names.map((n) => `.fa-${n}.fa-${n}`).join(",")}{${motionVars(motion)}}`).join("\n")}
${inside(`${CLICKABLE}:active`)}{transform:scale(.86)}
${inside(CHOSEN)}{animation:var(--ci-motion,ci-pop) var(--ci-dur,${MOTIONS.pop.dur}ms) cubic-bezier(.42,0,.58,1)}
@media (hover:hover){${inside(`${CLICKABLE}:hover`)}{animation:var(--ci-motion,ci-pop) var(--ci-dur,${MOTIONS.pop.dur}ms) cubic-bezier(.42,0,.58,1)}}
}
`;
write(path.join(__dirname, "../../src/assets/css/connect-icons-motion.css"), motionCss);
write(
  path.join(__dirname, "../../src/components/icons/iconMotions.js"),
  `// Made by scripts/icons/build.js from scripts/icons/motions.js. Do not edit.
// The CSS custom properties that make an inline <ConnectIcon> move like its <i> twin.
export const MOTION_VARS = {
${INLINE.map((name) => motionOf(name) !== "pop" && `  ${JSON.stringify(name)}: ${JSON.stringify(Object.fromEntries(motionVars(motionOf(name)).split(";").map((kv) => kv.split(":"))))},`).filter(Boolean).join("\n")}
};
`,
);
console.log(`motion: ${Object.keys(MOTIONS).length} motions, ${(motionCss.length / 1024).toFixed(0)} KB`);

// App -----------------------------------------------------------------------
const app = process.argv[2];
if (app) {
  const quote = (value) => `'${value}'`;
  const used = [...new Set([FA, FA_SOLID, APP, COMMUNITY].flatMap((map) => Object.values(map)))].sort();
  const table = (map) =>
    Object.keys(map).sort().map((name) => `  ${quote(name)}: ${quote(map[name])},`).join("\n");
  const ts = `// Made by scripts/icons/build.js in connect-web from its connectIcons.js. Do not edit.
/** b: body (outline and a light tint), s: lines, f: filled. 24 x 24. */
export type ConnectGlyph = { b?: string; s?: string; f?: string };
export const STROKE = ${STROKE};
export const TINT = ${TINT};

export const CONNECT_ICONS: Record<string, ConnectGlyph> = {
${used.map((name) => `  ${quote(name)}: { ${Object.entries(icon(name)).map(([part, d]) => `${part}: ${quote(d)}`).join(", ")} },`).join("\n")}
};

/** Material and Ionicons names. */
export const APP_NAMES: Record<string, string> = {
${table(APP)}
};

/** Material Community names (the fitness screens). */
export const COMMUNITY_NAMES: Record<string, string> = {
${table(COMMUNITY)}
};

/** Font Awesome 5 names (the menu, as on the website). */
export const FA_NAMES: Record<string, string> = {
${table({ ...FA, ...FA_SOLID })}
};

export type IconMotionFrame = [number, { x?: number; y?: number; r?: number; s?: number; sx?: number; sy?: number; o?: number }];
/** How an icon moves once (scripts/icons/motions.js in connect-web): ms, the point it turns around, key frames on the 24 grid. */
export const ICON_MOTIONS: Record<string, { dur: number; origin?: [number, number]; frames: IconMotionFrame[] }> = {
${Object.entries(MOTIONS).map(([name, m]) => `  ${quote(name)}: ${JSON.stringify(m).replace(/"(\w+)":/g, "$1:")},`).join("\n")}
};

/** The motion of each drawing; null stays still. */
export const ICON_MOTION_OF: Record<string, string | null> = {
${used.map((name) => `  ${quote(name)}: ${motionOf(name) ? quote(motionOf(name)) : "null"},`).join("\n")}
};
`;
  const dir = path.join(app, "src/components/icons");
  write(path.join(dir, "connectIcons.ts"), ts);
  console.log(`app: ${used.length} drawings, ${(ts.length / 1024).toFixed(0)} KB`);
}
