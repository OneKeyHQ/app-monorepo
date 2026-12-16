import { useKeylessWalletIsSunset } from '../../components/KeylessWallet/useKeylessWallet';
import { useKeylessWebAutoConnectHashCleanup } from '../../hooks/useWebDapp/useKeylessWebFlow';

function KeylessWebAutoConnectHashCleanupRunner() {
  useKeylessWebAutoConnectHashCleanup();
  return null;
}

export function KeylessWebAutoConnectHashCleanupContainer() {
  const isKeylessSunset = useKeylessWalletIsSunset();
  if (isKeylessSunset) {
    return null;
  }
  return <KeylessWebAutoConnectHashCleanupRunner />;
}
