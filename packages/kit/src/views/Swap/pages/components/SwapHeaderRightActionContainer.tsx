import {
  Fragment,
  createRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import BigNumber from 'bignumber.js';
import { debounce } from 'lodash';
import { useIntl } from 'react-intl';
import {
  Dimensions,
  Platform,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { ColorTokens, IPageNavigationProp } from '@onekeyhq/components';
import {
  Badge,
  Button,
  Dialog,
  Divider,
  EPageType,
  GlassButtonCapsule,
  HeightTransition,
  Icon,
  ScrollView,
  SegmentControl,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  useKeyboardHeight,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { getOverlayWidthClass } from '@onekeyhq/components/src/hooks/useOverlayWidthClass';
import {
  HeaderButtonGroup,
  HeaderIconButton,
} from '@onekeyhq/components/src/layouts/Navigation/Header';
import type { IActivityHubOpenReferral } from '@onekeyhq/kit/src/components/ActivityHub';
import { SlippageInput } from '@onekeyhq/kit/src/components/SlippageSettingDialog';
import { formatSlippageInputDisplayValue } from '@onekeyhq/kit/src/components/SlippageSettingDialog/SlippageInput';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useOpenReferralPage } from '@onekeyhq/kit/src/hooks/useReferFriends';
import { useTokenDetailActions } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import {
  useSwapActions,
  useSwapProSelectTokenAtom,
  useSwapProTradeTypeAtom,
  useSwapQuoteActionLockAtom,
  useSwapRecipientAddressSetting,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapStockExecutionTokensAtom,
  useSwapStockSelectedTokenAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { shouldRedirectOnboardingToTravelMode } from '@onekeyhq/kit/src/utils/onboardingEntryGate';
import { resolveMarketStockId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import {
  EJotaiContextStoreNames,
  filterSwapHistoryPendingList,
  settingsAtom,
  useInAppNotificationAtom,
  useSettingsAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ISettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { dismissKeyboard } from '@onekeyhq/shared/src/keyboard';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes/swap';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { isSwapProModeActive } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import {
  swapSlippageCustomDefaultList,
  swapSlippageItems,
  swapSlippageMaxValue,
  swapSlippageWillAheadMinValue,
  swapSlippageWillFailMinValue,
} from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import type {
  ISwapSlippageSegmentItem,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapProTradeType,
  ESwapQuoteKind,
  ESwapSlippageCustomStatus,
  ESwapSlippageSegmentKey,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import { SwapActivityHubSettingsItem } from '../../components/InviteeReward/SwapActivityHubSettingsItem';
import { useSwapActivityHubPendingRouteSwapType } from '../../components/InviteeReward/useSwapActivityHubActionPlacement';
import { getSwapActivityHubActionPlacement } from '../../components/InviteeReward/utils';
import { resolveStockKLineToken } from '../../hooks/swapStockChannelUtils';
import { useSwapLimitOrdersLocalDataVisibility } from '../../hooks/useSwapLocalDataVisibility';
import { useSwapMarketDetailToken } from '../../hooks/useSwapMarketDetailToken';
import { useSwapSlippagePercentageModeInfo } from '../../hooks/useSwapState';
import { SwapTestIDs } from '../../testIDs';
import { getSwapKLineDialogLayout } from '../../utils/swapKLineDialogLayout';
import {
  filterSwapMarketHistoryItems,
  getSwapLimitOpenOrderCount,
  getSwapMarketPendingHistoryCount,
} from '../../utils/swapMarketHistory';
import { SwapKLineContentWithProvider } from '../modal/SwapKLineContent';
import { prefetchSwapKLineMetadata } from '../modal/swapKLineTokenUtils';
import { SwapProviderMirror } from '../SwapProviderMirror';

import ProviderManageContainer from './ProviderManageContainer';
import { useSwapHistoryTradeAgainHandler } from './SwapHistoryTradeAgainContext';

import type { IMarketPresetSettingsState } from '../../../Market/MarketDetailV2/components/SwapPanel/hooks/useMarketPresetSettings';

const SwapSettingsCommonItem = ({
  value,
  onChange,
  title,
  content,
  badgeContent,
}: {
  title: string;
  content: string;
  badgeContent?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) => (
  <XStack justifyContent="space-between" alignItems="center">
    <YStack flex={1} gap="$0.5">
      <XStack alignItems="center" gap="$1.5">
        <SizableText size="$bodyLgMedium">{title}</SizableText>
        {badgeContent ? (
          <Badge badgeSize="sm" badgeType="success">
            {badgeContent}
          </Badge>
        ) : null}
      </XStack>
      <SizableText size="$bodyMd" color="$textSubdued" width="95%">
        {content}
      </SizableText>
    </YStack>
    <Switch
      value={value}
      onChange={onChange}
      testID="swap-swap-settings-common-item-switch"
    />
  </XStack>
);

const SwapProviderSettingItem = ({
  title,
  onPress,
}: {
  title: string;
  onPress: () => void;
}) => (
  <XStack
    justifyContent="space-between"
    alignItems="center"
    onPress={onPress}
    cursor="pointer"
  >
    <SizableText size="$bodyLgMedium">{title}</SizableText>
    <Icon name="ChevronRightSmallOutline" size="$6" color="$iconSubdued" />
  </XStack>
);

const SwapSettingsSlippageItem = ({
  title,
  rightTrigger,
}: {
  title: string;
  rightTrigger: React.ReactNode;
}) => (
  <XStack justifyContent="space-between" alignItems="center">
    <XStack>
      <SizableText userSelect="none" mr="$1" size="$bodyLgMedium" color="$text">
        {title}
      </SizableText>
    </XStack>
    <XStack gap="$2">{rightTrigger}</XStack>
  </XStack>
);

const SWAP_SETTINGS_DIALOG_TOP_SAFE_GAP = 16;
const SWAP_SETTINGS_DIALOG_CHROME_HEIGHT = 220;
const SWAP_SETTINGS_DIALOG_MIN_CONTENT_HEIGHT = 120;

// A filled hairline avoids iOS dropping a zero-height, one-sided border.
const swapSettingsDividerProps = Platform.select({
  ios: {
    height: StyleSheet.hairlineWidth,
    bg: '$borderSubdued',
    borderBottomWidth: 0,
    flex: 0,
    y: 0,
  } as const,
  default: undefined,
});

const swapSlippageTransition = {
  duration: 150,
} as const;

const swapSlippageTransitionStyles = StyleSheet.create({
  hidden: {
    overflow: 'hidden',
  },
});

const SwapSlippageHeightTransition = ({
  children,
}: {
  children?: ReactNode;
}) => {
  const measuredHeight = useSharedValue(0);
  const shouldAnimate = useSharedValue(0);
  const [hasMeasuredHeight, setHasMeasuredHeight] = useState(false);
  const hasMeasuredHeightRef = useRef(false);
  const animationFrameRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    },
    [],
  );

  const containerStyle = useAnimatedStyle(() => {
    const height = shouldAnimate.value
      ? withTiming(measuredHeight.value, swapSlippageTransition)
      : measuredHeight.value;

    return {
      height: hasMeasuredHeight ? height : undefined,
    };
  }, [hasMeasuredHeight, measuredHeight, shouldAnimate]);

  const handleLayout = useCallback(
    ({ nativeEvent }: { nativeEvent: { layout: { height: number } } }) => {
      measuredHeight.value = Math.ceil(nativeEvent.layout.height);
      if (!hasMeasuredHeightRef.current) {
        hasMeasuredHeightRef.current = true;
        setHasMeasuredHeight(true);
        animationFrameRef.current = requestAnimationFrame(() => {
          shouldAnimate.value = 1;
          animationFrameRef.current = null;
        });
      }
    },
    [measuredHeight, shouldAnimate],
  );

  return (
    <Animated.View
      style={[swapSlippageTransitionStyles.hidden, containerStyle]}
    >
      <Animated.View onLayout={handleLayout}>{children}</Animated.View>
    </Animated.View>
  );
};

const SLIPPAGE_SETTINGS_KEYS = [
  'swapSlippagePercentageMode',
  'swapSlippagePercentageCustomValue',
] as const satisfies ReadonlyArray<keyof ISettingsAtom>;

const RECIPIENT_SETTINGS_KEYS = [
  'swapEnableRecipientAddress',
  'swapToAnotherAccountSwitchOn',
] as const satisfies ReadonlyArray<keyof ISettingsAtom>;

function useDialogSettings() {
  const [settings, setSettings] = useSettingsAtom();
  const updateSettings = useCallback(
    (
      update: (prev: ISettingsAtom) => ISettingsAtom,
      keys: ReadonlyArray<keyof ISettingsAtom>,
      onSettled?: (resolved: boolean) => void,
    ) => {
      if (
        !platformEnv.isNativeAndroid ||
        !platformEnv.enableNativeBackgroundThread
      ) {
        setSettings(update);
        onSettled?.(true);
        return;
      }
      // Recipient and slippage share one atom. Protect only the keys owned by
      // this write so concurrent bg updates to sibling flags still land.
      void settingsAtom.updateOptimistic(update, { keys }).then(
        () => {
          onSettled?.(true);
        },
        () => {
          onSettled?.(false);
          defaultLogger.app.error.log('Swap settings update failed');
        },
      );
    },
    [setSettings],
  );
  return { settings, updateSettings };
}

const NORMAL_SLIPPAGE_VALUE_STATE = {
  status: ESwapSlippageCustomStatus.NORMAL,
  message: '',
};

type IFinishSlippageEdit = (action: 'close' | 'cancel') => void;

function useSlippageEditor(
  { settings, updateSettings }: ReturnType<typeof useDialogSettings>,
  finishEdit: RefObject<IFinishSlippageEdit | null>,
) {
  // A batched Auto → Custom must discard the old edit and focus a new input.
  const nextEditorKey = useRef(0);
  const [editorKey, setEditorKey] = useState(0);
  const isCurrentEditor = useCallback(
    () => editorKey === nextEditorKey.current,
    [editorKey],
  );
  useLayoutEffect(() => {
    if (
      platformEnv.isNativeAndroid &&
      settings.swapSlippagePercentageMode === ESwapSlippageSegmentKey.AUTO &&
      nextEditorKey.current !== editorKey
    ) {
      // A session override can keep Custom mounted after Auto applies. Clear
      // the cancelled edit and restore editing without remounting.
      finishEdit.current?.('cancel');
      nextEditorKey.current = editorKey;
    }
  }, [editorKey, finishEdit, settings]);
  const setSlippage = useCallback(
    (
      mode: ESwapSlippageSegmentKey,
      value?: number,
      onSettled?: (resolved: boolean) => void,
    ) => {
      const auto = mode === ESwapSlippageSegmentKey.AUTO;
      if (platformEnv.isNativeAndroid) {
        if (auto) {
          nextEditorKey.current += 1;
        } else {
          setEditorKey(nextEditorKey.current);
        }
      }
      const key = nextEditorKey.current;
      updateSettings(
        (previous) => ({
          ...previous,
          swapSlippagePercentageMode: mode,
          swapSlippagePercentageCustomValue:
            value ?? previous.swapSlippagePercentageCustomValue,
        }),
        SLIPPAGE_SETTINGS_KEYS,
        (resolved) => {
          // A rejected Auto write restores Custom. Accept its next edit.
          if (!resolved && auto && nextEditorKey.current === key) {
            setEditorKey(key);
          }
          onSettled?.(resolved);
        },
      );
    },
    [updateSettings],
  );
  return { editorKey, isCurrentEditor, setSlippage };
}

const SwapSlippageCustomContent = ({
  swapSlippage,
  savedSlippageValue,
  setSlippage,
  isCurrentEditor,
  finishEdit,
  boundedSheetLayout,
}: {
  swapSlippage: ISwapSlippageSegmentItem;
  savedSlippageValue: number;
  setSlippage: ReturnType<typeof useSlippageEditor>['setSlippage'];
  isCurrentEditor: () => boolean;
  boundedSheetLayout: boolean;
  finishEdit: RefObject<IFinishSlippageEdit | null>;
}) => {
  const [draft, setDraft] = useState<{ text: string; saved?: number }>();
  const effectiveAtEdit = useRef(swapSlippage.value);
  const latestEdit = useRef(0);
  const intl = useIntl();
  const [customValueState, setCustomValueState] = useState<{
    status: ESwapSlippageCustomStatus;
    message: string;
  }>(NORMAL_SLIPPAGE_VALUE_STATE);
  const handleSlippageChange = useMemo(
    () =>
      debounce((value: string) => {
        // An edit can arrive after Auto was pressed but before the editor unmounts.
        if (
          !isCurrentEditor() ||
          (platformEnv.isNativeAndroid && !finishEdit.current)
        )
          return;
        const version = latestEdit.current;
        const valueBN = new BigNumber(value);
        if (
          valueBN.isNaN() ||
          valueBN.isNegative() ||
          valueBN.gt(swapSlippageMaxValue)
        ) {
          setCustomValueState({
            status: ESwapSlippageCustomStatus.ERROR,
            message: intl.formatMessage({
              id: ETranslations.slippage_tolerance_error_message,
            }),
          });
          return;
        }
        const amount = valueBN.toNumber();
        setSlippage(ESwapSlippageSegmentKey.CUSTOM, amount, (accepted) => {
          // Older settings writes can roll back while a newer edit is pending.
          if (!platformEnv.isNativeAndroid || version !== latestEdit.current)
            return;
          if (accepted) {
            setDraft({ text: value, saved: amount });
          } else {
            setDraft(undefined);
            setCustomValueState(NORMAL_SLIPPAGE_VALUE_STATE);
          }
        });
        if (valueBN.lte(swapSlippageWillFailMinValue)) {
          setCustomValueState({
            status: ESwapSlippageCustomStatus.WRONG,
            message: intl.formatMessage(
              {
                id: ETranslations.slippage_tolerance_warning_message_2,
              },
              { number: swapSlippageWillFailMinValue },
            ),
          });
          return;
        }
        if (valueBN.gte(swapSlippageWillAheadMinValue)) {
          setCustomValueState({
            status: ESwapSlippageCustomStatus.WRONG,
            message: intl.formatMessage(
              {
                id: ETranslations.slippage_tolerance_warning_message_1,
              },
              { number: swapSlippageWillAheadMinValue },
            ),
          });
          return;
        }
        setCustomValueState(NORMAL_SLIPPAGE_VALUE_STATE);
      }, 350),
    [finishEdit, intl, isCurrentEditor, setSlippage],
  );
  useLayoutEffect(() => {
    if (!platformEnv.isNativeAndroid) return;
    // The portal remains mounted during exit. Commit once at close start so
    // an old draft cannot overwrite the next dialog's mode or preset.
    finishEdit.current = (action) => {
      if (action === 'cancel') {
        latestEdit.current += 1;
        handleSlippageChange.cancel();
        setDraft(undefined);
        setCustomValueState(NORMAL_SLIPPAGE_VALUE_STATE);
      } else {
        handleSlippageChange.flush();
        finishEdit.current = null;
      }
    };
    return () => {
      // A rollback to Auto can detach an editor without a tap. Only a
      // real dialog close should flush a draft.
      if (finishEdit.current) dismissKeyboard();
      handleSlippageChange.cancel();
      finishEdit.current = null;
    };
  }, [finishEdit, handleSlippageChange]);
  useLayoutEffect(() => {
    const saved = draft?.saved;
    if (saved === undefined) return;
    // A Market preset can mask the global value we just saved. Keep the
    // edit until the saved preference or the effective slippage changes.
    if (
      saved !== savedSlippageValue ||
      (swapSlippage.value !== saved &&
        swapSlippage.value !== effectiveAtEdit.current)
    ) {
      setDraft(undefined);
      setCustomValueState(NORMAL_SLIPPAGE_VALUE_STATE);
    }
    effectiveAtEdit.current = swapSlippage.value;
  }, [draft?.saved, savedSlippageValue, swapSlippage.value]);
  return (
    <YStack gap="$4">
      <XStack gap="$2.5">
        <SlippageInput
          swapSlippage={swapSlippage}
          onChangeText={(text) => {
            if (platformEnv.isNativeAndroid) {
              if (!isCurrentEditor() || !finishEdit.current) return;
              latestEdit.current += 1;
              effectiveAtEdit.current = swapSlippage.value;
              setDraft({ text });
            }
            handleSlippageChange(text);
          }}
          props={{
            ...(boundedSheetLayout ? { autoScrollToTop: false } : undefined),
            ...(platformEnv.isNativeAndroid
              ? {
                  value:
                    draft?.text ??
                    formatSlippageInputDisplayValue(swapSlippage.value),
                }
              : undefined),
          }}
          testID={SwapTestIDs.slippageCustomInput}
        />
        <XStack>
          {swapSlippageCustomDefaultList.map((item, index) => (
            <Fragment key={item}>
              <Button
                testID="swap-btn"
                // A positive debounce runs on the leading edge. The default
                // defers the preset until after a subsequent Auto tap.
                onPressDebounce={platformEnv.isNativeAndroid ? 1 : undefined}
                variant="secondary"
                size="medium"
                borderTopRightRadius={index !== 2 ? 0 : '$2'}
                borderBottomRightRadius={index !== 2 ? 0 : '$2'}
                borderTopLeftRadius={index !== 0 ? 0 : '$2'}
                borderBottomLeftRadius={index !== 0 ? 0 : '$2'}
                onPress={() => {
                  if (platformEnv.isNativeAndroid) {
                    finishEdit.current?.('cancel');
                  } else {
                    setCustomValueState(NORMAL_SLIPPAGE_VALUE_STATE);
                  }
                  setSlippage(ESwapSlippageSegmentKey.CUSTOM, item);
                }}
              >{`${item}${
                index === swapSlippageCustomDefaultList.length - 1 ? '  ' : ''
              }%`}</Button>
              {index !== swapSlippageCustomDefaultList.length - 1 ? (
                <Divider vertical />
              ) : null}
            </Fragment>
          ))}
        </XStack>
      </XStack>
      {swapSlippage.key !== ESwapSlippageSegmentKey.AUTO &&
      customValueState.status !== ESwapSlippageCustomStatus.NORMAL ? (
        <SizableText
          size="$bodySmMedium"
          color={
            customValueState.status === ESwapSlippageCustomStatus.ERROR
              ? '$textCritical'
              : '$textCaution'
          }
        >
          {customValueState.message}
        </SizableText>
      ) : null}
    </YStack>
  );
};

const SwapSettingsScrollView = ({ children }: { children: ReactNode }) => {
  const keyboardHeight = useKeyboardHeight();
  const { top: safeAreaTop } = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const dialogContentMaxHeight = useMemo(() => {
    if (!platformEnv.isNative || keyboardHeight <= 0) {
      return undefined;
    }

    const availableHeight =
      windowHeight -
      keyboardHeight -
      safeAreaTop -
      SWAP_SETTINGS_DIALOG_TOP_SAFE_GAP -
      SWAP_SETTINGS_DIALOG_CHROME_HEIGHT;

    return Math.max(availableHeight, SWAP_SETTINGS_DIALOG_MIN_CONTENT_HEIGHT);
  }, [keyboardHeight, safeAreaTop, windowHeight]);
  return (
    <ScrollView
      mx="$-5"
      px="$5"
      pb="$5"
      maxHeight={dialogContentMaxHeight}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
};

const SwapSettingsDialogContent = ({
  boundedSheetLayout,
  finishEdit,
  activityHubAction,
  marketPresetSettings,
  swapType,
}: {
  boundedSheetLayout: boolean;
  finishEdit: RefObject<IFinishSlippageEdit | null>;
  activityHubAction?: {
    onOpenReferral: IActivityHubOpenReferral;
  };
  marketPresetSettings?: IMarketPresetSettingsState;
  swapType?: ESwapTabSwitchType;
}) => {
  const intl = useIntl();
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  const dialogSettings = useDialogSettings();
  const { settings, updateSettings } = dialogSettings;
  const { editorKey, isCurrentEditor, setSlippage } = useSlippageEditor(
    dialogSettings,
    finishEdit,
  );
  const updateRecipientSettings = useCallback(
    (update: (prev: ISettingsAtom) => ISettingsAtom) => {
      updateSettings(update, RECIPIENT_SETTINGS_KEYS);
    },
    [updateSettings],
  );
  const [swapEnableRecipientAddress, setRecipientAddressSetting] =
    useSwapRecipientAddressSetting(updateRecipientSettings);
  const [{ swapBatchApproveAndSwap }, setPersistSettings] =
    useSettingsPersistAtom();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const resolvedSwapType = swapType ?? swapTypeSwitch;
  const [quoteActionLock] = useSwapQuoteActionLockAtom();
  const { cleanQuoteInterval, closeQuoteEvent, quoteAction, resetQuoteAction } =
    useSwapActions().current;
  const focusSwapPro = useMemo(() => {
    return isSwapProModeActive(resolvedSwapType, platformEnv.isNative);
  }, [resolvedSwapType]);
  const showSwapProSlippageSetting =
    focusSwapPro &&
    (!marketPresetSettings ||
      (!marketPresetSettings.enabled && !marketPresetSettings.isLoading));
  const showSwapSettingsSlippage =
    (resolvedSwapType !== ESwapTabSwitchType.LIMIT &&
      resolvedSwapType !== ESwapTabSwitchType.TWAP) ||
    showSwapProSlippageSetting;
  const showSmartModeSetting =
    (resolvedSwapType !== ESwapTabSwitchType.LIMIT &&
      resolvedSwapType !== ESwapTabSwitchType.TWAP) ||
    focusSwapPro;
  // TWAP always routes through one provider, so like Limit and Stock it has
  // no provider list to manage.
  const showProviderSettings =
    resolvedSwapType !== ESwapTabSwitchType.LIMIT &&
    resolvedSwapType !== ESwapTabSwitchType.STOCK &&
    resolvedSwapType !== ESwapTabSwitchType.TWAP;
  const rightTrigger = useMemo(
    () => (
      <SegmentControl
        value={slippageItem.key}
        options={swapSlippageItems.map((item) => ({
          label: ({ color }) => (
            <XStack>
              {item.key === ESwapSlippageSegmentKey.AUTO ? (
                <Icon
                  name="Ai3StarOutline"
                  size="$4.5"
                  color="$iconSuccess"
                  mr="$0.5"
                />
              ) : null}
              <SizableText size="$bodyMdMedium" color={color}>
                {intl.formatMessage({
                  id:
                    item.key === ESwapSlippageSegmentKey.AUTO
                      ? ETranslations.slippage_tolerance_switch_auto
                      : ETranslations.slippage_tolerance_switch_custom,
                })}
              </SizableText>
            </XStack>
          ),
          value: item.key,
        }))}
        onChange={(value) => setSlippage(value as ESwapSlippageSegmentKey)}
      />
    ),
    [intl, setSlippage, slippageItem.key],
  );
  const dialogRef = useRef<ReturnType<typeof Dialog.show> | null>(null);
  const handleProviderManagerSaved = useCallback(async () => {
    cleanQuoteInterval();
    closeQuoteEvent(quoteActionLock.quoteRequestId);
    await resetQuoteAction();
    await quoteAction(
      slippageItem,
      quoteActionLock.address,
      quoteActionLock.accountId,
      undefined,
      undefined,
      quoteActionLock.kind ?? ESwapQuoteKind.SELL,
      true,
      quoteActionLock.receivingAddress,
    );
    await dialogRef.current?.close();
  }, [
    cleanQuoteInterval,
    closeQuoteEvent,
    quoteAction,
    quoteActionLock.quoteRequestId,
    quoteActionLock.address,
    quoteActionLock.accountId,
    quoteActionLock.kind,
    quoteActionLock.receivingAddress,
    resetQuoteAction,
    slippageItem,
  ]);
  const slippageContent = useMemo(
    () => (
      <YStack gap={boundedSheetLayout ? '$4' : '$5'}>
        <SwapSettingsSlippageItem
          title={intl.formatMessage({
            id: ETranslations.swap_page_provider_slippage_tolerance,
          })}
          rightTrigger={rightTrigger}
        />
        {slippageItem.key === ESwapSlippageSegmentKey.CUSTOM ? (
          <SwapSlippageCustomContent
            key={editorKey}
            swapSlippage={slippageItem}
            savedSlippageValue={settings.swapSlippagePercentageCustomValue}
            setSlippage={setSlippage}
            isCurrentEditor={isCurrentEditor}
            finishEdit={finishEdit}
            boundedSheetLayout={boundedSheetLayout}
          />
        ) : null}
      </YStack>
    ),
    [
      editorKey,
      finishEdit,
      boundedSheetLayout,
      intl,
      isCurrentEditor,
      rightTrigger,
      setSlippage,
      settings.swapSlippagePercentageCustomValue,
      slippageItem,
    ],
  );
  const content = (
    <YStack gap="$5">
      {showSwapSettingsSlippage ? (
        <>
          {platformEnv.isNative ? (
            <HeightTransition
              skipInitialAnimation={boundedSheetLayout}
              // Let the row finish expanding as Android starts lifting the sheet.
              duration={
                boundedSheetLayout &&
                slippageItem.key === ESwapSlippageSegmentKey.CUSTOM
                  ? 110
                  : undefined
              }
            >
              {slippageContent}
            </HeightTransition>
          ) : (
            <SwapSlippageHeightTransition>
              {slippageContent}
            </SwapSlippageHeightTransition>
          )}
          <Divider {...swapSettingsDividerProps} />
        </>
      ) : null}
      {showSmartModeSetting ? (
        <SwapSettingsCommonItem
          title={intl.formatMessage({
            id: ETranslations.swap_page_settings_simple_mode,
          })}
          content={intl.formatMessage({
            id: ETranslations.description_sim_swap_smart_mode,
          })}
          badgeContent="Beta"
          value={swapBatchApproveAndSwap}
          onChange={(v) => {
            setPersistSettings((s) => ({
              ...s,
              swapBatchApproveAndSwap: v,
            }));
          }}
        />
      ) : null}
      {focusSwapPro ? null : (
        <SwapSettingsCommonItem
          title={intl.formatMessage({
            id: ETranslations.swap_page_settings_recipient_title,
          })}
          content={intl.formatMessage({
            id: ETranslations.swap_page_settings_recipient_content,
          })}
          value={swapEnableRecipientAddress}
          onChange={setRecipientAddressSetting}
        />
      )}
      {showProviderSettings ? (
        <>
          <SwapProviderSettingItem
            title={intl.formatMessage({
              id: ETranslations.swap_settings_manage_swap,
            })}
            onPress={() => {
              dialogRef.current = Dialog.show({
                title: intl.formatMessage({
                  id: ETranslations.swap_settings_manage_swap,
                }),
                disableDrag: true,
                renderContent: (
                  <ProviderManageContainer
                    mode="singleSwap"
                    onSaved={handleProviderManagerSaved}
                  />
                ),
                showConfirmButton: false,
                showCancelButton: false,
              });
            }}
          />
          <SwapProviderSettingItem
            title={intl.formatMessage({
              id: ETranslations.swap_settings_manage_bridge,
            })}
            onPress={() => {
              dialogRef.current = Dialog.show({
                title: intl.formatMessage({
                  id: ETranslations.swap_settings_manage_bridge,
                }),
                disableDrag: true,
                renderContent: (
                  <ProviderManageContainer
                    mode="crossChain"
                    onSaved={handleProviderManagerSaved}
                  />
                ),
                showConfirmButton: false,
                showCancelButton: false,
              });
            }}
          />
        </>
      ) : null}
      {activityHubAction ? (
        <>
          <Divider {...swapSettingsDividerProps} />
          <SwapActivityHubSettingsItem
            onOpenReferral={activityHubAction.onOpenReferral}
          />
        </>
      ) : null}
    </YStack>
  );
  return boundedSheetLayout ? (
    content
  ) : (
    <SwapSettingsScrollView>{content}</SwapSettingsScrollView>
  );
};

const StockKLineHeaderButton = ({
  iconSize,
  iconColor,
  buttonSize,
}: {
  iconSize: number | `$${string}`;
  iconColor?: ColorTokens;
  buttonSize: 'small' | 'medium';
}) => {
  const navigation = useAppNavigation();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [stockExecutionTokens] = useSwapStockExecutionTokensAtom();
  const [stockSelectedToken] = useSwapStockSelectedTokenAtom();
  const stockToken = useMemo(() => {
    return resolveStockKLineToken({
      stockSelectedToken,
      executionFromToken: stockExecutionTokens?.fromToken,
      executionToToken: stockExecutionTokens?.toToken,
      fromToken,
      toToken,
    });
  }, [
    fromToken,
    stockExecutionTokens?.fromToken,
    stockExecutionTokens?.toToken,
    stockSelectedToken,
    toToken,
  ]);
  const isNative = stockToken?.isNative;
  const networkId = stockToken?.networkId ?? '';
  const tokenAddress = stockToken?.contractAddress ?? '';
  const network = useMemo(
    () =>
      networkUtils.getNetworkShortCode({
        networkId,
      }) || networkId,
    [networkId],
  );
  const disabled =
    shouldRedirectOnboardingToTravelMode() ||
    !stockToken?.symbol ||
    !networkId ||
    (!tokenAddress && !isNative);

  const openStockMarketDetail = useCallback(
    (resolvedToken: ISwapToken) => {
      dismissKeyboard();
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.SwapProMarketDetail,
        params: {
          tokenAddress,
          network,
          stockId: resolveMarketStockId(resolvedToken),
          isNative,
          from: EEnterWay.SwapPro,
          disableTrade: true,
          showFavoriteButton: false,
        },
      });
    },
    [isNative, navigation, network, tokenAddress],
  );
  const { onOpenMarketDetail, isLoading } = useSwapMarketDetailToken({
    token: stockToken,
    onOpen: openStockMarketDetail,
  });

  return (
    <HeaderIconButton
      testID={SwapTestIDs.kLineButton}
      icon="TradingViewCandlesOutline"
      onPress={onOpenMarketDetail}
      disabled={disabled || isLoading}
      loading={isLoading}
      iconProps={{ size: iconSize, color: iconColor ?? '$icon' }}
      size={buttonSize}
    />
  );
};

const SwapKLineHeaderButton = ({
  iconSize,
  iconColor,
  buttonSize,
  swapStoreName,
}: {
  iconSize: number | `$${string}`;
  iconColor?: ColorTokens;
  buttonSize: 'small' | 'medium';
  swapStoreName: EJotaiContextStoreNames;
}) => {
  const intl = useIntl();
  const { gtLg } = useMedia();
  const navigation = useAppNavigation();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const isKLineDisabled =
    shouldRedirectOnboardingToTravelMode() || (!fromToken && !toToken);
  const showKLineAsDialog =
    platformEnv.isNative || (platformEnv.isExtension && !gtLg);
  const kLineDialogRef = useRef<ReturnType<typeof Dialog.show> | null>(null);
  const onSwapKLinePressIn = useCallback(() => {
    if (isKLineDisabled || shouldRedirectOnboardingToTravelMode()) {
      return;
    }
    void prefetchSwapKLineMetadata([fromToken, toToken]);
  }, [fromToken, isKLineDisabled, toToken]);
  const onOpenSwapKLineModal = useCallback(() => {
    if (isKLineDisabled || shouldRedirectOnboardingToTravelMode()) {
      return;
    }
    dismissKeyboard();
    if (showKLineAsDialog) {
      void kLineDialogRef.current?.close();
      const layout = getSwapKLineDialogLayout(Dimensions.get('window'));
      let dialog: ReturnType<typeof Dialog.show> | null = null;
      dialog = Dialog.show({
        testID: SwapTestIDs.kLineModal,
        title: intl.formatMessage({
          id: ETranslations.market_chart,
        }),
        disableDrag: true,
        nativeCentered: Boolean(layout),
        floatingPanelProps: layout
          ? { width: layout.cardWidth, maxWidth: '95%' }
          : undefined,
        estimatedContentHeight: layout?.contentHeight ?? 460,
        contentContainerProps: {
          px: '$0',
          pb: '$0',
        },
        showFooter: false,
        showCancelButton: false,
        showConfirmButton: false,
        onClose: () => {
          if (kLineDialogRef.current === dialog) {
            kLineDialogRef.current = null;
          }
        },
        renderContent: (
          <SwapKLineContentWithProvider
            storeName={swapStoreName}
            variant="dialog"
          />
        ),
      });
      kLineDialogRef.current = dialog;
      return;
    }
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapKLine,
      params: {
        storeName: swapStoreName,
      },
    });
  }, [intl, isKLineDisabled, navigation, showKLineAsDialog, swapStoreName]);

  return (
    <HeaderIconButton
      testID={SwapTestIDs.kLineButton}
      icon="TradingViewCandlesOutline"
      onPressIn={onSwapKLinePressIn}
      onPress={onOpenSwapKLineModal}
      disabled={isKLineDisabled}
      iconProps={{ size: iconSize, color: iconColor ?? '$icon' }}
      size={buttonSize}
    />
  );
};

const SwapProKLineHeaderButton = ({
  iconSize,
  iconColor,
  buttonSize,
}: {
  iconSize: number | `$${string}`;
  iconColor?: ColorTokens;
  buttonSize: 'small' | 'medium';
}) => {
  const navigation = useAppNavigation();
  const tokenDetailActions = useTokenDetailActions();
  const [swapProSelectToken] = useSwapProSelectTokenAtom();
  const disabled =
    shouldRedirectOnboardingToTravelMode() ||
    !swapProSelectToken?.networkId ||
    (!swapProSelectToken.contractAddress && !swapProSelectToken.isNative);

  const openProMarketDetail = useCallback(
    (resolvedToken: ISwapToken) => {
      dismissKeyboard();
      tokenDetailActions.current.clearTokenDetail();
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.SwapProMarketDetail,
        params: {
          tokenAddress: resolvedToken.contractAddress,
          network: resolvedToken.networkId,
          isNative: resolvedToken.isNative,
          ...(resolvedToken.isStock
            ? { stockId: resolveMarketStockId(resolvedToken) }
            : { swapTokenSymbol: resolvedToken.symbol }),
          from: EEnterWay.SwapPro,
          disableTrade: true,
          showFavoriteButton: false,
        },
      });
    },
    [navigation, tokenDetailActions],
  );
  const { onOpenMarketDetail, isLoading } = useSwapMarketDetailToken({
    token: swapProSelectToken,
    onOpen: openProMarketDetail,
  });

  return (
    <HeaderIconButton
      testID={SwapTestIDs.kLineButton}
      icon="TradingViewCandlesOutline"
      onPress={onOpenMarketDetail}
      disabled={disabled || isLoading}
      loading={isLoading}
      iconProps={{ size: iconSize, color: iconColor ?? '$icon' }}
      size={buttonSize}
    />
  );
};

