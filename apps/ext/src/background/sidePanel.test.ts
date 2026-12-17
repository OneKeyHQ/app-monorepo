import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';

import { setupSidePanelPortInBg } from './sidePanel';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { servicePromise: { rejectCallback: jest.fn() } },
}));

jest.mock('@onekeyhq/shared/src/keylessWallet/keylessWebBridge', () => ({
  __esModule: true,
  default: { clearPendingWebTabStorage: jest.fn(async () => {}) },
}));

jest.mock('@onekeyhq/shared/src/utils/extUtils', () => ({
  __esModule: true,
  default: { resetSidePanelPath: jest.fn(async () => {}) },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { SidePanel_BgToUI: 'SidePanel_BgToUI' },
  appEventBus: { on: jest.fn() },
}));

const addConnectListener = jest.fn<
  void,
  [(port: chrome.runtime.Port) => void]
>();
const rejectCallback = jest.spyOn(
  backgroundApiProxy.servicePromise,
  'rejectCallback',
);
const originalChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');

function connectPanel() {
  const onMessage = { addListener: jest.fn() };
  const onDisconnect = { addListener: jest.fn() };
  const port = { name: 'ONEKEY_SIDE_PANEL', onMessage, onDisconnect };
  addConnectListener.mock.calls[0][0](port as unknown as chrome.runtime.Port);
  const sendMessage = onMessage.addListener.mock.calls[0][0] as (message: {
    type: string;
    payload: { rejectId: string; errorMessage?: string };
  }) => void;
  const disconnect = onDisconnect.addListener.mock.calls[0][0] as () => void;
  sendMessage({ type: 'dappRejectId', payload: { rejectId: 'pending' } });
  return { sendMessage, disconnect };
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        onConnect: { addListener: addConnectListener },
        onMessage: { addListener: jest.fn() },
      },
    },
  });
  setupSidePanelPortInBg();
});

afterEach(() => {
  if (originalChrome) {
    Object.defineProperty(globalThis, 'chrome', originalChrome);
  } else {
    Reflect.deleteProperty(globalThis, 'chrome');
  }
});

it('rejects a pending approval as a user cancellation when the panel disconnects', () => {
  const { disconnect } = connectPanel();
  disconnect();
  expect(rejectCallback).toHaveBeenCalledWith({
    id: 'pending',
    error: expect.objectContaining({ code: 4001 }),
  });
});

it('preserves a mount failure and does not reject it again on disconnect', () => {
  const { sendMessage, disconnect } = connectPanel();
  sendMessage({
    type: 'rejectDappRequest',
    payload: { rejectId: 'pending', errorMessage: 'Modal failed to mount' },
  });
  disconnect();
  expect(rejectCallback).toHaveBeenCalledTimes(1);
  expect(rejectCallback).toHaveBeenCalledWith({
    id: 'pending',
    error: new Error('Modal failed to mount'),
  });
});
