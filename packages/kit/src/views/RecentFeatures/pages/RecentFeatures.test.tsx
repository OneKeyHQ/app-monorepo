/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { RECENT_FEATURE_IDS } from '@onekeyhq/shared/src/consts/recentFeatures';
import type {
  IRecentFeatureId,
  IRecentFeatureRecord,
} from '@onekeyhq/shared/src/consts/recentFeatures';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import RecentFeatures from './RecentFeatures';

let mockRecords: IRecentFeatureRecord[] = [];
let mockAvailability: Partial<Record<IRecentFeatureId, boolean>> = {};
let mockTravelMode = false;
const mockGet = jest.fn(async () => mockRecords);
const mockClear = jest.fn(async () => {
  mockRecords = [];
});
const mockRecord = jest.fn(async (_params: unknown) => undefined);
const mockDialogShow = jest.fn();
const mockToast = jest.fn();
const mockOpen = jest.fn();
const mockLogClick = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
// Jest maps every path in this package to one module, the header's too.
jest.mock('@onekeyhq/components', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const Box = ({
    children,
    testID,
    onPress,
    'aria-label': label,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    'aria-label'?: string;
  }) =>
    createElement(
      'div',
      { 'data-testid': testID, 'aria-label': label, onClick: onPress },
      children,
    );
  const Page = ({ children }: { children?: ReactNode }) => <>{children}</>;
  Page.Header = ({
    title,
    headerRight,
  }: {
    title: string;
    headerRight: () => ReactNode;
  }) => (
    <header>
      <h1>{title}</h1>
      {headerRight()}
    </header>
  );
  Page.Body = Page;
  const dialog = () => mockDialogShow() as unknown;
  const toast = () => mockToast() as unknown;
  return {
    Page,
    XStack: Box,
    YStack: Box,
    Stack: Box,
    SizableText: Box,
    Icon: () => null,
    Empty: ({ title, description }: { title: string; description: string }) => (
      <div data-testid="empty">
        {title}|{description}
      </div>
    ),
    HeaderIconButton: ({
      title,
      onPress,
      'aria-label': label,
    }: {
      title: string;
      onPress: () => void;
      'aria-label': string;
    }) => (
      <button
        type="button"
        title={title}
        aria-label={label}
        onClick={onPress}
      />
    ),
    Dialog: { show: dialog, confirm: dialog },
    Toast: { success: toast, message: toast, error: toast },
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getRecentFeatures: () => mockGet(),
      clearRecentFeatures: () => mockClear(),
      recordRecentFeature: (params: unknown) => mockRecord(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/MoreActionButton', () => ({
  MoreActionProvider: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/utils/isTravelModeActive', () => ({
  isTravelModeActive: () => mockTravelMode,
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const { useCallback, useEffect, useState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (fn: () => Promise<unknown>, deps: unknown[]) => {
      const [result, setResult] = useState<unknown>();
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const run = useCallback(async () => setResult(await fn()), deps);
      useEffect(() => void run(), [run]);
      return { result, run };
    },
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    wallet: {
      profileDrawer: {
        recentFeatureClicked: (...args: unknown[]) => {
          mockLogClick(...args);
        },
      },
    },
  },
}));
jest.mock('../hooks/useRecentFeatureActions', () => ({
  useRecentFeatureActions: () => ({
    availability: mockAvailability,
    openers: new Proxy({}, { get: (_, id) => () => mockOpen(id) as unknown }),
  }),
}));

const CLEAR = 'recent_features_clear_all__action';
const EMPTY = 'recent_features_empty__title|recent_features_empty__desc';
const UNAVAILABLE =
  'recent_features_unavailable__title|recent_features_unavailable__desc';

const use = (ids: readonly IRecentFeatureId[]) => {
  mockRecords = ids.map((id, index) => ({ id, updatedAt: 1000 - index }));
};
const open = async () => {
  const view = render(<RecentFeatures />);
  await act(async () => undefined);
  return view;
};
const reload = () =>
  act(async () => {
    appEventBus.emit(EAppEventBusNames.RecentFeaturesChanged, undefined);
  });
const shownIds = () =>
  screen
    .queryAllByTestId(/^recent-features-item-/)
    .map((node) =>
      node.getAttribute('data-testid')?.replace('recent-features-item-', ''),
    );

