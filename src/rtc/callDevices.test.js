import { openCallDevices } from "./callDevices";

const track = (kind) => ({ trackMediaType: kind });
const later = (value, ms, fail) =>
  new Promise((resolve, reject) => setTimeout(() => (fail ? reject(value) : resolve(value)), ms));
const setup = (over = {}) => {
  const closed = [];
  const lateCameras = [];
  const slow = jest.fn();
  const mic = track("audio");
  const pair = [track("audio"), track("video")];
  const run = openCallDevices({
    openBoth: () => later(pair, 10),
    openMicrophone: jest.fn(() => later(mic, 10)),
    onLateCamera: (camera) => lateCameras.push(camera),
    onSlow: slow,
    close: (tracks) => closed.push(...tracks),
    slowMs: 60,
    allowed: async () => true,
    ...over,
  });
  return { run, closed, lateCameras, slow, mic, pair };
};

test("both start in time: used as they are", async () => {
  const t = setup();
  expect(await t.run).toBe(t.pair);
  expect(t.slow).not.toHaveBeenCalled();
});

test("a camera that hangs: the call gets the microphone, the camera follows", async () => {
  const pair = [track("audio"), track("video")];
  const t = setup({ openBoth: () => later(pair, 200) });
  expect(await t.run).toEqual([t.mic]);
  expect(t.lateCameras).toEqual([]);
  await later(null, 200);
  expect(t.lateCameras).toEqual([pair[1]]);
  expect(t.closed).toEqual([pair[0]]); // the second microphone is let go
});

test("the camera fails after all: the call is told", async () => {
  const t = setup({ openBoth: () => later(new Error("camera"), 150, true) });
  expect(await t.run).toEqual([t.mic]);
  await later(null, 150);
  expect(t.lateCameras).toEqual([null]);
});

test("both hang for a while: whichever comes first, nothing left open", async () => {
  const pair = [track("audio"), track("video")];
  const mic = track("audio");
  const t = setup({ openBoth: () => later(pair, 100), openMicrophone: () => later(mic, 200) });
  expect(await t.run).toBe(pair);
  expect(t.slow).toHaveBeenCalledTimes(1);
  await later(null, 200);
  expect(t.closed).toEqual([mic]);
});

test("the permission question is still open: keep waiting, ask nothing twice", async () => {
  const openMicrophone = jest.fn();
  const pair = [track("audio"), track("video")];
  const t = setup({ openBoth: () => later(pair, 150), openMicrophone, allowed: async () => false });
  expect(await t.run).toBe(pair);
  expect(openMicrophone).not.toHaveBeenCalled();
});

test("blocked: the error comes through", async () => {
  const blocked = new Error("NotAllowedError");
  await expect(setup({ openBoth: () => later(blocked, 10, true) }).run).rejects.toBe(blocked);
  const gone = new Error("gone");
  await expect(
    setup({ openBoth: () => later(new Error("camera"), 100, true), openMicrophone: () => later(gone, 80, true) }).run,
  ).rejects.toBe(gone);
});
