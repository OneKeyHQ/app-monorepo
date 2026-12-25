/** @jest-environment jsdom */

import type {
  CSSProperties,
  CompositionEventHandler,
  KeyboardEventHandler,
  PropsWithChildren,
  ReactNode,
  Ref,
} from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { createMessengerApi } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerApi';
import { parseIntercomPart } from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerModels';
import type {
  IIntercomImage,
  IIntercomMessengerSession,
  IIntercomPart,
} from '@onekeyhq/shared/src/modules3rdParty/intercom/messengerTypes';
import { uploadIntercomImage } from '@onekeyhq/shared/src/modules3rdParty/intercom/upload';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IIntercomSupportRoute } from '@onekeyhq/shared/src/routes/intercom';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import {
  clearSupportContexts,
  openSupportContext,
} from '../client/supportContextStore';
import { clearSupportLogJobs } from '../client/supportLogStore';
import { MessagePart } from '../components/MessagePart';
import { cleanSupportImage, pickSupportImage } from '../utils/pickSupportImage';

import SupportConversation from './SupportConversation';
import SupportHelp from './SupportHelp';
import SupportHome from './SupportHome';
import SupportMessages from './SupportMessages';

let mockLocked = false;
let mockFailSend = false;
let mockFailRefresh = false;
let mockFocused = true;
let mockUnread = 0;
const mockSetParams = jest.fn();
const mockNavigation = {
  setParams: mockSetParams,
  popStack: jest.fn(),
  pop: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
};
const mockRequest = jest.fn<
  Promise<unknown>,
  [string, Record<string, unknown>?]
>();
const mockSession: IIntercomMessengerSession = createMessengerApi({
  request: mockRequest,
  assertCurrent: async () => {},
});
const mockRoute: {
  name: string;
  key: string;
  params: IIntercomSupportRoute;
} = {
  name: 'IntercomConversation',
  key: 'chat',
  params: { userId: null },
};
// The support stack as the navigator reports it: by default a page pushed onto
// the support home.
let mockStackRoutes = [{ key: 'home' }, { key: 'chat' }];
// Exercise the independent router pages with the same route fixtures.
function SupportScreen() {
  if (mockRoute.name === 'IntercomHome') return <SupportHome />;
  if (mockRoute.name === 'IntercomMessages') return <SupportMessages />;
  if (mockRoute.name === 'IntercomHelp') return <SupportHelp />;
  return <SupportConversation />;
}

const mockCreateSession = jest.fn(async () => mockSession);
// The live session that a reopened screen may reuse, its cached answers and
// the session generation that retires both, as in messenger.ts.
let mockLiveSession: IIntercomMessengerSession | undefined;
let mockSessionGeneration = 0;
const mockSessionListeners = new Set<() => void>();
const mockResponses = new Map<string, unknown>();
function mockRetireSession() {
  mockSessionGeneration += 1;
  mockResponses.clear();
  mockSessionListeners.forEach((listener) => listener());
}

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  createIntercomMessengerSession: () => mockCreateSession(),
  peekIntercomMessengerSession: () => mockLiveSession,
  getIntercomResponseCache: (session: unknown, key: string) => {
    if (!session) return undefined;
    const generation = mockSessionGeneration;
    const live = () => generation === mockSessionGeneration;
    return {
      read: () => (live() ? mockResponses.get(key) : undefined),
      save: (data: unknown) => {
        if (live()) mockResponses.set(key, data);
      },
    };
  },
  getIntercomSessionGeneration: () => mockSessionGeneration,
  subscribeToIntercomSessionGeneration: (listener: () => void) => {
    mockSessionListeners.add(listener);
    return () => {
      mockSessionListeners.delete(listener);
    };
  },
  showIntercom: jest.fn(),
}));
jest.mock('../client/lockState', () => ({
  isIntercomLocked: () => mockLocked,
}));
jest.mock('../client/whenIntercomUnlocked', () => ({
  whenIntercomUnlocked: async () => undefined,
}));
const mockLogUploads: { resolve: () => void; reject: (e: Error) => void }[] =
  [];
jest.mock('@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs', () => ({
  collectLogDigest: async () => ({ sizeBytes: 1 }),
  disposeLogDigest: async () => undefined,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs/uploadLogsWithRetry',
  () => ({
    uploadLogsWithRetry: () =>
      new Promise<void>((resolve, reject) => {
        mockLogUploads.push({ resolve, reject });
      }),
    isLogUploadRateLimitError: () => false,
  }),
);
const mockShowLogsContents = jest.fn<void, []>();
jest.mock(
  '@onekeyhq/kit/src/views/Setting/pages/Tab/exportLogs/showDiagnosticLogsContentsDialog',
  () => ({ showDiagnosticLogsContentsDialog: () => mockShowLogsContents() }),
);
let mockUploadsInTab = false;
const mockAskInTab = jest.fn<void, [string?]>();
jest.mock('../client/supportLogHandoff', () => ({
  uploadsLogsInTab: () => mockUploadsInTab,
  askForLogsInTab: (id?: string) => mockAskInTab(id),
}));
jest.mock('@onekeyhq/shared/src/utils/getInstanceId', () => ({
  getInstanceId: async () => 'install-1',
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/intercom/upload', () => ({
  uploadIntercomImage: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/errors', () => ({ OneKeyLocalError: Error }));
jest.mock('@onekeyhq/shared/src/utils/dateUtils', () => ({
  __esModule: true,
  default: { formatDate: () => '12:00', formatTime: () => '12:00' },
  formatRelativeDate: () => 'Today',
  formatDateWithTimeZone: () => '2026-12-25 20:48 GMT+8',
  formatRelativeTimeAbbr: () => '1m',
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOS: true },
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {
    global_support: 'Support',
    global_send: 'Send',
    global_contact_us: 'Support',
    global_retry: 'Retry',
    global_cancel: 'Cancel',
    global_home: 'Home',
    global_close: 'Close',
    global_search: 'Search',
    support_context_decline__action: 'Don’t send',
    support_context_buy_order__title: 'Buy order',
    support_context_send_details__action: 'Send details',
    support_diagnostic_logs__action: 'Diagnostic logs',
    support_log_consent_send__title: 'Send diagnostic logs?',
    global_remove: 'Remove',
    global_no_data: 'No data',
    global_refresh: 'Refresh',
    support_collaboration__action: 'Collaboration in the app language',
  },
}));
jest.mock('../utils/pickSupportImage', () => ({
  pickSupportImage: jest.fn(),
  cleanSupportImage: jest.fn(async () => {}),
}));
jest.mock('@react-navigation/native', () => ({
  useRoute: () => mockRoute,
  useNavigation: () => mockNavigation,
  useNavigationState: <T,>(
    select: (state: { routes: typeof mockStackRoutes }) => T,
  ) => select({ routes: mockStackRoutes }),
  useIsFocused: () => mockFocused,
}));
jest.mock('@react-navigation/elements', () => ({
  HeaderTitle: ({ children }: PropsWithChildren) => (
    <div role="heading" aria-level={1}>
      {children}
    </div>
  ),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useHelpLink', () => ({
  useHelpLink: () => 'https://help.onekey.so',
}));
jest.mock('@onekeyhq/kit/src/hooks/useIntercomUnreadCount', () => ({
  useIntercomUnreadCount: () => mockUnread,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockFocused,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [mockLocked],
}));
let mockPrime: {
  isLoggedIn: boolean;
  onekeyUserId?: string;
  primeSubscription?: { isActive: boolean };
} = { isLoggedIn: false };
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/prime', () => ({
  usePrimePersistAtom: () => [mockPrime],
}));
// A web IME candidate reaches the field but not the search.
let mockSearchComposing = false;
jest.mock('../../WebView/utils/webViewNavigation', () => ({
  openWebView: jest.fn(),
}));
jest.mock('react-native', () => {
  const { useEffect, useImperativeHandle, useRef } =
    jest.requireActual<typeof import('react')>('react');
  type IScrollEvent = { nativeEvent: { contentOffset: { y: number } } };
  type IListProps<T> = {
    ref?: Ref<unknown>;
    testID?: string;
    style?: CSSProperties;
    data: T[];
    onScroll?: (event: IScrollEvent) => void;
    renderItem: (item: { item: T; index: number }) => ReactNode;
    ListHeaderComponent?: ReactNode;
    ListEmptyComponent?: ReactNode;
    ListFooterComponent?: ReactNode;
  };
  const FlatList = <T,>({
    ref,
    testID,
    style,
    data,
    onScroll,
    renderItem,
    ListHeaderComponent,
    ListEmptyComponent,
    ListFooterComponent,
  }: IListProps<T>) => {
    const node = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => ({
      getScrollableNode: () => node.current,
      scrollToOffset: ({ offset }: { offset: number }) => {
        if (node.current) node.current.scrollTop = offset;
      },
    }));
    return (
      <div
        ref={node}
        data-testid={testID}
        data-scroll-padding={style?.scrollPaddingTop}
        onScroll={({ currentTarget }) =>
          onScroll?.({
            nativeEvent: { contentOffset: { y: currentTarget.scrollTop } },
          })
        }
      >
        {ListHeaderComponent}
        {data.length ? null : ListEmptyComponent}
        {data.map((item, index) => (
          <div key={index}>{renderItem({ item, index })}</div>
        ))}
        {ListFooterComponent}
      </div>
    );
  };
  // Like React Native's native driver: only an animated list feeds a value, and
  // only while a mounted view uses that value.
  class Value {
    views = 0;

    constructor(public current: number) {}

    interpolate({
      inputRange: [from, to],
      outputRange: [low, high],
      extrapolate,
    }: {
      inputRange: number[];
      outputRange: number[];
      extrapolate?: string;
    }) {
      return {
        source: this,
        read: () => {
          const part = (this.current - from) / (to - from);
          return (
            low +
            (high - low) *
              (extrapolate === 'clamp' ? Math.min(Math.max(part, 0), 1) : part)
          );
        },
      };
    }
  }
  type IAnimatedEvent = { follow: (event: IScrollEvent) => void };
  return {
    View: ({ children }: PropsWithChildren) => <div>{children}</div>,
    StyleSheet: { hairlineWidth: 1, absoluteFill: { position: 'absolute' } },
    Keyboard: { dismiss: jest.fn() },
    AppState: {
      currentState: 'active',
      addEventListener: () => ({ remove: jest.fn() }),
    },
    FlatList,
    Animated: {
      Value,
      event: ([{ nativeEvent }]: [
        { nativeEvent: { contentOffset: { y: Value } } },
      ]): IAnimatedEvent => ({
        follow: (event) => {
          const value = nativeEvent.contentOffset.y;
          if (value.views) value.current = event.nativeEvent.contentOffset.y;
        },
      }),
      FlatList: <T,>({
        onScroll,
        ...props
      }: Omit<IListProps<T>, 'onScroll'> & { onScroll: IAnimatedEvent }) => (
        <FlatList {...props} onScroll={onScroll.follow} />
      ),
      View: ({
        testID,
        style,
      }: {
        testID?: string;
        style: {
          top: number;
          height: number;
          display: string;
          backgroundColor: string;
          opacity: ReturnType<Value['interpolate']>;
        };
      }) => {
        const { source, read } = style.opacity;
        useEffect(() => {
          source.views += 1;
          return () => {
            source.views -= 1;
          };
        }, [source]);
        return (
          <div
            data-testid={testID}
            data-top={style.top}
            data-height={style.height}
            data-display={style.display}
            data-bg={style.backgroundColor}
            data-opacity={read()}
          />
        );
      },
    },
  };
});
// Reads the list's offset on each render instead of on the UI thread.
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  type IList = { getScrollableNode: () => HTMLElement };
  type IAnimatedStyle = {
    opacity?: number;
    transform?: { translateY: number }[];
  };
  return {
    __esModule: true,
    default: {
      View: ({
        testID,
        style,
        children,
      }: PropsWithChildren<{ testID?: string; style: IAnimatedStyle[] }>) => {
        const { opacity, transform }: IAnimatedStyle = Object.assign(
          {},
          ...style,
        );
        return (
          <div
            data-testid={testID}
            data-opacity={opacity}
            data-shift={transform?.[0].translateY}
          >
            {children}
          </div>
        );
      },
    },
    useAnimatedRef: () => useRef(null),
    useScrollOffset: (list: { current: IList | null }) => ({
      get value() {
        return list.current?.getScrollableNode().scrollTop ?? 0;
      },
    }),
    useAnimatedStyle: (style: () => IAnimatedStyle) => style(),
  };
});
jest.mock('@onekeyhq/components', () => {
  const View = ({
    children,
    testID,
    onPress,
    numberOfLines,
    color,
    bg,
    position,
    top,
    height,
    ref,
    tabIndex,
    onKeyDown,
  }: PropsWithChildren<{
    testID?: string;
    onPress?: () => void;
    numberOfLines?: number;
    color?: string;
    bg?: string;
    position?: string;
    top?: number;
    height?: number;
    ref?: Ref<HTMLButtonElement>;
    tabIndex?: number;
    onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
  }>) =>
    onPress ? (
      <button
        type="button"
        ref={ref}
        data-testid={testID}
        tabIndex={tabIndex}
        onKeyDown={onKeyDown}
        onClick={onPress}
      >
        {children}
      </button>
    ) : (
      <div
        data-testid={testID}
        data-number-of-lines={numberOfLines}
        data-color={color}
        data-bg={bg}
        data-position={position}
        data-top={top}
        data-height={height}
      >
        {children}
      </div>
    );
  const Button = ({
    children,
    onPress,
    disabled,
    testID,
    accessibilityLabel,
    title,
    style,
  }: PropsWithChildren<{
    onPress?: () => void;
    disabled?: boolean;
    testID?: string;
    accessibilityLabel?: string;
    // On an icon button this is the tooltip.
    title?: string;
    style?: CSSProperties;
  }>) => (
    <button
      type="button"
      data-testid={testID}
      data-scroll-margin-top={style?.scrollMarginTop}
      data-scroll-margin-bottom={style?.scrollMarginBottom}
      aria-label={accessibilityLabel}
      title={title}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onPress?.();
      }}
    >
      {children}
    </button>
  );
  return {
    ActionList: ({
      items,
    }: {
      items: { testID: string; onPress: (close: () => void) => void }[];
    }) =>
      items.map(({ testID, onPress }) => (
        <Button
          key={testID}
          testID={testID}
          onPress={() => onPress(() => undefined)}
        />
      )),
    Divider: () => null,
    useSafeAreaInsets: () => ({ top: 24, bottom: 0 }),
    useTheme: () => ({
      bg: { val: '#ffffff' },
      bgApp: { val: '#ffffff' },
      bgSubdued: { val: '#eeeeee' },
      text: { val: '#000000' },
    }),
    Page: Object.assign(View, {
      Header: ({
        title,
        headerTitle,
        headerRight,
        headerShown,
      }: {
        title?: string;
        headerTitle?: () => ReactNode;
        headerRight?: () => ReactNode;
        headerShown?: boolean;
      }) => (
        // Like the real navigation bar, keyed by its title: a new title
        // remounts the bar together with its buttons.
        <div
          key={title}
          data-testid="navigation-bar"
          data-shown={headerShown !== false}
          data-title={title}
        >
          {headerTitle?.()}
          {headerRight?.()}
        </div>
      ),
      Body: View,
      Footer: View,
    }),
    Button,
    IconButton: Button,
    GlassButtonCapsule: ({ children }: PropsWithChildren) => children,
    isLiquidGlassAvailable: () => false,
    HeaderIconButton: Button,
    HeaderButtonGroup: View,
    NavBackButton: ({ onPress }: { onPress?: () => void }) => (
      <Button testID="nav-header-back" onPress={onPress} />
    ),
    NavCloseButton: ({ onPress }: { onPress?: () => void }) => (
      <Button testID="nav-header-close" onPress={onPress} />
    ),
    YStack: View,
    XStack: View,
    // Only the unread dot is a Stack here; expose its color token and size.
    Stack: ({
      testID,
      bg,
      width,
      height,
    }: {
      testID?: string;
      bg?: string;
      width?: number | string;
      height?: number | string;
    }) => (
      <div data-testid={testID} data-bg={bg} data-size={`${width}x${height}`} />
    ),
    LinearGradient: View,
    SizableText: View,
    Skeleton: Object.assign(View, {
      BodySm: View,
      BodyMd: View,
      BodyLg: View,
      HeadingMd: View,
      HeadingLg: View,
    }),
    Spinner: () => <div>Loading</div>,
    Icon: () => null,
    Checkbox: ({
      testID,
      value,
      disabled,
      onChange,
    }: {
      testID: string;
      value: boolean;
      disabled: boolean;
      onChange: (value: boolean) => void;
    }) => (
      <input
        type="checkbox"
        data-testid={testID}
        checked={value}
        disabled={disabled}
        onClick={(event) => event.stopPropagation()}
        onChange={() => onChange(!value)}
      />
    ),
    Image: ({
      source,
      cachePolicy,
    }: {
      source?: { uri: string };
      cachePolicy?: string;
    }) => (
      <img
        src={source?.uri}
        data-cache-policy={cachePolicy}
        alt="Support attachment"
      />
    ),
    Empty: ({
      title,
      buttonProps,
    }: {
      title?: string;
      buttonProps?: {
        children?: ReactNode;
        onPress?: () => void;
        testID?: string;
      };
    }) => (
      <div>
        {title}
        {buttonProps ? (
          <Button {...buttonProps} testID={buttonProps.testID} />
        ) : null}
      </div>
    ),
    Input: ({
      value,
      onChangeText,
      editable,
      testID,
    }: {
      value: string;
      onChangeText: (text: string) => void;
      editable: boolean;
      testID: string;
    }) => (
      <input
        data-testid={testID}
        value={value}
        disabled={!editable}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
    SearchBar: ({
      value,
      onChangeText,
      onSearchTextChange,
      testID,
    }: {
      value: string;
      onChangeText: (text: string) => void;
      onSearchTextChange?: (text: string) => void;
      testID: string;
    }) => (
      <input
        data-testid={testID}
        value={value}
        onChange={(event) => {
          onChangeText(event.target.value);
          if (!mockSearchComposing) onSearchTextChange?.(event.target.value);
        }}
      />
    ),
    TextArea: ({
      value,
      onChangeText,
      onKeyPress,
      onCompositionStart,
      onCompositionEnd,
      editable,
      maxLength,
      testID,
    }: {
      value: string;
      onChangeText: (text: string) => void;
      maxLength?: number;
      onKeyPress?: KeyboardEventHandler<HTMLTextAreaElement>;
      onCompositionStart?: CompositionEventHandler<HTMLTextAreaElement>;
      onCompositionEnd?: CompositionEventHandler<HTMLTextAreaElement>;
      editable: boolean;
      testID: string;
    }) => (
      <textarea
        data-testid={testID}
        value={value}
        disabled={!editable}
        maxLength={maxLength}
        onChange={(event) => onChangeText(event.target.value)}
        // RN-web maps onKeyPress to keydown.
        onKeyDown={onKeyPress}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
      />
    ),
  };
});

