import { XStack, YStack } from '@onekeyhq/components';

import { Token } from '../../../components/Token';

export const SwapTxHistoryAvatar = ({
  fromUri,
  toUri,
  fromSymbol,
  toSymbol,
}: {
  fromUri: string;
  toUri: string;
  fromSymbol?: string;
  toSymbol?: string;
}) => (
  <XStack w="$10" h="$10" userSelect="none" alignItems="center" py="$1">
    <YStack
      borderWidth={2}
      borderRadius="$full"
      borderColor="$bg"
      bg="$bgSubdued"
    >
      <Token w="$8" h="$8" tokenImageUri={fromUri} symbol={fromSymbol} />
    </YStack>
    <YStack
      borderWidth={2}
      borderRadius="$full"
      borderColor="$bg"
      ml="$-3.5"
      bg="$bgSubdued"
    >
      <Token w="$8" h="$8" tokenImageUri={toUri} symbol={toSymbol} />
    </YStack>
  </XStack>
);
