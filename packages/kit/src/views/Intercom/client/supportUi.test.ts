import { EModalRoutes, ERootRoutes } from '@onekeyhq/shared/src/routes';
import { EIntercomRoutes } from '@onekeyhq/shared/src/routes/intercom';

import {
  closeSupportPanel,
  getSupportPanel,
  removeSupportPanel,
} from './supportPanel';
import { opensSupportInPanel, presentIntercomSupportUi } from './supportUi';

type IRoute = {
  name: string;
  params?: Record<string, unknown>;
  state?: { index?: number; routes: { name: string }[] };
};

const mockDispatch = jest.fn<void, [unknown]>();
const mockNavigate = jest.fn<void, [unknown]>();
const mockLogBranch = jest.fn<void, [unknown]>();
const mockRecordRecent = jest.fn<void, [string]>();
let mockReady = true;
let mockRoot: { key: string; index: number; routes: IRoute[] };
const mockNavigation = {
  isReady: () => mockReady,
  getRootState: () => mockRoot,
  dispatch: (action: unknown) => {
    mockDispatch(action);
  },
  navigate: (action: unknown) => {
    mockNavigate(action);
  },
};
let mockCurrent: typeof mockNavigation | null = mockNavigation;
type IMockPlatform = {
  isNative?: boolean;
  isDesktop?: boolean;
  isWeb?: boolean;
  isWebMobile?: boolean;
  isExtension?: boolean;
  isExtensionUiPopup?: boolean;
  isExtensionUiSidePanel?: boolean;
  isExtensionUiExpandTab?: boolean;
};
let mockPlatform: IMockPlatform = {};

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatform;
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/RecentFeatures/utils/recordRecentFeature',
  () => ({
    recordRecentFeature: (id: string) => {
      mockRecordRecent(id);
    },
  }),
);
jest.mock('@react-navigation/native', () => ({
  StackActions: {
    push: (name: string, params: unknown) => ({
      type: 'PUSH',
      payload: { name, params },
    }),
  },
}));
jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: {
    get current() {
      return mockCurrent;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    notification: {
      support: {
        supportReplyBranch: (params: unknown) => {
          mockLogBranch(params);
        },
      },
    },
  },
}));

function stack(routes: IRoute[]) {
  mockRoot = { key: 'root-key', index: routes.length - 1, routes };
}
// React Native has no `matchMedia`.
function openWindow(
  platform: IMockPlatform,
  width?: number,
  pointer: 'fine' | 'coarse' = 'fine',
) {
  mockPlatform = platform;
  Object.assign(globalThis, {
    matchMedia:
      width === undefined
        ? undefined
        : (query: string) => ({
            matches:
              query === `(pointer: ${pointer})` ||
              width >= Number(/^\(min-width: (\d+)px\)$/.exec(query)?.[1]),
          }),
  });
}
function modalParams(screen: EIntercomRoutes, params: unknown) {
  return {
    screen: EModalRoutes.IntercomModal,
    params: { screen, params },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReady = true;
  mockCurrent = mockNavigation;
  stack([{ name: ERootRoutes.Main }]);
  openWindow({ isNative: true });
});
afterEach(() => {
  closeSupportPanel();
  removeSupportPanel(getSupportPanel()?.id ?? 0);
});

it('reports navigation as unavailable until the root container is ready', () => {
  mockCurrent = null;
  expect(presentIntercomSupportUi({ userId: null })).toBe(false);
  mockCurrent = mockNavigation;
  mockReady = false;
  expect(presentIntercomSupportUi({ userId: null })).toBe(false);
  expect(mockDispatch).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockLogBranch).not.toHaveBeenCalled();
});

it('pushes support home on the root stack when support is not open', () => {
  const route = { userId: 'A', requestId: 'r1' };
  expect(presentIntercomSupportUi(route)).toBe(true);
  expect(mockDispatch).toHaveBeenCalledWith({
    type: 'PUSH',
    payload: {
      name: ERootRoutes.Modal,
      params: modalParams(EIntercomRoutes.Home, route),
    },
    target: 'root-key',
  });
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockLogBranch).toHaveBeenCalledWith({
    conversationId: undefined,
    selectedBranch: 'rn-home',
  });
});

