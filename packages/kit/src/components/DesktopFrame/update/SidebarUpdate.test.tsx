/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EUpdateErrorCode } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SidebarUpdate } from './SidebarUpdate';

const S = EAppUpdateStatus;
const T = ETranslations;
const mockDirect = jest.fn();
const mockNews = jest.fn();
const mockDownload = jest.fn();
const mockInstall = jest.fn();
const mockCanRestart = jest.fn();
const mockOpenUrl = jest.fn();
let mockBanner: { version: string; expiresAt?: number } | undefined;
let mockData: IAppUpdateInfo;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    formatNumber: String,
  }),
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  isBlockingLevel: () => true,
  overlayStore: { getSnapshot: () => ({ entries: [] }) },
}));
// jest maps every `@onekeyhq/components/...` onto one shared mock: here it is the real ones.
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<object>('../../../../../components/src/desktop/Glyph'),
  ...jest.requireActual<object>(
    '../../../../../components/src/desktop/frameState',
  ),
  ...jest.requireActual<object>('../../../../../components/src/desktop/tokens'),
  ...jest.requireActual<object>(
    '../../../../../components/src/desktop/ui/button',
  ),
  ...jest.requireActual<object>(
    '../../../../../components/src/desktop/ui/popover',
  ),
  ...jest.requireActual<object>(
    '../../../../../components/src/desktop/ui/spinner',
  ),
  Tip: ({ children }: { children: unknown }) => children,
  Toast: { error: jest.fn() },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/settings', () => ({
  useSettingsPersistAtom: () => [{ enableAutoDownloadAppUpdate: true }],
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: (url: string) => mockOpenUrl(url) as unknown,
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/auto-update/index.desktop',
  () => ({
    useDownloadProgressDetails: () => ({
      percent: 42,
      total: 0,
      transferred: 0,
    }),
  }),
);
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAppUpdate: {
      canDownloadCurrentTarget: () => Promise.resolve(true),
      canRestartForUpdate: () => mockCanRestart() as unknown,
      prepareUserUpdateRetry: () => Promise.resolve({}),
    },
  },
}));
jest.mock('../../AppUpdate', () => ({
  useDownloadPackage: () => ({
    downloadPackage: mockDownload,
    downloadASC: jest.fn(),
    verifyASC: jest.fn(),
    installPackage: mockInstall,
  }),
  useAppUpdateInfo: () => ({
    data: mockData,
    isNeedUpdate: mockData.status !== 'done',
    onUpdateActionDirect: mockDirect,
    onViewReleaseInfo: mockNews,
  }),
}));
jest.mock('../../AppUpdate/AppUpdateForeground', () => ({
  peekDesktopUpdateBanner: () => {
    if ((mockBanner?.expiresAt ?? Infinity) <= Date.now()) {
      mockBanner = undefined;
    }
    return mockBanner;
  },
  startDesktopUpdateBanner: () => {
    if (mockBanner) mockBanner.expiresAt ??= Date.now() + 6000;
    return mockBanner;
  },
  consumeDesktopUpdateBanner: () => {
    mockBanner = undefined;
  },
}));

const info = (patch: Partial<IAppUpdateInfo> = {}): IAppUpdateInfo => ({
  latestVersion: '99.0.0',
  updateAt: 0,
  updateStrategy: EUpdateStrategy.manual,
  status: S.notify,
  downloadUrl: 'https://web.onekey-asset.com/app.zip',
  ...patch,
});
const HOT = {
  latestVersion: platformEnv.version ?? '1.0.0',
  jsBundleVersion: '99',
};
const LATER = 600;
const flush = (ms = 0) => act(() => jest.advanceTimersByTimeAsync(ms));
const get = (id: string) => screen.queryByTestId(id);
const press = async (id: string) => {
  fireEvent.click(screen.getByTestId(id));
  await flush();
};
const show = async (patch: Partial<IAppUpdateInfo>) => {
  mockData = info(patch);
  const view = render(<SidebarUpdate />);
  await flush();
  return {
    ...view,
    turn: async (next: Partial<IAppUpdateInfo>) => {
      mockData = info(next);
      view.rerender(<SidebarUpdate />);
      await flush();
    },
  };
};
const card = () => document.querySelector('.ws-up-words')?.textContent;
const details = () => get('update-details-content')?.textContent;

// jsdom has no pointer to be over anything.
let isOver = false;
const matches = Object.getOwnPropertyDescriptor(Element.prototype, 'matches')
  ?.value as (this: Element, selector: string) => boolean;

beforeEach(() => {
  isOver = false;
  Object.assign(Element.prototype, {
    matches(this: Element, selector: string) {
      if (selector === ':hover') return isOver;
      if (selector === ':focus-visible') return false;
      return matches.call(this, selector);
    },
  });
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockBanner = undefined;
  mockCanRestart.mockResolvedValue(true);
  mockInstall.mockResolvedValue(undefined);
  mockDownload.mockResolvedValue(undefined);
  // jsdom lays nothing out.
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get: () => document.body,
  });
  globalThis.ResizeObserver ??= class {
    observe() {}

    unobserve() {}

    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => jest.useRealTimers());

