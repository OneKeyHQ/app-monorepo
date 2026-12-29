import { StakingModalRouter } from '.';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';

import { EARN_ASSET_SELECT_SIZE } from '../../Earn/pages/EarnAssetSelect/earnAssetSelectSize';
import {
  EARN_DESKTOP_OFFERS_MODAL_WIDTH,
  EARN_OFFERS_MODAL_WIDTH,
  EARN_PAY_WITH_PICKER_ACROSS_WIDTH,
  EARN_PAY_WITH_PICKER_SIZE,
  EARN_ROUTER_MODAL_HEIGHT,
} from '../../Earn/pages/EarnRouter/earnRouterModalSize';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('../../AssetDetails/router', () => ({ ModalAssetDetailsStack: [] }));

type IManagePositionParams =
  IModalStakingParamList[EModalStakingRoutes.ManagePosition];

const MANAGE_POSITION_PARAMS: IManagePositionParams = {
  networkId: 'evm--8453',
  symbol: 'USDC',
  provider: 'morpho',
};

function getRouteSize(name: EModalStakingRoutes, params: object) {
  const options = StakingModalRouter.find(
    (config) => config.name === name,
  )?.options;
  if (typeof options !== 'function') {
    throw new OneKeyLocalError(`${name} has no route options`);
  }
  const { modalContentMaxWidth, modalContentMaxHeight } = options({
    route: { key: name, name, params },
    navigation: undefined,
  });
  return { modalContentMaxWidth, modalContentMaxHeight };
}

const getManagePositionSize = (params: Partial<IManagePositionParams>) =>
  getRouteSize(EModalStakingRoutes.ManagePosition, {
    ...MANAGE_POSITION_PARAMS,
    ...params,
  });

beforeEach(() => {
  platformEnv.isNative = false;
});

// ManagePosition stops fitting its height to the form exactly where this size
// is fixed: the page reads the same getEarnManagePositionModalSize
describe('ManagePosition window size', () => {
  describe('off native: Electron, web and the extension alike', () => {
    it.each<[string, Partial<IManagePositionParams>]>([
      ['a withdrawal', { tab: 'withdraw' }],
      ['one offer', { earnOffers: { offerKey: 'morpho-usdc' } }],
      [
        'a full router the window cannot widen',
        { earnOffers: { wide: true, narrow: true } },
      ],
    ])('keeps %s in the fixed 640 window', (_name, params) => {
      expect(getManagePositionSize(params)).toEqual({
        modalContentMaxWidth: 640,
        modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
      });
    });

    it('widens the full router for the offers beside the form', () => {
      expect(getManagePositionSize({ earnOffers: { wide: true } })).toEqual({
        modalContentMaxWidth: EARN_DESKTOP_OFFERS_MODAL_WIDTH,
        modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
      });
    });

    it.each<Partial<IManagePositionParams>>([{}, { tab: 'deposit' }])(
      'lets a manage page outside the Earn window fit its form: %j',
      (params) => {
        expect(getManagePositionSize(params)).toEqual({
          modalContentMaxWidth: undefined,
          modalContentMaxHeight: undefined,
        });
      },
    );
  });

  describe('on native', () => {
    beforeEach(() => {
      platformEnv.isNative = true;
    });

    it.each<[string, Partial<IManagePositionParams>]>([
      ['a withdrawal', { tab: 'withdraw' }],
      ['one offer', { earnOffers: { offerKey: 'morpho-usdc' } }],
      ['a manage page', {}],
    ])('keeps the default modal size for %s', (_name, params) => {
      expect(getManagePositionSize(params)).toEqual({
        modalContentMaxWidth: undefined,
        modalContentMaxHeight: undefined,
      });
    });

    it('keeps the usual offers width for a wide full router', () => {
      expect(getManagePositionSize({ earnOffers: { wide: true } })).toEqual({
        modalContentMaxWidth: EARN_OFFERS_MODAL_WIDTH,
        modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
      });
    });

    it('keeps only the full router height when the window cannot widen', () => {
      expect(
        getManagePositionSize({ earnOffers: { wide: true, narrow: true } }),
      ).toEqual({
        modalContentMaxWidth: undefined,
        modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
      });
    });
  });
});

