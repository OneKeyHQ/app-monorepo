#if DEBUG
internal import CryptoKit
#endif
internal import Expo
import MMKV
import React
import ReactAppDependencyProvider
import RNSentry
// NOTE: Cannot directly import Nitro modules (ReactNativeDeviceUtils, ReactNativeBundleUpdate,
// NativeLogger) because their umbrella headers contain C++ (.hpp) files that cause Clang
// dependency scanner failures. Using NSClassFromString + KVC as a workaround.

// MARK: - Dynamic bridge to Nitro modules (avoids C++ module import issues)
private enum NitroModuleBridge {
  // LaunchOptionsStore is @objcMembers in ReactNativeDeviceUtils.
  // Reach the singleton via the `sharedInstance` class method (perform),
  // NOT KVC `value(forKeyPath: "shared")`: a Swift `static let` stored
  // property is invisible to the ObjC runtime, so KVC returns nil and
  // every subsequent `setValue(_:forKey:)` (startupTime, deviceToken,
  // launchOptions) silently no-ops.
  static func launchOptionsStore() -> NSObject? {
    guard let cls = NSClassFromString("ReactNativeDeviceUtils.LaunchOptionsStore") as? NSObject.Type else { return nil }
    return cls.perform(NSSelectorFromString("sharedInstance"))?.takeUnretainedValue() as? NSObject
  }

  // MainMenuController (ReactNativeDeviceUtils) owns the iPadOS menu bar content.
  static func buildMainMenu(with builder: any UIMenuBuilder) {
    guard let cls = NSClassFromString("ReactNativeDeviceUtils.MainMenuController") as? NSObject.Type else { return }
    let selector = NSSelectorFromString("buildMenuWithBuilder:")
    guard cls.responds(to: selector) else { return }
    _ = cls.perform(selector, with: builder)
  }

  // DeviceUtilsFirstLaunch is @objc(OneKeyDeviceUtilsFirstLaunch) in ReactNativeDeviceUtils.
  static func hasFirstLaunchPersistedState() -> Bool {
    guard let cls = NSClassFromString("OneKeyDeviceUtilsFirstLaunch") as? NSObject.Type else { return false }
    let selector = NSSelectorFromString("hasPersistedStateNumber")
    guard cls.responds(to: selector) else { return false }
    return (cls.perform(selector)?.takeUnretainedValue() as? NSNumber)?.boolValue ?? false
  }

  static func initializeFirstLaunch(options: NSDictionary?) {
    guard let cls = NSClassFromString("OneKeyDeviceUtilsFirstLaunch") as? NSObject.Type else { return }
    let selector = NSSelectorFromString("initializeWithOptions:")
    guard cls.responds(to: selector) else { return }
    _ = cls.perform(selector, with: options)
  }

  // OneKeyLog is @objc in ReactNativeNativeLogger
  static func logInfo(_ tag: String, _ message: String) {
    guard let cls = NSClassFromString("ReactNativeNativeLogger.OneKeyLog") as? NSObject.Type else { return }
    cls.perform(NSSelectorFromString("info::"), with: tag, with: message)
  }

  // BundleUpdateStore is @objcMembers in ReactNativeBundleUpdate
  static func currentBundleMainJSBundle() -> String? {
    guard let cls = NSClassFromString("ReactNativeBundleUpdate.BundleUpdateStore") as? NSObject.Type else { return nil }
    return cls.perform(NSSelectorFromString("currentBundleMainJSBundle"))?.takeUnretainedValue() as? String
  }

  static func currentBundleBackgroundJSBundle() -> String? {
    guard let cls = NSClassFromString("ReactNativeBundleUpdate.BundleUpdateStore") as? NSObject.Type else { return nil }
    let selector = NSSelectorFromString("currentBundleBackgroundJSBundle")
    guard cls.responds(to: selector) else { return nil }
    return cls.perform(selector)?.takeUnretainedValue() as? String
  }

  static func currentBundleCommonJSBundle() -> String? {
    guard let cls = NSClassFromString("ReactNativeBundleUpdate.BundleUpdateStore") as? NSObject.Type else { return nil }
    let selector = NSSelectorFromString("currentBundleCommonJSBundle")
    guard cls.responds(to: selector) else { return nil }
    return cls.perform(selector)?.takeUnretainedValue() as? String
  }

  // OneKeyRangeDownloaderBackgroundBridge is @objc(OneKeyRangeDownloaderBackgroundBridge)
  // in ReactNativeRangeDownloader. Reconnecting the background URLSession and invoking the
  // system completionHandler are owned by the SDK; AppDelegate performs no disk handling,
  // JS host boot, or protected-data logging here.
  static func handleRangeDownloaderBackgroundSession(
    _ identifier: String,
    completionHandler: @escaping () -> Void
  ) -> Bool {
    guard let cls = NSClassFromString("OneKeyRangeDownloaderBackgroundBridge") as? NSObject.Type else {
      return false
    }
    let selector = NSSelectorFromString("handleBackgroundSession:completionHandler:")
    guard cls.responds(to: selector) else {
      return false
    }
    let completionBlock: @convention(block) () -> Void = completionHandler
    return (cls.perform(selector, with: identifier, with: completionBlock)?.takeUnretainedValue() as? NSNumber)?.boolValue ?? false
  }
}

private enum BackgroundThreadBridge {
  private static let managerClassNames = [
    "BackgroundThread.BackgroundThreadManager",
    "BackgroundThreadManager"
  ]

  private static func managerClass() -> NSObject.Type? {
    managerClassNames.compactMap {
      NSClassFromString($0) as? NSObject.Type
    }.first
  }

  static func installSharedBridgeInMainRuntime(
    _ host: AnyObject,
    thenStartBackgroundRunnerWithEntryURL entryURL: String
  ) {
    guard let cls = managerClass() else {
      NitroModuleBridge.logInfo("BackgroundThread", "BackgroundThreadManager unavailable, skip ordered main/background runtime startup")
      return
    }

    let selector = NSSelectorFromString(
      "installSharedBridgeInMainRuntime:thenStartBackgroundRunnerWithEntryURL:"
    )
    guard cls.responds(to: selector) else {
      NitroModuleBridge.logInfo("BackgroundThread", "ordered startup selector unavailable, skip")
      return
    }

    cls.perform(selector, with: host, with: entryURL)
  }

#if DEBUG
  static func installSharedBridgeInMainRuntime(
    _ host: AnyObject,
    thenStartBackgroundRunnerWithDevVendorConfig config: [String: String]
  ) {
    guard let cls = managerClass() else {
      NitroModuleBridge.logInfo("BackgroundThread", "BackgroundThreadManager unavailable, skip dev-vendor startup")
      return
    }

    let selector = NSSelectorFromString(
      "installSharedBridgeInMainRuntime:thenStartBackgroundRunnerWithDevVendorConfig:"
    )
    guard cls.responds(to: selector) else {
      NitroModuleBridge.logInfo("BackgroundThread", "dev-vendor startup selector unavailable, skip")
      return
    }

    cls.perform(selector, with: host, with: config as NSDictionary)
  }
#endif
}

/// Single flag controlling HBC + segment profile on native side. Read from
/// either the env var (Xcode scheme → Arguments → Environment Variables) or
/// Info.plist. See `.skillshare/skills/1k-startup-profile/SKILL.md`.
private func isStartupProfileEnabled() -> Bool {
  if let env = ProcessInfo.processInfo.environment["ONEKEY_STARTUP_PROFILE"]?.lowercased() {
    if ["1", "true", "yes", "on"].contains(env) { return true }
  }
  if let plist = Bundle.main.object(forInfoDictionaryKey: "ONEKEY_STARTUP_PROFILE") as? NSNumber {
    return plist.boolValue
  }
  if let plist = Bundle.main.object(forInfoDictionaryKey: "ONEKEY_STARTUP_PROFILE") as? String {
    return ["1", "true", "yes", "on"].contains(plist.lowercased())
  }
  return false
}

@discardableResult
private func initializeNativeSentry() -> Bool {
  guard Bundle.main.url(forResource: "sentry.options", withExtension: "json") != nil else {
    return false
  }
  RNSentrySDK.start { options in
    options.enabled = true
#if DEBUG
    options.environment = "development"
#else
    options.environment = "production"
#endif
    options.maxBreadcrumbs = 100
    // Native network breadcrumbs keep the raw query string and fragment
    // (http.query, http.fragment), and JS beforeBreadcrumb never sees them.
    options.enableNetworkBreadcrumbs = false
    options.maxCacheItems = 60
    options.enableAppHangTracking = true
    options.appHangTimeoutInterval = 5.0
    options.enableCrashHandler = true
    options.enableWatchdogTerminationTracking = false
    options.attachScreenshot = false
    options.attachViewHierarchy = false
    options.sendDefaultPii = false
    OneKeyConfigureNativeSentryCrashDiagnostics(options)
  }
  return true
}

