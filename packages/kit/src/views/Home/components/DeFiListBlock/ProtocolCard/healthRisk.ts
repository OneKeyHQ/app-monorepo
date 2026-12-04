import type { ColorTokens } from '@onekeyhq/components';
import type { IDeFiProtocol } from '@onekeyhq/shared/types/defi';

// How close a lending position is to liquidation, for the places that show it
// while its own line is out of sight. Same bands as DeFiPositionHealthFactorRow.
export type IHealthRisk = {
  text: ColorTokens;
  // On a card's bar, where the caution text would be at 4:1.
  textStrong: ColorTokens;
  icon: ColorTokens;
};

const CRITICAL: IHealthRisk = {
  text: '$textCritical',
  textStrong: '$textCriticalStrong',
  icon: '$iconCritical',
};

const CAUTION: IHealthRisk = {
  text: '$textCaution',
  textStrong: '$textCautionStrong',
  icon: '$iconCaution',
};

export function getHealthRisk(healthFactor?: number): IHealthRisk | undefined {
  if (healthFactor === undefined || healthFactor >= 1.5) return undefined;
  return healthFactor < 1.2 ? CRITICAL : CAUTION;
}

export function formatHealthFactor(healthFactor: number) {
  return Number.isFinite(healthFactor) ? healthFactor.toFixed(2) : '∞';
}

// The lowest health factor across every position, and its risk when it has one.
export function getProtocolsRisk(
  protocols: IDeFiProtocol[],
): { healthFactor: number; risk: IHealthRisk } | undefined {
  let lowest: number | undefined;
  for (const protocol of protocols) {
    for (const position of protocol.positions) {
      for (const source of position.sourcePositions ?? []) {
        const healthFactor = source.metrics?.healthFactor;
        if (
          typeof healthFactor === 'number' &&
          (lowest === undefined || healthFactor < lowest)
        ) {
          lowest = healthFactor;
        }
      }
    }
  }
  const risk = getHealthRisk(lowest);
  return lowest !== undefined && risk
    ? { healthFactor: lowest, risk }
    : undefined;
}
