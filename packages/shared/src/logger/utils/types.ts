export type IUtilsType = {
  consoleFunc: (msg: string) => void;
  getLogFilePath: (filename: string, support?: boolean) => Promise<string>;
  removeLogFilePath: (filePath: string) => Promise<void>;
  cleanupLogArchives: (createdBefore: number) => Promise<void>;
  getDeviceInfo: () => string;
  /** Flush any pending dedup repeat summary before log export. */
  flushPendingRepeat: () => void | Promise<void>;
};