/// Tracks which bundle `bundleURL()` returned as RN's initial bundle, so
/// `handleHostDidStart` can decide whether the main entry bundle still needs
/// to be loaded. In single-bundle Release builds (no `common.bundle`) the
/// initial bundle is already `main.jsbundle` and loading it again would
/// double-evaluate module side effects.
private enum InitialBundleKind {
  case none
  case common
#if DEBUG
  case devVendorCommon
#endif
  case main
}

#if DEBUG
/// Debug-only common HBC configuration shared by the iOS Simulator DevSession
/// shell and Xcode builds that embed the artifacts directly (see
/// `resolveDevVendorBundleInfo`). DevSession identifiers stay inside the
/// dev-shell gate so non-shell builds never carry them.
private struct DevVendorBundleInfo {
  let commonBundleURL: URL
  let fingerprint: String
  let metroBaseURL: URL
#if ONEKEY_DEV_SHELL && targetEnvironment(simulator)
  let sessionId: String
#endif
}
#endif

@UIApplicationMain
class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {
  /// The real app-launch anchor. Captured eagerly inside `init()`, which is
  /// invoked by `UIApplicationMain` just after dyld + `UIApplication.init`
  /// finish and before `application(_:didFinishLaunchingWithOptions:)` fires.
  /// Reading this from anywhere else returns the same fixed timestamp.
  static let appLaunchCFTime: CFAbsoluteTime = CFAbsoluteTimeGetCurrent()

  override init() {
    // Force the static `let` above to evaluate now. Without this read the
    // anchor would stay un-initialized until something else first touched it
    // (which would be deep inside `didFinishLaunching`), and every "+from
    // launch" delta would collapse to ~0ms.
    _ = AppDelegate.appLaunchCFTime
    super.init()
  }

  var window: UIWindow?
  @objc var reactHost: AnyObject?

  var reactNativeDelegate: ExpoReactNativeFactoryDelegate?
  var reactNativeFactory: RCTReactNativeFactory?
  private(set) var launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  private(set) var needsRecoveryWindow = false
  private(set) var isLaunchDeferredForProtectedData = false
  private var hasCompletedDidFinishLaunching = false
  private var isResumingDeferredLaunch = false
  private var hasInitializedEarlyProcessDependencies = false
  private var sentryStarted = false
  private var protectedDataObserver: NSObjectProtocol?
  private var deferredSilentRemoteNotifications = DeferredSilentRemoteNotificationQueue()

  private func initializeFirstLaunch() {
    let fileManager = FileManager.default
    let documentsURL = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first
    let resetMarkerURL = documentsURL?.appendingPathComponent(".onekey_first_launch_reset")
    let wasExplicitReset = resetMarkerURL.map { fileManager.fileExists(atPath: $0.path) } ?? false
    if wasExplicitReset, let resetMarkerURL {
      try? fileManager.removeItem(at: resetMarkerURL)
    }

    if NitroModuleBridge.hasFirstLaunchPersistedState() {
      NitroModuleBridge.initializeFirstLaunch(options: nil)
      return
    }
    if wasExplicitReset {
      NitroModuleBridge.initializeFirstLaunch(options: ["isLegacyInstall": NSNumber(value: false)] as NSDictionary)
      return
    }
    let appSupportURL = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
    let bundleId = Bundle.main.bundleIdentifier

    let hasV5Realm = documentsURL.map {
      fileManager.fileExists(atPath: $0.appendingPathComponent("OneKeyV5").path)
    } ?? false
    let hasV4Realm = documentsURL.map {
      fileManager.fileExists(atPath: $0.appendingPathComponent("default.realm").path)
    } ?? false
    let hasMmkvSettings = documentsURL.map {
      fileManager.fileExists(atPath: $0.appendingPathComponent("mmkv/onekey-app-setting").path)
    } ?? false
    let hasLegacyAsyncStorage: Bool = {
      guard let appSupportURL, let bundleId else { return false }
      return fileManager.fileExists(
        atPath: appSupportURL
          .appendingPathComponent(bundleId, isDirectory: true)
          .appendingPathComponent("RCTAsyncLocalStorage_V1")
          .path
      )
    }()
    let storedRecoveryVersion = UserDefaults.standard.string(forKey: BootRecoveryKeys.bootFailAppVersion) ?? ""
    let hasRecoveryVersion = !storedRecoveryVersion.isEmpty

    let isLegacyInstall = hasV5Realm || hasV4Realm || hasMmkvSettings || hasLegacyAsyncStorage || hasRecoveryVersion
    var options: [String: Any] = ["isLegacyInstall": NSNumber(value: isLegacyInstall)]
    if hasRecoveryVersion {
      options["legacyAppVersion"] = storedRecoveryVersion
    }
    NitroModuleBridge.initializeFirstLaunch(options: options as NSDictionary)
  }

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    self.launchOptions = launchOptions
    if shouldDeferLaunchForProtectedData(application: application) {
      deferLaunchUntilProtectedDataAvailable(application: application)
      return true
    }
    return completeDidFinishLaunching(application, launchOptions: launchOptions)
  }

  private func shouldDeferLaunchForProtectedData(application: UIApplication) -> Bool {
    BootRecoveryCoordinator.shared.shouldDeferLaunchForProtectedData(
      isProtectedDataAvailable: application.isProtectedDataAvailable
    )
  }

  private func deferLaunchUntilProtectedDataAvailable(application: UIApplication) {
    guard !hasCompletedDidFinishLaunching else {
      return
    }
    isLaunchDeferredForProtectedData = true
    if protectedDataObserver == nil {
      protectedDataObserver = NotificationCenter.default.addObserver(
        forName: UIApplication.protectedDataDidBecomeAvailableNotification,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        Task { @MainActor [weak self] in
          self?.resumeDeferredLaunchIfNeeded()
        }
      }
    }
    // Close any race if the device unlocked between preflight and observer registration.
    if application.isProtectedDataAvailable {
      resumeDeferredLaunchIfNeeded()
    }
  }

  func resumeDeferredLaunchIfNeeded() {
    guard
      isLaunchDeferredForProtectedData,
      !hasCompletedDidFinishLaunching,
      !isResumingDeferredLaunch
    else {
      return
    }
    let application = UIApplication.shared
    if shouldDeferLaunchForProtectedData(application: application) {
      return
    }
    isResumingDeferredLaunch = true
    defer { isResumingDeferredLaunch = false }
    if let observer = protectedDataObserver {
      NotificationCenter.default.removeObserver(observer)
      protectedDataObserver = nil
    }
    isLaunchDeferredForProtectedData = false
    _ = completeDidFinishLaunching(application, launchOptions: launchOptions)
    guard hasCompletedDidFinishLaunching, !isLaunchDeferredForProtectedData else {
      return
    }
    for scene in application.connectedScenes {
      guard
        let windowScene = scene as? UIWindowScene,
        let sceneDelegate = windowScene.delegate as? SceneDelegate
      else {
        continue
      }
      sceneDelegate.resumeDeferredSceneConnectionIfNeeded(windowScene: windowScene)
    }
  }

  private func completeDidFinishLaunching(
    _ application: UIApplication,
    launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    guard !hasCompletedDidFinishLaunching else {
      return true
    }
    let didFinishLaunchingStartAt = CFAbsoluteTimeGetCurrent()
    if !hasInitializedEarlyProcessDependencies {
      hasInitializedEarlyProcessDependencies = true
      // Must run before MMKV.initialize and boot-recovery UserDefaults writes.
      initializeFirstLaunch()
      if UserDefaults.standard.bool(forKey: BootRecoveryKeys.harnessMode) {
        BootRecoveryCoordinator.shared.prepareHarnessLaunchProvenanceIfNeeded()
      }
      sentryStarted = initializeNativeSentry()
      NitroModuleBridge.logInfo(
        "StartupTiming",
        "ios.app.did_finish_launching.start: +\(String(format: "%.0f", (didFinishLaunchingStartAt - AppDelegate.appLaunchCFTime) * 1000))ms from launch"
      )

      // Disable persistent URL cache so auth/keyless responses (access_token,
      // refresh_token, backendShare, pinHash, etc.) are never written to
      // Library/Caches/<bundle>/Cache.db. Keeping a small memory cache for
      // in-session reuse is UX-neutral. Must run before any URLSession.shared
      // request (incl. recovery-mode path below). See SlowMist audit iOS-9.1.
      URLCache.shared.removeAllCachedResponses()
      URLCache.shared = URLCache(memoryCapacity: 4 * 1024 * 1024, diskCapacity: 0, diskPath: nil)

      // The Objective-C MMKV wrapper has initialization separate from the JS factory.
      MMKV.initialize(rootDir: nil)
    }

    // === Recovery Check ===
    // Single native coordinator settles the previous launch phase using Sentry crash
    // evidence (when available). Confirmed-failing active OTAs are eagerly rolled back
    // BEFORE creating the RN host (preserving normal Expo launch order, cold links, and
    // built-in silent-push wakes). For non-OTA recovery, forced recovery, or rollback
    // failure, latch the gate before RN startup and only display RecoveryVC on foreground.
    // Note: native crashes prior to this marker (dyld, initializeFirstLaunch, Sentry
    // startup, URLCache, or MMKV.initialize) remain outside the earliest tracking boundary.
    let launchResult = BootRecoveryCoordinator.shared.handleProcessLaunch(
      sentryStarted: sentryStarted,
      isProtectedDataAvailable: application.isProtectedDataAvailable
    )
    if launchResult.deferredForProtectedData {
      deferLaunchUntilProtectedDataAvailable(application: application)
      return true
    }
    hasCompletedDidFinishLaunching = true
    if launchResult.shouldLatchRecoveryGate {
      needsRecoveryWindow = true
      deferredSilentRemoteNotifications.discardAll()
      return true
    }

    let store = NitroModuleBridge.launchOptionsStore()
    store?.setValue(NSNumber(value: Date().timeIntervalSince1970), forKey: "startupTime")
    NitroModuleBridge.logInfo("App", "OneKey started")
    let appVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
    let buildNumber = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""
    let builtinBundleVersion = Bundle.main.infoDictionary?["BUNDLE_VERSION"] as? String ?? ""
    NitroModuleBridge.logInfo("App", "nativeAppVersion: \(appVersion), buildNumber: \(buildNumber), builtinBundleVersion: \(builtinBundleVersion)")

    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory
    RCTI18nUtil.sharedInstance().allowRTL(true)
    store?.setValue(launchOptions, forKey: "launchOptions")

#if !targetEnvironment(macCatalyst)
    // Silent-push launches need the JS notification bootstrap even without a scene.
    var shouldInitBackgroundHost = application.applicationState == .background
    #if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
      shouldInitBackgroundHost = true
    }
    #endif
    if shouldInitBackgroundHost {
      factory.rootViewFactory.initializeReactHost(
        launchOptions: launchOptions,
        bundleConfiguration: factory.bundleConfiguration,
        devMenuConfiguration: factory.devMenuConfiguration ?? RCTDevMenuConfiguration.default()
      )
    }
