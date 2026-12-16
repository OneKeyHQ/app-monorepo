#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */

const fs = require('fs');
const path = require('path');

const {
  IosBuildCancelledError,
  buildIosSimulator,
} = require('./build-ios-dev-shell');
const { installIosPods } = require('./install-ios-dev-shell-pods');
const {
  MOBILE_ROOT,
  REPO_ROOT,
  assertDirectory,
  getNativeBuildEnvironment,
  runChecked,
  runForOutput,
} = require('./mobile-dev-shell-build-utils');
const {
  getPlatformArtifact,
  getShellCompatibility,
} = require('./native-dev-shell');

const WEB_EMBED_BUILD = path.join(REPO_ROOT, 'apps/web-embed/web-build');

function syncWebEmbedAssets() {
  assertDirectory(WEB_EMBED_BUILD, 'web-embed build');
  const destinations = [
    path.join(MOBILE_ROOT, 'android/app/src/main/assets/web-embed'),
    path.join(MOBILE_ROOT, 'ios/OneKeyWallet/web-embed'),
  ];
  for (const destination of destinations) {
    fs.rmSync(destination, { force: true, recursive: true });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(WEB_EMBED_BUILD, destination, { recursive: true });
  }
}

function listFiles(directoryPath) {
  const files = [];
  const visit = (currentDirectory) => {
    for (const entry of fs
      .readdirSync(currentDirectory, { withFileTypes: true })
      .toSorted((left, right) => {
        if (left.name < right.name) return -1;
        if (left.name > right.name) return 1;
        return 0;
      })) {
      const entryPath = path.join(currentDirectory, entry.name);
      if (entry.isDirectory()) visit(entryPath);
      else if (entry.isFile()) files.push(entryPath);
    }
  };
  visit(directoryPath);
  return files;
}

function buildAndroid({ artifactPath, refreshGradleDependencies }) {
  runChecked(
    './gradlew',
    [
      'assembleProdDebug',
      '-PreactNativeArchitectures=arm64-v8a',
      '--console=plain',
      ...(refreshGradleDependencies ? ['--refresh-dependencies'] : []),
    ],
    {
      cwd: path.join(MOBILE_ROOT, 'android'),
      env: getNativeBuildEnvironment(),
    },
  );
  const outputDirectory = path.join(
    MOBILE_ROOT,
    'android/app/build/outputs/apk/prod/debug',
  );
  const apks = listFiles(outputDirectory).filter((filePath) =>
    filePath.endsWith('.apk'),
  );
  if (apks.length !== 1) {
    throw new Error(
      `[buildMobileDevShell] Expected one Android APK, found ${apks.length}.`,
    );
  }
  const entries = runForOutput('unzip', ['-Z1', apks[0]])
    .split('\n')
    .filter(Boolean);
  const architectures = [
    ...new Set(
      entries
        .map((entry) => entry.match(/^lib\/([^/]+)\//u)?.[1])
        .filter(Boolean),
    ),
  ].toSorted();
  if (architectures.length !== 1 || architectures[0] !== 'arm64-v8a') {
    throw new Error(
      `[buildMobileDevShell] Android APK architectures are invalid: ${architectures.join(',')}.`,
    );
  }
  fs.copyFileSync(apks[0], artifactPath);
}

async function buildMobileDevShell({
  outputDirectory = path.join(MOBILE_ROOT, 'out-dir-bundle/dev-shell'),
  platform,
  refreshGradleDependencies = false,
  skipPods = false,
}) {
  if (platform === 'ios' && !skipPods) await installIosPods();
  const compatibility = getShellCompatibility({ platform });
  const platformArtifact = getPlatformArtifact(platform);
  fs.mkdirSync(outputDirectory, { recursive: true });
  const artifactPath = path.join(
    path.resolve(outputDirectory),
    platformArtifact.artifactFile,
  );
  fs.rmSync(artifactPath, { force: true });
  syncWebEmbedAssets();
  if (platform === 'android') {
    buildAndroid({ artifactPath, refreshGradleDependencies });
  } else {
    await buildIosSimulator({
      artifactPath,
      nativeContractKey: compatibility.nativeContractKey,
    });
  }
  return { artifactPath, compatibility };
}

function parseArgs(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (command === 'install-pods') {
    const values = { command, deployment: true, podVersion: undefined };
    for (let index = 1; index < argv.length; index += 1) {
      const argument = argv[index];
      if (argument === '--no-deployment') {
        values.deployment = false;
      } else if (argument === '--pod-version') {
        values.podVersion = argv[index + 1];
        if (!values.podVersion) {
          throw new Error(
            '[buildMobileDevShell] --pod-version requires a value.',
          );
        }
        index += 1;
      } else {
        throw new Error(`[buildMobileDevShell] Unknown option: ${argument}`);
      }
    }
    return values;
  }
  if (command !== 'build') {
    throw new Error(
      'Usage: build-mobile-dev-shell.js <build --platform <android|ios> [--output <directory>] [--result <file>] [--skip-pods] [--refresh-gradle-dependencies] | install-pods [--no-deployment] [--pod-version <version>]>',
    );
  }
  const values = { command, skipPods: false };
  for (let index = 1; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--skip-pods') {
      values.skipPods = true;
    } else if (argument === '--refresh-gradle-dependencies') {
      values.refreshGradleDependencies = true;
    } else if (!['--output', '--platform', '--result'].includes(argument)) {
      throw new Error(`[buildMobileDevShell] Unknown option: ${argument}`);
    } else {
      values[argument.slice(2)] = argv[index + 1];
      if (!values[argument.slice(2)]) {
        throw new Error(`[buildMobileDevShell] ${argument} requires a value.`);
      }
      index += 1;
    }
  }
  if (!['android', 'ios'].includes(values.platform)) {
    throw new Error('[buildMobileDevShell] --platform must be android or ios.');
  }
  if (values.refreshGradleDependencies && values.platform !== 'android') {
    throw new Error(
      '[buildMobileDevShell] --refresh-gradle-dependencies requires --platform android.',
    );
  }
  return {
    outputDirectory: values.output,
    platform: values.platform,
    refreshGradleDependencies: values.refreshGradleDependencies ?? false,
    resultPath: values.result,
    skipPods: values.skipPods,
  };
}

async function main() {
  const args = parseArgs();
  if (args.command === 'install-pods') {
    await installIosPods(path.join(MOBILE_ROOT, 'ios'), args.podVersion, {
      deployment: args.deployment,
    });
    return;
  }
  const result = await buildMobileDevShell(args);
  if (args.resultPath) {
    await fs.promises.mkdir(path.dirname(path.resolve(args.resultPath)), {
      recursive: true,
    });
    await fs.promises.writeFile(
      path.resolve(args.resultPath),
      `${JSON.stringify(result, null, 2)}\n`,
    );
  }
  console.log(result.artifactPath);
}

if (require.main === module) {
  main().catch((error) => {
    if (error instanceof IosBuildCancelledError) {
      process.kill(process.pid, error.signal);
      return;
    }
    console.error(error);
    // Let queued stdout/stderr writes (such as captured pod output) flush to pipes before exiting.
    process.exitCode = 1;
  });
}

module.exports = {
  buildMobileDevShell,
  installIosPods,
  parseArgs,
  syncWebEmbedAssets,
};
