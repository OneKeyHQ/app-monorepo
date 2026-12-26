/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';

import { SiteFollows } from './SiteFollows';

import type { IMoved } from './moveSite';

const mockToast = jest.fn();
const mockMove = jest.fn();
const mockConnected = jest.fn();
let mockKept = true;
const walletOn = (id: string) => ({
  id,
  name: `Account ${id}`,
  walletName: 'Wallet 1',
});
let mockWallet = walletOn('#1');

jest.mock('@onekeyhq/components', () => ({
  Toast: { message: (...args: unknown[]) => mockToast(...args) as unknown },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDApp: {
      findInjectedAccountByOrigin: () => mockConnected() as unknown,
    },
    serviceNetwork: {
      getNetworkSafe: () => Promise.resolve({ name: 'Ethereum' }),
    },
  },
}));
jest.mock('./moveSite', () => ({
  moveSite: (...args: unknown[]) => mockMove(...args) as unknown,
}));
jest.mock('./relation', () => ({
  isWallets: (one: { id: string }, wallet: { id: string }) =>
    one.id === wallet.id,
  nameOf: (one: { id: string }) => Promise.resolve(`Account ${one.id}`),
  useKeptTogether: () => mockKept,
  useWalletAccount: () => mockWallet,
}));

const SITE = { origin: 'https://lido.fi', host: 'lido.fi' };
const flush = (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));
const movedTo = () =>
  (mockMove.mock.calls as [string, { id: string }][]).map(([, { id }]) => id);

describe('SiteFollows', () => {
  let site = '#1';
  const open = async () => {
    const view = render(<SiteFollows {...SITE} />);
    await flush(1000);
    return {
      pick: (id: string) => {
        mockWallet = walletOn(id);
        view.rerender(<SiteFollows {...SITE} />);
      },
    };
  };
  beforeEach(() => {
    jest.useFakeTimers();
    site = '#1';
    mockKept = true;
    mockWallet = walletOn('#1');
    mockToast.mockReset();
    mockConnected
      .mockReset()
      .mockImplementation(() => Promise.resolve([{ id: site }]));
    mockMove
      .mockReset()
      .mockImplementation((_: string, { id }: { id: string }) => {
        site = id;
        return Promise.resolve<IMoved>('moved');
      });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('takes the site along with the account picked in the wallet', async () => {
    const { pick } = await open();
    expect(mockMove).not.toHaveBeenCalled();
    pick('#2');
    await flush();
    expect(movedTo()).toEqual(['#2']);
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('lines up a site that is opened while the two are apart, without a word', async () => {
    site = '#9';
    mockMove.mockResolvedValue('no-address');
    await open();
    expect(movedTo()).toEqual(['#1']);
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('leaves sites alone while each is on its own', async () => {
    mockKept = false;
    const { pick } = await open();
    pick('#2');
    await flush(1000);
    expect(mockMove).not.toHaveBeenCalled();
  });

  it('leaves a site alone that is connected on several chains, or not at all', async () => {
    const { pick } = await open();
    mockConnected.mockResolvedValue([{ id: '#1' }, { id: '#5' }]);
    pick('#2');
    await flush();
    mockConnected.mockResolvedValue(null);
    pick('#3');
    await flush();
    expect(mockMove).not.toHaveBeenCalled();
  });

  it.each([
    ['no-address', 'Account #2 has no Ethereum address.'],
    ['not-backed-up', 'Wallet 1 is not backed up yet.'],
  ])('says why the site stays: %s', async (why, message) => {
    const { pick } = await open();
    mockMove.mockResolvedValue(why);
    pick('#2');
    await flush();
    expect(mockToast).toHaveBeenCalledWith({
      title: 'lido.fi is still on Account #1',
      message,
    });
  });

  it('ends on the last of two accounts picked in a row', async () => {
    const { pick } = await open();
    let finish: (() => void) | undefined;
    mockMove.mockImplementationOnce(
      () =>
        new Promise<IMoved>((resolve) => {
          finish = () => {
            site = '#2';
            resolve('moved');
          };
        }),
    );
    pick('#2');
    await flush();
    pick('#3');
    await flush();
    // The second waits for the first, which could otherwise be written last.
    expect(movedTo()).toEqual(['#2']);
    finish?.();
    await flush();
    expect(movedTo()).toEqual(['#2', '#3']);
    expect(site).toBe('#3');
  });

  it('still follows after a move that failed', async () => {
    const { pick } = await open();
    mockMove.mockRejectedValueOnce(new Error('failed'));
    pick('#2');
    await flush();
    pick('#3');
    await flush();
    expect(site).toBe('#3');
  });
});
