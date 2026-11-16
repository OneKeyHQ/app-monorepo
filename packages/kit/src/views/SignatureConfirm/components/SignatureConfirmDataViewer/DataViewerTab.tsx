import { useState } from 'react';

import { useIntl } from 'react-intl';

import {
  IconButton,
  SizableText,
  Skeleton,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SignatureConfirmTestIDs } from '../../testIDs';
import { getSignGuardKeyProps } from '../SignatureConfirmPage/SignatureConfirmRow';

import { DataViewer } from './DataViewer';

type IProps = {
  dataGroup: {
    title: string;
    data: string;
    // Still being read: its tab is in place, and its card waits.
    isLoading?: boolean;
  }[];
  showEmptyData?: boolean;
  showCopy?: boolean;
};

function DataViewerTab(props: IProps) {
  const { dataGroup, showEmptyData, showCopy } = props;
  const { copyText } = useClipboard();
  const [activeDataGroupIndex, setActiveDataGroupIndex] = useState(0);

  const items = showEmptyData
    ? dataGroup
    : dataGroup.filter((item) => item.data);

  return (
    <YStack gap="$2.5" testID={SignatureConfirmTestIDs.DataViewerTab}>
      <XStack>
        <XStack gap="$4" flex={1}>
          {items.map((item, index) => (
            <YStack
              key={item.title}
              px="$1"
              mx="$-1"
              userSelect="none"
              borderRadius="$1"
              hoverStyle={{
                bg: '$bgHover',
              }}
              pressStyle={{
                bg: '$bgActive',
              }}
              focusable
              focusVisibleStyle={{
                outlineColor: '$focusRing',
                outlineWidth: 2,
                outlineStyle: 'solid',
                outlineOffset: 0,
              }}
              onPress={() => {
                setActiveDataGroupIndex(index);
              }}
            >
              <SizableText
                size={
                  activeDataGroupIndex === index ? '$bodyMdMedium' : '$bodyMd'
                }
                color={
                  activeDataGroupIndex === index ? '$text' : '$textSubdued'
                }
              >
                {item.title}
              </SizableText>
            </YStack>
          ))}
        </XStack>
        {showCopy ? (
          <IconButton
            testID={SignatureConfirmTestIDs.DataViewerCopy}
            variant="tertiary"
            icon="Copy3Outline"
            size="small"
            onPress={() => {
              copyText(items[activeDataGroupIndex].data);
            }}
          />
        ) : null}
      </XStack>
      <DataViewer
        key={activeDataGroupIndex}
        data={items[activeDataGroupIndex].data}
      />
    </YStack>
  );
}

// The raw data on the new confirm page, pushed in place of the request (S7.2): its tabs and a copy button over the data,
// in mono on a card. A single kind of data (a message) has no tabs; with the copy in the page's header instead, the card
// sits right under the header.
function DataViewerPage({
  dataGroup,
  isCopyInHeader,
}: {
  dataGroup: IProps['dataGroup'];
  isCopyInHeader?: boolean;
}) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  const items = dataGroup.filter((item) => item.data || item.isLoading);
  // Kept by name, so a tab that turns up late never moves the one picked.
  const [activeTitle, setActiveTitle] = useState<string>();
  const active = items.find((item) => item.title === activeTitle) ?? items[0];
  const hasTabs = items.length > 1;
  return (
    <YStack pt="$4" gap="$3" testID={SignatureConfirmTestIDs.DataViewerTab}>
      {hasTabs || !isCopyInHeader ? (
        <XStack alignItems="center" justifyContent="space-between">
          {hasTabs ? (
            <XStack role="tablist" gap="$4">
              {items.map((item) => {
                const isActive = item === active;
                const pick = () => setActiveTitle(item.title);
                return (
                  <YStack
                    key={item.title}
                    role="tab"
                    aria-selected={isActive}
                    py="$3"
                    my="$-3"
                    px="$1"
                    mx="$-1"
                    borderRadius="$1"
                    cursor="pointer"
                    userSelect="none"
                    hoverStyle={{ bg: '$bgHover' }}
                    pressStyle={{ bg: '$bgActive' }}
                    focusVisibleStyle={{
                      outlineColor: '$focusRing',
                      outlineWidth: 2,
                      outlineStyle: 'solid',
                      outlineOffset: 0,
                    }}
                    {...(platformEnv.isNative
                      ? undefined
                      : getSignGuardKeyProps(pick))}
                    onPress={pick}
                  >
                    <SizableText
                      size={isActive ? '$bodyMdMedium' : '$bodyMd'}
                      color={isActive ? '$text' : '$textSubdued'}
                    >
                      {item.title}
                    </SizableText>
                  </YStack>
                );
              })}
            </XStack>
          ) : (
            <YStack />
          )}
          {isCopyInHeader ? null : (
            <IconButton
              testID={SignatureConfirmTestIDs.DataViewerCopy}
              aria-label={intl.formatMessage({ id: ETranslations.global_copy })}
              variant="tertiary"
              icon="Copy3Outline"
              my="$-2"
              mr="$-2"
              disabled={!active?.data}
              onPress={() => {
                if (active?.data) {
                  copyText(active.data);
                }
              }}
            />
          )}
        </XStack>
      ) : null}
      {active ? (
        <YStack
          borderRadius="$3"
          borderCurve="continuous"
          bg="$bgSubdued"
          px="$3.5"
          py="$3"
        >
          {active.data ? (
            <SizableText
              size="$bodySm"
              fontFamily="$monoMedium"
              selectable
              style={{ wordBreak: 'break-all' }}
            >
              {active.data}
            </SizableText>
          ) : (
            <YStack gap="$2" py="$1">
              <Skeleton width="100%" height="$3" radius={8} />
              <Skeleton width="60%" height="$3" radius={8} />
            </YStack>
          )}
        </YStack>
      ) : null}
    </YStack>
  );
}

export { DataViewerTab, DataViewerPage };
