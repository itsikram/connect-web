// Uploads keep a background tab awake until they are answered.
import { holdAwake, keepAwakeDuringUploads } from './keepAwake';

let held;
const realLocks = navigator.locks;

beforeEach(() => {
  held = new Set();
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (name, work) => {
        held.add(name);
        return Promise.resolve(work()).then(() => { held.delete(name); });
      },
    },
  });
});

afterEach(() => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: realLocks });
});

const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

// The part of an axios instance this needs (axios itself does not load in
// these tests): interceptors, and a request that stays open until answered.
const instanceWith = (pending) => {
  const before = [];
  const after = [];
  const send = (method, url, data) => {
    let config = { method, url, data };
    before.forEach((use) => { config = use(config); });
    const sent = new Promise((resolve, reject) => {
      pending.push({
        config,
        answer: () => resolve({ data: {}, status: 200, config }),
        fail: () => reject(Object.assign(new Error('Network Error'), { config })),
      });
    });
    return after.reduce((promise, [ok, bad]) => promise.then(ok, bad), sent);
  };
  const instance = {
    interceptors: {
      request: { use: (fn) => before.push(fn) },
      response: { use: (ok, bad) => after.push([ok, bad]) },
    },
    get: (url) => send('get', url),
    post: (url, data) => send('post', url, data),
  };
  keepAwakeDuringUploads(instance);
  return instance;
};

it('holds a lock until it is let go, once', async () => {
  const release = holdAwake('upload');
  expect(held.size).toBe(1);
  expect([...held][0]).toMatch(/^connect-upload-/);
  release();
  release();
  await settle();
  expect(held.size).toBe(0);
});

it('does nothing in a browser without locks', () => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  expect(() => holdAwake()()).not.toThrow();
});

it('an upload holds the tab awake until it is answered', async () => {
  const pending = [];
  const api = instanceWith(pending);
  const upload = api.post('/upload/', new FormData());
  await settle();
  expect(held.size).toBe(1);
  pending[0].answer();
  await upload;
  await settle();
  expect(held.size).toBe(0);
});

it('a failed upload lets go too', async () => {
  const pending = [];
  const api = instanceWith(pending);
  const upload = api.post('/upload/', new FormData());
  await settle();
  pending[0].fail();
  await expect(upload).rejects.toBeTruthy();
  await settle();
  expect(held.size).toBe(0);
});

it('ordinary requests hold nothing', async () => {
  const pending = [];
  const api = instanceWith(pending);
  const read = api.get('/feed');
  const write = api.post('/like', { id: 1 });
  await settle();
  expect(held.size).toBe(0);
  pending.forEach((request) => request.answer());
  await Promise.all([read, write]);
});
