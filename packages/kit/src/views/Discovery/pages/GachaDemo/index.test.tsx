/** @jest-environment jsdom */
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import axios from 'axios';
import { Animated } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useReducedMotion, withTiming } from 'react-native-reanimated';

import { Dialog, Haptics, Image } from '@onekeyhq/components';
import GachaDemo from '@onekeyhq/kit/src/views/Discovery/pages/GachaDemo';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';
import { EDiscoveryModalRoutes } from '@onekeyhq/shared/src/routes';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import AllPacks from './AllPacks';
import {
  drawSample,
  formatUsdCents,
  listPacks,
  loadCardDetails,
  loadContents,
  loadPackMetrics,
  loadPullHistory,
  readKeptCards,
  readLastDraws,
  saveLastDraws,
} from './catalog';
import Collection from './Collection';
import { OPENING_END, PARTICLES_END } from './openingShader';
import { preloadPackCovers } from './PackArtwork';
import PackDetails from './PackDetails';
import { PackOpeningModal } from './PackOpeningModal';
import { PackShelf } from './PackShelf';
import { PrizePreview } from './PrizePreview';

import type { IDemoDraw } from './catalog';

jest.mock('./catalog');
beforeEach(() => {
  jest
    .mocked(formatUsdCents)
    .mockImplementation(
      jest.requireActual<typeof import('./catalog')>('./catalog')
        .formatUsdCents,
    );
});
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 440, height: 956 }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('./OpenPackButton', () => ({
  OpenPackButton: ({
    totalPrice,
    quantity,
    onOpen,
  }: {
    totalPrice: string;
    quantity: number;
    onOpen: () => void;
  }) => (
    <button type="button" onClick={onOpen}>
      {quantity === 1 ? '立即开包' : `开 ${quantity} 包`} · {totalPrice} USDT
    </button>
  ),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: 'div',
  Gesture: jest.requireActual(
    'react-native-gesture-handler/lib/commonjs/handlers/gestures/gestureObjects',
  ).GestureObjects,
  GestureDetector: jest.fn(({ children }: PropsWithChildren) => children),
}));
jest.mock('./PackStage', () => ({ PackStage: () => null }));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'svg',
  Defs: 'defs',
  Path: 'path',
  LinearGradient: 'linearGradient',
  Ellipse: 'ellipse',
  RadialGradient: 'radialGradient',
  Stop: 'stop',
}));
jest.mock('./PackArtwork', () => ({
  PackArtwork: () => null,
  preloadPackCovers: jest.fn(),
}));
let mockArtworkMode: 'ready' | 'loading' | 'back-pending' | 'failed' = 'ready';
jest.mock('./useOpeningArtwork', () => ({
  warmOpeningStage: jest.fn(),
  useOpeningArtwork: (_slug: string, cardUrl?: string) => ({
    foil: true,
    effect: mockArtworkMode !== 'failed',
    prize: mockArtworkMode === 'loading' ? undefined : cardUrl,
    backReady: mockArtworkMode !== 'back-pending',
  }),
}));
jest.mock('./PackOpeningScene', () => ({
  PackOpeningScene: ({ artwork }: { artwork: { prize: string } }) => (
    <img alt="待揭晓卡面" src={artwork.prize} />
  ),
}));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
    fn(...args),
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: { View: 'div' },
    FadeInDown: { duration: () => undefined },
    useAnimatedStyle: (style: () => unknown) => style(),
    useSharedValue: (value: unknown) => useRef({ value }).current,
    interpolate: jest.fn(() => 0),
    Easing: { linear: (n: number) => n },
    cancelAnimation: jest.fn(),
    withRepeat: (value: number) => value,
    withSpring: (value: number) => value,
    withSequence: (...values: number[]) => values.at(-1),
    withTiming: jest.fn(
      (value: number, _config: unknown, done?: (finished: boolean) => void) => {
        if (done) queueMicrotask(() => done(true));
        return value;
      },
    ),
    useReducedMotion: jest.fn(() => false),
  };
});
const mockShareText = jest.fn();
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
    accessibilityLabel,
    accessibilityRole,
    accessibilityState,
  }: PropsWithChildren<{
    onPress?: () => void;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityState?: { selected?: boolean };
  }>) =>
    onPress ? (
      <button
        type="button"
        role={accessibilityRole}
        aria-selected={accessibilityState?.selected}
        aria-label={accessibilityLabel}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div>{children}</div>
    );
  return {
    useShare: () => ({ shareText: mockShareText }),
    GlassButtonCapsule: Box,
    Divider: () => null,
    NavCloseButton: Box,
    HeaderIconButton: ({
      accessibilityLabel,
      onPress,
    }: {
      accessibilityLabel: string;
      onPress: () => void;
    }) => (
      <button type="button" aria-label={accessibilityLabel} onClick={onPress} />
    ),
    Page: Object.assign(Box, {
      Body: Box,
      Header: ({
        headerTitle,
        headerRight,
      }: {
        headerTitle?: () => ReactNode;
        headerRight?: () => ReactNode;
      }) => (
        <>
          {headerTitle?.()}
          {headerRight?.()}
        </>
      ),
      Footer: Box,
      FooterActions: ({
        onConfirmText,
        onCancelText,
        onConfirm,
        onCancel,
        confirmButtonProps,
        cancelButtonProps,
      }: {
        onConfirmText: string;
        onCancelText: string;
        onConfirm: () => void;
        onCancel: () => void;
        confirmButtonProps?: { disabled?: boolean };
        cancelButtonProps?: { disabled?: boolean };
      }) => (
        <>
          <button
            type="button"
            disabled={confirmButtonProps?.disabled}
            onClick={onConfirm}
          >
            {onConfirmText}
          </button>
          <button
            type="button"
            disabled={cancelButtonProps?.disabled}
            onClick={onCancel}
          >
            {onCancelText}
          </button>
        </>
      ),
    }),
    Badge: Object.assign(Box, { Text: Box }),
    Icon: () => null,
    Haptics: { impact: jest.fn(), success: jest.fn() },
    ImpactFeedbackStyle: { Light: 'light' },
    useSafeAreaInsets: () => ({ bottom: 34, top: 52 }),
    IconButton: ({
      accessibilityLabel,
      disabled,
      onPress,
    }: {
      accessibilityLabel: string;
      disabled?: boolean;
      onPress: () => void;
    }) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        disabled={disabled}
        onClick={onPress}
      />
    ),
    Dialog: { show: jest.fn() },
    Carousel: ({ data }: { data: string[] }) => <div>{data.join(' ')}</div>,
    useTheme: () => ({
      bgSubdued: { val: '#eee' },
      bgApp: { val: '#fff' },
    }),
    Theme: Box,
    XStack: Box,
    Stack: Box,
    YStack: Box,
    ScrollView:
      jest.requireActual<typeof import('react-native')>('react-native')
        .ScrollView,
    ListView: ({
      data,
      renderItem,
    }: {
      data: IDemoDraw['card'][];
      renderItem: (info: {
        item: IDemoDraw['card'];
        index: number;
      }) => ReactNode;
    }) =>
      data.map((item, index) => (
        <div key={item.tokenId}>{renderItem({ item, index })}</div>
      )),
    SizableText: Box,
    Spinner: () => null,
    Image: Object.assign(
      ({
        accessibilityLabel,
        onLoad,
        source,
      }: {
        accessibilityLabel?: string;
        onLoad?: () => void;
        source?: { uri?: string };
      }) =>
        onLoad ? (
          <img alt={accessibilityLabel} src={source?.uri} onLoad={onLoad} />
        ) : null,
      { preloadImages: jest.fn() },
    ),
    Button: ({
      children,
      disabled,
      onPress,
    }: PropsWithChildren<{ disabled?: boolean; onPress: () => void }>) => (
      <button type="button" disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
  };
});

