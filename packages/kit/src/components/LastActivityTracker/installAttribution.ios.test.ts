const mockReadPending = jest.fn();
const mockSavePending = jest.fn(async (_record?: unknown) => true);
const mockClearPending = jest.fn(async () => {});
const mockPost = jest.fn();
const mockGetClient = jest.fn(async () => ({ post: mockPost }));
const mockReportAttribution = jest.fn();
const mockLogAppleAdsAttribution = jest.fn();
const mockWhenInitialized = jest.fn(async () => {});
const mockReadInviteCode = jest.fn(async (): Promise<unknown> => null);
const mockReportAppleAdsInstallAttribution = jest.fn(
  async (): Promise<'retry' | undefined> => undefined,
);
const mockCaptureInstallInviteCode = jest.fn(
  async (_params: {
    source: string;
    read: () => Promise<unknown>;
  }): Promise<void> => {},
);

jest.mock('react-native', () => ({
  NativeModules: {
    AppClipAttribution: {
      clearPending: mockClearPending,
      clearPendingHandoff: mockClearPending,
      readInviteCode: mockReadInviteCode,
      readPending: mockReadPending,
      savePending: mockSavePending,
    },
  },
}));

jest.mock('@onekeyhq/shared/src/appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: mockGetClient,
  },
}));

jest.mock('@onekeyhq/shared/src/analytics', () => ({
  analytics: {
    whenInitialized: mockWhenInitialized,
  },
}));

jest.mock('@onekeyhq/shared/src/config/endpointsMap', () => ({
  getEndpointByServiceName: jest.fn(async () => 'https://utility.onekeycn.com'),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      install: {
        appleAdsAttribution: mockLogAppleAdsAttribution,
        reportAppClipInstallAttribution: mockReportAttribution,
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isE2E: false,
    isNativeIOSStore: true,
    isNativeMainThread: true,
  },
}));

jest.mock('@onekeyhq/shared/src/modules/InstallAttribution/appleAds', () => ({
  reportAppleAdsInstallAttribution: mockReportAppleAdsInstallAttribution,
}));

jest.mock('./installInviteCodeCapture', () => ({
  captureInstallInviteCode: mockCaptureInstallInviteCode,
}));

const {
  parseAppClipInviteCodeRecord,
  reportInstallAttribution,
  retryAppleAdsInstallAttribution,
} = jest.requireActual<typeof import('./installAttribution.ios')>(
  './installAttribution.ios',
);

const pendingRecord = {
  clickId: '0123456789ABCDEFGHIJKL',
  experience: 'market',
  lastAction: 'install_cta',
  openedAt: 1_757_318_400,
  route: '/clip/market',
  schemaVersion: 1,
  selectedAddress: '',
  selectedIsNative: true,
  selectedNetwork: 'btc--0',
  selectedSymbol: 'BTC',
};