type ISwapSettingsHeaderButtonProps = {
  pageType?: EPageType;
  storeName?: EJotaiContextStoreNames;
  swapType?: ESwapTabSwitchType;
  iconSize?: number | `$${string}`;
  iconColor?: ColorTokens;
  compact?: boolean;
  showCustomSlippageValue?: boolean;
  activityHubAction?: {
    onOpenReferral: IActivityHubOpenReferral;
  };
  marketPresetSettings?: IMarketPresetSettingsState;
};

export function SwapSettingsHeaderButton({
  pageType,
  storeName,
  swapType,
  iconSize,
  iconColor,
  compact,
  showCustomSlippageValue,
  activityHubAction,
  marketPresetSettings,
}: ISwapSettingsHeaderButtonProps) {
  const intl = useIntl();
  const isTravelMode = shouldRedirectOnboardingToTravelMode();
  const { slippageItem } = useSwapSlippagePercentageModeInfo();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const resolvedSwapType = swapType ?? swapTypeSwitch;
  const swapStoreName =
    storeName ??
    (pageType === EPageType.modal
      ? EJotaiContextStoreNames.swapModal
      : EJotaiContextStoreNames.swap);
  const focusSwapPro = isSwapProModeActive(
    resolvedSwapType,
    platformEnv.isNative,
  );
  const showSwapProSlippageSetting =
    focusSwapPro &&
    (!marketPresetSettings ||
      (!marketPresetSettings.enabled && !marketPresetSettings.isLoading));
  const showHeaderSlippageValue =
    showCustomSlippageValue ||
    (!compact &&
      ((resolvedSwapType !== ESwapTabSwitchType.LIMIT &&
        resolvedSwapType !== ESwapTabSwitchType.TWAP &&
        resolvedSwapType !== ESwapTabSwitchType.STOCK) ||
        showSwapProSlippageSetting));
  const slippageTitle = useMemo(() => {
    if (!showHeaderSlippageValue) {
      return null;
    }
    if (slippageItem.key === ESwapSlippageSegmentKey.CUSTOM) {
      return (
        <SizableText
          color={
            slippageItem.value > swapSlippageWillAheadMinValue
              ? '$textCaution'
              : '$text'
          }
          size="$bodyMdMedium"
        >{`${slippageItem.value}%`}</SizableText>
      );
    }
    return null;
  }, [showHeaderSlippageValue, slippageItem.key, slippageItem.value]);
  const resolvedIconSize = iconSize ?? (compact ? 24 : 20);
  const resolvedButtonSize = compact ? 'small' : 'medium';
  const onOpenSwapSettings = useCallback(() => {
    if (shouldRedirectOnboardingToTravelMode()) {
      return;
    }

    // Let the native sheet own keyboard avoidance. A second height cap
    // applied on keyboardDidShow makes the opening sheet jump back down.
    const boundedSheetLayout =
      !!platformEnv.isNativeAndroid &&
      (resolvedSwapType === ESwapTabSwitchType.SWAP ||
        resolvedSwapType === ESwapTabSwitchType.BRIDGE) &&
      getOverlayWidthClass(Dimensions.get('window').width) !== 'expanded';
    const finishEdit = createRef<IFinishSlippageEdit>();
    Dialog.show({
      onCloseStart: () => finishEdit.current?.('close'),
      boundedSheetLayout,
      anchorSheetContentToBottom: boundedSheetLayout,
      title: intl.formatMessage({
        id: ETranslations.swap_page_settings,
      }),
      disableDrag: true,
      renderContent: (
        <SwapProviderMirror storeName={swapStoreName}>
          <SwapSettingsDialogContent
            finishEdit={finishEdit}
            boundedSheetLayout={boundedSheetLayout}
            activityHubAction={activityHubAction}
            marketPresetSettings={marketPresetSettings}
            swapType={swapType}
          />
        </SwapProviderMirror>
      ),
      showConfirmButton: false,
      showCancelButton: true,
      onCancelText: intl.formatMessage({
        id: ETranslations.global_close,
      }),
      showFooter: true,
    });
  }, [
    activityHubAction,
    intl,
    marketPresetSettings,
    resolvedSwapType,
    swapStoreName,
    swapType,
  ]);

  if (slippageTitle) {
    return (
      <XStack
        testID={SwapTestIDs.settingsButton}
        onPress={onOpenSwapSettings}
        disabled={isTravelMode}
        opacity={isTravelMode ? 0.5 : 1}
        borderRadius="$3"
        bg="$bgSubdued"
        cursor="pointer"
        px={compact ? '$1.5' : '$2'}
        py="$1"
        gap={compact ? '$0.5' : '$1'}
        alignItems="center"
        justifyContent="center"
        hoverStyle={{
          bg: '$bgHover',
        }}
        pressStyle={{
          bg: '$bgActive',
        }}
      >
        {slippageTitle}
        <Icon
          name="SliderHorOutline"
          size={resolvedIconSize}
          color={iconColor ?? '$icon'}
        />
      </XStack>
    );
  }

  return (
    <HeaderIconButton
      testID={SwapTestIDs.settingsButton}
      icon="SliderHorOutline"
      onPress={onOpenSwapSettings}
      disabled={isTravelMode}
      iconProps={{ size: resolvedIconSize, color: iconColor ?? '$icon' }}
      size={resolvedButtonSize}
    />
  );
}

