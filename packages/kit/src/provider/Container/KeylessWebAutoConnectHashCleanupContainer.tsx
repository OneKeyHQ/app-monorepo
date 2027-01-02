import { useKeylessSunset } from '../../components/KeylessWallet/useKeylessSunset';
import { useKeylessWebAutoConnectHashCleanup } from '../../hooks/useWebDapp/useKeylessWebFlow';

export function KeylessWebAutoConnectHashCleanupContainer() {
  const { isSunset } = useKeylessSunset();
  useKeylessWebAutoConnectHashCleanup(isSunset);
  return null;
}