const part = {
  id: 'part-1',
  created_at: 1_700_000_000,
  body: [{ type: 'paragraph', text: 'Hello support' }],
};
const conversation = {
  id: '42',
  read: true,
  conversation_parts: [part],
  composer_state: { visibility: 'visible_and_enabled' },
};

function formPart(value: string): IIntercomPart {
  return {
    id: 'form-part',
    createdAt: 0,
    isAdmin: true,
    author: 'Support',
    blocks: [],
    replies: [],
    hasUnsupportedContent: false,
    form: {
      title: 'Contact',
      fields: [
        {
          identifier: 'email',
          label: 'Email',
          type: 'email',
          value,
          disabled: false,
        },
      ],
    },
  };
}

it('follows refreshed form values while preserving unsaved local edits', () => {
  const { rerender } = render(
    <MessagePart part={formPart('before@example.com')} />,
  );
  const input = screen.getByTestId('support-form-email') as HTMLInputElement;
  rerender(<MessagePart part={formPart('updated@example.com')} />);
  expect(screen.getByTestId('support-form-email')).toBe(input);
  expect(input.value).toBe('updated@example.com');
  fireEvent.change(input, { target: { value: 'draft@example.com' } });
  rerender(<MessagePart part={formPart('latest@example.com')} />);
  expect(input.value).toBe('draft@example.com');
  fireEvent.change(input, { target: { value: 'latest@example.com' } });
  rerender(<MessagePart part={formPart('next@example.com')} />);
  expect(input.value).toBe('next@example.com');
});

it.each([true, false])(
  'updates a submitted form from the server only after success=%s',
  async (success) => {
    let finish!: () => void;
    const submit = jest.fn(
      () =>
        new Promise<boolean>((resolve, reject) => {
          finish = () =>
            success
              ? resolve(true)
              : reject(new OneKeyLocalError('Form submission failed'));
        }),
    );
    const { rerender } = render(
      <MessagePart part={formPart('')} onFormSubmit={submit} />,
    );
    const input = screen.getByTestId('support-form-email') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Draft@example.com' } });
    fireEvent.click(screen.getByTestId('support-form-submit-email'));
    expect(submit).toHaveBeenCalledWith(
      'form-part',
      'email',
      'Draft@example.com',
    );
    expect(input.disabled).toBe(true);
    rerender(
      <MessagePart
        part={formPart('draft@example.com')}
        onFormSubmit={submit}
      />,
    );
    expect(input.value).toBe('Draft@example.com');
    await act(async () => finish());
    expect(screen.getByTestId('support-form-email')).toBe(input);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe(
      success ? 'draft@example.com' : 'Draft@example.com',
    );
    fireEvent.click(screen.getByTestId('support-form-submit-email'));
    expect(submit).toHaveBeenLastCalledWith(
      'form-part',
      'email',
      success ? 'draft@example.com' : 'Draft@example.com',
    );
    await act(async () => finish());
  },
);

it('keeps each link label in a message on one line', () => {
  const url = 'https://www.youtube.com/shorts/lqFEoAhMQys';
  render(
    <MessagePart
      part={{
        id: 'links',
        createdAt: 0,
        isAdmin: true,
        author: 'Support',
        blocks: [
          { type: 'paragraph', text: url, links: [{ text: url, url }] },
          { type: 'link', title: 'Unboxing walkthrough', url },
          {
            type: 'attachmentList',
            attachments: [{ name: 'setup_checklist_v2.pdf', url }],
          },
        ],
        replies: [],
        hasUnsupportedContent: false,
      }}
    />,
  );
  for (const [testID, label] of [
    ['support-inline-link-links', url],
    ['support-link-links-1', 'Unboxing walkthrough'],
    ['support-attachment-links', 'setup_checklist_v2.pdf'],
  ]) {
    expect(
      within(screen.getByTestId(testID)).getByText(label).dataset.numberOfLines,
    ).toBe('1');
  }
  fireEvent.click(screen.getByTestId('support-inline-link-links'));
  expect(openUrlExternal).toHaveBeenLastCalledWith(url);
});

it('turns line breaks in a link label into spaces', () => {
  const url = 'https://help.onekey.so/articles/1';
  render(
    <MessagePart
      part={parseIntercomPart({
        id: 'breaks',
        body: [
          {
            type: 'paragraph',
            text: `<a href="${url}">Guide<br>Device recovery</a>`,
          },
          { type: 'link', title: 'Guide<br>Device recovery', url },
        ],
        attachments: [{ name: 'setup\r\nchecklist.pdf', url }],
      })}
    />,
  );
  for (const [testID, label] of [
    ['support-inline-link-breaks', 'Guide Device recovery'],
    ['support-link-breaks-1', 'Guide Device recovery'],
    ['support-attachment-breaks', 'setup checklist.pdf'],
  ]) {
    // Text queries ignore line breaks; `textContent` keeps them.
    expect(screen.getByTestId(testID).textContent).toBe(label);
  }
});

it.each([
  [true, '$textSubdued'],
  // `$textInverseSubdued` is too faint on the hover and press fill.
  [false, '$textInverse'],
])(
  'keeps inline link text readable in a message from support=%s',
  (isAdmin, color) => {
    const url = 'https://onekey.so/';
    render(
      <MessagePart
        part={{
          id: 'inline',
          createdAt: 0,
          isAdmin,
          author: '',
          blocks: [
            { type: 'paragraph', text: url, links: [{ text: url, url }] },
          ],
          replies: [],
          hasUnsupportedContent: false,
        }}
      />,
    );
    expect(
      within(screen.getByTestId('support-inline-link-inline')).getByText(url)
        .dataset.color,
    ).toBe(color);
  },
);

it.each([false, true])(
  'retains a saved form after GET failure and respects newer local edits=%s on recovery',
  async (editBeforeRecovery) => {
    mockRoute.params = { userId: null, conversationId: '42' };
    let saved = 'before@example.com';
    let failRefresh = false;
    const posted: string[] = [];
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'conversations/42/form') {
        const submitted = parameters?.form_params as { value: string };
        posted.push(submitted.value);
        saved = submitted.value.toLowerCase();
        failRefresh = true;
        return {};
      }
      if (path === 'conversations/42') {
        if (failRefresh) throw new OneKeyLocalError('Refresh failed');
        return {
          ...conversation,
          conversation_parts: [
            {
              ...part,
              participant_is_admin: true,
              form: formPart(saved).form,
            },
          ],
        };
      }
      return {};
    });
    render(<SupportScreen />);
    const input = (await screen.findByTestId(
      'support-form-email',
    )) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Saved@example.com' } });
    fireEvent.click(screen.getByTestId('support-form-submit-email'));
    await screen.findByTestId('support-retry');
    await waitFor(() => expect(input.disabled).toBe(false));
    expect(input.value).toBe('Saved@example.com');
    fireEvent.click(screen.getByTestId('support-form-submit-email'));
    await waitFor(() => expect(posted).toHaveLength(2));
    await waitFor(() => expect(input.disabled).toBe(false));
    expect(posted).toEqual(['Saved@example.com', 'Saved@example.com']);
    if (editBeforeRecovery)
      fireEvent.change(input, { target: { value: 'next-draft@example.com' } });
    failRefresh = false;
    fireEvent.click(screen.getByTestId('support-retry'));
    await waitFor(() =>
      expect(screen.queryByTestId('support-retry')).toBeNull(),
    );
    await waitFor(() =>
      expect(input.value).toBe(
        editBeforeRecovery ? 'next-draft@example.com' : 'saved@example.com',
      ),
    );
  },
);

beforeEach(() => {
  jest.clearAllMocks();
  mockLocked = false;
  mockFailSend = false;
  mockFailRefresh = false;
  mockFocused = true;
  mockUnread = 0;
  mockPrime = { isLoggedIn: false };
  mockSearchComposing = false;
  clearSupportContexts();
  clearSupportLogJobs();
  mockLogUploads.length = 0;
  mockUploadsInTab = false;
  mockLiveSession = undefined;
  mockResponses.clear();
  mockRoute.name = 'IntercomConversation';
  mockRoute.params = { userId: null };
  mockStackRoutes = [{ key: 'home' }, { key: 'chat' }];
  mockRequest.mockReset().mockImplementation(async (path) => {
    if (path === 'home')
      return {
        cards: [
          {
            type: 'spaces',
            space_items: [
              { type: 'home', label: 'Home' },
              { type: 'messages', label: 'Messages' },
            ],
          },
          { type: 'recent_conversation', limit: 2 },
          {
            type: 'help_center',
            suggested_articles: [
              {
                id: '123',
                title: 'Contact Us',
                url: 'https://help.onekey.so/en/articles/123',
              },
            ],
          },
          {
            type: 'external_links',
            links: [
              {
                label: 'Looking for collaboration?',
                href: 'https://help.onekey.so/en/articles/456',
              },
            ],
          },
        ],
      };
    if (path === 'new_conversation_content')
      return {
        new_conversation: { cta: { text: 'Start a conversation' } },
        request_id: 'open-1',
      };
    if (path === 'messages') {
      if (mockFailSend) throw new OneKeyLocalError('offline');
      return conversation;
    }
    if (path === 'conversations/42') {
      if (mockFailRefresh) throw new OneKeyLocalError('offline');
      return conversation;
    }
    if (path === 'conversations/42/reply') return { ...part, id: 'part-2' };
    if (path === 'conversations')
      return {
        conversation_page: {
          conversations: [conversation],
          more_pages_available: true,
        },
      };
    throw new OneKeyLocalError(`Unexpected request: ${path}`);
  });
});

