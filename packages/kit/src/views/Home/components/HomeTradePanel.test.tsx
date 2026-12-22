/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import { EPageType } from '@onekeyhq/components/src/hocs/PageType/pageType';

import { HomeTradeDock } from './HomeTradePanel';

const mockFormProps: Array<Record<string, unknown>> = [];

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  ...jest.requireActual<object>('react-native'),
  useWindowDimensions: () => ({ width: 1512, height: 982 }),
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: ReactNode }) => children;
  return {
    EPageType: { modal: 'modal' },
    ScrollView: Container,
    Stack: Container,
    XStack: Container,
    YStack: Container,
  };
});
// The Swap form is loaded lazily: record what the column asks of it.
jest.mock('@onekeyhq/shared/src/lazyLoad', () => ({
  __esModule: true,
  default: () => (props: Record<string, unknown>) => {
    mockFormProps.push(props);
    return null;
  },
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock('@onekeyhq/kit/src/components/ErrorBoundary', () => ({
  ErrorBoundarySimple: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  ...jest.requireActual<object>('@onekeyhq/kit-bg/src/states/jotai/atoms'),
  useSettingsAtom: () => [{}, () => {}],
}));

describe('the desktop home trade column', () => {
  it('asks for a Swap & Bridge-only form: no Market / Limit selector, and no Limit, TWAP or Stock order replayed from history', () => {
    render(<HomeTradeDock showPanel>{null}</HomeTradeDock>);
    // The modal page type is what keeps the Market / Limit selector out.
    expect(mockFormProps.at(-1)).toMatchObject({
      swapBridgeOnly: true,
      pageType: EPageType.modal,
    });
  });
});