const packs: IGachaDemoPack[] = [
  { slug: 'pandora-28', name: 'PANDORA 28', price: '28' },
  {
    slug: 'second',
    name: 'Second pack',
    price: '48',
  },
];
const pack = packs[1];
const navigation = {
  push: jest.fn(),
  navigate: jest.fn(),
  isFocused: () => true,
  popTo: jest.fn(),
  pop: jest.fn(),
  setParams: jest.fn(),
};

it('stops the idle float when reduced motion is enabled', () => {
  const loop = jest.spyOn(Animated, 'loop');
  const props = {
    packs,
    selectedIndex: 0,
    width: 440,
    height: 700,
    onSelect: jest.fn(),
  };
  try {
    const shelf = render(<PackShelf {...props} />);
    expect(loop).toHaveBeenCalledTimes(1);
    const stop = jest.spyOn(
      loop.mock.results[0].value as Animated.CompositeAnimation,
      'stop',
    );
    jest.mocked(useReducedMotion).mockReturnValue(true);
    shelf.rerender(<PackShelf {...props} />);
    expect(stop).toHaveBeenCalled();
    expect(loop).toHaveBeenCalledTimes(1);
  } finally {
    jest.mocked(useReducedMotion).mockReturnValue(false);
    loop.mockRestore();
  }
});

it('scales both packs continuously while dragging between them', () => {
  const onSelect = jest.fn();
  render(
    <PackShelf
      packs={packs}
      selectedIndex={0}
      width={440}
      height={700}
      onSelect={onSelect}
    />,
  );
  const shelf = screen.getByTestId('gacha-pack-shelf');
  fireEvent.scroll(shelf, { target: { scrollLeft: 112 } });
  for (const [index, item] of packs.entries()) {
    const artwork = screen.getByRole('button', {
      name: item.name,
    }).firstElementChild;
    const style = artwork?.getAttribute('style');
    expect(style).toContain('scale(0.86)');
    expect(style).toContain(index === 0 ? 'rotate(-3deg)' : 'rotate(3deg)');
  }
  expect(onSelect).not.toHaveBeenCalled();
});

