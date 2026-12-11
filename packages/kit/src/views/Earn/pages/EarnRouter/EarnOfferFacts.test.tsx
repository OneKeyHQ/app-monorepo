/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { resetEarnExitRows } from './earnExitWays';
import {
  EarnOfferFacts,
  resetEarnOfferDetails,
  warmEarnOfferFacts,
} from './EarnOfferFacts';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
    formatDate: () => '30 Jan 2027',
  }),
}));
// The zone's height transition: what it is told when it has shut, and
// whether it still holds what it showed while it folds (as the real one)
let mockExitFolded: ((height: number) => void) | undefined;
let mockHoldsWhileFolding = false;
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    // Shut, it holds nothing
    HeightTransition: ({
      children,
      hide,
      onHeightDidAnimate,
    }: {
      children?: ReactNode;
      hide?: boolean;
      onHeightDidAnimate?: (height: number) => void;
    }) => {
      mockExitFolded = onHeightDidAnimate;
      return hide && !mockHoldsWhileFolding ? null : (
        <div data-fold={hide ? 'shut' : 'open'}>{children}</div>
      );
    },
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
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: {
    toastIfErrorDisable: (error: { autoToast?: boolean }) => {
      error.autoToast = false;
    },
  },
}));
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

// How the money comes back out, under the card's first row (12-11): each way
// the withdraw window itself quotes, when it arrives and what it costs
describe('the ways out in the card under the form', () => {
  type IService = {
    getProtocolDetailsV2: jest.Mock;
    getEarnAccount?: jest.Mock;
    getTransactionConfirmation?: jest.Mock;
  };
  const proxy = jest.requireMock<{ default: { serviceStaking?: IService } }>(
    '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  ).default;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const vaultAt = (address: string) =>
    ({
      ...vault,
      key: address,
      item: { ...vault.item, provider: { name: 'morpho', vault: address } },
    }) as IEarnDesktopHoldOffer;
  const twoWays = {
    withdrawPath: {
      type: 'confirm',
      data: {
        confirmBoxes: [
          {
            withdrawType: 'queued',
            title: { text: 'Queued withdrawal' },
            description: { text: '1 USDC' },
            subtitle: { text: 'Claimable in ~ 7 day(s)' },
            subtitleDescription: {
              text: 'No withdrawal fee',
              color: '$textSuccess',
            },
          },
          {
            withdrawType: 'instant',
            title: { text: 'Instant withdrawal' },
            description: { text: '0.995 USDC' },
            subtitle: { text: 'Receive immediately' },
            subtitleDescription: { text: '0.5% fee by provider' },
          },
        ],
      },
    },
  };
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
  const showFacts = async (
    offer: IEarnDesktopHoldOffer,
    {
      detail = {},
      quote,
      quoteError,
      ...props
    }: {
      detail?: unknown;
      quote?: unknown;
      quoteError?: Error;
      isPhoneStrip?: boolean;
      depositedFiatValue?: number;
      name?: string;
      accountId?: string;
    } = {},
  ) => {
    const getTransactionConfirmation = jest.fn();
    if (quoteError) getTransactionConfirmation.mockRejectedValue(quoteError);
    else getTransactionConfirmation.mockResolvedValue(quote ?? {});
    proxy.serviceStaking = {
      getProtocolDetailsV2: jest
        .fn()
        .mockResolvedValue(detail as IStakeEarnDetail),
      getEarnAccount: jest.fn().mockResolvedValue({ accountAddress: '0xme' }),
      getTransactionConfirmation,
    };
    render(
      <EarnOfferFacts
        offer={offer}
        symbol="USDC"
        isShown
        accountId="hd-1--evm"
        onDetails={jest.fn()}
        {...props}
      />,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    return getTransactionConfirmation;
  };
  const strip = () => screen.getByTestId('earn-offer-details');
  const exit = () => screen.getByTestId('earn-offer-exit');

  beforeEach(() => {
    resetEarnExitRows();
  });
  afterEach(() => {
    delete proxy.serviceStaking;
    mockApyParts = undefined;
    mockHoldsWhileFolding = false;
  });
  const settle = () =>
    act(async () => {
      for (let tick = 0; tick < 12; tick += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
  const drawShown = (offer: IEarnDesktopHoldOffer) => (
    <EarnOfferFacts
      offer={offer}
      symbol="USDC"
      isShown
      accountId="hd-1--evm"
      onDetails={jest.fn()}
    />
  );

  it('keeps its lines while it folds away, and lets them go once it is shut', async () => {
    mockHoldsWhileFolding = true;
    proxy.serviceStaking = {
      getProtocolDetailsV2: jest.fn().mockResolvedValue({} as IStakeEarnDetail),
      getEarnAccount: jest.fn().mockResolvedValue({ accountAddress: '0xme' }),
      getTransactionConfirmation: jest.fn(
        async ({ vault: address }: { vault: string }) =>
          address === '0xfold-from' ? twoWays : {},
      ),
    };
    const view = render(drawShown(vaultAt('0xfold-from')));
    await settle();
    expect(exit().parentElement?.getAttribute('data-fold')).toBe('open');
    // Another offer is picked, with no way out quoted: the zone shuts over
    // the lines it showed, which leave with its edge and not ahead of it
    view.rerender(drawShown(vaultAt('0xfold-to')));
    await settle();
    expect(exit().textContent).toContain('Receive immediately');
    expect(exit().parentElement?.getAttribute('data-fold')).toBe('shut');
    act(() => mockExitFolded?.(0));
    expect(screen.queryByTestId('earn-offer-exit')).toBeNull();
  });

  it('reads the card under the pointer ahead, so a pick shows it whole at once', async () => {
    resetEarnOfferDetails();
    const getProtocolDetailsV2 = jest
      .fn()
      .mockResolvedValue({} as IStakeEarnDetail);
    const getTransactionConfirmation = jest.fn().mockResolvedValue(twoWays);
    proxy.serviceStaking = {
      getProtocolDetailsV2,
      getEarnAccount: jest.fn().mockResolvedValue({ accountAddress: '0xme' }),
      getTransactionConfirmation,
    };
    const offer = vaultAt('0xwarm');
    const warm = () =>
      warmEarnOfferFacts({
        offer,
        symbol: 'USDC',
        accountId: 'hd-1--evm',
        locale: 'en-US',
      });
    warm();
    // Under the pointer again before it is read: asked once
    warm();
    await settle();
    expect(getProtocolDetailsV2).toHaveBeenCalledTimes(1);
    expect(getTransactionConfirmation).toHaveBeenCalledTimes(1);
    render(drawShown(offer));
    // There at the card's first frame, and nothing more is asked
    expect(exit().textContent).toContain('Receive immediately');
    await settle();
    expect(getProtocolDetailsV2).toHaveBeenCalledTimes(1);
    expect(getTransactionConfirmation).toHaveBeenCalledTimes(1);
  });

  it('reads nothing ahead for a market or a fixed rate, and says nothing of a page it could not read', async () => {
    resetEarnOfferDetails();
    const failure = Object.assign(new Error('down'), { autoToast: true });
    const getProtocolDetailsV2 = jest.fn().mockRejectedValue(failure);
    const getEarnAccount = jest
      .fn()
      .mockResolvedValue({ accountAddress: '0xme' });
    proxy.serviceStaking = {
      getProtocolDetailsV2,
      getEarnAccount,
      getTransactionConfirmation: jest.fn().mockResolvedValue({}),
    };
    const ahead = (offer: IEarnDesktopHoldOffer) =>
      warmEarnOfferFacts({
        offer,
        symbol: 'USDC',
        accountId: 'hd-1--evm',
        locale: 'en-US',
      });
    ahead(market);
    ahead({
      ...vaultAt('0xfixed'),
      isFixedRate: true,
    } as IEarnDesktopHoldOffer);
    expect(getProtocolDetailsV2).not.toHaveBeenCalled();
    expect(getEarnAccount).not.toHaveBeenCalled();
    ahead(vaultAt('0xdown'));
    await settle();
    expect(getProtocolDetailsV2).toHaveBeenCalledTimes(1);
    expect(failure.autoToast).toBe(false);
  });

  it('lists each way with its time and its cost, as the withdraw window quotes them', async () => {
    const quote = await showFacts(vaultAt('0xways'), {
      quote: twoWays,
      depositedFiatValue: 20,
    });
    // Asked as the withdraw window asks, for the account on the offer's
    // network and no amount in particular
    expect(quote).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        provider: 'morpho',
        symbol: 'USDC',
        vault: '0xways',
        accountAddress: '0xme',
        action: 'unstake',
      }),
    );
    expect(exit().textContent).toBe(
      [
        'global.withdraw',
        'Claimable in ~ 7 day(s)',
        'No withdrawal fee',
        'Receive immediately',
        '0.5% fee by provider',
      ].join(''),
    );
    // What an amount would bring is the withdraw window's to say
    expect(screen.queryByText('0.995 USDC')).toBeNull();
    // Under the row that goes to the offer's page, in the same card, and
    // read where it is: no press of its own
    const card = screen.getByTestId('earn-offer-card');
    expect(card.contains(strip())).toBe(true);
    expect(card.contains(exit())).toBe(true);
    expect(strip().contains(exit())).toBe(false);
    expect(
      strip().compareDocumentPosition(exit()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('names the offer in its row where it has no figure, the ways out under it', async () => {
    await showFacts(vaultAt('0xways-name'), {
      quote: twoWays,
      name: 'Morpho Alpha',
    });
    expect(strip().textContent).toBe('Morpho Alpha');
    expect(exit().textContent).toContain('Receive immediately');
  });

  it("shows a staking protocol's wait from its rules where it has one way out", async () => {
    await showFacts(vaultAt('0xperiod'), {
      quote: { rewards: [{ title: { text: '1 ETH' } }] },
      detail: {
        rules: {
          title: { text: 'Rules' },
          items: [
            {
              title: { text: 'earn.unstaking_period' },
              description: { text: 'Up to 4 days' },
            },
            {
              title: { text: 'Min. deposit' },
              description: { text: '0.01 ETH' },
            },
          ],
        },
      },
    });
    expect(exit().textContent).toBe('earn.unstaking_periodUp to 4 days');
  });

  it('shows nothing where no way out is quoted, and says nothing of a quote that failed', async () => {
    await showFacts(vaultAt('0xnone'), { quote: {} });
    expect(screen.queryByTestId('earn-offer-exit')).toBeNull();
    cleanup();
    const failed = Object.assign(new Error('Internal server error'), {
      autoToast: true,
    });
    await showFacts(vaultAt('0xfailed'), { quoteError: failed });
    expect(screen.queryByTestId('earn-offer-exit')).toBeNull();
    // Read ahead of any press: its failure is not the user's to hear
    expect(failed.autoToast).toBe(false);
  });

  it('asks for nothing without an account, and keeps a tip out of the card', async () => {
    const quote = await showFacts(vaultAt('0xguest'), {
      accountId: '',
      quote: twoWays,
      detail: {
        protocolTips: {
          tips: [
            {
              title: { text: 'About redemption' },
              description: { text: 'Redemption takes 7 days.' },
            },
          ],
        },
      },
    });
    expect(quote).not.toHaveBeenCalled();
    expect(screen.queryByTestId('earn-offer-exit')).toBeNull();
    expect(screen.queryByText('About redemption')).toBeNull();
  });

  // The strip's cell under its own title (D200, P410), not a bare value
  it("says it as the server words it for the vault where it sends the strip's fact, in the ways' place", async () => {
    await showFacts(vaultAt('0xfact'), {
      quote: twoWays,
      detail: {
        facts: [
          { key: 'apy', title: { text: 'APY' }, value: { text: '4%' } },
          {
            key: 'withdraw',
            title: { text: 'Withdraw' },
            value: { text: ' Instant, any amount ' },
          },
        ],
      },
    });
    expect(screen.getByText('Withdraw')).toBeTruthy();
    expect(screen.getByText('Instant, any amount')).toBeTruthy();
    expect(screen.queryByTestId('earn-offer-exit')).toBeNull();
  });

  it("says a fixed rate's early sale in the same place, with no quote asked", async () => {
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
    const quote = await showFacts(fixed);
    // The server's "30 Jan 2027", as the app shows a date
    expect(screen.getByText('01/30/2027')).toBeTruthy();
    expect(exit().textContent).toBe(
      'global.withdrawSold at the market price before maturity',
    );
    expect(strip().contains(exit())).toBe(false);
    expect(quote).not.toHaveBeenCalled();
  });

  it('puts the bonus and its end in one cell under the phone form (P410), the ways out under the row there too', async () => {
    mockApyParts = { bonus: '+1.49%', bonusColor: '$textSuccess' };
    await showFacts(vaultAt('0xbonus-phone'), {
      detail: bonusDetail(),
      quote: twoWays,
      isPhoneStrip: true,
    });
    expect(screen.getByText('Bonus, 47 days')).toBeTruthy();
    expect(screen.queryByText('Ends in')).toBeNull();
    expect(exit().textContent).toContain('Claimable in ~ 7 day(s)');
  });

  it('keeps the end in a cell of its own beside the form', async () => {
    mockApyParts = { bonus: '+1.49%', bonusColor: '$textSuccess' };
    await showFacts(vaultAt('0xbonus-wide'), { detail: bonusDetail() });
    expect(screen.getByText('Bonus')).toBeTruthy();
    expect(screen.getByText('Ends in')).toBeTruthy();
    expect(screen.getByText('47 days')).toBeTruthy();
  });
});
