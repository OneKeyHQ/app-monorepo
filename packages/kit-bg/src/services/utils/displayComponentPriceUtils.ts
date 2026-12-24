import { EParseTxComponentType } from '@onekeyhq/shared/types/signatureConfirm';
import type { IDisplayComponent } from '@onekeyhq/shared/types/signatureConfirm';

// The requests that read a transaction or a message price a token in US dollars whatever currency the request names,
// and don't say so in the reply. They are asked for dollars outright, and the prices they return are marked with it
// here: whoever shows a worth from one converts it to the currency the app shows, rather than writing a dollar figure
// under another currency's sign.
export const PARSED_DISPLAY_PRICE_CURRENCY = 'usd';

export const PARSED_DISPLAY_PRICE_CURRENCY_HEADERS = {
  'x-onekey-request-currency': PARSED_DISPLAY_PRICE_CURRENCY,
};

type IPricedToken = { price?: unknown; currency?: string };

function tagTokenPriceCurrency<T extends IPricedToken>(token: T): T {
  if (
    !token ||
    token.price === undefined ||
    token.price === null ||
    token.currency
  ) {
    return token;
  }
  return { ...token, currency: PARSED_DISPLAY_PRICE_CURRENCY };
}

function tagComponentPriceCurrency<T extends IDisplayComponent>(
  component: T,
): T {
  if (
    component.type === EParseTxComponentType.Token ||
    component.type === EParseTxComponentType.Approve
  ) {
    const token = tagTokenPriceCurrency(component.token);
    return token === component.token ? component : { ...component, token };
  }
  if (
    component.type === EParseTxComponentType.Assets ||
    component.type === EParseTxComponentType.Simulation
  ) {
    const assets = component.assets?.map(tagComponentPriceCurrency);
    const isChanged = assets?.some(
      (asset, index) => asset !== component.assets[index],
    );
    return isChanged ? { ...component, assets } : component;
  }
  return component;
}

// Returns the input array instance when no component carries an unmarked price.
export function tagDisplayComponentPriceCurrency(
  components: IDisplayComponent[],
): IDisplayComponent[] {
  const nextComponents = components.map(tagComponentPriceCurrency);
  const isChanged = nextComponents.some(
    (component, index) => component !== components[index],
  );
  return isChanged ? nextComponents : components;
}
