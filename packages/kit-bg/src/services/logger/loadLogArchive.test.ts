/** @jest-environment jsdom */

import { loadLogArchive } from './loadLogArchive';

// The bundler's load, which every import gets until it has ended.
let mockEndLoad: (module: unknown) => void = () => undefined;
let mockLoad: Promise<unknown>;

jest.mock('./createLogArchive', () => ({
  __esModule: true,
  // oxlint-disable-next-line unicorn/no-thenable
  then: (resolve: (module: unknown) => void, reject: () => void) =>
    mockLoad.then(resolve, reject),
}));

const ADDRESS = 'http://localhost/static/js/log-archive.2fd8034bef.chunk.js';
const scripts = () => [...document.querySelectorAll('script')];
const addScript = (src: string) => {
  const script = document.createElement('script');
  script.src = src;
  script.integrity = 'sha384-a';
  script.crossOrigin = 'anonymous';
  document.head.append(script);
  return script;
};

describe('loadLogArchive', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    mockLoad = new Promise((resolve) => {
      mockEndLoad = resolve;
    });
  });

  it('only imports when no request hangs', async () => {
    const other = addScript('http://localhost/static/js/other.1.chunk.js');
    const loading = loadLogArchive();
    expect(scripts()).toEqual([other]);
    mockEndLoad({ createLogArchive: 'archive' });
    await expect(loading).resolves.toEqual({ createLogArchive: 'archive' });
  });

  it('requests the code from a new address when a request hangs', async () => {
    addScript(`${ADDRESS}?cache-bust=true&retry-attempt=1`);
    const loading = loadLogArchive();
    const [script, ...others] = scripts();
    expect(others).toHaveLength(0);
    expect(script.src).toMatch(
      /log-archive\.2fd8034bef\.chunk\.js\?again=\d+$/,
    );
    expect(script.integrity).toBe('sha384-a');
    expect(script.crossOrigin).toBe('anonymous');

    mockEndLoad({ createLogArchive: 'archive' });
    await expect(loading).resolves.toEqual({ createLogArchive: 'archive' });
    expect(scripts()).toHaveLength(0);
  });

  it('fails with the new request and can request it once more', async () => {
    addScript(ADDRESS);
    const loading = loadLogArchive();
    const [script] = scripts();
    script.dispatchEvent(new Event('error'));
    await expect(loading).rejects.toMatchObject({
      name: 'LogArchiveLoadError',
    });

    const again = loadLogArchive();
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0]).not.toBe(script);
    mockEndLoad({ createLogArchive: 'archive' });
    await expect(again).resolves.toEqual({ createLogArchive: 'archive' });
  });
});
