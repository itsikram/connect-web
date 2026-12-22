import { webmAddDuration, webmDurationPatch } from "./callRecorderEngine";

/*
 * Call recordings kept in this browser (IndexedDB), never uploaded.
 *
 *   recordings  { id, ownerId, peerId, peerName, peerPic, kind, mimeType, ext,
 *                 channelName, startedAt, durationMs, bytes, chunks,
 *                 status: 'recording' | 'done', recovered, durationOffset, timecodeScale }
 *   chunks      { key: [id, seq], id, seq, blob }
 *
 * Each chunk is written the moment the recorder hands it over, so a crash or
 * a closed tab loses at most the last second: on the next start the
 * unfinished recording is closed with what it has (recoverInterrupted).
 * Recordings belong to the account that made them (ownerId); every list is
 * for one account only, so switching accounts shows only its own.
 */

const DB_NAME = "connect-call-recordings";
const DB_VERSION = 1;
const RECORDINGS = "recordings";
const CHUNKS = "chunks";
// Chunk length the recorder uses: an interrupted recording's length is
// estimated from its chunk count.
const CHUNK_MS = 1000;

let dbPromise = null;

const promisify = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("transaction aborted"));
  });

export function openRecordingDb(indexedDBImpl) {
  const idb = indexedDBImpl || (typeof indexedDB !== "undefined" ? indexedDB : null);
  if (!idb) return Promise.reject(new Error("This browser cannot keep recordings"));
  if (dbPromise && !indexedDBImpl) return dbPromise;
  const opening = new Promise((resolve, reject) => {
    const request = idb.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDINGS)) {
        const store = db.createObjectStore(RECORDINGS, { keyPath: "id" });
        store.createIndex("ownerId", "ownerId", { unique: false });
      }
      if (!db.objectStoreNames.contains(CHUNKS)) {
        const store = db.createObjectStore(CHUNKS, { keyPath: ["id", "seq"] });
        store.createIndex("id", "id", { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  if (!indexedDBImpl) {
    dbPromise = opening.catch((error) => {
      dbPromise = null;
      throw error;
    });
    return dbPromise;
  }
  return opening;
}

const readBytes = (blob) =>
  blob.arrayBuffer
    ? blob.arrayBuffer().then((buf) => new Uint8Array(buf))
    : new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(blob);
      });

export function newRecordingId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `rec-${Date.now().toString(36)}-${rand}`;
}

