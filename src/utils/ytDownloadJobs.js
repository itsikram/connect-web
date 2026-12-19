/**
 * YouTube downloads: the server fetches the video, then it is saved in this
 * browser. Kept outside the pages, so leaving the downloader or the music
 * player does not stop them. They take turns in the downloads queue.
 */
import api from '../api/api';
import { getYtDownloadApiUrl, isOffline, normalizeServerUrl } from './offlineUtils';
import { DOWNLOAD_CANCELLED, cancelWaitingDownload, enqueueDownload } from './downloadQueue';
import { saveVideoFromUrl } from './useSavedVideos';
import { showErrorToast, showInfoToast, showSuccessToast } from './toastUtils';

const POLL_MS = 1000;
const MAX_POLL_FAILURES = 120;
// The server gives no sign of life for this many checks (about half an hour):
// it has lost the job, which must not hold up the queue.
const MAX_CHECKS_WITHOUT_CHANGE = 1800;

let jobs = [];
let history = [];
const listeners = new Set();
const doneListeners = new Set();

const emit = () => {
  const state = { jobs, history };
  listeners.forEach((listener) => listener(state));
};

/** listener({ jobs, history }): jobs running or waiting in order, and what is done. */
export const subscribeYoutubeDownloads = (listener) => {
  listeners.add(listener);
  listener({ jobs, history });
  return () => listeners.delete(listener);
};

/** listener(job, { fileName, fileUrl, title, watchPosted }) for each finished download. */
export const onYoutubeDownloadDone = (listener) => {
  doneListeners.add(listener);
  return () => doneListeners.delete(listener);
};

const patch = (id, changes) => {
  jobs = jobs.map((job) => (job.clientId === id ? { ...job, ...changes } : job));
  emit();
};

const remove = (id) => {
  jobs = jobs.filter((job) => job.clientId !== id);
  emit();
};

