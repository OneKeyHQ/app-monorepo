import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EEarnProviderEnum } from '@onekeyhq/shared/types/earn';

import { BabylonEarnProtocol } from './babylon';
import { EarnProtocol } from './EarnProtocol';
import { EthenaEarnProtocol } from './ethena';
import { EtherFiEarnProtocol } from './etherfi';
import { EverstakeEarnProtocol } from './everstake';
import { FalconEarnProtocol } from './falcon';
import { LidoEarnProtocol } from './lido';
import { MorphoEarnProtocol } from './morpho';
import { NativeEarnProtocol } from './native';
import { PendleEarnProtocol } from './pendle';
import { StakefishEarnProtocol } from './stakefish';

export {
  BabylonEarnProtocol,
  EarnProtocol,
  EtherFiEarnProtocol,
  EthenaEarnProtocol,
  EverstakeEarnProtocol,
  FalconEarnProtocol,
  LidoEarnProtocol,
  MorphoEarnProtocol,
  NativeEarnProtocol,
  PendleEarnProtocol,
  StakefishEarnProtocol,
};
export type {
  IEarnStakePlan,
  IEarnStakePlanParams,
  IEarnStakePreparationPolicy,
  IEarnStakeTypeParams,
  IEarnTransactionLayout,
} from './EarnProtocol';

const babylonProtocol = new BabylonEarnProtocol(EEarnProviderEnum.Babylon);
const lidoProtocol = new LidoEarnProtocol(EEarnProviderEnum.Lido);
const morphoProtocol = new MorphoEarnProtocol(EEarnProviderEnum.Morpho);
const stakefishProtocol = new StakefishEarnProtocol(
  EEarnProviderEnum.Stakefish,
);
const nativeProtocol = new NativeEarnProtocol(EEarnProviderEnum.Native);
const etherFiProtocol = new EtherFiEarnProtocol(EEarnProviderEnum.EtherFi);
const ethenaProtocol = new EthenaEarnProtocol(EEarnProviderEnum.Ethena);
const falconProtocol = new FalconEarnProtocol(EEarnProviderEnum.Falcon);
const everstakeProtocol = new EverstakeEarnProtocol(
  EEarnProviderEnum.Everstake,
);
const pendleProtocol = new PendleEarnProtocol(EEarnProviderEnum.Pendle);

export function getEarnProtocol(providerName: string): EarnProtocol {
  switch (providerName.toLowerCase()) {
    case EEarnProviderEnum.Babylon.toLowerCase():
      return babylonProtocol;
    case EEarnProviderEnum.Lido.toLowerCase():
      return lidoProtocol;
    case EEarnProviderEnum.Morpho.toLowerCase():
      return morphoProtocol;
    case EEarnProviderEnum.Stakefish.toLowerCase():
      return stakefishProtocol;
    case EEarnProviderEnum.Native.toLowerCase():
      return nativeProtocol;
    case EEarnProviderEnum.EtherFi.toLowerCase():
      return etherFiProtocol;
    case EEarnProviderEnum.Ethena.toLowerCase():
      return ethenaProtocol;
    case EEarnProviderEnum.Falcon.toLowerCase():
      return falconProtocol;
    case EEarnProviderEnum.Everstake.toLowerCase():
      return everstakeProtocol;
    case EEarnProviderEnum.Pendle.toLowerCase():
      return pendleProtocol;
    default:
      return new EarnProtocol(providerName);
  }
}

/**
 * Whether a protocol's deposit form takes Pay with, which bridges or swaps what
 * the wallet holds before the deposit. A market's form (Pendle) picks its token
 * on the market's network itself, so only what is held there pays for it
 * (OK-68935, until OK-69982 brings Pay with to it)
 */
export function takesEarnPayWith(providerName: string) {
  return (
    getEarnProtocol(providerName).getStakePresentation().transactionLayout !==
    'market'
  );
}

/**
 * Whether a token held on these networks pays for a deposit: held on the
 * deposit's network, or brought there by Pay with. A market's form takes no
 * Pay with and USDai's pays with USDC on its own network alone (StakeSection),
 * so only a balance on theirs pays for them (OK-68935)
 */
export function canEarnHoldingPayFor(
  { networkId, provider }: { networkId: string; provider: string },
  heldNetworkIds: readonly string[],
) {
  return (
    heldNetworkIds.includes(networkId) ||
    (takesEarnPayWith(provider) &&
      !earnUtils.isUSDaiProvider({ providerName: provider }))
  );
}