describe('reportInstallAttribution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReadPending.mockResolvedValue(pendingRecord);
    mockSavePending.mockResolvedValue(true);
  });

  it('reports a first claim and clears the shared record', async () => {
    mockPost.mockResolvedValue({
      data: {
        data: {
          alreadyClaimed: false,
          attribution: { utmSource: 'app-clip' },
          found: true,
        },
      },
    });

    await reportInstallAttribution();

    expect(mockReportAttribution).toHaveBeenCalledWith(
      expect.objectContaining({
        clickId: pendingRecord.clickId,
        selectedAddress: '',
        selectedIsNative: true,
        utmSource: 'app-clip',
      }),
    );
    expect(mockSavePending).toHaveBeenCalledWith(
      expect.objectContaining({
        clickId: pendingRecord.clickId,
        utmSource: 'app-clip',
      }),
    );
    expect(mockSavePending.mock.invocationCallOrder[0]).toBeLessThan(
      mockReportAttribution.mock.invocationCallOrder[0],
    );
    expect(mockClearPending).toHaveBeenCalledWith(
      pendingRecord.clickId,
      pendingRecord.openedAt,
    );
  });

  it('reports the pending record for a repeated claim before clearing it', async () => {
    mockPost.mockResolvedValue({
      data: {
        data: {
          alreadyClaimed: true,
          found: true,
        },
      },
    });

    await reportInstallAttribution();

    expect(mockReportAttribution).toHaveBeenCalledWith(
      expect.objectContaining({
        clickId: pendingRecord.clickId,
        lastAction: pendingRecord.lastAction,
      }),
    );
    expect(mockClearPending).toHaveBeenCalledWith(
      pendingRecord.clickId,
      pendingRecord.openedAt,
    );
  });

  it('clears a terminal missing claim', async () => {
    mockPost.mockResolvedValue({
      data: {
        data: {
          found: false,
        },
      },
    });

    await reportInstallAttribution();

    expect(mockReportAttribution).not.toHaveBeenCalled();
    expect(mockClearPending).toHaveBeenCalledWith(
      pendingRecord.clickId,
      pendingRecord.openedAt,
    );
  });

  it('waits for analytics initialization before claiming', async () => {
    let resolveAnalytics: (() => void) | undefined;
    mockWhenInitialized.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveAnalytics = resolve;
        }),
    );
    mockPost.mockResolvedValue({
      data: {
        data: {
          found: false,
        },
      },
    });

    const report = reportInstallAttribution();
    await Promise.resolve();
    expect(mockGetClient).not.toHaveBeenCalled();

    resolveAnalytics?.();
    await report;
    expect(mockGetClient).toHaveBeenCalledTimes(1);
  });

  it('keeps the final local interaction over the server snapshot', async () => {
    mockPost.mockResolvedValue({
      data: {
        data: {
          appClip: {
            lastAction: 'viewed',
            selectedSymbol: 'ETH',
          },
          found: true,
          shortLink: {
            path: '/clip/market',
            version: 1,
          },
        },
      },
    });

    await reportInstallAttribution();

    expect(mockReportAttribution).toHaveBeenCalledWith(
      expect.objectContaining({
        lastAction: pendingRecord.lastAction,
        selectedSymbol: pendingRecord.selectedSymbol,
        shortLinkPath: '/clip/market',
        shortLinkVersion: 1,
      }),
    );
  });

  it('keeps the server UTM snapshot over the invocation URL fallback', async () => {
    mockReadPending.mockResolvedValue({
      ...pendingRecord,
      utmCampaign: 'url-campaign',
      utmSource: 'url-source',
    });
    mockPost.mockResolvedValue({
      data: {
        data: {
          attribution: {
            utmCampaign: 'server-campaign',
            utmSource: 'server-source',
          },
          found: true,
        },
      },
    });

    await reportInstallAttribution();

    expect(mockReportAttribution).toHaveBeenCalledWith(
      expect.objectContaining({
        utmCampaign: 'server-campaign',
        utmSource: 'server-source',
      }),
    );
  });

  it('clears stale server selection when the final local CTA has no asset', async () => {
    mockReadPending.mockResolvedValue({
      clickId: pendingRecord.clickId,
      experience: 'market',
      lastAction: 'install_cta',
      route: '/clip/market',
      schemaVersion: 1,
    });
    mockPost.mockResolvedValue({
      data: {
        data: {
          appClip: {
            selectedAddress: '0xserver',
            selectedIsNative: false,
            selectedNetwork: 'evm--1',
            selectedSymbol: 'ETH',
          },
          found: true,
        },
      },
    });

    await reportInstallAttribution();

    const reported = mockReportAttribution.mock.calls[0][0];
    expect(reported).not.toHaveProperty('selectedAddress');
    expect(reported).not.toHaveProperty('selectedIsNative');
    expect(reported).not.toHaveProperty('selectedNetwork');
    expect(reported).not.toHaveProperty('selectedSymbol');
  });

  it('retries analytics with the persisted first-claim snapshot', async () => {
    let persistedRecord: unknown;
    mockSavePending.mockImplementation(async (record) => {
      persistedRecord = record;
      return true;
    });
    mockPost
      .mockResolvedValueOnce({
        data: {
          data: {
            appClip: {
              firstOpenedAt: '2026-09-08T08:00:00.000Z',
            },
            attribution: {
              utmSource: 'server-source',
            },
            found: true,
            shortLink: {
              path: '/campaign/app-clip',
              version: 2,
            },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: {
            alreadyClaimed: true,
            found: true,
          },
        },
      });
    mockReportAttribution.mockRejectedValueOnce(
      new Error('analytics unavailable'),
    );

    await expect(reportInstallAttribution()).rejects.toThrow(
      'analytics unavailable',
    );
    expect(mockClearPending).not.toHaveBeenCalled();

    mockReadPending.mockImplementationOnce(async () => persistedRecord);
    await reportInstallAttribution();

    expect(mockReportAttribution).toHaveBeenLastCalledWith(
      expect.objectContaining({
        firstOpenedAt: '2026-09-08T08:00:00.000Z',
        shortLinkPath: '/campaign/app-clip',
        shortLinkVersion: 2,
        utmSource: 'server-source',
      }),
    );
    expect(mockClearPending).toHaveBeenCalledTimes(1);
  });

  it('does not report again when cleanup retries after analytics succeeds', async () => {
    mockPost.mockResolvedValue({
      data: {
        data: {
          found: true,
        },
      },
    });
    mockClearPending.mockRejectedValueOnce(new Error('cleanup failed'));

    await expect(reportInstallAttribution()).rejects.toThrow('cleanup failed');

    expect(mockReportAttribution).toHaveBeenCalledTimes(1);
    expect(mockSavePending).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clickId: pendingRecord.clickId,
        reportCompleted: true,
      }),
    );

    mockReadPending.mockResolvedValueOnce({
      ...pendingRecord,
      reportCompleted: true,
    });
    await reportInstallAttribution();

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockReportAttribution).toHaveBeenCalledTimes(1);
    expect(mockClearPending).toHaveBeenCalledTimes(2);
  });

  it('keeps the pending record when the first-claim snapshot cannot persist', async () => {
    mockPost.mockResolvedValue({
      data: {
        data: {
          found: true,
        },
      },
    });
    mockSavePending.mockResolvedValueOnce(false);

    await expect(reportInstallAttribution()).rejects.toThrow(
      'Failed to persist App Clip attribution snapshot.',
    );

    expect(mockReportAttribution).not.toHaveBeenCalled();
    expect(mockClearPending).not.toHaveBeenCalled();
  });

  it('keeps the pending record when report completion cannot persist', async () => {
    mockPost.mockResolvedValue({
      data: {
        data: {
          found: true,
        },
      },
    });
    mockSavePending.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(reportInstallAttribution()).rejects.toThrow(
      'Failed to persist App Clip attribution report completion.',
    );

    expect(mockReportAttribution).toHaveBeenCalledTimes(1);
    expect(mockSavePending).toHaveBeenCalledTimes(2);
    expect(mockClearPending).not.toHaveBeenCalled();
  });

  it('processes a new handoff queued while another report is in flight', async () => {
    const nextPendingRecord = {
      ...pendingRecord,
      clickId: 'ABCDEFGHIJKL0123456789',
      openedAt: pendingRecord.openedAt + 60,
    };
    let resolveFirstClaim: ((value: unknown) => void) | undefined;
    let markFirstClaimStarted: (() => void) | undefined;
    const firstClaimStarted = new Promise<void>((resolve) => {
      markFirstClaimStarted = resolve;
    });
    mockReadPending
      .mockResolvedValueOnce(pendingRecord)
      .mockResolvedValueOnce(nextPendingRecord);
    mockPost
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstClaim = resolve;
            markFirstClaimStarted?.();
          }),
      )
      .mockResolvedValueOnce({
        data: {
          data: {
            found: true,
          },
        },
      });

    const first = reportInstallAttribution();
    await firstClaimStarted;
    const second = reportInstallAttribution();
    expect(first).toBe(second);

    resolveFirstClaim?.({
      data: {
        data: {
          found: true,
        },
      },
    });
    await Promise.all([first, second]);

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockReportAttribution).toHaveBeenCalledTimes(2);
    expect(mockClearPending).toHaveBeenNthCalledWith(
      1,
      pendingRecord.clickId,
      pendingRecord.openedAt,
    );
    expect(mockClearPending).toHaveBeenNthCalledWith(
      2,
      nextPendingRecord.clickId,
      nextPendingRecord.openedAt,
    );
  });

  it('does not overwrite a newer handoff sharing the same click ID', async () => {
    const nextPendingRecord = {
      ...pendingRecord,
      lastAction: 'market_select',
      openedAt: pendingRecord.openedAt + 60,
      selectedSymbol: 'ETH',
    };
    let resolveFirstClaim: ((value: unknown) => void) | undefined;
    let markFirstClaimStarted: (() => void) | undefined;
    const firstClaimStarted = new Promise<void>((resolve) => {
      markFirstClaimStarted = resolve;
    });
    mockReadPending
      .mockResolvedValueOnce(pendingRecord)
      .mockResolvedValueOnce(nextPendingRecord)
      .mockResolvedValueOnce(nextPendingRecord);
    mockPost
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstClaim = resolve;
            markFirstClaimStarted?.();
          }),
      )
      .mockResolvedValueOnce({
        data: {
          data: {
            found: true,
          },
        },
      });
    mockSavePending.mockImplementation(
      async (record) =>
        (record as { openedAt?: number })?.openedAt ===
        nextPendingRecord.openedAt,
    );

    const first = reportInstallAttribution();
    await firstClaimStarted;
    const second = reportInstallAttribution();

    resolveFirstClaim?.({
      data: {
        data: {
          found: true,
        },
      },
    });
    await Promise.all([first, second]);

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockReportAttribution).toHaveBeenCalledTimes(1);
    expect(mockReportAttribution).toHaveBeenCalledWith(
      expect.objectContaining({
        clickId: nextPendingRecord.clickId,
        selectedSymbol: nextPendingRecord.selectedSymbol,
      }),
    );
    expect(mockClearPending).toHaveBeenCalledTimes(1);
    expect(mockClearPending).toHaveBeenCalledWith(
      nextPendingRecord.clickId,
      nextPendingRecord.openedAt,
    );
  });

  it('deduplicates concurrent attribution consumption', async () => {
    mockReadPending.mockResolvedValue(null);

    const first = reportInstallAttribution();
    const second = reportInstallAttribution();
    expect(first).toBe(second);

    await Promise.all([first, second]);
    expect(mockReadPending).toHaveBeenCalledTimes(2);
  });
});

