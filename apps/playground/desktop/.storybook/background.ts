// Stands in for the wallet's background: the networks the app ships with are known, the watchlist is empty, and everything
// else is not there.
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

const nothing = () => Promise.resolve(undefined);
const service = (known: object = {}) =>
  new Proxy(known, {
    get: (target, name) => (Reflect.get(target, name) as unknown) ?? nothing,
  });
const networkOf = ({ networkId }: { networkId: string }) =>
  Promise.resolve(networkUtils.getLocalNetworkInfo(networkId));

const KNOWN: Record<string, object> = {
  serviceNetwork: service({
    getNetwork: networkOf,
    getNetworkSafe: networkOf,
  }),
  serviceMarketV2: service({
    getMarketWatchListV2: () => Promise.resolve({ data: [] }),
  }),
};
const unknown = service();

export default new Proxy(KNOWN, {
  get: (target, name) => (Reflect.get(target, name) as object) ?? unknown,
});
