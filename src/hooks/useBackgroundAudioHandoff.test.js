import React, { useRef } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import useBackgroundAudioHandoff from './useBackgroundAudioHandoff';

// jsdom has no media playback: model paused/muted state on the prototype.
const installMediaMocks = () => {
  const proto = window.HTMLMediaElement.prototype;
  const saved = {
    play: proto.play,
    pause: proto.pause,
    load: proto.load,
    paused: Object.getOwnPropertyDescriptor(proto, 'paused'),
    readyState: Object.getOwnPropertyDescriptor(proto, 'readyState'),
  };
  Object.defineProperty(proto, 'paused', {
    configurable: true,
    get() {
      return this._paused !== false;
    },
  });
  Object.defineProperty(proto, 'readyState', {
    configurable: true,
    get() {
      return 4;
    },
  });
  proto.play = function play() {
    if (this._paused !== false) {
      this._paused = false;
      this.dispatchEvent(new Event('play'));
    }
    return Promise.resolve();
  };
  proto.pause = function pause() {
    if (this._paused === false) {
      this._paused = true;
      this.dispatchEvent(new Event('pause'));
    }
  };
  // Loading a new file stops the element, like a real one.
  proto.load = function load() {
    this._paused = true;
  };
  return () => {
    proto.play = saved.play;
    proto.pause = saved.pause;
    proto.load = saved.load;
    if (saved.paused) Object.defineProperty(proto, 'paused', saved.paused);
    if (saved.readyState) Object.defineProperty(proto, 'readyState', saved.readyState);
  };
};

let hidden = false;
const setHidden = (value) => {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
};

const SRC = 'http://localhost/video.mp4';
const SRC2 = 'http://localhost/next.mp4';
let api;
let videoEl;

const Player = ({ enabled = true, src = SRC, loop = false, onEnded }) => {
  const videoRef = useRef(null);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  api = useBackgroundAudioHandoff(videoRef, { src, enabled, loop, onEndedRef });
  return <video ref={(node) => { videoRef.current = node; videoEl = node; }} src={src} />;
};

// The shared <audio> outlives each test: give it a length and a position.
const fakeClock = (audio, duration) => {
  let time = 0;
  Object.defineProperty(audio, 'duration', { configurable: true, get: () => duration });
  Object.defineProperty(audio, 'currentTime', {
    configurable: true,
    get: () => time,
    set: (value) => {
      time = value;
    },
  });
  return (to) => {
    time = to;
    audio.dispatchEvent(new Event('timeupdate'));
  };
};

const unfakeClock = (audio) => {
  if (!audio) return;
  delete audio.duration;
  delete audio.currentTime;
  delete audio.readyState;
};

// Play, then lock the screen: the shared audio carries the sound.
const playThenHide = async () => {
  await act(async () => {
    await videoEl.play();
  });
  await flush();
  act(() => setHidden(true));
  await flush();
};

const flush = () => act(() => Promise.resolve().then(() => Promise.resolve()));

describe('useBackgroundAudioHandoff', () => {
  let restore;

  beforeAll(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });
  });

  beforeEach(() => {
    jest.useFakeTimers();
    hidden = false;
    restore = installMediaMocks();
  });

  afterEach(() => {
    const audio = api?.audioRef.current;
    cleanup();
    unfakeClock(audio);
    restore();
    jest.useRealTimers();
  });

  it('keeps playing when iOS pauses the video just before the page hides', async () => {
    const { unmount } = render(<Player />);
    const audio = api.audioRef.current;

    await act(async () => {
      await videoEl.play();
    });
    await flush();
    expect(audio.paused).toBe(false);
    expect(audio.muted).toBe(true);

    // System pause while still "visible", then the lock hides the page.
    act(() => videoEl.pause());
    act(() => setHidden(true));
    await flush();
    act(() => jest.advanceTimersByTime(1000));

    expect(audio.paused).toBe(false);
    expect(audio.muted).toBe(false);
    expect(videoEl.muted).toBe(true);
    expect(videoEl.paused).toBe(true);

    // Unlock: video takes over, the audio goes back to a muted companion.
    act(() => setHidden(false));
    await flush();
    expect(videoEl.paused).toBe(false);
    expect(videoEl.muted).toBe(false);
    expect(audio.muted).toBe(true);

    unmount();
    expect(audio.paused).toBe(true);
  });

  it('treats a pause that is not followed by hiding as a user pause', async () => {
    render(<Player />);
    const audio = api.audioRef.current;
    await act(async () => {
      await videoEl.play();
    });
    await flush();

    act(() => videoEl.pause());
    act(() => jest.advanceTimersByTime(1000));
    expect(audio.paused).toBe(true);

    act(() => setHidden(true));
    await flush();
    expect(audio.paused).toBe(true);
  });

  it('starts the next song just before the end while the page is hidden', async () => {
    const onEnded = jest.fn();
    render(<Player onEnded={onEnded} />);
    const audio = api.audioRef.current;
    const tick = fakeClock(audio, 30);
    await playThenHide();
    expect(audio.muted).toBe(false);
    // Never allowed to stop by itself while hidden.
    expect(audio.loop).toBe(true);

    act(() => tick(20));
    expect(onEnded).not.toHaveBeenCalled();
    act(() => tick(29.6));
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(audio.paused).toBe(false);
    act(() => tick(29.8));
    expect(onEnded).toHaveBeenCalledTimes(1);

    // Back on screen: the video leads again and the audio stops looping.
    act(() => setHidden(false));
    await flush();
    expect(audio.loop).toBe(false);
  });

  it('plays the next song at once, without waiting for it to load', async () => {
    const { rerender } = render(<Player />);
    const audio = api.audioRef.current;
    await playThenHide();
    // The next file has not loaded anything yet.
    Object.defineProperty(audio, 'readyState', { configurable: true, get: () => 0 });

    rerender(<Player src={SRC2} />);
    expect(audio.getAttribute('src')).toBe(SRC2);
    expect(audio.paused).toBe(false);
    expect(audio.muted).toBe(false);
  });

  it('catches a missed end once the loop takes the song back to the start', async () => {
    const onEnded = jest.fn();
    render(<Player onEnded={onEnded} />);
    const audio = api.audioRef.current;
    const tick = fakeClock(audio, 30);
    await playThenHide();

    act(() => tick(28.9));
    expect(onEnded).not.toHaveBeenCalled();
    act(() => tick(0.2));
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('repeats a single song by going back to its start', async () => {
    const onEnded = jest.fn();
    render(<Player loop onEnded={onEnded} />);
    const audio = api.audioRef.current;
    const tick = fakeClock(audio, 30);
    await playThenHide();

    act(() => tick(29.7));
    await flush();
    expect(onEnded).not.toHaveBeenCalled();
    expect(audio.currentTime).toBe(0);
    expect(audio.paused).toBe(false);

    // The next pass ends the same way.
    act(() => tick(0.3));
    act(() => tick(12));
    act(() => tick(29.7));
    await flush();
    expect(audio.currentTime).toBe(0);
  });

  it('leaves the end to the video while the page is on screen', async () => {
    const onEnded = jest.fn();
    render(<Player onEnded={onEnded} />);
    const audio = api.audioRef.current;
    const tick = fakeClock(audio, 30);
    await act(async () => {
      await videoEl.play();
    });
    await flush();
    expect(audio.muted).toBe(true);
    expect(audio.loop).toBe(false);

    act(() => tick(29.7));
    expect(onEnded).not.toHaveBeenCalled();
  });
});

