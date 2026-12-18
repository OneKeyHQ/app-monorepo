/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "node-addons"]}
 */
// oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop -- test props capture each case's state
import type { ReactNode, Ref } from 'react';
import { createRef } from 'react';

import { Notice, NoticeGroup } from '.';

import { fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { INoticeProps, INoticeType } from '.';
import type { TamaguiElement } from '../../shared/tamagui';

type IMockBoxProps = {
  children?: ReactNode;
  bg?: string;
  testID?: string;
  role?: string;
  tabIndex?: number;
  flexBasis?: number | string;
  flexDirection?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  onKeyDown?: (event: { key: string; preventDefault: () => void }) => void;
  ref?: Ref<HTMLDivElement>;
};

type IMockButtonProps = IMockBoxProps & {
  variant?: string;
  disabled?: boolean;
  loading?: boolean;
  onPress?: () => void;
  'aria-label'?: string;
};

const mockAnnounce = jest.fn();

jest.mock('react-native', () => ({
  AccessibilityInfo: {
    announceForAccessibilityWithOptions: (...args: unknown[]) => {
      mockAnnounce(...args);
    },
  },
  Platform: { OS: 'web' },
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: { explore_dismiss: 'explore.dismiss' },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isRuntimeBrowser: true },
}));
jest.mock('@onekeyhq/components/src/shared/tamagui', () => ({
  styled: (component: unknown) => component,
}));
jest.mock('../../primitives', () => {
  const Box = ({
    children,
    bg,
    testID,
    role,
    tabIndex,
    ref,
    flexBasis,
    flexDirection,
    accessibilityLabel,
    onPress,
    onKeyDown,
  }: IMockBoxProps) => (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- stands in for a Tamagui stack, which may be pressed
    <div
      ref={ref}
      role={role}
      tabIndex={tabIndex}
      data-testid={testID}
      data-bg={bg}
      data-basis={flexBasis}
      data-direction={flexDirection}
      data-label={accessibilityLabel}
      onClick={onPress}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({ children, color }: IMockBoxProps & { color?: string }) => (
      <span data-color={color}>{children}</span>
    ),
    Icon: ({ name, color }: { name: string; color: string }) => (
      <i data-testid={`icon-${name}`} data-color={color} />
    ),
    Button: ({
      children,
      testID,
      variant,
      disabled,
      loading,
      onPress,
    }: IMockButtonProps) => (
      <button
        type="button"
        data-testid={testID}
        data-variant={variant}
        data-loading={loading}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
  };
});
jest.mock('../IconButton', () => ({
  IconButton: ({
    testID,
    onPress,
    'aria-label': ariaLabel,
  }: IMockButtonProps) => (
    <button
      type="button"
      data-testid={testID}
      aria-label={ariaLabel}
      onClick={onPress}
    />
  ),
}));

const noop = () => {};
const CHEVRON = 'icon-ChevronRightSmallOutline';
const action = { primary: 'View', onPrimaryPress: noop };
const twoActions = { ...action, secondary: 'Later', onSecondaryPress: noop };
const loadingAction = { ...action, isPrimaryLoading: true };
const maybeClose = Math.random() > 1 ? noop : undefined;

function getTextColumn() {
  return screen.getByText('Title').parentElement as HTMLElement;
}

describe('Notice props', () => {
  it('do not let a notice say too little or draw itself', () => {
    const title = 'Title';
    const renderTitle = () => <b>Title</b>;
    // The type check is the assertion here: each line has to fail it.
    const misuses: INoticeProps[] = [
      // @ts-expect-error -- no type
      { title },
      // @ts-expect-error -- nothing to say
      { type: 'info' },
      // @ts-expect-error -- two headings
      { type: 'info', title, renderTitle },
      // @ts-expect-error -- a warning with an icon of its own
      { type: 'warning', icon: 'BellOutline', title },
      // @ts-expect-error -- an error with an icon of its own
      { type: 'critical', icon: 'BellOutline', title },
      // @ts-expect-error -- a type that is gone
      { type: 'danger', title },
      // @ts-expect-error -- an action that does nothing
      { type: 'info', title, action: { primary: 'View' } },
      // @ts-expect-error -- a second action that does nothing
      { type: 'info', title, action: { ...action, secondary: 'Later' } },
      // @ts-expect-error -- a second action without a label
      { type: 'info', title, action: { ...action, onSecondaryPress: noop } },
      // @ts-expect-error -- a button of its own
      { type: 'info', title, action: { ...action, primaryVariant: 'primary' } },
      {
        type: 'info',
        title,
        onClose: noop,
        // @ts-expect-error -- no button to place on a notice that can be closed
        action: { ...action, placement: 'under' },
      },
      // @ts-expect-error -- can be closed, but nobody remembers
      { type: 'info', title, closable: true },
      // @ts-expect-error -- a surface of its own
      { type: 'info', title, bg: '$bgApp' },
      // @ts-expect-error -- a padding of its own
      { type: 'info', title, px: '$2' },
      // @ts-expect-error -- a shape of its own
      { type: 'info', title, borderRadius: '$2' },
      // @ts-expect-error -- a button as a whole
      { type: 'info', title, onPress: noop },
      // @ts-expect-error -- a role of its own
      { type: 'info', title, role: 'alert' },
      // @ts-expect-error -- says how its action looks
      { type: 'info', title, action: { ...action, kind: 'button' } },
      // @ts-expect-error -- places its buttons itself
      { type: 'info', title, action, actionLayout: 'vertical' },
      // @ts-expect-error -- content as children
      { type: 'info', title, children: 'Body' },
      // @ts-expect-error -- a margin on one side
      { type: 'info', title, ml: '$2' },
      // @ts-expect-error -- a place of its own
      { type: 'info', title, alignSelf: 'center' },
      // @ts-expect-error -- buttons next to the close button
      { type: 'info', title, onClose: noop, action: twoActions },
      // @ts-expect-error -- a spinner on a bar that is pressed
      { type: 'info', title, onClose: noop, action: loadingAction },
      // @ts-expect-error -- nor on one that is closed only sometimes
      { type: 'info', title, onClose: maybeClose, action: loadingAction },
      // @ts-expect-error -- a drawn heading in a bar that is pressed
      { type: 'info', renderTitle, onClose: noop },
      // @ts-expect-error -- a drawn description in a bar that is pressed
      { type: 'info', title, descriptionComponent: 'Body', onClose: noop },
    ];
    expect(misuses).toBeDefined();
  });
});

describe('Notice icon', () => {
  it.each<[INoticeType, string, string]>([
    ['critical', 'icon-ErrorSolid', '$iconCritical'],
    ['warning', 'icon-ErrorOutline', '$iconCaution'],
    ['info', 'icon-InfoCircleOutline', '$textInfo'],
    ['success', 'icon-CheckRadioOutline', '$iconSuccess'],
  ])('gives %s its own', (type, testID, color) => {
    render(<Notice type={type} title="Title" />);
    expect(screen.getByTestId(testID).dataset.color).toBe(color);
  });

  it('leaves the default type without one', () => {
    render(<Notice type="default" title="Title" />);
    expect(screen.queryByTestId(/^icon-/)).toBeNull();
  });

  it('keeps the color of the type for an icon of the caller', () => {
    render(<Notice type="info" icon="BellOutline" title="Title" />);
    expect(screen.getByTestId('icon-BellOutline').dataset.color).toBe(
      '$textInfo',
    );
    expect(screen.queryByTestId('icon-InfoCircleOutline')).toBeNull();
  });

  it('draws a type it does not know like the default one', () => {
    render(<Notice type={'danger' as INoticeType as 'info'} title="Title" />);
    expect(screen.getByText('Title')).toBeTruthy();
    expect(screen.queryByTestId(/^icon-/)).toBeNull();
  });
});

describe('Notice background', () => {
  it.each([true, false])(
    'uses the requested surface with subdued=%s',
    (subdued) => {
      const props = {
        fullBleed: true,
        title: 'Title',
        subdued,
        testID: 'notice',
      };
      const { rerender } = render(<Notice type="info" {...props} />);
      const expected = subdued ? '$bgSubdued' : '$bgStrong';
      expect(screen.getByTestId('notice').dataset.bg).toBe(expected);
      rerender(
        <Notice type="info" {...props} action={action} onClose={noop} />,
      );
      expect(screen.getByTestId('notice').dataset.bg).toBe('transparent');
      expect(screen.getByTestId('alert-primary-btn').dataset.bg).toBe(expected);
    },
  );
});

describe('Notice text', () => {
  it('only subdues a description that has a heading above it', () => {
    const { rerender } = render(<Notice type="info" description="Body" />);
    expect(screen.getByText('Body').dataset.color).toBe('$text');

    rerender(<Notice type="info" title="Title" description="Body" />);
    expect(screen.getByText('Body').dataset.color).toBe('$textSubdued');

    rerender(
      <Notice
        type="info"
        renderTitle={() => <b>Custom</b>}
        description="Body"
      />,
    );
    expect(screen.getByText('Body').dataset.color).toBe('$textSubdued');
  });

  it('forwards its ref', () => {
    const ref = createRef<TamaguiElement>();
    render(<Notice ref={ref} type="info" title="Title" testID="notice" />);
    expect(ref.current).toBe(screen.getByTestId('notice'));
  });
});

describe('Notice action', () => {
  it('is a button next to the text when the notice cannot be closed', () => {
    render(<Notice type="info" title="Title" action={action} />);
    const button = screen.getByTestId('alert-primary-btn');
    expect(button.dataset.variant).toBe('secondary');
    expect(getTextColumn().contains(button)).toBe(false);
    expect(screen.queryByTestId(CHEVRON)).toBeNull();
    expect(screen.queryByLabelText('explore.dismiss')).toBeNull();
  });

  it('puts two buttons under the text', () => {
    render(<Notice type="info" title="Title" action={twoActions} />);
    const button = screen.getByTestId('alert-primary-btn');
    expect(getTextColumn().contains(button)).toBe(true);
  });

  it('calls back and passes its states on', () => {
    const onPrimaryPress = jest.fn();
    const onSecondaryPress = jest.fn();
    render(
      <Notice
        type="info"
        title="Title"
        action={{
          primary: 'Retry',
          onPrimaryPress,
          isPrimaryLoading: true,
          secondary: 'Later',
          onSecondaryPress,
          isSecondaryDisabled: true,
          secondaryVariant: 'secondary',
        }}
      />,
    );
    const primary = screen.getByTestId('alert-primary-btn');
    const secondary = screen.getByTestId<HTMLButtonElement>(
      'alert-secondary-btn',
    );
    expect(primary.dataset.loading).toBe('true');
    expect(secondary.dataset.variant).toBe('secondary');
    expect(secondary.disabled).toBe(true);

    fireEvent.click(primary);
    fireEvent.click(secondary);
    expect(onPrimaryPress).toHaveBeenCalledTimes(1);
    expect(onSecondaryPress).not.toHaveBeenCalled();
  });

  describe('responsive button placement', () => {
    // How tall the text is when laid out beside the button.
    let textHeight: jest.SpyInstance<number, []>;
    const TWO_LINES = 2 * 20 + 4;
    const THREE_LINES = 3 * 20;
    const placementOf = (container: HTMLElement) =>
      container.querySelector<HTMLElement>('[data-direction]')?.dataset
        .direction;

    beforeAll(() => {
      textHeight = jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get');
    });
    afterAll(() => {
      textHeight.mockRestore();
    });

    it('keeps an adaptive button pair beside a single line and moves both below wrapped text', () => {
      const pair = { ...twoActions, placement: 'auto' } as const;
      textHeight.mockReturnValue(20);
      const { container, rerender } = render(
        <Notice type="info" title="Title" action={pair} />,
      );
      expect(placementOf(container)).toBe('row');
      const primary = screen.getByTestId('alert-primary-btn');
      const secondary = screen.getByTestId('alert-secondary-btn');
      expect(primary.parentElement).toBe(secondary.parentElement);

      textHeight.mockReturnValue(TWO_LINES);
      rerender(
        <Notice
          type="info"
          title="Title"
          action={{ ...pair, secondary: 'A longer action' }}
        />,
      );
      expect(placementOf(container)).toBe('column');
      expect(screen.getByTestId('alert-secondary-btn')).toBe(secondary);
    });

    it('stays beside the text while the text takes two lines there', () => {
      textHeight.mockReturnValue(TWO_LINES);
      const { container } = render(
        <Notice type="info" title="Title" description="Body" action={action} />,
      );
      expect(placementOf(container)).toBe('row');
    });

    it('goes under the text when the text would take more', () => {
      textHeight.mockReturnValue(THREE_LINES);
      const { container } = render(
        <Notice type="info" title="Title" action={action} />,
      );
      expect(placementOf(container)).toBe('column');
      expect(
        getTextColumn().contains(screen.getByTestId('alert-primary-btn')),
      ).toBe(false);
    });

    it('stays under the text when asked to, however short the text is', () => {
      textHeight.mockReturnValue(TWO_LINES);
      const { container } = render(
        <Notice
          type="info"
          title="Title"
          action={{ ...action, placement: 'under' }}
        />,
      );
      expect(placementOf(container)).toBe('column');
      expect(
        getTextColumn().contains(screen.getByTestId('alert-primary-btn')),
      ).toBe(false);
    });

    it('measures again for other words, but not when the button loads', () => {
      textHeight.mockReturnValue(TWO_LINES);
      const { container, rerender } = render(
        <Notice type="info" title="Title" action={action} />,
      );
      textHeight.mockReturnValue(THREE_LINES);
      rerender(<Notice type="info" title="Title" action={loadingAction} />);
      expect(placementOf(container)).toBe('row');

      rerender(
        <Notice type="info" title="A longer title" action={loadingAction} />,
      );
      expect(placementOf(container)).toBe('column');
    });
  });

  it('leaves the second action quiet unless it weighs the same', () => {
    render(<Notice type="info" title="Title" action={twoActions} />);
    expect(screen.getByTestId('alert-secondary-btn').dataset.variant).toBe(
      'tertiary',
    );
  });
});

describe('Notice that can be closed and has an action', () => {
  afterEach(() => {
    platformEnv.isRuntimeBrowser = true;
  });

  function renderBar(onPrimaryPress = jest.fn(), onClose = jest.fn()) {
    render(
      <Notice
        type="info"
        title="Title"
        description="Body"
        action={{ primary: 'Learn more', onPrimaryPress }}
        onClose={onClose}
      />,
    );
    return { bar: screen.getByTestId('alert-primary-btn'), onClose };
  }

  it('is pressed as a whole, with no button of its own', () => {
    const onPrimaryPress = jest.fn();
    const { bar } = renderBar(onPrimaryPress);
    expect(bar.tagName).toBe('DIV');
    expect(bar.getAttribute('role')).toBe('button');
    expect(bar.textContent).toContain('Title');
    expect(screen.queryAllByRole('button', { name: /Learn/ })).toEqual([bar]);

    fireEvent.click(screen.getByText('Title'));
    expect(onPrimaryPress).toHaveBeenCalledTimes(1);
  });

  it('answers to Enter and Space on the web', () => {
    const onPrimaryPress = jest.fn();
    const { bar } = renderBar(onPrimaryPress);
    expect(bar.tabIndex).toBe(0);
    fireEvent.keyDown(bar, { key: 'Enter' });
    fireEvent.keyDown(bar, { key: ' ' });
    fireEvent.keyDown(bar, { key: 'Tab' });
    expect(onPrimaryPress).toHaveBeenCalledTimes(2);
  });

  it('ends the text with the words of the action and a chevron', () => {
    const { bar } = renderBar();
    const words = screen.getByText('Learn more');
    // The words keep together.
    expect(words.textContent).toBe('Learn\u00A0more');
    expect(screen.getByText(/^Body/).contains(words)).toBe(true);
    expect(bar.contains(screen.getByTestId(CHEVRON))).toBe(true);
  });

  it('sets the words apart from the text they end', () => {
    const colorOfWords = (props: { title?: string; description?: string }) => {
      const { unmount } = render(
        <Notice
          type="info"
          {...(props as { title: string })}
          action={action}
          onClose={noop}
        />,
      );
      const color = screen.getByText('View').dataset.color;
      unmount();
      return color;
    };
    // After a description under a heading, which is subdued.
    expect(colorOfWords({ title: 'Title', description: 'Body' })).toBe('$text');
    // After a line that is not.
    expect(colorOfWords({ title: 'Title' })).toBe('$textSubdued');
    expect(colorOfWords({ description: 'Body' })).toBe('$textSubdued');
  });

  it('keeps the close button out of the bar, and closing does not press it', () => {
    const onPrimaryPress = jest.fn();
    const { bar, onClose } = renderBar(onPrimaryPress);
    const close = screen.getByLabelText('explore.dismiss');
    expect(bar.contains(close)).toBe(false);

    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPrimaryPress).not.toHaveBeenCalled();
  });

  it('is read out as one button on iOS and Android', () => {
    platformEnv.isRuntimeBrowser = false;
    const { bar } = renderBar();
    expect(bar.getAttribute('role')).toBeNull();
    expect(bar.dataset.label).toBe('Title\nBody\nLearn more');
  });

  it('is a button again once nothing can close it', () => {
    render(
      <Notice type="info" title="Title" action={action} onClose={maybeClose} />,
    );
    expect(screen.getByTestId('alert-primary-btn').tagName).toBe('BUTTON');
    expect(screen.queryByLabelText('explore.dismiss')).toBeNull();
  });
});

