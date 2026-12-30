import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { EDeviceType } from '@onekeyfe/hd-shared';
import { random } from 'lodash';
import { useIntl } from 'react-intl';
import { Dimensions, I18nManager } from 'react-native';

import {
  Accordion,
  Badge,
  Button,
  Checkbox,
  Dialog,
  ESwitchSize,
  Icon,
  IconButton,
  Input,
  Select,
  SizableText,
  Stack,
  Switch,
  TextAreaInput,
  Toast,
  View,
  XStack,
  YStack,
  useClipboard,
  useInPageDialog,
} from '@onekeyhq/components';
import type { IBadgeType, ICheckedState } from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { AccountSelectorMirrorInspectorTestIDs } from '@onekeyhq/kit/src/components/AccountSelector/AccountSelectorMirrorInspectorTestIDs';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useIdentityExitFlow } from '@onekeyhq/kit/src/components/OneKeyAuth/useIdentityExitFlow';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import { Section } from '@onekeyhq/kit/src/components/Section';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { navigateToReferralLanding } from '@onekeyhq/kit/src/routes/config/deeplink/referralLandingLink';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  EARN_PHONE_PHASES,
  EARN_PHONE_PHASE_NEEDS,
  EARN_PHONE_ROLLOUT,
  isEarnPhonePhaseOn,
} from '@onekeyhq/kit/src/views/Earn/earnPhoneRollout';
import { openKeylessMigrationGallery } from '@onekeyhq/kit/src/views/KeylessMigration/openKeylessMigrationGallery';
import { useOpenLocalMigration } from '@onekeyhq/kit/src/views/KeylessMigration/useOpenLocalMigration';
import { getPrimeFreeTrialQuotaOfUser } from '@onekeyhq/kit/src/views/Prime/utils/primeFreeTrialAccess';
import {
  usePrimeFreeTrialAtom,
  usePrimePersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  getDevSettingsNetworkThrottleEnabled,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import type {
  IEarnPhonePhaseName,
  ITradingViewKLineMockEmptyInterval,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { resolveKeylessSunsetConfig } from '@onekeyhq/kit-bg/src/utils/keylessSunset';
import appDeviceInfo from '@onekeyhq/shared/src/appDeviceInfo/appDeviceInfo';
import {
  ONEKEY_API_HOST,
  ONEKEY_TEST_API_HOST,
  TRADING_VIEW_URL_TEST,
} from '@onekeyhq/shared/src/config/appConfig';
import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import { DEV_UNKNOWN_AVATAR_DEVICE_ID } from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  isDualScreenDevice,
  isRawSpanning,
  isSpanning,
} from '@onekeyhq/shared/src/modules/DualScreenInfo';
import LaunchOptionsManager from '@onekeyhq/shared/src/modules/LaunchOptionsManager';
import { NATIVE_SLOW_4G_LATENCY_MS } from '@onekeyhq/shared/src/modules/NetworkThrottle';
import {
  requestPermissionsAsync,
  setBadgeCountAsync,
} from '@onekeyhq/shared/src/modules3rdParty/expo-notifications';
import { NativeLogger } from '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger';
import {
  getCurrentWebViewPackageInfo,
  isGooglePlayServicesAvailable,
  openWebViewInGooglePlay,
} from '@onekeyhq/shared/src/modules3rdParty/webview-checker';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalSettingRoutes } from '@onekeyhq/shared/src/routes';
import { EPrimeFeatures } from '@onekeyhq/shared/src/routes/prime';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorage';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import {
  isBgApiSerializableCheckingDisabled,
  toggleBgApiSerializableChecking,
} from '@onekeyhq/shared/src/utils/assertUtils';
import {
  isWebInDappMode,
  switchWebDappMode,
} from '@onekeyhq/shared/src/utils/devModeUtils';
import { isLocalSecretEnvelopeKeyLossDevBuild } from '@onekeyhq/shared/src/utils/localSecretEnvelopeDevUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EMessageTypesBtc } from '@onekeyhq/shared/types/message';
import type { IPrimeFreeTrialFeatureId } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';
import { PRIME_FREE_TRIAL_FEATURE_IDS } from '@onekeyhq/shared/types/prime/primeFreeTrialTypes';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { showApiEndpointDialog } from '../../../components/ApiEndpointDialog';
import { SettingTestIDs } from '../../../testIDs';

import { AppleAdsToken } from './AppleAdsToken';
import { AutoJumpSetting } from './AutoJumpSetting';
import { BundleCommitSearch } from './BundleCommitSearch';
import { CpuWatchdogDevSettings } from './CpuWatchdogDevSettings';
import { CrashDevSettings } from './CrashDevSettings';
import { DeviceToken } from './DeviceToken';
import {
  DevSettingsSearchProvider,
  SearchFilterItem,
  matchesDevSearchQuery,
} from './DevSettingsSearchContext';
import {
  addDevSettingsSearchHistoryItem,
  parseDevSettingsSearchHistory,
  removeDevSettingsSearchHistoryItem,
} from './devSettingsSearchHistoryUtils';
import { DiscoverySearchDebugTool } from './DiscoverySearchDebugTool';
import { HapticsPanel } from './HapticsPanel';
import { ImagePanel } from './ImagePanel';
import { IpTableSelector } from './IpTableSelector';
import { NetInfo } from './NetInfo';
import { NotificationDevSettings } from './NotificationDevSettings';
import { NotificationPayloadTest } from './NotificationPayloadTest';
import { ReferralCodeDebugPanel } from './ReferralCodeDebugPanel';
import { RegistrationID } from './RegistrationID';
import { ResetInstanceId } from './ResetInstanceId';
import { SectionFieldItem } from './SectionFieldItem';
import { SectionLoggerParityItem } from './SectionLoggerParityItem';
import { SectionPressItem } from './SectionPressItem';
import { SentryCrashSettings } from './SentryCrashSettings';
import { showDevOnlyPasswordDialog } from './showDevOnlyPasswordDialog';
import { SwapLiveActivityPanel } from './SwapLiveActivityPanel';
import { TestAccountsDevSetting } from './TestAccountsDevSetting';
import { useDevSettingsRecentItems } from './useDevSettingsRecentItems';

// The Earn phone design's phases, as PHONE-BUILD-PLAN numbers them
const KEYLESS_PHASE_DESCRIPTIONS: Record<EKeylessSunsetPhase, string> = {
  [EKeylessSunsetPhase.Active]: '正常使用 · 可新建和恢复',
  [EKeylessSunsetPhase.RecoveryOnly]: '过渡期 · 可恢复，不可新建',
  [EKeylessSunsetPhase.Retired]: '完全下线期 · 不可新建或恢复',
};

const EARN_PHONE_PHASE_TITLES: Record<IEarnPhonePhaseName, string> = {
  earnSheet: 'Phase 1 Earn 面板',
  sheets: 'Phase 2 取款、完成页、管理贷款、储备页',
  portfolio: 'Phase 3 My portfolio',
  home: 'Phase 4 首页 Earn tab',
  loans: 'Phase 5 Loans 面板和 Loans tab',
  guide: 'Phase 6 向导',
};

const LazyNavigationDiagnosticsSection = LazyLoad(async () => {
  const { NavigationDiagnosticsSection } =
    await import('./NavigationDiagnosticsSection');
  return { default: NavigationDiagnosticsSection };
});

// Loaded on demand so this dev-only diagnostics panel (and its bg RPC test
// harness) stays out of the statically-imported startup graph.
const LazyAsyncStorageDevSettings = LazyLoad(async () => {
  const { AsyncStorageDevSettings } = await import('./AsyncStorageDevSettings');
  return { default: AsyncStorageDevSettings };
});

const LazyCipherKeyValueDevSettings = LazyLoad(async () => {
  const { CipherKeyValueDevSettings } =
    await import('./CipherKeyValueDevSettings');
  return { default: CipherKeyValueDevSettings };
});

const LazyHardwareEip712DevSettings = LazyLoad(async () => {
  const { HardwareEip712DevSettings } =
    await import('./HardwareEip712DevSettings');
  return { default: HardwareEip712DevSettings };
});

const LazyNativeStorageRecoveryTestPanel = LazyLoad(async () => {
  const { NativeStorageRecoveryTestPanel } =
    await import('./NativeStorageRecoveryTestPanel');
  return { default: NativeStorageRecoveryTestPanel };
});

export { showDevOnlyPasswordDialog } from './showDevOnlyPasswordDialog';

const DevSettingsAccordionTrigger = ({
  title,
  description,
  icon,
  pinned,
  onTogglePin,
}: {
  title: string;
  description?: string;
  icon?: ComponentProps<typeof Icon>['name'];
  pinned?: boolean;
  onTogglePin?: () => void;
}) => (
  <Accordion.Trigger
    bg="$bgSubdued"
    borderBottomWidth={0}
    // borderTopWidth={0}
    borderLeftWidth={0}
    borderRightWidth={0}
  >
    {({ open }: { open: boolean }) => (
      <XStack justifyContent="space-between" alignItems="center">
        <XStack alignItems="center" gap="$3" flex={1}>
          {icon ? <Icon name={icon} color="$iconSubdued" /> : null}
          <YStack flex={1}>
            <SizableText textAlign="left" size="$bodyLgMedium">
              {title}
            </SizableText>
            {description || title ? (
              <SizableText textAlign="left" size="$bodyMd" color="$textSubdued">
                {description || title}
              </SizableText>
            ) : null}
          </YStack>
        </XStack>
        <XStack alignItems="center" gap="$1">
          {onTogglePin ? (
            <IconButton
              // Accordion.Trigger renders a native <button> on web; render the
              // pin control as a span to avoid invalid nested buttons.
              render="span"
              icon={pinned ? 'StarSolid' : 'StarOutline'}
              size="small"
              variant="tertiary"
              iconProps={{
                color: pinned ? '$iconActive' : '$iconSubdued',
              }}
              onPress={(e) => {
                e.stopPropagation();
                onTogglePin();
              }}
            />
          ) : null}
          <View
            transition="quick"
            animateOnly={ANIMATE_ONLY_TRANSFORM}
            rotate={open ? '0deg' : '-90deg'}
          >
            <Icon name="ChevronDownSmallOutline" color="$iconSubdued" />
          </View>
        </XStack>
      </XStack>
    )}
  </Accordion.Trigger>
);

function DevSettingsGroups({
  children,
  sectionKeys,
  searching,
}: {
  children: ReactNode;
  sectionKeys: string[];
  searching: boolean;
}) {
  const { sections, recent } = useDevSettingsRecentItems(children);
  return (
    <Accordion
      width="100%"
      type="multiple"
      defaultValue={
        searching ? sectionKeys : ['recent', ...sectionKeys.slice(0, 1)]
      }
      key={`${searching ? 'searching' : 'idle'}-${sectionKeys.join(',')}`}
    >
      {!searching && recent.length ? (
        <Accordion.Item value="recent" key="recent">
          <DevSettingsAccordionTrigger
            title="Recent Actions"
            description="最近操作的项目"
            icon="ClockTimeHistoryOutline"
          />
          <Accordion.HeightAnimator transition="quick">
            <Accordion.Content
              testID="dev-settings-recent-items"
              transition="quick"
              animateOnly={ANIMATE_ONLY_OPACITY}
              exitStyle={{ opacity: 0 }}
            >
              {recent}
            </Accordion.Content>
          </Accordion.HeightAnimator>
        </Accordion.Item>
      ) : null}
      {sections}
    </Accordion>
  );
}

function DevSettingsSavedSearchItem({
  searchText,
  removeLabel,
  onSelect,
  onRemove,
}: {
  searchText: string;
  removeLabel: string;
  onSelect: (value: string) => void;
  onRemove: (value: string) => void;
}) {
  const handleSelect = useCallback(() => {
    onSelect(searchText);
  }, [onSelect, searchText]);
  const handleRemove = useCallback(() => {
    onRemove(searchText);
  }, [onRemove, searchText]);

  return (
    <XStack
      maxWidth="100%"
      minWidth={0}
      alignItems="center"
      borderRadius="$2"
      bg="$bgStrong"
      overflow="hidden"
    >
      <Button
        size="small"
        variant="tertiary"
        icon="ClockTimeHistoryOutline"
        borderRadius="$0"
        minWidth={0}
        flexShrink={1}
        textEllipsis
        onPress={handleSelect}
      >
        {searchText}
      </Button>
      <IconButton
        icon="CrossedSmallOutline"
        iconSize="$4"
        size="small"
        variant="tertiary"
        m="$0"
        mr="$1"
        title={removeLabel}
        onPress={handleRemove}
      />
    </XStack>
  );
}