describe('Pay with opening size', () => {
  it.each([
    [{ acrossNetworks: true }, EARN_PAY_WITH_PICKER_ACROSS_WIDTH],
    [
      { acrossNetworks: true, usdAiOnly: true },
      EARN_PAY_WITH_PICKER_SIZE.width,
    ],
    [{ acrossNetworks: false }, EARN_PAY_WITH_PICKER_SIZE.width],
  ] as const)(
    'sets the initial width before mounting the picker for %j',
    (params, width) => {
      expect(
        getRouteSize(EModalStakingRoutes.EarnPayWithTokenSelect, params),
      ).toEqual({
        modalContentMaxWidth: width,
        modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
      });
    },
  );

  it('keeps the compact width on native even for a cross-network payment', () => {
    platformEnv.isNative = true;
    expect(
      getRouteSize(EModalStakingRoutes.EarnPayWithTokenSelect, {
        acrossNetworks: true,
      }).modalContentMaxWidth,
    ).toBe(EARN_PAY_WITH_PICKER_SIZE.width);
  });
});

describe('Pay with risk reminder size', () => {
  it('takes the wide picker width off native, at the picker height', () => {
    expect(
      getRouteSize(EModalStakingRoutes.EarnPayWithTokenRisk, {
        wideDesktopPicker: true,
        // A height in an old route's params no longer applies
        modalHeight: 760,
      }),
    ).toEqual({
      modalContentMaxWidth: EARN_PAY_WITH_PICKER_ACROSS_WIDTH,
      modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
    });
  });
});

// SIMP-3: the pickers open at their own heights; no caller passed another
describe('Picker heights', () => {
  it.each([
    [EModalStakingRoutes.EarnPayWithTokenSelect, EARN_PAY_WITH_PICKER_SIZE],
    [EModalStakingRoutes.EarnRouterAssetSelect, EARN_ASSET_SELECT_SIZE],
  ] as const)('opens %s at its own height', (name, size) => {
    expect(getRouteSize(name, { modalHeight: 760 }).modalContentMaxHeight).toBe(
      size.height,
    );
  });
});

type ILoanRouterParams =
  IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter];

const getLoanRouterSize = (params: Partial<ILoanRouterParams>) =>
  getRouteSize(EModalStakingRoutes.EarnLoanRouter, {
    collateral: 'ETH',
    borrow: 'USDC',
    ...params,
  });

// The Loans window takes the Earn window's frame (LOANS-07), and its done
// view the usual 640 x 640 one with no fit to its content (LOANS-09)
describe('Loans window size', () => {
  it.each<Partial<ILoanRouterParams>>([{}, { wide: true }])(
    'opens as wide and as tall as the Earn window: %j',
    (params) => {
      expect(getLoanRouterSize(params)).toEqual({
        modalContentMaxWidth: EARN_DESKTOP_OFFERS_MODAL_WIDTH,
        modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
      });
    },
  );

  it('keeps the usual width and the fixed height for one column and the done view', () => {
    expect(getLoanRouterSize({ wide: false })).toEqual({
      modalContentMaxWidth: undefined,
      modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
    });
  });

  it('declares no static size that would hold over the route options', () => {
    const config = StakingModalRouter.find(
      (item) => item.name === EModalStakingRoutes.EarnLoanRouter,
    );
    expect(config?.modalContentMaxHeight).toBeUndefined();
    expect(config?.modalContentMaxWidth).toBeUndefined();
  });

  it('keeps the usual offers width on native', () => {
    platformEnv.isNative = true;
    expect(getLoanRouterSize({})).toEqual({
      modalContentMaxWidth: EARN_OFFERS_MODAL_WIDTH,
      modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
    });
  });
});
