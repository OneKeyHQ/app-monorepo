// PROTO(wide-sidebar) — stands in for the wallet's background on the page of components: the networks the app ships with
// are known, everything else is not there.
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

const nothing = () => Promise.resolve(undefined);
const networks = {
  getNetwork: ({ networkId }: { networkId: string }) =>
    Promise.resolve(networkUtils.getLocalNetworkInfo(networkId)),
  getNetworkSafe: ({ networkId }: { networkId: string }) =>
    Promise.resolve(networkUtils.getLocalNetworkInfo(networkId)),
};
const service = new Proxy({}, { get: () => nothing });

export default new Proxy(
  {},
  { get: (_, name) => (name === 'serviceNetwork' ? networks : service) },
);
