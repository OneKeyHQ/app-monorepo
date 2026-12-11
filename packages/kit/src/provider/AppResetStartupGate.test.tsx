/** @jest-environment jsdom */

import { Profiler, useLayoutEffect } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import { AppResetStartupGate } from './AppResetStartupGate';

import type { IAppResetStartupRead } from './appResetStartupRead';

const mockPeekStartupRead = jest.fn<IAppResetStartupRead | undefined, []>();
const mockTakeStartupRead = jest.fn<Promise<IAppResetStartupRead>, []>();
const mockGetRuntimeProfile = jest.fn<Promise<{ kind: string }>, []>();
const mockGetInterruptedAppResetId = jest.fn<Promise<string | undefined>, []>();
const mockResumeInterruptedAppReset = jest.fn<Promise<boolean>, [string]>();
const mockCancelInterruptedAppReset = jest.fn<Promise<boolean>, [string]>();
let mockIsExtension = false;
const mockEventListeners = new Map<string, Set<() => void>>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: React.ReactNode }) =>
    React.createElement('div', null, children);
  return {
    Button: ({
      children,
      disabled,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      disabled?: boolean;
      onPress?: () => void;
      testID?: string;
    }) =>
      React.createElement(
        'button',
        { 'data-testid': testID, disabled, onClick: onPress, type: 'button' },
        children,
      ),
    SizableText: Box,
    Splash: Box,
    YStack: Box,
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isExtension() {
      return mockIsExtension;
    },
  },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { ClearStorageOnExtension: 'ClearStorageOnExtension' },
  appEventBus: {
    on: (name: string, listener: () => void) => {
      const listeners = mockEventListeners.get(name) ?? new Set();
      listeners.add(listener);
      mockEventListeners.set(name, listeners);
    },
    off: (name: string, listener: () => void) => {
      mockEventListeners.get(name)?.delete(listener);
    },
  },
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {
    settings_reset_app: 'settings_reset_app',
    global_failed: 'global_failed',
    global_continue: 'global_continue',
    global_cancel: 'global_cancel',
    global_retry: 'global_retry',
  },
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: { getRuntimeProfile: () => mockGetRuntimeProfile() },
}));

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      getInterruptedAppResetId: () => mockGetInterruptedAppResetId(),
      resumeInterruptedAppReset: (operationId: string) =>
        mockResumeInterruptedAppReset(operationId),
      cancelInterruptedAppReset: (operationId: string) =>
        mockCancelInterruptedAppReset(operationId),
    },
  },
}));

jest.mock('./appResetStartupRead', () => ({
  peekAppResetStartupRead: () => mockPeekStartupRead(),
  takeAppResetStartupRead: () => mockTakeStartupRead(),
}));

let commits: string[] = [];

function App() {
  useLayoutEffect(() => {
    commits.push('app mounted');
  }, []);
  return <div data-testid="app" />;
}

// Records each commit of the gate after the layout effects of that commit, so
// the log shows which commit first had the app in it.
function renderGate() {
  return render(
    <Profiler id="gate" onRender={(_id, phase) => commits.push(phase)}>
      <AppResetStartupGate>
        <App />
      </AppResetStartupGate>
    </Profiler>,
  );
}

async function settle() {
  await act(async () => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  });
}

function setStartupRead(read: IAppResetStartupRead, settled = true) {
  mockPeekStartupRead.mockReturnValue(settled ? read : undefined);
  mockTakeStartupRead.mockResolvedValue(read);
}

