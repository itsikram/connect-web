import {
  createCallRecorder,
  fitRect,
  pickRecordingFormat,
  planFrame,
  recordingBitrates,
  recordingSize,
  webmAddDuration,
  webmDurationPatch,
} from "./callRecorderEngine";
import { callRecordingSources } from "./useCallRecording";

// ---------------------------------------------------------------- formats

test("picks webm/vp8 on Chrome and mp4 on Safari", () => {
  const chrome = (t) => t.startsWith("video/webm") || t.startsWith("audio/webm");
  const safari = (t) => t.startsWith("video/mp4") || t.startsWith("audio/mp4");
  expect(pickRecordingFormat("video", chrome)).toEqual({ mimeType: "video/webm;codecs=vp8,opus", ext: "webm" });
  expect(pickRecordingFormat("audio", chrome)).toEqual({ mimeType: "audio/webm;codecs=opus", ext: "webm" });
  expect(pickRecordingFormat("video", safari).ext).toBe("mp4");
  expect(pickRecordingFormat("audio", safari)).toEqual({ mimeType: "audio/mp4;codecs=mp4a.40.2", ext: "m4a" });
  expect(pickRecordingFormat("audio", () => false)).toBeNull();
  expect(pickRecordingFormat("video", () => { throw new Error("old browser"); })).toBeNull();
});

test("portrait phones record portrait, everything else landscape; bit rates stay small", () => {
  expect(recordingSize(390, 844)).toEqual({ width: 540, height: 960 });
  expect(recordingSize(1280, 800)).toEqual({ width: 1280, height: 720 });
  expect(recordingBitrates("audio").audio).toBe(48000);
  const video = recordingBitrates("video", { width: 1280, height: 720 });
  // About 7 MB a minute at most.
  expect(((video.video + video.audio) * 60) / 8 / 1e6).toBeLessThan(7.5);
});

// ---------------------------------------------------------------- layout

const src = (id) => ({ id, track: { id, readyState: "live" } });

test("their camera fills the frame and mine is a tile", () => {
  const ops = planFrame({ remoteCamera: src("r"), localCamera: src("l") }, { width: 540, height: 960 });
  expect(ops.map((o) => [o.key, o.slot])).toEqual([["remoteCamera", "main"], ["localCamera", "tile"]]);
  const tile = ops[1].box;
  expect(tile.x + tile.w).toBeLessThanOrEqual(540);
  expect(tile.y + tile.h).toBeLessThanOrEqual(960);
});

test("a shared screen takes the frame, whole; their camera (or a card) becomes a tile", () => {
  let ops = planFrame({ remoteScreen: src("s"), remoteCamera: src("r"), localCamera: src("l") }, { width: 1280, height: 720 });
  expect(ops.map((o) => o.key)).toEqual(["remoteScreen", "remoteCamera", "localCamera"]);
  expect(ops[0].fit).toBe("contain");
  ops = planFrame({ remoteScreen: src("s") }, { width: 1280, height: 720 });
  expect(ops.map((o) => o.key)).toEqual(["remoteScreen", "remotePlaceholder"]);
});

test("their camera off: my camera fills; nobody's camera: a name card", () => {
  expect(planFrame({ localCamera: src("l") }, { width: 540, height: 960 }).map((o) => o.key)).toEqual(["localCamera"]);
  expect(planFrame({}, { width: 540, height: 960 }).map((o) => o.key)).toEqual(["placeholder"]);
});

test("fitRect crops for cover and letterboxes for contain", () => {
  const box = { x: 0, y: 0, w: 540, h: 960 };
  const cover = fitRect(1280, 720, box, "cover");
  expect(cover.dw).toBe(540);
  expect(cover.dh).toBe(960);
  expect(cover.sw).toBeCloseTo(405, 0);
  const contain = fitRect(1280, 720, box, "contain");
  expect(contain.dw).toBeCloseTo(540, 5);
  expect(contain.dh).toBeCloseTo(303.75, 2);
  expect(contain.dy).toBeCloseTo((960 - 303.75) / 2, 2);
});

// ---------------------------------------------------------------- WebM duration

