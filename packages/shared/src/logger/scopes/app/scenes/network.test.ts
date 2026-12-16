import { INVOICE } from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';

import { NetworkScene } from './network';

describe('NetworkScene Lightning decode log redaction', () => {
  it('emits only endpoint template and status for Lightning invoice decoding', () => {
    const scene = new NetworkScene();
    const decodePath = `https://api.example/lightning/v1/invoices/decode/${INVOICE}?foo=bar`;

    const startLog = scene.start('axios', 'get', decodePath, 'req-123');
    const endLog = scene.end({
      requestType: 'axios',
      method: 'get',
      path: decodePath,
      statusCode: 200,
      requestId: 'req-123',
      responseCode: 0,
      responseErrorMessage: INVOICE,
    });
    const errorLog = scene.error({
      requestType: 'axios',
      method: 'get',
      path: decodePath,
      statusCode: 400,
      requestId: 'req-123',
      responseCode: 100,
      errorMessage: `failed for ${INVOICE}`,
    });

    expect(startLog).toEqual([
      'axios:get:https://api.example/lightning/v1/invoices/decode/:invoice',
    ]);
    expect(endLog).toEqual([
      'axios:get:https://api.example/lightning/v1/invoices/decode/:invoice:200',
    ]);
    expect(errorLog).toEqual([
      'axios:get:https://api.example/lightning/v1/invoices/decode/:invoice:400',
    ]);
    for (const entry of [startLog, endLog, errorLog]) {
      const text = JSON.stringify(entry);
      expect(text).not.toContain(INVOICE);
      expect(text).not.toContain('req-123');
    }
  });

  it('preserves standard logging for unrelated endpoints', () => {
    const scene = new NetworkScene();
    expect(scene.start('axios', 'get', '/v1/market/prices', 'req-456')).toEqual(
      ['axios:get:/v1/market/prices, requestId: req-456'],
    );
  });
});