it('opens the RN home, message list and an existing conversation', async () => {
  mockRoute.name = 'IntercomHome';
  render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  expect(screen.getByTestId('support-message-history').textContent).toBe(
    'Messages',
  );
  expect(screen.queryByTestId('support-help-center')).toBeNull();
  fireEvent.click(screen.getByTestId('support-help-search'));
  expect(mockNavigation.push).toHaveBeenCalledWith('IntercomHelp', {
    userId: null,
  });
  fireEvent.click(screen.getByTestId('support-article-123'));
  expect(openUrlExternal).toHaveBeenCalledWith(
    'https://help.onekey.so/en/articles/123',
  );
  fireEvent.click(screen.getByTestId('support-home-external-link'));
  expect(openUrlExternal).toHaveBeenCalledWith(
    'https://help.onekey.so/en/articles/456',
  );
  // The message list is a tab of the same screen, not a pushed page.
  fireEvent.click(screen.getByTestId('support-message-history'));
  await screen.findByTestId('support-messages-title');
  expect(screen.queryByTestId('support-home-header')).toBeNull();
  expect(mockNavigation.push).not.toHaveBeenCalledWith(
    'IntercomMessages',
    expect.anything(),
  );
  fireEvent.click(screen.getByTestId('support-conversation-42'));
  expect(mockNavigation.push).toHaveBeenCalledWith('IntercomConversation', {
    userId: null,
    conversationId: '42',
  });
  fireEvent.click(screen.getByTestId('support-new-conversation'));
  expect(mockNavigation.push).toHaveBeenCalledWith('IntercomConversation', {
    userId: null,
    conversationId: undefined,
  });
});

it('offers Sifu coaching under the new conversation card on Home only', async () => {
  mockRoute.name = 'IntercomHome';
  render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  const sifu = screen.getByTestId('support-sifu');
  // Between starting a conversation and the help center.
  expect(
    screen
      .getByTestId('support-new-conversation')
      .compareDocumentPosition(sifu),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(
    sifu.compareDocumentPosition(screen.getByTestId('support-help-card')),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  fireEvent.click(sifu);
  expect(openUrlExternal).toHaveBeenLastCalledWith(
    'https://onekey.so/products/onekey-sifu?utm_source=app_support_hub',
  );
  fireEvent.click(screen.getByTestId('support-message-history'));
  await screen.findByTestId('support-messages-title');
  expect(screen.queryByTestId('support-sifu')).toBeNull();
});

it('opens the Sifu page once for a press of Enter or Space', async () => {
  mockRoute.name = 'IntercomHome';
  render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  const sifu = screen.getByTestId('support-sifu');
  expect(sifu.getAttribute('tabindex')).toBe('0');
  jest.mocked(openUrlExternal).mockClear();
  fireEvent.keyDown(sifu, { key: 'Tab' });
  expect(openUrlExternal).not.toHaveBeenCalled();
  fireEvent.keyDown(sifu, { key: 'Enter' });
  // Held down, the key repeats.
  fireEvent.keyDown(sifu, { key: 'Enter', repeat: true });
  expect(openUrlExternal).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(sifu, { key: ' ' });
  expect(openUrlExternal).toHaveBeenCalledTimes(2);
  expect(openUrlExternal).toHaveBeenLastCalledWith(
    'https://onekey.so/products/onekey-sifu?utm_source=app_support_hub',
  );
});

it('marks an unread conversation and the messages tab with the same red dot', async () => {
  mockUnread = 1;
  mockRoute.name = 'IntercomHome';
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'conversations'
      ? {
          conversation_page: {
            conversations: [{ ...conversation, read: false }],
          },
        }
      : original?.(path, parameters),
  );
  render(<SupportScreen />);
  const rowDot = await screen.findByTestId('support-unread-42');
  const tabDot = screen.getByTestId('support-message-history-unread-dot');
  expect(rowDot.dataset.bg).toBe('$bgCriticalStrong');
  expect(tabDot.dataset.bg).toBe('$bgCriticalStrong');
  // Literal 8 dp, not the size token Android scales down on narrow screens.
  expect(rowDot.dataset.size).toBe('8x8');
  expect(tabDot.dataset.size).toBe('8x8');
});

it.each(['cursor', 'page'])(
  'loads three inbox pages using %s pagination',
  async (pagination) => {
    mockRoute.name = 'IntercomMessages';
    const original = mockRequest.getMockImplementation();
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path !== 'conversations') return original?.(path, parameters);
      let page = 1;
      if (parameters?.page === 3 || parameters?.before === 200) page = 3;
      else if (parameters?.page === 2 || parameters?.before === 300) page = 2;
      const conversations = [
        {
          ...conversation,
          id: String(page * 42),
          updated_at: 400 - page * 100,
        },
      ];
      return pagination === 'page'
        ? { conversations, pages: { page, total_pages: 3 } }
        : {
            conversation_page: {
              conversations,
              more_pages_available: page < 3,
            },
          };
    });
    render(<SupportScreen />);
    await screen.findByTestId('support-conversation-42');
    fireEvent.click(screen.getByTestId('support-load-more'));
    await screen.findByTestId('support-conversation-84');
    fireEvent.click(screen.getByTestId('support-load-more'));
    await screen.findByTestId('support-conversation-126');
    expect(
      mockRequest.mock.calls.filter(([path]) => path === 'conversations'),
    ).toEqual([
      ['conversations', { per_page: 20 }],
      [
        'conversations',
        {
          per_page: 20,
          ...(pagination === 'page' ? { page: 2 } : { before: 300 }),
        },
      ],
      [
        'conversations',
        {
          per_page: 20,
          ...(pagination === 'page' ? { page: 3 } : { before: 200 }),
        },
      ],
    ]);
    expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
    expect(screen.getByTestId('support-conversation-84')).toBeTruthy();
    expect(screen.queryByTestId('support-load-more')).toBeNull();
  },
);

it('discards an older inbox page when the user refreshes during pagination', async () => {
  mockRoute.name = 'IntercomMessages';
  render(<SupportScreen />);
  await screen.findByTestId('support-load-more');
  let resolvePage!: (value: unknown) => void;
  mockRequest.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolvePage = resolve;
      }),
  );
  fireEvent.click(screen.getByTestId('support-load-more'));
  fireEvent.click(screen.getByTestId('support-refresh'));
  await act(async () => {
    resolvePage({
      conversation_page: {
        conversations: [{ ...conversation, id: 'stale' }],
        more_pages_available: false,
      },
    });
  });
  expect(screen.queryByTestId('support-conversation-stale')).toBeNull();
  expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
});

async function enterMessage(text: string) {
  await waitFor(() =>
    expect(
      (screen.getByTestId('support-message-input') as HTMLTextAreaElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.change(screen.getByTestId('support-message-input'), {
    target: { value: text },
  });
  fireEvent.click(screen.getByTestId('support-send'));
}

it('creates a conversation and sends to it after the route params update', async () => {
  const view = render(<SupportScreen />);
  await enterMessage('Hello support');
  await waitFor(() =>
    expect(mockSetParams).toHaveBeenCalledWith({ conversationId: '42' }),
  );
  expect(mockRequest).toHaveBeenCalledWith(
    'messages',
    expect.objectContaining({
      messenger_open_request_id: 'open-1',
      blocks: [{ type: 'paragraph', text: 'Hello support' }],
      client_assigned_uuid: expect.any(String),
    }),
  );
  const composer = screen.getByTestId(
    'support-message-input',
  ) as HTMLTextAreaElement;
  fireEvent.change(composer, { target: { value: 'Unsent next draft' } });
  composer.focus();
  mockRoute.params = { userId: null, conversationId: '42' };
  view.rerender(<SupportScreen />);
  expect(screen.getByTestId('support-message-input')).toBe(composer);
  expect(composer.value).toBe('Unsent next draft');
  expect(document.activeElement).toBe(composer);
  await enterMessage('Another message');
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      'conversations/42/reply',
      expect.objectContaining({
        blocks: [{ type: 'paragraph', text: 'Another message' }],
      }),
    ),
  );
});

it('cleans a delayed image selection when the route changes', async () => {
  const selection = deferred<IIntercomImage>();
  jest.mocked(pickSupportImage).mockReturnValueOnce(selection.promise);
  mockRoute.params = { userId: null, conversationId: '42' };
  const view = render(<SupportScreen />);
  await screen.findByText('Hello support');
  fireEvent.click(screen.getByTestId('support-add-photo'));
  mockRoute.params = { userId: null };
  view.rerender(<SupportScreen />);
  await act(async () =>
    selection.resolve({
      path: 'file:///test-image.jpg',
      filename: 'test-image.jpg',
      mime: 'image/jpeg',
      size: 100,
      width: 10,
      height: 10,
    }),
  );
  expect(cleanSupportImage).toHaveBeenCalledWith('file:///test-image.jpg');
  expect(screen.queryByTestId('support-remove-image')).toBeNull();
});

it('aborts an old route upload and never posts its late result into either conversation', async () => {
  const upload = deferred<Awaited<ReturnType<typeof uploadIntercomImage>>>();
  jest.mocked(uploadIntercomImage).mockReturnValueOnce(upload.promise);
  jest.mocked(pickSupportImage).mockResolvedValueOnce({
    path: 'file:///test-upload.jpg',
    filename: 'test-upload.jpg',
    mime: 'image/jpeg',
    size: 100,
    width: 10,
    height: 10,
  });
  mockRoute.params = { userId: null, conversationId: '42' };
  const view = render(<SupportScreen />);
  await screen.findByText('Hello support');
  fireEvent.click(screen.getByTestId('support-add-photo'));
  await screen.findByTestId('support-remove-image');
  fireEvent.click(screen.getByTestId('support-send'));
  await waitFor(() => expect(uploadIntercomImage).toHaveBeenCalled());
  const signal = jest.mocked(uploadIntercomImage).mock.calls[0][2];
  mockRoute.params = { userId: null };
  view.rerender(<SupportScreen />);
  expect(signal?.aborted).toBe(true);
  expect(cleanSupportImage).toHaveBeenCalledWith('file:///test-upload.jpg');
  await act(async () =>
    upload.resolve({
      type: 'image',
      url: 'https://downloads.intercomcdn.com/test-image.jpg',
      width: 10,
      height: 10,
    }),
  );
  expect(mockRequest).not.toHaveBeenCalledWith(
    'conversations/42/reply',
    expect.anything(),
  );
  expect(mockRequest).not.toHaveBeenCalledWith('messages', expect.anything());
  expect(screen.queryByTestId('support-pending-message')).toBeNull();
});

it('retries with the same UUID after a failed send', async () => {
  mockFailSend = true;
  render(<SupportScreen />);
  await enterMessage('Hello support');
  await screen.findByTestId('support-retry-send');
  const first = mockRequest.mock.calls.find(
    ([path]) => path === 'messages',
  )?.[1];
  mockFailSend = false;
  fireEvent.click(screen.getByTestId('support-retry-send'));
  await waitFor(() =>
    expect(mockSetParams).toHaveBeenCalledWith({ conversationId: '42' }),
  );
  const attempts = mockRequest.mock.calls.filter(
    ([path]) => path === 'messages',
  );
  expect(attempts).toHaveLength(2);
  expect(attempts[1][1]).toEqual(first);
});

it('keeps what was typed meanwhile when a failed message is discarded', async () => {
  mockFailSend = true;
  render(<SupportScreen />);
  await enterMessage('Hello support');
  await screen.findByTestId('support-retry-send');
  // Typing goes on while a message is out.
  fireEvent.change(screen.getByTestId('support-message-input'), {
    target: { value: 'One more thing' },
  });
  fireEvent.click(screen.getByTestId('support-discard-send'));
  expect(
    (screen.getByTestId('support-message-input') as HTMLTextAreaElement).value,
  ).toBe('Hello support\nOne more thing');
});

it('keeps all of a discarded message that runs past the length limit', async () => {
  mockFailSend = true;
  render(<SupportScreen />);
  const long = 'a'.repeat(9990);
  await enterMessage(long);
  await screen.findByTestId('support-retry-send');
  const meanwhile = 'b'.repeat(100);
  fireEvent.change(screen.getByTestId('support-message-input'), {
    target: { value: meanwhile },
  });
  fireEvent.click(screen.getByTestId('support-discard-send'));
  const input = screen.getByTestId(
    'support-message-input',
  ) as HTMLTextAreaElement;
  expect(input.value).toBe(`${long}\n${meanwhile}`);
  expect(input.maxLength).toBeGreaterThanOrEqual(input.value.length);
});

it('does not offer to resend an acknowledged message when its refresh fails', async () => {
  mockFailRefresh = true;
  render(<SupportScreen />);
  await enterMessage('Hello support');
  await waitFor(() => expect(mockSetParams).toHaveBeenCalled());
  await screen.findByTestId('support-retry');
  expect(screen.queryByTestId('support-retry-send')).toBeNull();
  expect(screen.getByText('Hello support')).toBeTruthy();
});

it('removes the draft and conversation when the app locks', async () => {
  const view = render(<SupportScreen />);
  await screen.findByTestId('support-message-input');
  fireEvent.change(screen.getByTestId('support-message-input'), {
    target: { value: 'private draft' },
  });
  await act(async () => {
    mockLocked = true;
    view.rerender(<SupportScreen />);
  });
  expect(screen.queryByTestId('support-message-input')).toBeNull();
  await act(async () => {
    mockLocked = false;
    view.rerender(<SupportScreen />);
  });
  const composer = await screen.findByTestId('support-message-input');
  expect((composer as HTMLTextAreaElement).value).toBe('');
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

it('isolates reused route params from old drafts and delayed replies', async () => {
  const reply = deferred<unknown>();
  mockRoute.params = { userId: null, conversationId: '42' };
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) => {
    if (path === 'conversations/42/reply') return reply.promise;
    if (path === 'conversations/84')
      return {
        ...conversation,
        id: '84',
        conversation_parts: [
          {
            ...part,
            id: 'thread-b',
            body: [{ type: 'paragraph', text: 'Thread B' }],
          },
        ],
      };
    if (path === 'conversations/84/reply')
      return {
        ...part,
        id: 'reply-b',
        body: [{ type: 'paragraph', text: 'Reply B' }],
      };
    return original?.(path, parameters);
  });
  const view = render(<SupportScreen />);
  await enterMessage('Reply A');
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      'conversations/42/reply',
      expect.any(Object),
    ),
  );
  fireEvent.change(screen.getByTestId('support-message-input'), {
    target: { value: 'old private draft' },
  });
  mockRoute.params = { userId: null, conversationId: '84' };
  view.rerender(<SupportScreen />);
  await screen.findByText('Thread B');
  expect(
    (screen.getByTestId('support-message-input') as HTMLTextAreaElement).value,
  ).toBe('');
  expect(screen.queryByTestId('support-pending-message')).toBeNull();
  await act(async () =>
    reply.resolve({
      ...part,
      id: 'late-a',
      body: [{ type: 'paragraph', text: 'Late reply A' }],
    }),
  );
  expect(screen.queryByText('Late reply A')).toBeNull();
  await enterMessage('Reply B');
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      'conversations/84/reply',
      expect.any(Object),
    ),
  );
});