it('opens the message list instead of home when unread replies exist', () => {
  const route = { userId: 'A' };
  expect(presentIntercomSupportUi(route, { hasUnread: true })).toBe(true);
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      payload: {
        name: ERootRoutes.Modal,
        params: modalParams(EIntercomRoutes.Messages, route),
      },
    }),
  );
  expect(mockLogBranch).toHaveBeenCalledWith({
    conversationId: undefined,
    selectedBranch: 'rn-messages',
  });
  // A targeted conversation still wins over the unread list.
  presentIntercomSupportUi(
    { userId: 'A', conversationId: '9' },
    { hasUnread: true },
  );
  expect(mockLogBranch).toHaveBeenLastCalledWith({
    conversationId: '9',
    selectedBranch: 'rn-conversation',
  });
});

it('keeps another modal, such as a mandatory update, underneath a targeted conversation', () => {
  stack([
    { name: ERootRoutes.Main },
    {
      name: ERootRoutes.Modal,
      params: { screen: EModalRoutes.AppUpdateModal },
      state: { index: 0, routes: [{ name: EModalRoutes.AppUpdateModal }] },
    },
  ]);
  const route = { userId: null, conversationId: '42' };
  expect(presentIntercomSupportUi(route)).toBe(true);
  expect(mockDispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'PUSH',
      target: 'root-key',
      payload: {
        name: ERootRoutes.Modal,
        params: modalParams(EIntercomRoutes.Conversation, route),
      },
    }),
  );
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockLogBranch).toHaveBeenCalledWith({
    conversationId: '42',
    selectedBranch: 'rn-conversation',
  });
});

