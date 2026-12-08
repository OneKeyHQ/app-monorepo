import { ETranslations } from '@onekeyhq/shared/src/locale';

import type { IntlShape } from 'react-intl';

// Stands in for the energy amount, to tell its half of the words from the bandwidth's.
const ENERGY_MARK = '{energy}';

// What a Tron transaction takes or took, for the new confirm page and history detail. One without energy (a TRX
// transfer) says only its bandwidth: the bandwidth half of the same words, so each language keeps its own grammar (a
// number before the noun, the case it takes after one).
export function formatTronResources(
  intl: Pick<IntlShape, 'formatMessage'>,
  {
    energy,
    bandwidth,
  }: { energy: string | number; bandwidth: string | number },
) {
  const resources = intl.formatMessage(
    { id: ETranslations.global_energy_bandwidth_num },
    { num_1: energy, num_2: bandwidth },
  );
  if (Number(energy)) {
    return resources;
  }
  const parts = intl
    .formatMessage(
      { id: ETranslations.global_energy_bandwidth_num },
      { num_1: ENERGY_MARK, num_2: bandwidth },
    )
    .split('+')
    .map((part) => part.trim());
  return (
    (parts.length === 2
      ? parts.find((part) => !part.includes(ENERGY_MARK))
      : undefined) ?? resources
  );
}
