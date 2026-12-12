import {
  Page,
  ScrollView,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IPageScreenProps } from '@onekeyhq/components';
import { EDiscoveryModalRoutes } from '@onekeyhq/shared/src/routes';
import type { IDiscoveryModalParamList } from '@onekeyhq/shared/src/routes';

import { PackArtwork } from './PackArtwork';

export default function AllPacks({
  route,
  navigation,
}: IPageScreenProps<
  IDiscoveryModalParamList,
  EDiscoveryModalRoutes.GachaAllPacks
>) {
  return (
    <Page>
      <Page.Header title="全部卡包" />
      <Page.Body>
        <ScrollView>
          <XStack
            p="$5"
            rowGap="$5"
            flexWrap="wrap"
            jc="space-between"
            maxWidth={640}
            width="100%"
            alignSelf="center"
          >
            {route.params.packs.map((pack) => (
              <YStack
                key={pack.slug}
                width="48%"
                gap="$2"
                accessible
                accessibilityRole="button"
                accessibilityLabel={`${pack.name}, ${pack.price} USDT`}
                onPress={() =>
                  navigation.popTo(EDiscoveryModalRoutes.GachaDemo, {
                    selectedSlug: pack.slug,
                  })
                }
                pressStyle={{ opacity: 0.8 }}
              >
                <PackArtwork pack={pack} />
                <YStack gap="$0.5">
                  <SizableText size="$headingSm" numberOfLines={2}>
                    {pack.name}
                  </SizableText>
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {pack.price} USDT
                  </SizableText>
                </YStack>
              </YStack>
            ))}
          </XStack>
        </ScrollView>
      </Page.Body>
    </Page>
  );
}