it('animates to the tapped pack and realigns it immediately after a resize', () => {
  const onSelect = jest.fn();
  const props = {
    packs,
    onSelect,
    width: 440,
    height: 700,
  };
  const shelf = render(<PackShelf {...props} selectedIndex={0} />);
  const button = screen.getByRole('button', { name: packs[1].name });
  const scrollNode = screen.getByTestId('gacha-pack-shelf');
  const scroll = jest.fn();
  Object.defineProperty(scrollNode, 'scroll', {
    configurable: true,
    value: scroll,
  });
  fireEvent.click(button);
  expect(onSelect).toHaveBeenCalledWith(packs[1].slug);
  shelf.rerender(<PackShelf {...props} selectedIndex={1} />);
  expect(scroll).toHaveBeenLastCalledWith({
    left: 224,
    top: 0,
    behavior: 'smooth',
  });
  shelf.rerender(<PackShelf {...props} width={320} selectedIndex={1} />);
  expect(scroll).toHaveBeenLastCalledWith({
    left: 163,
    top: 0,
    behavior: 'auto',
  });
});

it('opens on reaching the end of a drag, once per gesture and before release', () => {
  type IPan = {
    onStart: () => void;
    onUpdate: (event: { translationX: number }) => void;
    onFinalize: () => void;
  };
  type ILayout = { nativeEvent: { layout: { width: number } } };
  let pan: IPan;
  let measure: (event: ILayout) => void;
  const detector = jest.mocked(GestureDetector);
  const defaultDetector = detector.getMockImplementation()!;
  detector.mockImplementation(({ gesture, children }) => {
    const composed = gesture as unknown as { gestures: { handlers: IPan }[] };
    measure = (
      children as React.ReactElement<{ onLayout: (event: ILayout) => void }>
    ).props.onLayout;
    pan = composed.gestures[0].handlers;
    return <span />;
  });
  jest.doMock('react-native-worklets', () => ({
    scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
      fn(...args),
  }));
  const { OpenPackButton } =
    jest.requireActual<typeof import('./OpenPackButton')>('./OpenPackButton');
  const open = jest.fn();
  render(
    <OpenPackButton totalPrice="1" quantity={1} busy={false} onOpen={open} />,
  );
  act(() => measure({ nativeEvent: { layout: { width: 252 } } }));
  pan!.onStart();
  pan!.onUpdate({ translationX: 190 });
  pan!.onFinalize();
  expect(open).not.toHaveBeenCalled();
  pan!.onStart();
  pan!.onUpdate({ translationX: 200 });
  expect(open).toHaveBeenCalledTimes(1);
  pan!.onUpdate({ translationX: 208 });
  pan!.onFinalize();
  expect(open).toHaveBeenCalledTimes(1);
  detector.mockImplementation(defaultDetector);
});