#endif

    #if !targetEnvironment(macCatalyst)
    // JPUSHService Register
    let tBeforeJPush = CFAbsoluteTimeGetCurrent()
    let entity = JPUSHRegisterEntity()
    entity.types = 0
    JPUSHService.setDebugMode()
    JPUSHService.register(forRemoteNotificationConfig: entity, delegate: self)
    if OneKeyIsTravelModeMaskingData() {
      application.unregisterForRemoteNotifications()
    }
    let tAfterJPush = CFAbsoluteTimeGetCurrent()
    NitroModuleBridge.logInfo(
      "StartupTiming",
      "ios.app.jpush_register: \(String(format: "%.0f", (tAfterJPush - tBeforeJPush) * 1000))ms"
    )
    #endif

    let tBeforeSuper = CFAbsoluteTimeGetCurrent()
    let result = super.application(application, didFinishLaunchingWithOptions: launchOptions)
    let tAfterSuper = CFAbsoluteTimeGetCurrent()
    NitroModuleBridge.logInfo(
      "StartupTiming",
      "ios.app.super_did_finish_launching: \(String(format: "%.0f", (tAfterSuper - tBeforeSuper) * 1000))ms (Expo/RN init)"
    )
    NitroModuleBridge.logInfo(
      "StartupTiming",
      "ios.app.did_finish_launching.done: \(String(format: "%.0f", (tAfterSuper - didFinishLaunchingStartAt) * 1000))ms (+\(String(format: "%.0f", (tAfterSuper - AppDelegate.appLaunchCFTime) * 1000))ms from launch)"
    )
    drainDeferredSilentRemoteNotifications(application: application)
    return result
  }

  private func drainDeferredSilentRemoteNotifications(application: UIApplication) {
    let pending = deferredSilentRemoteNotifications.drainOnce()
    guard
      !pending.isEmpty,
      !isLaunchDeferredForProtectedData,
      hasCompletedDidFinishLaunching,
      !needsRecoveryWindow,
      reactNativeFactory != nil
    else {
      return
    }
    for userInfo in pending {
      self.application(application, didReceiveRemoteNotification: userInfo) { _ in }
    }
  }

  // BootRecovery background transitions are handled in a single place by
  // SceneDelegate.sceneDidEnterBackground (ExpoAppSceneDelegate forwards that
  // event here as well, so avoiding a second coordinator call prevents duplicates).
  override func applicationDidEnterBackground(_ application: UIApplication) {
    guard !isLaunchDeferredForProtectedData else {
      return
    }
    super.applicationDidEnterBackground(application)
    MarketWidgetQuoteReloader.shared.flushForBackground()
  }

  // The iPadOS menu bar shows once the app runs in a resizable window.
  override func buildMenu(with builder: any UIMenuBuilder) {
    super.buildMenu(with: builder)
    NitroModuleBridge.buildMainMenu(with: builder)
  }

  // Background URLSession events (concurrent/background downloads).
  // Try the direct SDK bridge before the protected-data deferral guard so
  // cold/pre-unlock background URLSession wakeups are reconnected and completed
  // by the range-downloader SDK itself (SDK-owned reconnect/callback; no disk
  // handling, JS host boot, or protected-data logging here).
  // If the bridge is missing (legacy native SDK) or does not own the session
  // identifier, fall back to the existing protected-data deferral guard and
  // RangeDownloaderBackgroundEvents notification path.
  override func application(
    _ application: UIApplication,
    handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    if NitroModuleBridge.handleRangeDownloaderBackgroundSession(
      identifier,
      completionHandler: completionHandler
    ) {
      return
    }
    guard !isLaunchDeferredForProtectedData else {
      completionHandler()
      return
    }
    NitroModuleBridge.logInfo("RangeDownloader", "handleEventsForBackgroundURLSession: \(identifier)")
    NotificationCenter.default.post(
      name: Notification.Name("RangeDownloaderBackgroundEvents"),
      object: nil,
      userInfo: ["identifier": identifier, "completionHandler": completionHandler]
    )
  }

  // Linking API
  override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    resumeDeferredLaunchIfNeeded()
    guard !isLaunchDeferredForProtectedData else {
      return false
    }
    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)
  }

  // Universal Links
  override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    resumeDeferredLaunchIfNeeded()
    guard !isLaunchDeferredForProtectedData else {
      return false
    }
    let result = RCTLinkingManager.application(application, continue: userActivity, restorationHandler: restorationHandler)
    return super.application(application, continue: userActivity, restorationHandler: restorationHandler) || result
  }

  // Register APNS & Upload DeviceToken
  override func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    guard !isLaunchDeferredForProtectedData else {
      return
    }
    if OneKeyIsTravelModeMaskingData() {
      application.unregisterForRemoteNotifications()
      return
    }
    NitroModuleBridge.logInfo("App", "didRegisterForRemoteNotificationsWithDeviceToken")
    #if !targetEnvironment(macCatalyst)
    JPUSHService.registerDeviceToken(deviceToken)
    #endif
    NitroModuleBridge.launchOptionsStore()?.setValue(deviceToken, forKey: "deviceToken")
  }

  // Explicitly define remote notification delegates to ensure compatibility with some third-party libraries
  override func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
    super.application(application, didFailToRegisterForRemoteNotificationsWithError: error)
    NitroModuleBridge.logInfo("App", "didFailToRegisterForRemoteNotificationsWithError error: \(error)")
  }

  // Explicitly define remote notification delegates to ensure compatibility with some third-party libraries
  override func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable : Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
    if isLaunchDeferredForProtectedData {
      deferredSilentRemoteNotifications.enqueue(userInfo)
      completionHandler(.noData)
      return
    }
    guard !needsRecoveryWindow, reactNativeFactory != nil else {
      completionHandler(.noData)
      return
    }
    if OneKeyIsTravelModeMaskingData() {
      completionHandler(.noData)
      return
    }
    NitroModuleBridge.logInfo("App", "didReceiveRemoteNotification")
    #if !targetEnvironment(macCatalyst)
    JPUSHService.handleRemoteNotification(userInfo)
    NotificationCenter.default.post(name: NSNotification.Name(J_APNS_NOTIFICATION_ARRIVED_EVENT), object: userInfo)
    #endif
    completionHandler(.newData)
  }
}


class SceneDelegate: ExpoAppSceneDelegate {
  private var isShowingRecovery = false
  private var pendingConnectionOptions: UIScene.ConnectionOptions?

  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate else {
      return
    }

#if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
      // Keep the scene disconnected from foreground React Native UI to exercise
      // the production background-only process wake path.
      return
    }
