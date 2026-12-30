/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen, within } from '@testing-library/react';

import type { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IBorrowMarketItem,
  IBorrowReserveItem,
} from '@onekeyhq/shared/types/staking';

import { withLendingMarketPositions } from '../mobile/earnLendingPositions';
import { buildEarnPortfolioView } from '../mobile/earnPositionModel';

import { HoldingSectionsTable } from './EarnPositionDesktopBlock';

import type { IEarnDesktopAccountMarket } from '../../../components/desktopHome/useEarnDesktopHomeData';

const mockPushToBorrowManagePosition = jest.fn<void, [unknown]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    width,
  }: {
    children?: ReactNode;
    width?: number | string;
  }) => <div data-width={width}>{children}</div>;
  return {
    // The stand-in's own exports (the scale the token sizes read) stay
    ...jest.requireActual<Record<string, unknown>>('@onekeyhq/components'),
    Button: ({
      children,
      testID,
      disabled,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      disabled?: boolean;
      onPress?: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/borrowUtils', () => ({
  BorrowNavigation: {
    pushToBorrowManagePosition: (_navigation: unknown, params: unknown) =>
      mockPushToBorrowManagePosition(params),
  },
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock(
  '@onekeyhq/kit/src/components/DeFi/defiPortfolioDetailStyleUtils',
  () => ({ DEFI_PORTFOLIO_DETAIL_POSITION_NAME_COLOR: '$text' }),
);
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/BorrowBonusTooltip',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/borrowOverview.utils',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/BorrowTableList/CollateralBadge',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/CollateralSwitchCell',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowEModeStatus',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewards', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useBorrowRewardsClaimDialog',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/DeFiListBlock/ProtocolAssetBalanceText',
  () => ({ ProtocolAssetBalanceText: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({}),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('../../../components/PortfolioTabContent', () => ({}));
jest.mock(
  '../../../components/desktopHome/EarnAccountMarketsError',
  () => ({}),
);
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => undefined,
}));
jest.mock('../EarnPositionHealthFactorRow', () => ({}));
jest.mock('../mobile/EarnActivationReveal', () => ({}));
jest.mock('../mobile/EarnPositionCard', () => ({}));

/** One account's answer for one Aave market where it supplies weETH */
function entryOf({
  name,
  networkId,
  marketAddress,
  accountId,
  reserveAddress,
  supplyDisabled,
}: {
  name: string;
  networkId: string;
  marketAddress: string;
  accountId: string;
  reserveAddress: string;
  /** undefined: the market doesn't list the reserve for supplying */
  supplyDisabled?: boolean;
}): IEarnDesktopAccountMarket {
  const token = {
    networkId,
    address: reserveAddress,
    symbol: 'weETH',
    logoURI: 'weeth.png',
    decimals: 18,
  };
  const amount = {
    number: '0.0138',
    fiatValue: '40',
    title: { text: '0.0138' },
    description: { text: '$40' },
  };
  return {
    market: {
      provider: 'aave',
      networkId,
      name,
      logoURI: 'aave.png',
      marketAddress,
      network: { networkId, name: networkId, logoURI: '' },
    } as IBorrowMarketItem,
    accountId,
    accountAddress: '0xowner',
    reserves: {
      supplied: {
        assets: [{ reserveAddress, token, suppliedAmount: amount }],
      },
      borrowed: { assets: [] },
      supply: {
        assets:
          supplyDisabled === undefined
            ? []
            : [
                {
                  reserveAddress,
                  token,
                  walletBalance: { ...amount, number: '0', fiatValue: '0' },
                  supplyButton: {
                    type: 'supply',
                    disabled: supplyDisabled,
                    text: { text: 'Supply' },
                  },
                },
              ],
      },
      borrow: { assets: [] },
    } as unknown as IBorrowReserveItem,
  };
}

const CORE = {
  name: 'Aave Core Market',
  networkId: 'evm--1',
  marketAddress: '0xcore',
  accountId: 'eth-account',
  reserveAddress: '0xweeth',
};
const PRIME = { ...CORE, name: 'Aave Prime Market', marketAddress: '0xprime' };
const ARBITRUM = {
  name: 'Aave Arbitrum Market',
  networkId: 'evm--42161',
  marketAddress: '0xarbitrum',
  accountId: 'arb-account',
  reserveAddress: '0xarbweeth',
};

/** The market's rows as the wide My portfolio draws them */
function renderTables(entries: IEarnDesktopAccountMarket[]) {
  const { protocols } = buildEarnPortfolioView({
    response: withLendingMarketPositions({
      response: { positions: {}, protocolSummaries: [], errors: [] },
      entries,
      indexedAccountId: 'indexed',
      supply: { isCurrent: true },
    }),
    translate: (id: ETranslations) => id as string,
  });
  render(
    <>
      {protocols
        .flatMap((protocol) => protocol.positions)
        .map((card) => (
          <section
            key={card.key}
            data-testid={card.source.earn.manage.vault ?? ''}
          >
            <HoldingSectionsTable position={card} hasLendingRewards={false} />
          </section>
        ))}
    </>,
  );
}
type IRowActionName = 'supply' | 'withdraw';
const testIDOf = (action: IRowActionName) =>
  `earn-portfolio-lending-${action}-weETH`;
const button = (marketAddress: string, action: IRowActionName) =>
  within(screen.getByTestId(marketAddress)).queryByTestId<HTMLButtonElement>(
    testIDOf(action),
  );
const press = (marketAddress: string, action: IRowActionName) =>
  fireEvent.click(
    within(screen.getByTestId(marketAddress)).getByTestId(testIDOf(action)),
  );
/** What the window of a row is opened with, whatever its action */
const targetOf = ({
  networkId,
  marketAddress,
  accountId,
  reserveAddress,
}: typeof CORE) => ({
  accountId,
  indexedAccountId: 'indexed',
  networkId,
  provider: 'aave',
  marketAddress,
  reserveAddress,
  symbol: 'weETH',
});

beforeEach(() => {
  jest.clearAllMocks();
});

// OK-69316: an Aave supply's row had Withdraw and the collateral switch, and
// no way to add to it
it("opens the Supply form of the row's own account, network, market and reserve", () => {
  const markets = [CORE, PRIME, ARBITRUM];
  renderTables(
    markets.map((market) => entryOf({ ...market, supplyDisabled: false })),
  );
  markets.forEach((market, index) => {
    press(market.marketAddress, 'supply');
    expect(mockPushToBorrowManagePosition).toHaveBeenCalledTimes(index + 1);
    expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ...targetOf(market),
        type: 'supply',
        depositOnly: true,
      }),
    );
  });
});

