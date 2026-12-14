/** @jest-environment jsdom */

import type { ComponentType, ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import type { IActivityHubOpenReferral } from '@onekeyhq/kit/src/components/ActivityHub';

const mockReferralModuleLoaded = jest.fn();
const mockReferralOwnerMounted = jest.fn();
const mockReferralOwnerUnmounted = jest.fn();
const mockOpenReferralPage = jest.fn();
const mockDarkThemeOpenReferralPage = jest.fn();
let mockTheme: 'light' | 'dark' = 'light';
const mockConfig = { sceneName: 'home' };

jest.mock('@onekeyhq/kit/src/hooks/useReferFriends', () => {
  mockReferralModuleLoaded();
  return {
    useOpenReferralPage: () => {
      const { useEffect } = jest.requireActual<typeof import('react')>('react');
      useEffect(() => {
        mockReferralOwnerMounted();
        return () => {
          mockReferralOwnerUnmounted();
        };
      }, []);
      return mockTheme === 'light'
        ? mockOpenReferralPage
        : mockDarkThemeOpenReferralPage;
    },
  };
});

jest.mock('@onekeyhq/components', () => ({
  useMedia: () => ({ md: false }),
  Popover: ({
    open: controlledOpen,
    onOpenChange,
    renderTrigger,
    renderContent: Content,
  }: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    renderTrigger: ReactNode;
    renderContent: ComponentType<{ closePopover: () => Promise<void> }>;
  }) => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [localOpen, setLocalOpen] = useState(false);
    const open = controlledOpen ?? localOpen;
    const setOpen = onOpenChange ?? setLocalOpen;
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          {renderTrigger}
        </button>
        {open ? (
          <Content
            closePopover={async () => {
              setOpen(false);
            }}
          />
        ) : null}
      </div>
    );
  },
}));

jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorProvider',
  () => ({
    AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
      children,
  }),
);

jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/atoms',
  () => ({
    useAccountSelectorContextData: () => ({ config: mockConfig }),
  }),
);

jest.mock('@onekeyhq/kit/src/components/ActivityHub', () => ({
  ActivityHubAction: () => null,
  ActivityHubContent: () => null,
  shouldShowActivityHubInvitePanel: () => false,
  useShowActivityHub: () => jest.fn(),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCommonConfigPersistAtom: () => [{ perpConfigCommon: {} }],
}));

jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/PerpsCampaignIllustration',
  () => ({ PerpsCampaignIllustration: () => null }),
);

// Keep reward UI dependencies outside this referral-owner lifecycle test.
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/hooks/usePerpsRecallBannerVisibility',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpsRecallEntry', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Perp/hooks/usePerpsRecallProgress',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/PerpsRecallDialog',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Perp/components/PerpsRecallIllustration',
  () => ({}),
);

jest.mock('./WebAccountPanelPopoverContent', () => ({
  __esModule: true,
  default: function MockWebAccountPanelPopoverContent({
    initialView,
    closePopover,
    onOpenPerpsReferral,
  }: {
    initialView: string;
    closePopover: () => Promise<void>;
    onOpenPerpsReferral?: IActivityHubOpenReferral;
  }) {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [view, setView] = useState(initialView);
    return (
      <div>
        <span>{view}</span>
        <button type="button" onClick={() => setView('settings')}>
          Settings
        </button>
        {onOpenPerpsReferral ? (
          <button
            type="button"
            onClick={() => {
              void closePopover().then(() => onOpenPerpsReferral());
            }}
          >
            Referral
          </button>
        ) : null}
      </div>
    );
  },
}));

function loadPopover() {
  return jest.requireActual<typeof import('./WebAccountPanelPopover')>(
    './WebAccountPanelPopover',
  ).WebAccountPanelPopover;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTheme = 'light';
});

it('keeps referral code out of the synchronous account-panel import', () => {
  jest.isolateModules(() => {
    loadPopover();
  });

  expect(mockReferralModuleLoaded).not.toHaveBeenCalled();
});