#endif

    // Reset per-connection state so scene reconnects always attach UI to the new window.
    isShowingRecovery = false
    pendingConnectionOptions = nil

    if appDelegate.isLaunchDeferredForProtectedData, UIApplication.shared.isProtectedDataAvailable {
      appDelegate.resumeDeferredLaunchIfNeeded()
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    if appDelegate.isLaunchDeferredForProtectedData {
      let placeholder = UIViewController()
      placeholder.view.backgroundColor = UIColor(red: 0x0F/255.0, green: 0x0F/255.0, blue: 0x0F/255.0, alpha: 1.0)
      window.rootViewController = placeholder
      pendingConnectionOptions = connectionOptions
      return
    }

    completeSceneConnection(
      windowScene: windowScene,
      window: window,
      appDelegate: appDelegate,
      connectionOptions: connectionOptions
    )
  }

  func resumeDeferredSceneConnectionIfNeeded(windowScene: UIWindowScene) {
    guard
      let connectionOptions = pendingConnectionOptions,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      !appDelegate.isLaunchDeferredForProtectedData
    else {
      return
    }
    pendingConnectionOptions = nil

    let window = self.window ?? UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    completeSceneConnection(
      windowScene: windowScene,
      window: window,
      appDelegate: appDelegate,
      connectionOptions: connectionOptions
    )

    // Resume foreground lifecycle based on the scene's current real activation state
    // so we never replay foreground transitions if the scene is now background/unattached.
    switch windowScene.activationState {
    case .foregroundInactive:
      let resolution = BootRecoveryCoordinator.shared.handleForegroundIntent()
      if case .showRecovery = resolution {
        presentRecoveryIfNeeded()
        return
      }
      super.sceneWillEnterForeground(windowScene)
    case .foregroundActive:
      let intentResolution = BootRecoveryCoordinator.shared.handleForegroundIntent()
      if case .showRecovery = intentResolution {
        presentRecoveryIfNeeded()
        return
      }
      super.sceneWillEnterForeground(windowScene)
      let activeResolution = BootRecoveryCoordinator.shared.handleForegroundActive(window: self.window)
      if case .showRecovery = activeResolution {
        presentRecoveryIfNeeded()
        return
      }
      super.sceneDidBecomeActive(windowScene)
    case .background, .unattached:
      break
    @unknown default:
      break
    }
  }

  private func completeSceneConnection(
    windowScene: UIWindowScene,
    window: UIWindow,
    appDelegate: AppDelegate,
    connectionOptions: UIScene.ConnectionOptions
  ) {
    if appDelegate.needsRecoveryWindow || BootRecoveryCoordinator.shared.shouldHoldRecoveryWindow {
      // Hold a neutral dark placeholder until real foreground intent presents RecoveryVC,
      // ensuring background scene connections never display or activate recovery UI
      // and scene reconnects after live recovery/action never restart React Native.
      let placeholder = UIViewController()
      placeholder.view.backgroundColor = UIColor(red: 0x0F/255.0, green: 0x0F/255.0, blue: 0x0F/255.0, alpha: 1.0)
      window.rootViewController = placeholder
      return
    }

    guard let factory = appDelegate.reactNativeFactory else {
      fatalError("The app delegate must create the React Native factory before connecting its scene.")
    }

    // Record foreground activation BEFORE any potentially synchronous cold-link/subscriber
    // dispatch or RN surface initialization, ONLY when the scene connection already
    // proves foreground activation (`.foregroundActive` / `.foregroundInactive`), even
    // if iOS originally prewarmed this process (`ActivePrewarm=1` remains set in process
    // env after the user opens the app). Active scenes enter active foreground booting
    // immediately so a synchronous main-thread block during RN startup is counted by the
    // 25s watchdog; inactive scenes record intent only; ambiguous `.unattached` /
    // `.background` scene connections remain neutral until lifecycle callbacks fire.
    switch windowScene.activationState {
    case .foregroundActive:
      let resolution = BootRecoveryCoordinator.shared.handleForegroundActive(window: window)
      if case .showRecovery = resolution {
        presentRecoveryIfNeeded()
        return
      }
    case .foregroundInactive:
      let resolution = BootRecoveryCoordinator.shared.handleForegroundIntent()
      if case .showRecovery = resolution {
        presentRecoveryIfNeeded()
        return
      }
    case .background, .unattached:
      break
    @unknown default:
      break
    }

    // Preserve notification launch options alongside the scene-only link data.
    var launchOptions = appDelegate.launchOptions ?? [:]
    if let url = connectionOptions.urlContexts.first?.url {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsURLKey")] = url
    }
    if let sourceApplication = connectionOptions.urlContexts.first?.options.sourceApplication {
      launchOptions[.sourceApplication] = sourceApplication
    }
    if let userActivity = connectionOptions.userActivities.first(where: {
      $0.activityType == NSUserActivityTypeBrowsingWeb
    }) {
      launchOptions[UIApplication.LaunchOptionsKey(rawValue: "UIApplicationLaunchOptionsUserActivityDictionaryKey")] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": userActivity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": userActivity,
      ]
    }
    var initialProperties: [String: Any] = [:]
    if let response = connectionOptions.notificationResponse {
      let request = response.notification.request
      let content = request.content
      if request.trigger is UNPushNotificationTrigger {
        launchOptions[.remoteNotification] = content.userInfo
      } else if response.actionIdentifier == UNNotificationDefaultActionIdentifier {
        if !OneKeyIsTravelModeMaskingData() {
          let data = content.userInfo["body"] as? [AnyHashable: Any] ?? content.userInfo
          var localNotification: [String: Any] = [
            "title": content.title,
            "content": content.body,
            "notificationId": request.identifier,
          ]
          localNotification["extras"] = data["extras"]
          initialProperties["onekeyColdStartLocalNotification"] = localNotification
        }
      }
    }
    if !OneKeyIsTravelModeMaskingData(),
      let remoteNotification = launchOptions[.remoteNotification] as? [AnyHashable: Any] {
      initialProperties["UIApplicationLaunchOptionsRemoteNotificationKey"] = remoteNotification
    }
    let mergedLaunchOptions = launchOptions.isEmpty ? nil : launchOptions
    NitroModuleBridge.launchOptionsStore()?.setValue(mergedLaunchOptions, forKey: "launchOptions")

    BootRecoveryCoordinator.shared.handleBeginSceneSurfaceInitialization()
    defer {
      BootRecoveryCoordinator.shared.handleEndSceneSurfaceInitialization()
    }

    // Cold links reach Expo subscribers through app-delegate APIs; React Native
    // reads the initial URL from launch options instead of receiving a warm event.
    connectionOptions.urlContexts.forEach { context in
      var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
      if let sourceApplication = context.options.sourceApplication {
        options[.sourceApplication] = sourceApplication
      }
      if let annotation = context.options.annotation {
        options[.annotation] = annotation
      }
      options[.openInPlace] = context.options.openInPlace
      _ = appDelegate.application(UIApplication.shared, open: context.url, options: options)
    }
    connectionOptions.userActivities.forEach { userActivity in
      _ = appDelegate.application(
        UIApplication.shared,
        continue: userActivity,
        restorationHandler: { _ in }
      )
    }
    factory.startReactNative(
      withModuleName: appDelegate.reactNativeFactoryModuleName,
      in: window,
      initialProperties: initialProperties.isEmpty ? nil : initialProperties,
      launchOptions: mergedLaunchOptions
    )

    if let shortcutItem = connectionOptions.shortcutItem {
      self.windowScene(windowScene, performActionFor: shortcutItem) { _ in }
    }
  }

  override func sceneWillEnterForeground(_ scene: UIScene) {
#if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
      return
    }
#endif
    if let appDelegate = UIApplication.shared.delegate as? AppDelegate,
       appDelegate.isLaunchDeferredForProtectedData {
      if UIApplication.shared.isProtectedDataAvailable {
        appDelegate.resumeDeferredLaunchIfNeeded()
      }
      return
    }
    // Record foreground intent BEFORE forwarding to Expo subscribers so a synchronous
    // crash in any foreground subscriber is already tracked as a foreground boot attempt.
    let resolution = BootRecoveryCoordinator.shared.handleForegroundIntent()
    if case .showRecovery = resolution {
      presentRecoveryIfNeeded()
      return
    }
    super.sceneWillEnterForeground(scene)
  }

  override func sceneDidBecomeActive(_ scene: UIScene) {
#if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
      return
    }
#endif
    if let appDelegate = UIApplication.shared.delegate as? AppDelegate,
       appDelegate.isLaunchDeferredForProtectedData {
      if UIApplication.shared.isProtectedDataAvailable {
        appDelegate.resumeDeferredLaunchIfNeeded()
      }
      return
    }
    let resolution = BootRecoveryCoordinator.shared.handleForegroundActive(window: self.window)
    if case .showRecovery = resolution {
      presentRecoveryIfNeeded()
      return
    }
    super.sceneDidBecomeActive(scene)
  }

  override func sceneWillResignActive(_ scene: UIScene) {
#if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
      return
    }