/** A file name people can read: "Call with Rahim 2026-12-22 14-05.webm". */
export function recordingFileName(meta) {
  const date = new Date(meta?.startedAt || Date.now());
  const pad = (n) => String(n).padStart(2, "0");
  const when = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}`;
  const who =
    String(meta?.peerName || "Connect")
      .split("")
      .filter((ch) => ch.charCodeAt(0) >= 32 && !'\\/:*?"<>|'.includes(ch))
      .join("")
      .trim() || "Connect";
  return `${meta?.kind === "video" ? "Video call" : "Call"} with ${who} ${when}.${meta?.ext || "webm"}`;
}

export function createRecordingStore({ indexedDBImpl } = {}) {
  const db = () => openRecordingDb(indexedDBImpl);

  async function put(meta) {
    const d = await db();
    const tx = d.transaction(RECORDINGS, "readwrite");
    tx.objectStore(RECORDINGS).put(meta);
    await done(tx);
    return meta;
  }

  async function get(id) {
    const d = await db();
    return promisify(d.transaction(RECORDINGS).objectStore(RECORDINGS).get(id));
  }

  async function chunksOf(id) {
    const d = await db();
    const rows = await promisify(d.transaction(CHUNKS).objectStore(CHUNKS).index("id").getAll(id));
    return (rows || []).sort((a, b) => a.seq - b.seq);
  }

  return {
    /** Starts a recording entry (status 'recording'). */
    async begin(meta) {
      const row = {
        durationMs: 0,
        bytes: 0,
        chunks: 0,
        recovered: false,
        durationOffset: null,
        timecodeScale: null,
        ...meta,
        status: "recording",
      };
      if (!row.id || !row.ownerId) throw new Error("id and ownerId are required");
      await put(row);
      try {
        // Ask the browser not to clear these files when space runs low.
        if (navigator?.storage?.persist) navigator.storage.persist().catch(() => {});
      } catch {
        /* ignore */
      }
      return row;
    },

    /**
     * Stores one chunk. The first chunk of a WebM gets a duration placeholder
     * (see webmAddDuration), filled in by finish().
     */
    async addChunk(id, seq, blob) {
      let data = blob;
      let patch = null;
      if (seq === 1 && /webm/i.test(blob?.type || "")) {
        try {
          const added = webmAddDuration(await readBytes(blob), 0);
          if (added) {
            data = new Blob([added.bytes], { type: blob.type });
            patch = { durationOffset: added.durationOffset, timecodeScale: added.timecodeScale };
          }
        } catch {
          /* keep the chunk as it came */
        }
      }
      const d = await db();
      const tx = d.transaction([CHUNKS, RECORDINGS], "readwrite");
      tx.objectStore(CHUNKS).put({ id, seq, blob: data });
      const metas = tx.objectStore(RECORDINGS);
      const meta = await promisify(metas.get(id));
      if (meta) {
        meta.bytes = (meta.bytes || 0) + (data.size || 0);
        meta.chunks = Math.max(meta.chunks || 0, seq);
        if (patch) Object.assign(meta, patch);
        metas.put(meta);
      }
      await done(tx);
    },

    /** Closes a recording with its real length. */
    async finish(id, { durationMs } = {}) {
      const meta = await get(id);
      if (!meta) return null;
      const length = Math.max(0, Math.round(durationMs ?? meta.chunks * CHUNK_MS));
      if (meta.durationOffset != null) {
        const first = (await chunksOf(id)).find((c) => c.seq === 1);
        if (first) {
          const bytes = await readBytes(first.blob);
          if (meta.durationOffset + 8 <= bytes.length) {
            bytes.set(webmDurationPatch(length, meta.timecodeScale), meta.durationOffset);
            const d = await db();
            const tx = d.transaction(CHUNKS, "readwrite");
            tx.objectStore(CHUNKS).put({ id, seq: 1, blob: new Blob([bytes], { type: first.blob.type }) });
            await done(tx);
          }
        }
      }
      const finished = { ...meta, durationMs: length, status: "done", finishedAt: Date.now() };
      if (!finished.chunks) {
        // Nothing was recorded: no empty entry in the list.
        await this.remove(id);
        return null;
      }
      return put(finished);
    },

    /** Unfinished recordings (crash, closed tab) are closed with what they have. */
    async recoverInterrupted(ownerId, activeIds = []) {
      const list = await this.list(ownerId, { includeRecording: true });
      const fixed = [];
      for (const meta of list) {
        if (meta.status !== "recording" || activeIds.includes(meta.id)) continue;
        const result = await this.finish(meta.id, { durationMs: (meta.chunks || 0) * CHUNK_MS });
        if (result) {
          await put({ ...result, recovered: true });
          fixed.push(result.id);
        }
      }
      return fixed;
    },

    async list(ownerId, { includeRecording = false } = {}) {
      const d = await db();
      const rows = await promisify(
        d.transaction(RECORDINGS).objectStore(RECORDINGS).index("ownerId").getAll(String(ownerId)),
      );
      return (rows || [])
        .filter((row) => includeRecording || row.status === "done")
        .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    },

    get,

    /** The whole recording as one file. */
    async blob(id) {
      const meta = await get(id);
      if (!meta) return null;
      const chunks = await chunksOf(id);
      return new Blob(
        chunks.map((c) => c.blob),
        { type: (meta.mimeType || "").split(";")[0] || "video/webm" },
      );
    },

    async remove(id) {
      const d = await db();
      const keys = await promisify(d.transaction(CHUNKS).objectStore(CHUNKS).index("id").getAllKeys(id));
      const tx = d.transaction([CHUNKS, RECORDINGS], "readwrite");
      (keys || []).forEach((key) => tx.objectStore(CHUNKS).delete(key));
      tx.objectStore(RECORDINGS).delete(id);
      await done(tx);
    },
  };
}

let shared = null;
/** The browser's recording store. */
export function recordingStore() {
  if (!shared) shared = createRecordingStore();
  return shared;
}

/** Room left for recordings, in bytes (null when the browser does not say). */
export async function freeRecordingSpace() {
  try {
    const estimate = await navigator.storage.estimate();
    if (!estimate || !Number.isFinite(estimate.quota)) return null;
    return Math.max(0, estimate.quota - (estimate.usage || 0));
  } catch {
    return null;
  }
}