it('shows nothing until there is an update, and nothing of one it gets by itself', async () => {
  const { turn } = await show({ status: S.done });
  expect(document.querySelector('button')).toBeNull();
  await turn({ updateStrategy: EUpdateStrategy.silent });
  expect(document.querySelector('button')).toBeNull();
  await turn({
    updateStrategy: EUpdateStrategy.silent,
    status: S.downloadPackage,
  });
  expect(card()).toBe(T.update_downloading);
});

it('downloads on a press, and a double click does no more than that', async () => {
  const { turn } = await show({});
  await flush(LATER);
  await press('header-update-button');
  expect(mockDownload).toHaveBeenCalledTimes(1);
  await turn({ status: S.downloadPackage });
  await press('header-update-details');
  expect(details()).toBeUndefined();
  await flush(LATER);
  await press('header-update-details');
  expect(details()).toContain(T.app_update_signed_by__title);
});

it('never restarts for a press that was going for the details', async () => {
  const { turn } = await show({ status: S.verifyPackage });
  await flush(LATER);
  await turn({ status: S.ready });
  await press('header-update-restart');
  expect(mockInstall).not.toHaveBeenCalled();
  await flush(LATER);
  await press('header-update-restart');
  expect(mockInstall).toHaveBeenCalledTimes(1);
});

it('does not restart while something is being signed, and says so for a while', async () => {
  mockCanRestart.mockResolvedValue(false);
  await show({ status: S.ready });
  await press('header-update-restart');
  const said = () =>
    document.querySelector('.ws-up-refused')?.hasAttribute('data-on');
  expect(mockInstall).not.toHaveBeenCalled();
  expect(said()).toBe(true);
  expect(screen.getByRole('status').textContent).toBe(
    T.app_update_finish_first__msg,
  );
  await flush(4000);
  expect(said()).toBe(false);
});

it('stops saying so once the restart goes ahead', async () => {
  mockCanRestart.mockResolvedValueOnce(false);
  mockInstall.mockReturnValue(new Promise(() => {}));
  await show({ status: S.ready });
  await press('header-update-restart');
  await press('header-update-restart');
  expect(mockInstall).toHaveBeenCalledTimes(1);
  expect(
    document.querySelector('.ws-up-refused')?.hasAttribute('data-on'),
  ).toBe(false);
});

it.each([
  ['verifyASC', S.verifyASCFailed, T.global_unknown],
  ['verifyPackage', S.verifyPackageFailed, T.app_update_contents_changed__msg],
] as const)(
  'sends one that did not pass %s to GitHub, with no way to try it again',
  async (step, status, says) => {
    await show({
      status,
      updateError: { code: EUpdateErrorCode.integrityFailed, step },
    });
    expect(card()).toBe(T.app_update_verify_failed__msg);
    await press('header-update-details');
    expect(details()).toContain(says);
    expect(get('header-update-retry')).toBeNull();
    await press('header-update-github');
    expect(mockOpenUrl).toHaveBeenCalledWith(
      'https://github.com/OneKeyHQ/app-monorepo/releases',
    );
  },
);

it('tries again from the details, with the reason only where it is known', async () => {
  const failed = (code: EUpdateErrorCode) => ({
    status: S.downloadPackageFailed,
    downloadRetryExhausted: true,
    updateError: { code, step: 'download' as const },
  });
  const { turn } = await show(failed(EUpdateErrorCode.networkError));
  await press('header-update-details');
  const why = T.update_network_instability_check_connection;
  expect(details()).toContain(why);
  await turn(failed(EUpdateErrorCode.unknown));
  expect(details()).not.toContain(why);
  await press('header-update-retry');
  expect(mockDownload).toHaveBeenCalledWith({ userInitiated: true });
});

describe('what the card does not do itself', () => {
  it.each([
    ['a shop’s build', { storeUrl: 'https://apps.apple.com/app' }],
    ['one to install by hand', { status: S.manualInstall }],
    ['new contents to be fetched', HOT],
  ])('opens what does: %s', async (_, patch) => {
    await show(patch);
    await flush(LATER);
    await press('header-update-button');
    expect(mockDirect).toHaveBeenCalledTimes(1);
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it('restarts into new contents as the app always did, but not while something is being signed', async () => {
    mockCanRestart.mockResolvedValueOnce(false);
    await show({ ...HOT, status: S.ready });
    await press('header-update-restart');
    expect(mockDirect).not.toHaveBeenCalled();
    await press('header-update-restart');
    expect(mockDirect).toHaveBeenCalledTimes(1);
    expect(mockInstall).not.toHaveBeenCalled();
  });
});

it('says once that it has been updated, and what is new is a press away', async () => {
  mockBanner = { version: '99.0.0' };
  await show({ status: S.done });
  expect(card()).toBe(T.app_update_updated__msg);
  await press('header-update-completed');
  expect(mockNews).toHaveBeenCalledTimes(1);
  await flush(1000);
  expect(document.querySelector('button')).toBeNull();
});

it('goes by itself after six seconds, but not from under the pointer', async () => {
  mockBanner = { version: '99.0.0' };
  await show({ status: S.done });
  isOver = true;
  await flush(8000);
  expect(card()).toBe(T.app_update_updated__msg);
  isOver = false;
  // It fades first; React takes each step in at the end of a flush.
  await flush(300);
  await flush(300);
  expect(card()).toBeUndefined();
});