#endif
    if let appDelegate = UIApplication.shared.delegate as? AppDelegate,
       appDelegate.isLaunchDeferredForProtectedData {
      return
    }
    BootRecoveryCoordinator.shared.handleWillResignActive()
    super.sceneWillResignActive(scene)
  }

  override func sceneDidEnterBackground(_ scene: UIScene) {
#if DEBUG && targetEnvironment(simulator)
    if BootRecoveryDebugHarness.isBackgroundOnlyLaunch {
      return
    }
#endif
    if let appDelegate = UIApplication.shared.delegate as? AppDelegate,
       appDelegate.isLaunchDeferredForProtectedData {
      return
    }
    super.sceneDidEnterBackground(scene)
    BootRecoveryCoordinator.shared.handleDidEnterBackground()
  }

  override func sceneDidDisconnect(_ scene: UIScene) {
    pendingConnectionOptions = nil
    super.sceneDidDisconnect(scene)
    isShowingRecovery = false
  }

  func presentRecoveryIfNeeded() {
    guard !isShowingRecovery, let window = self.window else {
      return
    }
    isShowingRecovery = true
    window.rootViewController = RecoveryViewController()
    window.makeKeyAndVisible()
  }
}
#if targetEnvironment(macCatalyst)
class CatalystSceneDelegate: SceneDelegate {}
#endif

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  // Extension point for config-plugins

  private var initialBundleKind: InitialBundleKind = .none

  private func canonicalDevMetroURL(_ url: URL?) -> URL? {
    return url
  }

