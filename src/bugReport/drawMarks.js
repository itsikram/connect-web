import { toBlob } from "./capturePage";

/* The picture with its numbered marks and their text drawn on it. */

export const MARK_COLOR = "#ff2d55";

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans Bengali', sans-serif";

const wrap = (context, text, width) => {
  const lines = [];
  for (const paragraph of String(text).split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && context.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
};

const load = (blob) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The picture could not be read."));
    };
    image.src = url;
  });

/** The pictures under each other as one PNG: a browser copies only one picture. */
export async function stackPictures(blobs) {
  const images = await Promise.all(blobs.map(load));
  const width = Math.max(...images.map((image) => image.naturalWidth));
  const gap = images.length > 1 ? 24 : 0;
  const height = images.reduce((sum, image) => sum + image.naturalHeight + gap, -gap);
  const scale = Math.min(1, 12000 / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  context.fillStyle = "#101418";
  context.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  images.forEach((image) => {
    context.drawImage(image, 0, y * scale, image.naturalWidth * scale, image.naturalHeight * scale);
    y += image.naturalHeight + gap;
  });
  return toBlob(canvas, "image/png");
}

/** The texts go under the picture, so they never cover what is wrong. */
export async function drawMarks(blob, marks = []) {
  const image = await load(blob);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const unit = Math.max(14, Math.min(width, height * 1.4) / 26);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const bodyFont = `${unit * 0.92}px ${FONT}`;

  context.font = bodyFont;
  const notes = marks
    .map((mark, index) => ({ number: index + 1, lines: wrap(context, mark.text || "", width - unit * 4) }))
    .filter((note) => note.lines.length);
  const lineHeight = unit * 1.3;
  const notesHeight = notes.length
    ? unit * 1.2 + notes.reduce((sum, note) => sum + note.lines.length * lineHeight + unit * 0.5, 0)
    : 0;

  canvas.width = width;
  canvas.height = Math.ceil(height + notesHeight);
  context.fillStyle = "#101418";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);

  const badge = (number, x, y) => {
    const radius = unit * 0.85;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = MARK_COLOR;
    context.fill();
    context.lineWidth = Math.max(1.5, unit * 0.1);
    context.strokeStyle = "#ffffff";
    context.stroke();
    context.fillStyle = "#ffffff";
    context.font = `700 ${unit}px ${FONT}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(number), x, y + unit * 0.05);
  };

  marks.forEach((mark, index) => {
    const x = mark.x * width;
    const y = mark.y * height;
    const w = mark.w * width;
    const h = mark.h * height;
    // White outside, colour inside: seen on any background.
    context.lineWidth = unit * 0.36;
    context.strokeStyle = "rgba(255,255,255,0.9)";
    context.strokeRect(x, y, w, h);
    context.lineWidth = unit * 0.2;
    context.strokeStyle = MARK_COLOR;
    context.strokeRect(x, y, w, h);
    const inside = (value, most) => Math.min(Math.max(value, unit), most - unit);
    badge(index + 1, inside(x, width), inside(y, height));
  });

  let y = height + unit * 0.9;
  notes.forEach((note) => {
    badge(note.number, unit * 1.5, y + lineHeight / 2);
    context.font = bodyFont;
    context.fillStyle = "#ffffff";
    context.textAlign = "left";
    context.textBaseline = "middle";
    note.lines.forEach((line, index) => context.fillText(line, unit * 3, y + lineHeight * (index + 0.5)));
    y += note.lines.length * lineHeight + unit * 0.5;
  });
  return toBlob(canvas, "image/jpeg", 0.9);
}
