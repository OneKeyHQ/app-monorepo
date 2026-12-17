export type ILocalMutationCloudFallbackReason =
  | 'lock_timeout'
  | 'preparation_timeout'
  | 'preparation_failed'
  | 'sync_write_failed';
