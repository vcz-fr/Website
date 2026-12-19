// Runs the rules off the main thread: the page stays responsive, and a pathological pattern can be stopped by
// terminating this worker
import { processAll } from "/apps/batch-replace/engine.mjs";

self.onmessage = ({ data: { id, text, rules, settings } }) => {
  self.postMessage({ id, ...processAll(text, rules, settings) });
};