it.each(['blur', 'unmount'])(
  'does not mark a late conversation read after %s',
  async (mode) => {
    const loaded = deferred<unknown>();
    mockRoute.params = { userId: null, conversationId: '42' };
    mockRequest.mockImplementation(async (path) => {
      if (path === 'conversations/42') return loaded.promise;
      return {};
    });
    const view = render(<SupportScreen />);
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        'conversations/42',
        expect.any(Object),
      ),
    );
    if (mode === 'unmount') view.unmount();
    else {
      mockFocused = false;
      view.rerender(<SupportScreen />);
    }
    await act(async () => loaded.resolve({ ...conversation, read: false }));
    expect(mockRequest).not.toHaveBeenCalledWith('conversations/42/read');
  },
);

it('does not acknowledge cached unread data again until a fresh foreground response arrives', async () => {
  const refreshed = deferred<unknown>();
  mockRoute.params = { userId: null, conversationId: '42' };
  let loads = 0;
  mockRequest.mockImplementation(async (path) => {
    if (path === 'conversations/42') {
      loads += 1;
      return loads === 1 ? { ...conversation, read: false } : refreshed.promise;
    }
    return {};
  });
  const view = render(<SupportScreen />);
  await screen.findByText('Hello support');
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith('conversations/42/read'),
  );
  const readCount = () =>
    mockRequest.mock.calls.filter(([path]) => path === 'conversations/42/read')
      .length;
  expect(readCount()).toBe(1);
  mockFocused = false;
  view.rerender(<SupportScreen />);
  expect(screen.getByText('Hello support')).toBeTruthy();
  mockFocused = true;
  view.rerender(<SupportScreen />);
  await waitFor(() => expect(loads).toBe(2));
  expect(screen.getByText('Hello support')).toBeTruthy();
  expect(readCount()).toBe(1);
  await act(async () => refreshed.resolve({ ...conversation, read: false }));
  await waitFor(() => expect(readCount()).toBe(2));
});

it('shows the priority note only to Prime members', async () => {
  mockRoute.name = 'IntercomHome';
  const view = render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  expect(screen.queryByTestId('support-home-prime-note')).toBeNull();
  view.unmount();
  mockPrime = {
    isLoggedIn: true,
    onekeyUserId: 'user-1',
    primeSubscription: { isActive: true },
  };
  mockRoute.params = { userId: 'user-1' };
  render(<SupportScreen />);
  await screen.findByTestId('support-home-prime-note');
});

it('keeps the suggestions while a web IME candidate is composed', async () => {
  mockRoute.name = 'IntercomHelp';
  render(<SupportScreen />);
  await screen.findByTestId('support-help-suggested');
  mockSearchComposing = true;
  fireEvent.change(screen.getByTestId('support-help-search-input'), {
    target: { value: 'zhu' },
  });
  expect(screen.getByTestId('support-help-suggested')).toBeTruthy();
  expect(screen.queryByTestId('support-help-contact')).toBeNull();
  expect(mockRequest).not.toHaveBeenCalledWith(
    'articles/search',
    expect.anything(),
  );
});

it('opens a new conversation on the team greeting', async () => {
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'new_conversation_content'
      ? {
          new_conversation: {
            cta: { text: 'Start a conversation' },
            team_intro: 'Ask us anything, or share your feedback.',
          },
          request_id: 'open-1',
        }
      : original?.(path, parameters),
  );
  render(<SupportScreen />);
  const intro = await screen.findByTestId('support-chat-intro');
  expect(intro.textContent).toContain(
    'Ask us anything, or share your feedback.',
  );
});

it('greets a new conversation with the home introduction without a welcome', async () => {
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'new_conversation_content'
      ? {
          new_conversation: { cta: { text: 'Start a conversation' } },
          messenger_configuration: {
            home: {
              header: {
                content: { introduction: { content: 'How can we help?' } },
              },
            },
          },
          request_id: 'open-1',
        }
      : original?.(path, parameters),
  );
  render(<SupportScreen />);
  const intro = await screen.findByTestId('support-chat-intro');
  expect(intro.textContent).toContain('How can we help?');
});

it('switches support tabs from the keyboard on web', async () => {
  mockRoute.name = 'IntercomHome';
  render(<SupportScreen />);
  await screen.findByTestId('support-home-header');
  const home = screen.getByTestId('support-home');
  const messages = screen.getByTestId('support-message-history');
  // Tab reaches only the selected tab.
  expect(home.tabIndex).toBe(0);
  expect(messages.tabIndex).toBe(-1);
  home.focus();
  fireEvent.keyDown(home, { key: 'ArrowRight' });
  await screen.findByTestId('support-messages-title');
  expect(document.activeElement).toBe(messages);
  expect(messages.tabIndex).toBe(0);
  expect(home.tabIndex).toBe(-1);
  fireEvent.keyDown(messages, { key: 'ArrowRight' });
  await screen.findByTestId('support-home-header');
  expect(document.activeElement).toBe(home);
});

it('closes support from the same button on both tabs', async () => {
  mockRoute.name = 'IntercomMessages';
  render(<SupportScreen />);
  await screen.findByTestId('support-messages-title');
  // One close button per screen, drawn by whichever tab is showing.
  expect(screen.getAllByTestId('support-close')).toHaveLength(1);
  fireEvent.click(screen.getByTestId('support-home'));
  await screen.findByTestId('support-home-header');
  expect(screen.getAllByTestId('support-close')).toHaveLength(1);
  fireEvent.click(screen.getByTestId('support-close'));
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
});

describe('the top of the support home', () => {
  const LOGO_URL = 'https://static.intercomassets.com/logo.png';
  const DRAWING_URL = 'https://static.intercomassets.com/drawing.png';
  const pictures = (area: HTMLElement) =>
    within(area)
      .queryAllByRole('img')
      .map((image) => image.getAttribute('src'));
  // Opens the support home and checks that the logo and the close button are
  // in the bar, not with the greeting, which scrolls away.
  async function openHome() {
    mockRoute.name = 'IntercomHome';
    const original = mockRequest.getMockImplementation();
    mockRequest.mockImplementation(async (path, parameters) =>
      path === 'new_conversation_content'
        ? {
            new_conversation: { cta: { text: 'Start a conversation' } },
            messenger_configuration: {
              home: {
                header: {
                  content: {
                    logo_url: LOGO_URL,
                    greeting: { content: 'Hello' },
                  },
                  background: { image_url: DRAWING_URL },
                },
              },
            },
            request_id: 'open-1',
          }
        : original?.(path, parameters),
    );
    const view = render(<SupportScreen />);
    await screen.findByText('Hello');
    const list = screen.getByTestId('support-conversation-list');
    const greeting = screen.getByTestId('support-home-header');
    expect(within(greeting).queryByTestId('support-close')).toBeNull();
    expect(pictures(greeting)).toEqual([DRAWING_URL]);
    const bar = screen.getByTestId('support-home-bar');
    expect(within(bar).getByTestId('support-close')).toBeTruthy();
    expect(pictures(bar)).toContain(LOGO_URL);
    return {
      list,
      bar,
      scrollTo: (offset: number) => {
        list.scrollTop = offset;
        fireEvent.scroll(list);
        view.rerender(<SupportScreen />);
      },
    };
  }
  const opacity = (testID: string) =>
    Number(screen.getByTestId(testID).dataset.opacity);

  describe('on web', () => {
    it('sticks to the top of the page', async () => {
      const { bar, list } = await openHome();
      expect(list.contains(bar)).toBe(true);
      expect(bar.dataset).toMatchObject({ position: 'sticky', top: '0' });
      // A card that takes the keyboard focus stops below the bar.
      expect(Number(list.dataset.scrollPadding)).toBeGreaterThan(
        Number(bar.dataset.height),
      );
    });

    it('does not scroll the page when its close button takes the focus', async () => {
      const { bar, list } = await openHome();
      // A browser scrolls a focused element out of the scroll padding. The bar
      // is always in it, so its button is counted as far below as that is high.
      const padding = Number(list.dataset.scrollPadding);
      const { dataset } = within(bar).getByTestId('support-close');
      expect(Number(dataset.scrollMarginTop)).toBe(-padding);
      expect(Number(dataset.scrollMarginBottom)).toBe(padding);
    });

    it('always covers what scrolls under it and fades only the drawing', async () => {
      const { scrollTo } = await openHome();
      const background = screen.getByTestId('support-home-bar-background');
      const drawing = screen.getByTestId('support-home-bar-illustration');
      expect(pictures(background)).toEqual([DRAWING_URL]);
      // [scrolled by, how much of the drawing the bar still shows]
      for (const [offset, shown] of [
        [0, 1],
        [3, 0.75],
        [40, 0],
        [900, 0],
        [0, 1],
      ]) {
        scrollTo(offset);
        expect(background.dataset.bg).toBe('$bgApp');
        expect(background.dataset.opacity).toBeUndefined();
        expect(opacity('support-home-bar-illustration')).toBe(shown);
        // It moves with the rest of the drawing, which the page scrolls.
        expect(Number(drawing.dataset.shift) + offset).toBe(0);
      }
    });

    it('shows the drawing again when Home is opened from the message list', async () => {
      const { scrollTo } = await openHome();
      scrollTo(300);
      expect(opacity('support-home-bar-illustration')).toBe(0);
      fireEvent.click(screen.getByTestId('support-message-history'));
      await screen.findByTestId('support-messages-title');
      expect(screen.queryByTestId('support-home-bar')).toBeNull();
      scrollTo(500);
      fireEvent.click(screen.getByTestId('support-home'));
      expect(opacity('support-home-bar-illustration')).toBe(1);
    });
  });

  describe.each([
    { platform: 'iOS', top: '0' },
    // The Android page starts under the status bar.
    { platform: 'Android', top: '24' },
  ])('on $platform', ({ platform, top }) => {
    let restore: (() => void)[] = [];
    beforeEach(() => {
      restore = [setPlatform('isNative')];
      if (platform === 'Android') restore.push(setPlatform('isNativeAndroid'));
    });
    afterEach(() => {
      restore.forEach((reset) => reset());
    });

    it('lies over the scrolling page', async () => {
      const { bar, list } = await openHome();
      const background = screen.getByTestId('support-home-bar-background');
      expect(list.contains(bar)).toBe(false);
      expect(list.contains(background)).toBe(false);
      expect(bar.dataset).toMatchObject({ position: 'absolute', top });
      expect(background.dataset).toMatchObject({
        top,
        height: bar.dataset.height,
        display: 'flex',
      });
      expect(list.dataset.scrollPadding).toBeUndefined();
      const close = within(bar).getByTestId('support-close');
      expect(close.dataset.scrollMarginTop).toBeUndefined();
    });

    it('has a background only once the page is scrolled down', async () => {
      const { scrollTo } = await openHome();
      // [scrolled by, how much of the page's color the bar has]
      for (const [offset, filled] of [
        [0, 0],
        [3, 0.25],
        [40, 1],
        [900, 1],
        [0, 0],
        // Pulling the page down shows the refresh spinner behind the bar.
        [-60, 0],
      ]) {
        scrollTo(offset);
        expect(opacity('support-home-bar-background')).toBe(filled);
      }
    });

    it('still follows the page after the message list was open', async () => {
      const { scrollTo } = await openHome();
      const background = () =>
        screen.getByTestId('support-home-bar-background').dataset;
      scrollTo(300);
      fireEvent.click(screen.getByTestId('support-message-history'));
      await screen.findByTestId('support-messages-title');
      expect(background().display).toBe('none');
      // The list tells of its jump to the top only after the switch.
      scrollTo(0);
      fireEvent.click(screen.getByTestId('support-home'));
      expect(background()).toMatchObject({ display: 'flex', opacity: '0' });
      scrollTo(300);
      expect(background().opacity).toBe('1');
    });
  });

  it('closes support while the home is still loading', async () => {
    mockRoute.name = 'IntercomHome';
    const last = holdRequest('home');
    render(<SupportScreen />);
    expect(screen.getByTestId('support-home-header-skeleton')).toBeTruthy();
    const bar = within(screen.getByTestId('support-home-bar'));
    fireEvent.click(bar.getByTestId('support-close'));
    expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
    await act(async () => last.resolve());
  });
});

it('leaves refreshing the message list to the pull gesture in the apps', async () => {
  const restore = setPlatform('isNative');
  try {
    mockRoute.name = 'IntercomMessages';
    render(<SupportScreen />);
    await screen.findByTestId('support-conversation-42');
    expect(screen.queryByTestId('support-refresh')).toBeNull();
  } finally {
    restore();
  }
});

it('switches from the message list to Home in place', async () => {
  // Unread replies open the message list as the first support screen.
  mockRoute.name = 'IntercomMessages';
  render(<SupportScreen />);
  fireEvent.click(await screen.findByTestId('support-home'));
  await screen.findByTestId('support-home-header');
  expect(screen.queryByTestId('support-messages-title')).toBeNull();
  expect(mockNavigation.pop).not.toHaveBeenCalled();
  expect(mockNavigation.replace).not.toHaveBeenCalled();
  expect(mockNavigation.push).not.toHaveBeenCalled();
});