const vint = (n, len) => {
  const out = [];
  let v = n;
  for (let i = len - 1; i >= 0; i -= 1) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] |= 0x80 >> (len - 1);
  return out;
};
const el = (id, body, sizeLen = 1) => [...id, ...vint(body.length, sizeLen), ...body];
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];

// What Chrome's MediaRecorder writes first: EBML header, a Segment of unknown
// size, Info (TimecodeScale 1 ms, MuxingApp, WritingApp), Tracks, a Cluster.
const chromeHeader = ({ segment = UNKNOWN, app = "Chrome" } = {}) => {
  const info = el([0x15, 0x49, 0xa9, 0x66], [
    ...el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]),
    ...el([0x4d, 0x80], [...Buffer.from(app)]),
    ...el([0x57, 0x41], [...Buffer.from("Chrome")]),
  ]);
  const tracks = el([0x16, 0x54, 0xae, 0x6b], [0xae, 0x80]);
  const cluster = [0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN, 0xe7, 0x81, 0x00];
  const body = [...info, ...tracks, ...cluster];
  const seg = segment === "known" ? vint(body.length, 8) : segment;
  return Uint8Array.from([
    ...el([0x1a, 0x45, 0xdf, 0xa3], [0x42, 0x86, 0x81, 0x01]),
    0x18, 0x53, 0x80, 0x67, ...seg,
    ...body,
  ]);
};

const readDuration = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset + offset, 8).getFloat64(0, false);

test("a Duration is added to Chrome's header and filled in at the end", () => {
  const header = chromeHeader();
  const added = webmAddDuration(header, 0);
  expect(added).not.toBeNull();
  expect(added.bytes.length).toBe(header.length + 11);
  expect(added.timecodeScale).toBe(1000000);
  expect(readDuration(added.bytes, added.durationOffset)).toBe(0);
  // Everything after the Info is unchanged.
  expect(Array.from(added.bytes.slice(-20))).toEqual(Array.from(header.slice(-20)));
  // The ID and size right before the value.
  expect(Array.from(added.bytes.slice(added.durationOffset - 3, added.durationOffset))).toEqual([0x44, 0x89, 0x88]);
  added.bytes.set(webmDurationPatch(83250, added.timecodeScale), added.durationOffset);
  expect(readDuration(added.bytes, added.durationOffset)).toBe(83250);
  // Already has one: left alone.
  expect(webmAddDuration(added.bytes, 5)).toBeNull();
});

test("an Info size that needs more bytes, and a Segment of known size, still work", () => {
  const known = chromeHeader({ segment: "known" });
  const added = webmAddDuration(known, 1000);
  expect(added).not.toBeNull();
  expect(readDuration(added.bytes, added.durationOffset)).toBe(1000);
  // An Info of 120 bytes no longer fits a 1-byte size once it grows.
  const big = chromeHeader({ app: "x".repeat(100) });
  const grown = webmAddDuration(big, 2500);
  expect(grown).not.toBeNull();
  expect(grown.bytes.length).toBe(big.length + 11 + 7);
  expect(readDuration(grown.bytes, grown.durationOffset)).toBe(2500);
  expect(Array.from(grown.bytes.slice(-20))).toEqual(Array.from(big.slice(-20)));
});

test("anything that is not a WebM start is left alone", () => {
  expect(webmAddDuration(Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70]), 1)).toBeNull();
  expect(webmAddDuration(chromeHeader().slice(0, 30), 1)).toBeNull();
});

// ---------------------------------------------------------------- recorder

class FakeTrack {
  constructor(kind, id) {
    this.kind = kind;
    this.id = id;
    this.readyState = "live";
  }
}

