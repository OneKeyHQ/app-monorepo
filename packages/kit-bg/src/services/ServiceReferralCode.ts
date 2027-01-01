import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import type { IBackgroundMethodWithDevOnlyPassword } from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  backgroundClass,
  backgroundMethod,
  backgroundMethodForDev,
  checkDevOnlyPassword,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  FIRST_BTC_TAPROOT_ADDRESS_PATH,
  FIRST_EVM_ADDRESS_PATH,
  IMPL_EVM,
} from '@onekeyhq/shared/src/engine/engineConsts';
import {
  OneKeyErrorPrimeLoginExceedDeviceLimit,
  OneKeyErrorPrimeLoginInvalidToken,
  OneKeyErrorPrimeUserBanned,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { getVendorProfile } from '@onekeyhq/shared/src/hardware/config/vendorProfile';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getReferralBindMessageMismatch } from '@onekeyhq/shared/src/referralCode/bindMessageUtils';
import { resolveWalletCreatedAtForCreationRecord } from '@onekeyhq/shared/src/referralCode/creationRecordUtils';
import type { EInviteCodeAttributionSource } from '@onekeyhq/shared/src/referralCode/installReferrerUtils';
import {
  INSTALL_REFERRER_TTL_DAYS,
  isInstallReferrerCaptureFinal,
  isInstallReferrerExpired,
  isValidInviteCode,
} from '@onekeyhq/shared/src/referralCode/installReferrerUtils';
import type {
  IPrizeClaimRecord,
  IPrizeClaimSubmitData,
  IPrizeClaimSubmitParams,
  IRedemptionCodeResolveData,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';
import {
  isPerpsRecallConfirmResult,
  isPerpsRecallProgress,
} from '@onekeyhq/shared/src/referralCode/recall';
import type {
  IPerpsRecallConfirmRejectReason,
  IPerpsRecallConfirmResult,
  IPerpsRecallProgress,
} from '@onekeyhq/shared/src/referralCode/recall';
import { EBtcRewardErrorCode } from '@onekeyhq/shared/src/referralCode/type';
import type {
  EExportTimeRange,
  IBatchCheckWalletItem,
  IBatchCheckWalletV2Response,
  IBtcRewardCommitData,
  IBtcRewardCommitParams,
  IBtcRewardError,
  IBtcRewardHistoryParams,
  IBtcRewardHistoryResponse,
  IBtcRewardRecoverData,
  IBtcRewardRecoverParams,
  IBtcRewardResult,
  IBtcRewardVerifyCodeData,
  IBtcRewardVerifyCodeParams,
  IBtcRewardVerifyVoucherData,
  IBtcRewardVerifyVoucherParams,
  ICheckWalletBindStatusResponse,
  IEarnPositionsResponse,
  IEarnRewardResponse,
  IEarnWalletHistory,
  IEditInviteCodeParams,
  IEditInviteCodeResponse,
  IExportInviteDataParams,
  IHardwareCumulativeRewards,
  IHardwareRecordItem,
  IHardwareRecordsResponse,
  IHardwareSalesRecord,
  IInviteCodeItem,
  IInviteCodeListResponse,
  IInviteCodeLookupResult,
  IInviteCodeProfile,
  IInviteCodeValidity,
  IInviteHistory,
  IInviteLevelDetail,
  IInvitePaidHistory,
  IInvitePostConfig,
  IInviteRewardScope,
  IInviteRewardScopesResponse,
  IInviteSummary,
  IInviteeRewardsModuleResult,
  IInviteeRewardsOverview,
  IPerpsCumulativeRewardsParams,
  IPerpsCumulativeRewardsResponse,
  IPerpsInviteeRewardsResponse,
  IPerpsInvitesParams,
  IPerpsInvitesResponse,
  IPerpsRecordsResponse,
  IRedemptionCodeRedeemParams,
  IRedemptionCodeRedeemResponse,
  IRedemptionRecordsResponse,
  ISwapCumulativeRewardsParams,
  ISwapCumulativeRewardsResponse,
  ISwapInviteeRewardsParams,
  ISwapInviteeRewardsResponse,
  ISwapInvitesParams,
  ISwapInvitesResponse,
  ISwapRecordsParams,
  ISwapRecordsResponse,
  IUpdateInviteCodeNoteResponse,
  IValidateInviteCodeResponse,
  IWalletCreationRecordItem,
  IWalletDevUnbindParams,
  IWalletDevUnbindResponse,
} from '@onekeyhq/shared/src/referralCode/type';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenUtils';
import { ensureHttpsPrefix } from '@onekeyhq/shared/src/utils/uriUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IHyperLiquidSignatureRSV } from '@onekeyhq/shared/types/hyperliquid/webview';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';

import { perpsRecallProgressAtom } from '../states/jotai/atoms/perps';
import { primePersistAtom } from '../states/jotai/atoms/prime';
import { settingsPersistAtom } from '../states/jotai/atoms/settings';

import ServiceBase from './ServiceBase';

import type { IWalletReferralCode } from '../dbs/simple/entity/SimpleDbEntityReferralCode';

// The invite dialog waits for these before showing who invited the user, so
// keep the wait short; past it the dialog falls back to the code alone.
const INVITE_CODE_LOOKUP_TIMEOUT_MS = 3000;

type ISwapInvitesRequestParams = ISwapInvitesParams & {
  disableAutoToast?: boolean;
};

type ISwapRecordsRequestParams = ISwapRecordsParams & {
  disableAutoToast?: boolean;
};

// Background best-effort referral endpoints share this options bag: in
// production we don't want unhealthy backends to surface scary error toasts
// to users; in dev/test we keep the toast so issues are visible during QA.
// `as any` because `autoHandleError` is read from the axios config by
// OneKey's interceptor but isn't on axios's own AxiosRequestConfig type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SILENT_IN_PROD = { autoHandleError: !platformEnv.isProduction } as any;

// Rejections that change or terminate device participation eligibility and
// should bypass the 1-minute progress cache immediately.
const REFRESH_PROGRESS_ON_CONFIRM_REJECT_REASONS =
  new Set<IPerpsRecallConfirmRejectReason>([
    'activity_not_found',
    'activity_ended',
    'activity_finalized',
    'app_version_too_low',
    'participant_not_found',
    'pre_start_traded',
    'traded_unjoined_24h',
    'activity_ended_unjoined',
    'join_window_expired',
    'participant_hidden',
    'already_joined_other_account',
    'master_settled',
  ]);

@backgroundClass()
class ServiceReferralCode extends ServiceBase {
  private perpsRecallRequestId = 0;

  @backgroundMethod()
  async fetchPerpsRecallProgress(options?: {
    force?: boolean;
  }): Promise<IPerpsRecallProgress | null> {
    const requestId = (this.perpsRecallRequestId += 1);
    const { instanceId: rawInstanceId } = await settingsPersistAtom.get();
    const instanceId = rawInstanceId.trim().toLowerCase();
    const locale = (
      await this.backgroundApi.serviceSetting.getCurrentLocale()
    ).toLowerCase();
    const { endpoint } = await this.getClientEndpointInfo(
      EServiceEndpointEnum.Rebate,
    );
    const scope = { instanceId, endpoint, locale };
    // Scope resolution can finish after a newer request has selected its scope.
    await perpsRecallProgressAtom.set((previous) =>
      requestId !== this.perpsRecallRequestId ||
      (previous.instanceId === instanceId &&
        previous.endpoint === endpoint &&
        previous.locale === locale)
        ? previous
        : { ...scope, progress: null },
    );
    if (options?.force) {
      (this.fetchPerpsRecallProgressMemo as { clear?: () => void }).clear?.();
    }
    const progress = /^[a-z0-9][a-z0-9_-]{0,63}$/.test(instanceId)
      ? await this.fetchPerpsRecallProgressMemo(instanceId, endpoint, locale)
      : null;
    const { endpoint: currentEndpoint } = await this.getClientEndpointInfo(
      EServiceEndpointEnum.Rebate,
    );
    if (endpoint !== currentEndpoint) return null;
    await perpsRecallProgressAtom.set((previous) =>
      requestId === this.perpsRecallRequestId &&
      previous.instanceId === instanceId &&
      previous.endpoint === endpoint &&
      previous.locale === locale
        ? { ...scope, progress }
        : previous,
    );
    return progress;
  }

  @backgroundMethod()
  async confirmPerpsRecall(params?: {
    activityId?: string;
  }): Promise<IPerpsRecallConfirmResult> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const body = params?.activityId ? { activityId: params.activityId } : {};
    let result: IPerpsRecallConfirmResult;
    try {
      const response = await client.post<{
        code: number;
        data?: unknown;
      }>('/rebate/v1/recall/confirm', body);
      if (
        response.status !== 200 ||
        response.data?.code !== 0 ||
        !isPerpsRecallConfirmResult(response.data.data)
      ) {
        return {
          ok: false,
          outcome: 'rejected',
          reason: 'transient_error',
        };
      }
      result = response.data.data;
    } catch (error) {
      if (
        error instanceof OneKeyErrorPrimeLoginInvalidToken ||
        error instanceof OneKeyErrorPrimeUserBanned ||
        error instanceof OneKeyErrorPrimeLoginExceedDeviceLimit
      ) {
        throw error;
      }
      return {
        ok: false,
        outcome: 'rejected',
        reason: 'transient_error',
      };
    }

    if (
      result.ok ||
      REFRESH_PROGRESS_ON_CONFIRM_REJECT_REASONS.has(result.reason)
    ) {
      await this.fetchPerpsRecallProgress({ force: true }).catch(() => null);
    }
    return result;
  }

  private fetchPerpsRecallProgressMemo = memoizee(
    async (
      instanceId: string,
      endpoint: string,
      locale: string,
    ): Promise<IPerpsRecallProgress | null> => {
      try {
        // Use the endpoint captured with this snapshot, including after a dev endpoint switch.
        const client = await appApiClient.getBasicClient({
          name: EServiceEndpointEnum.Rebate,
          endpoint,
          autoHandleError: false,
        });
        const response = await client.get<{ code: number; data?: unknown }>(
          '/rebate/v1/recall/progress',
          {
            params: { instanceId },
            headers: { 'x-onekey-request-locale': locale },
          },
        );
        if (response.status !== 200 || response.data?.code !== 0) return null;
        return isPerpsRecallProgress(response.data.data)
          ? response.data.data
          : null;
      } catch {
        // Cache failures briefly too, so multiple activity entry points cannot
        // repeatedly retry a promotion endpoint while the user is trading.
        return null;
      }
    },
    {
      promise: true,
      primitive: true,
      maxAge: timerUtils.getTimeDurationMs({ minute: 1 }),
      max: 2,
    },
  );

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  @backgroundMethod()
  async getSummaryInfo() {
    const { onekeyUserId } = await primePersistAtom.get();
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const summary = await client.get<{
      data: IInviteSummary;
    }>('/rebate/v1/invite/summary');
    if (summary.data.data.inviteCode && onekeyUserId) {
      await this.backgroundApi.serviceReferralCode.updateMyReferralCode(
        summary.data.data.inviteCode,
        onekeyUserId,
      );
    }
    return {
      ...summary.data.data,
      inviteUrl: ensureHttpsPrefix(summary.data.data.inviteUrl),
    };
  }

  // Unauthenticated, so invitees without a OneKey ID login see it too.
  @backgroundMethod()
  async getInviteRewardScopes(): Promise<IInviteRewardScope[]> {
    try {
      const locale = await this.backgroundApi.serviceSetting.getCurrentLocale();
      const { endpoint } = await this.getClientEndpointInfo(
        EServiceEndpointEnum.Rebate,
      );
      const scopes = await this._getInviteRewardScopesMemo(
        locale.toLowerCase(),
        endpoint,
      );
      const { endpoint: currentEndpoint } = await this.getClientEndpointInfo(
        EServiceEndpointEnum.Rebate,
      );
      if (endpoint !== currentEndpoint)
        throw new OneKeyLocalError(
          'Rebate endpoint changed during reward scopes request',
        );
      return scopes;
    } catch (error) {
      // Optional hint copy: callers hide it on failure, so never toast.
      errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  // Both tabs share localized copy, while failed requests are not cached.
  private _getInviteRewardScopesMemo = memoizee(
    async (locale: string, endpoint: string): Promise<IInviteRewardScope[]> => {
      const client = await this.getClient(EServiceEndpointEnum.Rebate);
      const clientEndpoint =
        client.defaults?.headers?.['X-OneKey-Dev-Proxy'] ??
        client.defaults?.baseURL;
      if (clientEndpoint && clientEndpoint !== endpoint)
        throw new OneKeyLocalError(
          'Rebate endpoint changed during reward scopes request',
        );
      const response = await client.get<{
        data: IInviteRewardScopesResponse;
      }>('/rebate/v1/invite/reward-scopes');
      // Interceptors choose the request locale. Reject if the app locale
      // differs from the cache key when the response arrives.
      const currentLocale =
        await this.backgroundApi.serviceSetting.getCurrentLocale();
      if (currentLocale.toLowerCase() !== locale) {
        throw new OneKeyLocalError(
          'Locale changed during reward scopes request',
        );
      }
      return response.data.data?.rewardScopes ?? [];
    },
    { promise: true, maxAge: timerUtils.getTimeDurationMs({ minute: 5 }) },
  );

  @backgroundMethod()
  async getLevelDetail() {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.get<{
      data: IInviteLevelDetail;
    }>('/rebate/v1/invite/level-detail');
    return response.data.data;
  }

  @backgroundMethod()
  async createInviteCode() {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.post<{
      data: IInviteCodeItem;
    }>('/rebate/v1/invite-codes');
    return response.data.data;
  }

  @backgroundMethod()
  async getInviteCodeList() {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.get<{
      data: IInviteCodeListResponse;
    }>('/rebate/v1/invite-codes');
    return response.data.data;
  }

  @backgroundMethod()
  async updateInviteCodeNote(params: { code: string; note: string }) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.put<{
      data: IUpdateInviteCodeNoteResponse;
    }>('/rebate/v1/invite-codes/note', params);
    return response.data.data;
  }

  @backgroundMethod()
  async editInviteCode(params: IEditInviteCodeParams) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const { originalCode, ...body } = params;
    const response = await client.put<{
      data: IEditInviteCodeResponse;
    }>(
      `/rebate/v1/invite-codes/edit/${encodeURIComponent(originalCode)}`,
      body,
    );
    return response.data.data;
  }

  @backgroundMethod()
  async exportInviteData(params: IExportInviteDataParams) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const queryParams: {
      subject: string;
      timeRange?: string;
      inviteCode?: string;
      tab?: string;
      startTime?: number;
      endTime?: number;
    } = {
      subject: params.subject,
    };
    // Only pass timeRange when not using custom date range
    if (params.startTime !== undefined && params.endTime !== undefined) {
      queryParams.startTime = params.startTime;
      queryParams.endTime = params.endTime;
    } else {
      queryParams.timeRange = params.timeRange;
    }
    if (params.inviteCode) {
      queryParams.inviteCode = params.inviteCode;
    }
    if (params.tab) {
      queryParams.tab = params.tab;
    }
    // API returns CSV string directly, not JSON
    const response = await client.get<string>('/rebate/v1/invite/export', {
      params: queryParams,
      responseType: 'text',
      autoHandleError: false, // Skip JSON error checking for CSV response
    } as any);

    // Parse filename from Content-Disposition header
    const contentDisposition = response.headers['content-disposition'] as
      | string
      | undefined;
    let filename: string | undefined;
    if (contentDisposition) {
      const match = contentDisposition.match(/filename="?([^";\n]+)"?/);
      if (match) {
        filename = match[1];
      }
    }

    return {
      data: response.data,
      filename,
    };
  }

  @backgroundMethod()
  async getInvitePaidList() {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.get<{
      data: IInvitePaidHistory;
    }>('/rebate/v1/invite/paid');
    return response.data.data;
  }

  @backgroundMethod()
  async bindAddress(params: {
    networkId: string;
    address: string;
    emailOTP: string;
    uuid: string;
  }) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    return client.post('/rebate/v1/address', params);
  }

  @backgroundMethod()
  async getHardwareSalesRewardHistory(cursor?: string) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      subject: string;
      limit: number;
      cursor?: string;
    } = {
      subject: 'HardwareSales',
      limit: 100,
    };
    if (cursor) {
      params.cursor = cursor;
    }
    const response = await client.get<{
      data: IInviteHistory;
    }>('/rebate/v1/invite/history', { params });
    return response.data.data;
  }

  @backgroundMethod()
  async getEarnWalletHistory(cursor?: string) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      subject: string;
      limit: number;
      cursor?: string;
    } = {
      subject: 'Earn',
      limit: 100,
    };
    if (cursor) {
      params.cursor = cursor;
    }
    const response = await client.get<{
      data: IEarnWalletHistory;
    }>('/rebate/v1/wallet/invite-history', { params });
    return response.data.data;
  }

  @backgroundMethod()
  async getEarnRewardHistory(cursor?: string) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      subject: string;
      limit: number;
      cursor?: string;
    } = {
      subject: 'Earn',
      limit: 100,
    };
    if (cursor) {
      params.cursor = cursor;
    }
    const response = await client.get<{
      data: IInviteHistory;
    }>('/rebate/v1/invite/history', { params });
    return response.data.data;
  }

  @backgroundMethod()
  async getHardwareSales(
    cursor?: string,
    timeRange?: EExportTimeRange,
    inviteCode?: string,
  ) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      subject: string;
      cursor?: string;
      timeRange?: string;
      inviteCode?: string;
    } = {
      subject: 'HardwareSales',
    };
    if (cursor) {
      params.cursor = cursor;
    }
    if (timeRange) {
      params.timeRange = timeRange;
    }
    if (inviteCode) {
      params.inviteCode = inviteCode;
    }
    const response = await client.get<{
      data: IHardwareSalesRecord;
    }>('/rebate/v1/invite/records', { params });
    return response.data.data;
  }

  @backgroundMethod()
  async getHardwareCumulativeRewards(
    inviteCode?: string,
    timeRange?: EExportTimeRange,
    startTime?: number,
    endTime?: number,
  ): Promise<IHardwareCumulativeRewards> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      inviteCode?: string;
      timeRange?: string;
      startTime?: number;
      endTime?: number;
    } = {};
    if (inviteCode) {
      params.inviteCode = inviteCode;
    }
    if (timeRange) {
      params.timeRange = timeRange;
    }
    if (startTime) {
      params.startTime = startTime;
    }
    if (endTime) {
      params.endTime = endTime;
    }
    const response = await client.get<{
      data: IHardwareCumulativeRewards;
    }>('/rebate/v1/invite/hardware-cumulative-rewards', { params });
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    return response.data.data;
  }

  @backgroundMethod()
  async getPerpsCumulativeRewards(
    params: IPerpsCumulativeRewardsParams,
  ): Promise<IPerpsCumulativeRewardsResponse> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const queryParams: {
      timeRange?: string;
      startTime?: number;
      endTime?: number;
      inviteCode?: string;
    } = {};
    if (params.timeRange) {
      queryParams.timeRange = params.timeRange;
    }
    if (params.startTime) {
      queryParams.startTime = params.startTime;
    }
    if (params.endTime) {
      queryParams.endTime = params.endTime;
    }
    if (params.inviteCode) {
      queryParams.inviteCode = params.inviteCode;
    }
    const response = await client.get<{
      data: IPerpsCumulativeRewardsResponse;
    }>('/rebate/v1/invite/perps-cumulative-rewards', { params: queryParams });
    return response.data.data;
  }

  @backgroundMethod()
  async getPositions(
    accounts: { networkId: string; accountAddress: string }[],
  ) {
    const client = await this.getClient(EServiceEndpointEnum.Earn);
    const response = await client.post<{
      data: IEarnPositionsResponse;
    }>('/earn/v1/positions', { accounts });
    return response.data.data;
  }

  @backgroundMethod()
  async getEarnReward(
    cursor?: string,
    available?: boolean,
    timeRange?: EExportTimeRange,
    inviteCode?: string,
    startTime?: number,
    endTime?: number,
  ) {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      cursor?: string;
      status?: string;
      timeRange?: string;
      inviteCode?: string;
      startTime?: number;
      endTime?: number;
    } = {};
    if (cursor) {
      params.cursor = cursor;
    }
    if (available) {
      params.status = 'AVAILABLE';
    }
    if (timeRange) {
      params.timeRange = timeRange;
    }
    if (inviteCode) {
      params.inviteCode = inviteCode;
    }
    if (startTime) {
      params.startTime = startTime;
    }
    if (endTime) {
      params.endTime = endTime;
    }
    const response = await client.get<{
      data: IEarnRewardResponse;
    }>('/rebate/v1/invite/earn-records', { params });
    return response.data.data;
  }

  @backgroundMethod()
  async getPerpsRecords(
    timeRange?: EExportTimeRange,
    inviteCode?: string,
    status?: 'AVAILABLE',
  ): Promise<IPerpsRecordsResponse> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      timeRange?: string;
      inviteCode?: string;
      status?: string;
    } = {};
    if (timeRange) {
      params.timeRange = timeRange;
    }
    if (inviteCode) {
      params.inviteCode = inviteCode;
    }
    if (status) {
      params.status = status;
    }
    const response = await client.get<{ data: IPerpsRecordsResponse }>(
      '/rebate/v1/invite/perps-records',
      { params },
    );
    return response.data.data;
  }

  @backgroundMethod()
  async getPerpsInviteeRewards(params: {
    walletAddress: string;
  }): Promise<IPerpsInviteeRewardsResponse> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.get<{ data: IPerpsInviteeRewardsResponse }>(
      '/rebate/v1/invite/perps-invitee-rewards',
      { params },
    );
    return response.data.data;
  }

  @backgroundMethod()
  async getPerpsInvites(
    params: IPerpsInvitesParams,
  ): Promise<IPerpsInvitesResponse> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const queryParams: {
      tab: string;
      timeRange?: string;
      startTime?: number;
      endTime?: number;
      inviteCode?: string;
      hideZeroVolume?: boolean;
      sortBy?: string;
      sortOrder?: string;
      cursor?: string;
    } = {
      tab: params.tab,
    };
    if (params.timeRange) {
      queryParams.timeRange = params.timeRange;
    }
    if (params.startTime) {
      queryParams.startTime = params.startTime;
    }
    if (params.endTime) {
      queryParams.endTime = params.endTime;
    }
    if (params.inviteCode) {
      queryParams.inviteCode = params.inviteCode;
    }
    if (params.hideZeroVolume !== undefined) {
      queryParams.hideZeroVolume = params.hideZeroVolume;
    }
    if (params.sortBy) {
      queryParams.sortBy = params.sortBy;
    }
    if (params.sortOrder) {
      queryParams.sortOrder = params.sortOrder;
    }
    if (params.cursor) {
      queryParams.cursor = params.cursor;
    }
    const response = await client.get<{ data: IPerpsInvitesResponse }>(
      '/rebate/v1/invite/perps-invites',
      { params: queryParams },
    );
    return response.data.data;
  }

  @backgroundMethod()
  async getSwapCumulativeRewards(
    params: ISwapCumulativeRewardsParams = {},
  ): Promise<ISwapCumulativeRewardsResponse> {
    try {
      const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
      const response = await client.get<{
        data: ISwapCumulativeRewardsResponse;
      }>('/rebate/v1/invite/swap-cumulative-rewards', {
        params,
      });
      return response.data.data;
    } catch (error) {
      errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  @backgroundMethod()
  async getSwapInvites(
    params: ISwapInvitesRequestParams,
  ): Promise<ISwapInvitesResponse> {
    const { disableAutoToast, ...queryParams } = params;
    try {
      const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
      const response = await client.get<{ data: ISwapInvitesResponse }>(
        '/rebate/v1/invite/swap-invites',
        { params: queryParams },
      );
      return response.data.data;
    } catch (error) {
      if (disableAutoToast) {
        errorToastUtils.toastIfErrorDisable(error);
      }
      throw error;
    }
  }

  @backgroundMethod()
  async getSwapRecords(
    params: ISwapRecordsRequestParams = {},
  ): Promise<ISwapRecordsResponse> {
    const { disableAutoToast, ...queryParams } = params;
    try {
      const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
      const response = await client.get<{ data: ISwapRecordsResponse }>(
        '/rebate/v1/invite/swap-records',
        { params: queryParams },
      );
      return response.data.data;
    } catch (error) {
      if (disableAutoToast) {
        errorToastUtils.toastIfErrorDisable(error);
      }
      throw error;
    }
  }

  @backgroundMethod()
  async getSwapInviteeRewards(
    params: ISwapInviteeRewardsParams,
  ): Promise<ISwapInviteeRewardsResponse> {
    try {
      const client = await this.getClient(EServiceEndpointEnum.Rebate);
      const response = await client.get<{ data: ISwapInviteeRewardsResponse }>(
        '/rebate/v1/invite/swap-invitee-rewards',
        { params },
      );
      return response.data.data;
    } catch (error) {
      // The invitee reward dialog renders its own inline error state; keep the
      // rejection but mute the proxy-layer auto toast so failures don't show
      // both a raw server toast and the inline error.
      errorToastUtils.toastIfErrorDisable(error);
      throw error;
    }
  }

  @backgroundMethod()
  async getInviteeRewardsOverview({
    walletAddress,
  }: {
    walletAddress: string;
  }): Promise<IInviteeRewardsOverview> {
    const toModuleResult = <T>(
      result: PromiseSettledResult<T>,
    ): IInviteeRewardsModuleResult<T> =>
      result.status === 'fulfilled'
        ? { status: 'success', data: result.value }
        : { status: 'error' };

    // Each module degrades independently so one failing backend does not
    // hide the rewards from the others.
    const [perps, swap, earn] = await Promise.allSettled([
      this.getPerpsInviteeRewards({ walletAddress }),
      this.getSwapInviteeRewards({ walletAddress }),
      this.backgroundApi.serviceStaking.getEarnSummaryV2({
        accountAddress: walletAddress,
        networkId: getNetworkIdsMap().eth,
      }),
    ]);

    return {
      perps: toModuleResult(perps),
      swap: toModuleResult(swap),
      earn: toModuleResult(earn),
    };
  }

  @backgroundMethod()
  async getCachedMyReferralCode(params?: { onekeyUserId: string }) {
    const user = await primePersistAtom.get();
    const onekeyUserId = params?.onekeyUserId ?? user.onekeyUserId;
    if (
      !onekeyUserId ||
      user.onekeyUserId !== onekeyUserId ||
      !user.isLoggedIn ||
      !user.isLoggedInOnServer
    ) {
      return '';
    }
    const code =
      await this.backgroundApi.simpleDb.referralCode.getMyReferralCode({
        onekeyUserId,
      });
    const currentUser = await primePersistAtom.get();
    return currentUser.onekeyUserId === onekeyUserId &&
      currentUser.isLoggedIn &&
      currentUser.isLoggedInOnServer
      ? code
      : '';
  }

  @backgroundMethod()
  async getMyReferralCode(params?: { onekeyUserId: string }) {
    const myReferralCode = await this.getCachedMyReferralCode(params);
    setTimeout(async () => {
      const isLogin = await this.backgroundApi.servicePrime.isLoggedIn();
      if (isLogin) {
        void this.getSummaryInfo();
      }
    });
    return myReferralCode;
  }

  @backgroundMethod()
  async checkAndUpdateReferralCode({ accountId }: { accountId: string }) {
    const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
    const walletReferralCode = await this.getWalletReferralCode({
      walletId,
    });
    if (walletReferralCode) {
      const { address, networkId } = walletReferralCode;
      const bindStatus = await this.checkWalletBindStatus({
        address,
        networkId,
      });
      if (bindStatus.data) {
        return walletReferralCode;
      }
    }
    return undefined;
  }

  @backgroundMethod()
  async getBoundEvmReferralCodeWalletInfo({
    accountId,
    requestTimeoutMs,
  }: {
    accountId: string;
    requestTimeoutMs?: number;
  }) {
    const walletId = accountUtils.getWalletIdFromAccountId({ accountId });
    const walletInfo = await this.getReferralCodeWalletInfo({ walletId });
    // Swap attribution uses the first EVM address as the stable wallet identity.
    if (!walletInfo || walletInfo.networkId !== getNetworkIdsMap().eth) {
      return undefined;
    }

    const bindStatusParams = {
      address: walletInfo.address,
      networkId: walletInfo.networkId,
    };
    const bindStatus = requestTimeoutMs
      ? await this.checkWalletBindStatus(bindStatusParams, requestTimeoutMs)
      : await this.checkWalletBindStatus(bindStatusParams);
    if (!bindStatus.data) {
      return undefined;
    }

    const rebateAddress = await this.getCurrentEvmAccountAddress({
      accountId,
    }).catch(() => undefined);
    return {
      ...walletInfo,
      ...(rebateAddress ? { rebateAddress } : {}),
    };
  }

  @backgroundMethod()
  async getCurrentEvmAccountAddress({
    accountId,
    indexedAccountId,
  }: {
    accountId?: string;
    indexedAccountId?: string;
  }): Promise<string | undefined> {
    try {
      // Others accounts (watch-only / imported / external) have no indexed
      // sibling. Use the stored EVM address when the account itself is EVM.
      if (accountId && accountUtils.isOthersAccount({ accountId })) {
        const dbAccount =
          await this.backgroundApi.serviceAccount.getDBAccountSafe({
            accountId,
          });
        if (dbAccount?.impl === IMPL_EVM && dbAccount.address) {
          return dbAccount.address;
        }
        return undefined;
      }

      let currentIndexedAccountId = indexedAccountId;
      if (!currentIndexedAccountId && accountId) {
        const dbAccount =
          await this.backgroundApi.serviceAccount.getDBAccountSafe({
            accountId,
          });
        currentIndexedAccountId = dbAccount?.indexedAccountId;
      }
      if (!currentIndexedAccountId) {
        return undefined;
      }

      const networkId = getNetworkIdsMap().eth;
      const deriveType =
        await this.backgroundApi.serviceNetwork.getGlobalDeriveTypeOfNetwork({
          networkId,
        });
      const evmAccount =
        await this.backgroundApi.serviceAccount.getNetworkAccount({
          accountId: undefined,
          indexedAccountId: currentIndexedAccountId,
          deriveType,
          networkId,
        });
      return evmAccount?.address;
    } catch {
      return undefined;
    }
  }

  @backgroundMethod()
  async updateMyReferralCode(code: string, onekeyUserId: string) {
    const staleWriteError = new OneKeyLocalError('Referral code owner changed');
    try {
      // Check ownership inside the storage mutex, after any queued writes.
      await this.backgroundApi.simpleDb.referralCode.setRawData(
        async (rawData) => {
          const user = await primePersistAtom.get();
          if (
            !onekeyUserId ||
            onekeyUserId !== user.onekeyUserId ||
            !user.isLoggedIn ||
            !user.isLoggedInOnServer
          ) {
            throw staleWriteError;
          }
          return {
            ...rawData,
            myReferralCode: code,
            myReferralCodeUserId: onekeyUserId,
          };
        },
      );
    } catch (error) {
      if (error !== staleWriteError) {
        throw error;
      }
    }
  }

  @backgroundMethod()
  async resetPostConfig() {
    await this.backgroundApi.simpleDb.referralCode.resetPostConfig();
  }

  @backgroundMethod()
  async reset() {
    await this.backgroundApi.simpleDb.referralCode.reset();
  }

  @backgroundMethod()
  async fetchPostConfig({ timeout }: { timeout?: number } = {}) {
    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    const response = await client.get<{
      data: IInvitePostConfig;
    }>('/rebate/v1/invite/post-config', timeout ? { timeout } : undefined);
    const postConfig = response.data.data;
    await this.backgroundApi.simpleDb.referralCode.updatePostConfig(postConfig);
    // Completes `getPostConfig`'s stale-while-revalidate: a background refresh
    // otherwise lands only in the cache, and screens already showing the stale
    // config would keep it for the rest of the session.
    appEventBus.emit(EAppEventBusNames.ReferralPostConfigUpdated, postConfig);
    return postConfig;
  }

  /**
   * Refreshes the invite post-config (rebate rate) while an install-referral
   * code is waiting to be offered, so a bind dialog opened later reads a fresh
   * rate from the cache instead of a stale one that a refresh then withdraws.
   * Runs from the startup capture; a no-op network-wise when there is no
   * unbound code, and a failure only leaves the dialogs on their fallback.
   */
  @backgroundMethod()
  async prefetchInstallReferralPostConfig(): Promise<void> {
    const { code } = await this.getInstallReferralAutoFill();
    if (!code) {
      return;
    }
    try {
      await this.fetchPostConfig();
    } catch {
      // The dialogs fall back to the cached config or the default rate.
    }
  }

  /**
   * The server's current invite config for the accept-invite dialog, which
   * must not promise a cached rate the server may have paused. Bounded like
   * the other invite reads by default; a failure resolves `undefined` (no
   * rate shown) instead of rejecting across the bridge, where it would raise
   * a toast.
   */
  @backgroundMethod()
  async fetchLatestPostConfigQuietly({
    timeout = INVITE_CODE_LOOKUP_TIMEOUT_MS,
  }: { timeout?: number } = {}): Promise<IInvitePostConfig | undefined> {
    try {
      return await this.fetchPostConfig({ timeout });
    } catch {
      return undefined;
    }
  }

  @backgroundMethod()
  async getPostConfig() {
    const postConfig =
      await this.backgroundApi.simpleDb.referralCode.getPostConfig();
    if (postConfig?.locales) {
      setTimeout(() => {
        // Background revalidation: a failure keeps the cached config and must
        // not surface as an unhandled rejection.
        void this.fetchPostConfig().catch(() => undefined);
      });
      return postConfig;
    }
    return this.fetchPostConfig();
  }

  /**
   * Checks an invite code from a link before the user is asked to bind it,
   * and reads the inviter's public profile if they chose to show one. Both
   * endpoints are anonymous. Neither result blocks binding: a failed or slow
   * check is `unknown`, and the bind request still validates the code.
   */
  @backgroundMethod()
  async lookupInviteCode({
    code,
  }: {
    code: string;
  }): Promise<IInviteCodeLookupResult> {
    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    const [validity, profile] = await Promise.all([
      client
        .get<{ data: IValidateInviteCodeResponse }>(
          '/rebate/v1/invite-codes/validate',
          { params: { code }, timeout: INVITE_CODE_LOOKUP_TIMEOUT_MS },
        )
        .then((response): IInviteCodeValidity => {
          // Only an explicit answer decides; a malformed body binds as usual.
          const { valid } = response.data.data ?? {};
          if (valid === true) {
            return 'valid';
          }
          return valid === false ? 'invalid' : 'unknown';
        })
        .catch((): IInviteCodeValidity => 'unknown'),
      client
        .get<{ data: { profile: IInviteCodeProfile | null } }>(
          '/rebate/v1/invite-codes/profile',
          { params: { code }, timeout: INVITE_CODE_LOOKUP_TIMEOUT_MS },
        )
        .then((response) => response.data.data.profile ?? null)
        .catch(() => null),
    ]);
    return { validity, profile };
  }

  @backgroundMethod()
  async getBoundReferralCodeUnsignedMessage({
    address,
    networkId,
    inviteCode,
  }: {
    address: string;
    networkId: string;
    inviteCode: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    const response = await client.post<{
      data: { message: string };
    }>('/rebate/v1/wallet/message', {
      address,
      networkId,
      inviteCode,
    });
    const message = response.data.data.message;
    // No wallet can sign anything but a string as the bind text.
    if (typeof message !== 'string') {
      throw new OneKeyLocalError('Invalid referral bind message');
    }
    return message;
  }

  @backgroundMethod()
  async boundReferralCodeWithSignedMessage({
    networkId,
    address,
    pubkey,
    referralCode,
    signature,
  }: {
    networkId: string;
    address: string;
    pubkey?: string;
    referralCode: string;
    signature: string;
  }) {
    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    await client.post('/rebate/v1/wallet/bind', {
      networkId,
      address,
      pubkey,
      inviteCode: referralCode,
      signature,
    });
    return true;
  }

  @backgroundMethod()
  async getWalletReferralCode({ walletId }: { walletId: string }) {
    const result =
      await this.backgroundApi.simpleDb.referralCode.getWalletReferralCode({
        walletId,
      });
    return result;
  }

  @backgroundMethod()
  async setWalletReferralCode({
    walletId,
    referralCodeInfo,
  }: {
    walletId: string;
    referralCodeInfo: IWalletReferralCode;
  }) {
    return this.backgroundApi.simpleDb.referralCode.setWalletReferralCode({
      walletId,
      referralCodeInfo,
    });
  }

  // Called once the wallet invite from a Perps link is bound on the server,
  // with the address the invite was bound with.
  @backgroundMethod()
  async setAcceptedPerpsInviteCode({
    address,
    referralCode,
  }: {
    address: string;
    referralCode: string;
  }) {
    await this.backgroundApi.simpleDb.referralCode.setAcceptedPerpsInviteCode({
      address,
      referralCode,
    });
  }

  @backgroundMethod()
  async getCachedInviteCode() {
    const cachedInviteCode =
      await this.backgroundApi.simpleDb.referralCode.getCachedInviteCode();
    return cachedInviteCode;
  }

  @backgroundMethod()
  async setCachedInviteCode(code: string) {
    return this.backgroundApi.simpleDb.referralCode.setCachedInviteCode(code);
  }

  @backgroundMethod()
  async isInstallReferralCaptureResolved() {
    return this.backgroundApi.simpleDb.referralCode.isInstallReferralCaptureResolved();
  }

  /**
   * Persists the invite code recovered from this install's store referrer
   * (Android Play install referrer) or App Clip handoff (iOS App Group).
   *
   * Both are read on the `main` runtime (expo-application talks to the Play
   * Store from there; the App Clip record goes through a main-thread native
   * module), so the already-extracted code arrives here over the background
   * proxy.
   *
   * Marking the capture resolved is what stops later cold starts from asking
   * the store again, so it must only happen on a *definitive* answer:
   * - a referrer that carried no usable code (organic or ad-tagged install)
   *   is definitive, and
   * - an empty referrer past Play's 90-day serving window is definitive too,
   *   because nothing can be recovered after it.
   * An empty referrer inside that window is left unresolved instead: Play can
   * answer OK with an empty string transiently, and giving up there would
   * permanently lose a real referral install's code.
   */
  @backgroundMethod()
  async resolveInstallReferral({
    code,
    attributedAt,
    hasReferrer,
    source,
  }: {
    code: string | undefined;
    attributedAt: number;
    hasReferrer: boolean;
    source: EInviteCodeAttributionSource;
  }): Promise<{ isResolved: boolean; hasCode: boolean }> {
    if (!isValidInviteCode(code)) {
      const isResolved = isInstallReferrerCaptureFinal({
        hasReferrer,
        installedAt: attributedAt,
      });
      if (isResolved) {
        await this.backgroundApi.simpleDb.referralCode.markInstallReferralCaptureResolved();
      } else {
        // Only a fresh install reaches this branch; remember that, so the
        // retry survives an app update in between.
        await this.backgroundApi.simpleDb.referralCode.markInstallReferralPendingFreshInstall();
      }
      // `isResolved: false` means the capture is left pending and will be
      // retried on the next cold start — callers must not report it as done.
      return { isResolved, hasCode: false };
    }
    await this.backgroundApi.simpleDb.referralCode.setInstallReferral({
      code: code as string,
      source,
      attributedAt,
      createdAt: Date.now(),
      ttlDays: INSTALL_REFERRER_TTL_DAYS,
    });
    return { isResolved: true, hasCode: true };
  }

  @backgroundMethod()
  async markInstallReferralPendingFreshInstall(): Promise<void> {
    await this.backgroundApi.simpleDb.referralCode.markInstallReferralPendingFreshInstall();
  }

  @backgroundMethod()
  async getInstallReferralCaptureState() {
    return this.backgroundApi.simpleDb.referralCode.getInstallReferralCaptureState();
  }

  @backgroundMethod()
  async markInstallReferralCaptureResolved() {
    return this.backgroundApi.simpleDb.referralCode.markInstallReferralCaptureResolved();
  }

  /**
   * The invite code eligible for pre-filling a bind dialog, plus whether the
   * startup capture has finished.
   *
   * `isCaptureResolved` lets a caller tell "there is no code" from "the code
   * has not been read yet", so a dialog opened during a fresh install's very
   * first seconds can wait instead of rendering an empty field.
   *
   * The code is withheld once it has been bound, once the TTL measured from
   * install time has lapsed, or when it is the user's own code — self-referral
   * is rejected by the server anyway, so offering it would only look broken.
   *
   * Editing the suggestion away does NOT retire it: product wants the offer to
   * keep reappearing until the user actually binds something, so an invite
   * accidentally dismissed is not lost.
   */
  @backgroundMethod()
  async getInstallReferralAutoFill(): Promise<{
    code: string | undefined;
    isCaptureResolved: boolean;
  }> {
    const { record, isCaptureResolved } =
      await this.backgroundApi.simpleDb.referralCode.getInstallReferralState();
    if (!record?.code || record.consumedAt) {
      return { code: undefined, isCaptureResolved };
    }
    if (isInstallReferrerExpired({ attributedAt: record.attributedAt })) {
      return { code: undefined, isCaptureResolved };
    }
    const myReferralCode =
      await this.backgroundApi.simpleDb.referralCode.getMyReferralCode();
    if (
      myReferralCode &&
      myReferralCode.toLowerCase() === record.code.toLowerCase()
    ) {
      return { code: undefined, isCaptureResolved };
    }
    return { code: record.code, isCaptureResolved };
  }

  @backgroundMethod()
  async consumeInstallReferralIfBound({
    referralCode,
  }: {
    referralCode: string;
  }): Promise<boolean> {
    return this.backgroundApi.simpleDb.referralCode.markInstallReferralConsumedIfMatches(
      { code: referralCode, now: Date.now() },
    );
  }

  @backgroundMethod()
  async recordWalletCreation(items: IWalletCreationRecordItem[]) {
    if (items.length === 0) {
      return;
    }
    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    // The interceptor checks the response code in development only, see
    // SILENT_IN_PROD: without the check here, a rejected record would count as
    // sent. The server's message stays out of the error either way: it may
    // hold an address, and errors reach the logs.
    const response = await client
      .post<{ code: number }>(
        '/rebate/v1/wallet/creation-records',
        { items },
        SILENT_IN_PROD,
      )
      .catch(() => undefined);
    if (response?.data?.code !== 0) {
      throw new OneKeyLocalError('Wallet creation records were not accepted');
    }
  }

  @backgroundMethod()
  async cacheWalletCreationRecordTimestamp({
    walletId,
    walletCreatedAt,
    keepExisting,
  }: {
    walletId: string;
    walletCreatedAt: string;
    // Keeps the time already stored for this wallet id, if any.
    keepExisting?: boolean;
  }) {
    // Due until the server has it, see recordPendingWalletCreations.
    await this.backgroundApi.simpleDb.referralCode.setWalletCreationTimes({
      times: { [walletId]: walletCreatedAt },
      keepExisting,
    });
  }

  @backgroundMethodForDev()
  async devUnbindWallet(
    params: IBackgroundMethodWithDevOnlyPassword,
    {
      walletId,
      walletCreatedAt,
    }: {
      walletId: string;
      walletCreatedAt?: string;
    },
  ) {
    checkDevOnlyPassword(params);

    const walletInfo = await this.getReferralCodeWalletInfo({ walletId });
    if (!walletInfo) {
      throw new OneKeyLocalError(
        'Unable to resolve the selected wallet referral address.',
      );
    }

    const payload: IWalletDevUnbindParams = {
      address: walletInfo.address,
    };
    if (walletCreatedAt) {
      payload.walletCreatedAt = walletCreatedAt;
    }

    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    const response = await client.post<{
      data: IWalletDevUnbindResponse;
    }>('/rebate/v1/wallet/dev/unbind', payload);

    const existingReferralCodeInfo =
      await this.backgroundApi.simpleDb.referralCode.getWalletReferralCode({
        walletId,
      });

    let bindStatus: ICheckWalletBindStatusResponse | null = null;
    try {
      bindStatus = await this.checkWalletBindStatus({
        address: walletInfo.address,
        networkId: walletInfo.networkId,
      });
    } catch {
      // Leave refreshed status unknown if the follow-up server check fails.
    }

    await this.backgroundApi.simpleDb.referralCode.setWalletReferralCode({
      walletId,
      referralCodeInfo: {
        walletId,
        address: walletInfo.address,
        networkId: walletInfo.networkId,
        pubkey: existingReferralCodeInfo?.pubkey ?? '',
        isBound: bindStatus?.data ?? false,
        bindable: bindStatus?.bindable,
        bindWindowReason: bindStatus?.reason,
      },
    });

    return {
      walletInfo,
      serverResult: response.data.data,
      bindStatus,
    };
  }

  @backgroundMethod()
  async batchCheckWalletsBoundReferralCodeV2(
    items: IBatchCheckWalletItem[],
    requestTimeoutMs?: number,
  ) {
    const requestAbortController =
      requestTimeoutMs && requestTimeoutMs > 0
        ? new AbortController()
        : undefined;
    const requestTimeout = requestAbortController
      ? setTimeout(() => requestAbortController.abort(), requestTimeoutMs)
      : undefined;
    try {
      const client = await this.getClient(EServiceEndpointEnum.Rebate);
      // Bind-status checks gate dialogs / nudges; skip the prompt silently in
      // production rather than toast a backend error to the user.
      const response = await client.post<{
        data: IBatchCheckWalletV2Response;
      }>(
        '/rebate/v1/wallet/batch-check-v2',
        { items },
        {
          ...SILENT_IN_PROD,
          ...(requestAbortController
            ? {
                signal: requestAbortController.signal,
                timeout: requestTimeoutMs,
              }
            : {}),
        },
      );
      return response.data.data;
    } finally {
      if (requestTimeout) {
        clearTimeout(requestTimeout);
      }
    }
  }

  @backgroundMethod()
  async checkWalletBindStatus(
    {
      address,
      networkId,
    }: {
      address: string;
      networkId: string;
    },
    requestTimeoutMs?: number,
  ) {
    const requestAddress =
      normalizeTokenContractAddress({
        networkId,
        contractAddress: address,
      }) || address;
    const batchResult = await this.batchCheckWalletsBoundReferralCodeV2(
      [
        {
          address: requestAddress,
          networkId,
        },
      ],
      requestTimeoutMs,
    );
    const requestedKey = `${networkId}:${requestAddress}`;
    const serverData = batchResult[requestedKey];
    if (!serverData) {
      throw new OneKeyLocalError('Missing wallet referral bind status');
    }
    const isBound = Boolean(
      serverData.bound || serverData.reason === 'already_bound',
    );
    const isExpired = serverData.reason === 'exceeded_bind_window';
    return {
      data: isBound,
      bindable: !isBound && !isExpired,
      reason: isBound ? undefined : serverData.reason,
    };
  }

  @backgroundMethod()
  async getReferralCodeWalletInfo({ walletId }: { walletId: string }) {
    if (
      !accountUtils.isHdWallet({ walletId }) &&
      !accountUtils.isHwWallet({ walletId })
    ) {
      return null;
    }

    let wallet;
    try {
      wallet = await this.backgroundApi.serviceAccount.getWallet({ walletId });
      if (accountUtils.isHwHiddenWallet({ wallet })) {
        return null;
      }
    } catch {
      return null;
    }

    // Third-party hardware (Ledger, Trezor, Keystone) binds only with its
    // first EVM address, so the same seed is bound once across vendors.
    // Without one (BTC-only firmware, no Ethereum app) the lookup below
    // returns null and the onboarding invite-code dialog is skipped.
    const isThirdParty = getVendorProfile(
      wallet?.associatedDeviceInfo?.vendor,
    ).isThirdParty;
    const isBtcOnlyWallet =
      !isThirdParty &&
      (await this.backgroundApi.serviceHardware.isBtcOnlyWallet({ walletId }));

    if (isBtcOnlyWallet) {
      const accountId = `${walletId}--${FIRST_BTC_TAPROOT_ADDRESS_PATH}`;
      try {
        const networkId = getNetworkIdsMap().btc;
        const account = await this.backgroundApi.serviceAccount.getAccount({
          accountId,
          networkId,
        });
        if (!account) {
          return null;
        }
        return { walletId, networkId, accountId, address: account.address };
      } catch {
        return null;
      }
    }

    const networkId = getNetworkIdsMap().eth;
    const readAccount = async (accountId: string) => {
      try {
        const account = await this.backgroundApi.serviceAccount.getAccount({
          accountId,
          networkId,
        });
        return account
          ? { walletId, networkId, accountId, address: account.address }
          : null;
      } catch {
        return null;
      }
    };
    const standardInfo = await readAccount(
      `${walletId}--${FIRST_EVM_ADDRESS_PATH}`,
    );
    if (standardInfo || !isThirdParty) {
      return standardInfo;
    }
    // Ledger Live account #1 has the same path and address under its own id.
    try {
      return await readAccount(
        await this.backgroundApi.serviceAccount.getDbAccountIdFromIndexedAccountId(
          {
            indexedAccountId: accountUtils.buildIndexedAccountId({
              walletId,
              index: 0,
            }),
            networkId,
            deriveType: 'ledgerLive',
          },
        ),
      );
    } catch {
      return null;
    }
  }

  // Runs may overlap: each sends what is due by then, and the same record sent
  // twice changes nothing. Waiting for another run could mean its timeout.
  @backgroundMethod()
  async migrateCreationRecordsIfNeeded() {
    try {
      await this.addExistingWalletCreations();
      await this.recordPendingWalletCreations();
    } catch {
      // What was not sent stays due for the next launch.
    }
  }

  private async getCreationRecordWallets() {
    const { wallets } = await this.backgroundApi.serviceAccount.getWallets({
      nestedHiddenWallets: false,
    });
    return wallets.filter(
      (w) =>
        (accountUtils.isHdWallet({ walletId: w.id }) ||
          accountUtils.isHwWallet({ walletId: w.id })) &&
        !w.isMocked &&
        !accountUtils.isHwHiddenWallet({ wallet: w }),
    );
  }

  // Runs once per install, for the wallets from before `reportedCreationTimes`.
  private async addExistingWalletCreations() {
    const { referralCode } = this.backgroundApi.simpleDb;
    if (await referralCode.isExistingCreationRecordsAdded()) {
      return;
    }
    const wallets = await this.getCreationRecordWallets();
    if (wallets.length === 0) {
      return;
    }
    // An earlier version that finished its migration sent every record except
    // those of third-party wallets, which could not take a code yet.
    const isMigrationDone = await referralCode.isCreationRecordsMigrationDone();
    await referralCode.setWalletCreationTimes({
      times: Object.fromEntries(
        wallets
          .filter(
            (w) =>
              !isMigrationDone ||
              getVendorProfile(w.associatedDeviceInfo?.vendor).isThirdParty,
          )
          .map((w) => [
            w.id,
            resolveWalletCreatedAtForCreationRecord({
              deviceCreatedAt: w.associatedDeviceInfo?.createdAt,
            }),
          ]),
      ),
      keepExisting: true,
      isExistingWallets: true,
    });
  }

  /**
   * Sends the wallet creation records that are due. One without its first
   * address yet, or whose read or request failed, stays due and is tried again
   * on the next launch. With `walletId`, sends that wallet's alone.
   */
  @backgroundMethod()
  async recordPendingWalletCreations({ walletId }: { walletId?: string } = {}) {
    const { referralCode } = this.backgroundApi.simpleDb;
    const dueTimes = await referralCode.getDueCreationTimes();
    const isDue = (id: string) =>
      Boolean(dueTimes[id]) && (!walletId || id === walletId);
    if (!Object.keys(dueTimes).some(isDue)) {
      return;
    }

    const records: { walletId: string; item: IWalletCreationRecordItem }[] = [];
    for (const { id } of await this.getCreationRecordWallets()) {
      if (isDue(id)) {
        try {
          const walletInfo = await this.getReferralCodeWalletInfo({
            walletId: id,
          });
          if (walletInfo) {
            records.push({
              walletId: id,
              item: {
                address: walletInfo.address,
                networkId: walletInfo.networkId,
                walletCreatedAt: dueTimes[id],
              },
            });
          }
        } catch {
          // Unreadable for now: stays due.
        }
      }
    }

    // Batch in chunks of 100
    for (let i = 0; i < records.length; i += 100) {
      const chunk = records.slice(i, i + 100);
      await this.recordWalletCreation(chunk.map(({ item }) => item));
      await referralCode.setReportedCreationTimes(
        Object.fromEntries(chunk.map(({ walletId: id }) => [id, dueTimes[id]])),
      );
    }
  }

  @backgroundMethod()
  async autoSignBoundReferralCodeMessageByHDWallet({
    unsignedMessage,
    networkId,
    accountId,
    referralCode,
  }: {
    unsignedMessage: IUnsignedMessage;
    networkId: string;
    accountId: string;
    referralCode: string;
  }) {
    if (!accountUtils.isHdAccount({ accountId })) {
      return null;
    }
    const cachedPassword =
      await this.backgroundApi.servicePassword.getCachedPassword();
    if (!cachedPassword) {
      return null;
    }

    // Only the text that binds this account to this code is signed without
    // asking. For any other message, null opens the confirmation page.
    const { address } = await this.backgroundApi.serviceAccount.getAccount({
      accountId,
      networkId,
    });
    const mismatch =
      networkId === getNetworkIdsMap().eth &&
      unsignedMessage.type === EMessageTypesEth.PERSONAL_SIGN
        ? getReferralBindMessageMismatch({
            message: unsignedMessage.message,
            address,
            referralCode,
          })
        : 'format';
    if (mismatch) {
      defaultLogger.referral.page.referralBindMessageMismatch({
        reason: mismatch,
      });
      return null;
    }

    const result = await this.backgroundApi.serviceSend.signMessage({
      unsignedMessage,
      networkId,
      accountId,
    });
    return result;
  }

  @backgroundMethod()
  async getHardwareRecords(
    cursor?: string,
    timeRange?: EExportTimeRange,
    inviteCode?: string,
    startTime?: number,
    endTime?: number,
  ): Promise<IHardwareRecordsResponse> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const params: {
      limit: number;
      cursor?: string;
      timeRange?: string;
      inviteCode?: string;
      startTime?: number;
      endTime?: number;
    } = {
      limit: 10,
    };
    if (cursor) {
      params.cursor = cursor;
    }
    if (timeRange) {
      params.timeRange = timeRange;
    }
    if (inviteCode) {
      params.inviteCode = inviteCode;
    }
    if (startTime) {
      params.startTime = startTime;
    }
    if (endTime) {
      params.endTime = endTime;
    }
    const response = await client.get<{
      data: IHardwareRecordsResponse;
    }>('/rebate/v1/invite/hardware-records', { params });
    return response.data.data;
  }

  @backgroundMethod()
  async getHardwareRecordDetail(id: string): Promise<IHardwareRecordItem> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.get<{
      data: IHardwareRecordItem;
    }>(`/rebate/v1/invite/hardware-records/${id}`);
    return response.data.data;
  }

  @backgroundMethod()
  async bindPerpsWallet({
    action,
    nonce,
    signature,
    referenceAddress,
    signerAddress,
  }: {
    action: {
      type: string;
      signatureChainId: string;
      hyperliquidChain: string;
      agentAddress: string;
      agentName: string;
      nonce: number;
    };
    nonce: number;
    signature: IHyperLiquidSignatureRSV;
    referenceAddress?: string;
    signerAddress: string;
  }): Promise<{ success: boolean }> {
    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    const response = await client.post<{
      data: { success: boolean };
    }>('/rebate/v1/wallet/perps/bind-wallet', {
      action,
      nonce,
      signature,
      referenceAddress,
      signerAddress,
    });
    return response.data.data;
  }

  @backgroundMethod()
  async getRedemptionRecords(): Promise<IRedemptionRecordsResponse> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    const response = await client.get<{
      data: IRedemptionRecordsResponse;
    }>('/rebate/v1/redemption-center/records');
    return response.data.data;
  }

  @backgroundMethod()
  async redeemCode(
    params: IRedemptionCodeRedeemParams,
  ): Promise<IRedemptionCodeRedeemResponse> {
    const client = await this.getOneKeyIdClient(EServiceEndpointEnum.Rebate);
    try {
      const response = await client.post<{
        code: number;
        message: string;
        messageId?: string;
        data?: {
          metadata?: {
            previousLevel?: number;
            newLevel?: number;
          };
        };
      }>('/rebate/v1/redemption-center/redemption-code/redeem', params, {
        autoHandleError: false,
      } as any);

      // Check if API returned an error (non-zero code)
      if (response.data.code !== 0) {
        return {
          success: false,
          error: {
            code: response.data.code,
            message: response.data.message,
            messageId: response.data.messageId,
          },
        };
      }

      const metadata = response.data.data?.metadata;
      return {
        success: true,
        upgradeInfo:
          metadata?.previousLevel !== undefined &&
          metadata?.newLevel !== undefined
            ? {
                fromLevel: metadata.previousLevel,
                toLevel: metadata.newLevel,
              }
            : undefined,
      };
    } catch (error) {
      // Handle axios error response
      const axiosError = error as { response?: { data?: unknown } };
      if (axiosError?.response?.data) {
        const errorData = axiosError.response.data as {
          code: number;
          message: string;
          messageId?: string;
        };
        return {
          success: false,
          error: {
            code: errorData.code,
            message: errorData.message,
            messageId: errorData.messageId,
          },
        };
      }
      throw error;
    }
  }

  // BTC reward endpoints are security: [] in OAS — auth token is optional and
  // instance fallback goes via X-Onekey-Instance-Id (injected by the shared
  // interceptor). Use the plain client rather than getOneKeyIdClient.
  // autoHandleError: false keeps the interceptor from throwing on non-zero
  // codes so we can route InvalidCode to the legacy redeem fallback.
  private async btcRewardRequest<TData>(
    method: 'get' | 'post',
    path: string,
    params: unknown,
    headers?: Record<string, string>,
  ): Promise<IBtcRewardResult<TData>> {
    const client = await this.getClient(EServiceEndpointEnum.Rebate);
    const opts = { autoHandleError: false, headers } as any;
    try {
      const response =
        method === 'post'
          ? await client.post<{
              code: number;
              message: string;
              data: TData;
            }>(path, params, opts)
          : await client.get<{
              code: number;
              message: string;
              data: TData;
            }>(path, { ...opts, params });
      return this.toBtcRewardResult<TData>(response.data);
    } catch (error) {
      return this.normalizeBtcRewardError(error);
    }
  }

  @backgroundMethod()
  async btcRewardVerifyCode(
    params: IBtcRewardVerifyCodeParams,
  ): Promise<IBtcRewardResult<IBtcRewardVerifyCodeData>> {
    return this.btcRewardRequest<IBtcRewardVerifyCodeData>(
      'post',
      '/rebate/v1/btc-reward/verify-code',
      params,
    );
  }

  @backgroundMethod()
  async btcRewardVerifyVoucher(
    params: IBtcRewardVerifyVoucherParams,
  ): Promise<IBtcRewardResult<IBtcRewardVerifyVoucherData>> {
    return this.btcRewardRequest<IBtcRewardVerifyVoucherData>(
      'post',
      '/rebate/v1/btc-reward/verify-voucher',
      params,
    );
  }

  @backgroundMethod()
  async btcRewardCommit(
    params: IBtcRewardCommitParams,
  ): Promise<IBtcRewardResult<IBtcRewardCommitData>> {
    return this.btcRewardRequest<IBtcRewardCommitData>(
      'post',
      '/rebate/v1/btc-reward/commit',
      params,
    );
  }

  @backgroundMethod()
  async btcRewardRecoverRecord(
    params: IBtcRewardRecoverParams,
  ): Promise<IBtcRewardResult<IBtcRewardRecoverData>> {
    return this.btcRewardRequest<IBtcRewardRecoverData>(
      'post',
      '/rebate/v1/btc-reward/recover',
      params,
    );
  }

  @backgroundMethod()
  async btcRewardHistory(
    params: IBtcRewardHistoryParams,
  ): Promise<IBtcRewardResult<IBtcRewardHistoryResponse>> {
    return this.btcRewardRequest<IBtcRewardHistoryResponse>(
      'get',
      '/rebate/v1/btc-reward/history',
      params,
    );
  }

  // Redemption-center prize endpoints (OK-68864) share the BTC reward shape:
  // no login, X-Onekey-Instance-Id from the shared interceptor identifies the
  // device, and non-zero codes come back as results instead of throwing.
  @backgroundMethod()
  async resolveRedemptionCode(params: {
    code: string;
  }): Promise<IBtcRewardResult<IRedemptionCodeResolveData>> {
    return this.btcRewardRequest<IRedemptionCodeResolveData>(
      'post',
      '/rebate/v1/redemption-center/code/resolve',
      params,
    );
  }

  @backgroundMethod()
  async submitPrizeClaim({
    idempotencyKey,
    ...params
  }: IPrizeClaimSubmitParams): Promise<
    IBtcRewardResult<IPrizeClaimSubmitData>
  > {
    return this.btcRewardRequest<IPrizeClaimSubmitData>(
      'post',
      '/rebate/v1/prize/claim/submit',
      params,
      { 'Idempotency-Key': idempotencyKey },
    );
  }

  @backgroundMethod()
  async getPrizeClaims(): Promise<IBtcRewardResult<IPrizeClaimRecord[]>> {
    return this.btcRewardRequest<IPrizeClaimRecord[]>(
      'get',
      '/rebate/v1/prize/claims',
      undefined,
    );
  }

  private toBtcRewardError(code: number, message: string): IBtcRewardError {
    return { code: code as EBtcRewardErrorCode, message };
  }

  private toBtcRewardResult<TData>(envelope: {
    code: number;
    message: string;
    data: TData;
  }): IBtcRewardResult<TData> {
    if (envelope.code !== 0) {
      return {
        success: false,
        error: this.toBtcRewardError(envelope.code, envelope.message),
      };
    }
    return { success: true, data: envelope.data };
  }

  private normalizeBtcRewardError<T>(error: unknown): IBtcRewardResult<T> {
    const errData = (error as { response?: { data?: unknown } })?.response
      ?.data as { code?: number; message?: string } | undefined;
    if (
      typeof errData?.code === 'number' &&
      errData.code !== 0 &&
      typeof errData.message === 'string'
    ) {
      return {
        success: false,
        error: this.toBtcRewardError(errData.code, errData.message),
      };
    }
    return {
      success: false,
      error: this.toBtcRewardError(
        EBtcRewardErrorCode.Unknown,
        error instanceof Error ? error.message : 'Unknown BTC reward error',
      ),
    };
  }
}

export default ServiceReferralCode;
