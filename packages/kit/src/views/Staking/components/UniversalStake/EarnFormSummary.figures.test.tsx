/** @jest-environment jsdom */
import type { ReactNode, Ref } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  EarnFormCompactContext,
  EarnFormFold,
  EarnFormRow,
  EarnFormSummary,
  EarnFormSummaryPart,
  sumOutcomeFiat,
} from './EarnFormSummary';

import type { IEarnOutcome } from './EarnFormSummary';

type IBox = { children?: ReactNode; testID?: string };
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children, testID }: IBox) => (
    <div data-testid={testID}>{children}</div>
  );
  const Nothing = () => null;
  return {
    Accordion: Object.assign(
      ({
        children,
        onValueChange,
      }: IBox & { onValueChange: (value: string) => void }) => (
        <button
          type="button"
          data-testid="details"
          onClick={() => onValueChange('earn-form-details')}
        >
          {children}
        </button>
      ),
      {
        Item: Box,
        Trigger: Box,
        HeightAnimator: ({
          children,
          ref,
        }: IBox & { ref: Ref<HTMLDivElement> }) => (
          <div ref={ref}>{children}</div>
        ),
        Content: Box,
      },
    ),
    HeightTransition: ({
      children,
      hide,
    }: {
      children?: ReactNode;
      hide?: boolean;
    }) => (
      <div data-testid="fold" data-hide={String(Boolean(hide))}>
        {children}
      </div>
    ),
    Icon: Nothing,
    SizableText: ({ children }: IBox) => <span>{children}</span>,
    Skeleton: { BodyMd: Nothing, BodyLg: Nothing },
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  isEarnDesktopDesignPlatform: () => true,
}));
jest.mock('@onekeyhq/kit/src/components/EarnAlertContent', () => ({
  getEarnAmountPlainText: (text: string) => text,
}));
jest.mock('../../hooks/useFitModalHeight', () => ({
  easeModalHeightChanges: jest.fn(),
  getModalRoomToGrow: () => 0,
}));
jest.mock('../EarnFadingPlaceholder', () => ({
  EarnFadingPlaceholder: () => null,
}));
// What the renderer of the server's amounts is given: it draws their tags
jest.mock('../ProtocolDetails/EarnAmountText', () => ({
  EarnAmountText: ({ children }: { children: string }) => (
    <span data-testid="amount">{children}</span>
  ),
  readEarnAmountToken: () => undefined,
}));
jest.mock('../ProtocolDetails/EarnTooltip', () => ({
  EarnTooltip: () => null,
}));

const yearly = (values: IEarnOutcome['values']): IEarnOutcome => ({
  label: 'Est. annual earnings',
  values,
  isEarning: true,
});
const amounts = () =>
  screen.queryAllByTestId('amount').map((node) => node.textContent);
const folds = () =>
  screen.getAllByTestId('fold').map((node) => node.getAttribute('data-hide'));
const inWindow = (node: ReactNode) => (
  <EarnFormCompactContext.Provider value>
    <EarnFormSummaryPart part="result">{node}</EarnFormSummaryPart>
  </EarnFormCompactContext.Provider>
);

describe("the result's money figure", () => {
  it('adds up the lines that have a price', () => {
    expect(
      sumOutcomeFiat([
        { main: '0.5 SPK', suffix: '$1.20' },
        { main: '2 USDS', suffix: '$2.005' },
      ]),
    ).toBe('$3.205');
  });

  it('stays money for an amount too small to price (QA 057)', () => {
    expect(
      sumOutcomeFiat([
        { main: '0.0<subscripts>7</subscripts>918 ETH', suffix: '< $0.01' },
      ]),
    ).toBe('< $0.01');
    expect(
      sumOutcomeFiat([
        { main: '0.0<subscripts>7</subscripts>9 SPK', suffix: '< $0.01' },
        { main: '0.0<subscripts>6</subscripts>2 USDS', suffix: '<$0.01' },
      ]),
    ).toBe('< $0.02');
    // Beside priced lines a bound adds less than the figure shows
    expect(
      sumOutcomeFiat([
        { main: '1 SPK', suffix: '$1.20' },
        { main: '0.0<subscripts>6</subscripts>2 USDS', suffix: '< $0.01' },
      ]),
    ).toBe('$1.20');
  });

  it('gives no figure for lines it cannot add', () => {
    expect(sumOutcomeFiat([{ main: '1 ETH' }])).toBeUndefined();
    expect(
      sumOutcomeFiat([
        { main: '1 ETH', suffix: '$1.00' },
        { main: '1 EURC', suffix: '€1.00' },
      ]),
    ).toBeUndefined();
    expect(sumOutcomeFiat([{ main: '1 sUSDe', suffix: '(in sUSDe)' }])).toBe(
      undefined,
    );
  });
});

