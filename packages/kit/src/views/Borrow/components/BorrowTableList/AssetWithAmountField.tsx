import { Image, SizableText, XStack, YStack } from '@onekeyhq/components';
import { EarnText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText';
import type {
  IBorrowBalance,
  IBorrowToken,
  IEarnText,
} from '@onekeyhq/shared/types/staking';

import { BorrowAssetToken } from '../BorrowAssetToken';

import { BorrowBalanceText } from './BorrowBalanceText';
import { CollateralBadge } from './CollateralBadge';
import { FieldWrapper } from './FieldWrapper';

type IAssetFieldToken = Pick<IBorrowToken, 'logoURI' | 'symbol'>;

type IAssetWithAmountFieldProps = {
  token: IAssetFieldToken;
  canBeCollateral?: boolean;
  amountLabel?: IEarnText;
  balance: IBorrowBalance;
  platformBonusApy?: {
    title: IEarnText;
    logoURI?: string;
  };
};

export const AssetWithAmountField = ({
  token,
  canBeCollateral,
  amountLabel,
  balance,
  platformBonusApy,
}: IAssetWithAmountFieldProps) => {
  return (
    <FieldWrapper flex={1}>
      <XStack ai="center">
        <BorrowAssetToken
          size="md"
          logoURI={token.logoURI}
          symbol={token.symbol}
        />
        <YStack ml="$3" gap="$0.5">
          <XStack ai="center" gap="$1">
            <SizableText size="$bodyMdMedium" color="$text">
              {token.symbol}
            </SizableText>
            <CollateralBadge canBeCollateral={canBeCollateral} />
          </XStack>
          {platformBonusApy ? (
            <XStack ai="center" gap="$1">
              <EarnText
                text={platformBonusApy.title}
                size="$bodySmMedium"
                color="$textSuccess"
                whiteSpace="nowrap"
              />
              {platformBonusApy.logoURI ? (
                <Image
                  src={platformBonusApy.logoURI}
                  width="$3.5"
                  height="$3.5"
                />
              ) : null}
            </XStack>
          ) : null}
          <XStack ai="center" gap="$1">
            <EarnText text={amountLabel} size="$bodySm" color="$textSubdued" />
            <BorrowBalanceText
              kind="balance"
              text={balance.title}
              value={balance.number ?? balance.amount}
              size="$bodySm"
              color="$textSubdued"
            />
            {balance.description?.text ? (
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                accessibilityLabel={`(${balance.description.text})`}
                aria-label={`(${balance.description.text})`}
              >
                (
                <BorrowBalanceText
                  kind="fiat"
                  text={{ text: balance.description.text }}
                  size="$bodySm"
                  color="$textSubdued"
                />
                )
              </SizableText>
            ) : null}
          </XStack>
        </YStack>
      </XStack>
    </FieldWrapper>
  );
};