it('returns from the catalog with a static pack title and opens the selected quantity', async () => {
  jest.mocked(listPacks).mockResolvedValue(packs);
  jest.mocked(loadContents).mockImplementation(async (slug) => ({
    collectibles: [
      {
        name: `Preview ${slug}`,
        tier: 'A',
        tokenId: '1',
        frontImageUrl: 'https://example.org/preview.jpg',
        buybackBaseValueInUsd: '2222',
      },
    ],
    pagination: { total: 1 },
  }));
  jest.mocked(loadPullHistory).mockImplementation(async (slug) =>
    slug === 'second'
      ? []
      : ['First', 'Second', 'Third'].map((name) => ({
          name,
          tier: 'A',
          tokenId: name,
          frontImageUrl: 'https://example.org/card.jpg',
          buybackBaseValueInUsd: '2222',
        })),
  );
  jest
    .mocked(loadPackMetrics)
    .mockResolvedValueOnce({
      tiers: [
        {
          name: 'S',
          chance: 'UNDER-1-PERCENT',
          priceRangeInUsd: { min: '3000', max: '46120' },
        },
      ],
      offers: [{ buybackPercentage: 90, buybackExpiredInSeconds: 240 }],
      maxValue: '$461.20',
      firstOffer: '90%',
      expectedValue: '$30.62',
    })
    .mockResolvedValueOnce({
      tiers: [],
      offers: [],
      maxValue: '$600.00',
      firstOffer: '85%',
      expectedValue: '$48.50',
    });
  const props: ComponentProps<typeof GachaDemo> = {
    route: { key: 'picker', name: EDiscoveryModalRoutes.GachaDemo },
    navigation: navigation as unknown as ComponentProps<
      typeof GachaDemo
    >['navigation'],
  };
  const home = render(<GachaDemo {...props} />);
  await screen.findByText('$30.62');
  await screen.findByText('<1%');
  expect(screen.queryByText(/开包后 4 分钟内/)).toBeNull();
  fireEvent.click(screen.getByText('玩法规则'));
  expect(screen.getByText(/开包后 4 分钟内/)).toBeTruthy();
  fireEvent.click(screen.getByText('开包记录'));
  await screen.findByText('First');
  expect(screen.queryByText('Third')).toBeNull();
  fireEvent.click(screen.getByText('查看最近 3 条'));
  expect(screen.getByText('Third')).toBeTruthy();
  fireEvent.click(await screen.findByText('全部卡包'));
  expect(navigation.push).toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaAllPacks,
    { packs },
  );
  const grid = render(
    <AllPacks
      route={{
        key: 'grid',
        name: EDiscoveryModalRoutes.GachaAllPacks,
        params: { packs },
      }}
      navigation={
        navigation as unknown as ComponentProps<typeof AllPacks>['navigation']
      }
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Second pack, 48 USDT' }));
  expect(navigation.popTo).toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaDemo,
    { selectedSlug: pack.slug },
  );
  grid.unmount();
  home.rerender(
    <GachaDemo
      {...props}
      route={{ ...props.route, params: { selectedSlug: pack.slug } }}
    />,
  );
  await screen.findByText('$48.50');
  expect(
    screen.getByRole('tab', { name: '卡池一览', selected: true }),
  ).toBeTruthy();
  fireEvent.click(screen.getByText('开包记录'));
  await screen.findByText('本包暂无公开开包记录。');
  expect(screen.queryByText('Third')).toBeNull();
  fireEvent.click(screen.getByText('玩法规则'));
  expect(screen.getByText(/Second pack 每包标价 48 USDT/)).toBeTruthy();
  fireEvent.click(screen.getByText('卡池一览'));
  expect(screen.getByText('本包暂无分档数据。')).toBeTruthy();
  expect(screen.queryByText('$30.62')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '我的卡册' }));
  expect(navigation.push).toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaCollection,
  );
  expect(screen.getByText('85%')).toBeTruthy();
  expect(screen.getByText(pack.name)).toBeTruthy();
  expect(screen.getByText(`${pack.price} USDT`)).toBeTruthy();
  expect(await screen.findByText(`Preview ${pack.slug}`)).toBeTruthy();
  expect(screen.queryByText('Preview pandora-28')).toBeNull();
  expect(screen.getByText(pack.name).closest('button')).toBeNull();
  fireEvent.click(screen.getByText(pack.name));
  expect(navigation.push).not.toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaPack,
    { pack },
  );
  expect(screen.queryByText('免费试玩 · 无需支付')).toBeNull();
  expect(screen.getByText('立即开包 · 48 USDT')).toBeTruthy();
  const plus = screen.getByRole('button', { name: '增加一包' });
  const minus = screen.getByRole('button', { name: '减少一包' });
  expect(minus.hasAttribute('disabled')).toBe(true);
  for (let i = 1; i < 10; i += 1) fireEvent.click(plus);
  expect(plus.hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('开 10 包 · 480 USDT')).toBeTruthy();
  for (let i = 10; i > 2; i -= 1) fireEvent.click(minus);
  jest.mocked(readLastDraws).mockReturnValue([]);
  jest.mocked(drawSample).mockResolvedValue({
    name: 'Test card',
    tokenId: '2',
    tier: 'B',
    frontImageUrl: 'https://example.org/2.jpg',
    buybackBaseValueInUsd: '120',
  });
  let finishSave: (() => void) | undefined;
  jest.mocked(saveLastDraws).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishSave = resolve;
      }),
  );
  const slider = screen.getByText('开 2 包 · 96 USDT');
  fireEvent.mouseDown(slider);
  fireEvent.mouseLeave(slider);
  expect(drawSample).not.toHaveBeenCalled();
  expect(finishSave).toBeUndefined();
  expect(screen.queryByAltText('待揭晓卡面')).toBeNull();
  fireEvent.click(slider);
  expect(navigation.push).not.toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaPack,
    expect.anything(),
  );
  await waitFor(() => expect(finishSave).toBeDefined());
  expect(drawSample).toHaveBeenCalledTimes(2);
  finishSave?.();
  const revealImage = await screen.findByAltText('待揭晓卡面');
  await screen.findByText('保留卡片');
  expect(screen.getByAltText('待揭晓卡面')).toBe(revealImage);
  expect(navigation.push).not.toHaveBeenCalledWith(
    EDiscoveryModalRoutes.GachaPack,
    expect.anything(),
  );
  fireEvent.click(screen.getByRole('button', { name: '关闭开包结果' }));
  expect(screen.queryByText('保留卡片')).toBeNull();
});

