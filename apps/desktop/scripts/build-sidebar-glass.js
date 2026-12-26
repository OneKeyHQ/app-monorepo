// oxlint-disable onekey/no-raw-error -- This standalone build script cannot import the application runtime.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const moduleDirectory = path.resolve(
  __dirname,
  '../native-modules/sidebar-glass',
);
const output = path.join(moduleDirectory, 'build/sidebar_glass.node');

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: moduleDirectory,
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `${command} failed: ${result.error?.message || result.status}`,
    );
  }
}

// Node-API is ABI-stable, so the headers of the Node running this will do. A Node without them gets Electron's.
function getHeaders() {
  const own = path.resolve(process.execPath, '../../include/node');
  if (fs.existsSync(path.join(own, 'node_api.h'))) return own;
  const electronVersion = require('../package.json').devDependencies.electron;
  const directory = path.join(moduleDirectory, 'build/node-headers');
  run(process.execPath, [
    require.resolve('node-gyp/bin/node-gyp.js'),
    'install',
    '--ensure',
    `--target=${electronVersion}`,
    '--dist-url=https://electronjs.org/headers',
    // cspell:ignore devdir
    `--devdir=${directory}`,
  ]);
  return path.join(directory, electronVersion, 'include/node');
}

function build() {
  if (process.platform !== 'darwin') {
    console.log('The sidebar glass is only for macOS, skipped');
    return;
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  run('xcrun', [
    'clang',
    '-bundle',
    '-fobjc-arc',
    '-O2',
    '-arch',
    'arm64',
    '-arch',
    'x86_64',
    '-mmacosx-version-min=11.0',
    '-Wall',
    '-Wextra',
    '-Werror',
    '-DNAPI_VERSION=8',
    '-undefined',
    'dynamic_lookup',
    '-I',
    getHeaders(),
    '-framework',
    'AppKit',
    'src/sidebar_glass.m',
    '-o',
    output,
  ]);
  // electron-builder replaces this development signature with the app's.
  run('codesign', ['--force', '--sign', '-', output]);
  // One at a time: newer Xcode versions take a second name for another file.
  for (const architecture of ['arm64', 'x86_64']) {
    run('xcrun', ['lipo', output, '-verify_arch', architecture]);
  }
  console.log('Sidebar glass built and verified for arm64 and x86_64');
}

build();
