import { type PropsWithChildren, useCallback } from 'react';

import type { INoticeProps } from '@onekeyhq/components';
import {
  SizableText,
  Skeleton,
  Stack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import type { IHostSecurity } from '@onekeyhq/shared/types/discovery';

import { DAppConnectionTestIDs } from '../../testIDs';

import { DAppRiskyAlert } from './DAppRiskyAlert';
import { DAppSignMessageAlert } from './DAppSignMessagAlert';
import { DAppSiteMark } from './DAppSiteMark';

function DAppRequestLayout({
  title,
  subtitle,
  subtitleShown = true,
  origin,
  sourceInfo,
  urlSecurityInfo,
  favicon,
  children,
  displaySignMessageAlert,
  signMessageAlertProps,
  fullScreen = true,
}: PropsWithChildren<{
  title: string;
  subtitle?: string;
  subtitleShown?: boolean;
  origin: string;
  sourceInfo?: IDappSourceInfo;
  urlSecurityInfo?: IHostSecurity;
  favicon?: string; // for WalletConnect
  displaySignMessageAlert?: boolean;
  signMessageAlertProps?: INoticeProps;
  fullScreen?: boolean;
}>) {
  const { top } = useSafeAreaInsets();

  const renderSubtitle = useCallback(() => {
    if (!subtitleShown) {
      return null;
    }
    if (!subtitle || !subtitle.length) {
      return (
        <Skeleton
          w={118}
          h="$6"
          $md={{
            w: '75%',
            h: '$12',
          }}
        />
      );
    }
    return (
      <SizableText color="$textSubdued" size="$bodyLg">
        {subtitle}
      </SizableText>
    );
  }, [subtitle, subtitleShown]);

  return (
    <Stack
      testID={DAppConnectionTestIDs.RequestLayout}
      $md={{
        mt: fullScreen ? top : undefined,
      }}
    >
      <DAppRiskyAlert origin={origin} urlSecurityInfo={urlSecurityInfo} />
      {displaySignMessageAlert ? (
        <DAppSignMessageAlert signMessageAlertProps={signMessageAlertProps} />
      ) : null}
      <Stack p="$5" gap="$8">
        <Stack gap="$2.5">
          <DAppSiteMark
            sourceInfo={sourceInfo}
            origin={origin}
            urlSecurityInfo={urlSecurityInfo}
            favicon={favicon}
          />
          <YStack gap="$1">
            <SizableText
              testID={DAppConnectionTestIDs.RequestTitle}
              color="$text"
              size="$heading3xl"
            >
              {title}
            </SizableText>
            {renderSubtitle()}
          </YStack>
        </Stack>
        {children}
      </Stack>
    </Stack>
  );
}

export { DAppRequestLayout };
