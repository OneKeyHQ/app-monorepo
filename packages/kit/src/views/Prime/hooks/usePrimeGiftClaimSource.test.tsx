/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import type { IPrimeGiftClaimSourceCache } from '@onekeyhq/kit-bg/src/states/jotai/atoms/prime';
import enCatalog from '@onekeyhq/shared/src/locale/json/en_US.json';

import { usePrimeGiftClaimSource } from './usePrimeGiftClaimSource';

const enMessages: Record<string, string> = enCatalog;
let mockAnswers: IPrimeGiftClaimSourceCache = {};
const mockSetAnswers = jest.fn(
  (
    updater: (
      current: IPrimeGiftClaimSourceCache,
    ) => IPrimeGiftClaimSourceCache,
  ) => {
    mockAnswers = updater(mockAnswers);
  },
);
const mockShown = jest.fn();
const mockSubmitted = jest.fn();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/prime', () => ({
  usePrimeGiftClaimSourcePersistAtom: () => [mockAnswers, mockSetAnswers],
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    prime: {
      subscription: {
        primeClaimSourceShown: (...args: unknown[]) => {
          mockShown(...args);
        },
        primeClaimSourceSubmitted: (...args: unknown[]) => {
          mockSubmitted(...args);
        },
      },
    },
  },
}));

function wrapper(locale: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <IntlProvider locale={locale} messages={enMessages}>
        <>{children}</>
      </IntlProvider>
    );
  };
}

beforeEach(() => {
  mockAnswers = {};
  jest.clearAllMocks();
});

it('stays hidden until the device is claimable', () => {
  const { result } = renderHook(
    () =>
      usePrimeGiftClaimSource({
        source: 'onboarding',
        onekeyUserId: 'user-a',
        isClaimable: false,
      }),
    { wrapper: wrapper('ja-JP') },
  );
  expect(result.current.isQuestionVisible).toBe(false);
  expect(result.current.optionSet).toBe('ja');
  expect(mockShown).not.toHaveBeenCalled();
});

it('requires an answer, then reports it once with its shuffled position', () => {
  const { result, rerender } = renderHook(
    () =>
      usePrimeGiftClaimSource({
        source: 'deviceDetails',
        onekeyUserId: 'user-a',
        isClaimable: true,
      }),
    { wrapper: wrapper('zh-CN') },
  );
  expect(result.current.isQuestionVisible).toBe(true);
  expect(mockShown).toHaveBeenCalledTimes(1);
  expect(mockShown).toHaveBeenCalledWith({
    entry: 'deviceDetails',
    optionSet: 'zh-CN',
  });
  expect(result.current.submit('claim')).toEqual({ ok: false });
  expect(mockSubmitted).not.toHaveBeenCalled();

  act(() => result.current.select('xiaohongshu'));
  const position = result.current.options.indexOf('xiaohongshu') + 1;
  expect(result.current.submit('claim')).toEqual({
    ok: true,
    discoveryChannel: 'xiaohongshu',
  });
  // A retry after a failed claim must not double count the answer.
  expect(result.current.submit('claim')).toEqual({
    ok: true,
    discoveryChannel: 'xiaohongshu',
  });
  expect(mockSubmitted).toHaveBeenCalledTimes(1);
  expect(mockSubmitted).toHaveBeenCalledWith({
    source: 'xiaohongshu',
    position,
    optionSet: 'zh-CN',
    entry: 'deviceDetails',
    trigger: 'claim',
  });
  expect(mockAnswers).toEqual({
    'user-a': { discoveryChannel: 'xiaohongshu' },
  });

  // Persisting the answer keeps the question and its selection on screen.
  rerender();
  expect(result.current.isQuestionVisible).toBe(true);
  expect(result.current.selectedChannel).toBe('xiaohongshu');
  expect(mockShown).toHaveBeenCalledTimes(1);
});

it('skips the question for a OneKey ID that already answered', () => {
  mockAnswers = { 'user-a': { discoveryChannel: 'friend' } };
  const { result } = renderHook(
    () =>
      usePrimeGiftClaimSource({
        source: 'primeDashboard',
        onekeyUserId: 'user-a',
        isClaimable: true,
      }),
    { wrapper: wrapper('en') },
  );
  expect(result.current.isQuestionVisible).toBe(false);
  expect(result.current.isAnswered).toBe(true);
  expect(result.current.submit('claim')).toEqual({
    ok: true,
    discoveryChannel: 'friend',
  });
  expect(mockShown).not.toHaveBeenCalled();
  expect(mockSubmitted).not.toHaveBeenCalled();
});

it('drops a selection made by another account', () => {
  let userId = 'user-a';
  const { result, rerender } = renderHook(
    () =>
      usePrimeGiftClaimSource({
        source: 'onboarding',
        onekeyUserId: userId,
        isClaimable: true,
      }),
    { wrapper: wrapper('en') },
  );
  act(() => result.current.select('reddit'));
  userId = 'user-b';
  rerender();
  expect(result.current.selectedChannel).toBeUndefined();
  expect(result.current.submit('claim')).toEqual({ ok: false });
});

it('keeps the shuffled order stable across renders', () => {
  const { result, rerender } = renderHook(
    () =>
      usePrimeGiftClaimSource({
        source: 'onboarding',
        onekeyUserId: 'user-a',
        isClaimable: true,
      }),
    { wrapper: wrapper('pt-BR') },
  );
  const first = result.current.options;
  act(() => result.current.select('whatsapp'));
  rerender();
  expect(result.current.options).toBe(first);
  expect(first.at(-1)).toBe('other');
  expect(result.current.optionSet).toBe('pt-BR');
});

it('commits the answer when the code is revealed, then not again on claim', () => {
  const { result } = renderHook(
    () =>
      usePrimeGiftClaimSource({
        source: 'onboarding',
        onekeyUserId: 'user-a',
        isClaimable: true,
      }),
    { wrapper: wrapper('en') },
  );
  expect(result.current.hasStoredAnswer).toBe(false);
  act(() => result.current.select('reddit'));
  expect(result.current.submit('viewCode')).toEqual({
    ok: true,
    discoveryChannel: 'reddit',
  });
  expect(mockSubmitted).toHaveBeenCalledTimes(1);
  expect(mockSubmitted.mock.calls[0][0]).toMatchObject({
    source: 'reddit',
    trigger: 'viewCode',
  });
  expect(mockAnswers).toEqual({ 'user-a': { discoveryChannel: 'reddit' } });
  expect(result.current.submit('claim')).toEqual({
    ok: true,
    discoveryChannel: 'reddit',
  });
  expect(mockSubmitted).toHaveBeenCalledTimes(1);
});

it('reports a stored answer before verification', () => {
  mockAnswers = { 'user-a': { discoveryChannel: 'friend' } };
  const { result } = renderHook(
    () =>
      usePrimeGiftClaimSource({
        source: 'onboarding',
        onekeyUserId: 'user-a',
        isClaimable: false,
      }),
    { wrapper: wrapper('en') },
  );
  expect(result.current.hasStoredAnswer).toBe(true);
});
