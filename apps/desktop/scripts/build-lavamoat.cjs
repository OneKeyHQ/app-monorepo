// cspell:ignore lavamoat

const fs = require('node:fs');
const path = require('node:path');

const { LavaMoatError } = require('../../../development/lavamoat/error.cjs');
const {
  createNodeWebpackConfiguration,
  compileNodeWebpack,
} = require('../../../development/lavamoat/node-webpack.cjs');

const {
  createBuildOptions,
  entryPoints,
  updateDesktopApiMethods,
} = require('./build');
const {
  createDesktopNobleBleStaticRequiresPlugin,
} = require('./lavamoat-sdk-requires.cjs');

const nativeExternals = [
  'electron',
  // This existing lazy require is relative to the emitted app.js, not its source.
  '../../native-modules/apple-auth-macos',
  '@stoprocent/noble',
  '@stoprocent/bluetooth-hci-socket',
  'bufferutil',
  'utf-8-validate',
  '@onekeyfe/electron-mac-icloud',
  // The packaged SDKs load their private N-API binaries through their public entries.
  '@onekeyfe/electron-qr-scanner',
  '@onekeyfe/electron-windows-hello',
];

const nativeModules = [
  'electron-check-biometric-auth-changed/auth-arm64.node',
  'electron-check-biometric-auth-changed/auth-x64.node',
].map((request) => ({ request, file: require.resolve(request) }));

function createConfigurations({
  generatePolicy = false,
  outputPath,
  entryName,
} = {}) {
  const repoRoot = path.resolve(__dirname, '../../..');
  const buildOptions = createBuildOptions();
  buildOptions.plugins = [
    ...buildOptions.plugins,
    createDesktopNobleBleStaticRequiresPlugin(),
  ];
  buildOptions.outdir =
    outputPath || path.join(__dirname, '../app/dist-lavamoat');
  const preloadBuildOptions = {
    ...buildOptions,
    define: {
      ...buildOptions.define,
      // Sandboxed preload code cannot read the host's environment.
      'process.env.HARDWARE_SDK_CONNECT_SRC': JSON.stringify(
        process.env.HARDWARE_SDK_CONNECT_SRC || '',
      ),
    },
  };
  if (entryName && !Object.hasOwn(entryPoints, entryName))
    throw new LavaMoatError(`Unknown Desktop entry: ${entryName}`);
  return Object.entries(entryPoints)
    .filter(([name]) => !entryName || name === entryName)
    .map(([name, entry]) => {
      const target = name === 'preload' ? 'electron-preload' : 'electron-main';
      let policyName = `desktop-services/${name.slice('service/'.length)}`;
      if (name === 'app') policyName = 'desktop-main';
      if (name === 'preload') policyName = 'desktop-preload';
      return createNodeWebpackConfiguration({
        esbuildPath: require.resolve('esbuild'),
        buildOptions: name === 'preload' ? preloadBuildOptions : buildOptions,
        context: path.resolve(__dirname, '..'),
        entry,
        filename: `${name}.js`,
        outputPath: buildOptions.outdir,
        policyLocation: path.join(repoRoot, 'lavamoat/webpack', policyName),
        target,
        generatePolicy,
        external: nativeExternals,
        nativeModules,
      });
    });
}

