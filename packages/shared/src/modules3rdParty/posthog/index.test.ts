import { initPosthog } from '.';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import type { PostHogConfig } from 'posthog-js';

const mockInit = jest.fn();
jest.mock('posthog-js', () => ({
  __esModule: true,
  default: { init: (...args: unknown[]) => void mockInit(...args) },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDev: false, isE2E: false },
}));

describe('initPosthog', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = previousNodeEnv;
  });

  it('masks a wallet address in the page URLs of an event', () => {
    process.env.NODE_ENV = 'production';
    initPosthog();
    const [, config] = mockInit.mock.calls[0] as [
      string,
      Partial<PostHogConfig>,
    ];
    const beforeSend = config.before_send;
    if (typeof beforeSend !== 'function') {
      throw new OneKeyLocalError('before_send is not set');
    }
    const address = `0x${'12ab'.repeat(10)}`;
    const page = `https://app.example/url-account/eth/${address}`;
    const token = `https://app.example/market/token/eth/${address}`;

    const event = beforeSend({
      uuid: '0193f0c4-5b1e-7c3a-9a53-2f6d1b7e4c11',
      event: '$pageview',
      properties: { $current_url: page, $referrer: token },
      $set_once: { $initial_current_url: page },
    });

    expect(event).toEqual({
      uuid: '0193f0c4-5b1e-7c3a-9a53-2f6d1b7e4c11',
      event: '$pageview',
      properties: {
        $current_url:
          'https://app.example/url-account/eth/[redacted wallet address]',
        $referrer: token,
      },
      $set_once: {
        $initial_current_url:
          'https://app.example/url-account/eth/[redacted wallet address]',
      },
    });
    expect(beforeSend(null)).toBeNull();

    const timestamp = new Date(0);
    expect(
      beforeSend({
        uuid: 'id',
        event: '$pageview',
        timestamp,
        properties: { $current_url: 'https://app.example/?pwd=abc&x=1' },
      }),
    ).toEqual({
      uuid: 'id',
      event: '$pageview',
      timestamp,
      properties: {
        $current_url: 'https://app.example/?pwd=[redacted URL credential]&x=1',
      },
    });
  });
});
