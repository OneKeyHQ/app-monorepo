/** @jest-environment jsdom */

import type { ComponentType, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { DesktopProfileMenu } from './DesktopProfileMenu';
import ProfileDrawerContent from './ProfileDrawerContent';

let mockTravelMode = false;
const mockPushModal = jest.fn();
const mockItemClicked = jest.fn();
const mockButtonClick = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    testID,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) =>
    createElement('div', { 'data-testid': testID, onClick: onPress }, children);
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    ScrollView: Box,
    SizableText: Box,
    Icon: () => null,
    IconButton: () => null,
    Spinner: () => null,
    Divider: () => null,
    Tooltip: () => null,
    Popover: ({ renderContent }: { renderContent: ReactNode }) => renderContent,
    ActionListItem: ({
      label,
      testID,
      onPress,
    }: {
      label: string;
      testID: string;
      onPress: (close: () => void) => void;
    }) =>
      createElement(
        'div',
        { 'data-testid': testID, onClick: () => onPress(() => undefined) },
        label,
      ),
    runAfterActionListClose: async (close: () => void, run: () => void) => {
      close();
      run();
    },
    usePopoverContext: () => ({}),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  usePasswordPersistAtom: () => [{ isPasswordSet: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    ui: {
      button: {
        click: (params: unknown) => {
          mockButtonClick(params);
        },
      },
    },
    wallet: {
      profileDrawer: {
        profileDrawerItemClicked: (params: unknown) => {
          mockItemClicked(params);
        },
      },
    },
  },
}));
jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('../../hooks/useOnLock', () => ({ useOnLock: () => jest.fn() }));
jest.mock('../../hooks/useReferFriends', () => ({
  useReferFriends: () => ({}),
}));
jest.mock('../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('../../states/jotai/contexts/tokenList/cells', () => ({
  useHomeTokenListSnapshot: () => ({}),
}));
jest.mock('../../utils/isTravelModeActive', () => ({
  isTravelModeActive: () => mockTravelMode,
}));
jest.mock(
  '../../views/DeviceManagement/hooks/useDeviceManagerNavigation',
  () => ({
    useDeviceManagerNavigation: () => ({}),
  }),
);
jest.mock(
  '../../views/Home/components/WalletXfpStatusReminder/WalletXfpStatusReminder',
  () => ({
    WalletXfpStatusReminder: () => null,
  }),
);
jest.mock('../../views/Intercom/client', () => ({ showIntercom: jest.fn() }));
jest.mock('../../views/RecentFeatures/utils/recordRecentFeature', () => ({
  recordRecentFeature: jest.fn(),
}));
jest.mock('../../views/ScanQrCode/hooks/useScanQrCodeLazy', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('../AccountAvatar', () => ({ AccountAvatar: () => null }));
jest.mock('../AccountSelector/hooks/useAccountSelectorTrigger', () => ({
  useAccountSelectorTrigger: () => ({ activeAccount: {} }),
}));
jest.mock('../MoreActionButton', () => ({
  HomeFirmwareUpdateDetectHost: () => null,
  MoreActionProvider: ({ children }: { children?: ReactNode }) => children,
  useClosePopoverOnNavigate: () => undefined,
  useWalletMetaSilentRepair: () => false,
}));
jest.mock('../OneKeyAuth/useOneKeyAuth', () => ({ useOneKeyAuth: () => ({}) }));
jest.mock('../OneKeyIdAvatar', () => ({ OneKeyIdAvatar: () => null }));
jest.mock('../ReviewControl', () => ({ useReviewControl: () => true }));
jest.mock('./profileDrawerStore', () => ({
  closeProfileDrawer: jest.fn(),
  useIsProfileDrawerOpen: () => true,
}));
jest.mock('./useProfileDrawerMarks', () => ({
  useFirmwareUpdateKeys: () => [],
  useProfileDrawerMarks: () => ({ avatarReasons: [] }),
}));

const MENUS: [string, ComponentType, string][] = [
  ['phone drawer', ProfileDrawerContent, 'profile-drawer'],
  ['desktop menu', DesktopProfileMenu, 'desktop-profile-menu'],
];

describe.each(MENUS)('Recent row in the %s', (_name, Menu, prefix) => {
  const rowId = `${prefix}-recent-features`;
  const press = () =>
    act(async () => {
      fireEvent.click(screen.getByTestId(rowId));
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockTravelMode = false;
    Object.assign(platformEnv, { isExtension: false });
  });

  it('sits between the redemption code and the settings', () => {
    render(<Menu />);
    const ids = screen
      .getAllByTestId(new RegExp(`^${prefix}-(redeem|recent|settings)`))
      .map((node) => node.getAttribute('data-testid'));
    expect(ids).toEqual([`${prefix}-redeem`, rowId, `${prefix}-settings`]);
    expect(screen.getByTestId(`${prefix}-redeem`).textContent).toBe(
      'redemption.btc_label_code',
    );
  });

  it('opens the page and is reported once', async () => {
    render(<Menu />);
    await press();
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(mockItemClicked.mock.calls).toEqual([
      [{ item: 'recent', hadMark: false }],
    ]);
  });

  it('opens the page in travel mode without a report', async () => {
    mockTravelMode = true;
    render(<Menu />);
    await press();
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(mockItemClicked).not.toHaveBeenCalled();
    // The desktop menu leaves the generic click to ActionListItem, mocked here;
    // travel mode exists on phones only.
    expect(mockButtonClick).not.toHaveBeenCalled();
  });

  it('is missing in the extension', () => {
    Object.assign(platformEnv, { isExtension: true });
    render(<Menu />);
    expect(screen.queryByTestId(rowId)).toBeNull();
    expect(screen.getByTestId(`${prefix}-settings`)).toBeTruthy();
  });
});
