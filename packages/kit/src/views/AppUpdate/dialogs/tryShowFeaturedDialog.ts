import {
  type IAppUpdateInfo,
  hasFeaturedChangelog,
} from '@onekeyhq/shared/src/appUpdate';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

// Resolve the lazy module before the foreground takes its final live snapshot.
export async function prepareFeaturedDialog(
  isPreInstall: boolean,
  snapshot?: IAppUpdateInfo,
) {
  const currentInfo =
    snapshot ?? (await backgroundApiProxy.serviceAppUpdate.getUpdateInfo());
  if (!hasFeaturedChangelog(currentInfo.featuredChangelog)) return undefined;
  const { showFeaturedChangelogDialog } =
    await import('./showFeaturedChangelogDialog');
  return () => showFeaturedChangelogDialog({ isPreInstall });
}

/**
 * Returns true when the featured-changelog overlay handled the open, telling
 * the caller to skip its legacy modal push. Dynamic import keeps the dialog
 * code out of the main update bundle until it's actually needed.
 */
export async function tryShowFeaturedDialog(
  isPreInstall: boolean,
): Promise<boolean> {
  const show = await prepareFeaturedDialog(isPreInstall);
  if (!show) return false;
  show();
  return true;
}