it('keeps loaded inbox pages when focus changes', async () => {
  mockRoute.name = 'IntercomMessages';
  const original = mockRequest.getMockImplementation();
  let pages = 0;
  mockRequest.mockImplementation(async (path, parameters) => {
    if (path === 'conversations') {
      pages += 1;
      return {
        conversation_page: {
          conversations: [{ ...conversation, id: pages === 2 ? '84' : '42' }],
          more_pages_available: pages !== 2,
        },
      };
    }
    return original?.(path, parameters);
  });
  const view = render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  fireEvent.click(screen.getByTestId('support-load-more'));
  await screen.findByTestId('support-conversation-84');
  mockFocused = false;
  view.rerender(<SupportScreen />);
  expect(screen.getByTestId('support-conversation-84')).toBeTruthy();
  mockFocused = true;
  view.rerender(<SupportScreen />);
  await waitFor(() => expect(pages).toBe(3));
  expect(screen.getByTestId('support-conversation-84')).toBeTruthy();
});

it.each(['cursor', 'page'])(
  'retains the loaded inbox boundary when polling shifts the first %s page',
  async (pagination) => {
    mockRoute.name = 'IntercomMessages';
    const original = mockRequest.getMockImplementation();
    let firstPageStart = 1;
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path !== 'conversations') return original?.(path, parameters);
      let page = 1;
      if (parameters?.page === 3 || parameters?.before === 960) page = 3;
      else if (parameters?.page === 2 || parameters?.before === 980) page = 2;
      const start = page === 1 ? firstPageStart : 21;
      const conversations =
        page === 3
          ? []
          : Array.from({ length: 20 }, (_, index) => ({
              ...conversation,
              id: String(start + index),
              updated_at: 1000 - start - index,
            }));
      return pagination === 'page'
        ? { conversations, pages: { page, total_pages: 3 } }
        : {
            conversation_page: {
              conversations,
              more_pages_available: page < 3,
            },
          };
    });
    render(<SupportScreen />);
    await screen.findByTestId('support-conversation-20');
    fireEvent.click(screen.getByTestId('support-load-more'));
    await screen.findByTestId('support-conversation-40');
    for (const start of [0, -1]) {
      firstPageStart = start;
      await act(() =>
        appEventBus.emit(EAppEventBusNames.SupportConversationUpdated, {}),
      );
      await screen.findByTestId(`support-conversation-${start}`);
      expect(screen.getAllByTestId('support-conversation-20')).toHaveLength(1);
      expect(screen.getAllByTestId('support-conversation-19')).toHaveLength(1);
      expect(screen.getAllByTestId('support-conversation-40')).toHaveLength(1);
    }
    fireEvent.click(screen.getByTestId('support-load-more'));
    await waitFor(() =>
      expect(screen.queryByTestId('support-load-more')).toBeNull(),
    );
    expect(mockRequest).toHaveBeenLastCalledWith('conversations', {
      per_page: 20,
      ...(pagination === 'page' ? { page: 3 } : { before: 960 }),
    });
  },
);

it('reconciles a pending reply from polling and ignores the original request failing later', async () => {
  mockRoute.params = { userId: null, conversationId: '42' };
  const write = deferred<unknown>();
  let sent: Record<string, unknown> | undefined;
  mockRequest.mockImplementation(async (path, parameters) => {
    if (path === 'conversations/42/reply') {
      sent = parameters;
      return write.promise;
    }
    if (path === 'conversations/42')
      return {
        ...conversation,
        conversation_parts: [
          part,
          ...(sent
            ? [
                {
                  ...part,
                  id: 'accepted',
                  client_assigned_uuid: sent.client_assigned_uuid,
                  body: [{ type: 'paragraph', text: 'Accepted reply' }],
                },
              ]
            : []),
        ],
      };
    return {};
  });
  render(<SupportScreen />);
  await enterMessage('Accepted reply');
  await waitFor(() => expect(sent).toBeDefined());
  expect(screen.getByTestId('support-pending-message')).toBeTruthy();
  await act(() =>
    appEventBus.emit(EAppEventBusNames.SupportConversationUpdated, {
      conversationId: '42',
    }),
  );
  await waitFor(() =>
    expect(screen.queryByTestId('support-pending-message')).toBeNull(),
  );
  await act(async () => write.reject(new Error('response timeout')));
  expect(screen.queryByTestId('support-retry-send')).toBeNull();
  expect(screen.getAllByText('Accepted reply')).toHaveLength(1);
  expect(
    mockRequest.mock.calls.filter(([path]) => path.endsWith('/reply')),
  ).toHaveLength(1);
});

it('recovers an accepted new conversation after losing its response without replaying the write', async () => {
  const original = mockRequest.getMockImplementation();
  let sent: Record<string, unknown> | undefined;
  mockRequest.mockImplementation(async (path, parameters) => {
    if (path === 'messages') {
      sent = parameters;
      throw new OneKeyLocalError('response lost');
    }
    if (path === 'conversations')
      return {
        conversations: [
          {
            ...conversation,
            updated_at: Math.floor(Date.now() / 1000),
            conversation_parts: [
              { ...part, id: 'admin-latest', participant_is_admin: true },
            ],
          },
        ],
      };
    if (path === 'conversations/42' && sent)
      return {
        ...conversation,
        conversation_parts: [
          {
            ...part,
            id: 'accepted',
            client_assigned_uuid: sent.client_assigned_uuid,
            body: [{ type: 'paragraph', text: 'Accepted creation' }],
          },
        ],
      };
    return original?.(path, parameters);
  });
  render(<SupportScreen />);
  await enterMessage('Accepted creation');
  await waitFor(() =>
    expect(mockSetParams).toHaveBeenCalledWith({ conversationId: '42' }),
  );
  expect(screen.queryByTestId('support-pending-message')).toBeNull();
  expect(screen.queryByTestId('support-retry-send')).toBeNull();
  expect(screen.getAllByText('Accepted creation')).toHaveLength(1);
  expect(
    mockRequest.mock.calls.filter(([path]) => path === 'messages'),
  ).toHaveLength(1);
});

