import { AWAY_MS, startUpdateChecks, updateIfNewer } from './appUpdate';
import { markCallActive, markCallIdle } from './callSession';

const live = (name) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ files: { 'main.js': `/static/js/${name}` } }),
  });
};

beforeEach(() => {
  sessionStorage.clear();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  const script = document.createElement('script');
  script.setAttribute('src', '/static/js/main.old.js');
  script.type = 'text/plain';
  document.head.append(script);
});

test('reloads once for a newer version', async () => {
  live('main.new.js');
  const reload = jest.fn();
  expect(await updateIfNewer(reload)).toBe(true);
  expect(await updateIfNewer(reload)).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});

test('stays on the page when it is current or the check fails', async () => {
  const reload = jest.fn();
  live('main.old.js');
  await updateIfNewer(reload);
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
  await updateIfNewer(reload);
  expect(reload).not.toHaveBeenCalled();
});

test('never interrupts typing, a dialog or a call', async () => {
  live('main.new.js');
  const reload = jest.fn();
  document.body.innerHTML = '<textarea></textarea>';
  document.querySelector('textarea').value = 'half a message';
  await updateIfNewer(reload);
  document.body.innerHTML = '<div aria-modal="true"></div>';
  await updateIfNewer(reload);
  document.body.innerHTML = '';
  markCallActive('audio', 'x');
  await updateIfNewer(reload);
  markCallIdle('audio');
  expect(reload).not.toHaveBeenCalled();
  expect(await updateIfNewer(reload)).toBe(true);
});

test('checks only after being away for a while', () => {
  live('main.old.js');
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  const hidden = jest.spyOn(document, 'hidden', 'get');
  const turn = (value, time) => {
    hidden.mockReturnValue(value);
    now.mockReturnValue(time);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const stop = startUpdateChecks();
  turn(true, 1000);
  turn(false, 1000 + AWAY_MS - 1);
  expect(global.fetch).not.toHaveBeenCalled();
  turn(true, 2000);
  turn(false, 2000 + AWAY_MS);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  stop();
  jest.restoreAllMocks();
});
