/** @jest-environment jsdom */

import { type PropsWithChildren, useLayoutEffect, useRef } from 'react';

import { render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SimpleMarketHeader } from './SimpleMarketHeader';

jest.mock('@onekeyhq/components', () => {
  const Row = ({
    children,
    testID,
    x,
    justifyContent,
    onLayout,
  }: PropsWithChildren<{
    testID?: string;
    x?: number;
    justifyContent?: string;
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }>) => {
    const ref = useRef<HTMLDivElement>(null);
    // Ten points a character.
    useLayoutEffect(() => {
      const width = (ref.current?.textContent?.length ?? 0) * 10;
      onLayout?.({ nativeEvent: { layout: { width } } });
    });
    return (
      <div ref={ref} data-testid={testID} data-x={x} data-jc={justifyContent}>
        {children}
      </div>
    );
  };
  const Text = ({ children }: PropsWithChildren) => <span>{children}</span>;
  return {
    Icon: () => null,
    SizableText: Text,
    Skeleton: () => null,
    XStack: Row,
    YStack: Row,
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  PerpDexBadge: () => null,
}));

function renderHeader(
  priceVisibility?: Parameters<typeof SimpleMarketHeader>[0]['priceVisibility'],
) {
  const { getByTestId, unmount } = render(
    <SimpleMarketHeader
      testID="header"
      coin="ETH"
      width={264}
      price="$1,389.15"
      changeLabel="-0.19%"
      changeColor="$textCritical"
      onPress={jest.fn()}
      priceVisibility={priceVisibility}
    />,
  );
  const header = getByTestId('header');
  const { jc, x } = header.dataset;
  expect(header.querySelector('[data-x^="-"]')).toBeNull();
  unmount();
  return { jc, x };
}

describe('SimpleMarketHeader', () => {
  const isPad = platformEnv.isNativeIOSPad;
  afterEach(() => {
    platformEnv.isNativeIOSPad = isPad;
  });

  it('keeps the iPad title centered when a wider quote appears', () => {
    platformEnv.isNativeIOSPad = true;
    expect(renderHeader()).toEqual({ jc: 'center' });
    expect(renderHeader({ visible: false, reducedMotion: false })).toEqual({
      jc: 'center',
    });
    expect(renderHeader({ visible: true, reducedMotion: false })).toEqual({
      jc: 'center',
    });
  });

  it('starts beside the back button on a phone', () => {
    platformEnv.isNativeIOSPad = false;
    expect(renderHeader({ visible: false, reducedMotion: false })).toEqual({});
  });
});