describe('App Clip invite code capture', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReadPending.mockResolvedValue(null);
  });

  it('captures the App Clip invite code with the iOS source', async () => {
    mockReadInviteCode.mockResolvedValue({
      capturedAt: 1_757_318_400_000,
      code: 'ABC123',
      schemaVersion: 1,
    });

    await reportInstallAttribution();

    expect(mockCaptureInstallInviteCode).toHaveBeenCalledTimes(1);
    const [{ source, read }] = mockCaptureInstallInviteCode.mock.calls[0];
    expect(source).toBe('iosAppClip');
    await expect(read()).resolves.toEqual({
      attributedAt: 1_757_318_400_000,
      code: 'ABC123',
      hasReferrer: true,
    });
  });

  it('shares an in-flight capture across concurrent startup and deeplink calls', async () => {
    let finishCapture: (() => void) | undefined;
    mockCaptureInstallInviteCode.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishCapture = resolve;
        }),
    );

    const first = reportInstallAttribution();
    const second = reportInstallAttribution();
    await Promise.all([first, second]);

    expect(mockCaptureInstallInviteCode).toHaveBeenCalledTimes(1);
    finishCapture?.();
    await Promise.resolve();
    await Promise.resolve();
  });

  it('settles a missing handoff silently, like an Android upgrade', () => {
    expect(parseAppClipInviteCodeRecord(null)).toEqual(
      expect.objectContaining({ code: undefined, isExistingInstall: true }),
    );
  });

  it('keeps a present handoff eligible for the capture event', () => {
    expect(
      parseAppClipInviteCodeRecord({
        capturedAt: 1,
        code: 'ABC123',
        schemaVersion: 1,
      }).isExistingInstall,
    ).toBeUndefined();
  });

  it('drops codes the bind form would reject', () => {
    expect(
      parseAppClipInviteCodeRecord({
        capturedAt: 1,
        code: 'not-valid!',
        schemaVersion: 1,
      }).code,
    ).toBeUndefined();
    expect(
      parseAppClipInviteCodeRecord({
        capturedAt: 1,
        code: 'ABC123',
        schemaVersion: 2,
      }).code,
    ).toBeUndefined();
  });
});

