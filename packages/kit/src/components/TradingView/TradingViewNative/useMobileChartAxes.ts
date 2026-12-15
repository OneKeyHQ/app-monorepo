import { useMedia } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export function useMobileChartAxes() {
  const { gtMd } = useMedia();
  return Boolean(
    platformEnv.isNative ||
    (platformEnv.isWeb && !platformEnv.isDesktop && !gtMd),
  );
}