it('keeps Withdraw, and lends no weETH the Supply of another market or network', () => {
  renderTables([
    entryOf({ ...CORE, supplyDisabled: false }),
    entryOf({ ...PRIME, supplyDisabled: true }),
    entryOf(ARBITRUM),
  ]);
  expect(button('0xcore', 'supply')?.disabled).toBe(false);
  expect(button('0xprime', 'supply')?.disabled).toBe(true);
  expect(button('0xarbitrum', 'supply')).toBeNull();
  press('0xprime', 'supply');
  expect(mockPushToBorrowManagePosition).not.toHaveBeenCalled();
  [CORE, PRIME, ARBITRUM].forEach((market) => {
    press(market.marketAddress, 'withdraw');
    expect(mockPushToBorrowManagePosition).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ...targetOf(market),
        type: 'withdraw',
        withdrawOnly: true,
      }),
    );
  });
});

it('widens the button cell only in a table whose row has Supply', () => {
  renderTables([entryOf({ ...CORE, supplyDisabled: true }), entryOf(ARBITRUM)]);
  const cellWidth = (marketAddress: string) =>
    button(marketAddress, 'withdraw')
      ?.closest('[data-width]')
      ?.getAttribute('data-width');
  expect(cellWidth('0xcore')).toBe('clamp(112px, 100% - 512px, 192px)');
  expect(cellWidth('0xarbitrum')).toBe('112');
});
