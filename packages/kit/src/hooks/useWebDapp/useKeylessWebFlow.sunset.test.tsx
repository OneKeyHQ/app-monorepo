/** @jest-environment jsdom */

import { render } from '@testing-library/react';

import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { KEYLESS_WEB_CONNECT_ALERT_MESSAGE_TYPE } from '@onekeyhq/shared/src/keylessWallet/keylessWebTypes';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { KeylessWebAutoConnectHashCleanupContainer } from '../../provider/Container/KeylessWebAutoConnectHashCleanupContainer';
import { KeylessWebConnectAlertContainer } from '../../provider/Container/KeylessWebConnectAlertContainer';

import keylessWebPendingLoginCache from './keylessWebPendingLoginCache';

let mockPhase = EKeylessSunsetPhase.Active;
const mockConnect = jest.fn(async () => true);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ keylessSunsetConfig: { phase: mockPhase } }],
  useDevSettingsPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/keylessWallet/keylessWebBridge', () => ({}));
jest.mock('../useRouteIsFocused', () => ({ useRouteIsFocused: () => true }));
jest.mock('./useOneKeyWalletDetection', () => ({
  useOneKeyWalletDetection: () => ({
    isOneKeyInstalled: true,
    getOneKeyConnectionInfo: () => ({}),
  }),
}));
jest.mock('./useConnectExternalWallet', () => ({
  useConnectExternalWallet: () => ({
    connectToWalletForKeylessSilently: mockConnect,
  }),
}));

function WebConnection() {
  return (
    <>
      <KeylessWebAutoConnectHashCleanupContainer />
      <KeylessWebConnectAlertContainer />
    </>
  );
}

const provider = EOAuthSocialLoginProvider.Google;
function startPendingLogin() {
  keylessWebPendingLoginCache.createKeylessPendingLogin({
    provider,
    nonce: 'pending',
  });
  globalThis.history.replaceState(
    null,
    '',
    '/?lang=en#/swap?keep=1&connect_keyless_provider=google&nonce=pending',
  );
}

const previousWebMode = platformEnv.isWebDappMode;
beforeAll(() => {
  // Restore jsdom's event handling hidden by jest-setup.js.
  delete (globalThis as { addEventListener?: unknown }).addEventListener;
});

beforeEach(() => {
  platformEnv.isWebDappMode = true;
  mockPhase = EKeylessSunsetPhase.Active;
  mockConnect.mockClear();
});

afterEach(() => {
  platformEnv.isWebDappMode = previousWebMode;
  keylessWebPendingLoginCache.clearKeylessPendingLogin();
});

function sendAlert() {
  globalThis.dispatchEvent(
    new MessageEvent('message', {
      data: {
        type: KEYLESS_WEB_CONNECT_ALERT_MESSAGE_TYPE,
        message: 'connect',
        provider,
      },
    }),
  );
}

it.each([EKeylessSunsetPhase.RecoveryOnly, EKeylessSunsetPhase.Retired])(
  'cleans pending state and removes the live connection listener in %s',
  (phase) => {
    const view = render(<WebConnection />);
    startPendingLogin();
    mockPhase = phase;
    view.rerender(<WebConnection />);
    sendAlert();
    expect(mockConnect).not.toHaveBeenCalled();
    expect(
      keylessWebPendingLoginCache.readKeylessPendingLogin(),
    ).toBeUndefined();
    expect(globalThis.location.hash).toBe('#/swap?keep=1');
    expect(globalThis.location.search).toBe('?lang=en');
    mockPhase = EKeylessSunsetPhase.Active;
    view.rerender(<WebConnection />);
    sendAlert();
    expect(mockConnect).toHaveBeenCalledTimes(1);
  },
);

it('cleans a pending URL even when the app starts retired', () => {
  mockPhase = EKeylessSunsetPhase.Retired;
  startPendingLogin();
  render(<WebConnection />);
  expect(globalThis.location.hash).toBe('#/swap?keep=1');
  expect(keylessWebPendingLoginCache.readKeylessPendingLogin()).toBeUndefined();
  sendAlert();
  expect(mockConnect).not.toHaveBeenCalled();
});

it('forwards a nonce-only alert without inventing a provider', () => {
  render(<WebConnection />);
  globalThis.dispatchEvent(
    new MessageEvent('message', {
      data: {
        type: KEYLESS_WEB_CONNECT_ALERT_MESSAGE_TYPE,
        message: 'connect',
        nonce: 'no-provider',
      },
    }),
  );
  expect(mockConnect).toHaveBeenCalledWith({}, { nonce: 'no-provider' });
});

it('leaves the URL alone outside Web DApp mode', () => {
  platformEnv.isWebDappMode = false;
  mockPhase = EKeylessSunsetPhase.Retired;
  startPendingLogin();
  const previousHash = globalThis.location.hash;
  render(<WebConnection />);
  expect(globalThis.location.hash).toBe(previousHash);
  expect(keylessWebPendingLoginCache.readKeylessPendingLogin()).toBeDefined();
});