describe('page information', () => {
  // Support as a server: a message is stored even when its answer is lost.
  const mockServer = () => {
    const threads = new Map<string, Record<string, unknown>[]>();
    const state = new Map<string, Record<string, unknown>>();
    const server = { threads, state, lose: false, writes: 0 };
    const store = (id: string, message?: Record<string, unknown>) => {
      server.writes += 1;
      const stored = {
        id: `part-${server.writes}`,
        created_at: Math.floor(Date.now() / 1000),
        client_assigned_uuid: message?.client_assigned_uuid,
        body: message?.blocks,
      };
      threads.set(id, [...(threads.get(id) ?? []), stored]);
      if (server.lose) throw new OneKeyLocalError('response lost');
      return stored;
    };
    const read = (id: string) => ({
      ...conversation,
      id,
      updated_at: Math.floor(Date.now() / 1000) + 10,
      ...state.get(id),
      conversation_parts: threads.get(id),
    });
    const original = mockRequest.getMockImplementation();
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'messages') {
        const id = String(50 + threads.size);
        store(id, parameters);
        return read(id);
      }
      if (path === 'conversations')
        return { conversations: [...threads.keys()].map(read) };
      const [, id, action] = path.split('/');
      if (threads.has(id))
        return action === 'reply' ? store(id, parameters) : read(id);
      return original?.(path, parameters);
    });
    return server;
  };
  const openCard = (orderId = '01J', status = '') => {
    mockRoute.params = {
      userId: null,
      ...openSupportContext(
        {
          key: `buy:${orderId}`,
          title: 'buyOrder',
          description: `Order ${orderId}`,
          fields: [
            { name: 'status', value: status },
            { name: 'orderId', value: orderId },
          ],
        },
        '6.9.0',
      ),
    };
    return render(<SupportScreen />);
  };
  const addThread = (
    server: ReturnType<typeof mockServer>,
    id: string,
    state: Record<string, unknown> = {},
  ) => {
    server.threads.set(id, [{ ...part, id: `first-${id}` }]);
    server.state.set(id, state);
  };

  it('sends nothing until the user agrees, then sends it once', async () => {
    const server = mockServer();
    openCard();
    const allow = await screen.findByTestId('support-context-allow');
    expect(server.writes).toBe(0);
    fireEvent.click(allow);
    fireEvent.click(allow);
    await screen.findByTestId('support-context-message');
    expect(screen.queryByTestId('support-context-request')).toBeNull();
    expect(server.writes).toBe(1);
  });

  it('lists a long status in full, behind the line that opens the details', async () => {
    mockServer();
    const status = 'Execution reverted '.repeat(20).trim();
    openCard('01J', status);
    const toggle = await screen.findByTestId('support-context-toggle');
    expect(screen.queryByText(status)).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText(status)).toBeTruthy();
    fireEvent.click(screen.getByTestId('support-context-allow'));
    await screen.findByTestId('support-context-message');
    fireEvent.click(screen.getByTestId('support-context-toggle'));
    expect(screen.getByText(status)).toBeTruthy();
  });

  it('closes on request and comes back from the add button', async () => {
    const server = mockServer();
    openCard();
    fireEvent.click(await screen.findByTestId('support-context-decline'));
    expect(screen.queryByTestId('support-context-request')).toBeNull();
    fireEvent.click(screen.getByTestId('support-add-context'));
    expect(screen.getByTestId('support-context-request')).toBeTruthy();
    expect(server.writes).toBe(0);
  });

  it('puts a typed message into the conversation that an unanswered card created', async () => {
    const server = mockServer();
    server.lose = true;
    openCard();
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    // The answer is lost and the first lookup misses it too.
    const answer = mockRequest.getMockImplementation();
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'conversations') throw new OneKeyLocalError('offline');
      return answer?.(path, parameters);
    });
    await waitFor(() =>
      expect(
        screen.getByTestId<HTMLButtonElement>('support-context-allow').disabled,
      ).toBe(false),
    );
    server.lose = false;
    // Without an answer about the card, no other conversation may start.
    await enterMessage('Are you there?');
    await screen.findByTestId('support-retry-send');
    expect(server.writes).toBe(1);
    mockRequest.mockImplementation(async (path, parameters) =>
      answer?.(path, parameters),
    );
    fireEvent.click(screen.getByTestId('support-retry-send'));
    await screen.findByTestId('support-context-message');
    await waitFor(() => expect(server.writes).toBe(2));
    expect([...server.threads.values()].map((parts) => parts.length)).toEqual([
      2,
    ]);
    await waitFor(() =>
      expect(screen.queryByTestId('support-pending-message')).toBeNull(),
    );
    expect(screen.getAllByText('Are you there?')).toHaveLength(1);
  });

  it('looks for the message before a retry sends it again', async () => {
    const server = mockServer();
    const answer = mockRequest.getMockImplementation();
    let offline = false;
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'conversations' && offline)
        throw new OneKeyLocalError('offline');
      return answer?.(path, parameters);
    });
    server.lose = true;
    openCard();
    const allow = await screen.findByTestId('support-context-allow');
    offline = true;
    fireEvent.click(allow);
    const retry = await screen.findByText('Retry');
    server.lose = false;
    offline = false;
    fireEvent.click(retry);
    await screen.findByTestId('support-context-message');
    expect(server.writes).toBe(1);
  });

  const WEEK_AGO = Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60 - 60;

  it('goes on in the latest conversation that is still open', async () => {
    const server = mockServer();
    addThread(server, '60', { updated_at: WEEK_AGO + 120 });
    addThread(server, '61');
    addThread(server, '62', { state: 'state_closed' });
    openCard();
    const allow = await screen.findByTestId('support-context-allow');
    // Below what was said before, with no greeting of a new conversation.
    screen.getByTestId('support-message-first-61');
    expect(screen.queryByTestId('support-chat-intro')).toBeNull();
    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({ conversationId: '61' }),
    );
    expect(server.writes).toBe(0);
    fireEvent.click(allow);
    fireEvent.click(allow);
    await screen.findByTestId('support-context-message');
    expect(server.threads.get('61')).toHaveLength(2);
    expect(server.writes).toBe(1);
  });

  it.each([
    ['closed', { state: 'state_closed' }],
    ['a week old', { updated_at: WEEK_AGO }],
    ['not taking replies', { prevent_end_user_replies: true }],
  ])('starts a new conversation when the last one is %s', async (_, state) => {
    const server = mockServer();
    addThread(server, '60', state);
    openCard();
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    await screen.findByTestId('support-context-message');
    expect(server.threads.get('60')).toHaveLength(1);
    expect(server.threads.size).toBe(2);
  });

  it('sends it once into an ongoing conversation although the answer is lost', async () => {
    const server = mockServer();
    addThread(server, '60');
    const answer = mockRequest.getMockImplementation();
    let offline = false;
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'conversations/60' && offline)
        throw new OneKeyLocalError('offline');
      return answer?.(path, parameters);
    });
    server.lose = true;
    openCard();
    const allow = await screen.findByTestId('support-context-allow');
    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({ conversationId: '60' }),
    );
    offline = true;
    fireEvent.click(allow);
    await waitFor(() =>
      expect(screen.getByTestId('support-context-allow').textContent).toBe(
        'Retry',
      ),
    );
    server.lose = false;
    offline = false;
    fireEvent.click(screen.getByTestId('support-context-allow'));
    await screen.findByTestId('support-context-message');
    expect(server.writes).toBe(1);
    expect(server.threads.size).toBe(1);
  });

  it('puts the card away when the user types on, and brings it back', async () => {
    const server = mockServer();
    addThread(server, '60');
    openCard();
    await screen.findByTestId('support-context-request');
    await enterMessage('Something else');
    expect(screen.queryByTestId('support-context-request')).toBeNull();
    await waitFor(() => expect(server.writes).toBe(1));
    fireEvent.click(await screen.findByTestId('support-add-context'));
    fireEvent.click(screen.getByTestId('support-context-allow'));
    await screen.findByTestId('support-context-message');
    expect(server.threads.get('60')).toHaveLength(3);
  });

  it('shows two orders of one conversation as two messages', async () => {
    const server = mockServer();
    const view = openCard();
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    await screen.findByTestId('support-context-message');
    view.unmount();
    openCard('02K');
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    await waitFor(() =>
      expect(screen.getAllByTestId('support-context-message')).toHaveLength(2),
    );
    screen.getByText('Order 01J');
    screen.getByText('Order 02K');
    expect(server.threads.size).toBe(1);
  });

  it('shows where it was sent instead of asking again, also after a restart', async () => {
    const server = mockServer();
    const view = openCard();
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    await screen.findByTestId('support-context-message');
    view.unmount();
    for (const restart of [false, true]) {
      if (restart) clearSupportContexts();
      const again = openCard();
      await screen.findByTestId('support-context-message');
      expect(screen.queryByTestId('support-context-request')).toBeNull();
      again.unmount();
    }
    expect(server.writes).toBe(1);
  });

  it('keeps the draft of an open page that is handed something', async () => {
    const server = mockServer();
    addThread(server, '60');
    mockRoute.params = { userId: null };
    const view = render(<SupportScreen />);
    const input = await screen.findByTestId<HTMLTextAreaElement>(
      'support-message-input',
    );
    await waitFor(() => expect(input.disabled).toBe(false));
    fireEvent.change(input, { target: { value: 'half a sentence' } });
    mockRoute.params = {
      userId: null,
      ...openSupportContext(
        { key: 'buy:1', title: 'buyOrder', fields: [] },
        '6.9.0',
      ),
    };
    view.rerender(<SupportScreen />);
    await screen.findByTestId('support-context-request');
    expect(input.value).toBe('half a sentence');
    // The user had started a new conversation and stays in it.
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it('does not follow a lost card into its conversation once that is closed', async () => {
    const server = mockServer();
    server.lose = true;
    const view = openCard();
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    await waitFor(() => expect(server.writes).toBe(1));
    view.unmount();
    server.lose = false;
    server.state.set('50', { prevent_end_user_replies: true });
    mockSetParams.mockClear();
    openCard('02K');
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    await screen.findByText('Order 02K');
    await waitFor(() => expect(server.threads.size).toBe(2));
    expect(mockSetParams).not.toHaveBeenCalledWith({ conversationId: '50' });
  });

  it('finds the conversation of a card that was accepted while the app was locked', async () => {
    const server = mockServer();
    const answer = mockRequest.getMockImplementation();
    const gate = deferred<void>();
    mockRequest.mockImplementation(async (path, parameters) => {
      const result = await answer?.(path, parameters);
      if (path === 'messages') await gate.promise;
      return result;
    });
    const view = openCard();
    fireEvent.click(await screen.findByTestId('support-context-allow'));
    await waitFor(() => expect(server.writes).toBe(1));
    mockLocked = true;
    view.rerender(<SupportScreen />);
    await act(async () => gate.resolve());
    mockLocked = false;
    view.rerender(<SupportScreen />);
    await screen.findByTestId('support-context-message');
    expect(server.writes).toBe(1);
  });

  it('still asks after the app was locked, and forgets a closed page', async () => {
    mockServer();
    const view = openCard();
    await screen.findByTestId('support-context-request');
    mockLocked = true;
    view.rerender(<SupportScreen />);
    expect(screen.queryByTestId('support-context-request')).toBeNull();
    mockLocked = false;
    view.rerender(<SupportScreen />);
    await screen.findByTestId('support-context-request');
    view.unmount();
    render(<SupportScreen />);
    await screen.findByTestId('support-message-input');
    await waitFor(() =>
      expect(screen.queryByTestId('support-chat-skeleton')).toBeNull(),
    );
    expect(screen.queryByTestId('support-context-request')).toBeNull();
  });

  describe('diagnostic logs', () => {
    afterEach(() => mockSetParams.mockReset());
    const finishUpload = () =>
      act(async () => mockLogUploads.at(-1)?.resolve());
    const logTexts = (server: ReturnType<typeof mockServer>, id: string) =>
      (server.threads.get(id) ?? []).filter(({ body }) =>
        JSON.stringify(body).includes('Diagnostic logs'),
      );
    const order = () =>
      [...document.querySelectorAll('[data-testid]')]
        .map((element) => element.getAttribute('data-testid') ?? '')
        .filter((id) => /^support-(message-part|logs-pending)/.test(id));
    // The page's own route changes, as the navigator would.
    const followParams = (view: ReturnType<typeof render>) =>
      mockSetParams.mockImplementation((params) => {
        mockRoute.params = { ...mockRoute.params, ...params };
        // An effect may have asked for it.
        queueMicrotask(() => view.rerender(<SupportScreen />));
      });

    it('goes along only when ticked and sent', async () => {
      const server = mockServer();
      openCard();
      const box = await screen.findByTestId<HTMLInputElement>(
        'support-logs-checkbox',
      );
      expect(box.checked).toBe(false);
      fireEvent.click(screen.getByTestId('support-logs-contents'));
      expect(mockShowLogsContents).toHaveBeenCalledTimes(1);
      fireEvent.click(box);
      fireEvent.click(box);
      expect(mockLogUploads).toHaveLength(0);
      fireEvent.click(screen.getByTestId('support-context-allow'));
      await screen.findByTestId('support-context-message');
      expect(server.writes).toBe(1);
      expect(mockLogUploads).toHaveLength(0);
      expect(screen.queryByTestId('support-logs-pending')).toBeNull();
    });

    it('stays last while the user goes on, and is sent once', async () => {
      const server = mockServer();
      openCard();
      fireEvent.click(await screen.findByTestId('support-logs-checkbox'));
      const allow = screen.getByTestId('support-context-allow');
      fireEvent.click(allow);
      fireEvent.click(allow);
      await screen.findByTestId('support-logs-pending');
      expect(server.writes).toBe(1);
      expect(mockLogUploads).toHaveLength(1);
      // One at a time: the add button has nothing to offer.
      expect(screen.queryByTestId('support-add-logs')).toBeNull();
      await enterMessage('One more thing');
      await waitFor(() => expect(server.writes).toBe(2));
      expect(order().at(-1)).toBe('support-logs-pending');
      await finishUpload();
      await waitFor(() =>
        expect(screen.queryByTestId('support-logs-pending')).toBeNull(),
      );
      expect(logTexts(server, '50')).toHaveLength(1);
      expect(server.threads.get('50')).toHaveLength(3);
      expect(order()).toHaveLength(3);
      screen.getByTestId('support-add-logs');
    });

    it('goes on when the page is closed', async () => {
      const server = mockServer();
      const view = openCard();
      fireEvent.click(await screen.findByTestId('support-logs-checkbox'));
      fireEvent.click(screen.getByTestId('support-context-allow'));
      await screen.findByTestId('support-logs-pending');
      view.unmount();
      await finishUpload();
      await waitFor(() => expect(logTexts(server, '50')).toHaveLength(1));
    });

    it('is asked for in a conversation, and cancelled there', async () => {
      const server = mockServer();
      addThread(server, '60');
      mockRoute.params = { userId: null, conversationId: '60' };
      const view = render(<SupportScreen />);
      followParams(view);
      await screen.findByTestId('support-message-first-60');
      fireEvent.click(await screen.findByTestId('support-add-logs'));
      fireEvent.click(await screen.findByTestId('support-logs-decline'));
      await screen.findByTestId('support-add-logs');
      expect(screen.queryByTestId('support-logs-request')).toBeNull();
      expect(mockLogUploads).toHaveLength(0);
      fireEvent.click(screen.getByTestId('support-add-logs'));
      fireEvent.click(await screen.findByTestId('support-logs-allow'));
      await screen.findByTestId('support-logs-pending');
      fireEvent.click(screen.getByTestId('support-logs-cancel'));
      await finishUpload();
      expect(screen.queryByTestId('support-logs-pending')).toBeNull();
      expect(server.writes).toBe(0);
    });

    it('starts the conversation when nothing was written', async () => {
      const server = mockServer();
      mockRoute.params = { userId: null, logs: true };
      const view = render(<SupportScreen />);
      followParams(view);
      const allow =
        await screen.findByTestId<HTMLButtonElement>('support-logs-allow');
      await waitFor(() => expect(allow.disabled).toBe(false));
      fireEvent.click(allow);
      await screen.findByTestId('support-logs-pending');
      await finishUpload();
      await screen.findByTestId('support-context-message');
      expect(mockRoute.params.conversationId).toBe('50');
      expect(server.writes).toBe(1);
    });

    it('forgets the consent of a card that was put away', async () => {
      const server = mockServer();
      server.lose = true;
      openCard();
      fireEvent.click(await screen.findByTestId('support-logs-checkbox'));
      const answer = mockRequest.getMockImplementation();
      let offline = true;
      mockRequest.mockImplementation(async (path, parameters) => {
        if (path === 'conversations' && offline)
          throw new OneKeyLocalError('offline');
        return answer?.(path, parameters);
      });
      fireEvent.click(screen.getByTestId('support-context-allow'));
      await screen.findByText('Retry');
      fireEvent.click(screen.getByTestId('support-context-decline'));
      // It had arrived after all.
      offline = false;
      server.lose = false;
      await enterMessage('Are you there?');
      await screen.findByTestId('support-context-message');
      expect(mockLogUploads).toHaveLength(0);
    });

    it('keeps the logs sent before when others follow', async () => {
      const server = mockServer();
      addThread(server, '60');
      const answer = mockRequest.getMockImplementation();
      // The thread is not read again meanwhile.
      const first = await answer?.('conversations/60');
      mockRequest.mockImplementation(async (path, parameters) =>
        path === 'conversations/60' ? first : answer?.(path, parameters),
      );
      mockRoute.params = { userId: null, conversationId: '60' };
      const view = render(<SupportScreen />);
      followParams(view);
      for (const count of [1, 2]) {
        fireEvent.click(await screen.findByTestId('support-add-logs'));
        fireEvent.click(await screen.findByTestId('support-logs-allow'));
        await screen.findByTestId('support-logs-pending');
        await finishUpload();
        await waitFor(() =>
          expect(screen.getAllByTestId('support-context-message')).toHaveLength(
            count,
          ),
        );
      }
    });

    it('moves to a tab from a window that closes by itself', async () => {
      const server = mockServer();
      mockUploadsInTab = true;
      openCard();
      fireEvent.click(await screen.findByTestId('support-logs-checkbox'));
      fireEvent.click(screen.getByTestId('support-context-allow'));
      await waitFor(() => expect(mockAskInTab).toHaveBeenCalledWith('50'));
      expect(mockAskInTab).toHaveBeenCalledTimes(1);
      expect(server.writes).toBe(1);
      expect(mockLogUploads).toHaveLength(0);
    });
  });
});

it.each(['cursor', 'page'] as const)(
  'recovers an accepted creation beyond the first inbox page using %s pagination',
  async (pagination) => {
    const original = mockRequest.getMockImplementation();
    let sent: Record<string, unknown> | undefined;
    const updatedAt = Math.floor(Date.now() / 1000) + 10;
    const firstPage = Array.from({ length: 20 }, (_, index) => ({
      ...conversation,
      id: String(100 + index),
      updated_at: updatedAt,
    }));
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'messages') {
        sent = parameters;
        throw new OneKeyLocalError('response lost');
      }
      if (path === 'conversations') {
        const second =
          pagination === 'page'
            ? parameters?.page === 2
            : parameters?.before === updatedAt;
        return {
          conversations: second
            ? [{ ...conversation, updated_at: updatedAt - 1 }]
            : firstPage,
          ...(pagination === 'page'
            ? { pages: { page: second ? 2 : 1, total_pages: 2 } }
            : { conversation_page: { more_pages_available: !second } }),
        };
      }
      if (path === 'conversations/42' && sent)
        return {
          ...conversation,
          conversation_parts: [
            { ...part, client_assigned_uuid: sent.client_assigned_uuid },
          ],
        };
      if (/^conversations\/1\d\d$/.test(path))
        return { ...conversation, id: path.split('/')[1] };
      return original?.(path, parameters);
    });
    render(<SupportScreen />);
    await enterMessage('Accepted after page one');
    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({ conversationId: '42' }),
    );
    expect(mockRequest).toHaveBeenCalledWith(
      'conversations',
      pagination === 'page'
        ? { per_page: 20, page: 2 }
        : { per_page: 20, before: updatedAt },
    );
    expect(screen.queryByTestId('support-retry-send')).toBeNull();
    expect(
      mockRequest.mock.calls.filter(([path]) => path === 'messages'),
    ).toHaveLength(1);
  },
);

it.each(['repeated cursor', 'missing cursor', 'failed page'])(
  'does not replay an uncertain creation when recovery encounters a %s',
  async (failure) => {
    const original = mockRequest.getMockImplementation();
    let failedScans = 0;
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'messages') throw new OneKeyLocalError('response lost');
      if (path === 'conversations') {
        if (failure === 'missing cursor') {
          failedScans += 1;
          return {
            conversations: [],
            conversation_page: { more_pages_available: true },
          };
        }
        if (parameters?.page === 2) {
          failedScans += 1;
          if (failure === 'failed page')
            throw new OneKeyLocalError('page unavailable');
        }
        return {
          conversations: [
            { ...conversation, updated_at: Math.floor(Date.now() / 1000) },
          ],
          pages: { page: 1, total_pages: 3 },
        };
      }
      return original?.(path, parameters);
    });
    render(<SupportScreen />);
    await enterMessage('Uncertain creation');
    await waitFor(() => expect(failedScans).toBeGreaterThan(0));
    const attempts = failedScans;
    fireEvent.click(screen.getByTestId('support-retry-send'));
    await waitFor(() => expect(failedScans).toBeGreaterThan(attempts));
    await screen.findByTestId('support-retry-send');
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(
      mockRequest.mock.calls.filter(([path]) => path === 'messages'),
    ).toHaveLength(1);
  },
);

it('disables native image caching for selected, pending and received attachments', async () => {
  const picked = {
    path: 'file:///private.jpg',
    filename: 'private.jpg',
    mime: 'image/jpeg',
    size: 100,
    width: 10,
    height: 10,
  };
  jest.mocked(pickSupportImage).mockResolvedValueOnce(picked);
  const upload = deferred<Awaited<ReturnType<typeof uploadIntercomImage>>>();
  jest.mocked(uploadIntercomImage).mockReturnValueOnce(upload.promise);
  const original = mockRequest.getMockImplementation();
  mockRoute.params = { userId: null, conversationId: '42' };
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'conversations/42'
      ? {
          ...conversation,
          conversation_parts: [
            {
              ...part,
              body: [
                {
                  type: 'image',
                  url: 'https://downloads.intercomcdn.com/private.jpg',
                },
              ],
            },
          ],
        }
      : original?.(path, parameters),
  );
  const view = render(<SupportScreen />);
  await screen.findByAltText('Support attachment');
  fireEvent.click(screen.getByTestId('support-add-photo'));
  await screen.findByTestId('support-remove-image');
  expect(screen.getAllByAltText('Support attachment')).toHaveLength(2);
  for (const image of screen.getAllByAltText('Support attachment'))
    expect(image.getAttribute('data-cache-policy')).toBe('none');
  fireEvent.click(screen.getByTestId('support-send'));
  await waitFor(() => expect(uploadIntercomImage).toHaveBeenCalled());
  for (const image of screen.getAllByAltText('Support attachment'))
    expect(image.getAttribute('data-cache-policy')).toBe('none');
  view.unmount();
  await act(async () => upload.reject(new Error('cancelled')));
});