describe('Notice close', () => {
  it('hides right away and tells the caller', () => {
    const onClose = jest.fn();
    render(<Notice type="info" title="Title" onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('explore.dismiss'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Title')).toBeNull();
  });
});

// A press is logged under the test id of its button, so these must not change.
describe('Notice test ids', () => {
  it('are the same for the buttons of every notice', () => {
    const { unmount } = render(
      <Notice testID="notice" type="info" title="Title" action={twoActions} />,
    );
    ['notice', 'alert-primary-btn', 'alert-secondary-btn'].forEach((testID) =>
      expect(screen.getByTestId(testID)).toBeTruthy(),
    );
    unmount();

    // The bar that is pressed as a whole goes by the primary button's.
    render(
      <Notice
        testID="notice"
        type="info"
        title="Title"
        action={action}
        onClose={noop}
      />,
    );
    expect(screen.getByTestId('alert-primary-btn').tagName).toBe('DIV');
  });

  it('leave the close button out', () => {
    render(<Notice testID="notice" type="info" title="Title" onClose={noop} />);
    expect(
      screen.getByLabelText('explore.dismiss').dataset.testid,
    ).toBeUndefined();
  });

  it('are the ones the action brings, if it does', () => {
    render(
      <Notice
        testID="notice"
        type="info"
        title="Title"
        action={{
          ...twoActions,
          primaryTestID: 'first',
          secondaryTestID: 'second',
        }}
      />,
    );
    expect(screen.getByTestId('first')).toBeTruthy();
    expect(screen.getByTestId('second')).toBeTruthy();
  });
});

describe('Notice announcement', () => {
  beforeEach(() => {
    mockAnnounce.mockClear();
  });

  afterEach(() => {
    platformEnv.isNative = false;
  });

  it('is left to the role on the web', () => {
    render(<Notice type="critical" announce title="Title" />);
    expect(screen.getByRole('alert').textContent).toBe('Title');
    expect(mockAnnounce).not.toHaveBeenCalled();
  });

  it('is made once on iOS and Android, and again for another text', () => {
    platformEnv.isNative = true;
    const { rerender } = render(
      <Notice type="critical" announce title="Title" description="Body" />,
    );
    rerender(
      <Notice
        type="critical"
        announce
        title="Title"
        description="Body"
        mt="$2"
      />,
    );
    expect(mockAnnounce.mock.calls).toEqual([['Title\nBody', { queue: true }]]);

    rerender(<Notice type="critical" announce title="Another" />);
    expect(mockAnnounce).toHaveBeenLastCalledWith('Another', { queue: true });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is the text of the caller when the notice has none', () => {
    platformEnv.isNative = true;
    render(
      <Notice
        type="warning"
        announce="Title"
        renderTitle={() => <b>Title</b>}
      />,
    );
    expect(mockAnnounce).toHaveBeenCalledWith('Title', { queue: true });
  });

  it('stops once the notice is closed', () => {
    platformEnv.isNative = true;
    const { rerender } = render(
      <Notice type="info" announce title="Title" onClose={noop} />,
    );
    fireEvent.click(screen.getByLabelText('explore.dismiss'));
    rerender(<Notice type="info" announce title="Another" onClose={noop} />);
    expect(mockAnnounce).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('has to be asked for (native: %s)', (isNative) => {
    platformEnv.isNative = isNative;
    render(<Notice type="critical" title="Title" />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mockAnnounce).not.toHaveBeenCalled();
  });
});

describe('NoticeGroup', () => {
  it('renders nothing without alerts', () => {
    const { container } = render(
      <NoticeGroup>
        {null}
        {false}
        {[null, undefined]}
      </NoticeGroup>,
    );
    expect(container.childElementCount).toBe(0);
  });

  it('renders the notices it has', () => {
    render(
      <NoticeGroup testID="group">
        {null}
        <Notice type="info" title="Title" />
      </NoticeGroup>,
    );
    expect(screen.getByTestId('group').textContent).toBe('Title');
  });
});
