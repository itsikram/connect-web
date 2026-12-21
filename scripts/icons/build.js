/**
 * Writes the Connect icon set where the website and the app use it:
 *   node scripts/icons/build.js [path to the connect-app checkout]
 */
const fs = require("fs");
const path = require("path");
const { ICONS } = require("./connectIcons");
const { FA, FA_SOLID, APP, COMMUNITY, INLINE, BOXES } = require("./names");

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
`;
  const dir = path.join(app, "src/components/icons");
  write(path.join(dir, "connectIcons.ts"), ts);
  console.log(`app: ${used.length} drawings, ${(ts.length / 1024).toFixed(0)} KB`);
}
