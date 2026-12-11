import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IEarnUtmParams } from '@onekeyhq/shared/types/staking';

type IManagePositionParams =
  IModalStakingParamList[EModalStakingRoutes.ManagePosition];

/**
 * A web route hands its params through as strings, and a repeated query key
 * as an array (React Navigation skips parse for it): only what the types
 * name is taken (P0R-13)
 */
/**
 * The Earn window's params (the offers deposit window), only as the app
 * hands them: an object. A web link's repeated key arrives as an array and a
 * lone one as a string, neither of which opens the window
 */
export function readEarnOffersRouteParam(
  value: unknown,
): IManagePositionParams['earnOffers'] {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as IManagePositionParams['earnOffers'])
    : undefined;
}

export function readManageRouteParams({
  tab,
  onStakeWithdrawSuccess,
  utm,
}: Pick<IManagePositionParams, 'tab' | 'onStakeWithdrawSuccess' | 'utm'>): {
  initialTab: 'deposit' | 'withdraw';
  // The one side shown, when the entry named it
  side: 'deposit' | 'withdraw' | undefined;
  onStakeWithdrawSuccess: (() => void) | undefined;
  utm: IEarnUtmParams | undefined;
} {
  return {
    initialTab: tab === 'withdraw' ? 'withdraw' : 'deposit',
    side: tab === 'deposit' || tab === 'withdraw' ? tab : undefined,
    onStakeWithdrawSuccess:
      typeof onStakeWithdrawSuccess === 'function'
        ? onStakeWithdrawSuccess
        : undefined,
    utm: earnUtils.normalizeEarnUtmParams(utm),
  };
}
