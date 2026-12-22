import { showVideoSavedToast, showInfoToast, showErrorToast } from "./toastUtils";
import { downloadFileWithProgress } from "./downloadFileWithProgress";
import {
  startWatchDownload,
  updateWatchDownload,
  completeWatchDownload,
  failWatchDownload,
  getWatchDownload,
  isWatchDownloadActive,
  removeWatchDownload,
} from "./watchDownloadProgress";
import { cancelWaitingDownload, enqueueDownload, isCancelled } from "./downloadQueue";
import { apiCall } from "./apiCall";
import { saveThumbnails } from "./mediaThumbnails";
import { withMediaType } from "./localMedia";

// Saved (downloaded) videos live here. Kept when the user clears the cache.
export const SAVED_VIDEO_DB_NAME = 'savedVideoDb';

// Best playable URL for a saved video known to the backend (Saved Videos
// "previous downloads" and the video player's Saved list).
export const getSavedVideoSourceUrl = (video) => {
  const meta = video?.metadata || {};
  const candidates = [
    video?.sourceUrl,
    meta.videoURL,
    meta.videoUrl,
    meta.url,
    meta.downloadUrl,
    meta.downloadURL,
    meta.mediaUrl,
    meta.mediaURL,
    meta?.video?.url,
  ];

  return String(candidates.find((v) => typeof v === 'string' && v.trim()) || '').trim();
};

// ✅ Central DB open function
const openVideoDB = (callback) => {
  const dbRequest = indexedDB.open(SAVED_VIDEO_DB_NAME, 2);

  dbRequest.onupgradeneeded = () => {
    const db = dbRequest.result;
    if (!db.objectStoreNames.contains('videos')) {
      db.createObjectStore('videos', { keyPath: 'id' });
    }
  };

  dbRequest.onsuccess = () => {
    callback(dbRequest.result);
  };

  dbRequest.onerror = () => {
    console.error("Failed to open IndexedDB");
    callback(null);
  };
};

// Their pictures are saved with the videos, so they also show offline.
const keepPictures = (videos) =>
  saveThumbnails(
    videos.map(({ metadata }) => metadata?.thumbnail || metadata?.author?.profilePic),
  ).catch(() => {});

// Stored with its media type: iPhone Safari does not play a stored file
// without one (see localMedia.js).
const putVideoInDb = async (id, download, metadata) => {
  const blob = await withMediaType(download);
  return new Promise((resolve, reject) => {
    openVideoDB((db) => {
      if (!db) {
        reject(new Error('Could not open video database'));
        return;
      }

      const tx = db.transaction('videos', 'readwrite');
      const store = tx.objectStore('videos');
      store.put({ id, blob, metadata });

      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('Failed to save video'));
    });
  });
};

// ✅ LOAD video
export const loadVideoById = (id, callback) => {
  openVideoDB((db) => {
    if (!db) return;

    const tx = db.transaction('videos', 'readonly');
    const store = tx.objectStore('videos');
    const getRequest = store.get(id);

    getRequest.onsuccess = async () => {
      const record = getRequest.result;
      if (record) {
        const videoURL = URL.createObjectURL(await withMediaType(record.blob));
        callback(videoURL, record.metadata);
      } else {
        console.warn('No video found with ID:', id);
        callback(null, null);
      }
    };
  });
};

// Save video metadata to backend database
const saveVideoToBackend = async (id, metadata, sourceUrl) => {
  try {
    console.log('[saveVideoToBackend] Starting save...', {
      videoId: id,
      hasMetadata: !!metadata,
    });
    
    const response = await apiCall('POST', '/api/saved-videos/save', {
      videoId: String(id),
      metadata,
      sourceUrl: typeof sourceUrl === 'string' ? sourceUrl : '',
    });
    
    console.log('[saveVideoToBackend] ✓ Success!', response);
    return response;
  } catch (error) {
    console.error('[saveVideoToBackend] ❌ Failed:', {
      videoId: id,
      errorMessage: error?.message,
      error,
    });
    // Don't fail the save if backend fails - local storage is more important
    return null;
  }
};