describe("a window's result", () => {
  // QA 057: "0.0<subscripts>7</subscripts>798 ETH" stood on screen as typed
  it('hands every figure to the renderer of the server amounts', () => {
    render(
      inWindow(
        <EarnFormSummary
          outcome={yearly([
            {
              main: '0.0<subscripts>7</subscripts>918 ETH',
              suffix: '< $0.01',
            },
          ])}
        />,
      ),
    );
    expect(amounts()).toEqual([
      '< $0.01',
      '0.0<subscripts>7</subscripts>918 ETH',
    ]);
  });

  // QA 055: a grey "$0.00" stood under an empty amount box
  it('is not there before an amount, and opens once figures are in or on their way', () => {
    const { rerender } = render(
      inWindow(<EarnFormSummary outcome={yearly([])} />),
    );
    expect(folds()).toEqual(['true']);
    expect(amounts()).toEqual([]);
    rerender(inWindow(<EarnFormSummary outcome={yearly([])} isLoading />));
    expect(folds()).toEqual(['false']);
    rerender(
      inWindow(
        <EarnFormSummary
          outcome={yearly([{ main: '0.04 ETH', suffix: '$120.50' }])}
        />,
      ),
    );
    expect(folds()).toEqual(['false']);
    expect(amounts()).toEqual(['$120.50', '0.04 ETH']);
  });
});

describe('a form whose button is pinned under it', () => {
  const rows = [
    <EarnFormRow
      key="supply"
      label="My supply"
      value={<span>1.2 USDC</span>}
    />,
    <EarnFormRow key="wait" label="Wait" />,
  ];
  const receive: IEarnOutcome = { label: 'Receive', values: [] };

  // QA 048: "Receive" and "Est. network fee" stood over dashes
  it('shows no result and no row of a dash until a figure is in or on its way', () => {
    const { rerender } = render(
      <EarnFormSummary outcome={receive} rows={rows} hidesEmptyFigures />,
    );
    expect(screen.queryByText('Receive')).toBeNull();
    expect(screen.queryByText('Wait')).toBeNull();
    // What the form knows without an amount stays
    expect(screen.getByText('My supply')).toBeTruthy();
    rerender(
      <EarnFormSummary
        outcome={receive}
        rows={rows}
        hidesEmptyFigures
        isLoading
      />,
    );
    expect(screen.getByText('Receive')).toBeTruthy();
    expect(screen.getByText('Wait')).toBeTruthy();
  });

  it("holds every row's place on a page, its button right under them", () => {
    render(<EarnFormSummary outcome={receive} rows={rows} />);
    expect(screen.getByText('Receive')).toBeTruthy();
    expect(screen.getByText('Wait')).toBeTruthy();
  });
});

describe('a part that is there only while it has something to show', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('stays drawn while its space closes, then is gone', () => {
    const { rerender } = render(
      <EarnFormFold shows duration={200}>
        <span>fee</span>
      </EarnFormFold>,
    );
    expect(folds()).toEqual(['false']);
    rerender(
      <EarnFormFold shows={false} duration={200}>
        <span>fee</span>
      </EarnFormFold>,
    );
    expect(folds()).toEqual(['true']);
    expect(screen.getByText('fee')).toBeTruthy();
    act(() => jest.advanceTimersByTime(260));
    expect(screen.queryByText('fee')).toBeNull();
    rerender(
      <EarnFormFold shows duration={200}>
        <span>fee</span>
      </EarnFormFold>,
    );
    expect(screen.getByText('fee')).toBeTruthy();
  });

  it('draws nothing it has never shown', () => {
    render(
      <EarnFormFold shows={false}>
        <span>fee</span>
      </EarnFormFold>,
    );
    expect(screen.queryByText('fee')).toBeNull();
  });
});

describe("details that unfold past the form's edge", () => {
  const initialIsRuntimeBrowser = platformEnv.isRuntimeBrowser;
  beforeEach(() => {
    jest.useFakeTimers();
    platformEnv.isRuntimeBrowser = true;
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    platformEnv.isRuntimeBrowser = initialIsRuntimeBrowser;
  });

  // The last row stood in the fade at the foot of a window's form
  it.each([
    { edge: 'plain', scrollPadding: 'auto', scrolled: 20 },
    { edge: 'faded', scrollPadding: '24px', scrolled: 44 },
  ])('scroll in whole at a $edge edge', ({ scrollPadding, scrolled }) => {
    const { container } = render(
      <EarnFormSummary
        rows={['a', 'b', 'c', 'd', 'e'].map((label) => (
          <EarnFormRow key={label} label={label} />
        ))}
      />,
    );
    Object.defineProperties(container, {
      clientHeight: { value: 300 },
      scrollHeight: { value: 400 },
    });
    container.style.setProperty('overflow-y', 'auto');
    container.style.setProperty('scroll-padding-bottom', scrollPadding);
    // Unfolded, they end 20 px under the edge
    jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function rect(this: HTMLElement) {
        const [top, height] =
          this === container ? [0, 300] : [220 - container.scrollTop, 100];
        return { top, bottom: top + height, height } as DOMRect;
      });
    fireEvent.click(screen.getByTestId('details'));
    act(() => jest.advanceTimersByTime(100));
    expect(container.scrollTop).toBe(scrolled);
  });
});
