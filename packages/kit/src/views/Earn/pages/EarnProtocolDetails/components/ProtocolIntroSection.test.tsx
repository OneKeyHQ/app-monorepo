/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { Dialog } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  ProtocolIntroSection,
  hasProtocolIntroContent,
} from './ProtocolIntroSection';

let mockLayoutHeight = 60;
let mockNarrowWindow = false;
let mockLayoutWidth = 700;
let mockFitHeight = 60;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'dark',
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: () => null,
  Path: () => null,
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  type IBoxProps = {
    children?: ReactNode;
    onPress?: () => void;
    onLayout?: (event: {
      nativeEvent: { layout: { width: number; height: number } };
    }) => void;
    lineHeight?: number;
    numberOfLines?: number;
    minHeight?: number;
    testID?: string;
    role?: string;
    tabIndex?: number;
    display?: string;
    flexBasis?: string;
    gap?: string;
    'aria-expanded'?: boolean;
    'aria-hidden'?: boolean;
    'aria-label'?: string;
    onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  };
  const Box = React.forwardRef<HTMLDivElement, IBoxProps>(
    (
      {
        children,
        onPress,
        onLayout,
        minHeight,
        testID,
        tabIndex,
        onKeyDown,
        flexBasis,
        gap,
        'aria-label': ariaLabel,
        'aria-hidden': ariaHidden,
      },
      ref,
    ) => {
      const activate = onLayout
        ? () =>
            onLayout({
              nativeEvent: {
                layout: {
                  width: mockLayoutWidth,
                  height:
                    testID === 'earn-protocol-intro-description-fit-measure'
                      ? mockFitHeight
                      : mockLayoutHeight,
                },
              },
            })
        : onPress;
      return (
        <div
          ref={ref}
          data-testid={testID ?? (onLayout ? 'measurement' : undefined)}
          data-min-height={minHeight}
          data-flex-basis={flexBasis}
          data-gap={gap}
          aria-hidden={ariaHidden}
          aria-label={ariaLabel}
          role="button"
          tabIndex={tabIndex ?? 0}
          onClick={activate}
          onKeyDown={(event) => {
            if (onKeyDown) onKeyDown(event);
            else if (event.key === 'Enter') activate?.();
          }}
        >
          {children}
        </div>
      );
    },
  );
  Box.displayName = 'Box';
  const Text = ({
    children,
    onPress,
    lineHeight,
    numberOfLines,
    testID,
    tabIndex,
    display,
    onKeyDown,
    'aria-expanded': ariaExpanded,
  }: IBoxProps) => (
    <span
      data-description={lineHeight === 20 ? 'true' : undefined}
      data-testid={testID}
      data-lines={numberOfLines}
      data-display={display}
      role="button"
      tabIndex={tabIndex ?? 0}
      aria-expanded={ariaExpanded}
      onClick={onPress}
      onKeyDown={(event) => {
        if (onKeyDown) onKeyDown(event);
        else if (event.key === 'Enter') onPress?.();
      }}
    >
      {children}
    </span>
  );
  const Image = Object.assign(() => null, {
    preloadImages: jest.fn().mockResolvedValue(undefined),
  });
  return {
    Accordion: { Item: Box, Trigger: Box, Content: Box, HeightAnimator: Box },
    Button: Box,
    Dialog: { show: jest.fn() },
    Divider: () => null,
    Icon: () => null,
    Image,
    SizableText: Text,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    s: (value: number) => value,
    ANIMATE_ONLY_OPACITY: [],
    ANIMATE_ONLY_TRANSFORM: [],
    useDialogInstance: () => undefined,
    useMedia: () => ({ gtMd: true }),
    // A wide window unless a test narrows it: the desktop design on web,
    // the phone design on native
    useIsWebHorizontalLayout: () =>
      !mockNarrowWindow &&
      !jest.requireMock<{ default: { isNative?: boolean } }>(
        '@onekeyhq/shared/src/platformEnv',
      ).default.isNative,
  };
});

jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnIcon',
  () => ({
    EarnIcon: () => null,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({ text }: { text?: string | { text?: string } }) => (
      <span>{typeof text === 'string' ? text : text?.text}</span>
    ),
  }),
);
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {
    global_more: 'global.more',
    global_expand: 'global.expand',
    global_collapse: 'global.collapse',
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

const longText = `${'Ethena protocol '.repeat(20)}end`;
const shortText = 'Pendle protocol';

function visibleDescription(container: HTMLElement) {
  const descriptions = Array.from(
    container.querySelectorAll<HTMLElement>('[data-description="true"]'),
  );
  return descriptions.find(
    (element) => !element.closest('[data-testid="measurement"]'),
  );
}

beforeEach(() => {
  mockLayoutHeight = 60;
  mockLayoutWidth = 700;
  mockFitHeight = 60;
  // The phone design unless a test asks for the desktop one, which web and
  // the extension follow as Electron does
  platformEnv.isNative = true;
  platformEnv.isRuntimeBrowser = false;
});

// VAULT-08: no layout draws the keyword tags (11-27)
it.each([true, false])(
  'keeps protocol text and never shows keyword tags (native=%s)',
  (isNative) => {
    platformEnv.isNative = isNative;
    render(
      <ProtocolIntroSection
        protocolInfo={[
          {
            name: 'Spark',
            description: 'Protocol description',
            tags: ['lending', 'savings'],
          },
        ]}
      />,
    );
    expect(screen.getByText('Spark')).toBeTruthy();
    expect(screen.getAllByText('Protocol description').length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText('lending')).toBeNull();
    expect(screen.queryByText('savings')).toBeNull();
  },
);

it.each([true, false])(
  'does not create an empty protocol section from keyword tags alone (native=%s)',
  (isNative) => {
    platformEnv.isNative = isNative;
    const info = [{ tags: ['lending'] }];
    expect(hasProtocolIntroContent(info)).toBe(false);
    const { container } = render(<ProtocolIntroSection protocolInfo={info} />);
    expect(container.firstChild).toBeNull();
  },
);

it('opens the desktop protocol team preview with keyboard and pointer', () => {
  platformEnv.isNative = false;
  platformEnv.isRuntimeBrowser = true;
  jest.mocked(Dialog.show).mockClear();
  render(
    <ProtocolIntroSection
      protocolInfo={[
        {
          name: 'Spark',
          team: { title: 'Team', items: [{ name: 'Alice' }, { name: 'Bob' }] },
        },
      ]}
    />,
  );
  const preview = screen.getByRole('button', { name: 'Team: Alice, +1' });
  expect(preview.tabIndex).toBe(0);
  fireEvent.keyDown(preview, { key: 'Enter' });
  fireEvent.keyDown(preview, { key: ' ' });
  fireEvent.click(preview);
  expect(Dialog.show).toHaveBeenCalledTimes(3);
});

it('keeps desktop provider switching independent of hidden keyword tags', () => {
  platformEnv.isNative = false;
  render(
    <ProtocolIntroSection
      protocolInfo={[
        { name: 'Spark', description: 'Spark description', tags: ['lending'] },
        { name: 'Pendle', description: 'Pendle description', tags: ['yield'] },
      ]}
    />,
  );
  expect(screen.queryByText('lending')).toBeNull();
  fireEvent.click(screen.getByText('Pendle'));
  expect(screen.getAllByText('Pendle description').length).toBeGreaterThan(0);
  expect(screen.queryByText('yield')).toBeNull();
});

const toggleOf = () =>
  screen.queryByTestId('earn-protocol-intro-description-toggle');

it('does not guess truncation while waiting for measurement', () => {
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  expect(visibleDescription(container)?.textContent).toBe(longText);
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBe('3');
  expect(toggleOf()).toBeNull();
  fireEvent.click(screen.getByTestId('measurement'));
  expect(visibleDescription(container)?.textContent).toBe(longText);
  expect(toggleOf()).toBeNull();
});

// VAULT-08: the phone reads Expand and Collapse as the desktop does, and
// keeps Collapse once the description is open
it('offers Expand for measured overflow on native and collapses again', () => {
  mockLayoutHeight = 120;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  expect(toggleOf()?.textContent).toBe('global.expand');
  expect(screen.queryByText('global.more')).toBeNull();
  // Native keeps its three lines while the preview is fitted to the toggle
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBe('3');
  expect(toggleOf()?.dataset.display).toBeUndefined();
  expect(toggleOf()?.getAttribute('aria-expanded')).toBeNull();
  expect(
    visibleDescription(container)?.parentElement?.getAttribute(
      'data-min-height',
    ),
  ).toBe('60');
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBe('3');
  fireEvent.click(toggleOf() as HTMLElement);
  expect(visibleDescription(container)?.textContent).toBe(
    `${longText} global.collapse`,
  );
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBeNull();
  expect(
    visibleDescription(container)?.parentElement?.getAttribute(
      'data-min-height',
    ),
  ).toBeNull();
  fireEvent.click(toggleOf() as HTMLElement);
  expect(toggleOf()?.textContent).toBe('global.expand');
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBe('3');
});

it('shortens the native preview until the expand control fits', () => {
  mockLayoutHeight = 120;
  mockFitHeight = 80;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  const before = visibleDescription(container)?.textContent?.length ?? 0;
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  expect(visibleDescription(container)?.textContent?.length).toBeLessThan(
    before,
  );
  mockFitHeight = 60;
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  expect(
    screen.queryByTestId('earn-protocol-intro-description-fit-measure'),
  ).toBeNull();
  expect(toggleOf()?.textContent).toBe('global.expand');
});

it('expands and collapses an overflowing desktop protocol description by keyboard', () => {
  platformEnv.isNative = false;
  platformEnv.isRuntimeBrowser = true;
  mockLayoutHeight = 120;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  const expand = screen.getByRole('button', { name: 'global.expand' });
  expect(expand.getAttribute('aria-expanded')).toBe('false');
  expand.focus();
  expect(document.activeElement).toBe(expand);
  fireEvent.keyDown(expand, { key: 'Enter' });
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBeNull();
  const collapse = screen.getByRole('button', { name: 'global.collapse' });
  expect(collapse).toBe(expand);
  expect(document.activeElement).toBe(collapse);
  expect(collapse.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(collapse, { key: ' ' });
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBe('3');
  expect(screen.getByRole('button', { name: 'global.expand' })).toBeTruthy();
});

it('shortens the desktop preview until the localized expand control fits', () => {
  platformEnv.isNative = false;
  mockLayoutHeight = 120;
  mockFitHeight = 80;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  const before = visibleDescription(container)?.textContent?.length ?? 0;
  expect(
    screen.getByTestId('earn-protocol-intro-description-toggle').dataset
      .display,
  ).toBe('block');
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  const shortened = visibleDescription(container)?.textContent?.length ?? 0;
  expect(shortened).toBeLessThan(before);
  expect(
    screen.getByTestId('earn-protocol-intro-description-toggle').dataset
      .display,
  ).toBe('block');
  mockFitHeight = 60;
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  expect(screen.getByText('global.expand')).toBeTruthy();
});

it('remeasures the desktop preview when its width changes', () => {
  platformEnv.isNative = false;
  mockLayoutHeight = 120;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  const originalToggle = screen.getByText('global.expand');
  originalToggle.focus();
  expect(document.activeElement).toBe(originalToggle);
  mockLayoutWidth = 360;
  mockFitHeight = 80;
  fireEvent.click(screen.getByTestId('measurement'));
  expect(screen.getByTestId('earn-protocol-intro-description-toggle')).toBe(
    originalToggle,
  );
  expect(document.activeElement).toBe(originalToggle);
  const before = visibleDescription(container)?.textContent?.length ?? 0;
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  expect(visibleDescription(container)?.textContent?.length).toBeLessThan(
    before,
  );
  mockFitHeight = 60;
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  expect(screen.getByText('global.expand')).toBe(originalToggle);
  expect(document.activeElement).toBe(originalToggle);
});

it('puts the desktop control on a separate line when no inline candidate fits', () => {
  platformEnv.isNative = false;
  mockLayoutHeight = 120;
  mockFitHeight = 80;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  const toggleBeforeFit = screen.getByTestId(
    'earn-protocol-intro-description-toggle',
  );
  toggleBeforeFit.focus();
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const fit = screen.queryByTestId(
      'earn-protocol-intro-description-fit-measure',
    );
    if (!fit) break;
    fireEvent.click(fit);
  }
  const toggle = screen.getByTestId('earn-protocol-intro-description-toggle');
  expect(toggle).toBe(toggleBeforeFit);
  expect(document.activeElement).toBe(toggle);
  expect(toggle.textContent).toBe('global.expand');
  expect(visibleDescription(container)?.contains(toggle)).toBe(true);
  expect(toggle.dataset.display).toBe('block');
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBeNull();
});

it('moves focus to the description only when a focused toggle is no longer needed', () => {
  platformEnv.isNative = false;
  platformEnv.isRuntimeBrowser = true;
  mockLayoutHeight = 120;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  const toggle = screen.getByTestId('earn-protocol-intro-description-toggle');
  toggle.focus();
  mockLayoutHeight = 40;
  fireEvent.click(screen.getByTestId('measurement'));
  expect(
    screen.queryByTestId('earn-protocol-intro-description-toggle'),
  ).toBeNull();
  expect(document.activeElement).toBe(
    visibleDescription(container)?.parentElement,
  );
});

it('does not show desktop expand controls for a measured short description', () => {
  platformEnv.isNative = false;
  mockLayoutHeight = 20;
  render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Pendle', description: shortText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  expect(screen.queryByText('global.expand')).toBeNull();
  expect(screen.queryByText('global.collapse')).toBeNull();
});

it('resets desktop expansion when the selected protocol changes', () => {
  platformEnv.isNative = false;
  platformEnv.isRuntimeBrowser = true;
  mockLayoutHeight = 120;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[
        { name: 'Ethena', description: longText },
        { name: 'Pendle', description: shortText },
      ]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  fireEvent.click(screen.getByText('global.expand'));
  expect(screen.getByText('global.collapse')).toBeTruthy();
  fireEvent.click(screen.getByText('Pendle'));
  expect(visibleDescription(container)?.textContent).toBe(shortText);
  expect(screen.queryByText('global.collapse')).toBeNull();
  mockLayoutHeight = 20;
  fireEvent.click(screen.getByTestId('measurement'));
  expect(screen.queryByText('global.expand')).toBeNull();
  fireEvent.click(screen.getByText('Ethena'));
  expect(visibleDescription(container)?.getAttribute('data-lines')).toBe('3');
  mockLayoutHeight = 120;
  fireEvent.click(screen.getByTestId('measurement'));
  fireEvent.click(
    screen.getByTestId('earn-protocol-intro-description-fit-measure'),
  );
  expect(screen.getByText('global.expand')).toBeTruthy();
});

it('shows short text without an expand action', () => {
  mockLayoutHeight = 20;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Pendle', description: shortText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  expect(visibleDescription(container)?.textContent).toBe(shortText);
  expect(
    visibleDescription(container)?.parentElement?.getAttribute(
      'data-min-height',
    ),
  ).toBeNull();
  expect(toggleOf()).toBeNull();
});

it('updates overflow after the available width changes', () => {
  mockLayoutHeight = 120;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[{ name: 'Ethena', description: longText }]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  expect(toggleOf()).toBeTruthy();
  mockLayoutWidth = 1000;
  mockLayoutHeight = 60;
  fireEvent.click(screen.getByTestId('measurement'));
  expect(visibleDescription(container)?.textContent).toBe(longText);
  expect(toggleOf()).toBeNull();
});

it('resets expansion and remeasures when switching providers', () => {
  mockLayoutHeight = 120;
  const { container } = render(
    <ProtocolIntroSection
      protocolInfo={[
        { name: 'Ethena', description: longText },
        { name: 'Pendle', description: shortText },
      ]}
    />,
  );
  fireEvent.click(screen.getByTestId('measurement'));
  fireEvent.click(toggleOf() as HTMLElement);
  expect(toggleOf()?.textContent).toBe('global.collapse');
  const oldMeasurement = screen.getByTestId('measurement');
  fireEvent.click(screen.getByText('Pendle'));
  expect(screen.getByTestId('measurement')).not.toBe(oldMeasurement);
  expect(visibleDescription(container)?.textContent).toBe(shortText);
  mockLayoutHeight = 20;
  fireEvent.click(screen.getByTestId('measurement'));
  expect(toggleOf()).toBeNull();
  fireEvent.click(screen.getByText('Ethena'));
  expect(visibleDescription(container)?.textContent).toBe(longText);
  expect(toggleOf()).toBeNull();
  mockLayoutHeight = 120;
  fireEvent.click(screen.getByTestId('measurement'));
  expect(toggleOf()?.textContent).toBe('global.expand');
});

// VAULT-09: the phone lists Audits before Investors and Team members, the
// team lead's name on a row of its own; the desktop keeps three columns
describe('protocol facts order', () => {
  const info = [
    {
      name: 'Spark',
      tvl: '$1B',
      team: { title: 'Team members', items: [{ name: 'Sam MacPherson' }] },
      investors: { title: 'Investors', items: [{ title: 'Paradigm' }] },
      audits: { title: 'Audits', items: [{ name: 'ChainSecurity' }] },
    },
  ];
  const orderOf = (container: HTMLElement) => {
    const text = container.textContent ?? '';
    return ['Team members', 'Investors', 'Audits']
      .map((title) => [title, text.indexOf(title)] as const)
      .toSorted((a, b) => a[1] - b[1])
      .map(([title]) => title);
  };
  const basisOf = (title: string) =>
    screen
      .getByText(title)
      .closest('[data-flex-basis]')
      ?.getAttribute('data-flex-basis');
  const gapOf = (title: string) =>
    screen
      .getByText(title)
      .closest('[data-flex-basis]')
      ?.getAttribute('data-gap');

  it('puts Audits first and the team on a full row on the phone', () => {
    platformEnv.isNative = true;
    const { container } = render(<ProtocolIntroSection protocolInfo={info} />);
    expect(orderOf(container)).toEqual(['Audits', 'Investors', 'Team members']);
    expect(basisOf('Team members')).toBe('100%');
    expect(basisOf('Audits')).toBe('50%');
  });

  it('keeps the desktop order in columns', () => {
    platformEnv.isNative = false;
    const { container } = render(<ProtocolIntroSection protocolInfo={info} />);
    expect(orderOf(container)).toEqual(['Team members', 'Investors', 'Audits']);
    expect(basisOf('Team members')).toBe('50%');
    expect(gapOf('Team members')).toBe('$2');
  });

  // G2.3: below 768 px the web shows the phone layout, its spacing too
  it('gives a narrow web window the phone order and spacing', () => {
    platformEnv.isNative = false;
    mockNarrowWindow = true;
    try {
      const { container } = render(
        <ProtocolIntroSection protocolInfo={info} />,
      );
      expect(orderOf(container)).toEqual([
        'Audits',
        'Investors',
        'Team members',
      ]);
      expect(basisOf('Team members')).toBe('100%');
      expect(gapOf('Team members')).toBe('$1.5');
    } finally {
      mockNarrowWindow = false;
    }
  });
});
