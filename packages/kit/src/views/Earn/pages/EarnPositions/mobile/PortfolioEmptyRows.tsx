import { Empty } from '@onekeyhq/components';

/**
 * A rewards list with nothing in it, on every layout: the product's empty
 * state under the list's stage pills and filter (figma 30189-10621). The wide
 * layout and the phone design drew three of the list's rows as outlines here,
 * which read as rewards still loading (OK-68967, OK-69654)
 */
export function PortfolioListEmpty({
  title,
  testID = 'earn-rewards-empty',
}: {
  title: string;
  testID?: string;
}) {
  return <Empty testID={testID} illustration="BlockCoins" title={title} />;
}