export const youtubeVideoId = (url) => {
  try {
    const u = new URL(String(url || '').replace('m.youtube.com', 'www.youtube.com'));
    if (u.hostname.includes('youtu.be')) return u.pathname.replace(/^\//, '').split('/')[0] || null;
    return u.searchParams.get('v') || u.pathname.match(/\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] || null;
  } catch (_) {
    return null;
  }
};

const cleanFileName = (name) =>
  String(name || '')
    .replace(/\.(mp4|mp3|m4a|webm|mkv|opus)$/i, '')
    .replace(/_/g, ' ')
    .replace(/[^a-zA-Z0-9. -]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, 100) || 'video';

const shorten = (title) => (title.length > 48 ? `${title.slice(0, 45)}…` : title);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errorText = (error) =>
  error?.response?.data?.error || error?.response?.data?.message || error?.message || 'Download failed. Please try again.';

const checkCancelled = (job) => {
  if (job.controller.signal.aborted) throw new Error(DOWNLOAD_CANCELLED);
};

/** Asks the server for the video and waits until it has it. */
const fetchOnServer = async (job) => {
  const base = normalizeServerUrl(getYtDownloadApiUrl());
  const { data: started } = await api.get(`${base}/download`, {
    params: {
      url: job.url.replace('m.youtube.com', 'www.youtube.com'),
      ext: job.audioOnly ? 'mp3' : 'mp4',
      ...(job.audioOnly ? { audio_only: true } : { height: job.quality }),
      disposition: 'inline',
      link_only: true,
      async_job: true,
      post_as_watch: job.postAsWatch,
      _ts: Date.now(),
    },
  });
  checkCancelled(job);
  if (started?.status === 'completed' && started.file_url) return started;
  if (!started?.progress_id) throw new Error(started?.error || 'Unexpected response from download server');

  patch(job.clientId, { progress: 5, title: started.title || started.download_title || job.title });
  let failures = 0;
  let last = '';
  let same = 0;
  while (true) {
    await sleep(POLL_MS);
    checkCancelled(job);
    let data;
    try {
      ({ data } = await api.get(`${base}/progress/${started.progress_id}`, { params: { _ts: Date.now() } }));
      failures = 0;
    } catch (error) {
      // Offline (or asleep) says nothing about the download itself.
      if (!isOffline()) failures += 1;
      if (failures === 8) {
        showInfoToast('Still preparing on the server…', { title: job.title, autoClose: 3500 });
      }
      if (failures >= MAX_POLL_FAILURES) {
        throw new Error('Lost connection to download progress. The video may still finish — check Watch or try again.');
      }
      continue;
    }
    checkCancelled(job);
    if (data?.status === 'completed' && data.file_url) return data;
    if (data?.status === 'failed' || data?.status === 'error') {
      const raw = data.error || 'Download failed. Please try again.';
      throw new Error(
        /format is not available|no video formats/i.test(raw) ? 'Download failed. Please try again in a moment.' : raw,
      );
    }
    const now = `${data?.status}|${data?.stage}|${data?.pct}`;
    same = now === last ? same + 1 : 0;
    last = now;
    if (same >= MAX_CHECKS_WITHOUT_CHANGE) {
      throw new Error('The server stopped working on this download. Please try again.');
    }
    const current = jobs.find((item) => item.clientId === job.clientId);
    patch(job.clientId, {
      progress: Math.max(current?.progress || 0, Math.round(Number(data?.pct) || 0)),
      stage: data?.stage || 'downloading',
      title: data?.title || current?.title || job.title,
    });
  }
};

const runJob = async (job) => {
  patch(job.clientId, { status: 'running', stage: 'starting', progress: 2 });
  const data = await fetchOnServer(job);
  const title = data.title || data.download_title || job.title;
  const videoId = youtubeVideoId(job.url);
  const saveId = data.watch_id || `yt-${videoId || Date.now()}`;
  // A video that was in Watch already comes back with its id only.
  const watchPosted = !!data.watch_posted || (job.postAsWatch && !!data.watch_id);
  let saved = false;
  if (job.saveLocally) {
    patch(job.clientId, { title, stage: 'saving', progress: 0 });
    saved = await saveVideoFromUrl(
      saveId,
      data.file_url,
      {
        _id: saveId,
        caption: title,
        thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '',
        source: 'youtube',
        youtubeUrl: job.url,
      },
      {
        silent: true,
        hasTurn: true, // this job's
        signal: job.controller.signal,
        onProgress: (progress) => patch(job.clientId, { progress }),
      },
    );
    checkCancelled(job);
  }
  return { fileUrl: data.file_url, watchId: data.watch_id, watchPosted, saved, title, saveId };
};

const finish = (job, result) => {
  const download = {
    fileName: `${cleanFileName(result.title)}.${job.audioOnly ? 'mp3' : 'mp4'}`,
    fileUrl: result.fileUrl,
    title: result.title,
    watchPosted: result.watchPosted,
  };
  history = [
    { id: job.clientId, fileName: download.fileName, url: result.fileUrl, audioOnly: job.audioOnly },
    ...history,
  ].slice(0, 5);
  remove(job.clientId);
  const options = { title: 'Download complete', autoClose: 4000, toastId: `yt-complete-${result.saveId}` };
  if (result.watchPosted) showSuccessToast(`Posted to Watch: ${shorten(result.title)}`, options);
  else if (result.saved) showSuccessToast(`Saved: ${shorten(result.title)}`, options);
  else if (job.saveLocally) {
    showErrorToast(`Could not save "${shorten(result.title)}" in this browser`, { title: 'Download Error' });
  }
  doneListeners.forEach((listener) => listener(job, download));
};

/**
 * Adds a video to the downloads queue. Returns its job, with `done`: a promise
 * for { fileUrl, watchId, title, … } that rejects when it fails or is
 * cancelled. Throws when the video is in the queue already.
 *
 * saveLocally off: the server only fetches it and posts it to Watch.
 */
export const addYoutubeDownload = ({
  url,
  title,
  quality = 2160,
  audioOnly = false,
  postAsWatch = true,
  saveLocally = true,
  openWhenDone = false,
}) => {
  if (isOffline()) throw new Error('YouTube download needs an internet connection.');
  const videoId = youtubeVideoId(url);
  const isSame = (job) => job.audioOnly === !!audioOnly && (videoId ? youtubeVideoId(job.url) === videoId : job.url === url);
  if (jobs.some(isSame)) throw new Error('This video is already in your downloads queue');

  const job = {
    clientId: `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    url: String(url),
    title: title || (videoId ? `YouTube ${videoId}` : String(url).slice(0, 40)),
    quality,
    audioOnly: !!audioOnly,
    postAsWatch: postAsWatch && !audioOnly,
    saveLocally,
    openWhenDone,
    status: 'waiting',
    stage: 'waiting',
    progress: 0,
    controller: new AbortController(),
  };
  jobs = [...jobs, job];
  emit();
  const done = enqueueDownload(job.clientId, () => runJob(job)).then(
    (result) => {
      finish(job, result);
      return result;
    },
    (error) => {
      remove(job.clientId);
      if (!job.controller.signal.aborted) {
        showErrorToast(errorText(error), { title: `Failed: ${shorten(job.title)}` });
      }
      throw error;
    },
  );
  done.catch(() => {}); // shown above; callers may listen too
  return { ...(jobs.find((item) => item.clientId === job.clientId) || job), done };
};

/** The server may still finish one that runs already. */
export const cancelYoutubeDownload = (clientId) => {
  const job = jobs.find((item) => item.clientId === clientId);
  if (!job) return;
  job.controller.abort();
  cancelWaitingDownload(clientId);
  remove(clientId);
};

export const cancelAllYoutubeDownloads = () => {
  // The waiting ones first, or the next would start when the running one stops.
  [...jobs].reverse().forEach((job) => cancelYoutubeDownload(job.clientId));
};

export const youtubeStageLabel = (stage) =>
  ({
    waiting: 'Waiting for its turn…',
    starting: 'Starting…',
    preparing: 'Preparing on the server…',
    downloading: 'Downloading on server…',
    uploading: 'Uploading…',
    uploading_watch: 'Posting to Watch…',
    transcoding: 'Processing…',
    saving: 'Saving to Saved Videos…',
    completed: 'Completed',
    failed: 'Failed',
  })[stage] || stage || 'Preparing…';