// The reward action is resolved here in the page tree and handed to the
// settings dialog, which renders outside of it.
function SwapSettingsHeaderButtonWithActivityHub(
  props: Omit<ISwapSettingsHeaderButtonProps, 'activityHubAction'>,
) {
  const openReferralPage = useOpenReferralPage();
  const activityHubAction = useMemo(
    () => ({
      onOpenReferral: openReferralPage,
    }),
    [openReferralPage],
  );

  return (
    <SwapSettingsHeaderButton
      {...props}
      activityHubAction={activityHubAction}
    />
  );
}

export function SwapStockHeaderRightActionContainer({
  storeName,
}: {
  storeName: EJotaiContextStoreNames;
}) {
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const onTradeAgain = useSwapHistoryTradeAgainHandler();
  const [
    { swapHistoryPendingList, swapLimitOrders, swapLimitOrdersAccountIdKey },
  ] = useInAppNotificationAtom();
  const { shouldShowSwapLocalData, shouldShowSwapLimitOrders } =
    useSwapLimitOrdersLocalDataVisibility(swapLimitOrdersAccountIdKey);
  const historyBadgeCount = useMemo(() => {
    if (!shouldShowSwapLocalData) {
      return 0;
    }
    return (
      getSwapMarketPendingHistoryCount(
        swapHistoryPendingList,
        EProtocolOfExchange.STOCK,
      ) +
      (shouldShowSwapLimitOrders
        ? getSwapLimitOpenOrderCount(swapLimitOrders)
        : 0)
    );
  }, [
    shouldShowSwapLimitOrders,
    shouldShowSwapLocalData,
    swapHistoryPendingList,
    swapLimitOrders,
  ]);
  const onOpenHistoryListModal = useCallback(() => {
    dismissKeyboard();
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapHistoryList,
      params: {
        type: EProtocolOfExchange.STOCK,
        storeName,
        onTradeAgain,
      },
    });
  }, [navigation, onTradeAgain, storeName]);

  return (
    <HeaderButtonGroup gap="$4" flexShrink={0}>
      <SwapSettingsHeaderButton
        storeName={storeName}
        swapType={ESwapTabSwitchType.STOCK}
        iconSize="$5"
        iconColor="$iconStrong"
        showCustomSlippageValue
      />
      {historyBadgeCount > 0 ? (
        <Stack
          testID="swap-stock-history-button"
          m="$0.5"
          w="$5"
          h="$5"
          userSelect="none"
          borderRadius="$full"
          borderColor="$icon"
          borderWidth={1.2}
          alignItems="center"
          justifyContent="center"
          hoverStyle={{
            bg: '$bgHover',
          }}
          pressStyle={{
            bg: '$bgActive',
          }}
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineWidth: 2,
            outlineStyle: 'solid',
            outlineOffset: 0,
          }}
          onPress={onOpenHistoryListModal}
        >
          <SizableText color="$text" size="$bodySm">
            {`${historyBadgeCount}`}
          </SizableText>
        </Stack>
      ) : (
        <HeaderIconButton
          testID="swap-stock-history-button"
          icon="ClockTimeHistoryOutline"
          size="medium"
          iconProps={{ size: '$5', color: '$iconStrong' }}
          onPress={onOpenHistoryListModal}
        />
      )}
    </HeaderButtonGroup>
  );
}

