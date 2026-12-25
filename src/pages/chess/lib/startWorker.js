// On its own because only the website's bundler understands import.meta.
export const startWorker = () => new Worker(new URL("./engine.worker.js", import.meta.url));
