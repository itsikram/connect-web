// After a YouTube download the page must not save a file to the device by
// itself: that makes the browser put up its own download notification.
import React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { MemoryRouter } from "react-router-dom";
import YtDownload from "./YtDownload";

let mockDone;
let mockPushState;
const mockModal = jest.fn();

jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(async () => ({ data: {} })) } }));
jest.mock("../hooks/useAuth", () => ({ useAuth: () => ({ isAuthenticated: true, token: "t" }) }));
jest.mock("../utils/toastUtils", () => ({
  showSuccessToast: jest.fn(),
  showErrorToast: jest.fn(),
  showInfoToast: jest.fn(),
}));
jest.mock("../utils/offlineUtils", () => ({
  getYtDownloadApiUrl: () => "http://yt",
  normalizeServerUrl: (url) => url,
  isOffline: () => false,
}));
jest.mock("../utils/ytDownloadJobs", () => ({
  addYoutubeDownload: jest.fn(),
  cancelAllYoutubeDownloads: jest.fn(),
  cancelYoutubeDownload: jest.fn(),
  youtubeStageLabel: (stage) => stage,
  onYoutubeDownloadDone: (listener) => {
    mockDone = listener;
    return () => {};
  },
  subscribeYoutubeDownloads: (listener) => {
    mockPushState = listener;
    listener({ jobs: [], history: [] });
    return () => {};
  },
}));
jest.mock("../components/modal/VideoDownloadModal", () => ({
  __esModule: true,
  default: (props) => {
    mockModal(props);
    return <div id="modal" />;
  },
}));

const download = { fileName: "Song.mp4", fileUrl: "http://files/song.mp4", title: "Song", watchPosted: true };
const lastModal = () => mockModal.mock.calls[mockModal.mock.calls.length - 1][0];

let host;
let root;
beforeEach(async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockModal.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(<MemoryRouter><YtDownload /></MemoryRouter>);
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test("the popup that opens by itself when a download is done does not save a file", async () => {
  expect(mockModal).not.toHaveBeenCalled();
  await act(async () => mockDone({ openWhenDone: true }, download));
  expect(lastModal().downloadInfo).toMatchObject(download);
  expect(lastModal().autoStart).toBe(false);
});

test("no popup for a download that was one of several", async () => {
  await act(async () => mockDone({ openWhenDone: false }, download));
  expect(mockModal).not.toHaveBeenCalled();
});

test("tapping a finished download in the list saves it at once", async () => {
  await act(async () =>
    mockPushState({
      jobs: [],
      history: [{ id: "h1", fileName: "Song.mp4", url: "http://files/song.mp4", audioOnly: false }],
    }),
  );
  const button = host.querySelector(".history-download-link");
  expect(button).not.toBeNull();
  await act(async () => button.click());
  expect(lastModal().downloadInfo).toMatchObject({ fileName: "Song.mp4", fileUrl: "http://files/song.mp4" });
  expect(lastModal().autoStart).toBe(true);
});