beforeEach(() => {
  commits = [];
  mockIsExtension = false;
  mockEventListeners.clear();
  jest.resetAllMocks();
  mockGetRuntimeProfile.mockResolvedValue({ kind: 'standard' });
  mockGetInterruptedAppResetId.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe('AppResetStartupGate', () => {
  describe('with no reset marker in the control store', () => {
    it('renders the app in its first commit when the answer is in before the first render, as on native', async () => {
      setStartupRead('clear');

      renderGate();

      expect(commits).toEqual(['app mounted', 'mount']);
      await settle();
      expect(screen.getByTestId('app')).toBeTruthy();
      expect(mockGetRuntimeProfile).not.toHaveBeenCalled();
      expect(mockGetInterruptedAppResetId).not.toHaveBeenCalled();
    });

    it('takes the startup read so a later mount cannot reuse its answer', async () => {
      setStartupRead('clear');

      renderGate();
      await settle();

      expect(mockTakeStartupRead).toHaveBeenCalledTimes(1);
    });

    it('renders nothing until the read made at mount answers, as on web, then the app without the background', async () => {
      const read = Promise.withResolvers<IAppResetStartupRead>();
      mockPeekStartupRead.mockReturnValue(undefined);
      mockTakeStartupRead.mockReturnValue(read.promise);

      const { container } = renderGate();
      await settle();

      expect(container.innerHTML).toBe('');
      expect(commits).toEqual(['mount']);

      read.resolve('clear');
      await settle();

      expect(screen.getByTestId('app')).toBeTruthy();
      expect(mockGetInterruptedAppResetId).not.toHaveBeenCalled();
    });
  });

  describe('with a reset marker in the control store', () => {
    it('keeps the app unmounted and shows the prompt when the background confirms the reset', async () => {
      setStartupRead('check');
      mockGetInterruptedAppResetId.mockResolvedValue('reset-operation');

      const { container } = renderGate();

      // Nothing is shown before the background answers.
      expect(container.innerHTML).toBe('');
      await settle();

      expect(screen.getByTestId('interrupted-reset-continue')).toBeTruthy();
      expect(screen.getByTestId('interrupted-reset-cancel')).toBeTruthy();
      expect(screen.queryByTestId('app')).toBeNull();
      expect(commits).not.toContain('app mounted');
    });

    it('continues the reset the user confirmed and still keeps the app unmounted', async () => {
      setStartupRead('check');
      mockGetInterruptedAppResetId.mockResolvedValue('reset-operation');
      mockResumeInterruptedAppReset.mockResolvedValue(true);
      renderGate();
      await settle();

      fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
      await settle();

      expect(mockResumeInterruptedAppReset).toHaveBeenCalledWith(
        'reset-operation',
      );
      expect(mockCancelInterruptedAppReset).not.toHaveBeenCalled();
      expect(commits).not.toContain('app mounted');
    });

    it('cancels the reset the user abandoned and still keeps the app unmounted', async () => {
      setStartupRead('check');
      mockGetInterruptedAppResetId.mockResolvedValue('reset-operation');
      mockCancelInterruptedAppReset.mockResolvedValue(true);
      renderGate();
      await settle();

      fireEvent.click(screen.getByTestId('interrupted-reset-cancel'));
      await settle();

      expect(mockCancelInterruptedAppReset).toHaveBeenCalledWith(
        'reset-operation',
      );
      expect(mockResumeInterruptedAppReset).not.toHaveBeenCalled();
      expect(commits).not.toContain('app mounted');
    });

    it('renders the app once the continued reset leaves nothing pending', async () => {
      setStartupRead('check');
      mockGetInterruptedAppResetId
        .mockResolvedValueOnce('reset-operation')
        .mockResolvedValueOnce(undefined);
      mockResumeInterruptedAppReset.mockResolvedValue(false);
      renderGate();
      await settle();

      fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
      await settle();

      expect(screen.getByTestId('app')).toBeTruthy();
    });

    it('renders the app when the background reports no pending reset', async () => {
      setStartupRead('check');
      mockGetInterruptedAppResetId.mockResolvedValue(undefined);

      renderGate();
      await settle();

      expect(mockGetInterruptedAppResetId).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('app')).toBeTruthy();
      expect(screen.queryByTestId('interrupted-reset-continue')).toBeNull();
    });

    it('renders the app in Travel Mode without asking the background', async () => {
      setStartupRead('check');
      mockGetRuntimeProfile.mockResolvedValue({ kind: 'travel-mode' });
      mockGetInterruptedAppResetId.mockResolvedValue('reset-operation');

      renderGate();
      await settle();

      expect(screen.getByTestId('app')).toBeTruthy();
      expect(mockGetInterruptedAppResetId).not.toHaveBeenCalled();
    });

    it('asks the background even when the marker shows up only in the awaited read', async () => {
      // The read was still running at the first render and then found a marker.
      setStartupRead('check', false);
      mockGetInterruptedAppResetId.mockResolvedValue('reset-operation');

      renderGate();
      await settle();

      expect(screen.getByTestId('interrupted-reset-continue')).toBeTruthy();
      expect(commits).not.toContain('app mounted');
    });
  });

  describe('when the check fails', () => {
    it('offers Retry without mounting the app, and Retry asks the background again', async () => {
      setStartupRead('check');
      mockGetInterruptedAppResetId
        .mockRejectedValueOnce(new Error('background is not ready'))
        .mockResolvedValueOnce('reset-operation');

      renderGate();
      await settle();

      expect(screen.getByTestId('interrupted-reset-retry')).toBeTruthy();
      expect(commits).not.toContain('app mounted');

      fireEvent.click(screen.getByTestId('interrupted-reset-retry'));
      await settle();

      // Retry goes to the background, not back to the startup read.
      expect(mockTakeStartupRead).toHaveBeenCalledTimes(1);
      expect(mockGetInterruptedAppResetId).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('interrupted-reset-continue')).toBeTruthy();
      expect(commits).not.toContain('app mounted');
    });

    it('keeps the prompt and reports the failure when the decision cannot be carried out', async () => {
      setStartupRead('check');
      mockGetInterruptedAppResetId.mockResolvedValue('reset-operation');
      mockResumeInterruptedAppReset.mockRejectedValue(
        new Error('App reset is running in another window.'),
      );
      renderGate();
      await settle();

      fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
      await settle();

      expect(screen.getByText('global_failed')).toBeTruthy();
      expect(screen.getByTestId('interrupted-reset-continue')).toBeTruthy();
      expect(commits).not.toContain('app mounted');
    });
  });

  describe('extension page storage', () => {
    const emitClearStorage = () => {
      for (const listener of mockEventListeners.get(
        'ClearStorageOnExtension',
      ) ?? []) {
        listener();
      }
    };

    beforeEach(() => {
      globalThis.localStorage.setItem('page-state', 'kept');
      globalThis.sessionStorage.setItem('page-session', 'kept');
    });

    afterEach(() => {
      globalThis.localStorage.clear();
      globalThis.sessionStorage.clear();
    });

    it('is cleared on the background broadcast while the prompt replaces the app', async () => {
      mockIsExtension = true;
      setStartupRead('check');
      mockGetInterruptedAppResetId.mockResolvedValue('reset-operation');
      renderGate();
      await settle();

      emitClearStorage();

      expect(globalThis.localStorage.length).toBe(0);
      expect(globalThis.sessionStorage.length).toBe(0);
    });

    it('is cleared on the background broadcast when the app rendered at once', async () => {
      mockIsExtension = true;
      setStartupRead('clear');
      renderGate();
      await settle();

      emitClearStorage();

      expect(globalThis.localStorage.length).toBe(0);
      expect(globalThis.sessionStorage.length).toBe(0);
    });

    it('stops listening when the gate unmounts', async () => {
      mockIsExtension = true;
      setStartupRead('clear');
      const { unmount } = renderGate();
      await settle();

      unmount();
      emitClearStorage();

      expect(globalThis.localStorage.getItem('page-state')).toBe('kept');
    });

    it('is left alone outside the extension', async () => {
      setStartupRead('clear');
      renderGate();
      await settle();

      emitClearStorage();

      expect(globalThis.localStorage.getItem('page-state')).toBe('kept');
    });
  });
});
