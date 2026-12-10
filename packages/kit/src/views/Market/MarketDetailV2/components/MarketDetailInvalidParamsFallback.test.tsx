/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { MarketDetailInvalidParamsFallback } from './MarketDetailInvalidParamsFallback';

const mockFinishTabBarTransition = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('../../utils/marketDetailNavigation', () => ({
  finishMarketDetailTabBarTransition: () => {
    mockFinishTabBarTransition();
  },
}));

jest.mock('@onekeyhq/components', () => {
  const Page = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  Page.Header = () => null;
  Page.Body = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Page,
    Stack: ({
      children,
      testID,
    }: {
      children?: ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
  };
});

describe('MarketDetailInvalidParamsFallback', () => {
  beforeEach(() => {
    mockFinishTabBarTransition.mockClear();
  });

  it('renders an understandable error state, finishes tab bar transition, and goes back on the current stack', () => {
    const goBack = jest.fn();
    const navigate = jest.fn();
    const view = render(
      <MarketDetailInvalidParamsFallback
        navigation={{
          canGoBack: () => true,
          goBack,
          navigate,
        }}
      />,
    );

    expect(mockFinishTabBarTransition).toHaveBeenCalledTimes(1);
    expect(
      view.getByTestId('market-detail-invalid-params-fallback').textContent,
    ).toContain(ETranslations.global_an_error_occurred);

    fireEvent.click(view.getByTestId('market-detail-invalid-params-back'));
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('walks up parent navigators to dismiss a modal when the inner stack cannot go back', () => {
    const rootGoBack = jest.fn();
    const navigate = jest.fn();
    const view = render(
      <MarketDetailInvalidParamsFallback
        navigation={{
          canGoBack: () => false,
          getParent: () => ({
            canGoBack: () => false,
            getParent: () => ({
              canGoBack: () => true,
              goBack: rootGoBack,
            }),
          }),
          navigate,
        }}
      />,
    );

    fireEvent.click(view.getByTestId('market-detail-invalid-params-back'));
    expect(rootGoBack).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('falls back to TabMarket when no ancestor navigator can go back', () => {
    const navigate = jest.fn();
    const view = render(
      <MarketDetailInvalidParamsFallback
        navigation={{
          canGoBack: () => false,
          getParent: () => undefined,
          navigate,
        }}
      />,
    );

    fireEvent.click(view.getByTestId('market-detail-invalid-params-back'));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(ETabMarketRoutes.TabMarket);
  });
});
