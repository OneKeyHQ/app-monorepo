import { useCallback, useState } from 'react';

import { useIntl } from 'react-intl';

import type { IDialogInstance } from '@onekeyhq/components';
import {
  Button,
  Dialog,
  Form,
  Icon,
  Input,
  SizableText,
  Stack,
  YStack,
} from '@onekeyhq/components';
import { useForm } from '@onekeyhq/components/src/hooks/useForm';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useOneKeyAuth } from '@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { PrimeLoginDialogCancelError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IRedemptionCenterSource } from '@onekeyhq/shared/src/logger/scopes/referral/scenes/redemption';
import { EPrizeRedemptionErrorCode } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import type { IRedemptionCodeResolveData } from '@onekeyhq/shared/src/referralCode/prizeClaim';
import { EBtcRewardErrorCode } from '@onekeyhq/shared/src/referralCode/type';
import type { IBtcRewardVerifyCodeData } from '@onekeyhq/shared/src/referralCode/type';
import {
  EModalReferFriendsRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';

import { recordRecentFeature } from '../../RecentFeatures/utils/recordRecentFeature';
import { RedemptionTestIDs } from '../testIDs';

import { showRedemptionSuccessDialog } from './RedemptionSuccessDialog';

const PRIZE_ONLY_ERROR_CODES = new Set<number>([
  EPrizeRedemptionErrorCode.UpgradeRequired,
  EPrizeRedemptionErrorCode.CodeUsed,
  EPrizeRedemptionErrorCode.CampaignNotStarted,
  EPrizeRedemptionErrorCode.CampaignEnded,
  EPrizeRedemptionErrorCode.CampaignPaused,
  EPrizeRedemptionErrorCode.ConfigChanged,
]);

interface IRedemptionFormValues {
  code: string;
}

export interface IRedemptionCenterDialogProps {
  initialCode?: string;
  source?: IRedemptionCenterSource;
  onClose?: () => Promise<void> | void;
  /** True once the dialog started closing (its exit animation included). */
  isClosed?: () => boolean;
  onSuccess?: () => void;
}

function RedemptionCenterDialogContent({
  initialCode,
  source = 'unknown',
  onClose,
  isClosed,
  onSuccess,
}: IRedemptionCenterDialogProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { isLoggedIn, loginOneKeyId } = useOneKeyAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Closing the dialog (or opening history) ends this content; a resolve that
  // lands after that must not open a flow over the new screen. The content
  // stays mounted through the exit animation, so the close start counts too.
  const isMounted = useIsMounted();
  const isDismissed = useCallback(
    () => !isMounted.current || Boolean(isClosed?.()),
    [isClosed, isMounted],
  );

  const form = useForm<IRedemptionFormValues>({
    defaultValues: {
      code: initialCode?.trim() ?? '',
    },
    mode: 'onChange',
  });

  const codeValue = form.watch('code');
  const hasInitialCode = Boolean(initialCode?.trim());

  const handleHistoryPress = useCallback(async () => {
    await onClose?.();
    navigation.pushModal(EModalRoutes.ReferFriendsModal, {
      screen: EModalReferFriendsRoutes.RedemptionHistory,
    });
  }, [navigation, onClose]);

  // The input stays editable while a code is checked. Once it holds another
  // code, the earlier one must not show an error, open a form or be redeemed.
  const isCodeReplaced = useCallback(
    (code: string) => form.getValues('code').trim() !== code,
    [form],
  );

  const showCodeError = useCallback(
    (code: string, message: string | undefined, preventClose?: () => void) => {
      preventClose?.();
      if (isCodeReplaced(code)) return;
      form.setError('code', {
        message:
          message ||
          intl.formatMessage({
            id: ETranslations.redemption_invalid_code_error,
          }),
      });
    },
    [form, intl, isCodeReplaced],
  );

  const openPrizeCampaign = useCallback(
    async (
      code: string,
      prizeCampaign: NonNullable<IRedemptionCodeResolveData['prizeCampaign']>,
    ) => {
      const { myClaim, ...config } = prizeCampaign;
      await onClose?.();
      navigation.pushModal(
        EModalRoutes.ReferFriendsModal,
        myClaim
          ? {
              screen: EModalReferFriendsRoutes.PrizeClaimDetail,
              params: { record: myClaim },
            }
          : {
              screen: EModalReferFriendsRoutes.PrizeClaim,
              params: { code, config },
            },
      );
    },
    [navigation, onClose],
  );

  const openBtcReward = useCallback(
    async (codeInfo: IBtcRewardVerifyCodeData) => {
      // Resolving only validates the code; the actual redemption is the
      // commit at the end of the BTC reward flow. Log success there.
      defaultLogger.referral.redemption.btcRewardCodeVerifyResult({
        result: 'success',
        source,
        hasInitialCode,
      });
      await onClose?.();
      navigation.pushModal(EModalRoutes.ReferFriendsModal, {
        screen: EModalReferFriendsRoutes.BtcRewardVerifyVoucher,
        params: {
          codeInfo: {
            codeId: codeInfo.codeId,
            batchName: codeInfo.batchName,
            rewardUsd: codeInfo.rewardUsd,
          },
        },
      });
    },
    [hasInitialCode, navigation, onClose, source],
  );

  // Rebate level codes need OneKey ID; the redemption center entry itself
  // does not, so log in only once the code is known to need it.
  const redeemRebateLevel = useCallback(
    async (code: string, preventClose?: () => void) => {
      if (!isLoggedIn) {
        try {
          await loginOneKeyId();
        } catch (loginError) {
          if (loginError instanceof PrimeLoginDialogCancelError) {
            preventClose?.();
            return;
          }
          throw loginError;
        }
        if (isCodeReplaced(code)) {
          preventClose?.();
          return;
        }
      }
      defaultLogger.referral.redemption.startRedeem(code);
      const result = await backgroundApiProxy.serviceReferralCode.redeemCode({
        code,
      });
      if (!result.success) {
        const message = result.error?.message;
        defaultLogger.referral.redemption.redeemFailed(
          code,
          message ?? 'Redemption failed',
        );
        showCodeError(code, message, preventClose);
        return;
      }
      defaultLogger.referral.redemption.redeemSuccess(code);
      await onClose?.();
      showRedemptionSuccessDialog({ upgradeInfo: result.upgradeInfo });
      onSuccess?.();
    },
    [
      isCodeReplaced,
      isLoggedIn,
      loginOneKeyId,
      onClose,
      onSuccess,
      showCodeError,
    ],
  );

  // The server tells what a code is; each type opens its own flow. Types
  // this version does not know (added later) read as unsupported.
  const performRedeem = useCallback(
    async (code: string, preventClose?: () => void) => {
      setIsSubmitting(true);
      form.clearErrors('code');
      // Which step threw decides what the catch logs.
      let stage: 'resolve' | 'open' | 'rebate' = 'resolve';
      try {
        const result =
          await backgroundApiProxy.serviceReferralCode.resolveRedemptionCode({
            code,
          });
        if (isDismissed()) return;
        if (isCodeReplaced(code)) {
          preventClose?.();
          return;
        }
        stage = 'open';
        if (!result.success) {
          // Campaign-state errors are prize-only; keep them out of BTC stats.
          // An unknown code reads as not_found, as it did before resolve
          // (resolve answers it, and a used BTC code, with CodeInvalid).
          const errorCode: number = result.error.code;
          if (!PRIZE_ONLY_ERROR_CODES.has(errorCode)) {
            defaultLogger.referral.redemption.btcRewardCodeVerifyResult({
              result:
                errorCode === EPrizeRedemptionErrorCode.CodeInvalid
                  ? 'not_found'
                  : 'failed',
              source,
              hasInitialCode,
              errorCode,
            });
          }
          showCodeError(
            code,
            result.error.code === EBtcRewardErrorCode.Unknown
              ? intl.formatMessage({
                  id: ETranslations.redemption_btc_confirm_error_desc,
                })
              : result.error.message,
            preventClose,
          );
          return;
        }
        const { type, prizeCampaign, btcReward, message } = result.data;
        if (type === 'prizeCampaign' && prizeCampaign) {
          await openPrizeCampaign(code, prizeCampaign);
          return;
        }
        if (type === 'btcReward' && btcReward) {
          await openBtcReward(btcReward);
          return;
        }
        // Prime codes still go through the rebate redeem as before; sending
        // them to the Prime page is a follow-up.
        if (type === 'rebateLevel' || type === 'prime') {
          defaultLogger.referral.redemption.btcRewardCodeVerifyResult({
            result: 'not_found',
            source,
            hasInitialCode,
            errorCode: EBtcRewardErrorCode.CodeNotFound,
          });
          stage = 'rebate';
          await redeemRebateLevel(code, preventClose);
          return;
        }
        showCodeError(code, message, preventClose);
      } catch (error) {
        const axiosError = error as {
          response?: { data?: { message?: string } };
        };
        const errorMessage =
          axiosError?.response?.data?.message ??
          (error instanceof Error ? error.message : String(error));
        if (stage === 'rebate') {
          defaultLogger.referral.redemption.redeemError(code, errorMessage);
        } else if (stage === 'resolve') {
          defaultLogger.referral.redemption.btcRewardCodeVerifyResult({
            result: 'failed',
            source,
            hasInitialCode,
            errorCode: EBtcRewardErrorCode.Unknown,
          });
        }
        showCodeError(code, errorMessage, preventClose);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      form,
      hasInitialCode,
      intl,
      isCodeReplaced,
      isDismissed,
      openBtcReward,
      openPrizeCampaign,
      redeemRebateLevel,
      showCodeError,
      source,
    ],
  );

  const handleRedeem = useCallback(
    async ({
      preventClose,
    }: IDialogInstance & { preventClose: () => void }) => {
      const code = form.getValues('code').trim();
      if (!code) {
        preventClose();
        return;
      }

      await performRedeem(code, preventClose);
    },
    [form, performRedeem],
  );

  const isButtonDisabled = !codeValue?.trim() || isSubmitting;

  return (
    <YStack mx="$-5">
      <Button
        testID={RedemptionTestIDs.historyBtn}
        variant="tertiary"
        size="medium"
        onPress={handleHistoryPress}
        position="absolute"
        top="$-5"
        left="$5"
        zIndex={1}
      >
        {intl.formatMessage({
          id: ETranslations.redemption_history_title,
        })}
      </Button>

      <YStack px="$5" py="$5" alignItems="center">
        <Stack bg="$bgStrong" borderRadius="$full" p="$3" mb="$5">
          <Icon name="TicketOutline" size="$10" color="$icon" />
        </Stack>

        <SizableText size="$headingXl" textAlign="center" mb="$1">
          {intl.formatMessage({
            id: ETranslations.redemption_center_title,
          })}
        </SizableText>
        <SizableText
          size="$bodyLg"
          color="$textSubdued"
          textAlign="center"
          mb="$5"
        >
          {intl.formatMessage({
            id: ETranslations.redemption_center_description,
          })}
        </SizableText>

        <YStack width="100%">
          <Form form={form}>
            <Form.Field name="code">
              <Input
                testID={RedemptionTestIDs.codeInput}
                size="large"
                placeholder={intl.formatMessage({
                  id: ETranslations.redemption_enter_code_placeholder,
                })}
                autoCapitalize="characters"
                autoCorrect={false}
              />
            </Form.Field>
          </Form>
        </YStack>
      </YStack>

      <Dialog.Footer
        showCancelButton={false}
        onConfirm={handleRedeem}
        onConfirmText={intl.formatMessage({
          id: ETranslations.redemption_redeem_button,
        })}
        confirmButtonProps={{
          disabled: isButtonDisabled,
          loading: isSubmitting,
        }}
      />
    </YStack>
  );
}

export function showRedemptionCenterDialog(
  props: Omit<IRedemptionCenterDialogProps, 'onClose'> = {},
): IDialogInstance {
  const { initialCode, onSuccess, source = 'unknown' } = props;
  defaultLogger.referral.redemption.redemptionCenterOpen({
    source,
    hasInitialCode: Boolean(initialCode?.trim()),
  });

  recordRecentFeature('redeem');

  let closed = false;
  const dialog = Dialog.show({
    showFooter: false,
    onCloseStart: () => {
      closed = true;
    },
    renderContent: (
      <RedemptionCenterDialogContent
        initialCode={initialCode}
        source={source}
        onSuccess={onSuccess}
        isClosed={() => closed}
        onClose={async () => {
          await dialog.close();
        }}
      />
    ),
  });
  return dialog;
}