it('warms all three pack previews before selection and reuses them on return', async () => {
  const catalog = [
    ...packs,
    { slug: 'third', name: 'Third pack', price: '88' },
  ];
  jest.mocked(listPacks).mockResolvedValue(catalog);
  const metrics = jest
    .mocked(loadPackMetrics)
    .mockClear()
    .mockImplementation(async (slug) => ({
      tiers: [
        {
          name: slug === 'third' ? 'C' : 'S',
          chance: 100,
          priceRangeInUsd: { min: '100', max: '100' },
        },
      ],
      offers: [],
      maxValue: '$1.00',
      firstOffer: '90%',
      expectedValue: '$1.00',
    }));
  const preview = jest
    .mocked(loadContents)
    .mockClear()
    .mockImplementation(async (slug) => ({
      pagination: { total: 1 },
      collectibles: [
        {
          tokenId: slug,
          name: `Card ${slug}`,
          tier: 'S',
          frontImageUrl: `https://example.org/${slug}.jpg`,
          buybackBaseValueInUsd: '100',
        },
      ],
    }));
  const props: ComponentProps<typeof GachaDemo> = {
    route: { key: 'picker', name: EDiscoveryModalRoutes.GachaDemo },
    navigation: navigation as unknown as ComponentProps<
      typeof GachaDemo
    >['navigation'],
  };
  const view = render(<GachaDemo {...props} />);
  await screen.findByText('Card pandora-28');
  expect(preloadPackCovers).toHaveBeenCalledWith(catalog);
  expect(metrics.mock.calls.map(([slug]) => slug)).toEqual(
    catalog.map((item) => item.slug),
  );
  expect(
    preview.mock.calls.map(([slug, , limit, offset, tier]) => [
      slug,
      limit,
      offset,
      tier,
    ]),
  ).toEqual([
    ['pandora-28', 12, 0, 'S'],
    ['second', 12, 0, 'S'],
    ['third', 12, 0, 'C'],
  ]);
  expect(Image.preloadImages).toHaveBeenCalledWith([
    { uri: 'https://example.org/third.jpg', optimize: false },
  ]);
  expect(screen.queryByText('Card third')).toBeNull();
  for (const selectedSlug of ['third', 'second', 'pandora-28']) {
    view.rerender(
      <GachaDemo
        {...props}
        route={{ ...props.route, params: { selectedSlug } }}
      />,
    );
    expect(screen.getByText(`Card ${selectedSlug}`)).toBeTruthy();
  }
  expect(metrics).toHaveBeenCalledTimes(3);
  expect(preview).toHaveBeenCalledTimes(3);
});

it('filters the gallery by tier before paging and retries without losing earlier cards', async () => {
  const cards = Array.from({ length: 13 }, (_, index) => ({
    tokenId: String(index),
    name: `Card ${index + 1}`,
    tier: 'C',
    frontImageUrl: 'https://example.org/card.jpg',
    buybackBaseValueInUsd: '120',
  }));
  const tiers = [
    { name: 'S', chance: 2, priceRangeInUsd: { min: '2000', max: '5000' } },
    { name: 'C', chance: 98, priceRangeInUsd: { min: '100', max: '120' } },
  ];
  const request = jest
    .mocked(loadContents)
    .mockClear()
    .mockResolvedValueOnce({
      collectibles: [{ ...cards[0], name: 'Rare card', tier: 'S' }],
      pagination: { total: 1 },
    })
    .mockResolvedValueOnce({
      collectibles: cards.slice(0, 12),
      pagination: { total: 13 },
    })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      collectibles: cards.slice(12),
      pagination: { total: 13 },
    });
  jest.mocked(listPacks).mockResolvedValueOnce([pack]);
  jest.mocked(loadPackMetrics).mockResolvedValueOnce({
    tiers,
    offers: [],
    maxValue: '$50.00',
    firstOffer: '90%',
    expectedValue: '$1.20',
  });
  render(
    <GachaDemo
      route={{ key: 'picker', name: EDiscoveryModalRoutes.GachaDemo }}
      navigation={
        navigation as unknown as ComponentProps<typeof GachaDemo>['navigation']
      }
    />,
  );
  await screen.findByText('Rare card');
  expect(
    screen.getByRole('tab', { selected: true, name: /S 档/ }),
  ).toBeTruthy();
  fireEvent.click(screen.getByText('C 档'));
  await screen.findByText('Card 12');
  expect(screen.queryByText('Rare card')).toBeNull();
  expect(
    screen.getByRole('tab', { selected: true, name: /C 档/ }),
  ).toBeTruthy();
  const scroll = screen.getByTestId('gacha-catalog-scroll');
  Object.defineProperties(scroll, {
    scrollHeight: { value: 2000 },
    clientHeight: { value: 600 },
    offsetHeight: { value: 600 },
  });
  fireEvent.scroll(scroll, { target: { scrollTop: 200 } });
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.scroll(scroll, { target: { scrollTop: 1400 } });
  fireEvent.click(await screen.findByText('重新加载预览'));
  await screen.findByText('Card 13');
  expect(screen.getByText('Card 1')).toBeTruthy();
  expect(screen.queryByText('查看更多卡片')).toBeNull();
  expect(
    request.mock.calls.map(([, , limit, offset, tier]) => [
      limit,
      offset,
      tier,
    ]),
  ).toEqual([
    [12, 0, 'S'],
    [12, 0, 'C'],
    [12, 12, 'C'],
    [12, 12, 'C'],
  ]);
});

