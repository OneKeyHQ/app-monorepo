import { isEqual } from 'lodash';

import type { IBorrowAlert } from '@onekeyhq/shared/types/staking';

function sameNotice(a: IBorrowAlert, b: IBorrowAlert) {
  return (
    a.badge === b.badge &&
    isEqual(a.title, b.title) &&
    isEqual(a.description, b.description) &&
    isEqual(a.buttons ?? [], b.buttons ?? [])
  );
}

// Since 6.9, reserves can already include the health-factor warnings.
// Older responses split them. Keep the reserves copy and any distinct
// notices, including ones with the same title but different actions.
export function getBorrowMarketAlerts(
  reserveAlerts?: IBorrowAlert[],
  healthAlerts?: IBorrowAlert[],
): IBorrowAlert[] {
  const alerts: IBorrowAlert[] = [];
  for (const alert of [...(reserveAlerts ?? []), ...(healthAlerts ?? [])]) {
    if (!alerts.some((existing) => sameNotice(existing, alert))) {
      alerts.push(alert);
    }
  }
  return alerts;
}
