/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import { PROTOCOL_TIPS_FOLD_MS } from '../../components/ProtocolTipsFold';

import {
  EarnOfferFacts,
  resetEarnOfferDetails,
  warmEarnOfferFacts,
} from './EarnOfferFacts';
import {
  EarnOfferPreviewProvider,
  usePublishEarnOfferPreview,
} from './EarnOfferPreview';

import type { IEarnDesktopHoldOffer } from '../../components/desktopHome/earnDesktopHome.utils';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
    formatDate: () => '30 Jan 2027',
  }),
}));
type ILayout = (event: { nativeEvent: { layout: { height: number } } }) => void;
// What each box is laid out by, as the screen would tell it
const mockLayouts = new WeakMap<Element, ILayout>();
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    id,
    role,
    height,
    onPress,
    onLayout,
    'aria-disabled': ariaDisabled,
    'aria-expanded': ariaExpanded,
    'aria-hidden': ariaHidden,
  }: {
    children?: ReactNode;
    testID?: string;
    id?: string;
    role?: string;
    height?: number;
    onPress?: (event: { stopPropagation: () => void }) => void;
    onLayout?: ILayout;
    'aria-disabled'?: boolean;
    'aria-expanded'?: boolean;
    'aria-hidden'?: boolean;
  }) => (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={(node) => {
        if (node && onLayout) mockLayouts.set(node, onLayout);
      }}
      data-testid={testID}
      id={id}
      role={onPress ? 'button' : role}
      tabIndex={onPress ? 0 : undefined}
      data-pressable={onPress ? 'yes' : undefined}
      data-height={height}
      aria-disabled={ariaDisabled}
      aria-expanded={ariaExpanded}
      aria-hidden={ariaHidden}
      onClick={
        onPress
          ? (event) => {
              // A press on a part with a press of its own is its alone
              event.stopPropagation();
              onPress({ stopPropagation: () => {} });
            }
          : undefined
      }
      onKeyDown={
        onPress ? () => onPress({ stopPropagation: () => {} }) : undefined
      }
    >
      {children}
    </div>
  );
  return {
    // Shut, it still holds what it showed, as the real one does while its
    // edge comes up
    HeightTransition: ({
      children,
      hide,
    }: {
      children?: ReactNode;
      hide?: boolean;
    }) => <div data-fold={hide ? 'shut' : 'open'}>{children}</div>,
    Skeleton: () => <i data-testid="pending-position" />,
    Icon: ({ name }: { name: string }) => <i data-icon={name} />,
    Image: () => null,
    SizableText: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
    Stack: Box,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <div data-tooltip="trigger">{renderTrigger}</div>
    ),
    XStack: Box,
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
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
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
  EarnText: ({
    text,
    numberOfLines,
  }: {
    text?: { text: string };
    numberOfLines?: number;
  }) => <span data-lines={numberOfLines}>{text?.text}</span>,
}));
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    bonus: 'Bonus',
    endsIn: 'Ends in',
    days: (count: number) => `${count} days`,
    maturity: 'Maturity',
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
let mockApyParts: { bonus: string; bonusColor: string } | undefined;
// A page with no yield sheet has no bonus to show
jest.mock('../EarnProtocolDetails/mobile/yieldSegments.utils', () => ({
  buildHeadlineApyParts: (items?: unknown) =>
    items ? mockApyParts : undefined,
  isYieldSheetAvailable: (popup?: unknown) => Boolean(popup && mockApyParts),
}));
jest.mock('./EarnRouterOffer', () => ({
  getOfferSymbol: (_offer: unknown, symbol: string) => symbol,
  getOfferWaitLabel: () => 'Up to 2 days',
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

it('only reserves the deposit cell while its balance is pending', () => {
  const facts = (
    value: 'pending' | number | undefined,
    showsPendingDeposit = true,
  ) => (
    <EarnOfferFacts
      offer={vault}
      symbol="USDC"
      isShown={false}
      showsPendingDeposit={showsPendingDeposit}
      depositedFiatValue={value}
      onDetails={jest.fn()}
    />
  );
  const view = render(facts('pending', false));
  expect(screen.queryByTestId('pending-position')).toBeNull();
  view.rerender(facts('pending'));
  expect(screen.getAllByTestId('pending-position')).toHaveLength(2);
  for (const value of [0, undefined, 12]) {
    view.rerender(facts(value));
    expect(screen.queryByTestId('pending-position')).toBeNull();
    expect(Boolean(screen.queryByText('earn.deposited'))).toBe(value === 12);
  }
});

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

// Under the card's first row, the offer's lead tip as its page shows it shut
// (12-11): its title and two lines of its text, opened whole in place
describe('the lead tip in the card under the form', () => {
  type IService = { getProtocolDetailsV2: jest.Mock };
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
  const REDEMPTION =
    'Flash Unstake pays out at once for a 0.5% penalty. Normal Unstake is free and takes 7 days.';
  const twoTips = {
    protocolTips: {
      tips: [
        {
          title: { text: 'About yield' },
          description: { text: 'Yield accrues in the share price.' },
        },
        {
          title: { text: 'About redemption' },
          description: { text: REDEMPTION },
          showDefault: true,
        },
      ],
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
  const settle = () =>
    act(async () => {
      for (let tick = 0; tick < 12; tick += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }
    });
  const draw = (
    offer: IEarnDesktopHoldOffer,
    props: {
      isPhoneStrip?: boolean;
      hideWithdrawalFact?: boolean;
      depositedFiatValue?: number;
      name?: string;
      onDetails?: () => void;
    } = {},
  ) => (
    <EarnOfferFacts
      offer={offer}
      symbol="USDC"
      isShown
      onDetails={jest.fn()}
      {...props}
    />
  );
  const showFacts = async (
    offer: IEarnDesktopHoldOffer,
    {
      detail = {},
      ...props
    }: { detail?: unknown } & Parameters<typeof draw>[1] = {},
  ) => {
    const getProtocolDetailsV2 = jest
      .fn()
      .mockResolvedValue(detail as IStakeEarnDetail);
    proxy.serviceStaking = { getProtocolDetailsV2 };
    const view = render(draw(offer, props));
    await settle();
    return { view, getProtocolDetailsV2 };
  };
  const strip = () => screen.getByTestId('earn-offer-details');
  const zone = () => screen.getByTestId('earn-offer-tips');
  const toggle = () => screen.getByTestId('earn-offer-tips-toggle');
  // The text in sight, not its copy that is only measured
  const shownText = (text: string) =>
    screen
      .getAllByText(text)
      .filter((node) => !node.closest('[aria-hidden="true"]'));
  const layOut = (node: Element | null | undefined, height: number) => {
    const handler = node ? mockLayouts.get(node) : undefined;
    // Something is laid out there
    expect(handler).toBeDefined();
    act(() => handler?.({ nativeEvent: { layout: { height } } }));
  };
  // The text's own box, and the box of its whole copy
  const cutBox = (text: string) => shownText(text)[0].parentElement;
  const wholeBox = () => zone().querySelector('[aria-hidden="true"]');

  beforeEach(() => {
    resetEarnOfferDetails();
  });
  afterEach(() => {
    delete proxy.serviceStaking;
    mockApyParts = undefined;
    jest.useRealTimers();
  });

  it('shows catalog withdrawal facts and the active confirmation without a detail read', async () => {
    const offer: IEarnDesktopHoldOffer = {
      ...vault,
      catalogOffer: {
        kind: 'protocol',
        offerId: 'test',
        logoURI: '',
        networkId: 'evm--1',
        provider: 'morpho',
        symbol: 'USDC',
        token: { address: '0xtoken', decimals: 6 },
        rate: { kind: 'apy', value: '4' },
        actions: ['deposit'],
        tvlFiatValue: null,
        withdrawal: [
          { kind: 'instant' },
          { kind: 'queue', waitSeconds: 86_401 },
        ],
      },
    };
    const getProtocolDetailsV2 = jest.fn();
    proxy.serviceStaking = { getProtocolDetailsV2 };
    function Form() {
      usePublishEarnOfferPreview(twoTips);
      return null;
    }
    warmEarnOfferFacts({ offer, symbol: 'USDC' });
    const drawCatalog = (hideWithdrawalFact: boolean) => (
      <EarnOfferPreviewProvider>
        <Form />
        {draw(offer, { hideWithdrawalFact })}
      </EarnOfferPreviewProvider>
    );
    const view = render(drawCatalog(true));
    await settle();
    expect(strip().textContent).not.toContain('global.withdraw');
    expect(strip().textContent).not.toContain('content__fast');
    expect(toggle().textContent).toBe('About redemption');
    view.rerender(drawCatalog(false));
    expect(getProtocolDetailsV2).not.toHaveBeenCalled();
    expect(strip().textContent).toContain('Up to 2 days');
    expect(toggle().textContent).toBe('About redemption');
  });

  it("shows the page's lead tip under the row: its title on a line, its text on two", async () => {
    await showFacts(vaultAt('0xtips'), {
      detail: twoTips,
      depositedFiatValue: 20,
    });
    // The flagged tip leads, as on the vault page; the others stay there
    expect(toggle().textContent).toBe('About redemption');
    expect(shownText(REDEMPTION)).toHaveLength(1);
    expect(shownText(REDEMPTION)[0].getAttribute('data-lines')).toBe('2');
    expect(screen.queryByText('About yield')).toBeNull();
    // Under the row that goes to the offer's page, in the same card
    const card = screen.getByTestId('earn-offer-card');
    expect(card.contains(strip())).toBe(true);
    expect(card.contains(zone())).toBe(true);
    expect(strip().contains(zone())).toBe(false);
    expect(
      strip().compareDocumentPosition(zone()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('leads with the first tip where none is flagged', async () => {
    await showFacts(vaultAt('0xfirst'), {
      detail: {
        protocolTips: {
          tips: twoTips.protocolTips.tips.map((item) => ({
            ...item,
            showDefault: false,
          })),
        },
      },
    });
    expect(toggle().textContent).toBe('About yield');
  });

  it('opens the tip whole where it is at a press, and shuts it at a press on its title', async () => {
    const onDetails = jest.fn();
    await showFacts(vaultAt('0xopen'), { detail: twoTips, onDetails });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    // Shut, all of it takes the press
    fireEvent.click(shownText(REDEMPTION)[0]);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(shownText(REDEMPTION)[0].getAttribute('data-lines')).toBeNull();
    // The one tip, whole: the others are on the offer's page
    expect(screen.queryByText('About yield')).toBeNull();
    // Opened, the text is read and its links followed: a press on it shuts
    // nothing
    fireEvent.click(shownText(REDEMPTION)[0]);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(shownText(REDEMPTION)[0].getAttribute('data-lines')).toBe('2');
    // None of it went to the offer's page
    expect(onDetails).not.toHaveBeenCalled();
  });

  it('keeps the text whole while it shuts, and cuts it once its edge is up', async () => {
    await showFacts(vaultAt('0xfold'), { detail: twoTips });
    jest.useFakeTimers();
    // Laid out shut: the fold knows where it ends
    layOut(zone().parentElement, 84);
    fireEvent.click(zone());
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(shownText(REDEMPTION)[0].getAttribute('data-lines')).toBeNull();
    expect(zone().parentElement?.getAttribute('data-height')).toBe('84');
    act(() => jest.advanceTimersByTime(PROTOCOL_TIPS_FOLD_MS + 60));
    expect(shownText(REDEMPTION)[0].getAttribute('data-lines')).toBe('2');
    expect(zone().parentElement?.getAttribute('data-height')).toBeNull();
  });

  it('takes no press and shows no mark where the text is whole in its two lines', async () => {
    await showFacts(vaultAt('0xshort'), { detail: twoTips });
    expect(zone().querySelector('[data-icon]')).toBeTruthy();
    layOut(cutBox(REDEMPTION), 40);
    layOut(wholeBox(), 40);
    expect(zone().querySelector('[data-icon]')).toBeNull();
    expect(zone().getAttribute('data-pressable')).toBeNull();
    expect(toggle().getAttribute('role')).toBeNull();
    expect(toggle().getAttribute('aria-expanded')).toBeNull();
    fireEvent.click(shownText(REDEMPTION)[0]);
    expect(shownText(REDEMPTION)[0].getAttribute('data-lines')).toBe('2');
    // A longer text over the same width is one to open again
    layOut(wholeBox(), 100);
    expect(zone().querySelector('[data-icon]')).toBeTruthy();
    expect(toggle().getAttribute('role')).toBe('button');
  });

  it('shows no tip where the page has none, and reads no page for a market', async () => {
    await showFacts(vaultAt('0xnone'), { depositedFiatValue: 20 });
    expect(screen.queryByTestId('earn-offer-tips')).toBeNull();
    const { getProtocolDetailsV2 } = await showFacts(market);
    expect(getProtocolDetailsV2).not.toHaveBeenCalled();
    expect(screen.queryByTestId('earn-offer-tips')).toBeNull();
  });

  it('names the offer in its row where it has no figure, its tip under it', async () => {
    await showFacts(vaultAt('0xname'), {
      detail: twoTips,
      name: 'Morpho Alpha',
    });
    expect(strip().textContent).toBe('Morpho Alpha');
    expect(toggle().textContent).toBe('About redemption');
  });

  it('keeps the tip while the zone shuts for an offer with none, and starts the next one shut', async () => {
    const details: Record<string, unknown> = {
      '0xfrom': twoTips,
      '0xnone': {},
      '0xnext': {
        protocolTips: {
          tips: [
            {
              title: { text: 'About risk' },
              description: { text: 'The curator sets the markets.' },
            },
          ],
        },
      },
    };
    proxy.serviceStaking = {
      getProtocolDetailsV2: jest.fn(
        async ({ vault: address }: { vault: string }) => details[address],
      ),
    };
    const view = render(draw(vaultAt('0xfrom')));
    await settle();
    fireEvent.click(zone());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    // Another offer, with no tip: the zone shuts over the words it showed,
    // which leave with its edge and not ahead of it
    jest.useFakeTimers();
    view.rerender(draw(vaultAt('0xnone')));
    await settle();
    expect(toggle().textContent).toBe('About redemption');
    expect(zone().closest('[data-fold]')?.getAttribute('data-fold')).toBe(
      'shut',
    );
    act(() => jest.advanceTimersByTime(PROTOCOL_TIPS_FOLD_MS + 60));
    expect(screen.queryByTestId('earn-offer-tips')).toBeNull();
    // The next offer's tip grows in shut, whatever the last one was
    view.rerender(draw(vaultAt('0xnext')));
    await settle();
    expect(toggle().textContent).toBe('About risk');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('reads the card under the pointer ahead, so a pick shows it whole at once', async () => {
    const getProtocolDetailsV2 = jest
      .fn()
      .mockResolvedValue(twoTips as IStakeEarnDetail);
    proxy.serviceStaking = { getProtocolDetailsV2 };
    const offer = vaultAt('0xwarm');
    warmEarnOfferFacts({ offer, symbol: 'USDC' });
    // Under the pointer again before it is read: asked once
    warmEarnOfferFacts({ offer, symbol: 'USDC' });
    await settle();
    expect(getProtocolDetailsV2).toHaveBeenCalledTimes(1);
    render(draw(offer));
    // There at the card's first frame, and nothing more is asked
    expect(toggle().textContent).toBe('About redemption');
    await settle();
    expect(getProtocolDetailsV2).toHaveBeenCalledTimes(1);
  });

  it('reads nothing ahead for a market, and says nothing of a page it could not read', async () => {
    const failure = Object.assign(new Error('down'), { autoToast: true });
    const getProtocolDetailsV2 = jest.fn().mockRejectedValue(failure);
    proxy.serviceStaking = { getProtocolDetailsV2 };
    warmEarnOfferFacts({ offer: market, symbol: 'USDC' });
    expect(getProtocolDetailsV2).not.toHaveBeenCalled();
    warmEarnOfferFacts({ offer: vaultAt('0xdown'), symbol: 'USDC' });
    await settle();
    expect(getProtocolDetailsV2).toHaveBeenCalledTimes(1);
    // Read ahead of any press: its failure is not the user's to hear
    expect(failure.autoToast).toBe(false);
  });

  // The strip's cell under its own title (D200, P410), not a bare value
  it("says the way out as the server words it for the vault where it sends the strip's fact, the tip under it", async () => {
    const offer = vaultAt('0xfact');
    const { view } = await showFacts(offer, {
      detail: {
        ...twoTips,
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
    const onDetails = jest.fn();
    view.rerender(
      draw(offer, { isPhoneStrip: true, hideWithdrawalFact: true, onDetails }),
    );
    expect(screen.queryByText('Withdraw')).toBeNull();
    expect(screen.queryByText('Instant, any amount')).toBeNull();
    expect(toggle().textContent).toBe('About redemption');
    fireEvent.click(strip());
    expect(onDetails).toHaveBeenCalledWith(offer);
  });

  it("reads a fixed rate's page for its tip alone: its row keeps its maturity and takes no figure from the page", async () => {
    mockApyParts = { bonus: '+1.49%', bonusColor: '$textSuccess' };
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
    const { getProtocolDetailsV2 } = await showFacts(fixed, {
      detail: {
        ...bonusDetail(),
        protocolTips: {
          tips: [
            {
              title: { text: 'About the underlying asset' },
              description: { text: 'PT redeems 1:1 at maturity.' },
            },
          ],
        },
        facts: [
          {
            key: 'withdraw',
            title: { text: 'Withdraw' },
            value: { text: 'At maturity' },
          },
        ],
      },
    });
    expect(getProtocolDetailsV2).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'pendle', vault: '0xpt' }),
    );
    // The server's "30 Jan 2027", as the app shows a date
    expect(screen.getByText('01/30/2027')).toBeTruthy();
    expect(screen.queryByText('Bonus')).toBeNull();
    expect(screen.queryByText('At maturity')).toBeNull();
    expect(toggle().textContent).toBe('About the underlying asset');
    expect(strip().contains(zone())).toBe(false);
  });

  it('puts the bonus and its end in one cell under the phone form (P410), the tip under the row there too', async () => {
    mockApyParts = { bonus: '+1.49%', bonusColor: '$textSuccess' };
    await showFacts(vaultAt('0xbonus-phone'), {
      detail: { ...bonusDetail(), ...twoTips },
      isPhoneStrip: true,
    });
    expect(screen.getByText('Bonus, 47 days')).toBeTruthy();
    expect(screen.queryByText('Ends in')).toBeNull();
    expect(toggle().textContent).toBe('About redemption');
  });

  it('keeps the end in a cell of its own beside the form', async () => {
    mockApyParts = { bonus: '+1.49%', bonusColor: '$textSuccess' };
    await showFacts(vaultAt('0xbonus-wide'), { detail: bonusDetail() });
    expect(screen.getByText('Bonus')).toBeTruthy();
    expect(screen.getByText('Ends in')).toBeTruthy();
    expect(screen.getByText('47 days')).toBeTruthy();
  });
});