#if DEBUG
  private lazy var devVendorBundleInfo = resolveDevVendorBundleInfo()

  private func runtimeMetroPort() -> Int? {
    guard
      let value = ProcessInfo.processInfo.environment["RCT_METRO_PORT"],
      let port = Int(value),
      (1 ... 65_535).contains(port)
    else {
      return nil
    }
    return port
  }

  private func runtimeMetroBaseURL() -> URL? {
    guard
      let port = runtimeMetroPort(),
      let ipPath = Bundle.main.path(forResource: "ip", ofType: "txt"),
      let host = try? String(contentsOfFile: ipPath, encoding: .utf8)
        .trimmingCharacters(in: .whitespacesAndNewlines),
      !host.isEmpty
    else {
      return nil
    }
    var components = URLComponents()
    components.scheme = "http"
    components.host = host
    components.port = port
    return components.url.flatMap { validatedMetroBaseURL($0.absoluteString) }
  }

  private func explicitDevBackgroundHMRValue() -> Bool? {
    if let envValue = ProcessInfo.processInfo.environment["ONEKEY_DEV_BG_HMR"] {
      return ["1", "true", "yes", "on"].contains(
        envValue.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      )
    }
    if let enabled = Bundle.main.object(forInfoDictionaryKey: "ONEKEY_DEV_BG_HMR") as? NSNumber {
      return enabled.boolValue
    }
    if let enabled = Bundle.main.object(forInfoDictionaryKey: "ONEKEY_DEV_BG_HMR") as? String {
      return ["1", "true", "yes", "on"].contains(
        enabled.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      )
    }
    return nil
  }

  private func isDevBackgroundHMREnabled(fingerprint _: String) -> Bool {
    if let explicitValue = explicitDevBackgroundHMRValue() {
      return explicitValue
    }
#if targetEnvironment(simulator)
    return false
#else
    return true
#endif
  }

  private func resolveDevVendorBundleInfo() -> DevVendorBundleInfo? {
#if ONEKEY_DEV_SHELL && targetEnvironment(simulator)
    guard
      let nativeContractKey = Bundle.main.object(
        forInfoDictionaryKey: "ONEKEY_NATIVE_CONTRACT_KEY"
      ) as? String,
      nativeContractKey.range(
        of: "^[0-9a-f]{64}$",
        options: .regularExpression
      ) != nil
    else {
      return nil
    }
    do {
      guard
        let vendorSchemaVersion = bundleInteger(
          forInfoDictionaryKey: "ONEKEY_DEV_VENDOR_SCHEMA_VERSION"
        ),
        let vendorStrategyVersion = bundleInteger(
          forInfoDictionaryKey: "ONEKEY_DEV_VENDOR_STRATEGY_VERSION"
        )
      else {
        fatalError("iOS Simulator dev shell is missing generated vendor contract versions")
      }
      let fileManager = FileManager.default
      let sessionRoot = try fileManager.url(
        for: .applicationSupportDirectory,
        in: .userDomainMask,
        appropriateFor: nil,
        create: true
      ).appendingPathComponent("onekey-dev-sessions", isDirectory: true)
      let current = try readDevSessionJSON(
        from: sessionRoot.appendingPathComponent("current.json"),
        maxBytes: 2 * 1024 * 1024
      )
      guard
        (current["schemaVersion"] as? NSNumber)?.intValue == 1,
        let sessionId = current["sessionId"] as? String,
        let deviceId = current["deviceId"] as? String,
        !deviceId.isEmpty,
        let worktreeId = current["worktreeId"] as? String,
        worktreeId.range(of: "^[0-9a-f]{12}$", options: .regularExpression) != nil,
        sessionId.range(
          of: "^wk-[0-9a-f]{12}-dev-[0-9a-f]{12}-[0-9a-f]{16}$",
          options: .regularExpression
        ) != nil,
        sessionId.hasPrefix("wk-\(worktreeId)-")
      else {
        fatalError("iOS Simulator dev shell current session pointer is invalid")
      }
      let sessionDirectory = sessionRoot
        .appendingPathComponent(sessionId, isDirectory: true)
        .standardizedFileURL
      guard sessionDirectory.path.hasPrefix(sessionRoot.standardizedFileURL.path + "/") else {
        fatalError("iOS Simulator dev shell session path escapes its private root")
      }
      let session = try readDevSessionJSON(
        from: sessionDirectory.appendingPathComponent("session.json"),
        maxBytes: 2 * 1024 * 1024
      )
      guard
        (session["schemaVersion"] as? NSNumber)?.intValue == 2,
        session["platform"] as? String == "ios",
        session["sessionId"] as? String == sessionId,
        session["deviceId"] as? String == deviceId,
        session["worktreeId"] as? String == worktreeId,
        session["nativeContractKey"] as? String == nativeContractKey,
        let expiresAtEpochMs = session["expiresAtEpochMs"] as? NSNumber,
        expiresAtEpochMs.int64Value > Int64(Date().timeIntervalSince1970 * 1000),
        let sessionVendor = session["vendor"] as? [String: Any],
        sessionVendor["nativeContractKey"] as? String == nativeContractKey,
        sessionVendor["manifestFile"] as? String == "vendor-manifest.json",
        sessionVendor["commonHbcFile"] as? String == "common.hbc",
        let metro = session["metro"] as? [String: Any],
        let metroBaseURLValue = metro["baseUrl"] as? String,
        let metroBaseURL = validatedMetroBaseURL(metroBaseURLValue)
      else {
        fatalError("DevSession does not match this iOS Simulator shell")
      }
      let manifest = try readDevSessionJSON(
        from: sessionDirectory.appendingPathComponent("vendor-manifest.json"),
        maxBytes: 2 * 1024 * 1024
      )
      guard
        let contractVendorSchema = sessionVendor["schemaVersion"] as? NSNumber,
        let contractVendorStrategy = sessionVendor["strategyVersion"] as? NSNumber,
        contractVendorSchema.intValue == vendorSchemaVersion,
        contractVendorStrategy.intValue == vendorStrategyVersion,
        (manifest["schemaVersion"] as? NSNumber)?.intValue == contractVendorSchema.intValue,
        (manifest["strategyVersion"] as? NSNumber)?.intValue == contractVendorStrategy.intValue,
        manifest["platform"] as? String == "ios",
        manifest["nativeContractKey"] as? String == nativeContractKey,
        let fingerprint = manifest["fingerprint"] as? String,
        sessionVendor["fingerprint"] as? String == fingerprint,
        fingerprint.range(
          of: "^[0-9a-f]{64}$",
          options: .regularExpression
        ) != nil,
        let common = manifest["common"] as? [String: Any],
        let bytecode = common["bytecode"] as? [String: Any],
        bytecode["file"] as? String == "common.hbc",
        let expectedBytes = bytecode["bytes"] as? NSNumber,
        let expectedSha256 = bytecode["sha256"] as? String,
        sessionVendor["commonHbcSha256"] as? String == expectedSha256,
        expectedSha256.range(
          of: "^[0-9a-f]{64}$",
          options: .regularExpression
        ) != nil,
        expectedBytes.int64Value > 0,
        expectedBytes.int64Value <= 512 * 1024 * 1024
      else {
        fatalError("DevSession vendor manifest is incompatible")
      }
      let commonURL = sessionDirectory.appendingPathComponent("common.hbc")
      let commonAttributes = try fileManager.attributesOfItem(atPath: commonURL.path)
      guard
        let commonSize = commonAttributes[.size] as? NSNumber,
        commonSize.int64Value == expectedBytes.int64Value,
        (try sha256File(commonURL)) == expectedSha256
      else {
        fatalError("DevSession private common.hbc integrity mismatch")
      }
      NitroModuleBridge.logInfo(
        "DevVendor",
        "configured private iOS dev vendor session=\(sessionId) fingerprint=\(fingerprint)"
      )
      return DevVendorBundleInfo(
        commonBundleURL: commonURL,
        fingerprint: fingerprint,
        metroBaseURL: metroBaseURL,
        sessionId: sessionId
      )
    } catch {
      fatalError(
        "Unable to configure iOS Simulator DevSession from app-private storage. " +
        "Run the dev-shell command again for this exact simulator. Error: \(error)"
      )
    }
#else
    // Xcode Debug builds (physical devices and non-shell simulators): the
    // "Bundle React Native code and images" phase embeds the validated
    // out-dir-bundle/dev-vendor common HBC + manifest when
    // ONEKEY_DEV_VENDOR=true. There is no DevSession; Metro is the plain
    // `yarn app:native-bundle` server reached through the packager URL, and the
    // delta requests identify themselves with resolver.devVendorEmbedded=true.
    let commonURL = Bundle.main.url(
      forResource: "onekey-dev-vendor-common",
      withExtension: "hbc"
    )
    let manifestURL = Bundle.main.url(
      forResource: "onekey-dev-vendor-manifest",
      withExtension: "json"
    )
    if commonURL == nil && manifestURL == nil {
      return nil
    }
    guard let commonURL, let manifestURL else {
      fatalError("Dev-vendor common HBC and manifest must be embedded together")
    }
    let runtimeMetroURL = runtimeMetroBaseURL()
    if
      let runtimeMetroURL,
      let host = runtimeMetroURL.host,
      let port = runtimeMetroURL.port
    {
      RCTBundleURLProvider.sharedSettings().jsLocation = "\(host):\(port)"
    }
    guard
      let packagerURL = runtimeMetroURL ??
        RCTBundleURLProvider.sharedSettings().jsBundleURL(
          forBundleRoot: ".expo/.virtual-metro-entry"
        ),
      var baseComponents = URLComponents(url: packagerURL, resolvingAgainstBaseURL: false)
    else {
      // Without a reachable packager the plain Metro path fails the same way
      // (RN "could not connect" screen) instead of loading two full bundles.
      NitroModuleBridge.logInfo(
        "DevVendor",
        "embedded common HBC found but no Metro packager URL is available; using the plain Metro bundle path"
      )
      return nil
    }
    baseComponents.path = ""
    baseComponents.query = nil
    baseComponents.fragment = nil
    // The physical-device launcher owns Metro and injects its allocated port
    // into the app process. Expo's Xcode build does not propagate --port.
    if let port = runtimeMetroPort() {
      baseComponents.port = port
    }
    guard
      let metroBaseURLValue = baseComponents.url?.absoluteString,
      let metroBaseURL = validatedMetroBaseURL(metroBaseURLValue)
    else {
      fatalError("Dev-vendor Metro packager URL is invalid: \(packagerURL.absoluteString)")
    }
    do {
      let manifest = try readDevSessionJSON(from: manifestURL, maxBytes: 8 * 1024 * 1024)
      guard
        manifest["platform"] as? String == "ios",
        let fingerprint = manifest["fingerprint"] as? String,
        fingerprint.range(
          of: "^[0-9a-f]{64}$",
          options: .regularExpression
        ) != nil,
        let common = manifest["common"] as? [String: Any],
        let bytecode = common["bytecode"] as? [String: Any],
        bytecode["file"] as? String == "common.hbc",
        let expectedBytes = bytecode["bytes"] as? NSNumber,
        let expectedSha256 = bytecode["sha256"] as? String,
        expectedSha256.range(
          of: "^[0-9a-f]{64}$",
          options: .regularExpression
        ) != nil,
        expectedBytes.int64Value > 0,
        expectedBytes.int64Value <= 512 * 1024 * 1024
      else {
        fatalError("Dev-vendor embedded iOS manifest is invalid")
      }
      let commonAttributes = try FileManager.default.attributesOfItem(atPath: commonURL.path)
      guard
        let commonSize = commonAttributes[.size] as? NSNumber,
        commonSize.int64Value == expectedBytes.int64Value,
        (try sha256File(commonURL)) == expectedSha256
      else {
        fatalError("Dev-vendor embedded common.hbc integrity mismatch")
      }
      NitroModuleBridge.logInfo(
        "DevVendor",
        "configured embedded iOS dev vendor fingerprint=\(fingerprint) metro=\(metroBaseURL.absoluteString)"
      )
      return DevVendorBundleInfo(
        commonBundleURL: commonURL,
        fingerprint: fingerprint,
        metroBaseURL: metroBaseURL
      )
    } catch {
      fatalError("Unable to validate embedded dev-vendor iOS artifacts: \(error)")
    }
#endif
  }

  private func bundleInteger(forInfoDictionaryKey key: String) -> Int? {
    if let value = Bundle.main.object(forInfoDictionaryKey: key) as? NSNumber {
      return value.intValue
    }
    if
      let value = Bundle.main.object(forInfoDictionaryKey: key) as? String,
      let integer = Int(value)
    {
      return integer
    }
    return nil
  }

  private func readDevSessionJSON(from url: URL, maxBytes: Int) throws -> [String: Any] {
    let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
    guard
      let fileSize = attributes[.size] as? NSNumber,
      fileSize.int64Value > 0,
      fileSize.int64Value <= maxBytes
    else {
      throw NSError(
        domain: "OneKeyDevSession",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "DevSession file exceeds size limit"]
      )
    }
    let data = try Data(contentsOf: url, options: .mappedIfSafe)
    guard
      data.count <= maxBytes,
      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
    else {
      throw NSError(
        domain: "OneKeyDevSession",
        code: 2,
        userInfo: [NSLocalizedDescriptionKey: "DevSession JSON is invalid"]
      )
    }
    return json
  }

  private func validatedMetroBaseURL(_ value: String) -> URL? {
    guard
      var components = URLComponents(string: value),
      let scheme = components.scheme,
      ["http", "https"].contains(scheme),
      let host = components.host,
      !host.isEmpty,
      components.user == nil,
      components.password == nil,
      components.query == nil,
      components.fragment == nil,
      components.path.isEmpty || components.path == "/"
    else {
      return nil
    }
    components.path = ""
    return components.url
  }

  private func sha256File(_ url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hasher = SHA256()
    while true {
      let data = try handle.read(upToCount: 1024 * 1024) ?? Data()
      if data.isEmpty { break }
      hasher.update(data: data)
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }

  private func devVendorEntryBundleURL(
    runtimeTarget: String,
    fingerprint: String
  ) -> URL? {
    let fallbackPath = runtimeTarget == "background"
      ? "background.bundle"
      : ".expo/.virtual-metro-entry.bundle"
    guard
      let devVendorBundleInfo,
      var components = URLComponents(
        url: devVendorBundleInfo.metroBaseURL,
        resolvingAgainstBaseURL: false
      )
    else {
      return nil
    }
    components.path = "/\(fallbackPath)"

    var values = [
      "platform": "ios",
      "dev": "true",
      "lazy": "false",
      "minify": "false",
      "inlineSourceMap": "false",
      "modulesOnly": "true",
      "runModule": "true",
      "resolver.devVendor": "true",
      "resolver.devVendorNative": "true",
      "resolver.devVendorFingerprint": fingerprint,
      "resolver.runtimeTarget": runtimeTarget,
      "unstable_transformProfile": "hermes-stable",
    ]
#if ONEKEY_DEV_SHELL && targetEnvironment(simulator)
    values["resolver.devSessionId"] = devVendorBundleInfo.sessionId
#else
    // Embedded Xcode builds have no DevSession; Metro serves them only when it
    // is not bound to one either (see plugins/devVendor.js).
    values["resolver.devVendorEmbedded"] = "true"
#endif
    if runtimeTarget == "background", isDevBackgroundHMREnabled(fingerprint: fingerprint) {
      values["resolver.devVendorBackgroundHMR"] = "true"
    }
    let overriddenNames = Set(values.keys)
    var queryItems = (components.queryItems ?? []).filter {
      !overriddenNames.contains($0.name)
    }
    queryItems.append(contentsOf: values.keys.sorted().map {
      URLQueryItem(name: $0, value: values[$0])
    })
    components.queryItems = queryItems
    return components.url
  }

  private func devVendorMainHMRBundleURL(from entryURL: URL) -> URL? {
    guard var components = URLComponents(
      url: entryURL,
      resolvingAgainstBaseURL: false
    ) else {
      return nil
    }
    components.path = "/apps/mobile/index.bundle"
    let values = [
      "transform.routerRoot": "app",
      "transform.engine": "hermes",
      "transform.bytecode": "1",
    ]
    let overriddenNames = Set(values.keys)
    var queryItems = (components.queryItems ?? []).filter {
      !overriddenNames.contains($0.name)
    }
    queryItems.append(contentsOf: values.keys.sorted().map {
      URLQueryItem(name: $0, value: values[$0])
    })
    components.queryItems = queryItems
    return components.url
  }
#endif

  private func isNativeBackgroundThreadEnabled() -> Bool {
#if DEBUG
    if let envValue = ProcessInfo.processInfo.environment["ENABLE_NATIVE_BACKGROUND_THREAD"]?.lowercased() {
      return ["1", "true", "yes", "on"].contains(envValue)
    }
#endif

    if let enabled = Bundle.main.object(forInfoDictionaryKey: "ENABLE_NATIVE_BACKGROUND_THREAD") as? NSNumber {
      return enabled.boolValue
    }
    if let enabled = Bundle.main.object(forInfoDictionaryKey: "ENABLE_NATIVE_BACKGROUND_THREAD") as? String {
      return ["1", "true", "yes", "on"].contains(enabled.lowercased())
    }

    return false
  }

  private func backgroundDebugBundleURLString() -> String? {
    if let mainMetroURL = canonicalDevMetroURL(
         RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")
       ),
       var components = URLComponents(url: mainMetroURL, resolvingAgainstBaseURL: false) {
      components.path = "/background.bundle"
      return components.url?.absoluteString
    }

    let packagerHostPort = RCTBundleURLProvider.sharedSettings().packagerServerHostPort()
    if !packagerHostPort.isEmpty {
      let url = URL(string: "http://\(packagerHostPort)/background.bundle?platform=ios&dev=true&lazy=false&minify=false&inlineSourceMap=false&modulesOnly=false&runModule=true")
      return canonicalDevMetroURL(url)?.absoluteString
    }

    return nil
  }

  private func backgroundBundleEntryURL() -> String {
#if DEBUG
    let fallbackURL = URL(string: "http://localhost:8081/background.bundle?platform=ios&dev=true&lazy=false&minify=false&inlineSourceMap=false&modulesOnly=false&runModule=true")
    let debugURL = backgroundDebugBundleURLString() ??
      canonicalDevMetroURL(fallbackURL)?.absoluteString ?? fallbackURL!.absoluteString
    NitroModuleBridge.logInfo("BackgroundThread", "backgroundBundleEntryURL(DEBUG): \(debugURL)")
    return debugURL
#else
    if let bundlePath = NitroModuleBridge.currentBundleBackgroundJSBundle(), !bundlePath.isEmpty {
      let isFileURL = bundlePath.hasPrefix("file://")
      let bundleFilePath = isFileURL ? (URL(string: bundlePath)?.path ?? bundlePath) : bundlePath
      let exists = FileManager.default.fileExists(atPath: bundleFilePath)
      NitroModuleBridge.logInfo("BundleUpdate", "backgroundBundleEntryURL(RELEASE): otaPath=\(bundlePath), exists=\(exists)")

      if exists {
        return bundlePath
      }
    }

    NitroModuleBridge.logInfo("BundleUpdate", "backgroundBundleEntryURL(RELEASE): fallback background.bundle")
    return "background.bundle"
#endif
  }

  override func sourceURL(for bridge: RCTBridge) -> URL? {
#if DEBUG
    // A reload may preserve Expo's full Metro URL on the bridge. Embedded
    // DevVendor builds must always restart from common.hbc so the host can
    // attach only the main/background deltas again.
    if devVendorBundleInfo != nil {
      return bundleURL()
    }
#endif
    // Needed to return the correct URL for expo-dev-client.
    return bridge.bundleURL ?? bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    if let devVendorBundleInfo {
      initialBundleKind = .devVendorCommon
      NitroModuleBridge.logInfo(
        "DevVendor",
        "bundleURL(DEBUG): loading local common HBC"
      )
      return devVendorBundleInfo.commonBundleURL
    }
    let metroURL = canonicalDevMetroURL(
      RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")
    )
    NitroModuleBridge.logInfo("BundleUpdate", "bundleURL(DEBUG): metroURL=\(metroURL?.absoluteString ?? "nil")")
    return metroURL
#else
    // In split-bundle mode the initial bundle is common.bundle (polyfills + shared modules).
    // The entry-specific main.jsbundle is loaded later in handleHostDidStart via SplitBundleLoader.
    // Share the exact same effective bundle resolution decision with BootRecoveryCoordinator
    // so boot recovery identity and the loaded bundle can never diverge.
    let resolution = BootRecoveryCoordinator.resolveEffectiveBundle()
    switch resolution.source {
    case .otaCommon(let url, let version):
      initialBundleKind = .common
      NitroModuleBridge.logInfo("BundleUpdate", "bundleURL(RELEASE): using OTA common version=\(version) URL=\(url.absoluteString)")
      return url
    case .otaMain(let url, let version):
      initialBundleKind = .main
      NitroModuleBridge.logInfo("BundleUpdate", "bundleURL(RELEASE): using OTA main version=\(version) URL=\(url.absoluteString)")
      return url
    case .builtinCommon(let url):
      initialBundleKind = .common
      let fileSize = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int) ?? 0
      NitroModuleBridge.logInfo("BundleUpdate", "bundleURL(RELEASE): fallback common.bundle=\(url.absoluteString)")
      NitroModuleBridge.logInfo("SplitBundle", "bundleURL: \(url.lastPathComponent) (\(fileSize / 1024)KB)")
      return url
    case .builtinMain(let url):
      initialBundleKind = .main
      let fileSize = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int) ?? 0
      NitroModuleBridge.logInfo("BundleUpdate", "bundleURL(RELEASE): fallback main.jsbundle=\(url.absoluteString)")
      NitroModuleBridge.logInfo("SplitBundle", "bundleURL: \(url.lastPathComponent) (\(fileSize / 1024)KB)")
      return url
    case .debugMetro, .none:
      initialBundleKind = .none
      NitroModuleBridge.logInfo("BundleUpdate", "bundleURL(RELEASE): no bundle found (common.bundle / main.jsbundle)")
      return nil
    }
