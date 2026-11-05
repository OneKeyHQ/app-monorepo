import { useCallback, useEffect, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  Input,
  NumberSizeableText,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useTokenApproveAllowance } from '@onekeyhq/kit/src/hooks/useTokenApproveAllowance';
import {
  useSignatureConfirmActions,
  useTokenApproveInfoAtom,
  useUnsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeCustomSave } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IDisplayComponentApprove } from '@onekeyhq/shared/types/signatureConfirm';

import { SignatureConfirmTestIDs } from '../../testIDs';

// From here on an amount is taken as unlimited, as today's editor takes it.
const ALLOWANCE_MAX = 10_000_000_000_000;

type IApprovalAmountProps = {
  accountId: string;
  networkId: string;
  approval: IDisplayComponentApprove;
};

function isUnlimitedAllowance(amount: string, isUnlimited?: boolean) {
  const amountBN = new BigNumber(amount);
  return (
    Boolean(isUnlimited) ||
    !amountBN.isFinite() ||
    amountBN.isGreaterThanOrEqualTo(ALLOWANCE_MAX)
  );
}

function AllowanceText({
  amount,
  isUnlimited,
  symbol,
}: {
  amount: string;
  isUnlimited?: boolean;
  symbol: string;
}) {
  const intl = useIntl();
  if (isUnlimitedAllowance(amount, isUnlimited)) {
    return (
      <SizableText size="$bodyMd">
        {`${intl.formatMessage({
          id: ETranslations.swap_page_provider_approve_amount_un_limit,
        })} ${symbol}`}
      </SizableText>
    );
  }
  return (
    <NumberSizeableText
      size="$bodyMd"
      formatter="balance"
      formatterOptions={{ tokenSymbol: symbol }}
    >
      {amount}
    </NumberSizeableText>
  );
}

// The request is built again with the amount, as today's editor does.
function useUpdateApprovalAmount({
  accountId,
  networkId,
  approval,
}: IApprovalAmountProps) {
  const [unsignedTxs] = useUnsignedTxsAtom();
  const { updateUnsignedTxs } = useSignatureConfirmActions().current;
  return useCallback(
    async ({
      allowance,
      isUnlimited,
    }: {
      allowance: string;
      isUnlimited: boolean;
    }) => {
      const unsignedTx = await backgroundApiProxy.serviceSend.updateUnsignedTx({
        accountId,
        networkId,
        unsignedTx: unsignedTxs[0],
        tokenApproveInfo: {
          allowance,
          isUnlimited,
          approveType: approval.approveType,
        },
      });
      updateUnsignedTxs([unsignedTx]);
    },
    [
      accountId,
      approval.approveType,
      networkId,
      unsignedTxs,
      updateUnsignedTxs,
    ],
  );
}

// The approval's amount, pushed in place of the request (T4.1): what the site asked or Custom; a tap on the site's request
// picks it and goes back, Custom pushes its field over them (T4.2).
export function ApprovalAmountChoices({
  onClose,
  onOpenCustom,
  ...props
}: IApprovalAmountProps & { onClose: () => void; onOpenCustom: () => void }) {
  const intl = useIntl();
  const { approval } = props;
  const [{ originalAllowance, originalIsUnlimited }] =
    useTokenApproveInfoAtom();
  const updateAmount = useUpdateApprovalAmount(props);
  const symbol = approval.token.info.symbol;
  const isCurrentUnlimited = isUnlimitedAllowance(
    approval.amountParsed,
    approval.isInfiniteAmount,
  );
  const isSiteRequest =
    originalAllowance === '' ||
    (isCurrentUnlimited
      ? isUnlimitedAllowance(originalAllowance, originalIsUnlimited)
      : new BigNumber(approval.amountParsed).isEqualTo(originalAllowance));
  const rows = [
    {
      key: 'site',
      isSelected: isSiteRequest,
      label: intl.formatMessage({
        id: ETranslations.tx_confirm_approval_site_request__title,
      }),
      value: (
        <AllowanceText
          amount={originalAllowance || approval.amountParsed}
          isUnlimited={originalIsUnlimited}
          symbol={symbol}
        />
      ),
      onPress: () => {
        if (!isSiteRequest) {
          void updateAmount({
            allowance: originalAllowance,
            isUnlimited: originalIsUnlimited,
          });
        }
        onClose();
      },
    },
    {
      key: 'custom',
      isSelected: !isSiteRequest,
      label: intl.formatMessage({ id: ETranslations.content__custom }),
      value: (
        <XStack alignItems="center" gap="$3">
          {isSiteRequest ? null : (
            <AllowanceText
              amount={approval.amountParsed}
              isUnlimited={approval.isInfiniteAmount}
              symbol={symbol}
            />
          )}
          <Icon
            name="ChevronRightSmallOutline"
            size="$5"
            color="$iconSubdued"
            mr="$-1.5"
          />
        </XStack>
      ),
      onPress: onOpenCustom,
    },
  ];
  return (
    <YStack
      role="radiogroup"
      aria-label={intl.formatMessage({
        id: ETranslations.tx_confirm_approval_amount__title,
      })}
      mt="$-2"
      mb="$-2"
    >
      {rows.map((row, index) => (
        <YStack key={row.key}>
          {index > 0 ? (
            <YStack
              height={StyleSheet.hairlineWidth}
              ml="$8"
              bg="$borderSubdued"
            />
          ) : null}
          <XStack
            role={row.key === 'custom' ? 'button' : 'radio'}
            aria-checked={row.key === 'custom' ? undefined : row.isSelected}
            alignItems="center"
            gap="$3"
            py="$3.5"
            cursor="pointer"
            pressStyle={{ opacity: 0.6 }}
            onPress={row.onPress}
          >
            <YStack width="$5">
              {row.isSelected ? (
                <Icon name="CheckLargeOutline" size="$5" color="$icon" />
              ) : null}
            </YStack>
            <SizableText
              flex={1}
              minWidth={0}
              size={row.isSelected ? '$bodyLgMedium' : '$bodyLg'}
            >
              {row.label}
            </SizableText>
            {row.value}
          </XStack>
        </YStack>
      ))}
    </YStack>
  );
}

