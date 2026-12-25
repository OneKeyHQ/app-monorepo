import { useEffect, useMemo, useState } from 'react';

import type { IKeyOfIcons } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';
import type { IHostSecurity } from '@onekeyhq/shared/types/discovery';

import type { ColorTokens } from 'tamagui';

const ICON_CONFIG_LIST = {
  [EHostSecurityLevel.Unknown]: {
    iconName: 'InfoCircleOutline',
    iconColor: '$iconSubdued',
  },
  [EHostSecurityLevel.Security]: {
    iconName: 'BadgeVerifiedSolid',
    iconColor: '$iconSuccess',
  },
  [EHostSecurityLevel.Medium]: {
    iconName: 'InfoSquareSolid',
    iconColor: '$iconCaution',
  },
  [EHostSecurityLevel.High]: {
    iconName: 'ErrorSolid',
    iconColor: '$iconCritical',
  },
};

// Another protocol, subdomain or port is another site.
function isSameSite(checkedUrl: string, url?: string) {
  if (!url) return false;
  if (checkedUrl === url) return true;
  const origin = uriUtils.safeParseURL(checkedUrl)?.origin;
  // URLs without a host (about:, data:) all report the origin 'null'.
  return (
    !!origin &&
    origin !== 'null' &&
    origin === uriUtils.safeParseURL(url)?.origin
  );
}

export function useUrlRiskConfig(url?: string) {
  const [checked, setChecked] = useState<
    { url: string; hostSecurity: IHostSecurity } | undefined
  >();
  useEffect(() => {
    // Forget the site that was left, so returning to it starts a new check.
    setChecked((prev) =>
      prev && isSameSite(prev.url, url) ? prev : undefined,
    );
    if (!url) return undefined;
    let isCurrent = true;
    void backgroundApiProxy.serviceDiscovery
      .checkUrlSecurity({ url, from: 'app' })
      .then((result) => {
        if (isCurrent) setChecked({ url, hostSecurity: result });
      })
      .catch(() => {
        if (isCurrent) setChecked(undefined);
      });
    return () => {
      isCurrent = false;
    };
  }, [url]);
  // Compared during render: the effect above only runs after the first frame
  // of a new URL. Pages of one site keep the result until the new one arrives.
  const hostSecurity =
    checked && isSameSite(checked.url, url) ? checked.hostSecurity : undefined;
  const iconConfig = useMemo(() => {
    if (!hostSecurity?.level) {
      return { iconName: 'LoaderOutline', iconColor: '$iconSubdued' } as {
        iconName: IKeyOfIcons;
        iconColor: ColorTokens;
      };
    }
    return ICON_CONFIG_LIST[
      hostSecurity?.level ?? EHostSecurityLevel.Unknown
    ] as {
      iconName: IKeyOfIcons;
      iconColor: ColorTokens;
    };
  }, [hostSecurity?.level]);
  return useMemo(
    () => ({
      iconConfig,
      hostSecurity,
    }),
    [iconConfig, hostSecurity],
  );
}
