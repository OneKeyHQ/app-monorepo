// Web, desktop, extension and Android stream the remote video directly.
// iOS downloads it first (primeFeatureVideoCache.ios.ts).
export const primeFeatureVideoCache: {
  requiresDownload: boolean;
  getDownloadedUri: (remoteUri: string) => string | undefined;
  download: (remoteUri: string) => Promise<string>;
  forget: (remoteUri: string) => void;
} = {
  requiresDownload: false,
  getDownloadedUri: (remoteUri) => remoteUri,
  download: async (remoteUri) => remoteUri,
  forget: () => undefined,
};
