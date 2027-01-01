/*
 * Bug reports kept in this browser (IndexedDB) until somebody deletes them.
 * Nothing leaves the device before "Copy message" is pressed.
 *
 *   reports { id, ownerId, ...see reportText.js, copiedAt }
 *   files   { key, reportId, blob }      key: shot.file ("<id>/shot-xxxx") or "<id>/video"
 */
const DB_NAME = "connect-bug-reports";
const REPORTS = "reports";
const FILES = "files";
export const REPORTS_CHANGED = "connect:bug-reports-changed";

let opening = null;
const promisify = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const finished = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("The browser has no room left."));
  });

function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("This browser can't keep reports."));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(REPORTS, { keyPath: "id" }).createIndex("ownerId", "ownerId");
        request.result.createObjectStore(FILES, { keyPath: "key" }).createIndex("reportId", "reportId");
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}

const changed = () => window.dispatchEvent(new Event(REPORTS_CHANGED));

export const newReportId = () => `bug-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
export const newShotKey = (id) => `${id}/shot-${Math.random().toString(36).slice(2, 8)}`;
export const videoKey = (id) => `${id}/video`;

/** Saves a report; `files` = { key: blob }, only the new ones. */
export async function saveReport(report, files = {}) {
  if (!report?.id || !report.ownerId) throw new Error("id and ownerId are required");
  const db = await open();
  const tx = db.transaction([REPORTS, FILES], "readwrite");
  tx.objectStore(REPORTS).put(report);
  Object.entries(files).forEach(([key, blob]) => tx.objectStore(FILES).put({ key, reportId: report.id, blob }));
  await finished(tx);
  changed();
  return report;
}

/** This account's reports, newest first. */
export async function listReports(ownerId) {
  const db = await open();
  const rows = await promisify(db.transaction(REPORTS).objectStore(REPORTS).index("ownerId").getAll(String(ownerId)));
  return (rows || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function readFile(key) {
  const db = await open();
  return (await promisify(db.transaction(FILES).objectStore(FILES).get(key)))?.blob || null;
}

export async function deleteReport(id) {
  const db = await open();
  const keys = await promisify(db.transaction(FILES).objectStore(FILES).index("reportId").getAllKeys(id));
  const tx = db.transaction([REPORTS, FILES], "readwrite");
  tx.objectStore(REPORTS).delete(id);
  (keys || []).forEach((key) => tx.objectStore(FILES).delete(key));
  await finished(tx);
  changed();
}
