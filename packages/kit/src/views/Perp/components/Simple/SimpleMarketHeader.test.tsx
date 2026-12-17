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
  const { jc, x } = getByTestId('header').dataset;
  unmount();
  return { jc, x };
}

describe('SimpleMarketHeader', () => {
  const isPad = platformEnv.isNativeIOSPad;
  afterEach(() => {
    platformEnv.isNativeIOSPad = isPad;
  });

  it('centers on an iPad what is on screen', () => {
    platformEnv.isNativeIOSPad = true;
    expect(renderHeader()).toEqual({ jc: 'center' });
    // The hidden price takes no width: there is nothing to make up for.
    expect(renderHeader({ visible: false, reducedMotion: false })).toEqual({
      jc: 'center',
      x: '0',
    });
    // The price is 150 wide and the title 30: the price sticks out by 120.
    expect(renderHeader({ visible: true, reducedMotion: false })).toEqual({
      jc: 'center',
      x: '-60',
    });
  });

  it('starts beside the back button on a phone', () => {
    platformEnv.isNativeIOSPad = false;
    expect(renderHeader({ visible: false, reducedMotion: false })).toEqual({});
  });
});
