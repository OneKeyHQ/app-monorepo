import { memo, useMemo } from 'react';

import { useIntl } from 'react-intl';

import type { IIconProps } from '@onekeyhq/components';
import { Icon, Image, SizableText, XStack } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IDappSourceInfo } from '@onekeyhq/shared/types';
import {
  EHostSecurityLevel,
  type IHostSecurity,
} from '@onekeyhq/shared/types/discovery';

import { DAppConnectionTestIDs } from '../../testIDs';

function shouldHideDAppSiteRiskStyle(urlSecurityInfo?: IHostSecurity) {
  return (
    urlSecurityInfo?.level === EHostSecurityLevel.High ||
    urlSecurityInfo?.level === EHostSecurityLevel.Medium
  );
}

function DAppSiteMarkInner({
  origin: requestOrigin,
  sourceInfo,
  urlSecurityInfo,
  favicon,
  hideRiskStyle,
  isCheckIncomplete,
}: {
  origin: string;
  sourceInfo?: IDappSourceInfo;
  urlSecurityInfo?: IHostSecurity;
  favicon?: string; // for WalletConnect
  hideRiskStyle?: boolean;
  // The site check didn't finish in time: an outlined grey shield marks the site as not checked.
  isCheckIncomplete?: boolean;
}) {
  const intl = useIntl();
  const origin = sourceInfo?.isWalletConnectRequest
    ? (sourceInfo.displayOrigin ?? '')
    : requestOrigin;
  const content = useMemo(() => {
    try {
      return new URL(origin).host;
    } catch {
      return origin;
    }
  }, [origin]);
  const { result: faviconUri } = usePromiseResult(
    async () =>
      origin
        ? backgroundApiProxy.serviceDiscovery.buildWebsiteIconUrl(origin)
        : undefined,
    [origin],
    { undefinedResultIfReRun: true },
  );
  const riskyStyle = useMemo<{
    textColor: string;
    iconName: IIconProps['name'] | null;
    iconColor: IIconProps['color'] | null;
  }>(() => {
    const defaultStyle = {
      textColor: '$textSubdued',
      iconName: null,
      iconColor: null,
    };
    if (isCheckIncomplete) {
      return {
        textColor: '$textSubdued',
        iconName: 'ShieldQuestionOutline',
        iconColor: '$iconSubdued',
      };
    }
    if (hideRiskStyle || !urlSecurityInfo?.level) {
      return defaultStyle;
    }
    switch (urlSecurityInfo?.level) {
      case EHostSecurityLevel.Security: {
        if (!origin) return defaultStyle;
        return {
          textColor: '$text',
          iconName: 'BadgeVerifiedSolid',
          iconColor: '$iconSuccess',
        };
      }
      case EHostSecurityLevel.High: {
        return {
          textColor: '$textCritical',
          iconName: 'ErrorSolid',
          iconColor: '$iconCritical',
        };
      }
      case EHostSecurityLevel.Medium: {
        return {
          textColor: '$textCaution',
          iconName: 'ErrorSolid',
          iconColor: '$iconCaution',
        };
      }
      default: {
        return defaultStyle;
      }
    }
  }, [hideRiskStyle, isCheckIncomplete, origin, urlSecurityInfo?.level]);

  return (
    <XStack
      testID={DAppConnectionTestIDs.SiteMark}
      alignItems="center"
      alignSelf="flex-start"
      gap="$1.5"
    >
      {origin ? (
        <Image
          size="$5"
          bg="$bgSubdued"
          borderRadius={6}
          borderCurve="continuous"
          source={{
            uri: sourceInfo?.isWalletConnectRequest
              ? faviconUri
              : favicon || faviconUri,
          }}
          fallback={
            <Image.Fallback>
              <Icon size="$5" name="GlobusOutline" color="$iconSubdued" />
            </Image.Fallback>
          }
        />
      ) : (
        <Icon size="$5" name="GlobusOutline" color="$iconSubdued" />
      )}
      <SizableText
        size="$bodyMd"
        color={riskyStyle.textColor}
        style={{
          wordBreak: 'break-all',
        }}
      >
        {content || intl.formatMessage({ id: ETranslations.global_unverified })}
      </SizableText>
      {riskyStyle.iconName && riskyStyle.iconColor ? (
        <Icon
          name={riskyStyle.iconName}
          color={riskyStyle.iconColor}
          size="$4.5"
        />
      ) : null}
    </XStack>
  );
}

const DAppSiteMark = memo(DAppSiteMarkInner);

export { DAppSiteMark, shouldHideDAppSiteRiskStyle };
