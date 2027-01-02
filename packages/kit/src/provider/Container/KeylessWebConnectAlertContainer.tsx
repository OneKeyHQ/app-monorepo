import { useKeylessSunset } from '../../components/KeylessWallet/useKeylessSunset';
import { useKeylessWebConnectAlert } from '../../hooks/useWebDapp/useKeylessWebFlow';

function KeylessWebConnectAlertSubscription() {
  useKeylessWebConnectAlert();
  return null;
}

export function KeylessWebConnectAlertContainer() {
  const { isSunset } = useKeylessSunset();
  return isSunset ? null : <KeylessWebConnectAlertSubscription />;
}