it('keeps the acknowledged composer editable while the first conversation refresh is pending', async () => {
  const refresh = deferred<unknown>();
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'conversations/42'
      ? refresh.promise
      : original?.(path, parameters),
  );
  const view = render(<SupportScreen />);
  await enterMessage('Hello support');
  await waitFor(() =>
    expect(mockSetParams).toHaveBeenCalledWith({ conversationId: '42' }),
  );
  const input = screen.getByTestId(
    'support-message-input',
  ) as HTMLTextAreaElement;
  expect(input.disabled).toBe(false);
  input.focus();
  fireEvent.change(input, { target: { value: 'Next draft during refresh' } });
  mockRoute.params = { userId: null, conversationId: '42' };
  view.rerender(<SupportScreen />);
  expect(screen.getByTestId('support-message-input')).toBe(input);
  expect(input.disabled).toBe(false);
  expect(document.activeElement).toBe(input);
  // The creation receipt already carries the header shown above the thread.
  expect(screen.queryByTestId('support-chat-header-skeleton')).toBeNull();
  await act(async () => refresh.resolve(conversation));
  expect(input.value).toBe('Next draft during refresh');
});

it.each([
  { state: { prevent_end_user_replies: true }, offered: false },
  // A bot step hides the composer while it still waits for a quick reply.
  { state: { composer_state: { visibility: 'hidden' } }, offered: true },
])(
  'offers quick replies only while the conversation accepts replies: $state',
  async ({ state, offered }) => {
    mockRoute.params = { userId: null, conversationId: '42' };
    const original = mockRequest.getMockImplementation();
    mockRequest.mockImplementation(async (path, parameters) =>
      path === 'conversations/42'
        ? {
            ...conversation,
            ...state,
            conversation_parts: [
              {
                ...part,
                participant_is_admin: true,
                reply_options: [{ uuid: 'yes', text: 'Yes' }],
              },
            ],
          }
        : original?.(path, parameters),
    );
    render(<SupportScreen />);
    await screen.findByTestId('support-message-part-1');
    expect(!!screen.queryByTestId('support-quick-reply-yes')).toBe(offered);
  },
);

// Holds one endpoint open so a screen can be observed before it answers.
function holdRequest(heldPath: string) {
  const gate = deferred<void>();
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) => {
    if (path === heldPath) await gate.promise;
    return original?.(path, parameters);
  });
  return gate;
}

it.each(['home', 'conversations', 'new_conversation_content'])(
  'holds the home placeholders until %s, the last section, has answered',
  async (lastSection) => {
    mockRoute.name = 'IntercomHome';
    const session = deferred<IIntercomMessengerSession>();
    mockCreateSession.mockReturnValueOnce(session.promise);
    const last = holdRequest(lastSection);
    render(<SupportScreen />);
    // The placeholders are the first paint, before a session exists.
    expect(screen.getByTestId('support-home-header-skeleton')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
    await act(async () => {
      session.resolve(mockSession);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // Two sections answered, but cards and tab labels wait for the last one.
    expect(mockRequest).toHaveBeenCalledWith('conversations', { per_page: 20 });
    expect(mockRequest).toHaveBeenCalledWith('new_conversation_content');
    expect(mockRequest).toHaveBeenCalledWith('home');
    expect(screen.getByTestId('support-home-header-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('support-conversation-42')).toBeNull();
    expect(screen.queryByTestId('support-article-123')).toBeNull();
    expect(screen.getByTestId('support-message-history').textContent).toBe('');
    expect(screen.queryByText('Loading')).toBeNull();
    await act(async () => last.resolve());
    await screen.findByTestId('support-conversation-42');
    expect(screen.queryByTestId('support-home-header-skeleton')).toBeNull();
    expect(screen.getByTestId('support-article-123')).toBeTruthy();
    expect(screen.getByTestId('support-home-external-link')).toBeTruthy();
    expect(screen.getByTestId('support-message-history').textContent).toBe(
      'Messages',
    );
  },
);

it('keeps the loaded home in place while a failed section retries', async () => {
  mockRoute.name = 'IntercomHome';
  const retry = deferred<void>();
  const original = mockRequest.getMockImplementation();
  let openRequests = 0;
  mockRequest.mockImplementation(async (path, parameters) => {
    if (path === 'new_conversation_content') {
      openRequests += 1;
      if (openRequests === 1) throw new OneKeyLocalError('offline');
      await retry.promise;
    }
    return original?.(path, parameters);
  });
  render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  fireEvent.click(screen.getByTestId('support-retry'));
  await waitFor(() => expect(openRequests).toBe(2));
  expect(screen.queryByTestId('support-home-header-skeleton')).toBeNull();
  expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
  await act(async () => retry.resolve());
  await waitFor(() => expect(screen.queryByText('Loading')).toBeNull());
  expect(screen.queryByTestId('support-retry')).toBeNull();
});

// Loads the support home once, so its answers stay with the live session.
async function openSupportHomeOnce() {
  mockRoute.name = 'IntercomHome';
  const view = render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  view.unmount();
  mockLiveSession = mockSession;
  mockRequest.mockClear();
}

it('paints a reopened support home from the live session and refreshes it in place', async () => {
  await openSupportHomeOnce();
  const session = deferred<IIntercomMessengerSession>();
  mockCreateSession.mockReturnValueOnce(session.promise);
  render(<SupportScreen />);
  expect(screen.queryByTestId('support-home-header-skeleton')).toBeNull();
  expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
  expect(screen.getByTestId('support-article-123')).toBeTruthy();
  expect(screen.getByTestId('support-message-history').textContent).toBe(
    'Messages',
  );
  // Reads wait until the reused session is revalidated.
  expect(mockRequest).not.toHaveBeenCalled();
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'conversations'
      ? {
          conversation_page: {
            conversations: [{ ...conversation, id: '84' }],
          },
        }
      : original?.(path, parameters),
  );
  await act(async () => session.resolve(mockSession));
  await screen.findByTestId('support-conversation-84');
  expect(screen.queryByTestId('support-conversation-42')).toBeNull();
  expect(screen.queryByTestId('support-home-header-skeleton')).toBeNull();
  expect(screen.queryByText('Loading')).toBeNull();
});

it('checks a remembered empty message list before calling it empty', async () => {
  mockRoute.name = 'IntercomMessages';
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'conversations'
      ? { conversation_page: { conversations: [] } }
      : original?.(path, parameters),
  );
  const view = render(<SupportScreen />);
  await screen.findByTestId('support-messages-empty');
  view.unmount();
  mockLiveSession = mockSession;
  mockRequest.mockImplementation(original);
  // The first message may have been sent since the empty list was cached.
  const session = deferred<IIntercomMessengerSession>();
  mockCreateSession.mockReturnValueOnce(session.promise);
  render(<SupportScreen />);
  expect(screen.getByTestId('support-conversation-list-skeleton')).toBeTruthy();
  expect(screen.queryByTestId('support-messages-empty')).toBeNull();
  await act(async () => session.resolve(mockSession));
  await screen.findByTestId('support-conversation-42');
  expect(screen.queryByTestId('support-messages-empty')).toBeNull();
});

it('shows placeholders on reopen when no live session can be reused', async () => {
  await openSupportHomeOnce();
  mockLiveSession = undefined;
  const session = deferred<IIntercomMessengerSession>();
  mockCreateSession.mockReturnValueOnce(session.promise);
  render(<SupportScreen />);
  expect(screen.getByTestId('support-home-header-skeleton')).toBeTruthy();
  expect(screen.queryByTestId('support-conversation-42')).toBeNull();
  await act(async () => session.resolve(mockSession));
  await screen.findByTestId('support-conversation-42');
});

it('keeps a reopened home with one retry and no reads when its session fails to revalidate', async () => {
  await openSupportHomeOnce();
  mockCreateSession.mockRejectedValueOnce(new OneKeyLocalError('offline'));
  render(<SupportScreen />);
  await screen.findByTestId('support-retry');
  expect(screen.getAllByTestId('support-retry')).toHaveLength(1);
  expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
  expect(mockRequest).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('support-retry'));
  await waitFor(() => expect(screen.queryByTestId('support-retry')).toBeNull());
  await waitFor(() => expect(mockRequest).toHaveBeenCalledWith('home'));
  expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
});

it('shows cached help suggestions at once and refreshes them without a spinner', async () => {
  await openSupportHomeOnce();
  mockRoute.name = 'IntercomHelp';
  const home = holdRequest('home');
  render(<SupportScreen />);
  expect(screen.queryByTestId('support-help-skeleton')).toBeNull();
  expect(screen.getByTestId('support-help-result-123')).toBeTruthy();
  await waitFor(() => expect(mockRequest).toHaveBeenCalledWith('home'));
  expect(screen.queryByText('Loading')).toBeNull();
  expect(screen.getByTestId('support-help-result-123')).toBeTruthy();
  await act(async () => home.resolve());
});

it('drops the rendered rows of a reopened home when revalidation retires its session', async () => {
  await openSupportHomeOnce();
  const revalidation = deferred<IIntercomMessengerSession>();
  mockCreateSession.mockReturnValueOnce(revalidation.promise);
  render(<SupportScreen />);
  expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
  // The revalidation is in flight when it finds the shared visitor revoked,
  // which ends the session together with its answers.
  await act(async () => {});
  expect(mockCreateSession).toHaveBeenCalledTimes(2);
  const inbox = holdRequest('conversations');
  mockLiveSession = undefined;
  act(() => mockRetireSession());
  await act(async () =>
    revalidation.reject(
      new OneKeyLocalError('Support visitor installation changed'),
    ),
  );
  expect(screen.queryByTestId('support-conversation-42')).toBeNull();
  expect(screen.getByTestId('support-home-header-skeleton')).toBeTruthy();
  expect(screen.queryByTestId('support-retry')).toBeNull();
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith('conversations', { per_page: 20 }),
  );
  expect(screen.queryByTestId('support-conversation-42')).toBeNull();
  await act(async () => inbox.resolve());
  await screen.findByTestId('support-conversation-42');
});

it('reopens without the rows of an expired anonymous visitor while the new inbox is pending', async () => {
  await openSupportHomeOnce();
  // An expired visitor is not reused. Its revalidation boots another visitor,
  // which retires the client; the remounted screen opens a new session.
  mockLiveSession = undefined;
  mockCreateSession.mockImplementationOnce(async () => {
    mockRetireSession();
    throw new OneKeyLocalError('Support session changed');
  });
  const inbox = holdRequest('conversations');
  render(<SupportScreen />);
  expect(screen.getByTestId('support-home-header-skeleton')).toBeTruthy();
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith('conversations', { per_page: 20 }),
  );
  expect(mockCreateSession).toHaveBeenCalledTimes(3);
  expect(screen.queryByTestId('support-conversation-42')).toBeNull();
  expect(screen.queryByTestId('support-retry')).toBeNull();
  expect(screen.getByTestId('support-home-header-skeleton')).toBeTruthy();
  await act(async () => inbox.resolve());
  await screen.findByTestId('support-conversation-42');
});

it('enables Load more on a reopened message list only after a fresh first page', async () => {
  mockRoute.name = 'IntercomMessages';
  const first = render(<SupportScreen />);
  await screen.findByTestId('support-load-more');
  first.unmount();
  mockLiveSession = mockSession;
  mockRequest.mockClear();
  const inbox = holdRequest('conversations');
  render(<SupportScreen />);
  const loadMore = () =>
    screen.getByTestId('support-load-more') as HTMLButtonElement;
  expect(screen.getByTestId('support-conversation-42')).toBeTruthy();
  expect(loadMore().disabled).toBe(true);
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith('conversations', { per_page: 20 }),
  );
  expect(loadMore().disabled).toBe(true);
  await act(async () => inbox.resolve());
  await waitFor(() => expect(loadMore().disabled).toBe(false));
  expect(
    mockRequest.mock.calls.filter(([path]) => path === 'conversations'),
  ).toHaveLength(1);
});

it('keeps cached help suggestions with a retry when their refresh fails', async () => {
  await openSupportHomeOnce();
  mockRoute.name = 'IntercomHelp';
  const original = mockRequest.getMockImplementation();
  let homeRequests = 0;
  mockRequest.mockImplementation(async (path, parameters) => {
    if (path === 'home') {
      homeRequests += 1;
      if (homeRequests === 1) throw new OneKeyLocalError('offline');
    }
    return original?.(path, parameters);
  });
  render(<SupportScreen />);
  await screen.findByTestId('support-help-retry');
  expect(screen.getByTestId('support-help-result-123')).toBeTruthy();
  fireEvent.click(screen.getByTestId('support-help-retry'));
  await waitFor(() =>
    expect(screen.queryByTestId('support-help-retry')).toBeNull(),
  );
  expect(screen.getByTestId('support-help-result-123')).toBeTruthy();
  expect(homeRequests).toBe(2);
});

it.each([true, false])(
  'offers a conversation on no help results only while new ones are taken (%s)',
  async (open) => {
    mockRoute.name = 'IntercomHelp';
    const original = mockRequest.getMockImplementation();
    mockRequest.mockImplementation(async (path, parameters) => {
      if (path === 'articles/search') return { articles: [] };
      if (path === 'new_conversation_content')
        return {
          new_conversation: { cta: { text: 'Start a conversation' } },
          inbound_conversations_disabled: !open,
          request_id: 'open-1',
        };
      return original?.(path, parameters);
    });
    render(<SupportScreen />);
    await screen.findByTestId('support-help-result-123');
    fireEvent.change(screen.getByTestId('support-help-search-input'), {
      target: { value: 'nothing' },
    });
    await waitFor(() =>
      expect(screen.queryByTestId('support-help-result-123')).toBeNull(),
    );
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith('new_conversation_content'),
    );
    if (open) await screen.findByTestId('support-help-contact');
    else expect(screen.queryByTestId('support-help-contact')).toBeNull();
  },
);

