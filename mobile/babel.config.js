/**
 * `expo start` does not need this file - Metro applies babel-preset-expo on
 * its own - but Jest does: without it, Babel has no preset and chokes on the
 * Flow annotations in react-native's own jest/setup.js.
 *
 * `api.cache(true)` is Babel's memoisation hint: this config depends on
 * nothing that changes between files, so it is computed once.
 */
module.exports = function babelConfig(api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};
