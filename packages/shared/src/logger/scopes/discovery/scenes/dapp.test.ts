import { DappScene } from './dapp';

describe('dApp diagnostics', () => {
  it.each(['dappRequest', 'dappRequestNotSupport', 'dappOpenModal'] as const)(
    'limits %s to known metadata',
    (event) => {
      const scene = new DappScene();
      const log = jest
        .spyOn(scene, '_emitLog')
        .mockImplementation(() => undefined);
      const params = {
        request: {
          origin: 'https://private.example',
          data: { method: 'eth_signTypedData_v4', params: ['private request'] },
        },
        screens: ['SignatureConfirmModal'],
        params: { unsignedMessage: 'private request' },
      };
      scene[event](params);
      expect(log.mock.calls[0][1]).toEqual([
        { method: 'eth_signTypedData_v4' },
      ]);
      params.request.data.method = 'private request';
      scene[event](params);
      expect(log.mock.calls[1][1]).toEqual([{ method: 'other' }]);
    },
  );
});
