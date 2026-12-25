import { cancelThinking, chooseMove } from "./engine";

/**
 * Asks the computer for its move: in a worker where the browser has them,
 * otherwise on the page itself. Only the newest question gets an answer; the
 * ones before it resolve to null.
 */
export const createThinker = () => {
  let worker = null;
  let useWorker = typeof Worker !== "undefined";
  let current = null; // { id, resolve }
  let nextId = 0;

  const finish = (id, move) => {
    if (!current || current.id !== id) return;
    const { resolve } = current;
    current = null;
    resolve(move);
  };

  const onPage = (id, position) => chooseMove(position).then((move) => finish(id, move), () => finish(id, null));

  const ensureWorker = async () => {
    if (worker) return worker;
    const { startWorker } = await import("./startWorker");
    worker = startWorker();
    return worker;
  };

  const cancel = () => {
    if (!current) return;
    const { resolve } = current;
    current = null;
    cancelThinking();
    resolve(null);
  };

  const think = (position) => {
    cancel();
    const id = (nextId += 1);
    return new Promise((resolve) => {
      current = { id, resolve };
      if (!useWorker) {
        onPage(id, position);
        return;
      }
      ensureWorker()
        .then((w) => {
          if (current?.id !== id) return;
          w.onmessage = ({ data }) => (data?.error ? onPage(data.id, position) : finish(data?.id, data?.move || null));
          w.onerror = () => {
            useWorker = false;
            onPage(id, position);
          };
          w.postMessage({ id, ...position });
        })
        .catch(() => {
          useWorker = false;
          onPage(id, position);
        });
    });
  };

  const dispose = () => {
    cancel();
    worker?.terminate?.();
    worker = null;
  };

  return { think, cancel, dispose };
};