const DOWNLOAD_TRIES = 3;
const RETRY_AFTER_MS = 3000;

const whenOnline = () =>
  navigator.onLine === false
    ? new Promise((resolve) => window.addEventListener('online', resolve, { once: true }))
    : Promise.resolve();

// A phone that sleeps or changes network breaks the connection: try again.
const downloadWithRetry = async (id, url, { signal, onProgress }) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { blob } = await downloadFileWithProgress(url, `${String(id)}.mp4`, {
        saveToDisk: false,
        signal,
        onProgress,
      });
      return blob;
    } catch (error) {
      if (signal?.aborted || attempt >= DOWNLOAD_TRIES || !/network error/i.test(error?.message || '')) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      await Promise.race([
        whenOnline(),
        new Promise((resolve) => signal?.addEventListener('abort', resolve, { once: true })),
      ]);
    }
  }
};

const controllers = new Map(); // saved-video id -> AbortController
const queueId = (id) => `save-${id}`;

/** Stops a download that runs or waits, or takes a failed one off the list. */
export const cancelSavedVideoDownload = (id) => {
  controllers.get(String(id))?.abort();
  cancelWaitingDownload(queueId(id));
  removeWatchDownload(id);
};

/**
 * Save a Watch video to IndexedDB with live progress (shown on Saved Videos page).
 * Also saves metadata to backend for persistent history.
 * Immediately shows a "Downloading…" alert/toast.
 * Waits for its turn in the downloads queue, unless the caller has the turn
 * already (hasTurn).
 */
export const saveVideoFromUrl = async (id, url, metadata, options = {}) => {
  const { silent = false, hasTurn = false, signal, onProgress } = options;

  if (!id || !url) {
    if (!silent) {
      showErrorToast('Missing video URL', { title: 'Download Error' });
    }
    return false;
  }

  const existing = getWatchDownload(id);
  if (isWatchDownloadActive(existing)) {
    if (!silent) {
      showInfoToast('This video is already downloading…', {
        title: 'Download in progress',
        autoClose: 2500,
        toastId: `video-download-${id}`,
      });
    }
    return false;
  }

  const title = metadata?.caption || 'Watch video';

  if (!silent) {
    showInfoToast(`Downloading "${title}"…`, {
      title: 'Downloading',
      autoClose: 3500,
      toastId: `video-download-${id}`,
    });
  }
  startWatchDownload(id, metadata);
  const controller = new AbortController();
  controllers.set(String(id), controller);
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });

  try {
    console.log('[saveVideoFromUrl] Starting download...', { id, hasURL: !!url });
    
    const download = () => {
      updateWatchDownload(id, { status: 'downloading' });
      return downloadWithRetry(id, url, {
        signal: controller.signal,
        onProgress: ({ loaded, total, percent }) => {
          updateWatchDownload(id, { status: 'downloading', loaded, total, percent });
          onProgress?.(percent);
        },
      });
    };
    const blob = await (hasTurn ? download() : enqueueDownload(queueId(id), download));

    console.log('[saveVideoFromUrl] Download complete, saving to IndexedDB...');
    await putVideoInDb(id, blob, metadata);
    keepPictures([{ metadata }]);
    
    // Save metadata to backend for persistent history
    console.log('[saveVideoFromUrl] Saving to backend...');
    await saveVideoToBackend(id, metadata, url);

    completeWatchDownload(id);
    if (!silent) {
      showVideoSavedToast(
        title,
        metadata?.author?.profilePic,
        `/downloads/${metadata?._id || id}`,
        { toastId: `video-saved-${id}`, autoClose: 3500 }
      );
    }
    console.log('[saveVideoFromUrl] ✓ Complete!');
    return true;
  } catch (err) {
    if (controller.signal.aborted || isCancelled(err)) {
      removeWatchDownload(id);
      return false;
    }
    console.error('[saveVideoFromUrl] ❌ Failed:', err);
    const message = err?.message || 'Failed to download video';
    failWatchDownload(id, message);
    if (!silent) {
      showErrorToast(message, { title: 'Download Error', toastId: `video-error-${id}` });
    }
    return false;
  } finally {
    signal?.removeEventListener('abort', abort);
    if (controllers.get(String(id)) === controller) controllers.delete(String(id));
  }
};

