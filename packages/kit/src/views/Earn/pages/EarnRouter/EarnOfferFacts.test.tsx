/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { EarnOfferFacts } from './EarnOfferFacts';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    formatDate: () => '30 Jan 2027',
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Icon: () => null,
    Image: () => null,
    SizableText: ({
      children,
      testID,
      textDecorationStyle,
    }: {
      children?: ReactNode;
      testID?: string;
      textDecorationStyle?: string;
    }) => (
      <div data-testid={testID} data-decoration={textDecorationStyle}>
        {children}
      </div>
    ),
    Stack: Box,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <div data-tooltip="trigger">{renderTrigger}</div>
    ),
    XStack: ({
      children,
      testID,
      onPress,
      'aria-disabled': ariaDisabled,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: (event: { stopPropagation: () => void }) => void;
      'aria-disabled'?: boolean;
    }) =>
      onPress ? (
        <div
          data-testid={testID}
          aria-disabled={ariaDisabled}
          role="button"
          tabIndex={0}
          onClick={() => onPress({ stopPropagation: () => {} })}
          onKeyDown={() => onPress({ stopPropagation: () => {} })}
        >
          {children}
        </div>
      ) : (
        <div data-testid={testID} aria-disabled={ariaDisabled}>
          {children}
        </div>
      ),
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('@onekeyhq/shared/src/utils/earnUtils', () => ({
  __esModule: true,
  default: { shouldSendEarnProtocolVault: () => true },
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DOTTED_UNDERLINE_PROPS: {
      textDecorationLine: 'underline',
      textDecorationStyle: 'dotted',
    },
  }),
);
jest.mock('../../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: ({ text }: { text?: { text: string } }) => (
    <span>{text?.text}</span>
  ),
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    bonus: 'Bonus',
    endsIn: 'Ends in',
    days: (count: number) => `${count} days`,
    maturity: 'Maturity',
    fixedRateEarlySale: 'Sold at the market price before maturity',
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
let mockApyParts: { bonus: string; bonusColor: string } | undefined;
jest.mock('../EarnProtocolDetails/mobile/yieldSegments.utils', () => ({
  buildHeadlineApyParts: () => mockApyParts,
  isYieldSheetAvailable: () => Boolean(mockApyParts),
}));
jest.mock('./earnRouter.utils', () => ({
  getEarnOfferTipText: (value?: string | null) => value ?? '',
}));
jest.mock('./EarnRouterOffer', () => ({
  getOfferSymbol: (_offer: unknown, symbol: string) => symbol,
}));

const vault = {
  kind: 'protocol',
  key: 'vault',
  apr: 4,
  isFixedRate: false,
  item: {
    provider: { name: 'morpho', vault: '0xvault' },
    network: { networkId: 'evm--1' },
  },
} as Extract<IEarnDesktopHoldOffer, { kind: 'protocol' }>;
const market = {
  kind: 'lending',
  key: 'market',
  apr: 3,
  isFixedRate: false,
} as IEarnDesktopHoldOffer;

it('names what is in a market as supplied, and in a vault as deposited (EARN-20)', () => {
  const view = render(
    <EarnOfferFacts
      offer={market}
      symbol="USDC"
      isShown={false}
      depositedFiatValue={12}
      onDetails={jest.fn()}
    />,
  );
  expect(screen.getByText('wallet.defi_asset_type_supplied')).toBeTruthy();
  expect(screen.queryByText('earn.deposited')).toBeNull();
  view.rerender(
    <EarnOfferFacts
      offer={vault}
      symbol="USDC"
      isShown={false}
      depositedFiatValue={12}
      onDetails={jest.fn()}
    />,
  );
  expect(screen.getByText('earn.deposited')).toBeTruthy();
  expect(screen.queryByText('wallet.defi_asset_type_supplied')).toBeNull();
});

