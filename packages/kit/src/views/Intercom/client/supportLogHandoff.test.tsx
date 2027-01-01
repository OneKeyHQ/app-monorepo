/** @jest-environment jsdom */

import { askForLogsInTab, listenForLogsHandoff } from './supportLogHandoff';

const mockOpenTab = jest.fn(async (_route: unknown) => undefined);
const mockShowIntercom = jest.fn<void, [unknown]>();
let mockUnlock: () => void;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      openExtensionExpandTab: (route: unknown) => mockOpenTab(route),
    },
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtensionUiExpandTab: true },
}));
jest.mock('@onekeyhq/shared/src/utils/extUtils', () => ({
  closeExtensionPopupAfterExpandTabOpen: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { wait: async () => undefined },
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/intercom/openFailure', () => ({
  notifyIntercomOpenFailed: jest.fn(),
}));
jest.mock('./whenIntercomUnlocked', () => ({
  whenIntercomUnlocked: () =>
    new Promise<void>((resolve) => {
      mockUnlock = resolve;
    }),
}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: (params: unknown): void => mockShowIntercom(params),
}));

// The jest setup keeps window events away from listeners.
let onHashChange: (() => void) | undefined;
jest
  .spyOn(globalThis as unknown as Window, 'addEventListener')
  .mockImplementation((_type: string, listener: unknown) => {
    onHashChange = listener as () => void;
  });

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

it.each([
  ['a conversation', '42', '42'],
  ['a new conversation', undefined, undefined],
  ['anything else in the URL', '../x', undefined],
])('asks in the tab about %s, once unlocked', async (_, id, conversationId) => {
  mockShowIntercom.mockClear();
  await askForLogsInTab(id);
  const { params } = mockOpenTab.mock.lastCall?.[0] as {
    params: Record<string, string>;
  };
  globalThis.location.hash = `#/?${new URLSearchParams(params).toString()}`;
  // The first is there when the tab opens, the others are changes of the hash.
  if (onHashChange) onHashChange();
  else listenForLogsHandoff();
  await flush();
  // A reload of the tab does not ask again.
  expect(globalThis.location.hash).toBe('#/');
  expect(mockShowIntercom).not.toHaveBeenCalled();
  mockUnlock();
  await flush();
  expect(mockShowIntercom).toHaveBeenCalledTimes(1);
  expect(mockShowIntercom).toHaveBeenCalledWith({ logs: true, conversationId });
});
