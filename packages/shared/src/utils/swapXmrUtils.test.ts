import { getXmrSwapPercentageStages } from './swapXmrUtils';

describe('getXmrSwapPercentageStages', () => {
  it('leaves the 100% stage out of every percentage list', () => {
    expect(getXmrSwapPercentageStages([25, 50, 75, 100])).toEqual([25, 50, 75]);
    expect(getXmrSwapPercentageStages([50, 100])).toEqual([50]);
  });
});
