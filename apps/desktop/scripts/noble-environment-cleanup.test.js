const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const { transformSync } = require('@swc/core');

// Worker exit runs Node environment cleanup, unlike main-process process.exit().
// Keep the native binding real: this catches the macOS ThreadSafeFunction deadlock.
const describeMac = process.platform === 'darwin' ? describe : describe.skip;

function transpileProductionModule(relativePath) {
  const file = path.resolve(__dirname, relativePath);
  return transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file,
    jsc: {
      parser: { syntax: 'typescript' },
      target: 'es2022',
    },
    module: { type: 'commonjs' },
  }).code;
}

test.each([
  ['handleTryAgain', false, []],
  ['handleTryAgain', true, ['Please reopen the app']],
  ['handleAutoRepair', false, ['Repair Complete']],
  ['handleAutoRepair', true, ['Repair Complete', 'Please reopen the app']],
])(
  '%s displays the restart hint only for MAS (%s)',
  async (action, isMas, prompts) => {
    const html = fs.readFileSync(
      path.join(__dirname, '../app/recovery.html'),
      'utf8',
    );
    const script = html.split('<script>')[1].split('</script>')[0];
    const elements = new Map();
    const getElementById = (id) => {
      if (!elements.has(id)) elements.set(id, { style: {} });
      return elements.get(id);
    };
    const desktopApi = {
      recoveryAutoRepair: jest.fn().mockResolvedValue({}),
      recoveryTryAgain: jest
        .fn()
        .mockResolvedValue(isMas ? { needsManualRestart: true } : {}),
    };
    const alert = jest.fn();
    const context = vm.createContext({
      document: { getElementById },
      navigator: { language: 'en' },
      window: { desktopApi },
      alert,
    });
    vm.runInContext(script, context);
    await context[action]();

    expect(desktopApi.recoveryTryAgain).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls.flat()).toEqual(prompts);
    expect(getElementById('tryAgainBtn').disabled).toBe(!isMas);
  },
);

