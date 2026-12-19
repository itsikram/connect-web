// Plays the recorded clips through the real src/utils/expressionClassifier.js
// and counts how often the mood it shows is right. Every person is read by a
// network that never saw them (train.py's folds).
//
// usage: node replay.mjs [known | first | taught]      (in the folder with models.json and replay.jsonl)
//   known   after a few seconds with the person (their resting face was seen)
//   first   from the very first frame
//   taught  after "Teach it your face" with other clips of the same person
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const mode = process.argv[2] || "known";
const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, "../../src/utils/expressionClassifier.js"), "utf8");
const { folds, foldOf } = JSON.parse(fs.readFileSync("models.json", "utf8"));
const clips = fs.readFileSync("replay.jsonl", "utf8").trim().split("\n").map((line) => JSON.parse(line));

const LABEL = { N: "Neutral", H: "Smiling", A: "Angry", S: "Sad", F: "Fear", D: "Disgust" };
const SPOKEN = { happy: "Smiling", angry: "Angry", sad: "Sad", fearful: "Fear", disgusted: "Disgust", surprised: "Surprised" };

// The classifier with one of the held-out networks, fed ready-made face vectors.
async function classifierWith(network, name) {
  const text = source
    .replace(/const FACE_MODEL = \{[^}]*\};/, () => `const FACE_MODEL = ${JSON.stringify(network)};`)
    .replace("const raw = faceVector(frame.blendshapes, frame.landmarks, frame.aspect)", "const raw = frame.vector");
  if (!text.includes("const raw = frame.vector")) throw new Error("expressionClassifier.js changed: update replay.mjs");
  const file = path.resolve(`classifier-${process.pid}-${name}.mjs`);
  fs.writeFileSync(file, text);
  const module = await import(pathToFileURL(file));
  fs.unlinkSync(file);
  return module;
}
const modules = [];
for (const [i, network] of folds.entries()) modules.push(await classifierWith(network, i));

const frame = (vector) => ({ blendshapes: {}, vector, pose: { reliable: true } });
const moodOf = (out) =>
  out.label === "Speaking" ? SPOKEN[out.expression] || "Neutral" : out.label === "Laughing" ? "Smiling" : out.label;
const percent = (part, all) => `${((100 * part) / (all || 1)).toFixed(1)}%`;

let used = 0;
let named = 0;
let namedRight = 0;
let msShown = 0;
let msRight = 0;
const found = {};
for (const clip of clips) {
  const module = modules[foldOf[clip.f]];
  const others = clips.filter((c) => c.actor === clip.actor && c !== clip);
  const want = LABEL[clip.e];
  let profile = null;
  let start = 0;
  const neutral = others.find((c) => c.e === "N");
  if (mode === "taught") {
    const steps = module.TRAIN_ORDER.map((label) => {
      const own = others.find((c) => LABEL[c.e] === label);
      return { label, vectors: own ? own.v.slice(Math.floor(own.v.length * 0.2)) : [] };
    });
    profile = steps[0].vectors.length ? module.buildFaceProfile(steps, 1).profile : null;
    if (!profile || !profile.faces[want]) continue; // no second clip of this mood to teach with
  }
  const classifier = module.createExpressionClassifier({ profile });
  if (mode === "known") {
    if (!neutral) continue;
    neutral.t.forEach((t, i) => classifier.update(frame(neutral.v[i]), t));
    start = neutral.t[neutral.t.length - 1] + 66;
  }

  const shown = {};
  clip.t.forEach((t, i) => {
    const mood = moodOf(classifier.update(frame(clip.v[i]), start + t));
    if (i > 0 && mood && mood !== "Neutral") shown[mood] = (shown[mood] || 0) + (t - clip.t[i - 1]);
  });
  // CREMA-D's raters could not answer "surprised": on a scared face it counts as right.
  const right = (mood) => mood === want || (want === "Fear" && mood === "Surprised");
  const ranked = Object.entries(shown).sort((a, b) => b[1] - a[1]);
  for (const [mood, ms] of ranked) {
    msShown += ms;
    if (right(mood)) msRight += ms;
  }
  const main = ranked.length ? ranked[0][0] : "Neutral";
  used += 1;
  if (main !== "Neutral") {
    named += 1;
    if (right(main)) namedRight += 1;
  }
  found[want] = found[want] || { clips: 0, right: 0 };
  found[want].clips += 1;
  if (right(main)) found[want].right += 1;
}

console.log(`${mode}: ${used} clips; a mood was shown on ${named}, the right one on ${percent(namedRight, named)} of them`);
console.log(`  of the time a mood was on screen it was right ${percent(msRight, msShown)}`);
console.log(`  clips read right: ${Object.entries(found).map(([label, n]) => `${label} ${percent(n.right, n.clips)}`).join(", ")}`);