it.each([
  [
    'a mounted support stack',
    {
      params: { screen: EModalRoutes.IntercomModal },
      state: { index: 0, routes: [{ name: EModalRoutes.IntercomModal }] },
    },
  ],
  [
    'a support modal whose nested navigator has not mounted yet',
    { params: { screen: EModalRoutes.IntercomModal } },
  ],
])('retargets %s instead of stacking a duplicate support modal', (_, top) => {
  stack([{ name: ERootRoutes.Main }, { name: ERootRoutes.Modal, ...top }]);
  const route = { userId: 'A', conversationId: '7' };
  expect(presentIntercomSupportUi(route)).toBe(true);
  expect(mockNavigate).toHaveBeenCalledWith({
    name: ERootRoutes.Modal,
    params: modalParams(EIntercomRoutes.Conversation, route),
    pop: true,
  });
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('reads the last route of a partial modal state as focused', () => {
  stack([
    { name: ERootRoutes.Main },
    {
      name: ERootRoutes.Modal,
      params: { screen: EModalRoutes.AppUpdateModal },
      state: {
        routes: [
          { name: EModalRoutes.IntercomModal },
          { name: EModalRoutes.AppUpdateModal },
        ],
      },
    },
  ]);
  expect(presentIntercomSupportUi({ userId: null })).toBe(true);
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockNavigate).not.toHaveBeenCalled();
});

describe('support beside the pages', () => {
  const orderPage: IRoute = {
    name: ERootRoutes.Modal,
    params: { screen: EModalRoutes.SwapModal },
    state: { index: 0, routes: [{ name: EModalRoutes.SwapModal }] },
  };
  const supportPage: IRoute = {
    name: ERootRoutes.Modal,
    params: { screen: EModalRoutes.IntercomModal },
    state: { index: 0, routes: [{ name: EModalRoutes.IntercomModal }] },
  };

  it.each<[string, IMockPlatform, number | undefined, 'panel' | 'page']>([
    ['the desktop app', { isDesktop: true }, 1200, 'panel'],
    ['the desktop app', { isDesktop: true }, 767, 'page'],
    ['the web app', { isWeb: true }, 768, 'panel'],
    ['the web app', { isWeb: true }, 767, 'page'],
    ['a phone browser', { isWeb: true, isWebMobile: true }, 900, 'page'],
    [
      'the extension in a full tab',
      { isExtension: true, isExtensionUiExpandTab: true },
      1280,
      'panel',
    ],
    [
      'the extension in a narrow tab',
      { isExtension: true, isExtensionUiExpandTab: true },
      600,
      'page',
    ],
    [
      'the extension popup',
      { isExtension: true, isExtensionUiPopup: true },
      800,
      'page',
    ],
    [
      'the extension side panel',
      { isExtension: true, isExtensionUiSidePanel: true },
      900,
      'page',
    ],
    ['iOS and Android', { isNative: true }, undefined, 'page'],
  ])('opens in %s (%j) at %s px as a %s', (_, platform, width, form) => {
    openWindow(platform, width);
    stack([{ name: ERootRoutes.Main }, orderPage]);
    const params = { userId: 'A', requestId: 'r1' };
    expect(opensSupportInPanel()).toBe(form === 'panel');
    expect(presentIntercomSupportUi(params)).toBe(true);
    expect(mockLogBranch).toHaveBeenCalledWith({
      conversationId: undefined,
      selectedBranch: 'rn-home',
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    if (form === 'panel') {
      expect(getSupportPanel()).toMatchObject({
        open: true,
        request: { screen: EIntercomRoutes.Home, params },
      });
      // The order page and its navigation are left alone.
      expect(mockDispatch).not.toHaveBeenCalled();
    } else {
      expect(getSupportPanel()).toBeUndefined();
      expect(mockDispatch).toHaveBeenCalledTimes(1);
    }
  });

  it('opens as a page on a tablet whose browser requests the desktop site', () => {
    openWindow({ isWeb: true }, 1280, 'coarse');
    expect(opensSupportInPanel()).toBe(false);
    presentIntercomSupportUi({ userId: 'A' });
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(getSupportPanel()).toBeUndefined();
    // The desktop app runs on computers only, some with a touch screen.
    openWindow({ isDesktop: true }, 1280, 'coarse');
    expect(opensSupportInPanel()).toBe(true);
  });

  it('takes the form its caller went by, or the panel that is open by now', () => {
    openWindow({ isWeb: true }, 700);
    presentIntercomSupportUi({ userId: 'A' }, { inPanel: true });
    expect(getSupportPanel()?.open).toBe(true);
    expect(mockDispatch).not.toHaveBeenCalled();

    const conversation = { userId: 'A', conversationId: '9' };
    presentIntercomSupportUi(conversation, { inPanel: false });
    expect(getSupportPanel()?.request.params).toBe(conversation);
    expect(mockDispatch).not.toHaveBeenCalled();

    closeSupportPanel();
    openWindow({ isWeb: true }, 1280);
    presentIntercomSupportUi({ userId: 'A' }, { inPanel: false });
    expect(getSupportPanel()?.open).toBe(false);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
  });

  it('opens once and goes to what is asked for next', () => {
    openWindow({ isDesktop: true }, 1200);
    presentIntercomSupportUi({ userId: 'A' });
    const id = getSupportPanel()?.id;
    const conversation = { userId: 'A', conversationId: '9' };
    presentIntercomSupportUi(conversation, { hasUnread: true });
    expect(getSupportPanel()).toEqual({
      id,
      open: true,
      request: { screen: EIntercomRoutes.Conversation, params: conversation },
    });
    presentIntercomSupportUi({ userId: 'A' }, { hasUnread: true });
    expect(getSupportPanel()).toMatchObject({
      id,
      request: { screen: EIntercomRoutes.Messages },
    });
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps its form when the width of the window changes', () => {
    openWindow({ isWeb: true }, 1280);
    presentIntercomSupportUi({ userId: 'A' });
    const id = getSupportPanel()?.id;
    openWindow({ isWeb: true }, 500);
    expect(opensSupportInPanel()).toBe(true);
    presentIntercomSupportUi({ userId: 'A', conversationId: '9' });
    expect(getSupportPanel()?.id).toBe(id);
    expect(mockDispatch).not.toHaveBeenCalled();
    // Once closed, the next one is a page.
    closeSupportPanel();
    expect(opensSupportInPanel()).toBe(false);
    presentIntercomSupportUi({ userId: 'A' });
    expect(mockDispatch).toHaveBeenCalledTimes(1);

    stack([{ name: ERootRoutes.Main }, supportPage]);
    openWindow({ isWeb: true }, 1280);
    expect(opensSupportInPanel()).toBe(false);
    presentIntercomSupportUi({ userId: 'A', conversationId: '9' });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(getSupportPanel()?.open).not.toBe(true);
  });
});

it('notes the panel as a recent feature, and leaves the page to navigation', () => {
  openWindow({ isNative: true });
  presentIntercomSupportUi({ userId: null });
  expect(mockRecordRecent).not.toHaveBeenCalled();

  openWindow({ isDesktop: true }, 1280);
  presentIntercomSupportUi({ userId: null });
  expect(getSupportPanel()).toBeDefined();
  expect(mockRecordRecent.mock.calls).toEqual([['support']]);
});
