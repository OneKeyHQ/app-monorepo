/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import {
  SignatureConfirmAccountValue,
  SignatureConfirmAddressValue,
} from './SignatureConfirmAddressZoom';
import { WarnedAddressesProvider } from './SignatureConfirmValues';

const mockAddress = '0xCD824b5C22F7501c645aa5abb5424576Dc568619';
const mockCopyText = jest.fn<void, [string]>();
const mockClosePopover = jest.fn<void, []>();
let mockHideBlockExplorer = false;
let mockMd = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    role,
    'aria-label': label,
    onPress,
    flexWrap,
    children,
  }: {
    role?: string;
    'aria-label'?: string;
    onPress?: () => void;
    flexWrap?: string;
    children?: ReactNode;
  }) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- The role comes from the press props.
    <div
      role={role}
      aria-label={label}
      data-wrap={flexWrap}
      onClick={onPress}
      onKeyDown={onPress ? () => onPress() : undefined}
    >
      {children}
    </div>
  );
  return {
    Button: ({
      testID,
      onPress,
      flexBasis,
      minWidth,
      textEllipsis,
      children,
    }: {
      testID?: string;
      onPress?: () => void;
      flexBasis?: number | string;
      minWidth?: number | string;
      textEllipsis?: boolean;
      children?: ReactNode;
    }) => (
      <button
        type="button"
        data-testid={testID}
        data-basis={flexBasis}
        data-min-width={minWidth}
        data-one-line={textEllipsis ? 'true' : undefined}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Icon: () => null,
    Popover: ({
      open,
      title,
      renderContent,
    }: {
      open?: boolean;
      title?: string;
      renderContent?: ReactNode;
    }) =>
      open ? (
        <div role="dialog" aria-label={title}>
          {renderContent}
        </div>
      ) : null,
    SizableText: ({
      color,
      children,
    }: {
      color?: string;
      children?: ReactNode;
    }) => <span data-color={color}>{children}</span>,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    XStack: Box,
    YStack: Box,
    preloadLazyTooltip: () => Promise.resolve(),
    useClipboard: () => ({ copyText: mockCopyText }),
    useMedia: () => ({ md: mockMd }),
    usePopoverContext: () => ({ closePopover: mockClosePopover }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({
    account: { name: 'Account #1', address: mockAddress },
    wallet: { name: 'Wallet 1' },
    vaultSettings: { hideBlockExplorer: mockHideBlockExplorer },
  }),
}));
jest.mock('./SignatureConfirmRow', () => ({
  SignatureConfirmLabelColumn: ({ children }: { children: ReactNode }) =>
    children,
  getSignatureConfirmPressProps: (onPress: () => void) => ({
    role: 'button',
    onPress,
  }),
  useSignatureConfirmValueAlign: () => ({ items: 'flex-end', text: 'right' }),
}));
jest.mock('./SignatureConfirmValues', () => ({
  ...jest.requireActual<Record<string, unknown>>('./SignatureConfirmValues'),
  AddressText: ({
    address,
    isFlagged,
  }: {
    address: string;
    isFlagged?: boolean;
  }) => <span data-flagged={isFlagged}>{address}</span>,
  FromValue: () => <span>Wallet 1 / Account #1</span>,
}));

const ADDRESS = mockAddress;
const COPY = ETranslations.global_copy;
const EXPLORER = ETranslations.global_view_in_blockchain_explorer;

function openZoom(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('dialog');
}