const makeEnv = () => {
  const graph = { sources: [], disconnected: [], audioEls: [], videoEls: [] };
  let recorderInstance = null;
  class FakeStream {
    constructor(tracks = []) {
      this.tracks = tracks;
    }
    getAudioTracks() {
      return this.tracks.filter((t) => t.kind === "audio");
    }
    getVideoTracks() {
      return this.tracks.filter((t) => t.kind === "video");
    }
  }
  const node = (extra = {}) => ({ connect: jest.fn(), disconnect: jest.fn(), ...extra });
  class FakeAudioContext {
    constructor() {
      this.state = "running";
    }
    createMediaStreamDestination() {
      return { stream: new FakeStream([new FakeTrack("audio", "mix")]) };
    }
    createMediaStreamSource(stream) {
      const n = node({ trackId: stream.tracks[0].id });
      n.disconnect = jest.fn(() => graph.disconnected.push(n.trackId));
      graph.sources.push(n.trackId);
      return n;
    }
    createGain() {
      return node({ gain: { value: 1 } });
    }
    createOscillator() {
      return node({ start: jest.fn(), stop: jest.fn() });
    }
    close() {
      this.closed = true;
      return Promise.resolve();
    }
  }
  class FakeRecorder {
    static isTypeSupported(type) {
      return type.startsWith("video/webm") || type.startsWith("audio/webm");
    }
    constructor(stream, options) {
      this.stream = stream;
      this.options = options;
      this.state = "inactive";
      recorderInstance = this;
    }
    start(timeslice) {
      this.state = "recording";
      this.timeslice = timeslice;
    }
    emit(size) {
      this.ondataavailable({ data: { size, type: this.options.mimeType } });
    }
    stop() {
      this.state = "inactive";
      this.emit(10);
      setTimeout(() => this.onstop(), 0);
    }
  }
  const doc = {
    createElement: (tag) => {
      if (tag === "canvas") {
        return {
          getContext: () => ({
            fillRect: jest.fn(), drawImage: jest.fn(), beginPath: jest.fn(), arc: jest.fn(), fill: jest.fn(),
            fillText: jest.fn(), strokeRect: jest.fn(),
          }),
          captureStream: () => new FakeStream([new FakeTrack("video", "canvas")]),
        };
      }
      const media = { muted: false, play: () => Promise.resolve(), pause: jest.fn(), setAttribute: jest.fn() };
      (tag === "audio" ? graph.audioEls : graph.videoEls).push(media);
      return media;
    },
  };
  return {
    graph,
    recorder: () => recorderInstance,
    env: { window: {}, document: doc, AudioContext: FakeAudioContext, MediaRecorder: FakeRecorder, MediaStream: FakeStream },
  };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("mixes my microphone and their audio, follows track changes, hands over chunks in order", async () => {
  const { env, graph, recorder } = makeEnv();
  const mic = new FakeTrack("audio", "mic");
  let theirs = new FakeTrack("audio", "theirs-1");
  const stored = [];
  const rec = createCallRecorder({
    kind: "audio",
    env,
    getSources: () => ({ audio: [{ track: mic, remote: false }, theirs && { track: theirs, remote: true }].filter(Boolean) }),
    // Slow storage: chunks must still be stored one at a time, in order.
    onChunk: (blob, info) => wait(info.seq === 1 ? 15 : 2).then(() => { stored.push(info.seq); }),
  });
  rec.prepare();
  const format = await rec.start();
  expect(format.mimeType).toBe("audio/webm;codecs=opus");
  expect(recorder().timeslice).toBe(1000);
  expect(recorder().options.audioBitsPerSecond).toBe(48000);
  expect([...graph.sources].sort()).toEqual(["mic", "theirs-1"]);
  // Their track gets a muted media element (Chrome needs one for Web Audio).
  expect(graph.audioEls).toHaveLength(1);
  expect(graph.audioEls[0].muted).toBe(true);

  // They rejoin with a new track; the old one ends.
  theirs.readyState = "ended";
  theirs = new FakeTrack("audio", "theirs-2");
  rec._sync();
  expect(graph.disconnected).toContain("theirs-1");
  expect(graph.sources).toContain("theirs-2");
  // Nothing changes: nothing is added twice.
  rec._sync();
  expect(graph.sources.filter((id) => id === "theirs-2")).toHaveLength(1);

  recorder().emit(100);
  recorder().emit(200);
  const result = await rec.stop();
  expect(stored).toEqual([1, 2, 3]);
  expect(result.chunks).toBe(3);
  expect(result.bytes).toBe(310);
  expect(result.ext).toBe("webm");
  expect(result.error).toBeNull();
  expect(rec.state()).toBe("stopped");
  // Everything let go.
  expect(graph.disconnected).toEqual(expect.arrayContaining(["mic", "theirs-2"]));
});

test("video: canvas picture plus the mixed sound in one recording", async () => {
  const { env, graph, recorder } = makeEnv();
  const cam = new FakeTrack("video", "cam");
  const theirCam = new FakeTrack("video", "their-cam");
  const rec = createCallRecorder({
    kind: "video",
    env,
    size: { width: 540, height: 960 },
    getSources: () => ({
      audio: [],
      video: { remoteCamera: { track: theirCam }, localCamera: { track: cam } },
      peerName: "Rahim Uddin",
    }),
  });
  await rec.start();
  const tracks = recorder().stream.tracks.map((t) => t.id);
  expect(tracks).toEqual(["canvas", "mix"]);
  expect(recorder().options.mimeType).toBe("video/webm;codecs=vp8,opus");
  expect(recorder().options.videoBitsPerSecond).toBe(700000);
  rec._frame();
  expect(graph.videoEls).toHaveLength(2);
  // My camera goes off: its element is let go.
  cam.readyState = "ended";
  rec._sync();
  expect(graph.videoEls.filter((v) => v.pause.mock.calls.length)).toHaveLength(1);
  expect((await rec.stop()).chunks).toBe(1);
});

test("a chunk that cannot be stored stops the recording", async () => {
  const { env, recorder } = makeEnv();
  const states = [];
  const rec = createCallRecorder({
    kind: "audio",
    env,
    getSources: () => ({ audio: [] }),
    onChunk: () => Promise.reject(new Error("disk full")),
    onState: (s, detail) => states.push(s === "stopping" ? s + ":" + detail.reason : s),
  });
  await rec.start();
  recorder().emit(50);
  await wait(30);
  expect(states).toEqual(["recording", "stopping:store-failed", "stopped"]);
  expect((await rec.stop()).error).toBe("disk full");
});

test("no MediaRecorder or no format: start refuses", async () => {
  const { env } = makeEnv();
  await expect(createCallRecorder({ kind: "audio", env: { ...env, MediaRecorder: undefined, window: {} } }).start()).rejects.toThrow();
  const none = { ...env, MediaRecorder: class { static isTypeSupported() { return false; } } };
  await expect(createCallRecorder({ kind: "video", env: none }).start()).rejects.toThrow(/cannot record/);
});

// ---------------------------------------------------------------- sources

const agoraTrack = (id, kind, extra = {}) => ({
  trackMediaType: kind,
  enabled: true,
  muted: false,
  getMediaStreamTrack: () => ({ id, kind, readyState: "live" }),
  ...extra,
});

test("call sources: microphone, their voice and camera, shared screens, camera off", () => {
  const client = {
    remoteUsers: [
      { uid: 5, audioTrack: agoraTrack("their-mic", "audio"), videoTrack: agoraTrack("their-cam", "video") },
      { uid: 2 ** 31 + 7, videoTrack: agoraTrack("their-screen", "video") },
    ],
  };
  const isScreenUser = (u) => u.uid >= 2 ** 31;
  const local = [agoraTrack("my-mic", "audio"), agoraTrack("my-cam", "video")];
  let s = callRecordingSources({ client, localTracks: local, isScreenUser, kind: "video" });
  expect(s.audio.map((a) => [a.id, a.remote])).toEqual([["my-mic", false], ["their-mic", true]]);
  expect(s.video.remoteCamera.id).toBe("their-cam");
  expect(s.video.remoteScreen.id).toBe("their-screen");
  expect(s.video.localCamera.id).toBe("my-cam");

  // Camera turned off (setEnabled false); microphone muted stays (silent).
  local[1].enabled = false;
  local[0].muted = true;
  s = callRecordingSources({ client, localTracks: local, isScreenUser, kind: "video" });
  expect(s.video.localCamera).toBeNull();
  expect(s.audio.map((a) => a.id)).toContain("my-mic");

  // Audio calls take no camera.
  s = callRecordingSources({ client, localTracks: local, isScreenUser, kind: "audio" });
  expect(s.video.remoteCamera).toBeNull();
  expect(s.video.localCamera).toBeNull();
  expect(s.audio).toHaveLength(2);
});