#endif
  }

  /// Resolves the filesystem path for the main entry bundle (main.jsbundle).
  /// Returns nil in DEBUG (single bundle from Metro) or if the file cannot be found.
  private func resolveMainEntryBundlePath() -> String? {
#if DEBUG
    return nil
#else
    // Check OTA path first
    if let bundlePath = NitroModuleBridge.currentBundleMainJSBundle(), !bundlePath.isEmpty {
      let isFileURL = bundlePath.hasPrefix("file://")
      let bundleFilePath = isFileURL ? (URL(string: bundlePath)?.path ?? bundlePath) : bundlePath
      if FileManager.default.fileExists(atPath: bundleFilePath) {
        NitroModuleBridge.logInfo("BundleUpdate", "resolveMainEntryBundlePath: OTA path=\(bundleFilePath)")
        return bundleFilePath
      }
    }

    // Fallback to built-in main.jsbundle
    if let url = Bundle.main.url(forResource: "main", withExtension: "jsbundle") {
      NitroModuleBridge.logInfo("BundleUpdate", "resolveMainEntryBundlePath: builtin=\(url.path)")
      return url.path
    }

    NitroModuleBridge.logInfo("BundleUpdate", "resolveMainEntryBundlePath: not found")
    return nil
#endif
  }

  @objc(hostDidStart:)
  func handleHostDidStart(_ host: AnyObject) {
    let hostDidStartAt = CFAbsoluteTimeGetCurrent()
    let sinceAppLaunch = (hostDidStartAt - AppDelegate.appLaunchCFTime) * 1000
    NitroModuleBridge.logInfo("StartupTiming", "main_host.did_start: +\(String(format: "%.0f", sinceAppLaunch))ms from launch (ios, common bundle loaded)")

    (UIApplication.shared.delegate as? AppDelegate)?.reactHost = host
    BootRecoveryCoordinator.shared.handleHostStarted()

#if DEBUG
    if initialBundleKind == .devVendorCommon {
      guard
        let devVendorBundleInfo,
        let mainEntryURL = devVendorEntryBundleURL(
          runtimeTarget: "main",
          fingerprint: devVendorBundleInfo.fingerprint
        ),
        let mainHMRURL = devVendorMainHMRBundleURL(from: mainEntryURL)
      else {
        fatalError("Unable to construct the dev-vendor main entry or HMR URL")
      }

      // Inspector is shared by both hosts and must use Metro, not common.hbc.
      _ = RCTInspectorDevServerHelper.connect(withBundleURL: mainEntryURL)

      if isNativeBackgroundThreadEnabled() {
        guard
          let backgroundEntryURL = devVendorEntryBundleURL(
            runtimeTarget: "background",
            fingerprint: devVendorBundleInfo.fingerprint
          )
        else {
          fatalError("Unable to construct the dev-vendor background entry URL")
        }
        NitroModuleBridge.logInfo(
          "BackgroundThread",
          "hostDidStart: start background runner (dev-vendor) entryURL=\(backgroundEntryURL.absoluteString)"
        )
        // Queue SharedBridge first. Its runtime executor starts the background
        // host after common.hbc is ready, before the main delta waits on Metro.
        BackgroundThreadBridge.installSharedBridgeInMainRuntime(
          host,
          thenStartBackgroundRunnerWithDevVendorConfig: [
            "commonBundlePath": devVendorBundleInfo.commonBundleURL.path,
            "entryURL": backgroundEntryURL.absoluteString,
            "fingerprint": devVendorBundleInfo.fingerprint,
            "backgroundHMREnabled": isDevBackgroundHMREnabled(
              fingerprint: devVendorBundleInfo.fingerprint
            ) ? "true" : "false",
          ]
        )
      } else {
        NitroModuleBridge.logInfo(
          "BackgroundThread",
          "hostDidStart: background thread disabled by ENABLE_NATIVE_BACKGROUND_THREAD"
        )
      }

      SplitBundleLoader.loadDevVendorEntryBundle(
        mainEntryURL,
        hmrBundleURL: mainHMRURL,
        fingerprint: devVendorBundleInfo.fingerprint,
        inHost: host
      )
      return
    }
#endif

#if !DEBUG
    // Skip entry bundle loading when RN's initial bundle is already main.jsbundle
    // (single-bundle Release: no common.bundle shipped, or legacy OTA pushed a
    // monolithic main.jsbundle). Re-evaluating the same file would double-run module
    // side effects (timers, subscriptions, global init). Only proceed when the
    // initial bundle was common.bundle, which is the split-bundle mode contract.
    if initialBundleKind != .common {
      NitroModuleBridge.logInfo("SplitBundle", "hostDidStart: initial bundle kind=\(initialBundleKind), skip main entry load to avoid double-evaluation")
    } else {
    // Defer entry bundle loading to the next run-loop tick.
    //
    // Why: hostDidStart: fires synchronously on the main thread while Expo modules
    // are still being registered (EXNativeModulesProxy registerExpoModulesInBridge:).
    // If we evaluate main.jsbundle immediately, the JS thread may call a legacy
    // TurboModule's getConstants() which dispatch_sync's back to the main thread —
    // but the main thread is blocked on Expo registration → deadlock → SIGABRT.
    //
    // By deferring to DispatchQueue.main.async, the main thread finishes Expo
    // registration first, so any dispatch_sync from JS → main succeeds.
    DispatchQueue.main.async { [weak host] in
      guard let host = host else { return }
      let deferredAt = CFAbsoluteTimeGetCurrent()
      let deferDelay = (deferredAt - hostDidStartAt) * 1000
      NitroModuleBridge.logInfo("StartupTiming", "ios.main_entry.deferred: +\(String(format: "%.0f", (deferredAt - AppDelegate.appLaunchCFTime) * 1000))ms from launch (defer delay: \(String(format: "%.1f", deferDelay))ms)")

      let entryLoadStart = CFAbsoluteTimeGetCurrent()
      if let entryPath = self.resolveMainEntryBundlePath() {
        NitroModuleBridge.logInfo("SplitBundle", "hostDidStart: loading main entry bundle at \(entryPath)")

        // --- ONEKEY_STARTUP_PROFILE: HBC I/O signal ---
        // Pre-read the file so we can attribute pure I/O time separately from
        // SplitBundleLoader's combined read+parse+exec below. Warms the page
        // cache; SplitBundleLoader's subsequent read hits cache and its
        // measured time is effectively parse+exec only.
        var hbcIoMs: Double = -1
        var hbcSize: Int = -1
        if isStartupProfileEnabled() {
          let ioStart = CFAbsoluteTimeGetCurrent()
          if let data = try? Data(contentsOf: URL(fileURLWithPath: entryPath), options: .mappedIfSafe) {
            hbcIoMs = (CFAbsoluteTimeGetCurrent() - ioStart) * 1000
            hbcSize = data.count
          }
        }

        SplitBundleLoader.loadEntryBundle(entryPath, inHost: host)
        let elapsed = (CFAbsoluteTimeGetCurrent() - entryLoadStart) * 1000
        let totalFromLaunch = (CFAbsoluteTimeGetCurrent() - AppDelegate.appLaunchCFTime) * 1000
        NitroModuleBridge.logInfo("StartupTiming", "ios.main_entry.evaluated: \(String(format: "%.0f", elapsed))ms (+\(String(format: "%.0f", totalFromLaunch))ms from launch)")
        if isStartupProfileEnabled() && hbcSize > 0 {
          NitroModuleBridge.logInfo(
            "StartupProfile.hbc",
            "main.hbc: io=\(String(format: "%.1f", hbcIoMs))ms size=\(hbcSize)B (parse+exec ~= \(String(format: "%.0f", elapsed - hbcIoMs))ms)"
          )
        }
      } else {
        NitroModuleBridge.logInfo("SplitBundle", "hostDidStart: no main entry bundle found")
      }
    }
    }
#endif

    guard isNativeBackgroundThreadEnabled() else {
      NitroModuleBridge.logInfo("BackgroundThread", "hostDidStart: background thread disabled by ENABLE_NATIVE_BACKGROUND_THREAD")
      return
    }

#if DEBUG
    let bgStartAtDebug = CFAbsoluteTimeGetCurrent()
    NitroModuleBridge.logInfo("StartupTiming", "bg_runner.start: +\(String(format: "%.0f", (bgStartAtDebug - AppDelegate.appLaunchCFTime) * 1000))ms from launch (ios, debug)")
    // Standard development mode keeps the existing single-bundle path. The
    // dev-vendor path returned above after ordering background before main.
    let entryURL = backgroundBundleEntryURL()
    NitroModuleBridge.logInfo("BackgroundThread", "hostDidStart: start background runner (debug) entryURL=\(entryURL)")
    BackgroundThreadBridge.installSharedBridgeInMainRuntime(
      host,
      thenStartBackgroundRunnerWithEntryURL: entryURL
    )
#else
    // Release split-bundle: pass empty string so BackgroundRunnerReactNativeDelegate
    // uses the default two-step strategy (common.bundle first, then background.bundle).
    // Passing any non-empty path would bypass common.bundle loading.
    let bgStartAt = CFAbsoluteTimeGetCurrent()
    NitroModuleBridge.logInfo("StartupTiming", "bg_runner.start: +\(String(format: "%.0f", (bgStartAt - AppDelegate.appLaunchCFTime) * 1000))ms from launch (ios)")
    BackgroundThreadBridge.installSharedBridgeInMainRuntime(
      host,
      thenStartBackgroundRunnerWithEntryURL: ""
    )
#endif
  }
}

