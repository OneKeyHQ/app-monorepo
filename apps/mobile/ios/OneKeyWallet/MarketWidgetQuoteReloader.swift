import AppIntents
import Foundation
import UIKit
import WidgetKit

protocol MarketWidgetQuoteConfiguration {
  var kind: String { get }
  @available(iOS 17.0, *)
  func widgetConfigurationIntent<T: WidgetConfigurationIntent>(of type: T.Type) -> T?
}

extension WidgetInfo: MarketWidgetQuoteConfiguration {}

func installedMarketWidgets() async throws -> [WidgetInfo] {
  try await withCheckedThrowingContinuation { continuation in
    WidgetCenter.shared.getCurrentConfigurations { continuation.resume(with: $0) }
  }
}

func installedMarketWidgets(timeout: TimeInterval?) async throws -> [WidgetInfo]? {
  guard let timeout else { return try await installedMarketWidgets() }
  return try await withCheckedThrowingContinuation { continuation in
    let lock = NSLock()
    var resumed = false
    func finish(_ result: Result<[WidgetInfo]?, Error>) {
      let shouldResume = lock.withLock {
        guard !resumed else { return false }
        resumed = true
        return true
      }
      if shouldResume { continuation.resume(with: result) }
    }
    DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + timeout) {
      finish(.success(nil))
    }
    WidgetCenter.shared.getCurrentConfigurations { result in
      finish(result.map { Optional($0) })
    }
  }
}

extension MarketWidgetStore {
  @available(iOS 17.0, *)
  func installedInstancePreviews() async throws -> [MarketWidgetInstalledInstance] {
    guard configuration().configuration.map({ $0.privacyMasked != true }) == true else { return [] }
    let widgets = try await installedMarketWidgets()
    let bindings = widgets.compactMap { info -> MarketWidgetInstanceBinding? in
      let kind: MarketWidgetKind
      switch info.kind {
      case MarketWidgetKind.single.timelineKind: kind = .single
      case MarketWidgetKind.list.timelineKind: kind = .list
      default: return nil
      }
      guard let id = MarketWidgetQuoteReloader.homeInstanceID(for: info) else { return nil }
      return MarketWidgetInstanceBinding(id: id, kind: kind)
    }
    return try installedInstancePreviews(for: bindings) { kinds in
      for kind in kinds { WidgetCenter.shared.reloadTimelines(ofKind: kind.timelineKind) }
    }
  }

  @available(iOS 17.0, *)
  func unboundHomeWidgetCounts(timeout: TimeInterval? = nil) async -> [String: Int]? {
    guard configuration().configuration.map({ $0.privacyMasked != true }) == true else { return nil }
    do {
      guard let widgets = try await installedMarketWidgets(timeout: timeout) else { return nil }
      guard configuration().configuration.map({ $0.privacyMasked != true }) == true else { return nil }
      return MarketWidgetQuoteReloader.unboundHomeWidgetCounts(configurations: widgets)
    } catch {
      MarketWidgetDiagnostics.event("editor.unbound_count_failed", error: error)
      return nil
    }
  }

  @available(iOS 17.0, *)
  func reconcileInstalledInstances() async throws {
    let snapshot = try storedInstanceSettings()
    guard !snapshot.isEmpty else { return }
    let widgets = try await installedMarketWidgets()
    var installed = Set<String>()
    for widget in widgets where widget.kind == MarketWidgetKind.list.timelineKind || widget.kind == MarketWidgetKind.single.timelineKind {
      // An unreadable intent makes this snapshot unsuitable for deleting user settings.
      guard let state = MarketWidgetQuoteReloader.homeIntentState(for: widget) else { return }
      if let id = state { installed.insert(id.uuidString.lowercased()) }
    }
    try reconcileInstanceSettings(snapshot: snapshot, installed: installed)
  }
}

@MainActor
final class MarketWidgetQuoteReloader {
  static let shared = MarketWidgetQuoteReloader(reload: reloadInstalledWidgets)

  private nonisolated static func reloadInstalledWidgets(_ assetIDs: Set<String>) async throws {
    let configurations = try await installedMarketWidgets()
    let kinds = affectedKinds(for: assetIDs, configurations: configurations, store: MarketWidgetStore())
    for kind in kinds { WidgetCenter.shared.reloadTimelines(ofKind: kind) }
    MarketWidgetDiagnostics.event("quote.reload_batch", ["assetCount": assetIDs.count,
      "installedCount": configurations.count, "kinds": kinds.sorted().joined(separator: ",")])
  }

  private var pending: Set<String> = []
  private var retry: Set<String> = []
  private var delay: Task<Void, Never>?
  private var delivering = false
  private var backgroundTask = UIBackgroundTaskIdentifier.invalid
  private let reload: (Set<String>) async throws -> Void

  init(reload: @escaping (Set<String>) async throws -> Void) { self.reload = reload }

  func enqueue(_ assetID: String, inBackground: Bool = false) {
    pending.insert(assetID)
    if inBackground { flushForBackground() } else { schedule() }
  }

