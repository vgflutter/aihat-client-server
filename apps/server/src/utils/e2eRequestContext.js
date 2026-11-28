const { AsyncLocalStorage } = require('async_hooks');

const storage = new AsyncLocalStorage();

function runWithE2ERequestContext(context, fn) {
  return storage.run(context || {}, fn);
}

function mergeE2ERequestContext(contextPatch, fn) {
  const current = storage.getStore() || {};
  return storage.run({ ...current, ...(contextPatch || {}) }, fn);
}

function getE2ERequestContext() {
  return storage.getStore() || {};
}

module.exports = {
  getE2ERequestContext,
  mergeE2ERequestContext,
  runWithE2ERequestContext,
};