#if !targetEnvironment(macCatalyst)
extension AppDelegate:JPUSHRegisterDelegate {
  //MARK - JPUSHRegisterDelegate
  @available(iOS 10.0, *)
  func jpushNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                               withCompletionHandler completionHandler: ((Int) -> Void)) {
    if OneKeyIsTravelModeMaskingData() {
      completionHandler(0)
      return
    }
    let userInfo = notification.request.content.userInfo

    if (notification.request.trigger?.isKind(of: UNPushNotificationTrigger.self) == true) {
      JPUSHService.handleRemoteNotification(userInfo)
      NotificationCenter.default.post(name: NSNotification.Name(J_APNS_NOTIFICATION_ARRIVED_EVENT), object: userInfo)
      NitroModuleBridge.logInfo("App", "received remote notification")
    } else {
      NotificationCenter.default.post(name: NSNotification.Name(J_LOCAL_NOTIFICATION_ARRIVED_EVENT), object: userInfo)
      NitroModuleBridge.logInfo("App", "received local notification")
    }

    completionHandler(Int(UNNotificationPresentationOptions.badge.rawValue | UNNotificationPresentationOptions.sound.rawValue | UNNotificationPresentationOptions.alert.rawValue))
  }

  @available(iOS 10.0, *)
  func jpushNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: (() -> Void)) {
    if OneKeyIsTravelModeMaskingData() {
      completionHandler()
      return
    }

    let userInfo = response.notification.request.content.userInfo
    if (response.notification.request.trigger?.isKind(of: UNPushNotificationTrigger.self) == true) {
      JPUSHService.handleRemoteNotification(userInfo)
      NotificationCenter.default.post(name: NSNotification.Name(J_APNS_NOTIFICATION_OPENED_EVENT), object: userInfo)
      NitroModuleBridge.logInfo("App", "clicked remote notification")
    } else {
      NitroModuleBridge.logInfo("App", "clicked local notification")
      NotificationCenter.default.post(name: NSNotification.Name(J_LOCAL_NOTIFICATION_OPENED_EVENT), object: userInfo)
    }

    completionHandler()

  }

  func jpushNotificationCenter(_ center: UNUserNotificationCenter, openSettingsFor notification: UNNotification?) {

  }

  func jpushNotificationAuthorization(_ status: JPAuthorizationStatus, withInfo info: [AnyHashable : Any]?) {
    NitroModuleBridge.logInfo("App", "receive notification authorization status: \(status), info: \(String(describing: info))")
  }


  // //MARK - 自定义消息
  func networkDidReceiveMessage(_ notification: NSNotification) {
    if OneKeyIsTravelModeMaskingData() {
      return
    }
    let userInfo = notification.userInfo!
    NotificationCenter.default.post(name: NSNotification.Name(J_CUSTOM_NOTIFICATION_EVENT), object: userInfo)
  }
}
#endif