function getSearchableString(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function hasMatchingDevSettingsSearchItem(node: ReactNode, query: string) {
  if (!query) return true;

  let hasMatch = false;

  Children.forEach(node, (child) => {
    if (hasMatch || !isValidElement(child)) {
      return;
    }

    const props = child.props as {
      children?: ReactNode;
      keywords?: string;
      searchKeywords?: string;
      subtitle?: unknown;
      title?: unknown;
    };

    if (child.type === SearchFilterItem) {
      hasMatch = matchesDevSearchQuery(query, props.keywords);
      return;
    }

    if (child.type === SectionPressItem || child.type === SectionFieldItem) {
      hasMatch = matchesDevSearchQuery(
        query,
        getSearchableString(props.title),
        getSearchableString(props.subtitle),
        props.searchKeywords,
      );
      return;
    }

    if (props.children) {
      hasMatch = hasMatchingDevSettingsSearchItem(props.children, query);
    }
  });

  return hasMatch;
}

const TRADING_VIEW_KLINE_EMPTY_MOCK_INTERVAL_ITEMS: {
  label: string;
  value: ITradingViewKLineMockEmptyInterval;
}[] = [
  { label: '1 minute', value: '1m' },
  { label: '5 minutes', value: '5m' },
  { label: '15 minutes', value: '15m' },
  { label: '30 minutes', value: '30m' },
  { label: '1 hour', value: '1H' },
  { label: '4 hours', value: '4H' },
  { label: '1 day', value: '1D' },
  { label: '1 week', value: '1W' },
];

function getTradingViewKLineMockIntervalsText(
  intervals: ITradingViewKLineMockEmptyInterval[],
) {
  if (!intervals.length) {
    return '未选择周期';
  }

  const labelMap = new Map(
    TRADING_VIEW_KLINE_EMPTY_MOCK_INTERVAL_ITEMS.map((item) => [
      item.value,
      item.label,
    ]),
  );

  return intervals
    .map((interval) => labelMap.get(interval) ?? interval)
    .join(', ');
}

function TradingViewKLineEmptyMockIntervalsDialogContent({
  initialEnabled,
  initialValue,
  onConfirm,
}: {
  initialEnabled: boolean;
  initialValue: ITradingViewKLineMockEmptyInterval[];
  onConfirm: (params: {
    enabled: boolean;
    intervals: ITradingViewKLineMockEmptyInterval[];
  }) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [selectedIntervals, setSelectedIntervals] =
    useState<ITradingViewKLineMockEmptyInterval[]>(initialValue);
  const allIntervals = useMemo(
    () =>
      TRADING_VIEW_KLINE_EMPTY_MOCK_INTERVAL_ITEMS.map((item) => item.value),
    [],
  );
  const allSelected = selectedIntervals.length === allIntervals.length;

  const handleEnabledChange = useCallback(
    (checked: boolean) => {
      setEnabled(checked);

      if (checked && !selectedIntervals.length) {
        setSelectedIntervals(['1m']);
      }
    },
    [selectedIntervals.length],
  );

  const handleSelectAllChange = useCallback(
    (checked: ICheckedState) => {
      setSelectedIntervals(checked === true ? allIntervals : []);
    },
    [allIntervals],
  );

  const handleIntervalChange = useCallback(
    (interval: ITradingViewKLineMockEmptyInterval, checked: ICheckedState) => {
      setSelectedIntervals((prev) => {
        if (checked === true) {
          return prev.includes(interval) ? prev : [...prev, interval];
        }

        return prev.filter((item) => item !== interval);
      });
    },
    [],
  );

  const handleConfirm = useCallback(
    () =>
      onConfirm({
        enabled,
        intervals: selectedIntervals,
      }),
    [enabled, onConfirm, selectedIntervals],
  );

  return (
    <YStack gap="$3">
      <XStack alignItems="center" justifyContent="space-between" gap="$4">
        <YStack flex={1}>
          <SizableText size="$bodyMdMedium">启用 Mock</SizableText>
          <SizableText size="$bodySm" color="$textSubdued">
            开启后，命中的 K 线 history 请求会返回空数据
          </SizableText>
        </YStack>
        <Switch
          size={ESwitchSize.small}
          value={enabled}
          onChange={handleEnabledChange}
        />
      </XStack>
      {enabled ? (
        <>
          <Checkbox
            label="All intervals"
            value={allSelected}
            onChange={handleSelectAllChange}
          />
          <YStack gap="$2">
            {TRADING_VIEW_KLINE_EMPTY_MOCK_INTERVAL_ITEMS.map((item) => (
              <Checkbox
                key={item.value}
                label={item.label}
                value={selectedIntervals.includes(item.value)}
                onChange={(checked) => {
                  handleIntervalChange(item.value, checked);
                }}
              />
            ))}
          </YStack>
        </>
      ) : null}
      <Dialog.Footer
        showConfirmButton
        showCancelButton
        onConfirm={handleConfirm}
        confirmButtonProps={{
          disabled: enabled && selectedIntervals.length === 0,
        }}
      />
    </YStack>
  );
}

const PRIME_FREE_TRIAL_FEATURE_LABELS: Record<
  IPrimeFreeTrialFeatureId,
  string
> = {
  [EPrimeFeatures.BulkCopyAddresses]: '批量复制地址',
  [EPrimeFeatures.BulkSend]: '批量转账',
  [EPrimeFeatures.BulkRevoke]: '批量取消授权',
  [EPrimeFeatures.AddressRiskCheck]: '地址风险检查',
  [EPrimeFeatures.DAppTranslate]: 'AI 翻译',
};

function getPrimeFreeTrialFeatureLabels(
  featureIds: IPrimeFreeTrialFeatureId[],
) {
  return featureIds
    .map((featureId) => PRIME_FREE_TRIAL_FEATURE_LABELS[featureId])
    .join('、');
}

function PrimeFreeTrialResetDialogContent({
  onConfirm,
}: {
  onConfirm: (featureIds: IPrimeFreeTrialFeatureId[]) => Promise<void>;
}) {
  const [selectedFeatureIds, setSelectedFeatureIds] = useState<
    IPrimeFreeTrialFeatureId[]
  >(PRIME_FREE_TRIAL_FEATURE_IDS);
  const [user] = usePrimePersistAtom();
  const [{ quota }] = usePrimeFreeTrialAtom();
  const isLoggedIn = Boolean(user?.isLoggedIn && user?.isLoggedInOnServer);
  const isPrimeSubscriptionActive = Boolean(user?.primeSubscription?.isActive);
  const quotaOfUser = getPrimeFreeTrialQuotaOfUser({
    quota,
    onekeyUserId: user?.onekeyUserId,
  });

  useEffect(() => {
    void backgroundApiProxy.servicePrimeFreeTrial.refreshQuota({
      dedupe: true,
    });
  }, []);

  const getQuotaStatus = (
    featureId: IPrimeFreeTrialFeatureId,
  ): { text: string; badgeType: IBadgeType } => {
    if (!isLoggedIn) {
      return { text: '未登录 OneKey ID', badgeType: 'default' };
    }
    if (isPrimeSubscriptionActive) {
      return { text: 'Prime 不限次数', badgeType: 'info' };
    }
    const featureQuota = quotaOfUser?.features.find(
      (item) => item.featureId === featureId,
    );
    if (featureQuota) {
      const unit = featureQuota.unit === 'token' ? ' token' : ' 次';
      if (featureQuota.remaining <= 0) {
        return {
          text: `已用完 · 共 ${featureQuota.monthlyQuota}${unit}`,
          badgeType: 'critical',
        };
      }
      return {
        text: `可用 ${featureQuota.remaining} / 共 ${featureQuota.monthlyQuota}${unit}`,
        badgeType: 'success',
      };
    }
    // A loaded quota without this feature (or null) means it is not open.
    if (quotaOfUser !== undefined) {
      return { text: '未开放免费试用', badgeType: 'default' };
    }
    return quota.status === 'error'
      ? { text: '额度获取失败', badgeType: 'warning' }
      : { text: '加载中…', badgeType: 'default' };
  };
  let selectAllValue: ICheckedState = false;
  if (selectedFeatureIds.length === PRIME_FREE_TRIAL_FEATURE_IDS.length) {
    selectAllValue = true;
  } else if (selectedFeatureIds.length) {
    selectAllValue = 'indeterminate';
  }

  // The checkbox reports !value, which is false for 'indeterminate'; a
  // partial selection selects all instead.
  const handleSelectAllChange = useCallback(() => {
    setSelectedFeatureIds((prev) =>
      prev.length === PRIME_FREE_TRIAL_FEATURE_IDS.length
        ? []
        : PRIME_FREE_TRIAL_FEATURE_IDS,
    );
  }, []);

  const handleFeatureChange = useCallback(
    (featureId: IPrimeFreeTrialFeatureId, checked: ICheckedState) => {
      setSelectedFeatureIds((prev) =>
        // Keeps the order of PRIME_FREE_TRIAL_FEATURE_IDS.
        PRIME_FREE_TRIAL_FEATURE_IDS.filter((item) =>
          item === featureId ? checked === true : prev.includes(item),
        ),
      );
    },
    [],
  );

  const handleConfirm = useCallback(
    () => onConfirm(selectedFeatureIds),
    [onConfirm, selectedFeatureIds],
  );

  return (
    <YStack gap="$3">
      <Checkbox
        label="全选"
        value={selectAllValue}
        onChange={handleSelectAllChange}
      />
      <YStack gap="$2">
        {PRIME_FREE_TRIAL_FEATURE_IDS.map((featureId) => {
          const quotaStatus = getQuotaStatus(featureId);
          return (
            <XStack key={featureId} alignItems="center" gap="$3">
              <Checkbox
                label={PRIME_FREE_TRIAL_FEATURE_LABELS[featureId]}
                description={featureId}
                value={selectedFeatureIds.includes(featureId)}
                onChange={(checked) => {
                  handleFeatureChange(featureId, checked);
                }}
                containerProps={{ flex: 1 }}
                labelContainerProps={{ flex: 1 }}
              />
              <Badge badgeType={quotaStatus.badgeType} badgeSize="sm">
                {quotaStatus.text}
              </Badge>
            </XStack>
          );
        })}
      </YStack>
      <Dialog.Footer
        showConfirmButton
        showCancelButton
        onConfirm={handleConfirm}
        onConfirmText="重置"
        confirmButtonProps={{
          disabled: selectedFeatureIds.length === 0,
        }}
      />
    </YStack>
  );
}

async function resetPrimeFreeTrialUsage(
  featureIds: IPrimeFreeTrialFeatureId[],
) {
  try {
    const { failedFeatureIds, errorMessage } =
      await backgroundApiProxy.servicePrimeFreeTrial.devResetFreeTrialUsage({
        featureIds,
      });
    if (failedFeatureIds.length) {
      Toast.error({
        title: `重置失败：${getPrimeFreeTrialFeatureLabels(failedFeatureIds)}`,
        message: errorMessage,
      });
      return;
    }
    Toast.success({
      title: `已重置：${getPrimeFreeTrialFeatureLabels(featureIds)}`,
    });
  } catch (error) {
    Toast.error({
      title: '重置失败',
      message: (error as Error | undefined)?.message,
    });
  }
}

const BaseDevSettingsSection = () => {
  const [settings] = useSettingsPersistAtom();
  const [primeUserInfo] = usePrimePersistAtom();
  const [devSettings, setDevSettings] = useDevSettingsPersistAtom();
  const keylessSunset = resolveKeylessSunsetConfig(
    settings?.keylessSunsetConfig,
    devSettings,
  );
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { copyText } = useClipboard();
  const { loginOneKeyIdWithLegacyEmail } = useOneKeyAuth();
  const openLocalMigration = useOpenLocalMigration();
  const { run: runIdentityExit } = useIdentityExitFlow();
  const injectingUnknownAvatarRef = useRef(false);
  const handleInjectUnknownWalletAvatar = useCallback(async () => {
    if (!devSettings.enabled || injectingUnknownAvatarRef.current) return;
    injectingUnknownAvatarRef.current = true;
    try {
      const name = 'QA Unknown Avatar';
      const { serviceAccount } = backgroundApiProxy;
      const { wallets } = await serviceAccount.getWallets({
        ignoreEmptySingletonWalletAccounts: true,
      });
      const getFixtureWallet = (items: typeof wallets) => {
        const matches = items.filter(
          (item) =>
            item.associatedDeviceInfo?.deviceId ===
            DEV_UNKNOWN_AVATAR_DEVICE_ID,
        );
        const candidate = matches[0];
        if (
          matches.length > 1 ||
          (candidate &&
            (!candidate.isMocked ||
              !accountUtils.isQrWallet({ walletId: candidate.id }) ||
              accountUtils.isHwHiddenWallet({ wallet: candidate }) ||
              candidate.accounts.length > 0)) ||
          (!candidate && items.some((item) => item.name === name))
        ) {
          throw new OneKeyLocalError(
            '测试钱包身份冲突或不是空模拟钱包，已停止注入',
          );
        }
        return candidate;
      };
      let wallet = getFixtureWallet(wallets);
      if (!wallet) {
        await serviceAccount.createQrWallet({
          qrDevice: {
            deviceId: DEV_UNKNOWN_AVATAR_DEVICE_ID,
            name,
            deviceType: EDeviceType.Pro,
            xfp: '',
            version: '1',
            buildBy: 'multiAccounts',
          },
          airGapAccounts: [],
          isMockedStandardHwWallet: true,
        });
        const { wallets: createdWallets } = await serviceAccount.getWallets({
          ignoreEmptySingletonWalletAccounts: true,
        });
        wallet = getFixtureWallet(createdWallets);
        if (!wallet) {
          throw new OneKeyLocalError('未找到已创建的测试钱包，已停止注入');
        }
      }
      await serviceAccount.setWalletNameAndAvatar({
        walletId: wallet.id,
        avatar: { img: EDeviceType.Unknown },
        skipSaveLocalSyncItem: true,
      });
      const { wallets: updatedWallets } = await serviceAccount.getWallets({
        ignoreEmptySingletonWalletAccounts: true,
      });
      const saved = updatedWallets.find((item) => item.id === wallet.id);
      if (saved?.avatarInfo?.img !== EDeviceType.Unknown) {
        Toast.error({ title: '测试头像被自动修正，脏数据未保留' });
        return;
      }
      Toast.success({
        title: '已注入 QA Unknown Avatar，请打开钱包选择器验证',
      });
    } catch (error) {
      Toast.error({
        title: error instanceof Error ? error.message : '注入测试头像失败',
      });
    } finally {
      injectingUnknownAvatarRef.current = false;
    }
  }, [devSettings.enabled]);
  const localTradingViewUrlSubtitle = platformEnv.isNativeAndroid
    ? 'http://10.0.2.2:5173/'
    : 'http://localhost:5173/';
  const mockTradingViewKLineEmptyEnabled =
    devSettings.settings?.mockTradingViewKLineEmptyEnabled ?? false;
  const rawMockTradingViewKLineEmptyIntervals =
    devSettings.settings?.mockTradingViewKLineEmptyIntervals;
  const mockTradingViewKLineEmptyIntervals = useMemo(
    () => rawMockTradingViewKLineEmptyIntervals ?? [],
    [rawMockTradingViewKLineEmptyIntervals],
  );
  const mockTradingViewKLineEmptyIntervalsText = useMemo(
    () =>
      getTradingViewKLineMockIntervalsText(mockTradingViewKLineEmptyIntervals),
    [mockTradingViewKLineEmptyIntervals],
  );
  const mockTradingViewKLineEmptySubtitle = mockTradingViewKLineEmptyEnabled
    ? mockTradingViewKLineEmptyIntervalsText
    : '已关闭';
  const networkThrottleEnabled = getDevSettingsNetworkThrottleEnabled(
    devSettings,
    Boolean(platformEnv.isDesktop || platformEnv.isNative),
  );

  useEffect(() => {
    if (!platformEnv.isDesktop) {
      return;
    }
    void globalThis.desktopApiProxy?.dev
      ?.getNetworkThrottle?.()
      .then((config) => {
        const enabled = !!config.enabled;
        setDevSettings((prev) => {
          if (prev.settings?.networkThrottleEnabled === enabled) {
            return prev;
          }
          return {
            ...prev,
            settings: {
              ...prev.settings,
              networkThrottleEnabled: enabled,
            },
          };
        });
      })
      .catch(() => undefined);
  }, [setDevSettings]);

  const handleNetworkThrottleChange = useCallback(
    async (enabled: boolean) => {
      if (!devSettings.enabled) {
        Toast.error({
          title: 'Enable developer mode first',
        });
        return;
      }
      try {
        const actualEnabled = Boolean(
          await backgroundApiProxy.serviceDevSetting.updateDevSetting(
            'networkThrottleEnabled',
            enabled,
          ),
        );
        Toast.success({
          title: actualEnabled
            ? 'Slow 4G enabled'
            : 'Network throttle disabled',
        });
      } catch {
        Toast.error({
          title: 'Failed to update network throttle',
        });
      }
    },
    [devSettings.enabled],
  );

  const handleDevModeOnChange = useCallback(() => {
    Dialog.show({
      title: '关闭开发者模式',
      onConfirm: async ({ close }) => {
        await close();
        if (devSettings.enabled && devSettings.settings?.enableTestEndpoint) {
          const result = await runIdentityExit(
            { type: 'switchEnvironment', scene: 'devSettings' },
            { skipConfirmation: true },
          );
          if (result.status !== 'completed') {
            return;
          }
        }
        try {
          await backgroundApiProxy.serviceDevSetting.switchDevMode(false);
          if (
            devSettings.enabled &&
            (devSettings.settings?.enableTestEndpoint ||
              devSettings.settings?.usePrimeHostedCardCheckout)
          ) {
            setTimeout(() => {
              void backgroundApiProxy.serviceApp.restartApp();
            }, 300);
          }
        } catch {
          Toast.error({
            title: 'Failed to disable developer mode',
          });
        } finally {
          if (platformEnv.isDesktop) {
            await globalThis?.desktopApiProxy?.dev
              ?.changeDevTools(false)
              .catch(() => undefined);
          }
        }
      },
    });
  }, [
    devSettings.enabled,
    devSettings.settings?.enableTestEndpoint,
    devSettings.settings?.usePrimeHostedCardCheckout,
    runIdentityExit,
  ]);

  const handlePrimeCardCheckoutSettingChange = useCallback(() => {
    // SectionFieldItem invokes this only after persisting the new setting.
    void backgroundApiProxy.serviceApp.restartApp({
      reason: 'primeCardCheckoutSettingChanged',
    });
  }, []);

  const handleOpenDevTools = useCallback(() => {
    showDevOnlyPasswordDialog({
      title: 'Danger Zone: Open Chrome DevTools',
      onConfirm: async () => {
        void globalThis?.desktopApiProxy?.dev?.changeDevTools(true);
      },
    });
  }, []);

  const handleOpenLocalSecretEnvelopeSelfTest = useCallback(() => {
    navigation.push(
      EModalSettingRoutes.SettingDevLocalSecretEnvelopeSelfTestModal,
      { testKind: 'debug' },
    );
  }, [navigation]);

  const handleOpenLocalSecretEnvelopeRestoreSelfTest = useCallback(() => {
    navigation.push(
      EModalSettingRoutes.SettingDevLocalSecretEnvelopeSelfTestModal,
      { testKind: 'restore' },
    );
  }, [navigation]);

  const handleOpenLocalSecretEnvelopeMigrationDiagnostic = useCallback(() => {
    navigation.push(
      EModalSettingRoutes.SettingDevLocalSecretEnvelopeSelfTestModal,
      { testKind: 'diagnostic' },
    );
  }, [navigation]);

  const canSimulateWalletKeyLoss =
    devSettings.enabled && isLocalSecretEnvelopeKeyLossDevBuild();
  const handleSimulateLocalSecretEnvelopeCredentialKeyLoss = useCallback(() => {
    if (!canSimulateWalletKeyLoss) return;
    showDevOnlyPasswordDialog({
      title: 'Simulate a New Device for All Wallets',
      description:
        'This permanently deletes eligible local LSE keys for all existing wallets in this development app. Wallet records stay in place. Use test wallets you can re-import with their original recovery material.',
      confirmText: 'Delete Device Keys',
      confirmButtonProps: {
        testID: SettingTestIDs.localSecretEnvelopeSimulateKeyLossConfirm,
      },
      onConfirm: async (params) => {
        const result =
          await backgroundApiProxy.serviceE2E.simulateLocalSecretEnvelopeCredentialKeyLoss(
            params,
          );
        Dialog.show({
          title: 'New Device Simulation Results',
          description: `${result.affectedWalletCount} of ${result.walletCount} LSE wallets affected. ${result.skippedWalletCount} skipped. ${result.deletedKeyCount} keys deleted, ${result.protectedKeyCount} shared keys preserved, ${result.failedKeyCount} deletions failed.${result.stopped ? ' Deletion stopped when local state changed.' : ''}`,
          showCancelButton: false,
        });
      },
    });
  }, [canSimulateWalletKeyLoss]);

  const handleTriggerReferralBindGuardIn10s = useCallback(() => {
    Toast.message({
      title: 'Referral bind guard will trigger in 10s.',
      message: 'Open a dialog or modal now, then wait for the referral flow.',
    });
    globalThis.setTimeout(() => {
      void navigateToReferralLanding({
        code: 'DEV_REFERRAL_TEST',
        page: 'perps',
        fromDeepLink: true,
      });
    }, 10_000);
  }, []);

  const handleLegacyOneKeyIdEmailLogin = useCallback(() => {
    void loginOneKeyIdWithLegacyEmail({
      toOneKeyIdPageOnLoginSuccess: true,
    });
  }, [loginOneKeyIdWithLegacyEmail]);

  const handleOpenMockTradingViewKLineEmptyIntervalsDialog = useCallback(() => {
    Dialog.show({
      title: 'Mock 空 K 线周期',
      description: '选择一个或多个周期，命中后 history 请求会返回空数据。',
      renderContent: (
        <TradingViewKLineEmptyMockIntervalsDialogContent
          initialEnabled={mockTradingViewKLineEmptyEnabled}
          initialValue={mockTradingViewKLineEmptyIntervals}
          onConfirm={async ({ enabled, intervals }) => {
            await backgroundApiProxy.serviceDevSetting.updateDevSetting(
              'mockTradingViewKLineEmptyEnabled',
              enabled,
            );
            await backgroundApiProxy.serviceDevSetting.updateDevSetting(
              'mockTradingViewKLineEmptyIntervals',
              intervals,
            );
          }}
        />
      ),
    });
  }, [mockTradingViewKLineEmptyEnabled, mockTradingViewKLineEmptyIntervals]);

  const handleOpenPrimeFreeTrialResetDialog = useCallback(() => {
    Dialog.show({
      title: '重置 Prime 免费试用次数',
      description:
        '选择要重置的功能，重置当前 OneKey ID 的本月免费次数，仅测试环境生效。',
      renderContent: (
        <PrimeFreeTrialResetDialogContent
          onConfirm={resetPrimeFreeTrialUsage}
        />
      ),
    });
  }, []);

  const handleRemovePrimeForTest = useCallback(() => {
    const expectedOneKeyUserId = primeUserInfo.onekeyUserId;
    if (!primeUserInfo.isLoggedIn || !expectedOneKeyUserId) {
      Toast.error({ title: '请先登录 OneKey ID' });
      return;
    }
    showDevOnlyPasswordDialog({
      title: '移除 Prime 权益',
      description:
        '确认移除当前 OneKey ID 的 Prime 权益，以便重新测试付款？仅测试环境的 onekey.so 邮箱和白名单邮箱有效，账号资格由服务端校验。',
      confirmButtonProps: {
        testID: 'dev-settings-remove-prime-confirm',
      },
      onConfirm: async (params) => {
        await backgroundApiProxy.servicePrime.apiRemovePrimeForTest(params, {
          expectedOneKeyUserId,
        });
        Toast.success({ title: 'Prime 权益已移除，可重新测试付款' });
      },
    });
  }, [primeUserInfo.isLoggedIn, primeUserInfo.onekeyUserId]);

  const forceIntoRTL = useCallback(() => {
    I18nManager.forceRTL(!I18nManager.isRTL);
    void backgroundApiProxy.serviceApp.restartApp();
  }, []);

  const { activeAccount } = useActiveAccount({ num: 0 });

  const { navigationToMessageConfirmAsync } = useSignatureConfirm({
    accountId: activeAccount.account?.id ?? '',
    networkId: activeAccount.network?.id ?? '',
  });
  const handleSignMessage = useCallback(() => {
    Dialog.show({
      title: 'Sign Message',
      description: 'Sign Message',
      renderContent: (
        <Dialog.Form formProps={{ values: { message: '123' } }}>
          <Dialog.FormField
            name="message"
            rules={{
              required: { value: true, message: 'message is required.' },
            }}
          >
            <TextAreaInput placeholder="message" />
          </Dialog.FormField>
        </Dialog.Form>
      ),
      onConfirm: async ({ getForm, close }) => {
        const form = getForm();
        const unsignedMessage = form?.getValues()?.message;
        await close();
        const signedMessage = await navigationToMessageConfirmAsync({
          accountId: activeAccount.account?.id ?? '',
          networkId: activeAccount.network?.id ?? '',
          unsignedMessage: {
            type: EMessageTypesBtc.ECDSA,
            message: unsignedMessage,
            sigOptions: {
              noScriptType: true,
            },
            payload: {
              isFromDApp: false,
            },
          },
          walletInternalSign: true,
          sameModal: false,
          skipBackupCheck: true,
        });
        copyText(signedMessage);
        console.log(signedMessage);
        Dialog.show({
          title: 'Signed Message',
          description: signedMessage,
        });
      },
    });
  }, [
    activeAccount.account?.id,
    activeAccount.network?.id,
    copyText,
    navigationToMessageConfirmAsync,
  ]);

  const inPageDialog = useInPageDialog();

  // ---------------------------------------------------------------------------
  // Search, pin, and history (MMKV sync read/write for instant restore)
  // ---------------------------------------------------------------------------
  const PINNED_STORAGE_KEY = 'onekey_dev_settings_pinned_sections';

  const [searchText, setSearchText] = useState('');
  const debouncedSearchText = useDebounce(searchText, 300);
  const normalizedSearchText = (searchText.trim() ? debouncedSearchText : '')
    .toLowerCase()
    .trim();
  const [pinnedSections, setPinnedSections] = useState<string[]>(() => {
    try {
      const raw = appStorage.syncStorage.getString(PINNED_STORAGE_KEY as any);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const togglePin = useCallback((sectionKey: string) => {
    setPinnedSections((prev) => {
      const next = prev.includes(sectionKey)
        ? prev.filter((k) => k !== sectionKey)
        : [...prev, sectionKey];
      void appStorage.syncStorage.set(
        PINNED_STORAGE_KEY as any,
        JSON.stringify(next),
      );
      return next;
    });
  }, []);

  const [devSettingsSearchHistory, setDevSettingsSearchHistory] = useState<
    string[]
  >(() => {
    try {
      return parseDevSettingsSearchHistory(
        appStorage.syncStorage.getString(
          EAppSyncStorageKeys.onekey_dev_settings_search_history,
        ),
      );
    } catch {
      return [];
    }
  });
  const devSettingsSearchHistoryRef = useRef(devSettingsSearchHistory);
  const persistDevSettingsSearchHistory = useCallback((next: string[]) => {
    devSettingsSearchHistoryRef.current = next;
    void appStorage.syncStorage.set(
      EAppSyncStorageKeys.onekey_dev_settings_search_history,
      JSON.stringify(next),
    );
    setDevSettingsSearchHistory(next);
  }, []);
  const handleSaveSearch = useCallback(() => {
    const nextSearchText = searchText.trim();
    if (!nextSearchText) {
      return;
    }
    persistDevSettingsSearchHistory(
      addDevSettingsSearchHistoryItem(
        devSettingsSearchHistoryRef.current,
        nextSearchText,
      ),
    );
  }, [persistDevSettingsSearchHistory, searchText]);
  const handleSelectSavedSearch = useCallback((value: string) => {
    setSearchText(value);
  }, []);
  const handleRemoveSavedSearch = useCallback(
    (value: string) => {
      persistDevSettingsSearchHistory(
        removeDevSettingsSearchHistoryItem(
          devSettingsSearchHistoryRef.current,
          value,
        ),
      );
    },
    [persistDevSettingsSearchHistory],
  );

  const sectionMeta: {
    key: string;
    title: string;
    description: string;
    keywords?: string;
  }[] = useMemo(
    () => [
      {
        key: 'basic',
        title: 'Basic Info',
        description: '基本信息',
        keywords:
          '关闭开发者模式 启用测试网络节点 API Endpoint Management Switch web mode InstanceId BuildHash platformEnv Chrome DevTools Print Env Path USB通信方式 Device Info 设备信息 Copy Log Path Persist all logs 日志落盘',
      },
      {
        key: 'devtools',
        title: 'Dev Tools & Dev Settings',
        description: '开发者工具 开发环境设置',
        keywords:
          '模拟 HD 钱包创建与 App 重置故障 故障注入 Reset App OK-67292 OK-67382 模拟本地备份手动恢复场景 本地备份 手动恢复 backupAccount wallet-migration-block OK-68534 开发者悬浮窗 RTL 禁止桌面快捷键 Desktop Slow 4G Native iOS Android Network Throttle latency 弱网 慢网 禁用IP直连 强制使用IP请求 SNI Queue Abort QA Local Secret Envelope LSE CryptoKey secureStorage keychain IndexedDB Self-Test Restore Cloud Backup Prime Transfer Reset IP Table Cache Check Network info NotificationDevSettings Notification Payload Test Live Activity Demo 灵动岛 实时活动 AsyncStorageDevSettings NativeStorageRecoveryTests MMKV Storage recovery migration repair AppNotificationBadge 角标 V4MigrationDevSettings Haptics Image',
      },
      {
        key: 'appUpdate',
        title: 'App & Firmware Updates',
        description: 'App update JS bundle firmware update',
        keywords:
          'App Update Test Simulate update failures JS Bundle Manager Manage and switch JS bundles Force Check Updates Firmware Update Dev Settings App/Bundle Update Status download progress strategy pending task bundle commit version branch hash 热更新 更新状态',
      },
      {
        key: 'performance',
        title: 'Performance & Crash & Error & Unit Tests',
        description: '性能 崩溃 错误 单元测试',
        keywords:
          'Performance Monitor UI FPS JS FPS 性能监控 DebugRenderTracker 组件渲染高亮 Perps渲染统计 Bg Api 可序列化检测 Analytics Dev Unit Tests Show Recovery Page crash counter CPU Watchdog Burn long task unresponsive severe mild',
      },
      {
        key: 'navigation',
        title: 'Navigation Diagnostics',
        description: 'Navigation rootState tabNavigator 排查',
        keywords: 'navigation rootstate rootnavigationref tabnavigator router',
      },
      {
        key: 'data',
        title: 'Data Management',
        description: '数据重置 清理 导出',
        keywords:
          '清空Market收藏数据 WatchList Mock Market Banner Data Discovery Search Factors Browser Search QA Export Analysis 联想 因素 分析 Clear App Data E2E Clear Discovery Data Clear Address Book Data Clear Wallets Accounts Data Clear Password Clear History Clear Settings Clear Wallet Connect Sessions Clear HD Wallet Hash XFP Clear Last DB Backup Timestamp Clear Cached Password Reset Spotlight Reset Invite Code Reset Hidden Sites Floating icon',
      },
      {
        key: 'webview',
        title: 'Webview & WebEmbed & TrandingView',
        description: 'Webview WebEmbed TrandingView',
        keywords:
          'WebEmbedDevConfig 禁止WebEmbedApi Electron Webview调试工具 Enable Native Webview Debugging check webview version 使用本地TradingView URL TradingViewNative 事件日志 event log',
      },
      {
        key: 'galleries',
        title: 'UI Galleries',
        description: 'UI Galleries',
        keywords:
          'Hardware Derivation Path Test 硬件 派生路径 签名 OK-66332 DesktopApiProxy Test PerpGallery CryptoGallery SesGallery SES lockdown harden AuthGallery KeylessWalletGallery KeylessMigrationGallery StorageGallery CloudBackupGallery',
      },
      {
        key: 'account',
        title: 'Account & Wallet & Prime & Network',
        description: '账户 钱包 Prime 链和网络',
        keywords:
          '允许添加相同助记词HD钱包 启用Keyless调试信息 启用Keyless云端同步 允许重置Keyless钱包 Referral Bind Guard 10s Test Add ServerNetwork Test Data Create 1000 Wallets Accounts Large Data NativeList 性能 压力测试 unknown 头像 脏数据 QA Unknown Avatar 开启Prime 开启Prime Sandbox付款 Prime信用卡外链支付 RevenueCat Purchase Link hosted checkout 外部链接 切换到故障版本的Stripe.js 旧版 fallback iframe 加载失败 重置Prime免费试用次数 移除Prime权益 remove entitlement subscription In-App-Purchase Mac 内购 首页导出私钥临时入口 Export Accounts Data',
      },
      {
        key: 'transaction',
        title: 'Transaction & Signature',
        description: '交易 签名',
        keywords:
          'Sign Message 禁用Solana交易优先费 模拟交易费过高 始终只签名不广播 严格的签名Alert展示 signTypedData',
      },
    ],
    [],
  );

  const visibleSectionKeys = useMemo(() => {
    const keys = sectionMeta.map((s) => s.key);
    // Sort: pinned first
    const pinSet = new Set(pinnedSections);
    keys.sort((a, b) => {
      const ap = pinSet.has(a) ? 0 : 1;
      const bp = pinSet.has(b) ? 0 : 1;
      return ap - bp;
    });
    return keys;
  }, [sectionMeta, pinnedSections]);

  if (!devSettings.enabled) {
    return null;
  }

  return (
    <Section
      title={intl.formatMessage({ id: ETranslations.global_dev_mode })}
      titleProps={{ color: '$textCritical' }}
    >
      {devSettingsSearchHistory.length ? (
        <YStack px="$3" pb="$2" gap="$2">
          <SizableText size="$bodySmMedium" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.global_recent_searched })}
          </SizableText>
          <XStack gap="$2" flexWrap="wrap">
            {devSettingsSearchHistory.map((savedSearchText) => (
              <DevSettingsSavedSearchItem
                key={savedSearchText}
                searchText={savedSearchText}
                removeLabel={intl.formatMessage({
                  id: ETranslations.global_remove,
                })}
                onSelect={handleSelectSavedSearch}
                onRemove={handleRemoveSavedSearch}
              />
            ))}
          </XStack>
        </YStack>
      ) : null}
      {/* Search bar */}
      <Stack px="$3" pb="$2">
        <Stack position="relative">
          <Input
            testID="dev-settings-search-input"
            placeholder="Search sections and items..."
            value={searchText}
            onChangeText={setSearchText}
            leftIconName="SearchOutline"
            containerProps={{ width: '100%' }}
            InputComponentStyle={{ pr: '$10' }}
          />
          <IconButton
            testID="dev-settings-search-save"
            position="absolute"
            top="$1"
            right="$1"
            m="$0"
            size="small"
            variant="tertiary"
            icon="BookmarkPlusOutline"
            disabled={!searchText.trim()}
            title={intl.formatMessage({ id: ETranslations.action_save })}
            onPress={handleSaveSearch}
          />
        </Stack>
      </Stack>
      {normalizedSearchText ? (
        <BundleCommitSearch searchText={debouncedSearchText} />
      ) : null}
      <DevSettingsGroups
        sectionKeys={visibleSectionKeys}
        searching={!!normalizedSearchText}
      >
        {visibleSectionKeys.map((sectionKey) => {
          const isPinned = pinnedSections.includes(sectionKey);
          const pinProps = {
            pinned: isPinned,
            onTogglePin: () => togglePin(sectionKey),
          };
          const wrapWithSearch = (node: React.ReactNode) =>
            normalizedSearchText &&
            !hasMatchingDevSettingsSearchItem(
              node,
              normalizedSearchText,
            ) ? null : (
              <DevSettingsSearchProvider
                key={sectionKey}
                value={normalizedSearchText}
              >
                {node}
              </DevSettingsSearchProvider>
            );
          switch (sectionKey) {
            case 'basic':
              return wrapWithSearch(
                <Accordion.Item value="basic" key="basic">
                  <DevSettingsAccordionTrigger
                    title="Basic Info"
                    description="基本信息"
                    icon="InfoCircleOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      <SectionPressItem
                        icon="PowerOutline"
                        title="关闭开发者模式"
                        onPress={handleDevModeOnChange}
                      />

                      <SectionFieldItem
                        icon="ServerOutline"
                        name="enableTestEndpoint"
                        testID="dev-settings-api-environment"
                        title="启用 OneKey 测试网络节点"
                        subtitle={
                          devSettings.settings?.enableTestEndpoint
                            ? ONEKEY_TEST_API_HOST
                            : ONEKEY_API_HOST
                        }
                      >
                        <Switch
                          size={ESwitchSize.small}
                          testID="dev-settings-api-environment-switch"
                        />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="CurrencyDollarOutline"
                        name="ignoreReviewControl"
                        title="忽略远端入口开关，强制显示 Buy/Sell"
                        subtitle={
                          devSettings.settings?.ignoreReviewControl
                            ? '已强制显示被远端开关隐藏的 Buy/Sell 等入口'
                            : '远端开关关闭时会隐藏 Buy/Sell 等入口（默认关闭，需手动开启）'
                        }
                        searchKeywords="buy sell fiat visibility 出入金 入口"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="LabOutline"
                        name="forceEarnClientFeatures"
                        title="强制开启 Earn 新接口（EARN_CLIENT_FEATURES）"
                        subtitle={
                          devSettings.settings?.forceEarnClientFeatures
                            ? '已强制请求 Total earned、代付资格、APY 范围和取款方式接口，忽略远端开关'
                            : '按远端 EARN_CLIENT_FEATURES 开关决定是否请求（默认）'
                        }
                        searchKeywords="earn total earned sponsor eligibility apy range withdraw ways EARN_CLIENT_FEATURES 累计收益 代付"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="GasOutline"
                        name="disableSwapGasAccountApproveSequence"
                        title="关闭 Swap approve + swap 的 Gas Account 批量赞助"
                        subtitle={
                          devSettings.settings
                            ?.disableSwapGasAccountApproveSequence
                            ? '已关闭：需要先授权的兑换按普通批量估费，自付网络费'
                            : '默认开启：需要先授权的兑换会向批量估费请求 Gas Account 赞助（OK-68612）'
                        }
                        searchKeywords="gas account sponsor approve swap batch estimate-fee-batch 赞助 批量估费 授权"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      {EARN_PHONE_PHASES.map((phase) => {
                        const override =
                          devSettings.settings?.earnPhonePhases?.[phase];
                        const releaseOn = EARN_PHONE_ROLLOUT[phase];
                        const needs = EARN_PHONE_PHASE_NEEDS[phase];
                        const needsNote = needs
                          ? `；需要同时打开：${needs
                              .map((needed) => EARN_PHONE_PHASE_TITLES[needed])
                              .join('、')}`
                          : '';
                        return (
                          <SectionPressItem
                            key={phase}
                            icon="LabOutline"
                            title={`Earn 手机设计：${EARN_PHONE_PHASE_TITLES[phase]}`}
                            subtitle={`${
                              override === undefined
                                ? `跟随本版本（${releaseOn ? '开' : '关'}）`
                                : `已覆盖为${override ? '开' : '关'}，本版本默认${
                                    releaseOn ? '开' : '关'
                                  }`
                            }${needsNote}`}
                            searchKeywords={`earn phone rollout phase ${phase} 手机 阶段 开关`}
                            drillIn={false}
                          >
                            <Switch
                              size={ESwitchSize.small}
                              value={isEarnPhonePhaseOn(
                                phase,
                                devSettings.settings?.earnPhonePhases,
                              )}
                              onChange={(value: boolean) => {
                                void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                                  'earnPhonePhases',
                                  {
                                    ...devSettings.settings?.earnPhonePhases,
                                    [phase]: value,
                                  },
                                );
                              }}
                            />
                          </SectionPressItem>
                        );
                      })}
                      {devSettings.settings?.earnPhonePhases ? (
                        <SectionPressItem
                          icon="RefreshCcwOutline"
                          title="Earn 手机设计：恢复本版本的阶段开关"
                          searchKeywords="earn phone rollout phase reset 手机 阶段 恢复"
                          onPress={() => {
                            void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                              'earnPhonePhases',
                              undefined,
                            );
                          }}
                        />
                      ) : null}
                      <SectionFieldItem
                        icon="ShieldOutline"
                        name="disableIpTableFailover"
                        title="禁用 IP 快速故障切换"
                        subtitle={
                          devSettings.settings?.disableIpTableFailover
                            ? '域名失败时不自动切换到 IP'
                            : '域名连续失败时自动切换到 IP (默认)'
                        }
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionPressItem
                        icon="ApiConnectionOutline"
                        title="API Endpoint Management"
                        onPress={() => {
                          showApiEndpointDialog();
                        }}
                      />
                      {platformEnv.isWeb ? (
                        <SearchFilterItem keywords="Switch web mode dapp wallet">
                          <ListItem
                            icon="SwitchHorOutline"
                            drillIn
                            onPress={() => {
                              switchWebDappMode();
                              globalThis.location.reload();
                            }}
                            title="Switch web mode"
                            subtitle={`Current: ${
                              isWebInDappMode() ? 'dapp' : 'wallet'
                            } mode`}
                            titleProps={{ color: '$textCritical' }}
                          />
                        </SearchFilterItem>
                      ) : null}
                      <SearchFilterItem keywords="AutoJump 自动跳转">
                        <AutoJumpSetting />
                      </SearchFilterItem>
                      <SectionPressItem
                        icon="InfoCircleOutline"
                        copyable
                        title={settings.instanceId}
                        subtitle="InstanceId"
                      />

                      {platformEnv.githubSHA ? (
                        <SectionPressItem
                          icon="CodeOutline"
                          copyable
                          title={platformEnv.githubSHA}
                          subtitle="BuildHash"
                        />
                      ) : null}

                      <SectionPressItem
                        icon="CodeOutline"
                        title="platformEnv"
                        onPress={async () => {
                          const bundleStartTime =
                            typeof __BUNDLE_START_TIME__ !== 'undefined'
                              ? __BUNDLE_START_TIME__
                              : 0;
                          const { getDevicePerformanceProfile } =
                            await import('@onekeyhq/shared/src/performance/devicePerformanceTier');
                          Dialog.debugMessage({
                            debugMessage: {
                              devicePerformanceProfile:
                                getDevicePerformanceProfile(),
                              startupTimeAt:
                                await LaunchOptionsManager.getStartupTimeAt(),
                              jsReadyTimeAt:
                                await LaunchOptionsManager.getJSReadyTimeAt(),
                              uiVisibleTimeAt:
                                await LaunchOptionsManager.getUIVisibleTimeAt(),
                              jsReadyTime:
                                await LaunchOptionsManager.getJSReadyTime(),
                              uiVisibleTime:
                                await LaunchOptionsManager.getUIVisibleTime(),
                              bundleStartTime:
                                await LaunchOptionsManager.getBundleStartTime(),
                              jsReadyFromPerformanceNow:
                                await LaunchOptionsManager.getJsReadyFromPerformanceNow(),
                              appWillMountFromPerformanceNow:
                                (globalThis.$$onekeyAppWillMountFromPerformanceNow ||
                                  0) - bundleStartTime,
                              uiVisibleFromPerformanceNow:
                                await LaunchOptionsManager.getUIVisibleFromPerformanceNow(),
                              deskChannel: globalThis?.desktopApi?.deskChannel,
                              arch: globalThis?.desktopApi?.arch,
                              platform: globalThis?.desktopApi?.platform,
                              channel: globalThis?.desktopApi?.channel,
                              isMas: globalThis?.desktopApi?.isMas,
                              systemVersion:
                                globalThis?.desktopApi?.systemVersion,
                              isDualScreenDevice: isDualScreenDevice(),
                              isRawSpanning: isRawSpanning(),
                              isSpanning: isSpanning(),
                              ...platformEnv,
                            },
                          });
                        }}
                      />
                      {platformEnv.isNative ? (
                        <SearchFilterItem keywords="ble bluetooth peripheral serviceUUIDs 蓝牙 已连接设备 dump">
                          <SectionPressItem
                            icon="CodeOutline"
                            title="Dump connected BLE peripherals"
                            subtitle="打印已连接设备的 serviceUUIDs(需 0.1.6 + 重新编译)"
                            onPress={async () => {
                              const { default: bleManager } =
                                await import('@onekeyhq/shared/src/hardware/bleManager');
                              const peripherals =
                                await bleManager.getConnectedPeripheralsDebug();
                              Dialog.debugMessage({
                                debugMessage: {
                                  count: peripherals.length,
                                  peripherals,
                                },
                              });
                            }}
                          />
                        </SearchFilterItem>
                      ) : null}
                      <SearchFilterItem keywords="RegistrationID 推送注册">
                        <RegistrationID />
                      </SearchFilterItem>
                      <SearchFilterItem keywords="DeviceToken 设备令牌">
                        <DeviceToken />
                      </SearchFilterItem>
                      <SearchFilterItem keywords="Apple Ads Attribution Token">
                        <AppleAdsToken />
                      </SearchFilterItem>
                      {platformEnv.isDesktop ? (
                        <>
                          <SectionPressItem
                            icon="ChromeBrand"
                            title="Open Chrome DevTools in Desktop"
                            subtitle="启用后可以使用快捷键 ⌥⌘I (macOS) / Ctrl+Shift+I 开启主窗口调试工具，⌥⇧⌘I / Ctrl+Alt+Shift+I 开启当前 WebView 调试工具"
                            onPress={handleOpenDevTools}
                          />
                          <SectionPressItem
                            icon="FolderOutline"
                            title="Print Env Path in Desktop"
                            subtitle="getEnvPath()"
                            onPress={async () => {
                              const envPath =
                                await globalThis?.desktopApiProxy?.system?.getEnvPath?.();
                              console.log(envPath);
                              Dialog.show({
                                title: 'getEnvPath',
                                description: JSON.stringify(envPath),
                              });
                            }}
                          />
                          <SectionFieldItem
                            icon="UsbOutline"
                            name="usbCommunicationMode"
                            title="USB 通信方式"
                          >
                            <Select
                              title="USB 通信方式"
                              items={[
                                { label: 'WebUSB', value: 'webusb' },
                                { label: 'Bridge', value: 'bridge' },
                              ]}
                              placement="bottom-end"
                            />
                          </SectionFieldItem>
                        </>
                      ) : null}

                      <SectionPressItem
                        icon="InfoCircleOutline"
                        title="Device Info"
                        subtitle="设备信息"
                        onPress={async () => {
                          const deviceInfo =
                            await appDeviceInfo.getDeviceInfo();
                          Dialog.debugMessage({
                            debugMessage: {
                              ...deviceInfo,
                              react_native_dsn: platformEnv.isNative
                                ? process.env.SENTRY_DSN_REACT_NATIVE
                                : '',
                              windowHeight: Dimensions.get('window').height,
                              windowWidth: Dimensions.get('window').width,
                              screenHeight: Dimensions.get('screen').height,
                              screenWidth: Dimensions.get('screen').width,
                            },
                          });
                        }}
                      />

                      <SectionPressItem
                        icon="FolderOutline"
                        title="Copy Log Path"
                        subtitle="Log Path"
                        onPress={() => {
                          // react-native-file-logger is a no-op stub outside
                          // native; desktop resolves via the preload bridge.
                          copyText(
                            (platformEnv.isDesktop
                              ? globalThis.desktopApi?.logDirectory
                              : NativeLogger.getLogDirectory()) || 'N/A',
                          );
                        }}
                      />

                      <SectionLoggerParityItem />

                      {platformEnv.isNativeAndroid ? (
                        <SectionPressItem
                          icon="PhoneOutline"
                          copyable
                          title={`Android Channel: ${
                            process.env.ANDROID_CHANNEL || ''
                          }`}
                        />
                      ) : null}
                      {platformEnv.isDesktop ? (
                        <>
                          <SectionPressItem
                            icon="ComputerOutline"
                            copyable
                            title={`Desktop Channel:${process.env.DESK_CHANNEL || ''} ${
                              globalThis?.desktopApi?.channel || ''
                            } ${globalThis?.desktopApi?.isMas ? 'mas' : ''}`}
                          />
                          <SectionPressItem
                            icon="ProcessorOutline"
                            copyable
                            title={`Desktop arch: ${
                              globalThis?.desktopApi?.arch || ''
                            }`}
                          />
                        </>
                      ) : null}
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'devtools':
              return wrapWithSearch(
                <Accordion.Item value="devtools" key="devtools">
                  <DevSettingsAccordionTrigger
                    title="Dev Tools & Dev Settings"
                    description="开发者工具，开发环境设置"
                    icon="LabOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      {devSettings.enabled ? (
                        <SectionPressItem
                          icon="Lab2Outline"
                          title="模拟 HD 钱包创建与 App 重置故障"
                          subtitle="下一次创建普通 HD 钱包模拟编号占用，下一次重置 App 模拟远程撤销超时，各触发一次"
                          searchKeywords="故障注入 HD wallet Reset App OK-67292 OK-67382"
                          testID="arm-recovery-fault-simulation"
                          onPress={async () => {
                            try {
                              await backgroundApiProxy.serviceDevSetting.armRecoveryFaultSimulation();
                              Toast.success({ title: '已设置两项一次性模拟' });
                            } catch {
                              Toast.error({ title: '设置故障模拟失败' });
                            }
                          }}
                        />
                      ) : null}

                      {devSettings.enabled &&
                      !platformEnv.isNative &&
                      !platformEnv.isWebDappMode ? (
                        <SectionPressItem
                          icon="StorageOutline"
                          title="模拟本地备份手动恢复场景"
                          subtitle="刷新日备份、写入 wallet-migration-block、清空主账户库并重启进入 Onboarding"
                          searchKeywords="本地备份 手动恢复 backupAccount wallet-migration-block OK-68534"
                          testID="simulate-local-backup-manual-restore"
                          onPress={() => {
                            showDevOnlyPasswordDialog({
                              title: '模拟本地备份手动恢复场景',
                              description:
                                '将先尝试刷新本地日备份，再写入 wallet-migration-block 并清空主账户库后重启进入 Onboarding，用于测试手动恢复入口。',
                              confirmText: '确认执行',
                              onConfirm: async (params) => {
                                try {
                                  await backgroundApiProxy.serviceDevSetting.simulateLocalBackupManualRestore(
                                    params,
                                  );
                                } catch (error) {
                                  Toast.error({
                                    title: '构造模拟场景失败',
                                    message:
                                      (error as Error)?.message || undefined,
                                  });
                                  throw error;
                                }
                              },
                            });
                          }}
                        />
                      ) : null}

                      <SectionFieldItem
                        icon="LayoutWindowOutline"
                        name="showDevOverlayWindow"
                        title="开发者悬浮窗"
                        subtitle="始终悬浮于全局的开发调试工具栏"
                        testID="show-dev-overlay"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      {platformEnv.isDesktop ? (
                        <SectionPressItem
                          icon="SpeedLowOutline"
                          title="Desktop Slow 4G Network Throttle"
                          subtitle={
                            networkThrottleEnabled
                              ? 'Slow 4G latency enabled: 562.5ms'
                              : 'Disabled'
                          }
                          drillIn={false}
                          searchKeywords="Desktop Slow 4G Network Throttle weak network throttling 弱网 慢网"
                        >
                          <Switch
                            size={ESwitchSize.small}
                            value={networkThrottleEnabled}
                            onChange={handleNetworkThrottleChange}
                          />
                        </SectionPressItem>
                      ) : null}

                      {platformEnv.isNative ? (
                        <SectionPressItem
                          icon="SpeedLowOutline"
                          title="Native Slow 4G Network Throttle"
                          subtitle={
                            networkThrottleEnabled
                              ? `Slow 4G latency enabled: ${NATIVE_SLOW_4G_LATENCY_MS}ms`
                              : 'Disabled'
                          }
                          drillIn={false}
                          searchKeywords="Native Slow 4G Network Throttle iOS Android latency weak network throttling 弱网 慢网"
                        >
                          <Switch
                            size={ESwitchSize.small}
                            value={networkThrottleEnabled}
                            onChange={handleNetworkThrottleChange}
                          />
                        </SectionPressItem>
                      ) : null}

                      <SectionPressItem
                        icon="ShieldKeyholeOutline"
                        title="Local Secret Envelope Self-Test"
                        subtitle="Per-checkpoint non-destructive LSE verification for CryptoKey / secureStorage layers"
                        testID={
                          SettingTestIDs.localSecretEnvelopeSelfTestButton
                        }
                        searchKeywords="Local Secret Envelope LSE CryptoKey secureStorage keychain IndexedDB self-test"
                        onPress={handleOpenLocalSecretEnvelopeSelfTest}
                      />

                      <SectionPressItem
                        icon="CloudOutline"
                        title="LSE Restore Self-Test"
                        subtitle="Per-checkpoint non-destructive restore/export guard verification for Cloud Backup and Prime Transfer"
                        testID={
                          SettingTestIDs.localSecretEnvelopeRestoreSelfTestButton
                        }
                        searchKeywords="Local Secret Envelope LSE restore Cloud Backup Prime Transfer portable credential self-test"
                        onPress={handleOpenLocalSecretEnvelopeRestoreSelfTest}
                      />

                      <SectionPressItem
                        icon="SearchOutline"
                        title="LSE Migration Diagnostic"
                        subtitle="Read-only scan: encryption method + KDF iterations (confirmed/inferred) per record, no secret exposed"
                        testID={
                          SettingTestIDs.localSecretEnvelopeMigrationDiagnosticButton
                        }
                        searchKeywords="Local Secret Envelope LSE migration diagnostic encryption method KDF iterations scan inventory"
                        onPress={
                          handleOpenLocalSecretEnvelopeMigrationDiagnostic
                        }
                      />

                      {canSimulateWalletKeyLoss ? (
                        <SectionPressItem
                          icon="DeleteOutline"
                          title="Simulate a New Device for All Wallets"
                          subtitle="Permanently deletes eligible LSE device keys for existing wallets"
                          testID={
                            SettingTestIDs.localSecretEnvelopeSimulateKeyLossButton
                          }
                          searchKeywords="Local Secret Envelope LSE simulate migration new device key loss Keychain CryptoKey IndexedDB"
                          onPress={
                            handleSimulateLocalSecretEnvelopeCredentialKeyLoss
                          }
                        />
                      ) : null}

                      <SectionPressItem
                        icon="SwitchHorOutline"
                        title="force RTL"
                        subtitle="强制启用 RTL 布局"
                        drillIn={false}
                      >
                        <Switch
                          onChange={forceIntoRTL}
                          size={ESwitchSize.small}
                          value={I18nManager.isRTL}
                        />
                      </SectionPressItem>
                      <SectionFieldItem
                        icon="KeyboardUpOutline"
                        name="disableAllShortcuts"
                        title="禁止桌面快捷键"
                        onValueChange={(value: boolean) => {
                          void globalThis.desktopApiProxy.system.disableShortcuts(
                            {
                              disableAllShortcuts: value,
                            },
                          );
                          setTimeout(() => {
                            void backgroundApiProxy.serviceApp.restartApp();
                          }, 300);
                        }}
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionFieldItem
                        icon="BrokenLinkOutline"
                        name="disableIpTableInProd"
                        title="[生产环境] 禁用 IP 直连"
                        subtitle={
                          devSettings.settings?.disableIpTableInProd
                            ? '生产环境已禁用 IP 直连'
                            : '生产环境默认启用 (可手动禁用)'
                        }
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="ArrowTopRightIllus"
                        name="forceIpTableStrict"
                        title="强制使用 IP 请求"
                        subtitle={
                          devSettings.settings?.forceIpTableStrict
                            ? '强制使用 IP 请求'
                            : '非强制使用 IP 请求'
                        }
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionPressItem
                        icon="RefreshCcwOutline"
                        title="Reset IP Table Cache"
                        subtitle="清除 IP 直连缓存，解决网络切换后请求失败问题"
                        onPress={async () => {
                          await backgroundApiProxy.serviceIpTable.reset();
                          Toast.success({
                            title: 'IP Table cache cleared',
                          });
                        }}
                      />
                      <SearchFilterItem keywords="IpTableSelector IP直连选择">
                        <IpTableSelector />
                      </SearchFilterItem>
                      {platformEnv.isDesktop || platformEnv.isNative ? (
                        <SectionPressItem
                          icon="LabOutline"
                          title="SNI Queue & Abort QA"
                          subtitle="Run fixed /health, 20/40 request, cancellation, and recovery cases"
                          searchKeywords="SNI Queue AbortController QA health 20 40 requests concurrency cancellation recovery Native Desktop"
                          testID="desktop-sni-queue-qa-menu"
                          onPress={() => {
                            navigation.push(
                              EModalSettingRoutes.SettingDevSniRequestQa,
                            );
                          }}
                        />
                      ) : null}
                      <SectionPressItem
                        icon="ForkOutline"
                        title="Check Network info"
                        onPress={() => {
                          Dialog.confirm({
                            renderContent: <NetInfo />,
                          });
                        }}
                      />

                      <SectionPressItem
                        icon="BellOutline"
                        title="NotificationDevSettings"
                        onPress={() => {
                          Dialog.cancel({
                            title: 'NotificationDevSettings',
                            renderContent: <NotificationDevSettings />,
                          });
                        }}
                      />
                      {platformEnv.isNativeIOS ? (
                        <SectionPressItem
                          icon="LabOutline"
                          title="BTC Swap Live Activity"
                          subtitle="OK-60951 · mock scenarios"
                          testID="swap-live-activity-menu"
                          onPress={() => {
                            inPageDialog.cancel({
                              title: 'BTC Swap Live Activity',
                              renderContent: <SwapLiveActivityPanel />,
                            });
                          }}
                        />
                      ) : null}
                      <SectionPressItem
                        icon="SendOutline"
                        title="Notification Payload Test"
                        subtitle="Test parseNotificationPayload navigation"
                        onPress={() => {
                          inPageDialog.cancel({
                            title: 'Notification Payload Test',
                            renderContent: <NotificationPayloadTest />,
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="StorageOutline"
                        title="AsyncStorageDevSettings"
                        onPress={() => {
                          Dialog.cancel({
                            title: 'Single data store test',
                            renderContent: <LazyAsyncStorageDevSettings />,
                          });
                        }}
                      />
                      {platformEnv.isNative ? (
                        <SectionPressItem
                          icon="StorageOutline"
                          title="Storage recovery tests"
                          subtitle="Isolated scenarios and dangerous real-marker test"
                          testID="native-storage-recovery-tests-menu"
                          onPress={() => {
                            Dialog.cancel({
                              title: 'Storage recovery tests',
                              renderContent: (
                                <LazyNativeStorageRecoveryTestPanel />
                              ),
                            });
                          }}
                        />
                      ) : null}
                      {platformEnv.isNative ? (
                        <SectionPressItem
                          icon="BagOutline"
                          title="AppNotificationBadge"
                          subtitle="设置应用图标角标"
                          testID="app-notification-badge-menu"
                          onPress={async () => {
                            const permissionsStatus =
                              await requestPermissionsAsync({
                                ios: { allowBadge: true },
                              });
                            if (permissionsStatus.granted) {
                              const result = await setBadgeCountAsync(10);
                              console.log('result', result);
                            }
                          }}
                        />
                      ) : null}
                      <SectionPressItem
                        icon="AnimationOutline"
                        title="V4MigrationDevSettings"
                        testID="v4-migration-dev-settings-menu"
                        onPress={() => {
                          Dialog.show({
                            title: '!!!!  Danger Zone: Clear all your data',
                            description:
                              'This is a feature specific to development environments. Function used to erase all data in the app.',
                            confirmButtonProps: {
                              variant: 'destructive',
                            },
                            onConfirm: () => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevV4MigrationModal,
                              );
                            },
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="TouchIdOutline"
                        title="Haptics"
                        onPress={() => {
                          Dialog.cancel({
                            title: 'Haptics',
                            renderContent: <HapticsPanel />,
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="AiImagesOutline"
                        title="Image"
                        onPress={() => {
                          Dialog.cancel({
                            title: 'Image',
                            renderContent: <ImagePanel />,
                          });
                        }}
                      />
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'appUpdate':
              return wrapWithSearch(
                <Accordion.Item value="appUpdate" key="appUpdate">
                  <DevSettingsAccordionTrigger
                    title="App & Firmware Updates"
                    description="App update, JS bundle, firmware update"
                    icon="ArrowTopCircleOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      <SectionPressItem
                        icon="ArrowTopCircleOutline"
                        title="App Update Test"
                        subtitle="Simulate update failures"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevAppUpdateModal,
                          );
                        }}
                      />
                      <SectionPressItem
                        icon="CodeOutline"
                        title="JS Bundle Manager"
                        subtitle="Manage and switch JS bundles"
                        searchKeywords="bundle commit version branch hash"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevBundleManagerModal,
                          );
                        }}
                      />
                      <SectionPressItem
                        icon="RefreshCwOutline"
                        title="Force Check Updates"
                        subtitle="Force fetch app update info"
                        onPress={async () => {
                          try {
                            Toast.message({ title: 'Checking for updates...' });
                            await backgroundApiProxy.serviceAppUpdate.fetchAppUpdateInfoByManual();
                            Toast.success({ title: 'Check updates done' });
                          } catch (e) {
                            Toast.error({
                              title: `Check updates failed: ${
                                (e as Error).message || 'Unknown error'
                              }`,
                            });
                          }
                        }}
                      />
                      <SectionPressItem
                        icon="OnekeyDeviceCustom"
                        title="Firmware Update Dev Settings"
                        testID="firmware-update-dev-settings-menu"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevFirmwareUpdateModal,
                          );
                        }}
                      />
                      <SectionPressItem
                        icon="OnekeyDeviceCustom"
                        title="CipherKeyValue hardware test"
                        subtitle="Test device confirmation, repeatability and decryption"
                        testID="dev-settings-cipher-key-value"
                        searchKeywords="SLIP-0011 cipher encrypt decrypt hardware 硬件 加密 解密"
                        onPress={() => {
                          Dialog.show({
                            title: 'CipherKeyValue hardware test',
                            showConfirmButton: false,
                            dismissOnOverlayPress: false,
                            renderContent: <LazyCipherKeyValueDevSettings />,
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="OnekeyDeviceCustom"
                        title="EIP-712 hardware signing test"
                        subtitle="Verify oversized EIP-712 signing & ecrecover on Pro (OK-66706)"
                        testID="dev-settings-hardware-eip712-test"
                        searchKeywords="EIP-712 EIP712 typed data Pro OK-66706 1536 blind sign 盲签 硬件 签名"
                        onPress={() => {
                          Dialog.show({
                            title: 'EIP-712 hardware signing test',
                            showConfirmButton: false,
                            dismissOnOverlayPress: false,
                            renderContent: <LazyHardwareEip712DevSettings />,
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="OnekeyDeviceCustom"
                        title="Pro2 Firmware Update Dev Settings"
                        subtitle="Configure forced targets for Pro 2 firmwareUpdateV4"
                        testID="pro2-firmware-update-dev-settings-menu"
                        searchKeywords="Pro2 firmware boot app coprocessor resource SE force update"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevPro2FirmwareUpdateModal,
                          );
                        }}
                      />
                      <SectionPressItem
                        icon="ActivityOutline"
                        title="App/Bundle Update Status"
                        subtitle="Update state, strategy, download progress, pending task"
                        searchKeywords="bundle commit 更新状态"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevBundleUpdateStatusModal,
                          );
                        }}
                      />
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'performance':
              return wrapWithSearch(
                <Accordion.Item value="performance" key="performance">
                  <DevSettingsAccordionTrigger
                    title="Performance & Crash & Error & Unit Tests"
                    description="性能，崩溃，错误，单元测试"
                    icon="ServerOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      <SearchFilterItem keywords="Performance Monitor UI FPS JS FPS 性能监控">
                        <ListItem
                          icon="PerformanceOutline"
                          title="Performance Monitor(UI FPS/JS FPS)"
                          subtitle="性能监控"
                        >
                          <Switch
                            isUncontrolled
                            size={ESwitchSize.small}
                            defaultChecked={
                              !!devSettings.settings?.showPerformanceMonitorV2
                            }
                            onChange={(v) => {
                              void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                                'showPerformanceMonitorV2',
                                v,
                              );
                              setTimeout(() => {
                                void backgroundApiProxy.serviceApp.restartApp();
                              }, 10);
                            }}
                          />
                        </ListItem>
                      </SearchFilterItem>

                      <SearchFilterItem keywords="DebugRenderTracker 组件渲染高亮 FlatList">
                        <ListItem
                          icon="LightBulbOutline"
                          title="DebugRenderTracker 组件渲染高亮"
                          subtitle="启用后会导致 FlatList 无法滚动，仅供测试"
                        >
                          <Switch
                            isUncontrolled
                            size={ESwitchSize.small}
                            defaultChecked={
                              appStorage.syncStorage.getBoolean(
                                EAppSyncStorageKeys.onekey_debug_render_tracker,
                              ) ?? false
                            }
                            onChange={(v) => {
                              void appStorage.syncStorage.set(
                                EAppSyncStorageKeys.onekey_debug_render_tracker,
                                v,
                              );
                            }}
                          />
                        </ListItem>
                      </SearchFilterItem>

                      {platformEnv.isWeb &&
                      (platformEnv.isDev || platformEnv.isE2E) ? (
                        <SectionFieldItem
                          icon="CodeOutline"
                          name="showAccountSelectorMirrorInspector"
                          title="Account Selector Mirror Inspector"
                          subtitle="右下角显示实际 React Context 与 canonical store 的只读核对结果"
                          searchKeywords="Account Selector Mirror React Context inspector E2E 探针 浮层"
                        >
                          <Switch
                            size={ESwitchSize.small}
                            testID={
                              AccountSelectorMirrorInspectorTestIDs.settingsSwitch
                            }
                          />
                        </SectionFieldItem>
                      ) : null}

                      <SectionFieldItem
                        icon="CreditCardOutline"
                        name="showPerpsRenderStats"
                        title="显示 Perps 渲染统计"
                        subtitle="显示 Perps 渲染统计"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionFieldItem
                        icon="CreditCardOutline"
                        name="usePerpsLegacyMobileLayout"
                        title="Perps 专业模式和详情页使用旧版滚动布局"
                        subtitle="关闭分页器布局（专业模式的可折叠头部和持仓/委托/资产左右滑动，详情页的图表/信息/数据左右滑动），回到旧的滚动布局，仅 iOS/Android"
                        searchKeywords="Perps pager layout legacy scroll 分页 布局 持仓 委托 详情"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionFieldItem
                        icon="QrCodeOutline"
                        name="unifoldUseTestDestination"
                        title="Unifold 充值改用 Arbitrum USDC 目的地（测试用）"
                        subtitle="开启后资金回到自己的 Arbitrum 钱包而非永续账户，仅 dev 生效，用于低成本跑通充值管线"
                        searchKeywords="Unifold deposit destination Arbitrum USDC 充值 目的地 测试"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SearchFilterItem keywords="Bg Api 可序列化检测 serializable">
                        <ListItem
                          icon="LabOutline"
                          title="Bg Api 可序列化检测"
                          subtitle="启用后会影响性能, 仅在开发环境生效, 关闭 1 天后重新开启"
                        >
                          <Switch
                            isUncontrolled
                            size={ESwitchSize.small}
                            defaultChecked={
                              !isBgApiSerializableCheckingDisabled()
                            }
                            onChange={(v) => {
                              void toggleBgApiSerializableChecking(v);
                            }}
                          />
                        </ListItem>
                      </SearchFilterItem>

                      <SectionFieldItem
                        icon="ChartTrendingOutline"
                        name="enableAnalyticsRequest"
                        title="测试环境下发送 Analytics 请求"
                        subtitle={
                          devSettings.settings?.enableAnalyticsRequest
                            ? '开启'
                            : '关闭'
                        }
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionPressItem
                        icon="RepeatOutline"
                        title="Split Bundle & Background Thread"
                        subtitle="Check dual-thread mode & test service RPC"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevSplitBundleTestModal,
                          );
                        }}
                      />

                      <SectionPressItem
                        icon="BugOutline"
                        title="Drawing Order Stress (Android crash repro)"
                        subtitle="Repro getChildDrawingOrder crash (REACT-NATIVE-48W/4AM)"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevDrawingOrderStressModal,
                          );
                        }}
                      />

                      <SectionPressItem
                        icon="Lab2Outline"
                        title="Dev Unit Tests"
                        testID="dev-unit-tests-menu"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevUnitTestsModal,
                          );
                        }}
                      />

                      {platformEnv.isWeb ||
                      platformEnv.isDesktop ||
                      platformEnv.isExtension ||
                      platformEnv.isNative ? (
                        <SectionPressItem
                          icon="ShieldCheckDoneOutline"
                          title="SES Harden Runtime Check"
                          subtitle="Validate lockdown, harden, eval, Error, Intl, RegExp, JSON and Promise"
                          testID="ses-harden-runtime-check-menu"
                          searchKeywords="SES lockdown harden Object.prototype evalTaming runtime check"
                          onPress={() => {
                            navigation.push(
                              EModalSettingRoutes.SettingDevSesHardenRuntimeCheckModal,
                            );
                          }}
                        />
                      ) : null}

                      <SearchFilterItem keywords="SentryCrashSettings Sentry Crash 崩溃">
                        <SentryCrashSettings />
                      </SearchFilterItem>
                      <SectionPressItem
                        icon="ShieldCheckDoneOutline"
                        title="Show Recovery Page on Next Launch"
                        subtitle="Sets crash counter to 3, triggering recovery page on restart"
                        onPress={async () => {
                          const BootRecovery = (
                            await import('@onekeyhq/shared/src/modules/BootRecovery')
                          ).default;
                          BootRecovery.setConsecutiveBootFailCount(3);
                          Toast.success({
                            title: 'Recovery page will show on next launch',
                          });
                        }}
                      />
                      <SearchFilterItem keywords="CrashDevSettings Crash Test 崩溃测试">
                        <CrashDevSettings />
                      </SearchFilterItem>
                      <SearchFilterItem keywords="CPU Watchdog Burn long task unresponsive severe mild 性能监视 测试">
                        <CpuWatchdogDevSettings />
                      </SearchFilterItem>
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'navigation':
              return (
                <Accordion.Item value="navigation" key="navigation">
                  <DevSettingsAccordionTrigger
                    title="Navigation Diagnostics"
                    description="Navigation rootState / tabNavigator 排查"
                    icon="LayoutWindowOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      exitStyle={{ opacity: 0 }}
                    >
                      <LazyNavigationDiagnosticsSection />
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>
              );
            case 'data':
              return wrapWithSearch(
                <Accordion.Item value="data" key="data">
                  <DevSettingsAccordionTrigger
                    title="Data Management"
                    description="数据重置、清理、导出"
                    icon="TableOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      <SectionPressItem
                        icon="BookmarkOutline"
                        title="清空Market收藏数据"
                        subtitle="清空所有Market页面的收藏/WatchList数据"
                        onPress={() => {
                          Dialog.confirm({
                            title: '清空Market收藏数据',
                            description:
                              '确定要清空所有Market页面的收藏数据吗？此操作不可恢复。',
                            confirmButtonProps: { variant: 'destructive' },
                            onConfirm: async () => {
                              try {
                                await backgroundApiProxy.serviceMarketV2.clearAllMarketWatchListV2();
                                Toast.success({
                                  title: '成功清空Market收藏数据',
                                });
                                setTimeout(() => {
                                  void backgroundApiProxy.serviceApp.restartApp();
                                }, 1000);
                              } catch (error) {
                                Toast.error({
                                  title: '清空失败',
                                  message: String(error),
                                });
                              }
                            },
                          });
                        }}
                      />

                      <SectionFieldItem
                        icon="ChartColumnarOutline"
                        name="enableMockMarketBanner"
                        title="Mock Market Banner Data"
                        subtitle="Use mock data to test Market Banner UI"
                        onValueChange={() => {
                          void backgroundApiProxy.serviceMarketV2.clearMarketBannerCache();
                        }}
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SearchFilterItem keywords="Discovery Search Factors Browser Search QA Export Analysis 联想 因素 分析">
                        <DiscoverySearchDebugTool />
                      </SearchFilterItem>

                      <SectionPressItem
                        icon="DeleteOutline"
                        title="Clear App Data (E2E release only)"
                        testID="clear-data-menu"
                        onPress={() => {
                          showDevOnlyPasswordDialog({
                            title: 'Danger Zone: Clear all your data',
                            confirmButtonProps: {
                              variant: 'destructive',
                              testID: 'clear-double-confirm',
                            },
                            description: `This is a feature specific to development environments.
                  Function used to erase all data in the app.`,
                            onConfirm: async (params) => {
                              Dialog.cancel({
                                title: 'Clear App Data (E2E release only)',
                                renderContent: (
                                  <YStack>
                                    <SectionPressItem
                                      title="Clear Discovery Data"
                                      testID="clear-discovery-data"
                                      onPress={async () => {
                                        await backgroundApiProxy.serviceE2E.clearDiscoveryPageData(
                                          params,
                                        );
                                        Toast.success({
                                          title: 'Success',
                                        });
                                      }}
                                    />
                                    <SectionPressItem
                                      icon="Notebook3Outline"
                                      title="Clear Address Book Data"
                                      testID="clear-address-book-data"
                                      onPress={async () => {
                                        await backgroundApiProxy.serviceE2E.clearAddressBook(
                                          params,
                                        );
                                        Toast.success({
                                          title: 'Success',
                                        });
                                      }}
                                    />
                                    <SectionPressItem
                                      title="Clear Wallets & Accounts Data"
                                      testID="clear-wallets-data"
                                      onPress={async () => {
                                        await backgroundApiProxy.serviceE2E.clearWalletsAndAccounts(
                                          params,
                                        );
                                        if (platformEnv.isExtension) {
                                          await backgroundApiProxy.serviceApp.restartApp();
                                        }
                                        Toast.success({
                                          title: 'Success',
                                        });
                                      }}
                                    />
                                    <SectionPressItem
                                      title="Clear Password"
                                      testID="clear-password"
                                      onPress={async () => {
                                        await backgroundApiProxy.serviceE2E.clearPassword(
                                          params,
                                        );
                                        Toast.success({
                                          title: 'Success',
                                        });
                                      }}
                                    />

                                    <SectionPressItem
                                      title="Clear History"
                                      testID="clear-history"
                                      onPress={async () => {
                                        await backgroundApiProxy.serviceE2E.clearHistoryData(
                                          params,
                                        );
                                        Toast.success({
                                          title: 'Success',
                                        });
                                      }}
                                    />

                                    <SectionPressItem
                                      title="Clear Settings"
                                      testID="clear-settings"
                                      onPress={async () => {
                                        await backgroundApiProxy.serviceE2E.clearSettings(
                                          params,
                                        );
                                        Toast.success({
                                          title: 'Success',
                                        });
                                      }}
                                    />

                                    <SectionPressItem
                                      title="Clear Wallet Connect Sessions"
                                      testID="wallet-connect-session"
                                      onPress={async () => {
                                        await backgroundApiProxy.serviceWalletConnect.disconnectAllSessions();
                                        Toast.success({
                                          title: 'Success',
                                        });
                                      }}
                                    />
                                  </YStack>
                                ),
                              });
                            },
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="WalletOutline"
                        title="Clear HD Wallet Hash and XFP"
                        subtitle="清除所有钱包 hash 和 xfp"
                        onPress={async () => {
                          await backgroundApiProxy.serviceAccount.clearAllWalletHashAndXfp();
                          Toast.success({
                            title: 'success',
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="CalendarOutline"
                        title="Clear Last DB Backup Timestamp"
                        subtitle="清除最后一次 DB 备份时间戳"
                        onPress={async () => {
                          await backgroundApiProxy.simpleDb.appStatus.clearLastDBBackupTimestamp();
                          Toast.success({
                            title: 'success',
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="LockOutline"
                        title="Clear Cached Password"
                        subtitle="清除缓存密码"
                        testID="clear-cached-password"
                        onPress={async () => {
                          await backgroundApiProxy.servicePassword.clearCachedPassword();
                          Toast.success({
                            title: 'Clear Cached Password Success',
                          });
                        }}
                      />
                      <SectionPressItem
                        icon="SearchOutline"
                        title="Reset Spotlight"
                        onPress={() => {
                          void backgroundApiProxy.serviceSpotlight.reset();
                        }}
                      />
                      <SectionPressItem
                        icon="PeopleOutline"
                        title="Reset Invite Code"
                        onPress={() => {
                          void backgroundApiProxy.serviceReferralCode.reset();
                        }}
                      />
                      <SectionPressItem
                        icon="EyeOffOutline"
                        title="Reset Hidden Sites in Floating icon"
                        onPress={() => {
                          void backgroundApiProxy.serviceSetting.clearFloatingIconHiddenSites();
                        }}
                      />
                      <SectionPressItem
                        icon="ShieldCheckDoneOutline"
                        title="Reset KYT Intro Dialog"
                        subtitle="Clear the shown flag so the KYT intro dialog appears again"
                        onPress={async () => {
                          await backgroundApiProxy.serviceSetting.resetKytIntroShown();
                          Toast.success({ title: 'KYT intro dialog reset' });
                        }}
                      />
                      <SearchFilterItem keywords="ResetInstanceId Reset Instance Id 重置实例ID">
                        <ResetInstanceId />
                      </SearchFilterItem>
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'webview':
              return wrapWithSearch(
                <Accordion.Item value="webview" key="webview">
                  <DevSettingsAccordionTrigger
                    title="Webview & WebEmbed & TrandingView"
                    description="Webview, WebEmbed, TrandingView"
                    icon="BrowserOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      {process.env.NODE_ENV !== 'production' &&
                      platformEnv.isDev ? (
                        <SectionPressItem
                          icon="BrowserOutline"
                          title="WebEmbedDevConfig"
                          onPress={async () => {
                            const { WebEmbedDevConfig } =
                              await import('@onekeyhq/kit/src/views/Developer/pages/Gallery/Components/stories/WebEmbed');
                            Dialog.cancel({
                              title: 'WebEmbedDevConfig',
                              renderContent: <WebEmbedDevConfig />,
                            });
                          }}
                        />
                      ) : null}
                      <SectionFieldItem
                        icon="ApiConnectionOutline"
                        name="disableWebEmbedApi"
                        title="禁止 WebEmbedApi"
                        subtitle="禁止 WebEmbedApi 渲染内置 Webview 网页"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="ChromeBrand"
                        name="showWebviewDevTools"
                        title="开启 Electron Webview 调试工具"
                        subtitle=""
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      {platformEnv.isNative ? (
                        <SectionFieldItem
                          icon="BrowserOutline"
                          name="webviewDebuggingEnabled"
                          title="Enable Native Webview Debugging"
                          onValueChange={() => {
                            setTimeout(() => {
                              void backgroundApiProxy.serviceApp.restartApp();
                            }, 300);
                          }}
                        >
                          <Switch size={ESwitchSize.small} />
                        </SectionFieldItem>
                      ) : null}

                      {platformEnv.isNativeAndroid ? (
                        <SectionPressItem
                          icon="BrowserOutline"
                          title="check webview version"
                          onPress={async () => {
                            const webviewPackageInfo =
                              await getCurrentWebViewPackageInfo();
                            const googlePlayServicesStatus =
                              await isGooglePlayServicesAvailable();
                            Dialog.debugMessage({
                              debugMessage: {
                                webviewPackageInfo,
                                googlePlayServicesStatus,
                              },
                              onConfirmText: 'open in Google Play',
                              onConfirm: () => {
                                openWebViewInGooglePlay();
                              },
                            });
                          }}
                        />
                      ) : null}

                      <SectionFieldItem
                        icon="TradeOutline"
                        name="useLocalTradingViewUrl"
                        title="使用本地 TradingView URL"
                        subtitle={
                          devSettings.settings?.useLocalTradingViewUrl
                            ? localTradingViewUrlSubtitle
                            : TRADING_VIEW_URL_TEST
                        }
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      {platformEnv.isWeb ? (
                        <SearchFilterItem keywords="TradingViewNative event log debug panel 事件日志 调试窗口">
                          <ListItem
                            icon="CodeOutline"
                            title="显示 TradingViewNative 事件日志"
                            subtitle="关闭浮窗会同步关闭此开关"
                          >
                            <Switch
                              size={ESwitchSize.small}
                              value={
                                devSettings.settings
                                  ?.showTradingViewNativeDebugPanel ?? false
                              }
                              onChange={(value) => {
                                void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                                  'showTradingViewNativeDebugPanel',
                                  value,
                                );
                              }}
                            />
                          </ListItem>
                        </SearchFilterItem>
                      ) : null}
                      <SectionPressItem
                        icon="TradeOutline"
                        title="Mock TradingView 空 K 线"
                        subtitle={mockTradingViewKLineEmptySubtitle}
                        onPress={
                          handleOpenMockTradingViewKLineEmptyIntervalsDialog
                        }
                      />
                      <SectionFieldItem
                        icon="TradeOutline"
                        name="showMarketHomeWsDebug"
                        title="Market Home WS Debug"
                        subtitle="显示 Market 首页 WS 订阅数量和可视窗口高亮"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      {platformEnv.isNative ? (
                        <SectionFieldItem
                          icon="TradeOutline"
                          name="disableMarketChartEarlyRequest"
                          title="关闭 Market 图表提前请求"
                          subtitle="打开详情页时由图表自己发首次请求，用于对比日志 detailChartShown 的耗时"
                        >
                          <Switch size={ESwitchSize.small} />
                        </SectionFieldItem>
                      ) : null}
                      <SectionFieldItem
                        icon="BrowserOutline"
                        name="allowLocalhostUrlInDAppBrowser"
                        title="Allow local URLs in DApp Browser"
                        subtitle="Allow http://localhost and http://127.0.0.1"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      {platformEnv.isNative ? (
                        <SectionFieldItem
                          icon="ArrowTopRightOutline"
                          name="useSystemBrowserForExternalLinks"
                          title="外部链接使用系统浏览器"
                          subtitle="跳过 in-app browser（SFSafariViewController / Custom Tabs），外链直接跳出到系统浏览器"
                        >
                          <Switch size={ESwitchSize.small} />
                        </SectionFieldItem>
                      ) : null}
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'galleries':
              return wrapWithSearch(
                <Accordion.Item value="galleries" key="galleries">
                  <DevSettingsAccordionTrigger
                    title="UI Galleries"
                    icon="AiImagesOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      <SectionPressItem
                        icon="ShieldCheckDoneOutline"
                        title="SesGallery"
                        subtitle="SES intrinsic functions, behavior and tamper checks in main and background"
                        testID="ses-gallery-runtime-check-menu"
                        searchKeywords="SES lockdown harden intrinsic function runtime check"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevSesHardenRuntimeCheckModal,
                          );
                        }}
                      />
                      <SectionPressItem
                        icon="LaptopOutline"
                        title="DesktopApiProxy Test"
                        subtitle="Test all DesktopApiProxy modules and methods"
                        testID="desktop-api-proxy-test-menu"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevDesktopApiProxyTestModal,
                          );
                        }}
                      />

                      {process.env.NODE_ENV !== 'production' &&
                      platformEnv.isDev ? (
                        <>
                          <SectionPressItem
                            icon="ChartTrendingOutline"
                            title="PerpGallery"
                            onPress={() => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevPerpGalleryModal,
                              );
                            }}
                          />

                          <SectionPressItem
                            icon="LockOutline"
                            title="CryptoGallery"
                            onPress={() => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevCryptoGalleryModal,
                              );
                            }}
                          />
                          <SectionPressItem
                            icon="KeyOutline"
                            title={intl.formatMessage({
                              id: ETranslations.dev_hw_path__title,
                            })}
                            subtitle={intl.formatMessage({
                              id: ETranslations.dev_hw_path__desc,
                            })}
                            searchKeywords="Hardware Derivation Path Test BIP32 硬件 派生路径 签名 OK-66332"
                            testID="hardware-path-test-menu"
                            onPress={() => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevHardwarePathTestModal,
                              );
                            }}
                          />
                          <SectionPressItem
                            icon="CloudOutline"
                            title="CloudBackupGallery"
                            onPress={() => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevCloudBackupGalleryModal,
                              );
                            }}
                          />
                          <SectionPressItem
                            icon="PeopleOutline"
                            title="AuthGallery"
                            onPress={() => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevAuthGalleryModal,
                              );
                            }}
                          />
                          <SectionPressItem
                            icon="KeyOutline"
                            title="KeylessWalletGallery"
                            onPress={() => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevKeylessWalletGallery,
                              );
                            }}
                          />
                          <SectionPressItem
                            icon="ArrowRightOutline"
                            title="KeylessMigrationGallery"
                            onPress={() => {
                              openKeylessMigrationGallery();
                            }}
                          />
                          <SectionPressItem
                            icon="StorageOutline"
                            title="StorageGallery"
                            onPress={() => {
                              navigation.push(
                                EModalSettingRoutes.SettingDevStorageGalleryModal,
                              );
                            }}
                          />
                        </>
                      ) : null}
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'account':
              return wrapWithSearch(
                <Accordion.Item value="account" key="account">
                  <DevSettingsAccordionTrigger
                    title="Account & Wallet & Prime & Network"
                    description="账户，钱包，Prime，链和网络"
                    icon="HeadOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      <SectionPressItem
                        icon="OnekeyDeviceCustom"
                        title="注入硬件钱包 unknown 头像脏数据"
                        subtitle="创建空模拟钱包 QA Unknown Avatar，重复点击复用；不修改已有钱包"
                        searchKeywords="QA Unknown Avatar fallback 兜底 脏数据"
                        testID="dev-inject-unknown-wallet-avatar"
                        onPress={handleInjectUnknownWalletAvatar}
                      />
                      <SectionFieldItem
                        icon="WalletOutline"
                        name="allowAddSameHDWallet"
                        title="允许添加相同助记词 HD 钱包"
                        subtitle=""
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionFieldItem
                        icon="InfoCircleOutline"
                        name="enableKeylessDebugInfo"
                        title="启用 Keyless 调试信息"
                        subtitle="显示 Keyless 登录/恢复调试信息"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionFieldItem
                        icon="WalletOutline"
                        name="allowDeleteKeylessKey"
                        title="允许重置 Keyless 钱包"
                        subtitle="允许重置 Keyless 钱包"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      {platformEnv.isLocalDevelopmentBuild ? (
                        <SectionPressItem
                          icon="WalletOutline"
                          title="强制进入 Keyless 资产转移"
                          subtitle="选择转出钱包，默认模拟转账"
                          testID="keyless-migration-dev-entry"
                          searchKeywords="keyless migration transfer 强制进入 转移资产 一键迁移 转账 来源钱包 任意钱包"
                          onPress={openLocalMigration}
                        />
                      ) : null}

                      <SectionFieldItem
                        icon="WalletOutline"
                        name="keylessSunsetPhaseOverride"
                        testID="keyless-sunset-phase"
                        title="Keyless 下线阶段"
                        subtitle={
                          KEYLESS_PHASE_DESCRIPTIONS[keylessSunset.phase]
                        }
                        searchKeywords="keyless sunset phase active recovery_only retired KEYLESS_SUNSET_CONFIG 强制正常使用 强制过渡期 强制完全下线期 跟随服务器 调试"
                      >
                        <Select
                          title="Keyless 下线阶段"
                          placeholder="跟随服务器"
                          items={[
                            { label: '跟随服务器', value: 'remote' },
                            {
                              label: '强制正常使用',
                              value: EKeylessSunsetPhase.Active,
                            },
                            {
                              label: '强制过渡期',
                              value: EKeylessSunsetPhase.RecoveryOnly,
                            },
                            {
                              label: '强制完全下线期',
                              value: EKeylessSunsetPhase.Retired,
                            },
                          ]}
                        />
                      </SectionFieldItem>

                      <SectionPressItem
                        icon="GiftOutline"
                        title="Referral Bind Debug"
                        subtitle="Reset the selected wallet referral bind status"
                        searchKeywords="referral rebate bind wallet dev unbind creation record"
                        onPress={() => {
                          Dialog.cancel({
                            title: 'Referral Bind Debug',
                            renderContent: (
                              <ReferralCodeDebugPanel
                                activeWalletId={activeAccount.wallet?.id}
                                activeWalletName={activeAccount.wallet?.name}
                              />
                            ),
                          });
                        }}
                      />

                      <SectionPressItem
                        icon="ClockTimeHistoryOutline"
                        title="Trigger Referral Bind Guard in 10s"
                        subtitle="Click, then open any dialog/modal within 10 seconds to test the blocking toast."
                        searchKeywords="referral rebate bind guard dialog modal toast 10s deep link"
                        onPress={handleTriggerReferralBindGuardIn10s}
                      />

                      <SectionPressItem
                        icon="ServerOutline"
                        title="Add ServerNetwork Test Data"
                        subtitle="添加 ServerNetwork 测试数据"
                        onPress={async () => {
                          const currentNetworks =
                            await backgroundApiProxy.simpleDb.serverNetwork.getAllServerNetworks();
                          await backgroundApiProxy.simpleDb.serverNetwork.upsertServerNetworks(
                            {
                              networkInfos: [
                                ...(currentNetworks?.networks || []),
                                {
                                  ...presetNetworksMap.eth,
                                  id: `evm--${random(100_000, 200_000)}`,
                                },
                              ],
                            },
                          );
                          Toast.success({
                            title: 'success',
                          });
                        }}
                      />

                      <SectionPressItem
                        icon="WalletOutline"
                        title="Create Real HD Wallets: 10 × 100 / 100 × 100"
                        subtitle="创建 1,000 或 10,000 个可派生、可签名、可同步的真实账户"
                        searchKeywords="large data wallet account NativeList performance stress test 大数据 性能 压力测试"
                        testID="create-large-wallet-account-data"
                        onPress={() => {
                          navigation.push(
                            EModalSettingRoutes.SettingDevLargeWalletDataCreation,
                          );
                        }}
                      />

                      <SectionFieldItem
                        icon="PrimeOutline"
                        name="showPrimeTest"
                        title="开启 Prime"
                        subtitle=""
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="CreditCardOutline"
                        name="usePrimeSandboxPayment"
                        title="开启 Prime Sandbox 付款"
                        subtitle="需同时在服务器添加到 Sandbox 白名单后支付生效"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="CreditCardOutline"
                        name="usePrimeHostedCardCheckout"
                        title="Prime 信用卡外链支付"
                        subtitle="开启后信用卡付款直接打开 RevenueCat 外链结账；适用于 Web / Desktop / 插件，切换后自动重启"
                        onValueChange={handlePrimeCardCheckoutSettingChange}
                        searchKeywords="RevenueCat Purchase Link hosted checkout 信用卡 外链支付 外部链接 Stripe"
                        testID="dev-settings-prime-hosted-card-checkout"
                      >
                        <Switch
                          size={ESwitchSize.small}
                          testID="dev-settings-prime-hosted-card-checkout-switch"
                        />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="ErrorOutline"
                        name="primeFetchPackagesFault"
                        title="模拟 Prime 套餐加载失败"
                        subtitle="付费页拉套餐时直接抛出所选 RevenueCat 错误码，用来检查各个失败态、文案和埋点；下次加载或点重试时生效"
                        searchKeywords="Prime packages offerings fault simulate error RevenueCat 套餐 加载失败 模拟 错误码 失败态"
                        testID="dev-settings-prime-fetch-packages-fault"
                      >
                        <Select
                          title="模拟 Prime 套餐加载失败"
                          items={[
                            { label: '关闭', value: 'off' },
                            { label: '10 网络错误', value: '10' },
                            { label: '33 RevenueCat 被拦截', value: '33' },
                            { label: '2 商店连接问题', value: '2' },
                            { label: '3 不允许购买', value: '3' },
                            { label: '5 商品不可用', value: '5' },
                            { label: '23 商店没返回商品', value: '23' },
                            {
                              label: '空套餐（无错误码）',
                              value: 'emptyOffering',
                            },
                            {
                              label: '23 + 中国大陆 Apple 账户',
                              value: 'chinaStorefront',
                            },
                            { label: '0 未知错误', value: '0' },
                          ]}
                          placement="bottom-end"
                        />
                      </SectionFieldItem>
                      <SectionPressItem
                        icon="RefreshCcwOutline"
                        title="移除 Prime 权益"
                        subtitle="移除当前 OneKey ID 的权益并刷新状态，方便反复测试付款；仅测试环境的 onekey.so 邮箱和白名单邮箱有效"
                        searchKeywords="Prime remove entitlement subscription reset 删除 移除 权益 订阅 重置 付款 测试"
                        testID="dev-settings-remove-prime"
                        onPress={handleRemovePrimeForTest}
                      />
                      <SectionPressItem
                        icon="RefreshCcwOutline"
                        title="重置 Prime 免费试用次数"
                        subtitle="选择功能，重置当前 OneKey ID 的本月免费次数，仅测试环境生效"
                        searchKeywords="Prime free trial reset quota 免费试用 免费次数 重置"
                        onPress={handleOpenPrimeFreeTrialResetDialog}
                      />

                      <SearchFilterItem keywords="TestAccounts 测试账户">
                        <TestAccountsDevSetting />
                      </SearchFilterItem>

                      <SectionPressItem
                        icon="EmailOutline"
                        title="OneKey ID Email Login"
                        subtitle="Email/OTP 注册和登录入口"
                        searchKeywords="OneKey ID Email OTP 注册 登录"
                        onPress={handleLegacyOneKeyIdEmailLogin}
                      />

                      <SectionPressItem
                        icon="AppleBrand"
                        title="In-App-Purchase(Mac)"
                        subtitle="查看 Mac 内购"
                        onPress={async () => {
                          const products =
                            await globalThis.desktopApiProxy.inAppPurchase.getProducts(
                              {
                                productIDs: ['Prime_Yearly', 'Prime_Monthly'],
                              },
                            );
                          Dialog.debugMessage({
                            debugMessage: products,
                          });
                        }}
                      />

                      <SectionFieldItem
                        icon="KeyOutline"
                        name="showDevExportPrivateKey"
                        title="首页导出私钥临时入口"
                        subtitle=""
                        testID="export-private-key"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionPressItem
                        icon="UploadOutline"
                        title="Export Accounts Data"
                        onPress={() => {
                          showDevOnlyPasswordDialog({
                            title: 'Danger Zone',
                            description: `Export Accounts Data`,
                            onConfirm: async (params) => {
                              Dialog.cancel({
                                title: 'Export Accounts Data',
                                renderContent: (
                                  <YStack>
                                    <SectionPressItem
                                      title="Export Accounts Data"
                                      onPress={async () => {
                                        const data =
                                          await backgroundApiProxy.serviceE2E.exportAllAccountsData(
                                            params,
                                          );
                                        copyText(stableStringify(data));
                                      }}
                                    />
                                  </YStack>
                                ),
                              });
                            },
                          });
                        }}
                      />
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            case 'transaction':
              return wrapWithSearch(
                <Accordion.Item value="transaction" key="transaction">
                  <DevSettingsAccordionTrigger
                    title="Transaction & Signature"
                    description="交易、签名"
                    icon="SignatureOutline"
                    {...pinProps}
                  />
                  <Accordion.HeightAnimator transition="quick">
                    <Accordion.Content
                      transition="quick"
                      animateOnly={ANIMATE_ONLY_OPACITY}
                      exitStyle={{ opacity: 0 }}
                    >
                      <SectionPressItem
                        icon="SignatureOutline"
                        title="Sign Message"
                        subtitle="Sign Message"
                        onPress={handleSignMessage}
                      />
                      <SectionFieldItem
                        icon="SolanaIllus"
                        name="disableSolanaPriorityFee"
                        title="禁用 Solana 交易优先费"
                        subtitle={
                          devSettings.settings?.disableSolanaPriorityFee
                            ? '禁用'
                            : '启用'
                        }
                      >
                        <Switch
                          size={ESwitchSize.small}
                          onChange={() => {
                            void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                              'disableSolanaPriorityFee',
                              !devSettings.settings?.disableSolanaPriorityFee,
                            );
                          }}
                          value={devSettings.settings?.disableSolanaPriorityFee}
                        />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="GasIllus"
                        name="enableMockHighTxFee"
                        title="模拟交易费过高"
                        subtitle="强制交易费用检测判定为过高"
                      >
                        <Switch
                          size={ESwitchSize.small}
                          onChange={() => {
                            void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                              'enableMockHighTxFee',
                              !devSettings.settings?.enableMockHighTxFee,
                            );
                          }}
                          value={devSettings.settings?.enableMockHighTxFee}
                        />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="BezierNodesOutline"
                        name="mockKaspaRefTxFetchFailed"
                        title="模拟 Kaspa refTx 获取失败"
                        subtitle="强制获取前序交易失败，验证硬件仍能回退盲签"
                      >
                        <Switch
                          size={ESwitchSize.small}
                          onChange={() => {
                            void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                              'mockKaspaRefTxFetchFailed',
                              !devSettings.settings?.mockKaspaRefTxFetchFailed,
                            );
                          }}
                          value={
                            devSettings.settings?.mockKaspaRefTxFetchFailed
                          }
                        />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="GlobusOutline"
                        name="disableCustomUA"
                        title="禁用自定义 User-Agent"
                        subtitle="dev 调试用：开启后回退到 runtime 默认 UA"
                      >
                        <Switch
                          size={ESwitchSize.small}
                          onChange={() => {
                            void backgroundApiProxy.serviceDevSetting.updateDevSetting(
                              'disableCustomUA',
                              !devSettings.settings?.disableCustomUA,
                            );
                          }}
                          value={devSettings.settings?.disableCustomUA}
                        />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="LockOutline"
                        name="useFastPbkdf2NativeBackend"
                        title="强制 Fast PBKDF2 Native 后端"
                        subtitle="dev 调试用：默认走 react-native-quick-crypto；开启后改走 react-native-fast-pbkdf2"
                        searchKeywords="crypto pbkdf2 kdf encryption password"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>

                      <SectionFieldItem
                        icon="SignatureOutline"
                        name="alwaysSignOnlySendTx"
                        title="始终只签名不广播"
                        testID="always-sign-only-send-tx"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="SignatureOutline"
                        name="skipInsufficientBalanceCheckWhenSignOnly"
                        title="只签名时跳过余额不足校验"
                        subtitle="需同时开启「始终只签名不广播」；交易确认页余额不够付手续费或金额时仍可确认并签名（TRON 能量租赁开启时、外部钱包账户、dApp 发起的请求不生效）"
                        testID="skip-insufficient-balance-check-when-sign-only"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="EyeOutline"
                        name="allowBulkSendWatchingAccount"
                        title="批量转账允许观察账户进入前置流程"
                        subtitle="仅放行前置校验，实际发送仍会在提交时拦截"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="ShieldExclamationOutline"
                        name="strictSignatureAlert"
                        title="严格的签名 Alert 展示"
                        subtitle="signTypedData 签名，红色 Alert"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                      <SectionFieldItem
                        icon="LayoutTopOutline"
                        name="legacyConfirmLayout"
                        title="旧版交易确认页"
                        subtitle="切回改版前的交易与签名确认页，用于对比"
                      >
                        <Switch size={ESwitchSize.small} />
                      </SectionFieldItem>
                    </Accordion.Content>
                  </Accordion.HeightAnimator>
                </Accordion.Item>,
              );
            default:
              return null;
          }
        })}
      </DevSettingsGroups>
    </Section>
  );
};

export const DevSettingsSection = () => {
  return (
    <AccountSelectorProviderMirror
      config={{ sceneName: EAccountSelectorSceneName.home }}
      enabledNum={[0]}
    >
      <BaseDevSettingsSection />
    </AccountSelectorProviderMirror>
  );
};