it('keeps the way to the details page shut while a deposit runs (EARN-09)', () => {
  const onDetails = jest.fn();
  const view = render(
    <EarnOfferFacts
      offer={vault}
      symbol="USDC"
      isShown={false}
      onDetails={onDetails}
      disabled
    />,
  );
  const details = screen.getByTestId('earn-offer-details');
  expect(details.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(details);
  expect(onDetails).not.toHaveBeenCalled();
  view.rerender(
    <EarnOfferFacts
      offer={vault}
      symbol="USDC"
      isShown={false}
      onDetails={onDetails}
    />,
  );
  fireEvent.click(screen.getByTestId('earn-offer-details'));
  expect(onDetails).toHaveBeenCalledWith(vault);
});

describe("the card's line on getting the money out (VAULT-07)", () => {
  const proxy = jest.requireMock<{
    default: { serviceStaking?: { getProtocolDetailsV2: jest.Mock } };
  }>('@onekeyhq/kit/src/background/instance/backgroundApiProxy').default;
  const redemptionTip = {
    title: { text: 'About redemption' },
    description: { text: 'Redemption takes 7 days.' },
  };
  const vaultAt = (address: string) =>
    ({
      ...vault,
      key: address,
      item: { ...vault.item, provider: { name: 'morpho', vault: address } },
    }) as IEarnDesktopHoldOffer;
  const showFacts = async (
    offer: IEarnDesktopHoldOffer,
    detail: unknown,
    props: { isPhoneStrip?: boolean; depositedFiatValue?: number } = {},
  ) => {
    proxy.serviceStaking = {
      getProtocolDetailsV2: jest
        .fn()
        .mockResolvedValue(detail as IStakeEarnDetail),
    };
    render(
      <EarnOfferFacts
        offer={offer}
        symbol="USDC"
        isShown
        onDetails={jest.fn()}
        {...props}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
  };

  afterEach(() => {
    delete proxy.serviceStaking;
    mockApyParts = undefined;
  });

  // The strip's cell under its own title (D200, P410), not a bare value
  it('says it as the server words it for the vault, ahead of any tip', async () => {
    await showFacts(vaultAt('0xfact'), {
      facts: [
        { key: 'apy', title: { text: 'APY' }, value: { text: '4%' } },
        {
          key: 'withdraw',
          title: { text: 'Withdraw' },
          value: { text: ' Instant, any amount ' },
        },
      ],
      protocolTips: { tips: [redemptionTip] },
    });
    expect(screen.getByText('Withdraw')).toBeTruthy();
    expect(screen.getByText('Instant, any amount')).toBeTruthy();
    expect(screen.queryByTestId('earn-offer-note')).toBeNull();
  });

  it('keeps the redemption tip where the server names no way out', async () => {
    await showFacts(vaultAt('0xtip'), {
      facts: [
        { key: 'withdraw', title: { text: 'Withdraw' }, value: { text: ' ' } },
      ],
      protocolTips: { tips: [redemptionTip] },
    });
    // By its own title, whole; its words behind it (12-10)
    expect(screen.getByTestId('earn-offer-note').textContent).toBe(
      'About redemption',
    );
  });
});

describe("the strip under the phone's form (P410)", () => {
  const proxy = jest.requireMock<{
    default: { serviceStaking?: { getProtocolDetailsV2: jest.Mock } };
  }>('@onekeyhq/kit/src/background/instance/backgroundApiProxy').default;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const vaultAt = (address: string) =>
    ({
      ...vault,
      key: address,
      item: { ...vault.item, provider: { name: 'morpho', vault: address } },
    }) as IEarnDesktopHoldOffer;
  const bonusDetail = () => ({
    apyDetail: {
      button: {
        type: 'popup',
        data: {
          items: [],
          yieldSummary: {
            campaignEnd: { endTime: String(Date.now() + 46.5 * DAY_MS) },
          },
        },
      },
    },
  });
  const tipDetail = {
    protocolTips: {
      tips: [
        {
          title: { text: 'About redemption' },
          description: { text: 'Redemption takes 7 days.' },
        },
      ],
    },
  };
  const showFacts = async (
    offer: IEarnDesktopHoldOffer,
    detail: unknown,
    props: { isPhoneStrip?: boolean; depositedFiatValue?: number } = {},
  ) => {
    proxy.serviceStaking = {
      getProtocolDetailsV2: jest
        .fn()
        .mockResolvedValue(detail as IStakeEarnDetail),
    };
    render(
      <EarnOfferFacts
        offer={offer}
        symbol="USDC"
        isShown
        onDetails={jest.fn()}
        {...props}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
  };

  afterEach(() => {
    delete proxy.serviceStaking;
    mockApyParts = undefined;
  });

  it('puts the bonus and its end in one cell', async () => {
    mockApyParts = { bonus: '+1.49%', bonusColor: '$textSuccess' };
    await showFacts(vaultAt('0xbonus-phone'), bonusDetail(), {
      isPhoneStrip: true,
    });
    expect(screen.getByText('Bonus, 47 days')).toBeTruthy();
    expect(screen.queryByText('Ends in')).toBeNull();
  });

  it('keeps the end in a cell of its own beside the form', async () => {
    mockApyParts = { bonus: '+1.49%', bonusColor: '$textSuccess' };
    await showFacts(vaultAt('0xbonus-wide'), bonusDetail());
    expect(screen.getByText('Bonus')).toBeTruthy();
    expect(screen.getByText('Ends in')).toBeTruthy();
    expect(screen.getByText('47 days')).toBeTruthy();
  });

  it('drops the mark beside the figures: the strip opens the vault page', async () => {
    await showFacts(vaultAt('0xmark-phone'), tipDetail, {
      isPhoneStrip: true,
      depositedFiatValue: 20,
    });
    expect(screen.queryByTestId('earn-offer-note')).toBeNull();
  });

  it('keeps the point under the strip on the desktop design', async () => {
    await showFacts(vaultAt('0xmark-wide'), tipDetail, {
      depositedFiatValue: 20,
    });
    expect(screen.getByTestId('earn-offer-note')).toBeTruthy();
  });
});

describe('the point under the desktop strip (12-10)', () => {
  const proxy = jest.requireMock<{
    default: { serviceStaking?: { getProtocolDetailsV2: jest.Mock } };
  }>('@onekeyhq/kit/src/background/instance/backgroundApiProxy').default;
  const vaultAt = (address: string) =>
    ({
      ...vault,
      key: address,
      item: { ...vault.item, provider: { name: 'morpho', vault: address } },
    }) as IEarnDesktopHoldOffer;
  const tipDetail = {
    protocolTips: {
      tips: [
        {
          title: { text: 'About redemption' },
          description: {
            text: 'Redemption takes 7 days. Funds stay in the vault meanwhile.',
          },
        },
      ],
    },
  };
  const showFacts = async (
    offer: IEarnDesktopHoldOffer,
    props: {
      isPhoneStrip?: boolean;
      depositedFiatValue?: number;
      name?: string;
    } = {},
  ) => {
    proxy.serviceStaking = {
      getProtocolDetailsV2: jest
        .fn()
        .mockResolvedValue(tipDetail as unknown as IStakeEarnDetail),
    };
    render(
      <EarnOfferFacts
        offer={offer}
        symbol="USDC"
        isShown
        onDetails={jest.fn()}
        {...props}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
  };
  const note = () => screen.getByTestId('earn-offer-note');
  const strip = () => screen.getByTestId('earn-offer-details');

  afterEach(() => {
    delete proxy.serviceStaking;
  });

  it('reads in its own line beside the figures, its tip behind a dotted rule', async () => {
    await showFacts(vaultAt('0xnote-cells'), { depositedFiatValue: 20 });
    // The tip by its title, not its first sentence cut to a line (12-10)
    expect(note().textContent).toBe('About redemption');
    // Not in the strip, which goes to the offer's page
    expect(strip().contains(note())).toBe(false);
    expect(
      strip().compareDocumentPosition(note()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(note().getAttribute('data-decoration')).toBe('dotted');
    expect(note().closest('[data-tooltip]')).toBeTruthy();
  });

  it('names the offer in a strip with no figure, the point under it', async () => {
    await showFacts(vaultAt('0xnote-name'), { name: 'Morpho Alpha' });
    expect(strip().textContent).toBe('Morpho Alpha');
    expect(strip().contains(note())).toBe(false);
    expect(note().textContent).toBe('About redemption');
  });

  it("keeps the point in the phone strip's one line", async () => {
    await showFacts(vaultAt('0xnote-phone'), {
      isPhoneStrip: true,
      name: 'Morpho Alpha',
    });
    expect(strip().contains(note())).toBe(true);
    expect(screen.queryByText('Morpho Alpha')).toBeNull();
  });

  it("says a fixed rate's early sale plainly, with no tip behind it", async () => {
    const fixed = {
      kind: 'protocol',
      key: 'pt',
      apr: 5,
      isFixedRate: true,
      item: {
        provider: { name: 'pendle', vault: '0xpt', maturity: '30 Jan 2027' },
        network: { networkId: 'evm--1' },
      },
    } as IEarnDesktopHoldOffer;
    await showFacts(fixed);
    // The server's "30 Jan 2027", as the app shows a date
    expect(screen.getByText('01/30/2027')).toBeTruthy();
    expect(note().textContent).toBe('Sold at the market price before maturity');
    expect(strip().contains(note())).toBe(false);
    expect(note().getAttribute('data-decoration')).toBeNull();
    expect(note().closest('[data-tooltip]')).toBeNull();
  });
});
