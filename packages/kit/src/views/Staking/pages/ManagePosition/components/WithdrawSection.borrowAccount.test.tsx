/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockRisk = jest.fn<Promise<boolean>, [unknown]>();
const mockAddress = jest.fn<Promise<string>, [unknown]>();
const mockBuild = jest.fn<Promise<void>, [unknown]>();
const mockConfirm = jest.fn();
const mockOfferSwitch = jest.fn();
const mockPreserveSubmittedAmount = jest.fn<void, [boolean | undefined]>();
const mockManagePage = jest.fn<Promise<unknown>, [unknown]>();
const mockSetPromiseResult = jest.fn();
let mockAssetsList: { assets: unknown[] } | undefined;
type IMockRepayProps = {
  onWalletConfirm: unknown;
  preserveSubmittedAmount?: boolean;
  onTokenSelect: (asset: unknown) => void;
  onRefreshTokenInfo: () => Promise<void>;
};
let mockRepayProps: IMockRepayProps | undefined;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccountAddressForApi: (p: unknown) => mockAddress(p) },
    serviceStaking: {
      borrowBuildWithdrawTransaction: (p: unknown) => mockBuild(p),
      borrowBuildRepayTransaction: (p: unknown) => mockBuild(p),
      getBorrowManagePage: (p: unknown) => mockManagePage(p),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _fn: unknown,
    _deps: unknown,
    options?: { initResult?: unknown },
  ) => ({
    result: (options?.initResult && mockAssetsList) ?? options?.initResult,
    isLoading: false,
    setResult: mockSetPromiseResult,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: jest.fn() }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EarnRiskWarningDialog',
  () => ({ useEarnRiskWarningGate: () => mockRisk }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/borrowConfirmationTask',
  () => ({
    runBorrowConfirmationTask: async ({
      build,
    }: {
      build: () => Promise<void>;
    }) => {
      await build();
      return true;
    },
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/borrowTransactionUtils',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowHooks',
  () => {
    const actual = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowWithdrawRepayHooks')
    >(
      '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowWithdrawRepayHooks',
    );
    return {
      ...actual,
      useUniversalBorrowRepayWithCollateral: () => jest.fn(),
    };
  },
);
jest.mock('@onekeyhq/kit/src/views/Borrow/components/ManagePosition', () => ({
  ManagePosition: ({
    onConfirm,
    offerSwitch,
    preserveSubmittedAmount,
  }: {
    onConfirm: unknown;
    offerSwitch?: unknown;
    preserveSubmittedAmount?: boolean;
  }) => {
    mockConfirm(onConfirm);
    mockOfferSwitch(offerSwitch);
    mockPreserveSubmittedAmount(preserveSubmittedAmount);
    return null;
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/BorrowRepayPosition',
  () => ({
    BorrowRepayPosition: (props: IMockRepayProps) => {
      mockRepayProps = props;
      mockConfirm(props.onWalletConfirm);
      mockPreserveSubmittedAmount(props.preserveSubmittedAmount);
      return null;
    },
  }),
);
jest.mock('../../../components/EarnProtocolForms/Withdraw', () => ({
  EarnWithdrawForm: ({ offerSwitch }: { offerSwitch?: unknown }) => {
    mockOfferSwitch(offerSwitch);
    return null;
  },
}));
// The jest components stub has no layout hooks: the form reads the phone
// design, as a narrow window does
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout'),
  useIsEarnDesktopDesign: () => false,
}));
jest.mock('../../../hooks/useBorrowApiParams', () => ({
  useBorrowApiParams: (params: unknown) => ({
    isBorrow: true,
    borrowApiParams: params,
  }),
}));
jest.mock('../../../hooks/useEarnWithdrawAssets', () => ({
  useEarnWithdrawAssets: () => ({ assets: [], status: 'idle' }),
}));
jest.mock('../../../hooks/useUniversalHooks', () => ({
  useUniversalWithdraw: () => jest.fn(),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

import { isValidElement } from 'react';

import { act, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import { WithdrawSection } from './WithdrawSection';

const protocol = {
  provider: 'aave',
  providerDetail: { name: 'Aave', logoURI: '' },
  networkId: 'evm--1',
  symbol: 'ETH',
  vault: 'vault',
  stakeTag: '',
  earnAccount: {
    accountId: 'account-1',
    networkId: 'evm--1',
    accountAddress: '0xaaa',
  },
} as IProtocolInfo;
const tokenInfo = {
  token: { symbol: 'ETH', address: '', isNative: true, decimals: 18 },
  balanceParsed: '1',
  price: '1',
} as IEarnTokenInfo;

describe('Borrow withdraw protocol row', () => {
  it("names the market without the deposit's rate (D473)", () => {
    render(
      <WithdrawSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={
          {
            ...protocol,
            apyDetail: { description: { text: '3.2%' } },
          } as IProtocolInfo
        }
        isInModalContext
        useBorrowApi
        borrowAction="withdraw"
        borrowMarketAddress="market"
        borrowReserveAddress="reserve"
      />,
    );
    const row: unknown = mockOfferSwitch.mock.lastCall?.[0];
    if (!isValidElement<{ name?: string; aprElement?: unknown }>(row)) {
      throw new OneKeyLocalError('the withdraw form got no protocol row');
    }
    expect(row.props.name).toBe('Aave');
    expect(row.props.aprElement).toBeNull();
  });

  it("names a deposit's protocol without its rate too (OK-69219)", () => {
    // Lido, or a Pendle market: no offer card for the position, so the
    // withdraw form makes its own
    render(
      <WithdrawSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={
          {
            ...protocol,
            apyDetail: { description: { text: '3.2%' } },
          } as IProtocolInfo
        }
        isInModalContext
      />,
    );
    const row: unknown = mockOfferSwitch.mock.lastCall?.[0];
    if (!isValidElement<{ name?: string; aprElement?: unknown }>(row)) {
      throw new OneKeyLocalError('the withdraw form got no protocol row');
    }
    expect(row.props.name).toBe('Aave');
    expect(row.props.aprElement).toBeNull();
  });
});

describe.each(['withdraw', 'repay'] as const)(
  'Borrow %s account scope',
  (action) => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockAddress.mockResolvedValue('0xaaa');
      mockBuild.mockResolvedValue();
    });
    it.each([
      ['page account', protocol],
      [
        'legacy page without an account',
        { ...protocol, earnAccount: undefined },
      ],
    ])('builds normally for %s', async (_case, pageProtocol) => {
      mockRisk.mockResolvedValue(true);
      render(
        <WithdrawSection
          accountId="account-1"
          networkId="evm--1"
          tokenInfo={tokenInfo}
          protocolInfo={pageProtocol}
          useBorrowApi
          borrowAction={action}
          borrowMarketAddress="market"
          borrowReserveAddress="reserve"
        />,
      );
      const confirm = mockConfirm.mock.lastCall?.[0] as (params: {
        amount: string;
      }) => Promise<boolean>;
      await act(async () => {
        await expect(confirm({ amount: '1' })).resolves.toBe(true);
      });
      expect(mockBuild).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedAccountAddress: '0xaaa',
          accountId: 'account-1',
          networkId: 'evm--1',
          amount: '1',
        }),
      );
    });
    it('rejects an account switch during the risk gate before building', async () => {
      let acceptRisk: (value: boolean) => void = () => undefined;
      mockRisk.mockReturnValue(
        new Promise<boolean>((resolve) => {
          acceptRisk = resolve;
        }),
      );
      render(
        <WithdrawSection
          accountId="account-1"
          networkId="evm--1"
          tokenInfo={tokenInfo}
          protocolInfo={protocol}
          useBorrowApi
          borrowAction={action}
          borrowMarketAddress="market"
          borrowReserveAddress="reserve"
        />,
      );
      const confirm = mockConfirm.mock.lastCall?.[0] as (params: {
        amount: string;
      }) => Promise<boolean>;
      let submission: Promise<boolean> | undefined;
      act(() => {
        submission = confirm({ amount: '1' });
      });
      mockAddress.mockResolvedValue('0xbbb');
      await act(async () => {
        acceptRisk(true);
        await expect(submission).rejects.toThrow(
          'Borrow transaction confirmation expired',
        );
      });
      expect(mockBuild).not.toHaveBeenCalled();
    });
  },
);

// OK-70234: a repay follows a top-up on its way, for the page's debt and for
// one picked from the list
it("reads the page's balances again, and a picked debt's behind its own", async () => {
  mockManagePage.mockReset().mockResolvedValue({});
  mockSetPromiseResult.mockReset();
  const picked = {
    reserveAddress: '0xpicked',
    token: { symbol: 'DAI', address: '0xpicked', decimals: 18 },
    borrowed: { number: '3' },
  };
  mockAssetsList = { assets: [picked] };
  const onRefreshTokenInfo = jest.fn();
  render(
    <WithdrawSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={protocol}
      useBorrowApi
      borrowAction="repay"
      borrowMarketAddress="market"
      borrowReserveAddress="reserve"
      onRefreshTokenInfo={onRefreshTokenInfo}
    />,
  );
  await act(async () => mockRepayProps?.onRefreshTokenInfo());
  expect(onRefreshTokenInfo).toHaveBeenCalledTimes(1);
  expect(mockManagePage).not.toHaveBeenCalled();

  act(() => mockRepayProps?.onTokenSelect(picked));
  await act(async () => mockRepayProps?.onRefreshTokenInfo());
  expect(onRefreshTokenInfo).toHaveBeenCalledTimes(2);
  expect(mockManagePage).toHaveBeenCalledWith(
    expect.objectContaining({ reserveAddress: '0xpicked', type: 'repay' }),
  );
  const [[replace]] = mockSetPromiseResult.mock.calls as [
    [(current?: { requestKey: string }) => { requestKey: string } | undefined],
  ];
  const other = { requestKey: 'another debt' };
  expect(replace(other)).toBe(other);
  expect(replace(undefined)).toBeUndefined();
  mockAssetsList = undefined;
});

// A loan's one-action window keeps the amount while the wallet is open:
// closed without signing, the form is as it was
describe.each(['withdraw', 'repay'] as const)(
  'Borrow %s amount after the wallet',
  (action) => {
    beforeEach(() => {
      jest.clearAllMocks();
    });
    it.each<[string, boolean]>([
      ['keeps', true],
      ['clears', false],
    ])('%s the submitted amount (loan window: %s)', (_verb, isEarnLending) => {
      render(
        <WithdrawSection
          accountId="account-1"
          networkId="evm--1"
          tokenInfo={tokenInfo}
          protocolInfo={protocol}
          useBorrowApi
          borrowAction={action}
          borrowMarketAddress="market"
          borrowReserveAddress="reserve"
          isEarnLending={isEarnLending}
        />,
      );
      expect(mockPreserveSubmittedAmount).toHaveBeenLastCalledWith(
        isEarnLending,
      );
    });
  },
);