describe('RecentFeatures page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRecords = [];
    mockAvailability = {};
    mockTravelMode = false;
  });

  it('says so when nothing was used, without a clear button', async () => {
    await open();
    expect(screen.getByTestId('empty').textContent).toBe(EMPTY);
    expect(screen.queryByLabelText(CLEAR)).toBeNull();
  });

  it('shows neither state before the records are read', () => {
    mockGet.mockReturnValueOnce(new Promise(() => undefined));
    render(<RecentFeatures />);
    expect(screen.queryByTestId('empty')).toBeNull();
    expect(screen.queryByLabelText(CLEAR)).toBeNull();
  });

  it('shows twelve, opens one on press and names it in full', async () => {
    use(RECENT_FEATURE_IDS);
    await open();
    expect(shownIds()).toEqual(RECENT_FEATURE_IDS.slice(0, 12));
    fireEvent.click(screen.getByLabelText('address_risk_check__title'));
    expect(mockOpen).toHaveBeenCalledWith('risk');
  });

  it('shows a shorter name but reads the full one', async () => {
    use(['addNetwork']);
    await open();
    const item = screen.getByTestId('recent-features-item-addNetwork');
    expect(item.textContent).toBe('recent_features_add_network__title');
    expect(item.getAttribute('aria-label')).toBe(
      'custom_network.add_network_action_text',
    );
  });

  it('reports only the id of the pressed feature', async () => {
    use(['notif', 'device']);
    await open();
    expect(mockLogClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('recent-features-item-device'));
    expect(mockLogClick.mock.calls).toEqual([[{ featureId: 'device' }]]);
  });

  it('reports nothing once travel mode is on, and still opens', async () => {
    use(['device']);
    await open();
    mockTravelMode = true;
    fireEvent.click(screen.getByTestId('recent-features-item-device'));
    expect(mockOpen).toHaveBeenCalledWith('device');
    expect(mockLogClick).not.toHaveBeenCalled();
  });

  it('records a pressed feature, whose page may be open already', async () => {
    use(['notif', 'device']);
    await open();
    fireEvent.click(screen.getByTestId('recent-features-item-device'));
    expect(mockRecord.mock.calls).toEqual([[{ id: 'device' }]]);
  });

  it('leaves a settings category to be recorded when it is left', async () => {
    use(['network', 'prefs']);
    await open();
    fireEvent.click(screen.getByTestId('recent-features-item-network'));
    fireEvent.click(screen.getByTestId('recent-features-item-prefs'));
    expect(mockOpen.mock.calls).toEqual([['network'], ['prefs']]);
    expect(mockRecord).not.toHaveBeenCalled();
  });

  describe('when the background refuses', () => {
    const consoleSpies = (['log', 'warn', 'error'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    const onUnhandled = jest.fn();
    const settle = () =>
      act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    beforeAll(() => process.on('unhandledRejection', onUnhandled));
    afterAll(() => {
      process.off('unhandledRejection', onUnhandled);
      consoleSpies.forEach((spy) => spy.mockRestore());
    });
    const expectSilence = () =>
      [onUnhandled, mockToast, ...consoleSpies].forEach((fn) =>
        expect(fn).not.toHaveBeenCalled(),
      );

    it('looks unused if the records cannot be read', async () => {
      use(['notif']);
      mockGet.mockRejectedValueOnce(new Error('Unknown error'));
      await open();
      await settle();
      expect(screen.getByTestId('empty').textContent).toBe(EMPTY);
      expect(screen.queryByLabelText(CLEAR)).toBeNull();
      expectSilence();
    });

    it('keeps the records if they cannot be cleared', async () => {
      use(['notif']);
      await open();
      mockClear.mockRejectedValueOnce(new Error('Unknown error'));
      fireEvent.click(screen.getByLabelText(CLEAR));
      await settle();
      expect(shownIds()).toEqual(['notif']);
      expectSilence();
    });
  });

  it('updates the order when a feature was used', async () => {
    use(['notif', 'device']);
    await open();
    use(['device', 'notif']);
    await reload();
    expect(shownIds()).toEqual(['device', 'notif']);
  });

  it('clears every record with one press, without a dialog or toast', async () => {
    use(RECENT_FEATURE_IDS);
    await open();
    const button = screen.getByLabelText(CLEAR);
    expect(button.getAttribute('title')).toBe(CLEAR);
    fireEvent.click(button);
    await reload();
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('empty').textContent).toBe(EMPTY);
    expect(screen.queryByLabelText(CLEAR)).toBeNull();
    expect(mockDialogShow).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('keeps the clear button when nothing stored is available', async () => {
    use(['approvals']);
    mockAvailability = { approvals: false };
    const { rerender } = await open();
    expect(screen.getByTestId('empty').textContent).toBe(UNAVAILABLE);

    fireEvent.click(screen.getByLabelText(CLEAR));
    await reload();
    expect(screen.getByTestId('empty').textContent).toBe(EMPTY);

    // Back on a network that has the feature.
    mockAvailability = { approvals: true };
    rerender(<RecentFeatures />);
    await reload();
    expect(shownIds()).toEqual([]);
  });

  it('looks unused in travel mode and does not ask the background', async () => {
    use(['notif']);
    mockTravelMode = true;
    await open();
    await reload();
    expect(screen.getByTestId('empty').textContent).toBe(EMPTY);
    expect(screen.queryByLabelText(CLEAR)).toBeNull();
    expect(mockGet).not.toHaveBeenCalled();
  });
});
