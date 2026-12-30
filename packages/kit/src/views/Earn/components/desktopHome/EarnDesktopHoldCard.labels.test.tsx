/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { EarnDesktopHoldCard } from './EarnDesktopHoldCard';

import type { IEarnDesktopHoldRow } from './earnDesktopHome.utils';

const mockWarm = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Button: Box,
    HeightTransition: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Skeleton: () => null,
    getFontSize: () => 14,
    useMedia: () => ({ gtMd: true, gtLg: true }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@onekeyhq/kit/src/utils/fiatConvert', () => ({
  convertFiat: () => '0',
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isNativeAndroid: false },
}));
jest.mock('../../pages/EarnRouter/useWarmOffersDeposit', () => ({
  useWarmOffersDeposit: () => mockWarm,
}));
jest.mock('../AprText', () => ({ AprText: () => null }));
jest.mock('../EarnAprSuffixText', () => ({ EarnAprSuffixText: () => null }));
jest.mock('../EarnPhoneSectionTitle', () => ({
  EarnPhoneSectionTitle: () => null,
}));
jest.mock('./earnDesktopPressable', () => ({
  EarnDesktopSurfaceProvider: ({ children }: { children: ReactNode }) =>
    children,
  SurfaceNetworkLogos: () => null,
  SurfaceToken: () => null,
  buildKeyboardPressProps: () => undefined,
  usePressableSurface: () => ({ surface: undefined, handlers: undefined }),
}));
jest.mock('./EarnMoreToggle', () => ({ EarnMoreToggle: () => null }));
jest.mock('./renderEarnBonusMark', () => ({ renderEarnBonusMark: () => null }));
jest.mock('./useEarnDesktopSurfaces', () => ({
  useEarnDesktopSurfaces: () => ({}),
}));

// A held token whose best rate is a fixed one
const fixedRateRow = {
  key: 'usdc',
  token: { symbol: 'USDC', logoURI: '' },
  asset: { symbol: 'USDC', logoURI: '' },
  networkIds: ['evm--1', 'evm--8453'],
  amount: '10',
  fiatValueUsd: '10',
  offersUnavailable: false,
  offers: [
    {
      kind: 'lending',
      key: 'pendle:evm--1:usdc',
      apr: 8.1,
      isFixedRate: true,
      offer: {
        apy: '8.1',
        market: { networkId: 'evm--1', provider: 'pendle' },
      },
    },
  ],
} as unknown as IEarnDesktopHoldRow;

it('writes a fixed-rate holding as its symbol alone, under no Asset label (D100)', () => {
  render(<EarnDesktopHoldCard rows={[fixedRateRow]} onOpenRow={jest.fn()} />);
  expect(screen.getByText('USDC')).toBeTruthy();
  expect(screen.getByText('8.10%')).toBeTruthy();
  expect(screen.queryByText('defi.fixed_rate')).toBeNull();
  // These are wallet networks, not the protocol networks in the catalog.
  expect(screen.getByText('network_found_assets_on_networks')).toBeTruthy();
  expect(screen.queryByText('global.network')).toBeNull();
  expect(screen.queryByText('global.asset')).toBeNull();
});

it('writes no yearly line where the balance or the rate earns nothing a year', () => {
  const view = render(
    <EarnDesktopHoldCard rows={[fixedRateRow]} onOpenRow={jest.fn()} />,
  );
  expect(screen.getByText('≈')).toBeTruthy();
  const [best] = fixedRateRow.offers;
  for (const row of [
    { ...fixedRateRow, offers: [{ ...best, apr: 0 }] },
    { ...fixedRateRow, fiatValueUsd: '0' },
    // A recommendation moved to points or a rate not known (OK-68935)
    {
      ...fixedRateRow,
      recommendation: {
        item: { annualEarningsFiatValue: '0' },
        currency: 'usd',
      },
    },
  ] as IEarnDesktopHoldRow[]) {
    view.rerender(<EarnDesktopHoldCard rows={[row]} onOpenRow={jest.fn()} />);
    expect(screen.queryByText('≈')).toBeNull();
    expect(screen.getByText('USDC')).toBeTruthy();
  }
});