it('opens the tapped card, loads both faces and expands its grading details', async () => {
  const front = 'https://example.org/second.jpg';
  const back = 'https://example.org/back.jpg';
  const card = {
    tokenId: '2',
    name: 'Second preview',
    tier: 'S',
    frontImageUrl: front,
    buybackBaseValueInUsd: '1250',
  };
  jest.mocked(loadContents).mockResolvedValueOnce({
    collectibles: [{ ...card, name: 'First preview', tokenId: '1' }, card],
    pagination: { total: 2 },
  });
  jest
    .mocked(loadCardDetails)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      name: 'Second graded card',
      tokenId: '2',
      frontImageUrl: front,
      backImageUrl: back,
      attributes: [{ key: 'Grader', value: 'PSA' }],
    });
  render(<PrizePreview slug={pack.slug} />);
  fireEvent.click(
    await screen.findByRole('button', { name: '查看 Second preview 详情' }),
  );
  const options = jest.mocked(Dialog.show).mock.calls.at(-1)?.[0];
  expect(options?.title).toBe('卡片详情');
  const sheet = render(<>{options?.renderContent}</>);
  expect(loadCardDetails).toHaveBeenCalledWith('2', expect.anything());
  fireEvent.click(await screen.findByText('重新加载卡片资料'));
  await screen.findByText('Second graded card');
  expect(screen.getByText(`${front} ${back}`)).toBeTruthy();
  expect(screen.getByText('PSA')).toBeTruthy();
  fireEvent.click(screen.getByText('卡片资料'));
  expect(screen.queryByText('PSA')).toBeNull();
  fireEvent.click(screen.getByText('卡片资料'));
  expect(screen.getByText('评级机构')).toBeTruthy();
  sheet.unmount();
  expect(
    screen.getByRole('button', { name: '查看 Second preview 详情' }),
  ).toBeTruthy();
});

it.each([
  ['保留卡片', 'kept', '已保留卡片'],
  ['回购', 'sold', '回购完成'],
] as const)(
  'restores the selected pack before resolving %s',
  async (action, status, receipt) => {
    let saved: IDemoDraw[] = [];
    jest
      .mocked(readLastDraws)
      .mockImplementation((slug) => (slug === pack.slug ? saved : []));
    jest.mocked(saveLastDraws).mockImplementation(async (slug, next) => {
      expect(slug).toBe(pack.slug);
      saved = next;
    });
    jest
      .mocked(loadContents)
      .mockResolvedValue({ collectibles: [], pagination: { total: 2 } });
    jest.mocked(drawSample).mockClear().mockResolvedValue({
      name: 'Test card',
      tokenId: '42',
      tier: 'B',
      frontImageUrl: 'https://example.org/card.jpg',
      buybackBaseValueInUsd: '1234',
    });
    const detail = (
      <PackDetails
        route={{
          key: 'details',
          name: EDiscoveryModalRoutes.GachaPack,
          params: { pack },
        }}
        navigation={
          navigation as unknown as ComponentProps<
            typeof PackDetails
          >['navigation']
        }
      />
    );
    const first = render(
      <PackDetails
        route={{
          key: 'opening',
          name: EDiscoveryModalRoutes.GachaPack,
          params: { pack, openOnEntry: true },
        }}
        navigation={
          navigation as unknown as ComponentProps<
            typeof PackDetails
          >['navigation']
        }
      />,
    );
    await waitFor(() => expect(saved[0]?.status).toBe('revealed'));
    expect(drawSample).toHaveBeenCalledWith(pack.slug, 2, expect.anything());
    first.unmount();

    const restored = render(detail);
    await screen.findByText('Test card');
    fireEvent.click(screen.getByText(action));
    await screen.findByText(receipt);
    expect(screen.getByText('$12.34')).toBeTruthy();
    expect(saved[0]?.status).toBe(status);
    restored.unmount();

    render(detail);
    fireEvent.click(await screen.findByText('查看上次开包'));
    await screen.findByText(receipt);
    expect(screen.queryByText('回购')).toBeNull();
    expect(drawSample).toHaveBeenCalledTimes(1);
  },
);

it('retries a failed batch as a unit and restores each card decision', async () => {
  let saved: IDemoDraw[] = [];
  jest.mocked(readLastDraws).mockImplementation(() => saved);
  jest
    .mocked(saveLastDraws)
    .mockClear()
    .mockImplementation(async (_slug, next) => {
      saved = next;
    });
  jest
    .mocked(loadContents)
    .mockResolvedValue({ collectibles: [], pagination: { total: 25 } });
  const card = {
    name: 'First card',
    tokenId: '1',
    tier: 'A',
    frontImageUrl: 'https://example.org/1.jpg',
    buybackBaseValueInUsd: '100',
  };
  jest
    .mocked(drawSample)
    .mockReset()
    .mockResolvedValueOnce(card)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(card)
    .mockResolvedValueOnce({ ...card, name: 'Second card', tokenId: '2' });
  const detail = (
    <PackDetails
      route={{
        key: 'batch',
        name: EDiscoveryModalRoutes.GachaPack,
        params: {
          pack,
          openOnEntry: true,
          quantity: 2,
        },
      }}
      navigation={
        navigation as unknown as ComponentProps<
          typeof PackDetails
        >['navigation']
      }
    />
  );
  const view = render(detail);
  await screen.findByText('开包失败，请检查连接后重试。');
  expect(saveLastDraws).not.toHaveBeenCalled();
  jest.mocked(Haptics.impact).mockClear();
  jest.mocked(Haptics.success).mockClear();
  fireEvent.click(screen.getByText('试玩开 2 包'));
  await screen.findByText('First card');
  await waitFor(() => expect(Haptics.success).toHaveBeenCalledTimes(1));
  expect(Haptics.impact).toHaveBeenCalledTimes(1);
  expect(saved).toHaveLength(2);
  fireEvent.click(screen.getByText('下一张'));
  await screen.findByText('Second card');
  fireEvent.click(screen.getByText('回购'));
  await screen.findByText('First card');
  view.unmount();
  render(detail);
  fireEvent.click(await screen.findByText('保留卡片'));
  await screen.findByText('再开 2 包');
  expect(saved.map((item) => item.status)).toEqual(['kept', 'sold']);
  expect(drawSample).toHaveBeenCalledTimes(4);
});

