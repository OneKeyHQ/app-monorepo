const { build } = require('esbuild');

async function buildMainEntries(options, isProduction) {
  if (!isProduction) return build(options);

  const {
    entryPoints: { preload, ...mainEntries },
    ...shared
  } = options;
  const [main, walletPreload] = await Promise.all([
    build({ ...shared, entryPoints: mainEntries }),
    // Keep the preload within its raw-byte budget without changing identifiers
    // or enabling syntax minification in the context bridge.
    build({ ...shared, entryPoints: { preload }, minifyWhitespace: true }),
  ]);
  if (!main.metafile || !walletPreload.metafile) return {};

  return {
    metafile: {
      inputs: { ...main.metafile.inputs, ...walletPreload.metafile.inputs },
      outputs: { ...main.metafile.outputs, ...walletPreload.metafile.outputs },
    },
  };
}

module.exports = { buildMainEntries };