describe('SignatureConfirmAddressValue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHideBlockExplorer = false;
    mockMd = false;
  });

  it('opens the address large instead of copying it, and copies it from there', () => {
    render(<SignatureConfirmAddressValue label="To" address={ADDRESS} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    const zoom = openZoom(`To: ${ADDRESS}`);
    expect(mockCopyText).not.toHaveBeenCalled();
    expect(within(zoom).getByText('To')).toBeTruthy();
    fireEvent.click(within(zoom).getByRole('button', { name: COPY }));
    expect(mockCopyText.mock.calls).toEqual([[ADDRESS]]);
    expect(mockClosePopover).toHaveBeenCalledTimes(1);
  });

  it('writes the address in groups of four, four a line, its compared ends green', () => {
    render(<SignatureConfirmAddressValue label="To" address={ADDRESS} />);
    const zoom = openZoom(`To: ${ADDRESS}`);
    const groups = Array.from(
      zoom.querySelectorAll('[data-color="$textSubdued"]'),
      (node) => node.textContent,
    );
    expect(groups).toEqual([
      '0xCD',
      '824b',
      '5C22',
      'F750',
      '1c64',
      '5aa5',
      'abb5',
      '4245',
      '76Dc',
      '5686',
      '19',
    ]);
    const ends = Array.from(
      zoom.querySelectorAll(
        '[data-color="$textSubdued"] [data-color="$textInteractive"]',
      ),
      (node) => node.textContent,
    );
    expect(ends).toEqual(['0xCD', '824b', '5686', '19']);
  });

  it('keeps the ends of an address a warning comes with plain, on its row and opened large', () => {
    render(
      <SignatureConfirmAddressValue label="To" address={ADDRESS} isFlagged />,
    );
    expect(screen.getByText(ADDRESS).dataset.flagged).toBe('true');
    const zoom = openZoom(`To: ${ADDRESS}`);
    const ends = Array.from(
      zoom.querySelectorAll('[data-color="$textSubdued"] [data-color="$text"]'),
      (node) => node.textContent,
    );
    expect(ends).toEqual(['0xCD', '824b', '5686', '19']);
    expect(zoom.querySelector('[data-color="$textInteractive"]')).toBeNull();
  });

  it('keeps them plain for an address Prime’s check warns about too', () => {
    render(
      <WarnedAddressesProvider
        result={{
          level: EHostSecurityLevel.High,
          detail: {
            code: 'malicious',
            features: [
              {
                code: 'known_drainer',
                level: EHostSecurityLevel.High,
                address: ADDRESS.toLowerCase(),
              },
            ],
          },
        }}
      >
        <SignatureConfirmAddressValue label="To" address={ADDRESS} />
      </WarnedAddressesProvider>,
    );
    const zoom = openZoom(`To: ${ADDRESS}`);
    expect(zoom.querySelector('[data-color="$textInteractive"]')).toBeNull();
  });

  it('shows it in the explorer only when the address can be looked up', () => {
    const onOpenExplorer = jest.fn<void, []>();
    const { unmount } = render(
      <SignatureConfirmAddressValue
        label="To"
        address={ADDRESS}
        onOpenExplorer={onOpenExplorer}
      />,
    );
    const zoom = openZoom(`To: ${ADDRESS}`);
    fireEvent.click(within(zoom).getByRole('button', { name: EXPLORER }));
    expect(onOpenExplorer).toHaveBeenCalledTimes(1);
    expect(mockClosePopover).toHaveBeenCalledTimes(1);
    unmount();

    render(<SignatureConfirmAddressValue label="To" address={ADDRESS} />);
    expect(
      within(openZoom(`To: ${ADDRESS}`)).queryByRole('button', {
        name: EXPLORER,
      }),
    ).toBeNull();
  });

  it('halves the desktop row and keeps its labels on one line, so a long one moves to a row of its own', () => {
    render(
      <SignatureConfirmAddressValue
        label="To"
        address={ADDRESS}
        onOpenExplorer={jest.fn<void, []>()}
      />,
    );
    const zoom = openZoom(`To: ${ADDRESS}`);
    const copy = within(zoom).getByTestId('address-zoom-copy');
    const explorer = within(zoom).getByTestId('address-zoom-explorer');
    expect(copy.parentElement?.getAttribute('data-wrap')).toBe('wrap');
    [copy, explorer].forEach((button) => {
      expect(button.getAttribute('data-basis')).toBe('0');
      expect(button.getAttribute('data-min-width')).toBe('auto');
      expect(button.getAttribute('data-one-line')).toBe('true');
    });
  });

  it('starts each button in a sheet from its words, rather than halving a phone row', () => {
    mockMd = true;
    render(
      <SignatureConfirmAddressValue
        label="To"
        address={ADDRESS}
        onOpenExplorer={jest.fn<void, []>()}
      />,
    );
    const zoom = openZoom(`To: ${ADDRESS}`);
    const copy = within(zoom).getByTestId('address-zoom-copy');
    const explorer = within(zoom).getByTestId('address-zoom-explorer');
    expect(copy.parentElement?.getAttribute('data-wrap')).toBe('wrap');
    [copy, explorer].forEach((button) => {
      expect(button.getAttribute('data-basis')).toBe('auto');
      expect(button.getAttribute('data-min-width')).toBeNull();
      expect(button.getAttribute('data-one-line')).toBeNull();
    });
  });
});