const SwapHeaderRightActionContainer = ({
  storeName,
  pageType,
  iconSize,
  iconColor,
  compact,
  hideKLine,
  marketPresetSettings,
  routeSwapType,
}: {
  storeName?: EJotaiContextStoreNames;
  pageType?: EPageType;
  iconSize?: number | `$${string}`;
  iconColor?: ColorTokens;
  compact?: boolean;
  hideKLine?: boolean;
  marketPresetSettings?: IMarketPresetSettingsState;
  routeSwapType?: ESwapTabSwitchType;
}) => {
  const navigation =
    useAppNavigation<IPageNavigationProp<IModalSwapParamList>>();
  const onTradeAgain = useSwapHistoryTradeAgainHandler();
  const [
    { swapHistoryPendingList, swapLimitOrders, swapLimitOrdersAccountIdKey },
  ] = useInAppNotificationAtom();
  const { md } = useMedia();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [swapProTradeType] = useSwapProTradeTypeAtom();
  const { shouldShowSwapLocalData, shouldShowSwapLimitOrders } =
    useSwapLimitOrdersLocalDataVisibility(swapLimitOrdersAccountIdKey);
  const swapStoreName =
    storeName ??
    (pageType === EPageType.modal
      ? EJotaiContextStoreNames.swapModal
      : EJotaiContextStoreNames.swap);
  const historyProtocolType = useMemo(() => {
    if (swapTypeSwitch === ESwapTabSwitchType.STOCK) {
      return EProtocolOfExchange.STOCK;
    }
    if (swapTypeSwitch === ESwapTabSwitchType.TWAP) {
      return EProtocolOfExchange.TWAP;
    }
    if (
      swapTypeSwitch !== ESwapTabSwitchType.LIMIT ||
      (isSwapProModeActive(swapTypeSwitch, platformEnv.isNative) &&
        swapProTradeType === ESwapProTradeType.MARKET)
    ) {
      return EProtocolOfExchange.SWAP;
    }
    return EProtocolOfExchange.LIMIT;
  }, [swapProTradeType, swapTypeSwitch]);
  const swapPendingStatusList = useMemo(
    () =>
      filterSwapMarketHistoryItems({
        items: filterSwapHistoryPendingList(swapHistoryPendingList),
        protocol: historyProtocolType,
      }).filter(
        (i) =>
          i.status === ESwapTxHistoryStatus.PENDING ||
          i.status === ESwapTxHistoryStatus.CANCELING,
      ),
    [historyProtocolType, swapHistoryPendingList],
  );
  const limitOpenOrderCount = useMemo(
    () =>
      shouldShowSwapLimitOrders
        ? getSwapLimitOpenOrderCount(swapLimitOrders)
        : 0,
    [shouldShowSwapLimitOrders, swapLimitOrders],
  );
  const historyBadgeCount =
    shouldShowSwapLocalData && swapTypeSwitch !== ESwapTabSwitchType.TWAP
      ? swapPendingStatusList.length + limitOpenOrderCount
      : 0;
  const focusSwapPro = isSwapProModeActive(
    swapTypeSwitch,
    platformEnv.isNative,
  );
  const resolvedIconSize = iconSize ?? (compact ? 24 : 20);
  const resolvedButtonSize = compact ? 'small' : 'medium';
  const isStockType = swapTypeSwitch === ESwapTabSwitchType.STOCK;
  // Settings is the only hub entry outside the wide desktop header, so it has to
  // resolve its placement from the same route/store reconciliation the header
  // uses — otherwise the hub can linger on Limit/Stock (or be missing on Swap)
  // until the route-driven tab switch lands in the store.
  const pendingRouteSwapType = useSwapActivityHubPendingRouteSwapType({
    routeSwapType,
    swapTypeSwitch,
  });
  const swapActivityHubActionPlacement = getSwapActivityHubActionPlacement({
    isDesktop: Boolean(platformEnv.isDesktop),
    isMediumLayout: md,
    isModal: pageType === EPageType.modal,
    pendingRouteSwapType,
    swapTypeSwitch,
  });
  const showActivityHubInSettings =
    swapActivityHubActionPlacement === 'settings';
  const onOpenHistoryListModal = useCallback(() => {
    dismissKeyboard();
    navigation.pushModal(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapHistoryList,
      params: {
        type: historyProtocolType,
        storeName: swapStoreName,
        onTradeAgain,
      },
    });
  }, [historyProtocolType, navigation, onTradeAgain, swapStoreName]);

  const showKLineButton =
    !hideKLine &&
    (swapTypeSwitch === ESwapTabSwitchType.SWAP ||
      (platformEnv.isNative && swapTypeSwitch === ESwapTabSwitchType.BRIDGE) ||
      swapTypeSwitch === ESwapTabSwitchType.STOCK ||
      swapTypeSwitch === ESwapTabSwitchType.LIMIT ||
      swapTypeSwitch === ESwapTabSwitchType.TWAP);

  let kLineButton: ReactNode = null;
  if (showKLineButton) {
    if (isStockType) {
      kLineButton = (
        <StockKLineHeaderButton
          iconSize={resolvedIconSize}
          iconColor={iconColor}
          buttonSize={resolvedButtonSize}
        />
      );
    } else if (focusSwapPro) {
      kLineButton = (
        <SwapProKLineHeaderButton
          iconSize={resolvedIconSize}
          iconColor={iconColor}
          buttonSize={resolvedButtonSize}
        />
      );
    } else {
      kLineButton = (
        <SwapKLineHeaderButton
          iconSize={resolvedIconSize}
          iconColor={iconColor}
          buttonSize={resolvedButtonSize}
          swapStoreName={swapStoreName}
        />
      );
    }
  }

  return (
    // iOS 26: the header actions share one Liquid Glass capsule (like the Wallet
    // header's notification/menu capsule). Passthrough off iOS 26 / non-native.
    <GlassButtonCapsule>
      <HeaderButtonGroup gap={compact ? '$2' : '$4'} flexShrink={0}>
        {kLineButton}
        {showActivityHubInSettings ? (
          <SwapSettingsHeaderButtonWithActivityHub
            storeName={swapStoreName}
            pageType={pageType}
            iconSize={iconSize}
            iconColor={iconColor}
            compact={compact}
            marketPresetSettings={marketPresetSettings}
          />
        ) : (
          <SwapSettingsHeaderButton
            storeName={swapStoreName}
            pageType={pageType}
            iconSize={iconSize}
            iconColor={iconColor}
            compact={compact}
            marketPresetSettings={marketPresetSettings}
          />
        )}

        {/* On mobile every tab has its own Order History list, so the global
            history button is hidden there; keep it on desktop / web / ext. */}
        {!platformEnv.isNative &&
          (historyBadgeCount > 0 ? (
            <Stack
              testID={SwapTestIDs.historyButton}
              m={compact ? '$0' : '$0.5'}
              w="$5"
              h="$5"
              userSelect="none"
              borderRadius="$full"
              borderColor="$icon"
              borderWidth={1.2}
              alignItems="center"
              justifyContent="center"
              hoverStyle={{
                bg: '$bgHover',
              }}
              pressStyle={{
                bg: '$bgActive',
              }}
              focusVisibleStyle={{
                outlineColor: '$focusRing',
                outlineWidth: 2,
                outlineStyle: 'solid',
                outlineOffset: 0,
              }}
              onPress={onOpenHistoryListModal}
            >
              <SizableText color="$text" size="$bodySm">
                {`${historyBadgeCount}`}
              </SizableText>
            </Stack>
          ) : (
            <HeaderIconButton
              testID={SwapTestIDs.historyButton}
              icon="ClockTimeHistoryOutline"
              onPress={onOpenHistoryListModal}
              iconProps={{
                size: resolvedIconSize,
                color: iconColor ?? '$icon',
              }}
              size={resolvedButtonSize}
            />
          ))}
      </HeaderButtonGroup>
    </GlassButtonCapsule>
  );
};

export default SwapHeaderRightActionContainer;
