import { memo } from 'react';
import type { ComponentProps } from 'react';

import { SizableText, XStack } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import type { ITokenSize } from '@onekeyhq/kit/src/components/Token';

import { usdtLogoURI } from './renaissNetwork';

export const UsdtAmount = memo(function UsdtAmount({
  amount,
  size,
  iconSize = 'xxs',
  subdued,
  numberOfLines,
}: {
  amount: string;
  size: ComponentProps<typeof SizableText>['size'];
  iconSize?: ITokenSize;
  subdued?: boolean;
  numberOfLines?: number;
}) {
  return (
    <XStack
      ai="center"
      gap="$1"
      maxWidth="100%"
      accessible
      accessibilityLabel={`${amount} USDT`}
    >
      <Token size={iconSize} symbol="USDT" tokenImageUri={usdtLogoURI} />
      <SizableText
        size={size}
        color={subdued ? '$textSubdued' : '$text'}
        flexShrink={1}
        numberOfLines={numberOfLines}
        fontVariant={['tabular-nums']}
      >
        {amount}
      </SizableText>
    </XStack>
  );
});