describe('SignatureConfirmAccountValue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHideBlockExplorer = false;
  });

  it('keeps the account name on the row and opens its address under the name', () => {
    const onOpenExplorer = jest.fn<void, [string]>();
    render(
      <SignatureConfirmAccountValue
        accountId="hd-1--0"
        networkId="evm--1"
        label="From"
        onOpenExplorer={onOpenExplorer}
      />,
    );
    const row = screen.getByRole('button', { name: `From: ${ADDRESS}` });
    expect(row.textContent).toBe('Wallet 1 / Account #1');
    const zoom = openZoom(`From: ${ADDRESS}`);
    expect(within(zoom).getByText('Wallet 1 / Account #1')).toBeTruthy();
    fireEvent.click(within(zoom).getByRole('button', { name: EXPLORER }));
    expect(onOpenExplorer.mock.calls).toEqual([[ADDRESS]]);
  });

  it('leaves the explorer out where the network hides it', () => {
    mockHideBlockExplorer = true;
    render(
      <SignatureConfirmAccountValue
        accountId="hd-1--0"
        networkId="evm--1"
        label="From"
        onOpenExplorer={jest.fn()}
      />,
    );
    const zoom = openZoom(`From: ${ADDRESS}`);
    expect(within(zoom).queryByRole('button', { name: EXPLORER })).toBeNull();
    expect(within(zoom).getByRole('button', { name: COPY })).toBeTruthy();
  });

  it('shows and copies the address a shielded Zcash spend leaves from, never the transparent one', () => {
    const shielded = 'u1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';
    render(
      <SignatureConfirmAccountValue
        accountId="hd-1--0"
        networkId="zcash--mainnet"
        label="From"
        spendAddress={shielded}
        onOpenExplorer={jest.fn()}
      />,
    );
    expect(
      screen.queryByRole('button', { name: `From: ${ADDRESS}` }),
    ).toBeNull();
    const zoom = openZoom(`From: ${shielded}`);
    // A shielded address isn't sent to an explorer.
    expect(within(zoom).queryByRole('button', { name: EXPLORER })).toBeNull();
    fireEvent.click(within(zoom).getByRole('button', { name: COPY }));
    expect(mockCopyText.mock.calls).toEqual([[shielded]]);
  });

  // OK-69498: a Bitcoin account's current receive address is not the one an older transaction used.
  it('shows, copies and looks up the address a transaction used in place of the account current one', () => {
    const used = 'bc1qk8cu7d03c2t4n4lknpvzkxkdufwf8k8e7amuj8';
    const onOpenExplorer = jest.fn<void, [string]>();
    render(
      <SignatureConfirmAccountValue
        accountId="hd-1--0"
        networkId="btc--0"
        label="From"
        usedAddress={used}
        onOpenExplorer={onOpenExplorer}
      />,
    );
    expect(
      screen.queryByRole('button', { name: `From: ${ADDRESS}` }),
    ).toBeNull();
    const row = screen.getByRole('button', { name: `From: ${used}` });
    expect(row.textContent).toBe('Wallet 1 / Account #1');
    const zoom = openZoom(`From: ${used}`);
    fireEvent.click(within(zoom).getByRole('button', { name: COPY }));
    expect(mockCopyText.mock.calls).toEqual([[used]]);
    fireEvent.click(within(zoom).getByRole('button', { name: EXPLORER }));
    expect(onOpenExplorer.mock.calls).toEqual([[used]]);
  });

  it('names the account alone when a transaction used several of its addresses', () => {
    render(
      <SignatureConfirmAccountValue
        accountId="hd-1--0"
        networkId="btc--0"
        label="From"
        usedAddress={null}
        onOpenExplorer={jest.fn()}
      />,
    );
    expect(screen.getByText('Wallet 1 / Account #1')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers no address while the one a shielded spend leaves from is not known', () => {
    render(
      <SignatureConfirmAccountValue
        accountId="hd-1--0"
        networkId="zcash--mainnet"
        label="From"
        spendAddress={null}
        onOpenExplorer={jest.fn()}
      />,
    );
    // The account is still named; its transparent address is neither shown to copy nor opened.
    expect(
      screen.queryByRole('button', { name: `From: ${ADDRESS}` }),
    ).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
