import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { CoreSDKLoader } from '@onekeyhq/shared/src/hardware/coreSdkLoader';

import serviceHardwareUtils from './serviceHardwareUtils';

describe('serviceHardwareUtils', () => {
  it('reports scalar BLE transfer results without forwarding packets or identifiers', () => {
    const result = serviceHardwareUtils.parseBleFileWriteLogPayload([
      '[ReactNativeBleTransport] FileWrite perf',
      JSON.stringify({
        platform: 'ios',
        mode: 'native-frame',
        ok: false,
        frames: 2,
        packets: 4,
        frameBytes: 100,
        elapsedMs: 50,
        writeMs: { total: 10 },
        readWaitMs: { total: 40 },
        serialNo: 'private',
        packet: 'secret',
      }),
    ]);
    expect(result).toMatchObject({
      status: 'failed',
      bytes: 100,
      durationMs: 50,
      effectiveTransferRateBytesPerSecond: 2000,
      writeDurationMs: 10,
    });
    expect(result).not.toHaveProperty('serialNo');
    expect(result).not.toHaveProperty('packet');
  });

  it.each([-1, '100', null, 0.5])(
    'rejects malformed BLE byte counters (%s)',
    (frameBytes) => {
      expect(
        serviceHardwareUtils.parseBleFileWriteLogPayload([
          '[ReactNativeBleTransport] FileWrite perf',
          JSON.stringify({
            platform: 'android',
            mode: 'per-packet',
            ok: true,
            frames: 0,
            packets: 0,
            frameBytes,
            elapsedMs: 0,
          }),
        ]),
      ).toBeUndefined();
    },
  );

  describe('lines of the SDK', () => {
    const line = (label: string, ...objects: unknown[]) =>
      serviceHardwareUtils.buildSdkLogMessage([
        '@onekey/hd-core',
        label,
        ...objects.map((item) => JSON.stringify(item)),
      ]);
    const call = (id: string, method: string, params: object) => ({
      event: 'UI_EVENT',
      type: 'iframe-call',
      id,
      payload: { method, ...params },
    });
    const reply = (id: string, success: boolean, payload: object) => ({
      event: 'RESPONSE_EVENT',
      type: 'RESPONSE_EVENT',
      id,
      success,
      payload,
    });
    const sizeOf = (item: object) => JSON.stringify(item).length;

    it('names a call and gives its size and its result', () => {
      const request = call('5', 'nostrEncryptMessage', {
        connectId: 'CALL-ID',
        plaintext: 'CALL-TEXT',
        type: 'CALL-TYPE',
      });
      const result = reply('5', true, { msg: 'CALL-REPLY', code: 'CALL-CODE' });
      const failure = reply('6', false, { error: 'CALL-ERROR', code: 802 });

      expect(line('[1][CALL_API]', request)).toBe(
        `@onekey/hd-core [1][CALL_API] {"id":"5","type":"iframe-call","method":"nostrEncryptMessage","size":${sizeOf(request)}}`,
      );
      expect(line('[2][CALL_API_RESPONSE]', result)).toBe(
        `@onekey/hd-core [2][CALL_API_RESPONSE] {"id":"5","type":"RESPONSE_EVENT","success":true,"size":${sizeOf(result)}}`,
      );
      expect(line('[3][CALL_API_RESPONSE]', failure)).toBe(
        `@onekey/hd-core [3][CALL_API_RESPONSE] {"id":"6","type":"RESPONSE_EVENT","success":false,"errorCode":802,"size":${sizeOf(failure)}}`,
      );
    });

    it('keeps the code of an error and leaves out its text', () => {
      const error = {
        errorCode: 802,
        message: 'CALL-ERROR',
        params: { text: 'CALL-TEXT' },
        name: 'CALL-ERROR NAME',
      };
      expect(line('Call API - Run Error: ', error)).toBe(
        `@onekey/hd-core Call API - Run Error:  {"errorCode":802,"size":${sizeOf(error)}}`,
      );
      expect(
        line(
          '[RequestContext] [completeRequestContext] Error: [req:5] method=evmSignTransaction duration=9ms status=error error=CALL-ERROR error=CALL-TEXT\nCALL-TEXT',
        ),
      ).toBe(
        '@onekey/hd-core [RequestContext] [completeRequestContext] Error: [req:5] method=evmSignTransaction duration=9ms status=error',
      );
    });

    it('describes every other object by its size', () => {
      const task = {
        id: '5',
        method: { payload: { method: 'evmSignMessage', message: 'CALL-TEXT' } },
      };
      const callback = {
        type: 'iframe-callback',
        payload: [{ payload: { address: 'CALL-ADDRESS' } }],
      };
      expect(line('Cancel Api connect task: ', task)).toBe(
        `@onekey/hd-core Cancel Api connect task:  {"id":"5","size":${sizeOf(task)}}`,
      );
      expect(line('callback message: ', callback)).toBe(
        `@onekey/hd-core callback message:  {"type":"iframe-callback","size":${sizeOf(callback)}}`,
      );
      expect(line('requests: ', ['CALL-TEXT'])).toBe(
        '@onekey/hd-core requests:  {"size":13}',
      );
      expect(
        line('[1][CALL_API] [btcSignMessage]', {
          method: 'btcSignMessage',
          payload: '[REDACTED]',
        }),
      ).toBe(
        '@onekey/hd-core [1][CALL_API] [btcSignMessage] {"method":"btcSignMessage"}',
      );
    });

    it('describes a call that the installed SDK runs and prints', async () => {
      const sdk = await CoreSDKLoader();
      const printed: unknown[][] = [];
      sdk.setLoggerPostMessage(({ payload }) => {
        printed.push(payload as unknown[]);
      });
      await new sdk.Core().handleMessage({
        id: '5',
        event: sdk.IFRAME.CALL,
        type: sdk.IFRAME.CALL,
        payload: {
          method: 'evmSignMessage',
          path: 'CALL-PATH',
          messageHex: 'CALL-TEXT',
        },
      });
      const lines = printed.map((payload) =>
        serviceHardwareUtils
          .buildSdkLogMessage(payload)
          .replace(/SDK-\d+-\d+|\[\d+\]|\d+ms|(?<="size":)\d+/g, '*'),
      );

      expect(printed.join('\n')).toMatch(/CALL-PATH.*CALL-TEXT/);
      expect(printed.join('\n')).toContain('Parameter [messageHex]');
      expect(lines.join('\n')).not.toMatch(/CALL-(PATH|TEXT)|messageHex/);
      expect(lines.filter((item) => /CALL_API|Error/.test(item))).toEqual([
        '@onekey/hd-core *[CALL_API] {"id":"5","type":"iframe-call","method":"evmSignMessage","size":*}',
        '@onekey/hd-core [RequestContext] [completeRequestContext] Error: [req:5] sdk=* method=evmSignMessage duration=* status=error',
        '@onekey/hd-core *[CALL_API_RESPONSE] {"id":"5","type":"RESPONSE_EVENT","success":false,"errorCode":405,"size":*}',
      ]);
    });

    it('keeps what is about the device', () => {
      const request = call('7', 'getFeatures', { connectId: 'DEVICE' });
      const result = reply('7', true, { major_version: 4, label: 'My wallet' });
      const context =
        '[RequestContext] [completeRequestContext] Error: [req:7] method=getFeatures status=error error=Device not found';

      expect(line('[1][CALL_API]', request)).toBe(
        `@onekey/hd-core [1][CALL_API] ${JSON.stringify(request)}`,
      );
      expect(line('[2][CALL_API_RESPONSE]', result)).toBe(
        `@onekey/hd-core [2][CALL_API_RESPONSE] ${JSON.stringify(result)}`,
      );
      expect(line(context)).toBe(`@onekey/hd-core ${context}`);
      expect(
        serviceHardwareUtils.buildSdkLogMessage([
          '@onekey/hd-ble-transport',
          'scan',
          '{"found":2}',
          undefined,
        ]),
      ).toBe('@onekey/hd-ble-transport scan {"found":2} ');
    });

    it('takes a reply for the last call with its number', () => {
      line('[1][CALL_API]', call('8', 'getFeatures', {}));
      line('[2][CALL_API]', call('8', 'evmSignMessage', {}));
      const result = reply('8', true, { signature: 'CALL-REPLY' });
      expect(line('[3][CALL_API_RESPONSE]', result)).not.toContain('CALL-');
      line('[4][CALL_API]', {
        type: 'iframe-call',
        payload: { method: 'searchDevices' },
      });
      expect(line('Run Error: ', { message: 'CALL-ERROR' })).not.toContain(
        'CALL-ERROR',
      );
    });
  });

  it('keeps identifier suffixes for logs', () => {
    expect(serviceHardwareUtils.maskLogIdentifier('PR1234567890')).toBe(
      '***7890',
    );
    expect(serviceHardwareUtils.maskLogIdentifier(undefined)).toBeUndefined();
  });

  it('deduplicates MTU telemetry by connection rather than matching MTU values', () => {
    const reportedSignatures = new Set<string>();
    const parse = (connectionId: number) =>
      serviceHardwareUtils.parseBleMtuReadyLogPayload([
        '[ReactNativeBleTransport] BLE MTU ready',
        JSON.stringify({
          platform: 'android',
          requested: 512,
          actual: 23,
          connectionId,
        }),
      ]);
    const first = parse(1);
    const second = parse(2);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) {
      throw new OneKeyLocalError('Expected MTU telemetry');
    }
    expect(
      serviceHardwareUtils.shouldReportBleMtuReadyTelemetry(
        reportedSignatures,
        first,
      ),
    ).toBe(true);
    expect(
      serviceHardwareUtils.shouldReportBleMtuReadyTelemetry(
        reportedSignatures,
        first,
      ),
    ).toBe(false);
    expect(
      serviceHardwareUtils.shouldReportBleMtuReadyTelemetry(
        reportedSignatures,
        second,
      ),
    ).toBe(true);
  });

  it.each([undefined, 'device-address', -1, 0, 1.5])(
    'does not deduplicate unrelated connections with an invalid token %s',
    (connectionId) => {
      const telemetry = serviceHardwareUtils.parseBleMtuReadyLogPayload([
        '[ReactNativeBleTransport] BLE MTU ready',
        JSON.stringify({
          platform: 'ios',
          requested: 512,
          actual: 247,
          connectionId,
        }),
      ]);
      expect(telemetry).toBeDefined();
      if (!telemetry) {
        throw new OneKeyLocalError('Expected MTU telemetry');
      }
      const reportedSignatures = new Set<string>();
      expect(
        serviceHardwareUtils.shouldReportBleMtuReadyTelemetry(
          reportedSignatures,
          telemetry,
        ),
      ).toBe(true);
      expect(
        serviceHardwareUtils.shouldReportBleMtuReadyTelemetry(
          reportedSignatures,
          telemetry,
        ),
      ).toBe(true);
      expect(reportedSignatures.size).toBe(0);
    },
  );
});