it('keeps the Perps referral owner mounted after the menu closes and the header rerenders', async () => {
  const WebAccountPanelPopover = loadPopover();
  const view = render(
    <WebAccountPanelPopover
      renderTrigger={<span>Account</span>}
      showPerpsActivityCenter
    />,
  );

  fireEvent.click(await view.findByRole('button', { name: 'Account' }));
  fireEvent.click(await view.findByRole('button', { name: 'Referral' }));
  await waitFor(() => expect(mockOpenReferralPage).toHaveBeenCalledTimes(1));

  expect(view.queryByRole('button', { name: 'Referral' })).toBeNull();
  expect(mockReferralOwnerMounted).toHaveBeenCalledTimes(1);
  expect(mockReferralOwnerUnmounted).not.toHaveBeenCalled();

  view.rerender(
    <WebAccountPanelPopover
      renderTrigger={<span>Account</span>}
      showPerpsActivityCenter
    />,
  );
  expect(mockReferralOwnerMounted).toHaveBeenCalledTimes(1);
  expect(mockReferralOwnerUnmounted).not.toHaveBeenCalled();

  view.unmount();
  expect(mockReferralOwnerUnmounted).toHaveBeenCalledTimes(1);
});

it('leaves the ordinary settings panel without a referral owner', async () => {
  const WebAccountPanelPopover = loadPopover();
  const view = render(
    <WebAccountPanelPopover
      initialView="settings"
      renderTrigger={<span>Settings</span>}
    />,
  );

  fireEvent.click(view.getByRole('button', { name: 'Settings' }));
  expect(await view.findByText('settings')).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Referral' })).toBeNull();
  expect(mockReferralOwnerMounted).not.toHaveBeenCalled();
});

it('dismisses an anchored account panel on a width change and lets it reopen', async () => {
  // Use JSDOM's window events instead of the shared Jest stub.
  const addEventListener = globalThis.addEventListener;
  globalThis.addEventListener =
    EventTarget.prototype.addEventListener.bind(globalThis);
  const width = jest.replaceProperty(globalThis, 'innerWidth', 1160);
  const height = jest.replaceProperty(globalThis, 'innerHeight', 900);
  const resize = () =>
    act(() => {
      globalThis.dispatchEvent(new Event('resize'));
    });
  try {
    const WebAccountPanelPopover = loadPopover();
    const view = render(
      <WebAccountPanelPopover renderTrigger={<span>Account</span>} />,
    );
    const trigger = view.getByRole('button', { name: 'Account' });
    fireEvent.click(trigger);
    expect(await view.findByText('main')).toBeTruthy();

    height.replaceValue(840);
    resize();
    expect(view.getByText('main')).toBeTruthy();

    width.replaceValue(1500);
    resize();
    expect(view.queryByText('main')).toBeNull();

    width.replaceValue(1160);
    resize();
    expect(view.queryByText('main')).toBeNull();
    fireEvent.click(trigger);
    expect(await view.findByText('main')).toBeTruthy();
  } finally {
    globalThis.addEventListener = addEventListener;
    width.restore();
    height.restore();
  }
});

it.each([true, false])(
  'preserves the settings subpage when theme-dependent callbacks change (Perps: %s)',
  async (showPerpsActivityCenter) => {
    const WebAccountPanelPopover = loadPopover();
    const panel = (
      <WebAccountPanelPopover
        renderTrigger={<span>Account</span>}
        showPerpsActivityCenter={showPerpsActivityCenter}
      />
    );
    const view = render(panel);

    fireEvent.click(await view.findByRole('button', { name: 'Account' }));
    fireEvent.click(await view.findByRole('button', { name: 'Settings' }));
    expect(view.getByText('settings')).toBeTruthy();

    mockTheme = 'dark';
    view.rerender(
      <WebAccountPanelPopover
        renderTrigger={<span>Account</span>}
        showPerpsActivityCenter={showPerpsActivityCenter}
      />,
    );
    expect(view.getByText('settings')).toBeTruthy();

    if (showPerpsActivityCenter) {
      fireEvent.click(view.getByRole('button', { name: 'Referral' }));
      await waitFor(() =>
        expect(mockDarkThemeOpenReferralPage).toHaveBeenCalledTimes(1),
      );
      expect(mockOpenReferralPage).not.toHaveBeenCalled();
      expect(mockReferralOwnerUnmounted).not.toHaveBeenCalled();
    } else {
      expect(mockReferralOwnerMounted).not.toHaveBeenCalled();
    }
  },
);