describeMac('Noble SDK process cleanup', () => {
  test.each([
    { restart: 'bundle update', ble: 'active' },
    { restart: 'recovery', ble: 'active' },
    { restart: 'recovery', ble: 'unused' },
    { restart: 'recovery', ble: 'timed out' },
  ])(
    '$restart waits for $ble BLE cleanup through Electron before-quit',
    ({ restart, ble }) => {
      const productionSources = {
        'appQuitHandlers.cjs': transpileProductionModule(
          '../app/libs/appQuitHandlers.ts',
        ),
        'bootFailRecovery.js': transpileProductionModule(
          '../app/libs/bootFailRecovery.ts',
        ),
        'bundleUpdateRestart.js': transpileProductionModule(
          '../app/libs/bundleUpdateRestart.ts',
        ),
        'recoveryRestart.js': transpileProductionModule(
          '../app/libs/recoveryRestart.ts',
        ),
      };
      // Run the production restart method and quit handler in a real Electron process.
      // Stub relaunch to avoid spawning another app, and delay BLE disposal to test ordering.
      const source = `
      const path = require('path');
      const { app, BrowserWindow } = require('electron');
      const { createBeforeQuitHandler } = require('./appQuitHandlers.cjs');
      const { prepareRecoveryRetry, resetBootFailCountOnGracefulQuit } = require('./bootFailRecovery');
      const { restartAppForBundleUpdate } = require('./bundleUpdateRestart');
      const { createRecoveryRetryHandler } = require('./recoveryRestart');
      app.setPath('userData', path.join(__dirname, 'data'));
      const fromRecovery = ${JSON.stringify(restart === 'recovery')};
      const ble = ${JSON.stringify(ble)};
      const events = [];
      const logger = { info() {}, warn: () => events.push('dispose-timeout'), error() {} };
      const selectedOta = { appVersion: '6.7.0', bundleVersion: '2' };
      let count = 2;
      let initializationAttempts = 0;
      const store = {
        getBootAttempt: () => ({ ...selectedOta, buildNumber: '100', count }),
        getConsecutiveBootFailCount: () => count,
        resetConsecutiveBootFailCount: () => { count = 0; },
        getWindowInitializationAttempts: () => initializationAttempts,
        resetWindowInitializationAttempts: () => { initializationAttempts = 0; },
      };
      let bleQuitStarted = false, bleQuitReady = false;
      let recoveryWindow;
      const nobleBleInitialization = ble === 'timed out' ? new Promise(() => {}) : Promise.resolve();
      const trezorBleSupports = new Set();
      const disposeNobleBleSupport = (release) => new Promise(resolve => {
        events.push('dispose-start');
        setTimeout(() => {
          if (ble !== 'unused') release({ stop: () => events.push('native-stop') });
          events.push('dispose-done');
          resolve();
        }, 30);
      });
      app.relaunch = () => events.push('relaunch');
      app.on('before-quit', () => events.push('before-quit'));
      app.on('will-quit', () => {
        if (fromRecovery) events.push('boot-count:' + count);
        console.log('QUIT-EVENTS:' + JSON.stringify([...events, 'will-quit']));
      });
      app.on('before-quit', createBeforeQuitHandler({
        app,
        isMac: true,
        logger,
        getDesktopApiAppUpdate: () => ({ hasPreparedQuitInstall: () => false, installOnQuit: () => Promise.resolve() }),
        markAppQuitStarted: () => {},
        unregisterShortcuts: () => require('electron').globalShortcut.unregisterAll(),
        getBleQuitStarted: () => bleQuitStarted,
        setBleQuitStarted: (started) => { bleQuitStarted = started; },
        getBleQuitReady: () => bleQuitReady,
        setBleQuitReady: (ready) => { bleQuitReady = ready; },
        getNobleBleInitialization: () => nobleBleInitialization,
        getTrezorBleSupports: () => trezorBleSupports,
        disposeNobleBleSupport,
        getSafelyMainWindow: () => recoveryWindow,
        destroyTrayManager: () => {},
        resetBootFailCountOnGracefulQuit: () => resetBootFailCountOnGracefulQuit({
          store,
          mainRendererBootFailed: fromRecovery,
        }),
        clearSystemIdleInterval: () => {},
        disposeContextMenu: () => {},
      }));
      app.whenReady().then(async () => {
        app.dock?.hide();
        if (fromRecovery) {
          recoveryWindow = new BrowserWindow({ show: false });
          recoveryWindow.on('close', (event) => event.preventDefault());
          const event = { sender: recoveryWindow.webContents };
          const requestRetry = createRecoveryRetryHandler({
            app,
            platform: process.platform,
            isMas: false,
            isRecoverySender: (source) => source === event,
            prepareRetry: () => prepareRecoveryRetry(store, { reason: 'renderer-crash', selectedOta }),
          });
          requestRetry(event);
          requestRetry(event);
          return;
        }
        await restartAppForBundleUpdate({
          app,
          logger,
          getUpdateBundleData: () => undefined,
          getMainWindow: () => ({ destroy: () => events.push('renderer-destroy') }),
          getSoftRestartRenderer: () => globalThis.$desktopMainAppFunctions?.softRestartRenderer,
        });
      }).catch(error => { console.error(error); app.exit(1); });
    `;
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'onekey-ble-restart-'),
      );
      try {
        for (const [name, code] of Object.entries(productionSources)) {
          fs.writeFileSync(path.join(directory, name), code);
        }
        const script = path.join(directory, 'restart.cjs');
        fs.writeFileSync(script, source);
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        const result = spawnSync(
          require('electron'),
          [`--user-data-dir=${path.join(directory, 'data')}`, script],
          {
            encoding: 'utf8',
            env,
            timeout: 8000,
            killSignal: 'SIGKILL',
          },
        );
        expect({
          error: result.error?.message,
          signal: result.signal,
          status: result.status,
          stderr: result.status === 0 ? '' : result.stderr,
        }).toEqual({ error: undefined, signal: null, status: 0, stderr: '' });
        expect(result.stdout).toContain(
          `QUIT-EVENTS:${JSON.stringify([
            ...(restart === 'bundle update' ? ['renderer-destroy'] : []),
            'relaunch',
            'before-quit',
            'dispose-start',
            'dispose-done',
            ...(ble === 'timed out' ? ['dispose-timeout'] : []),
            ...(ble === 'unused' ? [] : ['native-stop']),
            'before-quit',
            ...(restart === 'recovery' ? ['boot-count:2'] : []),
            'will-quit',
          ])}`,
        );
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    },
    10_000,
  );

  test('native macOS quit completes when unused BLE cleanup resolves immediately', () => {
    const productionSource = transpileProductionModule(
      '../app/libs/appQuitHandlers.ts',
    );
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-native-quit-'),
    );
    try {
      fs.writeFileSync(
        path.join(directory, 'appQuitHandlers.cjs'),
        productionSource,
      );
      // Target only this test's PID. Calling app.quit() from JS does not reproduce
      // the microtask checkpoint inside Electron's native before-quit callback.
      const helperSource = path.join(directory, 'quit.swift');
      const helper = path.join(directory, 'quit');
      fs.writeFileSync(
        helperSource,
        `import AppKit
guard let pid = Int32(CommandLine.arguments[1]),
      let target = NSRunningApplication(processIdentifier: pid),
      target.terminate() else { exit(1) }
`,
      );
      const compile = spawnSync(
        'xcrun',
        ['swiftc', helperSource, '-o', helper],
        {
          encoding: 'utf8',
          timeout: 30_000,
        },
      );
      expect({
        error: compile.error?.message,
        status: compile.status,
        stderr: compile.status === 0 ? '' : compile.stderr,
      }).toEqual({ error: undefined, status: 0, stderr: '' });

      const source = `
        const { spawn } = require('child_process');
        const { app, BrowserWindow } = require('electron');
        const { createBeforeQuitHandler } = require('./appQuitHandlers.cjs');
        app.setPath('userData', ${JSON.stringify(path.join(directory, 'data'))});
        const events = [];
        const record = (event) => { events.push(event); console.log(event); };
        const logger = { info() {}, warn() {}, error() {} };
        let bleQuitStarted = false, bleQuitReady = false, mainWindow;
        let systemIdleInterval, disposeContextMenu;
        const nobleBleInitialization = Promise.resolve(), trezorBleSupports = new Set();
        const disposeNobleBleSupport = async () => { record('dispose-done'); };
        const getSafelyMainWindow = () => mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
        const destroyTrayManager = () => {};
        const unregisterShortcuts = () => require('electron').globalShortcut.unregisterAll();
        app.on('before-quit', () => record('before-quit'));
        app.on('window-all-closed', () => record('window-all-closed'));
        app.on('will-quit', () => record('will-quit'));
        app.on('quit', () => console.log('QUIT-EVENTS:' + JSON.stringify([...events, 'quit'])));
        app.on('before-quit', createBeforeQuitHandler({
          app,
          isMac: true,
          logger,
          getDesktopApiAppUpdate: () => ({ hasPreparedQuitInstall: () => false, installOnQuit: () => Promise.resolve() }),
          markAppQuitStarted: () => {},
          unregisterShortcuts,
          getBleQuitStarted: () => bleQuitStarted,
          setBleQuitStarted: (started) => { bleQuitStarted = started; },
          getBleQuitReady: () => bleQuitReady,
          setBleQuitReady: (ready) => { bleQuitReady = ready; },
          getNobleBleInitialization: () => nobleBleInitialization,
          getTrezorBleSupports: () => trezorBleSupports,
          disposeNobleBleSupport,
          getSafelyMainWindow,
          destroyTrayManager,
          resetBootFailCountOnGracefulQuit: () => {},
          clearSystemIdleInterval: () => {},
          disposeContextMenu: () => {},
        }));
        app.whenReady().then(async () => {
          app.dock.hide();
          mainWindow = new BrowserWindow({ show: false });
          await mainWindow.loadURL('data:text/html,<html>Native quit regression</html>');
          // Allow closing, but require a renderer round trip before the window disappears.
          await mainWindow.webContents.executeJavaScript('window.onbeforeunload = () => undefined; void 0');
          spawn(${JSON.stringify(helper)}, [String(process.pid)], { stdio: 'inherit' })
            .on('error', (error) => { console.error(error); app.exit(1); })
            .on('exit', (code) => { if (code !== 0) app.exit(1); });
        }).catch(error => { console.error(error); app.exit(1); });
      `;
      const script = path.join(directory, 'quit.cjs');
      fs.writeFileSync(script, source);
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const result = spawnSync(require('electron'), [script], {
        encoding: 'utf8',
        env,
        timeout: 8000,
        killSignal: 'SIGKILL',
      });
      expect({
        error: result.error?.message,
        signal: result.signal,
        status: result.status,
        stdout: result.status === 0 ? '' : result.stdout,
        stderr: result.status === 0 ? '' : result.stderr,
      }).toEqual({
        error: undefined,
        signal: null,
        status: 0,
        stdout: '',
        stderr: '',
      });
      expect(result.stdout).toContain(
        `QUIT-EVENTS:${JSON.stringify([
          'before-quit',
          'dispose-done',
          'before-quit',
          'will-quit',
          'quit',
        ])}`,
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }, 45_000);

  test.each([
    'unused',
    'initialized',
    'scanning',
    'shared-instance',
    'multiple-instances',
    'soft-restart',
  ])(
    'releases native before Node teardown: %s',
    (scenario) => {
      const workerData = {
        scenario,
        noblePath: require.resolve('@stoprocent/noble'),
        oneKeyPath: require.resolve('@onekeyfe/hd-transport-electron'),
        thirdPartyBlePath: require.resolve('@onekeyfe/hwk-desktop-noble-ble'),
        sharedPath: require.resolve('@onekeyfe/hd-shared'),
      };
      const workerSource = `
        const { parentPort, workerData } = require('worker_threads');
        const { EventEmitter } = require('events');
        const Module = require('module');
        const handlers = new Map();
        const ipcMain = {
          handle: (channel, listener) => handlers.set(channel, listener),
          removeHandler: channel => handlers.delete(channel),
        };
        const originalLoad = Module._load;
        Module._load = function(id, ...args) {
          if (id === 'electron') return { ipcMain };
          if (id === 'electron-log') return { info() {}, debug() {}, warn() {}, error() {} };
          return originalLoad.call(this, id, ...args);
        };
        (async () => {
          const oneKey = require(workerData.oneKeyPath);
          const thirdPartyBle = require(workerData.thirdPartyBlePath);
          const { EOneKeyBleMessageKeys } = require(workerData.sharedPath);
          const window = new EventEmitter();
          window.send = () => {};
          await oneKey.initNobleBleSupport(window);
          const supports = [thirdPartyBle.initThirdPartyBleSupport(window, { ipcMain })];
          const operations = [];
          if (workerData.scenario !== 'unused') {
            const channel = workerData.scenario === 'scanning'
              ? EOneKeyBleMessageKeys.NOBLE_BLE_ENUMERATE
              : EOneKeyBleMessageKeys.BLE_AVAILABILITY_CHECK;
            operations.push(handlers.get(channel)({}));
            await new Promise(resolve => setImmediate(resolve));
          }
          if (workerData.scenario === 'shared-instance') {
            await supports[0].handler.checkAvailability();
          }
          if (workerData.scenario === 'multiple-instances') {
            const second = require(workerData.noblePath).withBindings('mac');
            const handler = new thirdPartyBle.NobleBleHandler({ nobleFactory: () => second });
            await handler.checkAvailability();
            supports.push(handler);
          }
          if (workerData.scenario === 'soft-restart') {
            await supports[0].handler.checkAvailability();
            window.emit('destroyed');
            await supports[0].dispose();
            await oneKey.initNobleBleSupport(window);
            supports.push(thirdPartyBle.initThirdPartyBleSupport(window, { ipcMain }));
            await supports[1].handler.checkAvailability();
          }
          const instances = new Set();
          await Promise.all([
            oneKey.disposeNobleBleSupport(instance => instances.add(instance)),
            ...supports.map(support => support.disposeForAppQuit(instance => instances.add(instance))),
          ]);
          await Promise.allSettled(operations);
          const expected = workerData.scenario === 'unused' ? 0
            : workerData.scenario === 'multiple-instances' ? 2 : 1;
          if (instances.size !== expected) throw new Error('Native ownership mismatch: ' + instances.size);
          for (const instance of instances) instance.stop();
          parentPort.postMessage('native-stopped');
          process.exit(0);
        })().catch(error => { console.error(error); process.exit(1); });
      `;
      const parentSource = `
        const { Worker } = require('worker_threads');
        const worker = new Worker(${JSON.stringify(workerSource)}, {
          eval: true, workerData: ${JSON.stringify(workerData)},
        });
        let stopped = false;
        worker.on('message', () => { stopped = true; });
        worker.on('exit', code => {
          if (!stopped || code !== 0) process.exit(1);
          console.log('native-cleanup-complete');
        });
      `;
      const result = spawnSync(require('electron'), ['-e', parentSource], {
        encoding: 'utf8',
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        timeout: 8000,
        killSignal: 'SIGKILL',
      });
      expect({
        error: result.error?.message,
        signal: result.signal,
        status: result.status,
        stderr: result.status === 0 ? '' : result.stderr,
      }).toEqual({ error: undefined, signal: null, status: 0, stderr: '' });
      expect(result.stdout).toContain('native-cleanup-complete');
    },
    10_000,
  );
});