  private func schedule() {
    guard delay == nil, !delivering, !pending.isEmpty || !retry.isEmpty else { return }
    delay = Task {
      do { try await Task.sleep(nanoseconds: 2_000_000_000) } catch { return }
      delay = nil
      deliver()
    }
  }

  func flushForBackground() {
    guard delivering || !pending.isEmpty || !retry.isEmpty else { return }
    delay?.cancel()
    delay = nil
    if backgroundTask == .invalid {
      backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "MarketWidgetQuoteReload") {
        self.endBackgroundTask()
      }
    }
    deliver()
  }

  private func endBackgroundTask() {
    guard backgroundTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(backgroundTask)
    backgroundTask = .invalid
  }

  private func deliver() {
    guard !delivering else { return }
    delivering = true
    let fresh = pending
    let batch = fresh.union(retry)
    pending.removeAll()
    retry.removeAll()
    Task {
      do {
        try await reload(batch)
      } catch {
        MarketWidgetDiagnostics.event("quote.configurations_failed", error: error)
        retry = fresh
      }
      delivering = false
      if backgroundTask != .invalid && (!pending.isEmpty || !retry.isEmpty) {
        deliver()
      } else {
        endBackgroundTask()
        schedule()
      }
    }
  }

  nonisolated static func assetsForForegroundRefresh<C: MarketWidgetQuoteConfiguration>(configurations: [C],
    store: MarketWidgetStore) -> [MarketWidgetAsset] {
    configurations.flatMap { info in
      let assets = selectedAssets(for: info, store: store)
      if info.kind.hasPrefix("OneKeyMarketLockScreen"), !assets.isEmpty {
        do { try store.rememberLockScreenAssets(assets) }
        catch { MarketWidgetDiagnostics.event("quote.lock_screen_registration_failed", error: error) }
      }
      return assets
    }
  }

  nonisolated static func selectedAssets<C: MarketWidgetQuoteConfiguration>(for info: C,
    store: MarketWidgetStore) -> [MarketWidgetAsset] {
    guard store.configuration().configuration.map({ $0.privacyMasked != true }) == true else { return [] }
    switch info.kind {
    case MarketWidgetKind.single.timelineKind, MarketWidgetKind.list.timelineKind:
      var instanceID: UUID?
      if #available(iOS 17.0, *) {
        instanceID = homeInstanceID(for: info)
      }
      let kind: MarketWidgetKind = info.kind == MarketWidgetKind.single.timelineKind ? .single : .list
      return store.selection(kind: kind, instanceID: instanceID).assets
    case "OneKeyMarketLockScreenWatchlist":
      guard #available(iOS 17.0, *) else { return [] }
      return info.widgetConfigurationIntent(of: MarketLockScreenListIntent.self)?.assets ?? []
    case "OneKeyMarketLockScreenCompact", "OneKeyMarketLockScreenPrice", "OneKeyMarketLockScreenChart":
      guard #available(iOS 17.0, *),
            let coin = info.widgetConfigurationIntent(of: MarketLockScreenSpotIntent.self)?.coin else { return [] }
      return [coin.asset]
    default:
      return []
    }
  }

  // Returns nil if the intent could not be read; returns .some(nil) for an unbound default widget.
  @available(iOS 17.0, *)
  nonisolated static func homeIntentState<C: MarketWidgetQuoteConfiguration>(for info: C) -> UUID?? {
    switch info.kind {
    case MarketWidgetKind.single.timelineKind:
      guard let intent = info.widgetConfigurationIntent(of: MarketSingleInstanceIntent.self) else { return nil }
      return .some(intent.instanceID)
    case MarketWidgetKind.list.timelineKind:
      guard let intent = info.widgetConfigurationIntent(of: MarketWatchlistInstanceIntent.self) else { return nil }
      return .some(intent.instanceID)
    default:
      return nil
    }
  }

  @available(iOS 17.0, *)
  nonisolated static func homeInstanceID<C: MarketWidgetQuoteConfiguration>(for info: C) -> UUID? {
    homeIntentState(for: info) ?? nil
  }

  @available(iOS 17.0, *)
  nonisolated static func unboundHomeWidgetCounts<C: MarketWidgetQuoteConfiguration>(
    configurations: [C]
  ) -> [String: Int] {
    var counts: [String: Int] = [:]
    for info in configurations {
      let kind: MarketWidgetKind
      switch info.kind {
      case MarketWidgetKind.single.timelineKind: kind = .single
      case MarketWidgetKind.list.timelineKind: kind = .list
      default: continue
      }
      guard homeInstanceID(for: info) == nil else { continue }
      counts[kind.rawValue, default: 0] += 1
    }
    return counts
  }

  nonisolated static func affectedKinds<C: MarketWidgetQuoteConfiguration>(for assetIDs: Set<String>,
    configurations: [C], store: MarketWidgetStore) -> Set<String> {
    guard let configuration = store.configuration().configuration, configuration.privacyMasked != true else { return [] }
    var kinds = Set<String>()
    for info in configurations where !kinds.contains(info.kind) {
      if selectedAssets(for: info, store: store).contains(where: { assetIDs.contains($0.id) }) { kinds.insert(info.kind) }
    }
    return kinds
  }
}
