import assert from 'assert/strict';
import fs from 'fs';
import vm from 'vm';

test('upstream hardware SDK redacts Authenticator TOTP import/export credentials and account labels from logs', () => {
  const coreBundle = fs.readFileSync(
    require.resolve('@onekeyfe/hd-core'),
    'utf8',
  );
  const section = (start: string, end: string) => {
    const first = coreBundle.indexOf(start);
    const last = coreBundle.indexOf(end, first);
    assert.ok(first >= 0 && last > first, `SDK section: ${start}`);
    return coreBundle.slice(first, last);
  };
  const emitted: unknown[] = [];
  const context = vm.createContext({
    captured: '',
    importLabel: '',
    exportLabel: '',
    UI_REQUEST: {},
    UI_RESPONSE: {},
    LOG: { OUTPUT: 'output' },
    createLogMessage: (type: string, payload: unknown) => ({ type, payload }),
    emit: (message: unknown) => emitted.push(message),
  });

  vm.runInContext(
    `${section('const LogBlockEvent =', 'const HD_HARDENED =')}
     ${section('const MAX_ENTRIES = 500;', 'exports.LoggerNames = void 0;')}
     setLoggerPostMessage(emit);
     const logger = initLog('test-totp', false);
     const importReq = {
       payload: {
         method: 'deviceTotpImport',
         accounts: [
           { issuer: 'PrivateSSO', account: 'alice@private.example', secret: 'deadbeef001122334455' },
         ],
       },
     };
     const exportReq = { payload: { method: 'deviceTotpExport' } };
     const importLabel = getLogBlockLabel(importReq);
     const exportLabel = getLogBlockLabel(exportReq);
     logger.log(getSafeLogPayload(importReq, importLabel));
     logger.log(getSafeLogTask({ id: 1, method: { payload: importReq.payload } }));
     logger.log(
       getSafeLogPayload(
         {
           success: true,
           payload: {
             total: 1,
             accounts: [
               { issuer: 'PrivateSSO', account: 'alice@private.example', secretHex: 'cafebabe998877665544' },
             ],
           },
         },
         exportLabel,
       ),
     );
     logger.log(
       getSafeLogPayload(
         {
           success: false,
           payload: {
             error: 'secret=cafebabe998877665544 alice@private.example',
           },
         },
         exportLabel,
       ),
     );
     globalThis.captured = JSON.stringify(getLog());
     globalThis.importLabel = importLabel;
     globalThis.exportLabel = exportLabel;`,
    context,
  );

  assert.equal(context.importLabel, 'deviceTotpImport');
  assert.equal(context.exportLabel, 'deviceTotpExport');
  for (const output of [context.captured, JSON.stringify(emitted)]) {
    assert.match(output, /REDACTED/u);
    assert.doesNotMatch(
      output,
      /deadbeef001122334455|cafebabe998877665544|PrivateSSO|alice@private\.example/u,
    );
  }

  // Also verify @onekeyfe/hd-transport blocks and fully redacts TotpImport, TotpExport, and TotpExportResult.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const hdTransport = require('@onekeyfe/hd-transport') as {
    LogBlockCommand: Set<string>;
    getSafeTransportLogPayload: (
      value: unknown,
      messageName?: string,
    ) => unknown;
    createTransportCallLog: (
      name: string,
      protocol: string,
      data: Record<string, unknown>,
    ) => { request: unknown };
  };
  for (const cmd of ['TotpImport', 'TotpExport', 'TotpExportResult']) {
    assert.equal(hdTransport.LogBlockCommand.has(cmd), true);
    const sensitivePayload = {
      batch_id: 1,
      records: [
        {
          secret: 'deadbeef001122334455',
          issuer: 'PrivateSSO',
          account: 'alice@private.example',
        },
      ],
    };
    assert.equal(
      hdTransport.getSafeTransportLogPayload(sensitivePayload, cmd),
      '[REDACTED]',
    );
    assert.equal(
      hdTransport.createTransportCallLog(cmd, 'V2', sensitivePayload).request,
      '[REDACTED]',
    );
  }
});
