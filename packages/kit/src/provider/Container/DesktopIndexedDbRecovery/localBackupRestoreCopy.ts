export function getLocalBackupRestoreCopy(locale?: string) {
  const isChinese = (locale || '').toLowerCase().startsWith('zh');
  if (isChinese) {
    return {
      button: '从本地备份恢复钱包',
      title: '从本地备份恢复钱包',
      description:
        '检测到当前设备存在本地钱包备份。确认恢复后将导入本地备份数据并重启应用，恢复完成后仍需使用原钱包密码解锁。',
      confirm: '确认恢复',
      error: '本地备份恢复失败',
    };
  }
  return {
    button: 'Restore wallet from local backup',
    title: 'Restore Wallet from Local Backup',
    description:
      'A local wallet backup was found on this device. Confirming will import the local backup data and restart the app. You will still need your original wallet password to unlock it.',
    confirm: 'Restore',
    error: 'Failed to restore from local backup',
  };
}
