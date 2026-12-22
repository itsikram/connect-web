import { createRecordingStore, recordingFileName } from "./recordingStore";

// A small in-memory IndexedDB: enough of open / transaction / object stores /
// indexes for the store, with requests answered asynchronously and a
// transaction completing once it has nothing left to do.
function fakeIndexedDB() {
  const dbs = {};
  const keyOf = (value, keyPath) => (Array.isArray(keyPath) ? keyPath.map((k) => value[k]) : value[keyPath]);
  const k = (key) => JSON.stringify(key);

  const makeDb = (data) => ({
    objectStoreNames: { contains: (name) => Boolean(data.stores[name]) },
    createObjectStore(name, { keyPath }) {
      const store = { keyPath, rows: new Map(), indexes: {} };
      data.stores[name] = store;
      return { createIndex: (indexName, path) => { store.indexes[indexName] = path; } };
    },
    close() {},
    transaction(names) {
      let pending = 0;
      let finished = false;
      const tx = { oncomplete: null, onerror: null, onabort: null };
      const settle = () =>
        setTimeout(() => {
          if (!finished && pending === 0) {
            finished = true;
            tx.oncomplete?.();
          }
        }, 0);
      const request = (work) => {
        if (finished) throw new Error("TransactionInactiveError");
        pending += 1;
        const req = { result: undefined, onsuccess: null, onerror: null };
        setTimeout(() => {
          req.result = work();
          pending -= 1;
          req.onsuccess?.();
          settle();
        }, 0);
        return req;
      };
      const wanted = [].concat(names);
      tx.objectStore = (name) => {
        if (!wanted.includes(name)) throw new Error("NotFoundError: " + name);
        const store = data.stores[name];
        const matches = (indexName, value) =>
          Array.from(store.rows.values()).filter((row) => k(row[store.indexes[indexName]]) === k(value));
        return {
          put: (value) => request(() => { store.rows.set(k(keyOf(value, store.keyPath)), { ...value }); }),
          get: (key) => request(() => { const row = store.rows.get(k(key)); return row ? { ...row } : undefined; }),
          delete: (key) => request(() => { store.rows.delete(k(key)); }),
          index: (indexName) => ({
            getAll: (value) => request(() => matches(indexName, value).map((row) => ({ ...row }))),
            getAllKeys: (value) => request(() => matches(indexName, value).map((row) => keyOf(row, store.keyPath))),
          }),
        };
      };
      settle();
      return tx;
    },
  });

  return {
    dbs,
    open(name) {
      const req = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(() => {
        const fresh = !dbs[name];
        if (fresh) dbs[name] = { stores: {} };
        req.result = makeDb(dbs[name]);
        if (fresh) req.onupgradeneeded?.();
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
}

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
const el = (id, body) => [...id, ...vint(body.length, 1), ...body];
const UNKNOWN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const webmStart = () =>
  Uint8Array.from([
    ...el([0x1a, 0x45, 0xdf, 0xa3], [0x42, 0x86, 0x81, 0x01]),
    0x18, 0x53, 0x80, 0x67, ...UNKNOWN,
    ...el([0x15, 0x49, 0xa9, 0x66], [...el([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]), ...el([0x4d, 0x80], [0x43])]),
    0x1f, 0x43, 0xb6, 0x75, ...UNKNOWN, 0xe7, 0x81, 0x00,
  ]);

const bytesOf = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

const meta = (id, extra = {}) => ({
  id,
  ownerId: "7",
  peerId: "9",
  peerName: "Rahim",
  kind: "video",
  mimeType: "video/webm;codecs=vp8,opus",
  ext: "webm",
  startedAt: Date.parse("2026-12-22T14:05:00"),
  ...extra,
});

test("chunks are stored as they come; the file gets its real length at the end", async () => {
  const store = createRecordingStore({ indexedDBImpl: fakeIndexedDB() });
  await store.begin(meta("rec-a"));
  // Being recorded: not in the list yet.
  expect(await store.list("7")).toEqual([]);
  expect((await store.list("7", { includeRecording: true })).map((r) => r.id)).toEqual(["rec-a"]);

  const head = webmStart();
  await store.addChunk("rec-a", 1, new Blob([head], { type: "video/webm;codecs=vp8,opus" }));
  await store.addChunk("rec-a", 2, new Blob([new Uint8Array(500)], { type: "video/webm;codecs=vp8,opus" }));
  let row = await store.get("rec-a");
  expect(row.chunks).toBe(2);
  expect(row.bytes).toBe(head.length + 11 + 500);
  expect(row.durationOffset).toBeGreaterThan(0);

  await store.finish("rec-a", { durationMs: 61500 });
  row = await store.get("rec-a");
  expect(row.status).toBe("done");
  expect(row.durationMs).toBe(61500);
  const file = await bytesOf(await store.blob("rec-a"));
  expect(file.length).toBe(row.bytes);
  const duration = new DataView(file.buffer, row.durationOffset, 8).getFloat64(0, false);
  expect(duration).toBe(61500);
  expect((await store.list("7")).map((r) => r.id)).toEqual(["rec-a"]);
});

test("each account sees only its own recordings", async () => {
  const store = createRecordingStore({ indexedDBImpl: fakeIndexedDB() });
  await store.begin(meta("rec-mine"));
  await store.addChunk("rec-mine", 1, new Blob([new Uint8Array(10)], { type: "audio/mp4" }));
  await store.finish("rec-mine", { durationMs: 1000 });
  await store.begin(meta("rec-other", { ownerId: "8" }));
  await store.addChunk("rec-other", 1, new Blob([new Uint8Array(10)], { type: "audio/mp4" }));
  await store.finish("rec-other", { durationMs: 1000 });
  expect((await store.list("7")).map((r) => r.id)).toEqual(["rec-mine"]);
  expect((await store.list("8")).map((r) => r.id)).toEqual(["rec-other"]);
});

test("a recording cut off by a crash is closed with what it has", async () => {
  const store = createRecordingStore({ indexedDBImpl: fakeIndexedDB() });
  await store.begin(meta("rec-crash", { kind: "audio", mimeType: "audio/mp4", ext: "m4a" }));
  for (let seq = 1; seq <= 3; seq += 1) {
    await store.addChunk("rec-crash", seq, new Blob([new Uint8Array(100)], { type: "audio/mp4" }));
  }
  await store.begin(meta("rec-live"));
  // The one still being recorded in this tab is left alone.
  expect(await store.recoverInterrupted("7", ["rec-live"])).toEqual(["rec-crash"]);
  const row = await store.get("rec-crash");
  expect(row.status).toBe("done");
  expect(row.recovered).toBe(true);
  expect(row.durationMs).toBe(3000);
  expect((await store.get("rec-live")).status).toBe("recording");
});

test("nothing recorded leaves no entry; delete removes the file", async () => {
  const idb = fakeIndexedDB();
  const store = createRecordingStore({ indexedDBImpl: idb });
  await store.begin(meta("rec-empty"));
  expect(await store.finish("rec-empty", { durationMs: 0 })).toBeNull();
  expect(await store.get("rec-empty")).toBeUndefined();

  await store.begin(meta("rec-del"));
  await store.addChunk("rec-del", 1, new Blob([new Uint8Array(10)], { type: "audio/mp4" }));
  await store.addChunk("rec-del", 2, new Blob([new Uint8Array(10)], { type: "audio/mp4" }));
  await store.finish("rec-del", { durationMs: 2000 });
  await store.remove("rec-del");
  expect(await store.get("rec-del")).toBeUndefined();
  expect(idb.dbs["connect-call-recordings"].stores.chunks.rows.size).toBe(0);
});

test("readable file names", () => {
  const at = Date.parse("2026-12-22T14:05:00");
  expect(recordingFileName({ kind: "video", peerName: "Rahim: Uddin?", startedAt: at, ext: "webm" })).toBe(
    "Video call with Rahim Uddin 2026-12-22 14-05.webm",
  );
  expect(recordingFileName({ kind: "audio", peerName: "", startedAt: at, ext: "m4a" })).toBe(
    "Call with Connect 2026-12-22 14-05.m4a",
  );
});