function extractExternalImportPath(mod) {
  const raw =
    (typeof mod.userRequest === 'string' && mod.userRequest) ||
    (typeof mod.name === 'string' && mod.name) ||
    '';
  return raw
    .replace(/^external\s+(?:commonjs2?\s+)?/, '')
    .replace(/^commonjs2?\s+/, '')
    .replace(/^["']|["']$/g, '')
    .trim();
}

function extractModuleSourcePath(mod) {
  if (typeof mod.nameForCondition === 'string' && mod.nameForCondition) {
    return mod.nameForCondition;
  }
  if (typeof mod.identifier === 'string' && mod.identifier) {
    const withoutLoaders = mod.identifier.split('!').pop() || '';
    const resourcePath = withoutLoaders.split('?')[0];
    if (path.isAbsolute(resourcePath)) {
      return resourcePath;
    }
  }
  return null;
}

function collectMetafileModules(modules, repoRoot, inputs, externalSet) {
  for (const mod of modules || []) {
    if (Array.isArray(mod.modules) && mod.modules.length > 0) {
      collectMetafileModules(mod.modules, repoRoot, inputs, externalSet);
    } else if (
      mod.moduleType?.startsWith('external') ||
      (typeof mod.name === 'string' && mod.name.startsWith('external '))
    ) {
      const extPath = extractExternalImportPath(mod);
      if (extPath) {
        externalSet.add(extPath);
      }
    } else if (!mod.moduleType?.startsWith('runtime')) {
      const sourcePath = extractModuleSourcePath(mod);
      if (sourcePath && path.isAbsolute(sourcePath)) {
        const relSource = path
          .relative(repoRoot, sourcePath)
          .split(path.sep)
          .join('/');
        if (!relSource.startsWith('..')) {
          inputs[relSource] = {
            bytesInOutput:
              (inputs[relSource]?.bytesInOutput || 0) + (mod.size || 0),
          };
        }
      }
    }
  }
}

function createMetafileOutputEntry(stats, outputFilePath, repoRoot) {
  const statsJson = stats.toJson({
    all: false,
    modules: true,
  });
  const inputs = {};
  const externalSet = new Set();
  collectMetafileModules(statsJson.modules, repoRoot, inputs, externalSet);
  const bytes = fs.existsSync(outputFilePath)
    ? fs.statSync(outputFilePath).size
    : 0;
  return {
    bytes,
    inputs,
    imports: [...externalSet].toSorted().map((extPath) => ({
      path: extPath,
      external: true,
    })),
  };
}

module.exports = { createConfigurations, createMetafileOutputEntry };

if (require.main === module) {
  const args = process.argv.slice(2);
  const generatePolicy = args.includes('--generate-policy');
  const productionOutput = args.includes('--production-output');
  const emitMetafile = Boolean(process.env.ESBUILD_METAFILE) && !generatePolicy;
  const entryArgument = args.find((arg) => arg.startsWith('--entry='));
  const entryName = entryArgument?.slice('--entry='.length);
  if (
    args.some(
      (arg) =>
        arg !== '--generate-policy' &&
        arg !== '--production-output' &&
        arg !== entryArgument,
    ) ||
    new Set(args).size !== args.length ||
    (entryArgument && !entryName)
  ) {
    throw new LavaMoatError(
      'Expected optional --generate-policy, --production-output and --entry=<name>',
    );
  }
  (async () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const desktopDir = path.resolve(__dirname, '..');
    const metaOutputs = {};
    let metaOutputDir = null;
    await updateDesktopApiMethods();
    for (const configuration of createConfigurations({
      generatePolicy,
      entryName,
      outputPath: productionOutput
        ? path.join(__dirname, '../app/dist')
        : undefined,
    })) {
      const stats = await compileNodeWebpack(configuration);
      const outputFilePath = path.join(
        configuration.output.path,
        configuration.output.filename,
      );
      if (!generatePolicy && configuration.output.filename === 'app.js') {
        fs.copyFileSync(
          path.join(__dirname, '../app/recovery.html'),
          path.join(configuration.output.path, 'recovery.html'),
        );
      }
      if (emitMetafile) {
        metaOutputDir = configuration.output.path;
        const metaKey = path
          .relative(desktopDir, outputFilePath)
          .split(path.sep)
          .join('/');
        metaOutputs[metaKey] = createMetafileOutputEntry(
          stats,
          outputFilePath,
          repoRoot,
        );
      }
      process.stdout.write(
        `${stats.toString({ all: false, warnings: true, timings: true })}\n`,
      );
    }
    if (emitMetafile && metaOutputDir) {
      fs.writeFileSync(
        path.join(metaOutputDir, 'meta.json'),
        JSON.stringify({ inputs: {}, outputs: metaOutputs }),
      );
      process.stdout.write('[Electron Build] Wrote metafile\n');
    }
  })().catch((error) => {
    process.stderr.write(`${error.stack}\n`);
    process.exitCode = 1;
  });
}
