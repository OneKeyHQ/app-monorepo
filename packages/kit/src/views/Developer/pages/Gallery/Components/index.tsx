import { useState } from 'react';

import { useNavigation } from '@react-navigation/native';
import natsort from 'natsort';

import {
  Input,
  ListView,
  Page,
  View,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { openKeylessMigrationGallery } from '@onekeyhq/kit/src/views/KeylessMigration/openKeylessMigrationGallery';
import { useGalleryPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EGalleryRoutes } from '@onekeyhq/shared/src/routes';

if (platformEnv.isDev && platformEnv.isNative) {
  globalThis.__CURRENT_FILE_PATH__ = '';
}

const Index = () => {
  const [gallery, setGallery] = useGalleryPersistAtom();
  const { galleryLastRoute } = gallery;
  const [searchQuery, setSearchQuery] = useState('');

  const navigation = useNavigation();
  const filteredComponents = Object.values(EGalleryRoutes)
    .filter((item) => item.startsWith('component'))
    .filter((item) => item.toLowerCase().includes(searchQuery.toLowerCase()))
    .toSorted((a, b) => natsort({ insensitive: true })(a, b));

  // The persisted pin may reference a gallery page that has since been
  // removed in favor of CSF stories.
  if (
    galleryLastRoute &&
    Object.values(EGalleryRoutes).includes(galleryLastRoute)
  ) {
    filteredComponents.unshift(galleryLastRoute);
  }

  const tabBarHeight = useScrollContentTabBarOffset();
  return (
    <Page>
      <Page.Body>
        <View
          style={{
            width: '90%',
            maxWidth: 640,
            alignSelf: 'center',
          }}
        >
          <Input
            testID="developer-gallery-search-input"
            placeholder="Search components..."
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
        <ListView
          estimatedItemSize="$11"
          flex={1}
          contentContainerStyle={{
            py: 20,
            pb: tabBarHeight,
          }}
          data={filteredComponents}
          renderItem={({ item }) => (
            <ListItem
              style={{ width: '90%', maxWidth: 640, alignSelf: 'center' }}
              key={item.replace('component-', '')}
              testID={`gallery-route-${item}`}
              drillIn
              onPress={() => {
                if (item === EGalleryRoutes.ComponentKeylessMigration) {
                  openKeylessMigrationGallery();
                } else {
                  // @ts-expect-error
                  navigation.navigate(item);
                }

                setGallery((v) => ({
                  ...v,
                  galleryLastRoute: item,
                }));
              }}
              title={
                (galleryLastRoute === item ? '📌 ' : '') +
                item.replace('component-', '').charAt(0).toUpperCase() +
                item.replace('component-', '').substring(1)
              }
            />
          )}
          keyExtractor={(_, index) => index.toString()}
        />
      </Page.Body>
    </Page>
  );
};

export default Index;
