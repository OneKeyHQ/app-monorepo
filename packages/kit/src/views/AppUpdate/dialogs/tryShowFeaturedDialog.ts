import {
  type IAppUpdateInfo,
  hasFeaturedChangelog,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { capsuleRouteFacts } from '../../../components/AppUpdate/updateStrategy';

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
  return !!show?.();
}

// A started installer has its own details view and needs no changelog chunk.
export async function prepareUpdatePreview(
  snapshot: IAppUpdateInfo,
  forced: boolean,
) {
  return Machine.flow(
    'CapsuleRoute',
    capsuleRouteFacts(snapshot, forced, snapshot.status),
    {
      Capsule: () => undefined,
      Standard: async () => {
        try {
          return await prepareFeaturedDialog(true, snapshot);
        } catch {
          defaultLogger.update.app.log(
            'app-update featured-preview-load-failed',
          );
          return undefined;
        }
      },
    },
  );
}
