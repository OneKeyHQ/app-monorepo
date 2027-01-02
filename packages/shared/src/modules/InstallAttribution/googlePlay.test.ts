/* cspell:ignore gbraid gclid wbraid */
import {
  getInstallReferrerAsync,
  getInstallationTimeAsync,
  getLastUpdateTimeAsync,
} from 'expo-application';

import appStorage from '../../storage/appStorage';
import {
  buildPlayInstallReferrer,
  buildPlayStoreLinkWithUtm,
} from '../../utils/webOpenInAppUtils';

import {
  extractInviteCodeFromInstallReferrer,
  parseGooglePlayInstallReferrer,
  readGooglePlayInviteCodeAttribution,
  reportGooglePlayInstallAttribution,
} from './googlePlay';

jest.mock('expo-application', () => ({
  getInstallationTimeAsync: jest.fn(),
  getInstallReferrerAsync: jest.fn(),
  getLastUpdateTimeAsync: jest.fn(),
}));

jest.mock('../../logger/logger', () => ({
  defaultLogger: {
    app: {
      install: {
        reportGooglePlayInstallAttribution: jest.fn(),
      },
    },
  },
}));

jest.mock('../../storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

const getInstallReferrerMock = jest.mocked(getInstallReferrerAsync);
const getInstallationTimeMock = jest.mocked(getInstallationTimeAsync);
const getLastUpdateTimeMock = jest.mocked(getLastUpdateTimeAsync);
const getReportedMock = jest.mocked(appStorage.getItem);
const markReportedMock = jest.mocked(appStorage.setItem);
const mockedLoggerModule = jest.requireMock('../../logger/logger') as {
  defaultLogger: {
    app: {
      install: {
        reportGooglePlayInstallAttribution: jest.Mock;
      };
    };
  };
};
const logAttributionMock =
  mockedLoggerModule.defaultLogger.app.install
    .reportGooglePlayInstallAttribution;

describe('Google Play install attribution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getInstallationTimeMock.mockResolvedValue(new Date());
    getReportedMock.mockResolvedValue(null);
    logAttributionMock.mockResolvedValue(undefined);
    markReportedMock.mockResolvedValue(undefined);
  });

  it('parses only allowlisted and bounded referrer fields', () => {
    expect(
      parseGooglePlayInstallReferrer(
        `utm_source=onekey.so&utm_campaign=${'a'.repeat(
          256,
        )}&click_id=click-123&wallet_address=secret`,
      ),
    ).toEqual({
      clickId: 'click-123',
      utmCampaign: 'a'.repeat(128),
      utmSource: 'onekey.so',
    });
  });

  it('decodes a referrer encoded one extra time', () => {
    expect(
      parseGooglePlayInstallReferrer(
        'utm_source%3Donekey.so%26utm_medium%3Downed_web',
      ),
    ).toEqual({
      utmMedium: 'owned_web',
      utmSource: 'onekey.so',
    });
  });

  it('reports mixed direct and encoded attribution fields', async () => {
    getInstallReferrerMock.mockResolvedValue(
      'gad_source=1&utm_source%3Donekey.so%26utm_campaign%3Ddownload_page',
    );

    await reportGooglePlayInstallAttribution();

    expect(logAttributionMock).toHaveBeenCalledWith({
      gadSource: '1',
      utmCampaign: 'download_page',
      utmSource: 'onekey.so',
    });
    expect(markReportedMock).toHaveBeenCalledWith('install_attr_v1', '1');
  });

  it.each([
    'ref_code%3DABC123%26utm_source%3Dpartner%253Dreferral',
    '?ref%5Fcode%3DABC123%26utm_source%3Dpartner%253Dreferral',
    '%3Fref_code%3DABC123%26utm_source%3Dpartner%253Dreferral',
  ])(
    'preserves encoded attribution and invite fields with equals signs in values: %s',
    (rawReferrer) => {
      expect(parseGooglePlayInstallReferrer(rawReferrer)).toEqual({
        utmSource: 'partner=referral',
      });
      expect(extractInviteCodeFromInstallReferrer(rawReferrer)).toBe('ABC123');
    },
  );

  it.each([
    {
      channel: 'landing=partner',
      utm_source: 'partner=referral',
      ref_code: 'ABC123',
    },
    {
      utm_source: 'partner=referral',
      ref_code: 'ABC123',
      channel: 'landing=partner',
    },
  ])(
    'reads Utility query serialization in either field order: %o',
    (fields) => {
      const directQuery = new URLSearchParams(fields).toString();
      const encodedQuery = new URLSearchParams({ referrer: directQuery })
        .toString()
        .slice('referrer='.length);

      for (const referrer of [directQuery, encodedQuery]) {
        expect(parseGooglePlayInstallReferrer(referrer)).toEqual({
          utmSource: 'partner=referral',
        });
        expect(extractInviteCodeFromInstallReferrer(referrer)).toBe('ABC123');
      }
    },
  );

  it.each([
    'custom%3Dname=value%26utm_source%3Dother%26ref_code%3DABC123',
    'utm_source%3Dname=value%26utm_source%3Dother%26ref_code%3DABC123',
    'channel%3Dlanding=partner%26utm_source%3Dother%26ref_code%3DABC123',
  ])(
    'keeps escaped fields out of Google Ads without changing invite capture: %s',
    async (param) => {
      const rawReferrer = `gad_source=1&${param}`;
      getInstallReferrerMock.mockResolvedValue(rawReferrer);

      await reportGooglePlayInstallAttribution();

      expect(logAttributionMock).not.toHaveBeenCalled();
      expect(markReportedMock).not.toHaveBeenCalled();
      expect(extractInviteCodeFromInstallReferrer(rawReferrer)).toBe('ABC123');
    },
  );

  it.each([
    [
      'ref_code%3DABC123%26utm_source%3Dpartner=referral',
      'ref_code=ABC123&utm_source=partner',
    ],
    [
      '%3Fref_code%3DABC123%26utm_source%3Dpartner=referral',
      '?ref_code=ABC123&utm_source=partner',
    ],
  ])(
    'retains the existing fallback for untagged referrers: %s',
    async (rawReferrer, parameterName) => {
      expect(
        new URLSearchParams([[parameterName, 'referral']]).toString(),
      ).toBe(rawReferrer);
      getInstallReferrerMock.mockResolvedValue(rawReferrer);

      await reportGooglePlayInstallAttribution();

      expect(logAttributionMock).toHaveBeenCalledWith({
        utmSource: 'partner=referral',
      });
      expect(extractInviteCodeFromInstallReferrer(rawReferrer)).toBe('ABC123');
    },
  );

  it('keeps direct values and treats their encoded delimiters as literal text', () => {
    expect(
      parseGooglePlayInstallReferrer(
        'gad_source=1&utm_source=direct&ignored=literal%26gclid%3Dother&utm_source%3Dencoded%26utm_campaign%3Ddownload_page',
      ),
    ).toEqual({
      gadSource: '1',
      utmCampaign: 'download_page',
      utmSource: 'direct',
    });
  });

  it('ignores empty and not-set referrer values without relying on brackets', () => {
    expect(
      parseGooglePlayInstallReferrer(
        'utm_source=&utm_medium=(not%20set)&utm_campaign=NOT%20SET&utm_content=google_play_button',
      ),
    ).toEqual({
      utmContent: 'google_play_button',
    });
  });

  const webIds = {
    web_instance_id: 'ebd03a38-1888-492b-8027-9e6c4994d74e',
    click_id: '4275114e-e6af-47b2-b379-a6d63d1a3414',
  };

  it('reports a web install without UTM and retries with the same event identity', async () => {
    const installedAt = Date.now() - 60_000;
    getInstallationTimeMock.mockResolvedValue(new Date(installedAt));
    const link = new URL(buildPlayStoreLinkWithUtm({}, webIds));
    getInstallReferrerMock.mockResolvedValue(
      link.searchParams.get('referrer') ?? '',
    );
    logAttributionMock.mockRejectedValueOnce(new Error('offline'));
    const report = () =>
      reportGooglePlayInstallAttribution(undefined, 'install-1');
    await expect(report()).rejects.toThrow('offline');
    expect(markReportedMock).not.toHaveBeenCalled();
    await report();
    for (const attempt of [1, 2]) {
      expect(logAttributionMock).toHaveBeenNthCalledWith(
        attempt,
        expect.objectContaining({
          ...webIds,
          $insertId: `web_install_attr:install-1:${installedAt}`,
          $timestamp: installedAt,
        }),
      );
    }
    expect(markReportedMock).toHaveBeenCalledTimes(1);
  });

  it('retains both web IDs with a double-encoded campaign and Google Ads tags', async () => {
    const referrer = buildPlayInstallReferrer(
      { utm_source: 'tg', utm_campaign: 'a & b' },
      webIds,
    );
    getInstallReferrerMock.mockResolvedValue(
      `gclid=ad&${encodeURIComponent(referrer)}`,
    );
    await reportGooglePlayInstallAttribution(undefined, 'install-1');
    expect(logAttributionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ...webIds,
        utmSource: 'tg',
        utmCampaign: 'a & b',
        gclid: 'ad',
        $insertId: expect.stringMatching(/^google_ads_install_attr:/u),
      }),
    );
  });

  it.each([
    `click_id=${webIds.click_id}`,
    `web_instance_id=${webIds.web_instance_id}`,
    `click_id=bad&web_instance_id=${webIds.web_instance_id}`,
    `click_id=${webIds.click_id}&web_instance_id=bad`,
    `click_id=bad&${new URLSearchParams(webIds).toString()}`,
    `other=${encodeURIComponent(`value&${new URLSearchParams(webIds).toString()}`)}`,
  ])(
    'does not infer a web install from ambiguous or incomplete IDs: %s',
    async (raw) => {
      getInstallReferrerMock.mockResolvedValue(raw);
      await reportGooglePlayInstallAttribution(undefined, 'install-1');
      expect(logAttributionMock).not.toHaveBeenCalled();
      expect(markReportedMock).not.toHaveBeenCalled();
    },
  );

  it('logs the attribution and marks it as reported', async () => {
    const rawReferrer =
      'utm_source=onekey.so&utm_medium=owned_web&utm_campaign=download_page&click_id=click-123';
    getInstallReferrerMock.mockResolvedValue(rawReferrer);

    await reportGooglePlayInstallAttribution();

    expect(logAttributionMock).toHaveBeenCalledWith({
      clickId: 'click-123',
      utmCampaign: 'download_page',
      utmMedium: 'owned_web',
      utmSource: 'onekey.so',
    });
    expect(markReportedMock).toHaveBeenCalledWith('install_attr_v1', '1');
  });

  it('logs Google Ads auto-tagged Play installs with gclid/gbraid/wbraid', async () => {
    getInstallReferrerMock.mockResolvedValue(
      'gclid=EAIaIQobChMI123&gbraid=0AAAAAD&wbraid=ClIKCA&gad_source=1',
    );

    await reportGooglePlayInstallAttribution(undefined, 'install-1');

    expect(logAttributionMock).toHaveBeenCalledWith({
      $insertId: expect.any(String),
      $timestamp: expect.any(Number),
      gadSource: '1',
      gbraid: '0AAAAAD',
      gclid: 'EAIaIQobChMI123',
      wbraid: 'ClIKCA',
    });
    expect(markReportedMock).toHaveBeenCalledWith('install_attr_v1', '1');
  });

  it.each(['gclid', 'gbraid', 'wbraid'])(
    'reports the full 129-character %s value',
    async (key) => {
      const id = `${'a'.repeat(128)}b`;
      getInstallReferrerMock.mockResolvedValue(`${key}=${id}`);
      await reportGooglePlayInstallAttribution(undefined, 'install-1');
      expect(logAttributionMock).toHaveBeenCalledWith({
        [key]: id,
        $insertId: expect.any(String),
        $timestamp: expect.any(Number),
      });
      expect(markReportedMock).toHaveBeenCalledWith('install_attr_v1', '1');
    },
  );

  it.each(['gclid=click', 'gbraid=click&utm_source=google', 'wbraid=click'])(
    'reuses the event identity after a failed marker write for %s',
    async (referrer) => {
      const installedAt = Date.now() - 60_000;
      getInstallationTimeMock.mockResolvedValue(new Date(installedAt));
      getInstallReferrerMock.mockResolvedValue(referrer);
      markReportedMock.mockRejectedValueOnce(new Error('write failed'));
      const report = (id: string) =>
        reportGooglePlayInstallAttribution(undefined, id);

      await expect(report('install-1')).rejects.toThrow('write failed');
      await report('install-1');
      const metadata = {
        $insertId: `google_ads_install_attr:install-1:${installedAt}`,
        $timestamp: installedAt,
      };
      for (const attempt of [1, 2]) {
        expect(logAttributionMock).toHaveBeenNthCalledWith(
          attempt,
          expect.objectContaining(metadata),
        );
      }
      await report('install-2');
      expect(logAttributionMock).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          $insertId: `google_ads_install_attr:install-2:${installedAt}`,
        }),
      );
    },
  );

  it('leaves an ad install pending when the instance ID is unavailable', async () => {
    getInstallReferrerMock.mockResolvedValue('gclid=click');
    await reportGooglePlayInstallAttribution();
    expect(logAttributionMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it('keeps complete IDs up to the limit and discards truncated values', () => {
    const id = 'a'.repeat(2048 - 'gclid='.length);
    expect(parseGooglePlayInstallReferrer(`gclid=${id}&extra=1`)).toEqual({
      gclid: id,
    });
    expect(parseGooglePlayInstallReferrer(`gclid=${id}b`)).toEqual({});
    expect(parseGooglePlayInstallReferrer(`gbraid=ok&wbraid=${id}`)).toEqual({
      gbraid: 'ok',
    });
    expect(
      parseGooglePlayInstallReferrer(`gclid%3Dok%26gbraid%3D${id}`),
    ).toEqual({ gclid: 'ok' });
  });

  it.each([2047, 2046])(
    'reports a complete Google Ads source when an escape at offset %i is cut off',
    async (offset) => {
      const referrer = `${'gad_source=1&utm_source%3Dpartner%26extra%3D'.padEnd(
        offset,
        'x',
      )}%2520`;
      getInstallReferrerMock.mockResolvedValue(referrer);

      await reportGooglePlayInstallAttribution(undefined, 'install-1');

      expect(logAttributionMock).toHaveBeenCalledTimes(1);
      expect(logAttributionMock).toHaveBeenCalledWith({
        gadSource: '1',
        utmSource: 'partner',
      });
      expect(markReportedMock).toHaveBeenCalledWith('install_attr_v1', '1');
    },
  );

  it('keeps direct campaign precedence and ignores a truncated encoded click ID', () => {
    const referrer = `${'gad_source=1&utm_source=direct&utm_source%3Dencoded%26utm_medium%3Dcpc%26gclid%3D'.padEnd(
      2047,
      'x',
    )}%2520`;

    expect(parseGooglePlayInstallReferrer(referrer)).toEqual({
      gadSource: '1',
      utmSource: 'direct',
      utmMedium: 'cpc',
    });
  });

  it('preserves the original invite and campaign truncation independently of ad IDs', () => {
    const atLimit = (tail: string) => 'x'.repeat(2048 - tail.length) + tail;
    expect(
      extractInviteCodeFromInstallReferrer(`${atLimit('&ref_code=ABC')}123`),
    ).toBe('ABC');
    expect(
      parseGooglePlayInstallReferrer(`${atLimit('&utm_source=abc')}def`),
    ).toEqual({ utmSource: 'abc' });
    expect(
      parseGooglePlayInstallReferrer(
        `${atLimit('&gclid=complete&utm_campaign=abc')}def`,
      ),
    ).toEqual({ gclid: 'complete', utmCampaign: 'abc' });
  });

  it('leaves the single-pass result intact without Google Ads tags', () => {
    expect(
      parseGooglePlayInstallReferrer(
        'utm_source=direct&utm_campaign%3Dencoded',
      ),
    ).toEqual({ utmSource: 'direct' });
  });

  it('combines encoded ad IDs with a direct source without promoting nested click IDs', () => {
    expect(
      parseGooglePlayInstallReferrer(
        'utm_source=direct&other=x%26gclid%3Dfake&gbraid%3Dreal',
      ),
    ).toEqual({ utmSource: 'direct', gbraid: 'real' });
  });

  it('does not mark attribution as reported when delivery fails', async () => {
    getInstallReferrerMock.mockResolvedValue(
      'utm_source=onekey.so&utm_medium=owned_web',
    );
    logAttributionMock.mockRejectedValueOnce(new Error('network failed'));

    await expect(reportGooglePlayInstallAttribution()).rejects.toThrow(
      'network failed',
    );

    expect(markReportedMock).not.toHaveBeenCalled();

    await reportGooglePlayInstallAttribution();

    expect(getInstallReferrerMock).toHaveBeenCalledTimes(2);
    expect(logAttributionMock).toHaveBeenCalledTimes(2);
    expect(markReportedMock).toHaveBeenCalledWith('install_attr_v1', '1');
  });

  it('does not report an empty raw referrer', async () => {
    getInstallReferrerMock.mockResolvedValue('');

    await reportGooglePlayInstallAttribution();

    expect(logAttributionMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it('does not report a non-empty referrer without supported fields', async () => {
    getInstallReferrerMock.mockResolvedValue('campaign_source=unsupported');

    await reportGooglePlayInstallAttribution();

    expect(logAttributionMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it('does not report attribution without a valid utm source', async () => {
    const rawReferrer =
      'utm_source=(not%20set)&utm_medium=(not%20set)&utm_campaign=download_page';
    getInstallReferrerMock.mockResolvedValue(rawReferrer);

    await reportGooglePlayInstallAttribution();

    expect(logAttributionMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it('marks an existing installation as handled without reading referrer', async () => {
    getInstallationTimeMock.mockResolvedValue(
      new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
    );

    await reportGooglePlayInstallAttribution();

    expect(getInstallReferrerMock).not.toHaveBeenCalled();
    expect(logAttributionMock).not.toHaveBeenCalled();
    expect(markReportedMock).toHaveBeenCalledWith('install_attr_v1', '1');
  });

  it('skips attribution already reported', async () => {
    getReportedMock.mockResolvedValue('1');

    await reportGooglePlayInstallAttribution();

    expect(getInstallationTimeMock).not.toHaveBeenCalled();
    expect(getInstallReferrerMock).not.toHaveBeenCalled();
    expect(logAttributionMock).not.toHaveBeenCalled();
  });
});

describe('extractInviteCodeFromInstallReferrer', () => {
  it('reads ref_code alongside utm params', () => {
    expect(
      extractInviteCodeFromInstallReferrer(
        'utm_source=referral&utm_medium=invite&utm_campaign=refer_a_friend&ref_code=ABC123',
      ),
    ).toBe('ABC123');
  });

  it('reads ref_code from a double-encoded referrer', () => {
    expect(
      extractInviteCodeFromInstallReferrer(
        'utm_source%3Dreferral%26ref_code%3DABC123',
      ),
    ).toBe('ABC123');
  });

  it('returns undefined for an organic install', () => {
    expect(
      extractInviteCodeFromInstallReferrer(
        'utm_source=google-play&utm_medium=organic',
      ),
    ).toBeUndefined();
  });

  it('returns undefined when Google Ads auto-tagging replaced the referrer', () => {
    expect(
      extractInviteCodeFromInstallReferrer(
        'gclid=EAIaIQobChMI&utm_source=google-ads',
      ),
    ).toBeUndefined();
  });

  it('rejects a malformed code rather than passing it through', () => {
    expect(
      extractInviteCodeFromInstallReferrer('ref_code=abc-123'),
    ).toBeUndefined();
    expect(
      extractInviteCodeFromInstallReferrer(`ref_code=${'a'.repeat(31)}`),
    ).toBeUndefined();
  });

  it('ignores a "not set" placeholder value', () => {
    expect(
      extractInviteCodeFromInstallReferrer('ref_code=not%20set'),
    ).toBeUndefined();
  });

  it('returns undefined for an empty referrer', () => {
    expect(extractInviteCodeFromInstallReferrer('')).toBeUndefined();
  });
});

describe('readGooglePlayInviteCodeAttribution', () => {
  beforeEach(() => {
    // A fresh install: Play reports the same first-install and last-update time.
    getLastUpdateTimeMock.mockImplementation(() => getInstallationTimeMock());
  });

  it('skips an existing install that reached this version through an update', async () => {
    const installedAt = new Date('2026-01-02T03:04:05.000Z');
    getInstallationTimeMock.mockResolvedValue(installedAt);
    getLastUpdateTimeMock.mockResolvedValue(
      new Date('2026-09-20T00:00:00.000Z'),
    );
    getInstallReferrerMock.mockClear();

    await expect(readGooglePlayInviteCodeAttribution()).resolves.toEqual({
      code: undefined,
      installedAt: installedAt.getTime(),
      hasReferrer: false,
      isExistingInstall: true,
    });
    expect(getInstallReferrerMock).not.toHaveBeenCalled();
  });

  it('records a fresh install before asking Play, even when Play then fails', async () => {
    // Inside the capture window: past it, a Play error settles as an empty
    // referrer instead of being thrown.
    getInstallationTimeMock.mockResolvedValue(new Date());
    getInstallReferrerMock.mockRejectedValueOnce(
      new Error('SERVICE_UNAVAILABLE'),
    );
    const onFreshInstall = jest.fn(async () => {});

    await expect(
      readGooglePlayInviteCodeAttribution(undefined, { onFreshInstall }),
    ).rejects.toThrow('SERVICE_UNAVAILABLE');
    expect(onFreshInstall).toHaveBeenCalledTimes(1);
    expect(onFreshInstall.mock.invocationCallOrder[0]).toBeLessThan(
      getInstallReferrerMock.mock.invocationCallOrder.at(-1) ?? 0,
    );
  });

  it('does not record an existing install as fresh', async () => {
    getInstallationTimeMock.mockResolvedValue(
      new Date('2026-01-02T03:04:05.000Z'),
    );
    getLastUpdateTimeMock.mockResolvedValue(
      new Date('2026-09-20T00:00:00.000Z'),
    );
    const onFreshInstall = jest.fn(async () => {});

    await readGooglePlayInviteCodeAttribution(undefined, { onFreshInstall });
    expect(onFreshInstall).not.toHaveBeenCalled();
  });

  it('treats an update as existing even when the clock went backwards', async () => {
    getInstallationTimeMock.mockResolvedValue(
      new Date('2026-09-20T00:00:00.000Z'),
    );
    getLastUpdateTimeMock.mockResolvedValue(
      new Date('2026-09-01T00:00:00.000Z'),
    );

    await expect(readGooglePlayInviteCodeAttribution()).resolves.toMatchObject({
      isExistingInstall: true,
    });
  });

  it('keeps a Play error pending inside the serving window', async () => {
    getInstallationTimeMock.mockResolvedValue(new Date());
    getInstallReferrerMock.mockRejectedValueOnce(
      new Error('ERR_APPLICATION_INSTALL_REFERRER_UNAVAILABLE'),
    );

    await expect(readGooglePlayInviteCodeAttribution()).rejects.toThrow(
      'ERR_APPLICATION_INSTALL_REFERRER_UNAVAILABLE',
    );
  });

  it('settles a Play error once the serving window has closed', async () => {
    const installedAt = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    getInstallationTimeMock.mockResolvedValue(installedAt);
    getInstallReferrerMock.mockRejectedValueOnce(
      new Error('ERR_APPLICATION_INSTALL_REFERRER_UNAVAILABLE'),
    );

    await expect(readGooglePlayInviteCodeAttribution()).resolves.toEqual({
      code: undefined,
      installedAt: installedAt.getTime(),
      hasReferrer: false,
      isExistingInstall: false,
    });
  });

  it('keeps retrying a fresh install left pending across a later app update', async () => {
    const installedAt = new Date('2026-09-01T00:00:00.000Z');
    getInstallationTimeMock.mockResolvedValue(installedAt);
    getLastUpdateTimeMock.mockResolvedValue(
      new Date('2026-09-20T00:00:00.000Z'),
    );
    getInstallReferrerMock.mockResolvedValue('ref_code=ABC123');

    await expect(
      readGooglePlayInviteCodeAttribution(undefined, {
        isKnownFreshInstall: true,
      }),
    ).resolves.toEqual({
      code: 'ABC123',
      installedAt: installedAt.getTime(),
      hasReferrer: true,
      isExistingInstall: false,
    });
  });

  it('returns the code and the install timestamp', async () => {
    const installedAt = new Date('2026-01-02T03:04:05.000Z');
    getInstallReferrerMock.mockResolvedValue(
      'utm_source=referral&ref_code=ABC123',
    );
    getInstallationTimeMock.mockResolvedValue(installedAt);

    await expect(readGooglePlayInviteCodeAttribution()).resolves.toEqual({
      code: 'ABC123',
      installedAt: installedAt.getTime(),
      hasReferrer: true,
      isExistingInstall: false,
    });
  });

  it('returns no code for an empty referrer but still reports install time', async () => {
    const installedAt = new Date('2026-01-02T03:04:05.000Z');
    getInstallReferrerMock.mockResolvedValue('');
    getInstallationTimeMock.mockResolvedValue(installedAt);

    await expect(readGooglePlayInviteCodeAttribution()).resolves.toEqual({
      code: undefined,
      installedAt: installedAt.getTime(),
      hasReferrer: false,
      isExistingInstall: false,
    });
  });

  it('is not gated by the analytics one-shot marker', async () => {
    getReportedMock.mockResolvedValue('1');
    getInstallReferrerMock.mockResolvedValue('ref_code=ABC123');
    getInstallationTimeMock.mockResolvedValue(new Date());

    await expect(readGooglePlayInviteCodeAttribution()).resolves.toMatchObject({
      code: 'ABC123',
    });
  });
});