describe('Apple Ads install attribution runtime guard', () => {
  const platformEnv = jest.requireMock<{
    default: {
      isE2E: boolean;
      isNativeIOSStore: boolean;
      isNativeMainThread: boolean;
    };
  }>('@onekeyhq/shared/src/platformEnv').default;

  beforeEach(() => {
    jest.clearAllMocks();
    mockReadPending.mockResolvedValue(null);
    Object.assign(platformEnv, {
      isE2E: false,
      isNativeIOSStore: true,
      isNativeMainThread: true,
    });
  });

  it('reports Apple Ads attribution from the iOS App Store main runtime', async () => {
    await reportInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );

    expect(mockReportAppleAdsInstallAttribution).toHaveBeenCalledWith(
      'https://utility.onekey.so',
      'installation-123',
    );
  });

  it('retries Apple Ads after a failed launch and shares concurrent retries', async () => {
    const endpoint = 'https://utility.onekey.so';
    const installationId = 'installation-123';
    mockReportAppleAdsInstallAttribution.mockRejectedValueOnce(
      new Error('offline'),
    );

    await expect(
      reportInstallAttribution(endpoint, installationId),
    ).rejects.toThrow('offline');
    await Promise.all([
      retryAppleAdsInstallAttribution(endpoint, installationId),
      retryAppleAdsInstallAttribution(endpoint, installationId),
    ]);

    expect(mockReportAppleAdsInstallAttribution).toHaveBeenCalledTimes(2);
    expect(mockReadPending).toHaveBeenCalledTimes(1);
  });

  it.each([
    { outcome: 'success', shouldReject: false, expectedAttempts: 1 },
    { outcome: 'failure', shouldReject: true, expectedAttempts: 2 },
    { outcome: 'unknown installer', shouldReject: false, expectedAttempts: 2 },
  ])(
    'handles a startup $outcome with foreground calls already waiting',
    async ({ outcome, shouldReject, expectedAttempts }) => {
      const endpoint = 'https://utility.onekey.so';
      const installationId = 'installation-123';
      let settleStartup: (() => void) | undefined;
      mockReportAppleAdsInstallAttribution.mockReturnValueOnce(
        new Promise<'retry' | undefined>((resolve, reject) => {
          settleStartup = shouldReject
            ? () => reject(new Error('startup timed out'))
            : () =>
                resolve(outcome === 'unknown installer' ? 'retry' : undefined);
        }),
      );

      const startup = reportInstallAttribution(endpoint, installationId);
      const firstForeground = retryAppleAdsInstallAttribution(
        endpoint,
        installationId,
      );
      const secondForeground = retryAppleAdsInstallAttribution(
        endpoint,
        installationId,
      );

      expect(mockReportAppleAdsInstallAttribution).toHaveBeenCalledTimes(1);
      settleStartup?.();
      if (shouldReject) {
        await expect(startup).rejects.toThrow('startup timed out');
      } else {
        await expect(startup).resolves.toBeUndefined();
      }
      await Promise.all([firstForeground, secondForeground]);

      expect(mockReportAppleAdsInstallAttribution).toHaveBeenCalledTimes(
        expectedAttempts,
      );
      expect(mockReadPending).toHaveBeenCalledTimes(1);
    },
  );

  it('drains a queued App Clip handoff when the Apple Ads request rejects', async () => {
    mockReportAppleAdsInstallAttribution.mockRejectedValueOnce(
      new Error('Apple Ads unavailable'),
    );
    mockReadPending
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(pendingRecord);
    mockPost.mockResolvedValueOnce({ data: { data: { found: true } } });

    const startup = reportInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );
    const appClip = reportInstallAttribution();
    await expect(startup).rejects.toThrow('Apple Ads unavailable');
    await appClip;

    expect(mockReadPending).toHaveBeenCalledTimes(2);
    expect(mockReportAttribution).toHaveBeenCalledTimes(1);
  });

  it.each([
    { isNativeIOSStore: false },
    { isNativeMainThread: false },
    { isE2E: true },
  ])('skips an unsupported runtime: %o', async (environment) => {
    Object.assign(platformEnv, environment);

    await reportInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );

    expect(mockReportAppleAdsInstallAttribution).not.toHaveBeenCalled();
  });
});
