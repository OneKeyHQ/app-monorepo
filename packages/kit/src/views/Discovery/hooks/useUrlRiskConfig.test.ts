/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';
import type { IHostSecurity } from '@onekeyhq/shared/types/discovery';

import { useUrlRiskConfig } from './useUrlRiskConfig';

/*
yarn jest packages/kit/src/views/Discovery/hooks/useUrlRiskConfig.test.ts
*/

type ICheck = {
  url: string;
  resolve: (security: IHostSecurity) => void;
  reject: (error: Error) => void;
};
const mockChecks: ICheck[] = [];

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDiscovery: {
      checkUrlSecurity: ({ url }: { url: string }) =>
        new Promise((resolve, reject) => {
          mockChecks.push({ url, resolve, reject });
        }),
    },
  },
}));

const SITE_A = 'https://a.example.com/';
const SITE_B = 'https://b.example.com/';
const { Security, High, Medium } = EHostSecurityLevel;
const CHECKING_ICON = 'LoaderOutline';

const answer = (index: number, level: EHostSecurityLevel) =>
  act(async () => {
    const { url, resolve } = mockChecks[index];
    resolve({ host: url, level } as IHostSecurity);
  });
const fail = (index: number) =>
  act(async () => mockChecks[index].reject(new Error('check failed')));

// Every render is recorded, so a stale result shown for one frame is caught.
function setup(initialUrl?: string) {
  const frames: { url?: string; host?: string; icon: string }[] = [];
  const hook = renderHook(
    ({ url }: { url?: string }) => {
      const value = useUrlRiskConfig(url);
      frames.push({
        url,
        host: value.hostSecurity?.host,
        icon: value.iconConfig.iconName,
      });
      return value;
    },
    { initialProps: { url: initialUrl } },
  );
  return {
    ...hook,
    open: (url?: string) => {
      frames.length = 0;
      hook.rerender({ url });
    },
    frames,
  };
}

describe('useUrlRiskConfig', () => {
  beforeEach(() => {
    mockChecks.length = 0;
  });

  it.each([
    ['host', SITE_B],
    ['subdomain', 'https://www.a.example.com/'],
    ['protocol', 'http://a.example.com/'],
    ['port', 'https://a.example.com:8443/'],
  ])('is checking from the first frame on another %s', async (_, nextUrl) => {
    const { result, open, frames } = setup(SITE_A);
    await answer(0, Security);
    expect(result.current.iconConfig.iconName).toBe('BadgeVerifiedSolid');

    open(nextUrl);
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) {
      expect(frame).toEqual({
        url: nextUrl,
        host: undefined,
        icon: CHECKING_ICON,
      });
    }
  });

  it('does not share a result between pages without an origin', async () => {
    const { result, open } = setup('data:text/html,a');
    await answer(0, Security);
    open('data:text/html,b');
    expect(result.current.hostSecurity).toBeUndefined();
  });

  it('ignores the slow result of the site it left', async () => {
    const { result, open } = setup(SITE_A);
    open(SITE_B);
    await answer(1, High);
    await answer(0, Security);
    expect(result.current.hostSecurity?.host).toBe(SITE_B);
    expect(result.current.iconConfig.iconName).toBe('ErrorSolid');
  });

  it('only takes the last check of a quick A, B, A', async () => {
    const { result, open } = setup(SITE_A);
    await answer(0, Security);
    open(SITE_B);
    open(SITE_A);
    expect(result.current.hostSecurity).toBeUndefined();

    await answer(1, Security);
    expect(result.current.hostSecurity).toBeUndefined();
    await answer(2, Medium);
    expect(result.current.hostSecurity).toEqual({
      host: SITE_A,
      level: Medium,
    });
  });

  it('keeps the result between pages of a site until the new one', async () => {
    const { result, open, frames } = setup(SITE_A);
    await answer(0, Security);

    for (const path of ['swap?from=eth', 'pool']) {
      open(`${SITE_A}${path}`);
      expect(frames.length).toBeGreaterThan(0);
      expect(frames.map(({ icon }) => icon)).not.toContain(CHECKING_ICON);
    }

    await answer(2, High);
    await answer(1, Security);
    expect(result.current.iconConfig.iconName).toBe('ErrorSolid');
  });

  it('clears the result when the URL becomes empty', async () => {
    const { result, open } = setup(SITE_A);
    await answer(0, Security);
    open(undefined);
    expect(result.current.hostSecurity).toBeUndefined();

    open(SITE_A);
    expect(result.current.hostSecurity).toBeUndefined();
    open('');
    await answer(1, Security);
    expect(result.current.hostSecurity).toBeUndefined();
  });

  it('does not leave an old result behind when a check fails', async () => {
    const { result, open } = setup(SITE_A);
    await answer(0, Security);
    open(`${SITE_A}swap`);
    await fail(1);
    expect(result.current.hostSecurity).toBeUndefined();
    expect(result.current.iconConfig.iconName).toBe(CHECKING_ICON);
  });

  it('keeps the current result when a check it left fails late', async () => {
    const { result, open } = setup(SITE_A);
    open(SITE_B);
    await answer(1, High);
    await fail(0);
    expect(result.current.hostSecurity?.host).toBe(SITE_B);
  });

  it.each([
    ['succeeds', () => answer(0, Security)],
    ['fails', () => fail(0)],
  ])('ignores a check that %s after unmount', async (_, finish) => {
    const { unmount, frames } = setup(SITE_A);
    unmount();
    frames.length = 0;
    await finish();
    expect(frames).toHaveLength(0);
  });
});