it('shows only a retry when a help search fails', async () => {
  mockRoute.name = 'IntercomHelp';
  render(<SupportScreen />);
  await screen.findByTestId('support-help-result-123');
  fireEvent.change(screen.getByTestId('support-help-search-input'), {
    target: { value: 'seed' },
  });
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith('articles/search', {
      phrase: 'seed',
    }),
  );
  await screen.findByTestId('support-help-retry');
  expect(screen.queryByTestId('support-help-result-123')).toBeNull();
});

it('labels a known help article link in the app language and other links as served', async () => {
  mockRoute.name = 'IntercomHome';
  // The backend answers with the same English label in every language.
  const collaboration = {
    label: 'Looking for collaboration?',
    href: 'https://help.onekey.so/en/articles/13405885',
  };
  const links = [
    collaboration,
    {
      label: 'Titled path',
      href: 'https://help.onekey.so/zh-CN/articles/13405885-collaboration',
    },
    { label: 'No language', href: 'https://help.onekey.so/articles/13405885' },
    {
      label: 'Another article',
      href: 'https://help.onekey.so/en/articles/134058850',
    },
    {
      label: 'Another site',
      href: 'https://example.com/en/articles/13405885',
    },
  ];
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'home'
      ? { cards: [{ type: 'external_links', links }] }
      : original?.(path, parameters),
  );
  render(<SupportScreen />);
  const rows = await screen.findAllByTestId('support-home-external-link');
  expect(rows.map((row) => row.textContent)).toEqual([
    'Collaboration in the app language',
    'Collaboration in the app language',
    'Collaboration in the app language',
    'Another article',
    'Another site',
  ]);
  fireEvent.click(rows[0]);
  expect(openUrlExternal).toHaveBeenCalledWith(collaboration.href);
});

it('offers a retry instead of placeholders when the support session fails', async () => {
  mockRoute.name = 'IntercomHome';
  mockCreateSession.mockRejectedValueOnce(new OneKeyLocalError('offline'));
  render(<SupportScreen />);
  await screen.findByTestId('support-retry');
  expect(screen.queryByTestId('support-home-header-skeleton')).toBeNull();
});

it('shows conversation placeholders until the inbox answers, then its empty state', async () => {
  mockRoute.name = 'IntercomMessages';
  const session = deferred<IIntercomMessengerSession>();
  mockCreateSession.mockReturnValueOnce(session.promise);
  const original = mockRequest.getMockImplementation();
  mockRequest.mockImplementation(async (path, parameters) =>
    path === 'conversations'
      ? { conversation_page: { conversations: [] } }
      : original?.(path, parameters),
  );
  render(<SupportScreen />);
  // An inbox that has not answered yet is loading, not empty.
  expect(screen.getByTestId('support-conversation-list-skeleton')).toBeTruthy();
  expect(screen.queryByTestId('support-messages-empty')).toBeNull();
  await act(async () => session.resolve(mockSession));
  await screen.findByTestId('support-messages-empty');
  expect(screen.queryByTestId('support-conversation-list-skeleton')).toBeNull();
});

it('shows message placeholders until the conversation first answers', async () => {
  mockRoute.params = { userId: null, conversationId: '42' };
  const loaded = holdRequest('conversations/42');
  render(<SupportScreen />);
  expect(screen.getByTestId('support-chat-skeleton')).toBeTruthy();
  expect(screen.getByTestId('support-chat-header-skeleton')).toBeTruthy();
  await waitFor(() =>
    expect(mockRequest).toHaveBeenCalledWith(
      'conversations/42',
      expect.anything(),
    ),
  );
  expect(screen.getByTestId('support-chat-skeleton')).toBeTruthy();
  expect(screen.queryByText('Loading')).toBeNull();
  await act(async () => loaded.resolve());
  await screen.findByTestId('support-message-part-1');
  expect(screen.queryByTestId('support-chat-skeleton')).toBeNull();
  expect(screen.queryByTestId('support-chat-header-skeleton')).toBeNull();
});

it('shows article placeholders until the help suggestions answer', async () => {
  mockRoute.name = 'IntercomHelp';
  const loaded = holdRequest('home');
  render(<SupportScreen />);
  expect(screen.getByTestId('support-help-skeleton')).toBeTruthy();
  await waitFor(() => expect(mockRequest).toHaveBeenCalledWith('home'));
  expect(screen.getByTestId('support-help-skeleton')).toBeTruthy();
  expect(screen.queryByText('Loading')).toBeNull();
  await act(async () => loaded.resolve());
  await screen.findByTestId('support-help-result-123');
  expect(screen.queryByTestId('support-help-skeleton')).toBeNull();
});

// jsdom has no matchMedia, so a test declares the primary pointer itself.
function setPrimaryPointer(pointer: 'fine' | 'coarse') {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: query === `(pointer: ${pointer})` }),
  });
  return () => {
    if (original) Object.defineProperty(globalThis, 'matchMedia', original);
    else Reflect.deleteProperty(globalThis, 'matchMedia');
  };
}

it('sends on Enter while Shift+Enter and IME confirmation stay with the draft', async () => {
  const restorePointer = setPrimaryPointer('fine');
  try {
    mockRoute.params = { userId: null, conversationId: '42' };
    render(<SupportScreen />);
    const input = (await screen.findByTestId(
      'support-message-input',
    )) as HTMLTextAreaElement;
    await waitFor(() => expect(input.disabled).toBe(false));
    const replied = () =>
      mockRequest.mock.calls.some(
        ([path]) => path === 'conversations/42/reply',
      );
    fireEvent.change(input, { target: { value: 'Hello' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    // Engines report an Enter that confirms a candidate in different ways.
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(replied()).toBe(false);
    expect(input.value).toBe('Hello');
    // The composition lock releases on the next task.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(replied()).toBe(true));
    expect(input.value).toBe('');
  } finally {
    restorePointer();
  }
});

it('offers a new conversation on the message list before the home content answers', async () => {
  mockRoute.name = 'IntercomMessages';
  const home = holdRequest('home');
  render(<SupportScreen />);
  const button = (await screen.findByTestId(
    'support-new-conversation',
  )) as HTMLButtonElement;
  expect(button.disabled).toBe(false);
  fireEvent.click(button);
  expect(mockNavigation.push).toHaveBeenCalledWith('IntercomConversation', {
    userId: null,
    conversationId: undefined,
  });
  await act(async () => home.resolve());
});

it('keeps keyboard focus on the refresh action while the message list title loads', async () => {
  mockRoute.name = 'IntercomMessages';
  const home = holdRequest('home');
  render(<SupportScreen />);
  await screen.findByTestId('support-conversation-42');
  const refresh = screen.getByLabelText('Refresh');
  expect(refresh).toBe(screen.getByTestId('support-refresh'));
  // A tooltip mounts lazily on first focus and would swap the focused node.
  expect(refresh.hasAttribute('title')).toBe(false);
  expect(screen.getByTestId('support-messages-title-skeleton')).toBeTruthy();
  refresh.focus();
  await act(async () => home.resolve());
  await waitFor(() =>
    expect(screen.getByTestId('support-messages-title').textContent).toBe(
      'Messages',
    ),
  );
  expect(screen.queryByTestId('support-messages-title-skeleton')).toBeNull();
  expect(screen.getByTestId('support-refresh')).toBe(refresh);
  expect(document.activeElement).toBe(refresh);
});

// On web, desktop and the extension the modal navigator slides only a page's
// body, so a pushed page's navigation bar would stand over the support home
// for the whole slide (OK-69294). The page draws its header itself instead.
it.each(['IntercomConversation', 'IntercomHelp'] as const)(
  'draws the header of a pushed page inside the page on web (%s)',
  async (name) => {
    mockRoute.name = name;
    mockRoute.params = { userId: null, conversationId: '42' };
    render(<SupportScreen />);
    const header = await screen.findByTestId('support-page-header');
    // The navigation bar is off: its place is over the page underneath.
    const bars = screen.getAllByTestId('navigation-bar');
    expect(bars.map((bar) => bar.dataset.shown)).toEqual(['false']);
    expect(bars[0].contains(header)).toBe(false);
    fireEvent.click(within(header).getByTestId('nav-header-back'));
    expect(mockNavigation.pop).toHaveBeenCalledTimes(1);
    expect(mockNavigation.popStack).not.toHaveBeenCalled();
  },
);

it('shows the title of a pushed page in its own header on web', async () => {
  mockRoute.params = { userId: null, conversationId: '42' };
  mockRequest.mockImplementation(async (path) =>
    path === 'conversations/42'
      ? {
          ...conversation,
          header: { collapsed: { title: 'Support team' } },
        }
      : { conversations: [], new_conversation: {} },
  );
  render(<SupportScreen />);
  const header = await screen.findByTestId('support-page-header');
  await waitFor(() =>
    expect(within(header).getByText('Support team')).toBeTruthy(),
  );
});

function answerWithHeaderStatus() {
  mockRoute.params = { userId: null, conversationId: '42' };
  mockRequest.mockImplementation(async (path) =>
    path === 'conversations/42'
      ? {
          ...conversation,
          header: {
            collapsed: {
              title: 'Oak',
              subtitle: 'Online',
              avatar_details: {
                avatars: [
                  { initials: 'OA', image_url: 'https://example.com/oak.png' },
                ],
              },
            },
          },
        }
      : { conversations: [], new_conversation: {} },
  );
}

// The avatars lead one column with the name over the status, wherever the
// bar puts the block: centered on iOS, after the back button elsewhere. A
// status centered under the avatars and the name sat under the avatars
// (OK-69644).
it.each([
  ['in the page on web', 'support-page-header', false],
  ['in the navigation bar in the apps', 'navigation-bar', true],
] as const)(
  'stacks the status under the name beside the avatars %s',
  async (_where, container, native) => {
    const restore = native ? setPlatform('isNative') : () => {};
    try {
      answerWithHeaderStatus();
      render(<SupportScreen />);
      const header = await screen.findByTestId(container);
      const subtitle = await within(header).findByText('Online');
      const title = within(header).getByText('Oak');
      expect(title.parentElement).toBe(subtitle.parentElement);
      const avatar = within(header).getByRole('img');
      expect(title.parentElement?.contains(avatar)).toBe(false);
      expect(title.parentElement?.parentElement?.contains(avatar)).toBe(true);
    } finally {
      restore();
    }
  },
);

it('keeps the back arrow while a popped page slides out', async () => {
  mockRoute.params = { userId: null, conversationId: '42' };
  const { rerender } = render(<SupportScreen />);
  const header = await screen.findByTestId('support-page-header');
  expect(within(header).getByTestId('nav-header-back')).toBeTruthy();
  // After the pop the navigator no longer lists the page, which stays
  // mounted, and re-renders, until its slide has ended.
  mockStackRoutes = [{ key: 'home' }];
  mockFocused = false;
  rerender(<SupportScreen />);
  expect(
    within(screen.getByTestId('support-page-header')).getByTestId(
      'nav-header-back',
    ),
  ).toBeTruthy();
  expect(screen.queryByTestId('nav-header-close')).toBeNull();
});

it('closes support from a conversation opened as the first page', async () => {
  // As from a notification: no support home underneath.
  mockStackRoutes = [{ key: 'chat' }];
  mockRoute.params = { userId: null, conversationId: '42' };
  render(<SupportScreen />);
  const header = await screen.findByTestId('support-page-header');
  expect(within(header).queryByTestId('nav-header-back')).toBeNull();
  fireEvent.click(within(header).getByTestId('nav-header-close'));
  expect(mockNavigation.popStack).toHaveBeenCalledTimes(1);
  expect(mockNavigation.pop).not.toHaveBeenCalled();
});

it.each(['IntercomConversation', 'IntercomHelp'] as const)(
  'leaves the header of a pushed page to the navigation bar in the apps (%s)',
  async (name) => {
    const restore = setPlatform('isNative');
    try {
      mockRoute.name = name;
      mockRoute.params = { userId: null, conversationId: '42' };
      render(<SupportScreen />);
      await screen.findByTestId(
        name === 'IntercomHelp'
          ? 'support-help-search-input'
          : 'support-message-input',
      );
      expect(screen.queryByTestId('support-page-header')).toBeNull();
      expect(
        screen.getAllByTestId('navigation-bar').map((bar) => bar.dataset.shown),
      ).toEqual(['true']);
    } finally {
      restore();
    }
  },
);

function setPlatform(flag: 'isNative' | 'isNativeAndroid' | 'isWebMobile') {
  platformEnv[flag] = true;
  return () => {
    platformEnv[flag] = false;
  };
}

const onScreenKeyboards = {
  'native app': () => setPlatform('isNative'),
  'mobile browser': () => setPlatform('isWebMobile'),
  // A tablet browser that requests the desktop site sends a desktop user agent.
  'touch-first desktop site': () => setPrimaryPointer('coarse'),
};

it.each(Object.keys(onScreenKeyboards) as (keyof typeof onScreenKeyboards)[])(
  'keeps Enter as a line break on an on-screen keyboard (%s)',
  async (keyboard) => {
    const restore = onScreenKeyboards[keyboard]();
    try {
      mockRoute.params = { userId: null, conversationId: '42' };
      render(<SupportScreen />);
      const input = (await screen.findByTestId(
        'support-message-input',
      )) as HTMLTextAreaElement;
      await waitFor(() => expect(input.disabled).toBe(false));
      fireEvent.change(input, { target: { value: 'Hello' } });
      // The key keeps its default action, which is the line break.
      expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true);
      expect(
        mockRequest.mock.calls.some(
          ([path]) => path === 'conversations/42/reply',
        ),
      ).toBe(false);
      expect(input.value).toBe('Hello');
      // The send button still sends.
      fireEvent.click(screen.getByTestId('support-send'));
      await waitFor(() =>
        expect(mockRequest).toHaveBeenCalledWith(
          'conversations/42/reply',
          expect.anything(),
        ),
      );
    } finally {
      restore();
    }
  },
);