it('waits on the shelf for the front and back before playing the entire reveal once', async () => {
  const reveal = jest.fn();
  const tear = jest.fn();
  const burst = jest.fn();
  const card = {
    name: 'Reveal card',
    tier: 'S',
    tokenId: '42',
    frontImageUrl: 'https://example.org/reveal.jpg',
    buybackBaseValueInUsd: '120',
  };
  const modal = (
    <PackOpeningModal
      pack={pack}
      card={card}
      onTear={tear}
      onBurst={burst}
      onReveal={reveal}
    />
  );
  mockArtworkMode = 'loading';
  const opening = render(modal);
  expect(screen.queryByAltText('待揭晓卡面')).toBeNull();
  mockArtworkMode = 'back-pending';
  opening.rerender(
    <PackOpeningModal
      pack={pack}
      card={card}
      onTear={tear}
      onBurst={burst}
      onReveal={reveal}
    />,
  );
  expect(screen.queryByAltText('待揭晓卡面')).toBeNull();
  expect(screen.queryByText('跳过')).toBeNull();
  expect(tear).not.toHaveBeenCalled();
  expect(reveal).not.toHaveBeenCalled();
  expect(burst).not.toHaveBeenCalled();
  mockArtworkMode = 'ready';
  opening.rerender(
    <PackOpeningModal
      pack={pack}
      card={card}
      onTear={tear}
      onBurst={burst}
      onReveal={reveal}
    />,
  );
  await waitFor(() => expect(reveal).toHaveBeenCalledTimes(1));
  expect(tear).toHaveBeenCalledTimes(1);
  expect(burst).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('跳过'));
  expect(reveal).toHaveBeenCalledTimes(1);
  const resultModal = (
    <PackOpeningModal
      pack={pack}
      card={card}
      onBurst={burst}
      onReveal={reveal}
      result={<button type="button">Keep</button>}
    />
  );
  jest.mocked(withTiming).mockClear();
  opening.rerender(resultModal);
  expect(screen.getByRole('button', { name: 'Keep' })).toBeTruthy();
  expect(screen.getByText('S 档')).toBeTruthy();
  expect(screen.getByText('价值')).toBeTruthy();
  expect(screen.getByText('$1.2')).toBeTruthy();
  expect(screen.queryByText('回购参考值')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '分享卡片' }));
  expect(mockShareText).toHaveBeenCalledWith(`${pack.name} · Reveal card`);
  fireEvent.click(screen.getByRole('button', { name: '翻看卡背' }));
  expect(screen.getByRole('button', { name: '翻回正面' })).toBeTruthy();
  expect(withTiming).toHaveBeenCalledWith(
    PARTICLES_END,
    expect.objectContaining({ duration: (PARTICLES_END - OPENING_END) * 1000 }),
  );
  opening.unmount();
  jest.mocked(withTiming).mockClear();
  const restored = render(resultModal);
  expect(withTiming).not.toHaveBeenCalledWith(PARTICLES_END, expect.anything());
  restored.unmount();
  reveal.mockClear();
  mockArtworkMode = 'failed';
  render(modal);
  await waitFor(() => expect(reveal).toHaveBeenCalledTimes(1));
  mockArtworkMode = 'ready';
});

it('restores legacy single draws alongside saved batches', () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  const draw: IDemoDraw = {
    card: {
      name: 'Legacy card',
      tokenId: '7',
      tier: 'B',
      frontImageUrl: 'https://example.org/7.jpg',
      buybackBaseValueInUsd: '50',
    },
    status: 'kept',
  };
  const read = jest.spyOn(appStorage.syncStorage, 'getObject');
  try {
    read.mockReturnValueOnce(draw);
    expect(catalog.readLastDraws('pandora-28')).toEqual([draw]);
    read.mockReturnValue({ byPack: { old: draw, batch: [draw, draw] } });
    expect(catalog.readLastDraws('old')).toEqual([draw]);
    expect(catalog.readLastDraws('batch')).toEqual([draw, draw]);
  } finally {
    read.mockRestore();
  }
});

it('opens a saved card from the album and explains how to start an empty one', () => {
  jest.mocked(readKeptCards).mockReturnValue([]);
  const empty = render(<Collection />);
  expect(screen.getByText('卡册还是空的')).toBeTruthy();
  empty.unmount();
  jest.mocked(readKeptCards).mockReturnValue([
    {
      tokenId: '2',
      name: 'Kept card',
      tier: 'A',
      frontImageUrl: 'https://example.org/2.jpg',
      buybackBaseValueInUsd: '100',
    },
  ]);
  render(<Collection />);
  jest.mocked(Dialog.show).mockClear();
  fireEvent.click(screen.getByRole('button', { name: '查看 Kept card 详情' }));
  expect(Dialog.show).toHaveBeenCalledWith(
    expect.objectContaining({ title: '卡片详情' }),
  );
});

