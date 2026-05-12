#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const realpathSync = fs.realpathSync.bind(fs);
const realpathSyncNative = fs.realpathSync.native?.bind(fs.realpathSync);
const realpath = fs.realpath.bind(fs);
const realpathNative = fs.realpath.native?.bind(fs.realpath);
const realpathPromise = fs.promises?.realpath?.bind(fs.promises);

function fallbackRealpath(input, error) {
  if (error?.code !== 'EPERM') {
    throw error;
  }

  const resolvedPath = path.resolve(String(input));
  const cwd = path.resolve(process.cwd());

  if (
    resolvedPath === cwd ||
    resolvedPath.startsWith(cwd + path.sep) ||
    cwd.startsWith(resolvedPath + path.sep)
  ) {
    return resolvedPath;
  }

  throw error;
}

fs.realpathSync = function patchedRealpathSync(input, options) {
  try {
    return realpathSync(input, options);
  } catch (error) {
    return fallbackRealpath(input, error);
  }
};

if (realpathSyncNative) {
  fs.realpathSync.native = function patchedRealpathSyncNative(input, options) {
    try {
      return realpathSyncNative(input, options);
    } catch (error) {
      return fallbackRealpath(input, error);
    }
  };
}

fs.realpath = function patchedRealpath(input, options, callback) {
  const cb = typeof options === 'function' ? options : callback;
  const opts = typeof options === 'function' ? undefined : options;

  return realpath(input, opts, (error, resolvedPath) => {
    if (!error) {
      cb(null, resolvedPath);
      return;
    }

    try {
      cb(null, fallbackRealpath(input, error));
    } catch (fallbackError) {
      cb(fallbackError);
    }
  });
};

if (realpathNative) {
  fs.realpath.native = function patchedRealpathNative(input, options, callback) {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' ? undefined : options;

    return realpathNative(input, opts, (error, resolvedPath) => {
      if (!error) {
        cb(null, resolvedPath);
        return;
      }

      try {
        cb(null, fallbackRealpath(input, error));
      } catch (fallbackError) {
        cb(fallbackError);
      }
    });
  };
}

if (realpathPromise) {
  fs.promises.realpath = async function patchedPromiseRealpath(input, options) {
    try {
      return await realpathPromise(input, options);
    } catch (error) {
      return fallbackRealpath(input, error);
    }
  };
}

require('../node_modules/expo/bin/cli');
