// sync storage does not support extension background. Most keys are for
// development, but some (e.g. onekey_pending_install_task) are used in
// production on mobile/desktop.
export enum EAppSyncStorageKeys {
  perf_switch = 'perf_switch',
  onekey_webembed_config = 'onekey_webembed_config',
  onekey_disable_bg_api_serializable_checking = 'onekey_disable_bg_api_serializable_checking',
  onekey_perf_timer_log_config = 'onekey_perf_timer_log_config',
  onekey_debug_render_tracker = 'onekey_debug_render_tracker',
  onekey_dev_settings_search_history = 'onekey_dev_settings_search_history',
  onekey_dev_settings_recent_items = 'onekey_dev_settings_recent_items',
  onekey_db_perf_monitor = 'onekey_db_perf_monitor',
  onekey_developer_mode_enabled = 'onekey_developer_mode_enabled',
  onekey_update_launch = 'onekey_update_launch',
  onekey_pending_install_task = 'onekey_pending_install_task',
  // Written by bg from the real wallet count, read by main on cold start to
  // pick the first route without waiting for bg (OK-46368).
  onekey_wallet_presence_hint = 'onekey_wallet_presence_hint',
  onekey_failed_ota_bundle = 'onekey_failed_ota_bundle',
  last_onekey_id_login_email = 'last_onekey_id_login_email',
  last_scan_qr_code_text = 'last_scan_qr_code_text',
  last_scan_camera_id = 'last_scan_camera_id',
  last_scan_desktop_native_camera_id = 'last_scan_desktop_native_camera_id',
  onekey_whats_new_shown = 'onekey_whats_new_shown',
  last_valid_server_time = 'last_valid_server_time',
  last_valid_local_time = 'last_valid_local_time',
  onekey_device_performance_tier = 'onekey_device_performance_tier',
  onekey_device_cpu_tier_override_v2 = 'onekey_device_cpu_tier_override_v2',
  onekey_trading_view_native_active_intervals_v1 = 'onekey_trading_view_native_active_intervals_v1',
  onekey_swap_trading_view_native_active_intervals_v1 = 'onekey_swap_trading_view_native_active_intervals_v1',
  onekey_perps_trading_view_native_active_intervals_v1 = 'onekey_perps_trading_view_native_active_intervals_v1',
  onekey_trading_view_native_drawing_toolbar_collapsed = 'onekey_trading_view_native_drawing_toolbar_collapsed',
  // The web's and the desktop app's floating chart keep their own.
  onekey_floating_chart_drawing_toolbar_collapsed = 'onekey_floating_chart_drawing_toolbar_collapsed',
  onekey_travel_mode_control_v1 = 'onekey_travel_mode_control_v1',
  onekey_referral_last_page_tab = 'onekey_referral_last_page_tab',
  onekey_intercom_native_support_opened = 'onekey_intercom_native_support_opened',
  onekey_wallet_banner_last_shown_id = 'onekey_wallet_banner_last_shown_id',
  onekey_profile_drawer_seen_v1 = 'onekey_profile_drawer_seen_v1',
  onekey_onramper_id_signed_in = 'onekey_onramper_id_signed_in',
  onekey_onramper_pay_zone_height = 'onekey_onramper_pay_zone_height',
  // Desktop Earn home guide (demo): each account's step progress
  onekey_earn_desktop_guide_v1 = 'onekey_earn_desktop_guide_v1',
  // Desktop Earn home per-account snapshot for protocol split & Hold-to-Earn
  onekey_earn_desktop_home_snapshot_v1 = 'onekey_earn_desktop_home_snapshot_v1',
}

// Dev setting keys stored in the separate 'onekey-app-dev-setting' MMKV instance,
// readable by native code (app update / bundle update) to control verification behavior.
export enum EDevSettingSyncStorageKeys {
  onekey_developer_mode_enabled = 'onekey_developer_mode_enabled',
  onekey_bundle_skip_gpg_verification = 'onekey_bundle_skip_gpg_verification',
  onekey_native_network_throttle_enabled = 'onekey_native_network_throttle_enabled',
}

// Logical "scope" identifiers used when caching lists that are surfaced by
// more than one UI variant. Each scope is an independent slot inside the SWR
// cache. Keep the value strings stable: changing one invalidates every cached
// entry for that scope.
export enum EAppSWRCacheScopes {
  editableChainSelector = 'editable-chain-selector',
  pureChainSelector = 'pure-chain-selector',
}
