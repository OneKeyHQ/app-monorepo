/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';
import type { IHostSecurity } from '@onekeyhq/shared/types/discovery';

import { AddressCapsuleTitle } from './AddressCapsuleTitle';

/*
yarn jest packages/kit/src/views/Discovery/components/MobileBrowser/AddressCapsuleTitle.test.tsx
*/

const mockChecks: ((security: IHostSecurity) => void)[] = [];

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDiscovery: {
      checkUrlSecurity: () =>
        new Promise((resolve) => {
          mockChecks.push(resolve);
        }),
    },
  },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@react-native-masked-view/masked-view', () => () => null);
jest.mock('react-native', () => {
  const View = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return { StyleSheet: { create: (styles: unknown) => styles }, View };
});
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Icon: () => null,
    LinearGradient: () => null,
    SizableText: Box,
    XStack: Box,
    Popover: ({
      open,
      renderTrigger,
      renderContent,
    }: {
      open: boolean;
      renderTrigger: ReactNode;
      renderContent: (props: { closePopover: () => void }) => ReactNode;
    }) => (
      <div>
        {renderTrigger}
        {open ? renderContent({ closePopover: () => {} }) : null}
      </div>
    ),
  };
});
jest.mock('./ChromePressable', () => ({
  ChromePressable: ({
    onPress,
    disabled,
    accessibilityLabel,
    children,
  }: {
    onPress?: () => void;
    disabled?: boolean;
    accessibilityLabel?: string;
    children: ReactNode;
  }) => (
    <button
      type="button"
      aria-label={accessibilityLabel}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ),
}));
jest.mock('./browserChrome', () => ({
  CAPSULE_BACK_BUTTON_PULL: 0,
  getDisplayHostname: (url?: string) => (url ? new URL(url).hostname : ''),
  logBrowserChromeAction: () => {},
}));
jest.mock('../DappInfoPopoverContent', () => ({
  DappInfoPopoverContent: ({
    hostSecurity,
  }: {
    hostSecurity?: IHostSecurity;
  }) => <div data-testid="site-info">{hostSecurity?.host}</div>,
}));

const answer = (index: number, host: string) =>
  act(async () =>
    mockChecks[index]({
      host,
      level: EHostSecurityLevel.Security,
    } as IHostSecurity),
  );
const siteInfo = () => screen.queryByTestId('site-info')?.textContent;
const pressBadge = () =>
  fireEvent.click(screen.getByRole('button', { name: 'global.info' }));

async function openSiteInfo() {
  const { rerender } = render(
    <AddressCapsuleTitle url="https://a.example.com/" onPress={() => {}} />,
  );
  await answer(0, 'a.example.com');
  pressBadge();
  expect(siteInfo()).toBe('a.example.com');
  return (url: string) =>
    rerender(<AddressCapsuleTitle url={url} onPress={() => {}} />);
}

describe('AddressCapsuleTitle site info', () => {
  beforeEach(() => {
    mockChecks.length = 0;
  });

  it('stays closed after the page moves to another site', async () => {
    const goTo = await openSiteInfo();
    goTo('https://b.example.com/');
    expect(siteInfo()).toBeUndefined();

    await answer(1, 'b.example.com');
    expect(siteInfo()).toBeUndefined();

    pressBadge();
    expect(siteInfo()).toBe('b.example.com');
  });

  it('stays open between pages of the same site', async () => {
    const goTo = await openSiteInfo();
    goTo('https://a.example.com/swap');
    expect(siteInfo()).toBe('a.example.com');

    await answer(1, 'a.example.com (swap)');
    expect(siteInfo()).toBe('a.example.com (swap)');
  });
});