it('keeps a collection across rounds and packs, including previously saved kept cards', async () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  const card = {
    tokenId: '1',
    name: 'First',
    tier: 'A',
    frontImageUrl: 'https://example.org/1.jpg',
    buybackBaseValueInUsd: '100',
  };
  let stored: unknown = { byPack: { first: [{ card, status: 'kept' }] } };
  const read = jest
    .spyOn(appStorage.syncStorage, 'getObject')
    .mockImplementation(() => stored);
  const write = jest
    .spyOn(appStorage.syncStorage, 'setObject')
    .mockImplementation(async (_key, value) => {
      stored = value;
    });
  try {
    await catalog.saveLastDraws('first', [
      { card: { ...card, tokenId: '2' }, status: 'sold' },
    ]);
    const batch: IDemoDraw[] = [
      { card: { ...card, tokenId: '3' }, status: 'kept' },
      { card: { ...card, tokenId: '4' }, status: 'revealed' },
    ];
    await catalog.saveLastDraws('second', batch);
    await catalog.saveLastDraws('second', batch);
    expect(catalog.readKeptCards().map((item) => item.tokenId)).toEqual([
      '3',
      '1',
    ]);
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});

it('uses the catalog ceiling, immediate buyback tier and active-set EV for v3 packs', async () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  const request = jest.spyOn(axios, 'get');
  try {
    request
      .mockResolvedValueOnce({
        data: {
          cardPack: {
            packType: 'v3',
            tiers: [
              {
                name: 'B',
                chance: 99,
                priceRangeInUsd: { min: '0', max: '3500' },
              },
              {
                name: 'S',
                chance: 'UNDER-1-PERCENT',
                priceRangeInUsd: { min: '3500', max: '46120' },
              },
            ],
            expectedValueInUsd: '3100',
            activeSetExpectedValueInUsd: '3062',
            buybackConfig: [
              { buybackPercentage: 90, buybackExpiredInSeconds: 240 },
              { buybackPercentage: 85, buybackExpiredInSeconds: 300 },
            ],
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          cardPack: {
            packType: 'v3',
            tiers: [],
            expectedValueInUsd: '3100',
            activeSetExpectedValueInUsd: '0',
            buybackConfig: [],
          },
        },
      });
    const signal = new AbortController().signal;
    expect(await catalog.loadPackMetrics('pandora-28', signal)).toMatchObject({
      maxValue: '$461.20',
      firstOffer: '90%',
      expectedValue: '$30.62',
    });
    expect(await catalog.loadPackMetrics('empty', signal)).toEqual({
      offers: [],
      tiers: [],
      maxValue: '—',
      firstOffer: '—',
      expectedValue: '$0.00',
    });
  } finally {
    request.mockRestore();
  }
});

it('lists the three cheapest active packs with their original identifiers and display names', async () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  const request = jest.spyOn(axios, 'get').mockResolvedValueOnce({
    data: {
      cardPacks: [
        ...[88, 48, 28, 0].map((price) => ({
          slug: `pandora-${price}`,
          name: `PANDORA ${price}`,
          stage: price ? 'active' : 'closed',
          priceInUsdt: `${price}000000000000000000`,
        })),
        {
          slug: 'soccer-canary-testnet',
          name: 'SOCCER CANARY (Testnet)',
          stage: 'active',
          priceInUsdt: '1000000000000000000',
        },
      ],
      pagination: { hasMore: false },
    },
  });
  try {
    expect(await catalog.listPacks(new AbortController().signal)).toEqual([
      expect.objectContaining({
        slug: 'soccer-canary-testnet',
        name: 'SOCCER CANARY',
      }),
      expect.objectContaining({ slug: 'pandora-28' }),
      expect.objectContaining({ slug: 'pandora-48' }),
    ]);
  } finally {
    request.mockRestore();
  }
});

it('caches card details and unfiltered pool totals without caching failures', async () => {
  const catalog = jest.requireActual<typeof import('./catalog')>('./catalog');
  catalog.clearCatalogCacheForTest();
  const request = jest.spyOn(axios, 'get');
  try {
    request
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        data: {
          collectible: {
            tokenId: '42',
            name: 'Graded card',
            frontImageUrl: 'https://example.org/front.jpg',
            backImageUrl: 'https://example.org/back.jpg',
            attributes: [],
          },
        },
      })
      .mockResolvedValueOnce({
        data: { collectibles: [], pagination: { total: 18 } },
      });
    const signal = new AbortController().signal;
    await expect(catalog.loadCardDetails('42', signal)).rejects.toThrow();
    expect(catalog.peekCardDetails('42')).toBeUndefined();
    const first = await catalog.loadCardDetails('42', signal);
    const second = await catalog.loadCardDetails('42', signal);
    expect(second).toBe(first);
    expect(catalog.peekCardDetails('42')).toBe(first);
    expect(request).toHaveBeenCalledTimes(2);

    await catalog.loadContents('pandora-28', signal, 1);
    expect(catalog.getCachedPoolSize('pandora-28')).toBe(18);
  } finally {
    catalog.clearCatalogCacheForTest();
    request.mockRestore();
  }
});
