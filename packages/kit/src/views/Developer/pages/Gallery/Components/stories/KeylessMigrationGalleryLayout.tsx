import { type ReactNode, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  DesktopDragZoneBox,
  HeaderIconButton,
  Icon,
  Page,
  ScrollView,
  Select,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import {
  DESKTOP_MODE_UI_HEADER_HEIGHT,
  WINDOWS_OVERLAY_BUTTONS_WIDTH,
} from '@onekeyhq/components/src/utils/sidebar';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IKeylessMigrationGalleryStep as IStep } from '@onekeyhq/shared/src/routes';

export function ToggleRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <XStack width="100%" alignItems="center" gap="$2" minHeight="$9">
      <SizableText
        flex={1}
        minWidth={0}
        size="$bodySm"
        cursor="pointer"
        onPress={() => onChange(!value)}
      >
        {label}
      </SizableText>
      <Switch
        size="small"
        accessibilityLabel={label}
        value={value}
        onChange={onChange}
      />
    </XStack>
  );
}

export function KeylessMigrationGalleryLayout({
  steps,
  activeStep,
  onChange,
  onShowAll,
  controls,
  children,
}: {
  steps: { value: IStep; label: string }[];
  activeStep: IStep;
  onChange: (step: IStep) => void;
  onShowAll: () => void;
  controls: ReactNode;
  children: ReactNode;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { top, bottom } = useSafeAreaInsets();
  const { gtMd: wide, gtLg } = useMedia();
  const [expanded, setExpanded] = useState(false);
  const index = steps.findIndex((step) => step.value === activeStep);
  const previous = steps[index - 1];
  const next = steps[index + 1];
  const navigationButtons = (
    <XStack gap="$1.5" alignItems="center">
      <Button
        testID="gallery-prev-step"
        size={wide ? 'medium' : 'small'}
        flex={wide ? 1 : undefined}
        variant="secondary"
        icon="ChevronLeftSmallOutline"
        disabled={!previous}
        onPress={() => {
          if (previous) onChange(previous.value);
        }}
      >
        Prev
      </Button>
      <Button
        testID="gallery-next-step"
        size={wide ? 'medium' : 'small'}
        flex={wide ? 1 : undefined}
        variant="secondary"
        iconAfter="ChevronRightSmallOutline"
        disabled={!next}
        onPress={() => {
          if (next) onChange(next.value);
        }}
      >
        Next
      </Button>
    </XStack>
  );
  const showAll = (
    <Button
      size="small"
      variant="secondary"
      testID="gallery-show-all"
      onPress={onShowAll}
    >
      Show All
    </Button>
  );
  const panelWidth = gtLg ? '19%' : '22%';
  return (
    <Page scrollEnabled={false}>
      <Page.Body minHeight={0} pb={bottom}>
        <DesktopDragZoneBox
          pt={top}
          px="$5"
          pr={
            platformEnv.isDesktopWin || platformEnv.isDesktopLinux
              ? WINDOWS_OVERLAY_BUTTONS_WIDTH
              : '$5'
          }
        >
          <XStack
            minHeight={DESKTOP_MODE_UI_HEADER_HEIGHT}
            alignItems="center"
            gap="$2"
          >
            <Stack width="$6" />
            <SizableText
              flex={1}
              size="$headingLg"
              textAlign="center"
              numberOfLines={1}
            >
              Keyless Migration Gallery
            </SizableText>
            <HeaderIconButton
              testID="gallery-close"
              accessibilityLabel={intl.formatMessage({
                id: ETranslations.global_close,
              })}
              icon="CrossedLargeOutline"
              onPress={() => navigation.pop()}
            />
          </XStack>
        </DesktopDragZoneBox>
        <YStack
          testID="gallery-workspace"
          bg="$bgSubdued"
          flex={1}
          minHeight={0}
          width="100%"
        >
          <Stack
            flex={1}
            minHeight={0}
            width="100%"
            maxWidth={1400}
            alignSelf="center"
            flexDirection={wide ? 'row' : 'column'}
            gap="$6"
            p="$6"
            $lg={{ p: '$3', gap: '$3' }}
            $md={{ p: '$1.5', gap: '$1.5' }}
          >
            {wide ? (
              <YStack
                testID="gallery-steps"
                width={panelWidth}
                gap="$3"
                minHeight={0}
              >
                <SizableText px="$2" py="$1.5" size="$headingMd">
                  Steps
                </SizableText>
                <ScrollView
                  flex={1}
                  contentContainerStyle={{ flexGrow: 1 }}
                  keyboardShouldPersistTaps="handled"
                >
                  <YStack flexGrow={1} gap="$1">
                    {steps.map((step) => {
                      const selected = activeStep === step.value;
                      return (
                        <XStack
                          key={step.value}
                          testID={`gallery-tab-${step.value}`}
                          render={
                            <button type="button" aria-label={step.label} />
                          }
                          role="button"
                          accessibilityState={{ selected }}
                          cursor="pointer"
                          alignItems="center"
                          gap="$1"
                          flex={1}
                          minHeight="$8"
                          maxHeight="$11"
                          px="$2.5"
                          py="$1"
                          bg={selected ? '$bgApp' : 'transparent'}
                          hoverStyle={{
                            bg: selected ? '$bgApp' : '$bgHover',
                          }}
                          pressStyle={{ bg: '$bgActive' }}
                          borderRadius="$3"
                          borderWidth={0}
                          onPress={() => onChange(step.value)}
                        >
                          <SizableText
                            flex={1}
                            minWidth={0}
                            textAlign="left"
                            size={selected ? '$bodyMdMedium' : '$bodyMd'}
                            color={selected ? '$text' : '$textSubdued'}
                          >
                            {step.label}
                          </SizableText>
                          {selected ? (
                            <Icon
                              name="ChevronRightSmallOutline"
                              size="$4"
                              color="$iconSubdued"
                            />
                          ) : null}
                        </XStack>
                      );
                    })}
                  </YStack>
                </ScrollView>
                {navigationButtons}
              </YStack>
            ) : (
              <XStack alignItems="center" gap="$1.5">
                <Stack flex={1} minWidth={0}>
                  <Select
                    title="Migration step"
                    testID="gallery-step-picker"
                    value={activeStep}
                    items={steps}
                    onChange={onChange}
                    defaultTriggerInputProps={{ size: 'small' }}
                  />
                </Stack>
                {showAll}
              </XStack>
            )}

            <YStack
              testID="gallery-preview"
              flex={1}
              minWidth={0}
              minHeight={0}
              borderRadius="$4"
              borderWidth={1}
              borderColor="$borderSubdued"
              bg="$bgApp"
              overflow="hidden"
            >
              {children}
            </YStack>

            <YStack
              testID="gallery-controls"
              width={wide ? panelWidth : '100%'}
              minHeight={0}
              gap="$2"
              $md={{ maxHeight: '40%', px: '$2', py: '$1' }}
            >
              {wide ? (
                <XStack
                  alignItems="center"
                  justifyContent="space-between"
                  gap="$1"
                >
                  <SizableText size="$headingMd">Controls</SizableText>
                  {showAll}
                </XStack>
              ) : (
                <XStack alignItems="center" gap="$1.5">
                  <XStack
                    testID="gallery-toggle-controls"
                    flex={1}
                    minWidth={0}
                    minHeight="$8"
                    alignItems="center"
                    gap="$1"
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    cursor="pointer"
                    onPress={() => setExpanded((open) => !open)}
                  >
                    <Icon
                      name={
                        expanded
                          ? 'ChevronDownSmallOutline'
                          : 'ChevronRightSmallOutline'
                      }
                      size="$4"
                      color="$iconSubdued"
                    />
                    <SizableText
                      flexShrink={1}
                      numberOfLines={1}
                      size="$bodySmMedium"
                      color="$textSubdued"
                    >
                      Controls
                    </SizableText>
                  </XStack>
                  {navigationButtons}
                </XStack>
              )}
              {wide || expanded ? (
                <ScrollView
                  key={activeStep}
                  flexGrow={wide ? 1 : 0}
                  flexShrink={1}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  <XStack flexWrap="wrap" gap="$2" alignItems="center" py="$1">
                    {controls}
                  </XStack>
                </ScrollView>
              ) : null}
            </YStack>
          </Stack>
        </YStack>
      </Page.Body>
    </Page>
  );
}
