/* eslint-disable onekey/no-raw-error */

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const MOBILE_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(MOBILE_ROOT, '../..');

function runChecked(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: 'inherit',
    ...options,
  });
  if (result.status !== 0 || result.error) {
    throw new Error(
      `[buildMobileDevShell] Command failed: ${command} ${args[0] || ''}`,
      { cause: result.error },
    );
  }
}

function runForOutput(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    ...options,
  });
  if (result.status !== 0 || result.error) {
    throw new Error(
      `[buildMobileDevShell] Command failed: ${command} ${args[0] || ''}`,
      { cause: result.error },
    );
  }
  return result.stdout.trim();
}

function assertDirectory(directoryPath, label) {
  const stat = fs.lstatSync(directoryPath);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(
      `[buildMobileDevShell] ${label} is not a regular directory.`,
    );
  }
}

function getNativeBuildEnvironment(env = process.env) {
  return {
    ...env,
    ANDROID_CHANNEL: 'direct',
    ENABLE_NATIVE_BACKGROUND_THREAD: 'true',
    NODE_ENV: 'production',
    ONEKEY_DEV_BG_HMR: 'false',
    ONEKEY_DEV_SHELL: 'true',
    ONEKEY_DEV_VENDOR: 'false',
    ONEKEY_STARTUP_PROFILE: 'false',
    SENTRY_DISABLE_AUTO_UPLOAD: 'true',
  };
}

module.exports = {
  MOBILE_ROOT,
  REPO_ROOT,
  assertDirectory,
  getNativeBuildEnvironment,
  runChecked,
  runForOutput,
};
