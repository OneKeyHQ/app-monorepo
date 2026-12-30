import { useKeylessSunset } from '../../components/KeylessWallet/useKeylessSunset';
import { useKeylessWebAutoConnectHashCleanup } from '../../hooks/useWebDapp/useKeylessWebFlow';

function KeylessWebAutoConnectHashCleanupRunner() {
  useKeylessWebAutoConnectHashCleanup();
  return null;
}

export function KeylessWebAutoConnectHashCleanupContainer() {
  const { isSunset: isKeylessSunset } = useKeylessSunset();
  if (isKeylessSunset) {
    return null;
  }
  return <KeylessWebAutoConnectHashCleanupRunner />;
}
