// One download at a time across the whole site, outside the pages.
import api from '../api/api';
import { saveVideoFromUrl, cancelSavedVideoDownload } from './useSavedVideos';
import { downloadFileWithProgress } from './downloadFileWithProgress';
import { enqueueDownload } from './downloadQueue';
import { getWatchDownload } from './watchDownloadProgress';
import {
  addYoutubeDownload,
  cancelAllYoutubeDownloads,
  cancelYoutubeDownload,
  onYoutubeDownloadDone,
  subscribeYoutubeDownloads,
} from './ytDownloadJobs';

jest.mock('../api/api', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('./apiCall', () => ({ apiCall: jest.fn(async () => ({})) }));
jest.mock('./mediaThumbnails', () => ({ saveThumbnails: async () => {} }));
jest.mock('./toastUtils', () => ({
  showVideoSavedToast: jest.fn(),
  showInfoToast: jest.fn(),
  showErrorToast: jest.fn(),
  showSuccessToast: jest.fn(),
}));
jest.mock('./offlineUtils', () => ({
  getYtDownloadApiUrl: () => 'http://yt',
  normalizeServerUrl: (url) => url,
  isOffline: () => false,
}));
jest.mock('./downloadFileWithProgress', () => ({ downloadFileWithProgress: jest.fn() }));

let files;
let state;
let unsubscribe;
const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const youtube = (id, extra) => addYoutubeDownload({ url: `https://www.youtube.com/watch?v=${id}`, ...extra });
const idle = () => enqueueDownload('last', async () => {});

beforeEach(() => {
  files = [];
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  // The smallest IndexedDB that can keep a video.
  global.indexedDB = {
    open: () => {
      const request = {};
      setTimeout(() => {
        request.result = {
          transaction: () => {
            const tx = { objectStore: () => ({ put: () => setTimeout(() => tx.oncomplete(), 0) }) };
            return tx;
          },
        };
        request.onsuccess();
      }, 0);
      return request;
    },
  };
  downloadFileWithProgress.mockImplementation(
    (url, name, options) =>
      new Promise((resolve, reject) => {
        files.push({ url, options, finish: () => resolve({ blob: new Blob(['x']) }), fail: reject });
        options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
  );
  api.get.mockReset();
  api.get.mockImplementation(async (url, { params }) => ({
    data: { status: 'completed', file_url: `http://files/${params.url.split('v=')[1]}.mp4`, title: 'T' },
  }));
  unsubscribe = subscribeYoutubeDownloads((next) => {
    state = next;
  });
});
afterEach(() => {
  unsubscribe();
  jest.restoreAllMocks();
});

const jobsNow = () => state.jobs.map((job) => [job.url.split('v=')[1], job.status]);

it('YouTube, Watch and music player downloads take turns', async () => {
  const done = [];
  const off = onYoutubeDownloadDone((job, download) => done.push(download.fileUrl));
  youtube('a');
  const second = youtube('b');
  const watch = saveVideoFromUrl('w1', 'http://files/w1.mp4', { caption: 'Song' });
  const player = youtube('c', { saveLocally: false });
  await settle();

  expect(second.status).toBe('waiting');
  expect(jobsNow()).toEqual([['a', 'running'], ['b', 'waiting'], ['c', 'waiting']]);
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(files.map((file) => file.url)).toEqual(['http://files/a.mp4']);
  expect(getWatchDownload('w1').status).toBe('waiting');

  files[0].finish();
  await settle();
  await settle();
  expect(jobsNow()).toEqual([['b', 'running'], ['c', 'waiting']]);
  files[1].fail(new Error('Download failed (404)'));
  await settle();
  await settle();
  expect(getWatchDownload('w1').status).toBe('downloading');
  expect(files).toHaveLength(3);
  files[2].finish();
  await expect(watch).resolves.toBe(true);
  await expect(player.done).resolves.toMatchObject({ fileUrl: 'http://files/c.mp4' });
  expect(files).toHaveLength(3);
  expect(state.jobs).toEqual([]);
  expect(done).toEqual(['http://files/a.mp4', 'http://files/b.mp4', 'http://files/c.mp4']);
  off();
});

it('cancelling frees the turn, waiting ones just leave', async () => {
  const first = youtube('d');
  const second = youtube('e');
  const watch = saveVideoFromUrl('w2', 'http://files/w2.mp4', {});
  youtube('f');
  await settle();
  cancelYoutubeDownload(second.clientId);
  await expect(second.done).rejects.toThrow('Download cancelled');
  cancelSavedVideoDownload('w2');
  await expect(watch).resolves.toBe(false);
  expect(getWatchDownload('w2')).toBeNull();
  expect(jobsNow()).toEqual([['d', 'running'], ['f', 'waiting']]);

  cancelYoutubeDownload(first.clientId);
  await settle();
  expect(jobsNow()).toEqual([['f', 'running']]);
  expect(files.map((file) => file.url)).toEqual(['http://files/d.mp4', 'http://files/f.mp4']);

  youtube('g');
  cancelAllYoutubeDownloads();
  await idle();
  expect(state.jobs).toEqual([]);
  expect(files).toHaveLength(2);
});

it('refuses a video that is in the queue already', async () => {
  youtube('h');
  expect(() => youtube('h')).toThrow(/already/);
  cancelAllYoutubeDownloads();
  await idle();
});

it('tries again when the connection breaks', async () => {
  const save = saveVideoFromUrl('w3', 'http://files/w3.mp4', {});
  await settle();
  files[0].fail(new Error('Network error while downloading'));
  await new Promise((resolve) => setTimeout(resolve, 3100));
  expect(files).toHaveLength(2);
  files[1].finish();
  await expect(save).resolves.toBe(true);
}, 10000);
