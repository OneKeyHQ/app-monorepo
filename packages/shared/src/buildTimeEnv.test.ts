// Rspack can start without NODE_ENV, even though the app's ProcessEnv requires it.
type IBuildEnv = {
  NODE_ENV?: string;
  CI?: string;
  EAS_BUILD?: string;
  E2E_MODE?: string;
};

describe('buildTimeEnv.isLocalDevelopmentBuild', () => {
  it.each<[IBuildEnv, boolean]>([
    [{}, true],
    [{ NODE_ENV: '' }, true],
    [{ NODE_ENV: 'development' }, true],
    [{ NODE_ENV: 'production' }, false],
    [{ NODE_ENV: 'test' }, false],
    [{ NODE_ENV: 'staging' }, false],
    [{ CI: 'true' }, false],
    [{ EAS_BUILD: 'true' }, false],
    [{ E2E_MODE: 'true' }, false],
    [{ NODE_ENV: '', CI: 'true' }, false],
    [{ NODE_ENV: '', EAS_BUILD: 'true' }, false],
    [{ NODE_ENV: '', E2E_MODE: 'true' }, false],
    [{ NODE_ENV: 'development', CI: 'true' }, false],
    [{ NODE_ENV: 'development', EAS_BUILD: 'true' }, false],
    [{ NODE_ENV: 'development', E2E_MODE: 'true' }, false],
  ])('returns the expected flag for %j (%s)', (env, expected) => {
    const originalEnv = process.env;
    const buildProcess: { env: IBuildEnv } = process;
    const replacement = jest.replaceProperty(buildProcess, 'env', env);
    try {
      jest.isolateModules(() => {
        const { isLocalDevelopmentBuild } =
          jest.requireActual<typeof import('./buildTimeEnv')>('./buildTimeEnv');
        expect(isLocalDevelopmentBuild).toBe(expected);
      });
    } finally {
      replacement.restore();
    }
    expect(process.env).toBe(originalEnv);
  });
});