// ✅ GET all videos from local IndexedDB
export const getAllSavedVideos = (callback) => {
  openVideoDB((db) => {
    if (!db) return callback([]);

    const tx = db.transaction('videos', 'readonly');
    const store = tx.objectStore('videos');
    const getAllRequest = store.getAll();

    getAllRequest.onsuccess = async () => {
      // One record without a usable blob must not hide every other video.
      const videos = [];
      for (const video of getAllRequest.result || []) {
        if (!video || !(video.blob instanceof Blob)) continue;
        try {
          // Videos saved before types were kept may have none.
          const blob = await withMediaType(video.blob);
          videos.push({
            id: video.id,
            metadata: video.metadata,
            mimeType: blob.type || '',
            videoURL: URL.createObjectURL(blob),
          });
        } catch (error) {
          console.warn('Skipping unreadable saved video:', video.id, error);
        }
      }
      callback(videos);
      keepPictures(videos); // for videos saved before pictures were kept
    };

    getAllRequest.onerror = () => {
      console.error('Failed to fetch videos from IndexedDB');
      callback([]);
    };
  });
};

// ✅ GET saved videos history from backend
export const getSavedVideosHistory = async () => {
  try {
    console.log('[getSavedVideosHistory] Fetching from backend...');
    const response = await apiCall('GET', '/api/saved-videos/history');
    console.log('[getSavedVideosHistory] Response:', response);
    
    if (response?.success && Array.isArray(response.data)) {
      console.log(`[getSavedVideosHistory] ✓ Got ${response.data.length} videos`);
      return response.data;
    }
    
    if (Array.isArray(response)) {
      console.log(`[getSavedVideosHistory] ✓ Got ${response.length} videos (array response)`);
      return response;
    }
    
    console.warn('[getSavedVideosHistory] Unexpected response format:', response);
    return response?.data || [];
  } catch (error) {
    console.error('[getSavedVideosHistory] ❌ Error:', error?.message);
    return [];
  }
};

// ✅ DELETE video from both local and backend
export const deleteVideoById = (id, callback) => {
  openVideoDB((db) => {
    if (!db) return callback(false);

    const tx = db.transaction('videos', 'readwrite');
    const store = tx.objectStore('videos');
    const deleteRequest = store.delete(id);

    deleteRequest.onsuccess = () => {
      console.log(`[deleteVideoById] ✓ Deleted from IndexedDB: "${id}"`);
      // Also delete from backend
      deleteVideoFromBackend(id).catch(err => 
        console.warn('[deleteVideoById] Backend delete failed:', err)
      );
      if (callback) callback(true);
    };

    deleteRequest.onerror = () => {
      console.error(`[deleteVideoById] ❌ Failed to delete: "${id}"`);
      if (callback) callback(false);
    };
  });
};

// Delete video from backend
export const deleteSavedVideoHistoryById = async (id) => {
  try {
    console.log('[deleteSavedVideoHistoryById] Deleting:', id);
    await apiCall('DELETE', `/api/saved-videos/${id}`);
    console.log('[deleteSavedVideoHistoryById] ✓ Success');
    return true;
  } catch (error) {
    console.warn('[deleteSavedVideoHistoryById] ❌ Failed:', error?.message);
    return false;
  }
};

const deleteVideoFromBackend = async (id) => {
  try {
    console.log('[deleteVideoFromBackend] Deleting:', id);
    const ok = await deleteSavedVideoHistoryById(id);
    if (ok) {
      console.log('[deleteVideoFromBackend] ✓ Success');
    }
  } catch (error) {
    console.warn('[deleteVideoFromBackend] ❌ Failed:', error?.message);
  }
};
