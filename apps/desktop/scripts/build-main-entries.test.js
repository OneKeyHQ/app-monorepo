const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { buildMainEntries } = require('./build-main-entries');

it('minifies only production preload and records all bundle inputs and outputs', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-build-'));
  try {
    const entryPoints = {
      app: 'main.js',
      preload: 'preload.js',
      'service/index': 'service.js',
    };
    for (const file of Object.values(entryPoints)) {
      await fs.writeFile(
        path.join(directory, file),
        "const electron = require('electron'); module.exports = { electron, enabled: ENABLED };",
      );
    }
    const options = {
      absWorkingDir: directory,
      entryPoints,
      bundle: true,
      platform: 'node',
      external: ['electron'],
      define: { ENABLED: 'false' },
      metafile: true,
    };
    const production = await buildMainEntries(
      { ...options, outdir: 'prod' },
      true,
    );
    const development = await buildMainEntries(
      { ...options, outdir: 'dev' },
      false,
    );

    expect(production.metafile.inputs).toEqual(development.metafile.inputs);
    expect(Object.keys(production.metafile.outputs).toSorted()).toEqual([
      'prod/app.js',
      'prod/preload.js',
      'prod/service/index.js',
    ]);
    for (const name of Object.keys(entryPoints)) {
      const prodFile = `prod/${name}.js`;
      const devFile = `dev/${name}.js`;
      const prod = await fs.readFile(path.join(directory, prodFile), 'utf8');
      const dev = await fs.readFile(path.join(directory, devFile), 'utf8');
      expect(production.metafile.outputs[prodFile]).toMatchObject({
        entryPoint: entryPoints[name],
        bytes: Buffer.byteLength(prod),
        imports: [{ path: 'electron', external: true }],
      });
      if (name === 'preload') {
        expect(prod.length).toBeLessThan(dev.length);
        expect(prod).toContain('enabled:false');
      } else {
        expect(prod).toBe(dev);
      }
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
