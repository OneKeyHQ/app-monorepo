import { useState } from 'react';

import {
  Icon,
  ListView,
  Page,
  SizableText,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';

import { CardTile } from './CardTile';
import { readKeptCards } from './catalog';

export default function Collection() {
  const [cards] = useState(readKeptCards);
  const { bottom } = useSafeAreaInsets();
  return (
    <Page>
      <Page.Header title="我的卡册" />
      <Page.Body>
        {cards.length ? (
          <ListView
            data={cards}
            numColumns={2}
            estimatedItemSize={280}
            keyExtractor={(card) => card.tokenId}
            contentContainerStyle={{ px: '$4', pt: '$4', pb: bottom + 16 }}
            ListHeaderComponent={
              <SizableText size="$headingMd" pb="$3">
                试玩收藏 · {cards.length} 张
              </SizableText>
            }
            renderItem={({ item, index }) => (
              <YStack
                pl={index % 2 ? '$1.5' : 0}
                pr={index % 2 ? 0 : '$1.5'}
                pb="$3"
              >
                <CardTile card={item} />
              </YStack>
            )}
          />
        ) : (
          <YStack flex={1} jc="center" ai="center" gap="$2" px="$5">
            <Icon name="AlbumsOutline" size="$10" color="$iconSubdued" />
            <SizableText size="$headingMd">卡册还是空的</SizableText>
            <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
              试玩开包后，点「保留卡片」即可加入卡册。
            </SizableText>
          </YStack>
        )}
      </Page.Body>
    </Page>
  );
}
