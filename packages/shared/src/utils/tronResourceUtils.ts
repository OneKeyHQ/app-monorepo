import BigNumber from 'bignumber.js';

import type {
  ITronAccountResources,
  ITronAccountResourcesRaw,
} from '../../types/tron';

export function buildTronInventoryRequest(
  fromAddress: string,
  sourceFlag: string,
) {
  return {
    method: 'post',
    url: '/api/tronRent/isReceived',
    data: { fromAddress, sourceFlag },
    params: {},
  };
}

// The part of the `/api/tronRent/isReceived` answer that decides whether a
// free energy claim for the address can still go through.
export type ITronFreeEnergyInventory = {
  remaining?: number;
  isReceived?: boolean;
  monthRemain?: number;
  monthIPRemain?: number;
  success?: boolean;
};

// Whether offering a free energy claim is worth it: today's shared pool has
// claims left, the address has not claimed today, and neither monthly quota
// (per address, per IP) is used up. A quota the server leaves out is not a
// refusal; only an explicit zero is.
export function isTronFreeEnergyClaimable(
  inventory: ITronFreeEnergyInventory | undefined,
): boolean {
  if (!inventory || inventory.success === false) {
    return false;
  }
  return (
    (inventory.remaining ?? 0) > 0 &&
    !inventory.isReceived &&
    inventory.monthRemain !== 0 &&
    inventory.monthIPRemain !== 0
  );
}

function clampAvailable(value: BigNumber) {
  return value.isNegative() ? new BigNumber(0) : value;
}

// Total = paid quota + free quota; available = total minus both usages,
// floored at zero since the chain can report usage above the quota.
export function parseTronAccountResources(
  resources: ITronAccountResourcesRaw,
): ITronAccountResources {
  const netTotal = new BigNumber(resources.NetLimit ?? 0).plus(
    resources.freeNetLimit ?? 0,
  );
  const netAvailable = clampAvailable(
    netTotal.minus(resources.NetUsed ?? 0).minus(resources.freeNetUsed ?? 0),
  );
  const energyTotal = new BigNumber(resources.EnergyLimit ?? 0).plus(
    resources.freeEnergyLimit ?? 0,
  );
  const energyAvailable = clampAvailable(
    energyTotal
      .minus(resources.EnergyUsed ?? 0)
      .minus(resources.freeEnergyUsed ?? 0),
  );
  return {
    energyAvailable: energyAvailable.toFixed(),
    energyTotal: energyTotal.toFixed(),
    netAvailable: netAvailable.toFixed(),
    netTotal: netTotal.toFixed(),
  };
}
