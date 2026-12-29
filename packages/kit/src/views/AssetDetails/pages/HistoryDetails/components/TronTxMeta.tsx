import { useMemo } from 'react';

import BigNumber from 'bignumber.js';
import { isNil } from 'lodash';
import { useIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IOnChainHistoryTx } from '@onekeyhq/shared/types/history';
import { type IDecodedTx } from '@onekeyhq/shared/types/tx';

import { InfoItem } from './TxDetailsInfoItem';

// What a Tron transaction used: its energy, and its bandwidth (the TRX it burned over a unit's price when it paid for
// bandwidth). Today's page and the new one show the same numbers.
export function getTronResourceUsage(receipt: IOnChainHistoryTx['receipt']) {
  if (!receipt) {
    return undefined;
  }
  const { netUsage, netFee, netFeeCost } = receipt;
  let bandwidth: string | number = '0';
  if (
    !isNil(netFee) &&
    !isNil(netFeeCost) &&
    new BigNumber(netFee).isGreaterThan(0) &&
    new BigNumber(netFeeCost).isGreaterThan(0)
  ) {
    bandwidth = new BigNumber(netFee).div(netFeeCost).toFixed();
  } else if (!isNil(netUsage)) {
    bandwidth = netUsage;
  }
  return { energy: receipt.energyUsageTotal ?? '0', bandwidth };
}

function TronAttributes({
  txDetails,
}: {
  decodedTx: IDecodedTx;
  txDetails?: IOnChainHistoryTx;
}) {
  const intl = useIntl();

  const usage = useMemo(
    () => getTronResourceUsage(txDetails?.receipt),
    [txDetails?.receipt],
  );

  return (
    <>
      {txDetails && usage ? (
        <InfoItem
          label={intl.formatMessage({ id: ETranslations.global_resources })}
          renderContent={intl.formatMessage(
            {
              id: ETranslations.global_energy_bandwidth_num,
            },
            {
              num_1: usage.energy,
              num_2: usage.bandwidth,
            },
          )}
        />
      ) : null}
    </>
  );
}

export { TronAttributes };
