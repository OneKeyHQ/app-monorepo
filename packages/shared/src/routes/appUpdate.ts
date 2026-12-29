export enum EAppUpdateRoutes {
  UpdatePreview = 'UpdatePreview',
  WhatsNew = 'WhatsNew',
  DownloadVerify = 'DownloadVerify',
  ManualInstall = 'ManualInstall',
  FeaturedChangelogPreview = 'FeaturedChangelogPreview',
}

export type IAppUpdatePagesParamList = {
  [EAppUpdateRoutes.UpdatePreview]: {
    latestVersion?: string;
    isForceUpdate?: boolean;
    autoClose?: boolean;
  };
  [EAppUpdateRoutes.DownloadVerify]: undefined;
  [EAppUpdateRoutes.WhatsNew]: { bundle: boolean } | undefined;
  [EAppUpdateRoutes.ManualInstall]: undefined;
  [EAppUpdateRoutes.FeaturedChangelogPreview]: {
    version?: string;
  };
};
