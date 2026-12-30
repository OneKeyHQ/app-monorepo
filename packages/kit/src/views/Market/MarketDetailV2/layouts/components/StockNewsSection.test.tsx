/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { IDialogShowProps } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IMarketStockNewsItem,
  IMarketStockNewsResponse,
} from '@onekeyhq/shared/types/marketV2';

import { StockNewsSection } from './StockNewsSection';

const mockFetchMarketStockNews = jest.fn<
  Promise<IMarketStockNewsResponse>,
  [unknown]
>();
const mockOpenUrlExternal = jest.fn<void, [string]>();
const mockDialogShow = jest.fn<unknown, [IDialogShowProps]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    onPress,
    maxHeight,
  }: PropsWithChildren<{
    testID?: string;
    onPress?: () => void;
    maxHeight?: number;
  }>) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div
        data-testid={testID}
        data-max-height={
          maxHeight === undefined ? undefined : String(maxHeight)
        }
      >
        {children}
      </div>
    );

  return {
    Button: Box,
    Dialog: {
      show: (props: IDialogShowProps) => mockDialogShow(props),
      ScrollView: ({
        children,
        testID,
        maxHeight,
      }: PropsWithChildren<{ testID?: string; maxHeight?: number }>) => (
        <div
          data-testid={testID}
          data-scroll-view="dialog"
          data-max-height={
            maxHeight === undefined ? undefined : String(maxHeight)
          }
        >
          {children}
        </div>
      ),
    },
    Icon: () => null,
    Popover: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <>{renderTrigger}</>
    ),
    SizableText: Box,
    Skeleton: () => <div data-testid="stock-news-skeleton" />,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketStockNews: (params: unknown) =>
        mockFetchMarketStockNews(params),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({
    formatDate: (value: string) => value,
    formatDistanceToNowStrict: () => '1h ago',
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (
      method: () => Promise<unknown>,
      deps: unknown[],
      options?: { initResult?: unknown },
    ) => {
      const [result, setResult] = React.useState(options?.initResult);
      const [isLoading, setIsLoading] = React.useState(true);
      const methodRef = React.useRef(method);
      methodRef.current = method;
      const depsKey = JSON.stringify(deps);
      React.useEffect(() => {
        let active = true;
        setIsLoading(true);
        void methodRef.current().then((value) => {
          if (active) {
            setResult(value);
            setIsLoading(false);
          }
        });
        return () => {
          active = false;
        };
      }, [depsKey]);
      return { result, isLoading, run: () => methodRef.current() };
    },
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => mockOpenUrlExternal(url),
}));

jest.mock('../../hooks/StockDetailContext', () => ({
  useStockDetail: () => ({ stockId: 'AAPL' }),
}));

const sampleNews: IMarketStockNewsItem[] = Array.from(
  { length: 6 },
  (_, index) => ({
    id: `news-${index + 1}`,
    title: `Headline ${index + 1}`,
    source: 'Reuters',
    publishedAt: '2026-12-29T08:00:00Z',
    url: `https://example.com/news/${index + 1}`,
    symbols: ['AAPL'],
  }),
);

beforeEach(() => {
  jest.clearAllMocks();
  platformEnv.isNative = true;
  mockFetchMarketStockNews.mockResolvedValue({
    stockId: 'AAPL',
    items: sampleNews,
    updatedAt: '2026-12-29T08:00:00Z',
  });
});

describe('StockNewsSection mobile dialog (OK-70708)', () => {
  it('pins the native news dialog header while scrolling overflowing headlines', async () => {
    render(<StockNewsSection variant="mobile" />);

    const showMore = await screen.findByTestId('stock-news-more');
    fireEvent.click(showMore);

    expect(mockDialogShow).toHaveBeenCalledTimes(1);
    const [dialogProps] = mockDialogShow.mock.calls[0];
    expect(dialogProps).toEqual(
      expect.objectContaining({
        title: ETranslations.market_stock_news,
        showFooter: false,
        disableDrag: true,
        boundedSheetLayout: true,
        fixedHeaderFooterHeight: 'auto',
      }),
    );

    const dialogView = render(<>{dialogProps.renderContent}</>);
    const dialogList = dialogView.getByTestId('stock-news-dialog-list');
    expect(dialogList.getAttribute('data-scroll-view')).toBeNull();
    expect(dialogView.getByText('Headline 6')).toBeTruthy();

    fireEvent.click(dialogView.getByTestId('stock-news-item-news-6'));
    expect(mockOpenUrlExternal).toHaveBeenCalledWith(
      'https://example.com/news/6',
    );
  });

  it('uses a bounded Dialog.ScrollView inside the web mobile news dialog', async () => {
    platformEnv.isNative = false;
    render(<StockNewsSection variant="mobile" />);

    const showMore = await screen.findByTestId('stock-news-more');
    fireEvent.click(showMore);

    await waitFor(() => expect(mockDialogShow).toHaveBeenCalledTimes(1));
    const [dialogProps] = mockDialogShow.mock.calls[0];
    const dialogView = render(<>{dialogProps.renderContent}</>);
    const dialogList = dialogView.getByTestId('stock-news-dialog-list');
    expect(dialogList.getAttribute('data-scroll-view')).toBe('dialog');
    expect(dialogList.getAttribute('data-max-height')).toBe('480');
  });
});
