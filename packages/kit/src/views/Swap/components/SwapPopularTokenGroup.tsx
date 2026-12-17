import { memo } from 'react';

import { StyleSheet } from 'react-native';

import { Image, SizableText, XStack } from '@onekeyhq/components';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

interface ISwapPopularTokenGroupProps {
  onSelectToken: (token: ISwapToken) => void;
  tokens: ISwapToken[];
  variant?: 'default' | 'desktop' | 'earnDesktop';
}

const SwapPopularTokenGroup = ({
  onSelectToken,
  tokens,
  variant = 'default',
}: ISwapPopularTokenGroupProps) => {
  const isDesktop = variant !== 'default';
  const defaultPadding = isDesktop ? '$2' : '$1.5';
  const paddingProps =
    variant === 'earnDesktop' ? { pl: 11, pr: 9 } : { px: defaultPadding };
  const desktopLabelPadding = variant === 'earnDesktop' ? 4 : '$1.5';
  const getKeyboardProps = (token: ISwapToken) =>
    variant === 'earnDesktop'
      ? {
          tabIndex: 0,
          onKeyDown: (event: {
            key: string;
            repeat?: boolean;
            target?: unknown;
            currentTarget?: unknown;
            preventDefault: () => void;
          }) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              if (!event.repeat) onSelectToken(token);
            }
          },
        }
      : undefined;
  return (
    <XStack
      pt={isDesktop ? '$1.5' : '$1'}
      pb={isDesktop ? '$2' : '$3'}
      gap={isDesktop ? '$2' : '$1.5'}
      flexWrap="wrap"
    >
      {tokens.map((token) => (
        <XStack
          key={token.contractAddress}
          role="button"
          userSelect="none"
          alignItems="center"
          {...paddingProps}
          height={isDesktop ? 36 : undefined}
          py="$1"
          bg="$bg"
          borderRadius={isDesktop ? '$full' : '$4'}
          borderWidth={StyleSheet.hairlineWidth}
          borderColor="$borderSubdued"
          hoverStyle={{
            bg: '$bgHover',
          }}
          pressStyle={{
            bg: '$bgActive',
          }}
          focusable
          focusVisibleStyle={{
            outlineColor: '$focusRing',
            outlineStyle: 'solid',
            outlineWidth: 2,
            outlineOffset: 2,
          }}
          onPress={() => {
            onSelectToken(token);
          }}
          {...getKeyboardProps(token)}
          disabledStyle={{
            opacity: 0.5,
          }}
        >
          <Image
            size={isDesktop ? '$5' : '$4.5'}
            borderRadius="$full"
            source={{
              uri: token.logoURI,
            }}
          />
          <SizableText
            pl={isDesktop ? desktopLabelPadding : '$1'}
            size={isDesktop ? '$bodyMdMedium' : '$bodyLgMedium'}
          >
            {token.symbol}
          </SizableText>
        </XStack>
      ))}
    </XStack>
  );
};

export default memo(SwapPopularTokenGroup);
