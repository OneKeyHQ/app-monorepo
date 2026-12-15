/** @jest-environment jsdom */

import { act, render, screen } from '@testing-library/react';

import { getDesktopStartupLocalePreference } from '@onekeyhq/kit-bg/src/states/jotai/jotaiStorage';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import {
  getDefaultLocale,
  getLocaleMessages,
} from '@onekeyhq/shared/src/locale/getDefaultLocale';

import {
  resolveDesktopRecoveryIntl,
  useDesktopRecoveryIntl,
} from './desktopRecoveryLocale';

jest.mock('@onekeyhq/kit-bg/src/states/jotai/jotaiStorage', () => ({
  getDesktopStartupLocalePreference: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/locale/getDefaultLocale', () => ({
  getDefaultLocale: jest.fn(),
  getLocaleMessages: jest.fn(),
}));

const initialMessages = appLocale.intl.messages;
const localeLoader = jest.requireActual<
  typeof import('@onekeyhq/shared/src/locale/getDefaultLocale')
>('@onekeyhq/shared/src/locale/getDefaultLocale');

beforeEach(() => {
  jest.mocked(getDefaultLocale).mockReturnValue('zh-CN');
  jest
    .mocked(getLocaleMessages)
    .mockImplementation((locale) =>
      localeLoader.getLocaleMessages(locale === 'fr-FR' ? 'fr-FR' : 'zh-CN'),
    );
});

afterEach(() => {
  appLocale.setLocale('en-US', initialMessages);
  jest.useRealTimers();
  jest.clearAllMocks();
});

it.each([
  ['zh-CN', '重试'],
  ['fr-FR', 'Réessayer'],
] as const)(
  'loads a valid preference before wallet readiness (%s)',
  async (locale, retryLabel) => {
    jest
      .mocked(getDesktopStartupLocalePreference)
      .mockResolvedValueOnce(locale);
    const intl = await resolveDesktopRecoveryIntl();
    expect(intl.locale).toBe(locale);
    expect(intl.formatMessage({ id: ETranslations.global_retry })).toBe(
      retryLabel,
    );
    expect(appLocale.getLocale()).toBe('en-US');
  },
);

it.each(['system', null, 'damaged-preference'])(
  'uses the system locale when the preference is %s',
  async (preference) => {
    jest
      .mocked(getDesktopStartupLocalePreference)
      .mockResolvedValueOnce(preference);
    await expect(resolveDesktopRecoveryIntl()).resolves.toMatchObject({
      locale: 'zh-CN',
    });
  },
);

it('uses the system locale after a rejected or stalled storage read', async () => {
  jest.useFakeTimers();
  jest
    .mocked(getDesktopStartupLocalePreference)
    .mockRejectedValueOnce(new Error('fixture storage failure'));
  await expect(resolveDesktopRecoveryIntl()).resolves.toMatchObject({
    locale: 'zh-CN',
  });
  const read = Promise.withResolvers<string>();
  jest
    .mocked(getDesktopStartupLocalePreference)
    .mockReturnValueOnce(read.promise);
  const pending = resolveDesktopRecoveryIntl();
  await jest.advanceTimersByTimeAsync(500);
  await expect(pending).resolves.toMatchObject({ locale: 'zh-CN' });
  const signal = jest
    .mocked(getDesktopStartupLocalePreference)
    .mock.calls.at(-1)?.[0];
  expect(signal?.aborted).toBe(true);
  read.resolve('ja-JP');
  expect(getLocaleMessages).not.toHaveBeenCalledWith('ja-JP');
});

function RecoveryButton() {
  const intl = useDesktopRecoveryIntl();
  return (
    <button type="button">
      {intl.formatMessage({
        id: ETranslations.global_retry,
        defaultMessage: 'Retry',
      })}
    </button>
  );
}

it('keeps recovery usable if the messages fail and accepts the normal startup locale', async () => {
  const loading =
    Promise.withResolvers<Awaited<ReturnType<typeof getLocaleMessages>>>();
  jest.mocked(getLocaleMessages).mockReturnValueOnce(loading.promise);
  jest.mocked(getDesktopStartupLocalePreference).mockResolvedValueOnce('zh-CN');
  render(<RecoveryButton />);
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  await act(async () => {
    loading.reject(new Error('fixture messages failure'));
  });
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  const frMessages = await localeLoader.getLocaleMessages('fr-FR');
  act(() => appLocale.setLocale('fr-FR', frMessages));
  expect(screen.getByRole('button', { name: 'Réessayer' })).toBeTruthy();
});
