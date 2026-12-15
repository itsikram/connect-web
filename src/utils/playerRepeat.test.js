import { act, renderHook } from '@testing-library/react';
import { setRepeatPlaylist, useRepeatPlaylist } from './playerRepeat';

const KEY = 'connect.mediaPlayer.repeat';

// A fresh copy of the module, as a page load would have (no hooks: React
// would be a second copy too).
const load = () => {
  let mod;
  jest.isolateModules(() => {
    mod = require('./playerRepeat');
  });
  return mod;
};

describe('playerRepeat', () => {
  beforeEach(() => window.localStorage.clear());

  it('repeats the playlist unless it was turned off', () => {
    expect(load().getRepeatPlaylist()).toBe(true);
    window.localStorage.setItem(KEY, 'off');
    expect(load().getRepeatPlaylist()).toBe(false);
    window.localStorage.setItem(KEY, 'on');
    expect(load().getRepeatPlaylist()).toBe(true);
  });

  it('remembers the choice and tells every player', () => {
    const { result: page } = renderHook(() => useRepeatPlaylist());
    const { result: popOut } = renderHook(() => useRepeatPlaylist());
    expect(page.current).toBe(true);

    act(() => setRepeatPlaylist(false));
    expect(page.current).toBe(false);
    expect(popOut.current).toBe(false);
    expect(window.localStorage.getItem(KEY)).toBe('off');
    expect(load().getRepeatPlaylist()).toBe(false);

    act(() => setRepeatPlaylist(true));
    expect(window.localStorage.getItem(KEY)).toBe('on');
  });
});