// Custom, pushed over the choices (T4.2): any amount, no least, the number pad up at once; the page's footer carries Save,
// on once there is a number.
export function ApprovalAmountCustom({
  onSaved,
  onSaveChange,
  ...props
}: IApprovalAmountProps & {
  onSaved: () => void;
  onSaveChange: (save: ITxFeeCustomSave | undefined) => void;
}) {
  const intl = useIntl();
  const { accountId, networkId, approval } = props;
  const updateAmount = useUpdateApprovalAmount(props);
  const { token } = approval;
  const [value, setValue] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const { allowanceParsed, isLoading } = useTokenApproveAllowance({
    enabled: true,
    accountId,
    networkId,
    tokenAddress: token.info.address,
    spender: approval.spender,
  });

  const onChangeText = useCallback(
    (text: string) => {
      if (text === '') {
        setValue('');
        return;
      }
      const decimals = token.info.decimals;
      const pattern =
        decimals > 0 ? new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`) : /^\d*$/;
      if (pattern.test(text)) {
        setValue(text);
      }
    },
    [token.info.decimals],
  );

  const isValid = value !== '' && new BigNumber(value).isFinite();
  const save = useCallback(async () => {
    const amountBN = new BigNumber(value);
    if (value === '' || !amountBN.isFinite()) {
      return;
    }
    await updateAmount({
      allowance: amountBN.toFixed(),
      isUnlimited: amountBN.isGreaterThanOrEqualTo(ALLOWANCE_MAX),
    });
    onSaved();
  }, [onSaved, updateAmount, value]);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    onSaveChange({
      isDisabled: !isValid,
      onSave: () => {
        void saveRef.current();
      },
    });
  }, [isValid, onSaveChange]);
  useEffect(() => () => onSaveChange(undefined), [onSaveChange]);

  return (
    <YStack gap="$4">
      <Input
        testID={SignatureConfirmTestIDs.ApprovalAmountInput}
        aria-label={intl.formatMessage({ id: ETranslations.content__custom })}
        autoFocus
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        keyboardType="decimal-pad"
        placeholder="0"
        size="large"
        h={60}
        py="$0"
        pl="$0"
        pr="$0"
        fontSize={28}
        fontWeight="600"
        containerProps={{
          h: 64,
          borderRadius: '$4',
          bg: '$bgStrong',
          borderWidth: 2,
          borderColor: isFocused ? '$borderActive' : '$transparent',
        }}
        leftAddOnProps={{
          renderContent: (
            <XStack h="100%" alignItems="center" pl="$4" pr="$3">
              <Token
                size="md"
                tokenImageUri={token.info.logoURI}
                networkId={approval.networkId ?? token.info.networkId}
              />
            </XStack>
          ),
        }}
        addOns={[
          {
            renderContent: (
              <XStack h="100%" alignItems="center" pl="$3" pr="$4">
                <SizableText size="$bodyLgMedium" color="$textSubdued">
                  {token.info.symbol}
                </SizableText>
              </XStack>
            ),
          },
        ]}
      />
      <YStack
        pt="$1"
        borderTopWidth={StyleSheet.hairlineWidth}
        borderTopColor="$borderSubdued"
      >
        <XStack
          alignItems="center"
          justifyContent="space-between"
          gap="$4"
          py="$3"
        >
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.approve_edit_current_allowance,
            })}
          </SizableText>
          {isLoading ? (
            <Skeleton.BodyMd />
          ) : (
            <AllowanceText
              amount={allowanceParsed ?? '0'}
              symbol={token.info.symbol}
            />
          )}
        </XStack>
      </YStack>
    </YStack>
  );
}
