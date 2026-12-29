import { useEffect, useState } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  answerEarnHomeRequest,
  isEarnHomeRequestAnswered,
} from '../components/phoneHome/earnHomeRequestStore';
import { getEarnHomeSelectionRequestAt } from '../EarnHome.utils';

export function useEarnHomeSelectionRequest(
  route: Parameters<typeof getEarnHomeSelectionRequestAt>[0],
) {
  const [earnRequestAt, setEarnRequestAt] = useState<number>();
  const at = platformEnv.isExtensionUiExpandTab
    ? getEarnHomeSelectionRequestAt(route)
    : undefined;
  useEffect(() => {
    if (at === undefined || isEarnHomeRequestAnswered('home', at)) {
      return;
    }
    answerEarnHomeRequest('home', at);
    setEarnRequestAt(at);
  }, [at]);

  return earnRequestAt;
}
