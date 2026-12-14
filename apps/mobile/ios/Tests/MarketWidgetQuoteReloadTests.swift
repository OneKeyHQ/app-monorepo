import AppIntents
import Foundation

@available(iOS 17.0, *)
private struct InstalledWidget: MarketWidgetQuoteConfiguration {
  let kind: String
  let intent: (any WidgetConfigurationIntent)?

  func widgetConfigurationIntent<T: WidgetConfigurationIntent>(of type: T.Type) -> T? { intent as? T }
}

@main
struct MarketWidgetQuoteReloadTests {
  @available(iOS 17.0, *)
  static func testInstalledSelections() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let btc = MarketWidgetAsset.defaults[0]
    let eth = MarketWidgetAsset.defaults[1]
    let sol = MarketWidgetAsset.defaults[2]
    let otherBTC = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--1",
      contractAddress: "0xbtc", isNative: false, symbol: "BTC", name: "Other BTC")
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)

    func homeList(_ assets: [MarketWidgetAsset]) throws -> InstalledWidget {
      let options = MarketWidgetConfigurationOptions.suggestedEntities(
        for: .list, installedKinds: [MarketWidgetKind.list.timelineKind, MarketWidgetKind.list.timelineKind])
      precondition(options.count == 2 && options.first?.id == MarketWidgetConfigurationEntity.defaultID,
        "Multiple same-kind widgets offer default and new configuration options")
      let intent = MarketWatchlistInstanceIntent()
      intent.configuration = options.last
      guard let id = intent.instanceID else { preconditionFailure("A new configuration must resolve to a UUID") }
      let binding = MarketWidgetInstanceBinding(id: id, kind: .list)
      try store.bindInstance(binding)
      let profile = MarketWidgetProfile(id: binding.id.uuidString, kind: .list, name: "List", source: .hot, assets: assets)
      _ = try store.saveSettings(json: String(decoding: JSONEncoder().encode(profile), as: UTF8.self), instance: binding)
      return InstalledWidget(kind: binding.kind.timelineKind, intent: intent)
    }
    func spot(_ kind: String, _ asset: MarketWidgetAsset) -> InstalledWidget {
      let intent = MarketLockScreenSpotIntent()
      intent.coin = MarketLockScreenAssetEntity(asset: asset)
      return InstalledWidget(kind: kind, intent: intent)
    }

    let first = try homeList([eth, sol, eth])
    let second = try homeList([btc, btc, btc])
    let lockList = MarketLockScreenListIntent()
    lockList.first = nil
    lockList.second = MarketLockScreenAssetEntity(asset: eth)
    lockList.third = nil
    let watchlist = "OneKeyMarketLockScreenWatchlist"
    let chart = "OneKeyMarketLockScreenChart"
    let price = "OneKeyMarketLockScreenPrice"
    let compact = "OneKeyMarketLockScreenCompact"
    let widgets = [first, second, InstalledWidget(kind: watchlist, intent: lockList),
      spot(chart, btc), spot(price, sol), spot(compact, otherBTC)]
    let selected = Set(widgets.flatMap { MarketWidgetQuoteReloader.selectedAssets(for: $0, store: store) }.map(\.id))
    precondition(selected == Set([btc, eth, sol, otherBTC].map(\.id)),
      "Foreground refresh includes every installed size, instance and Lock Screen selection")
    func kinds(_ assets: [MarketWidgetAsset], _ installed: [InstalledWidget]) -> Set<String> {
      MarketWidgetQuoteReloader.affectedKinds(for: Set(assets.map(\.id)), configurations: installed, store: store)
    }
    precondition(kinds([btc], widgets) == [second.kind, chart], "Match the second list and the exact lock-screen coin")
    precondition(kinds([btc], [first]) == [], "An uninstalled list with persisted settings must not request a refresh")
    precondition(kinds([eth], widgets) == [first.kind, watchlist], "Match a non-first lock-screen slot")
    precondition(kinds([btc, eth, sol], widgets) == [first.kind, watchlist, chart, price], "Deduplicate overlapping kinds")
    precondition(kinds([otherBTC], widgets) == [compact], "Same symbol with a different asset identity")
    let legacy = InstalledWidget(kind: MarketWidgetKind.single.timelineKind, intent: nil)
    precondition(kinds([btc], [legacy]) == [legacy.kind] && kinds([sol], [legacy]).isEmpty, "Legacy default single selection")
    let singleOptions = MarketWidgetConfigurationOptions.suggestedEntities(
      for: .single, installedKinds: [MarketWidgetKind.single.timelineKind, MarketWidgetKind.list.timelineKind])
    precondition(singleOptions.map(\.id) == [MarketWidgetConfigurationEntity.defaultID],
      "A single widget of a kind must not offer a new configuration option")
    let multiSingleOptions = MarketWidgetConfigurationOptions.suggestedEntities(
      for: .single, installedKinds: [MarketWidgetKind.single.timelineKind, MarketWidgetKind.single.timelineKind])
    precondition(multiSingleOptions.count == 2 && UUID(uuidString: multiSingleOptions[1].id) != nil,
      "Multiple widgets of the same kind offer a new configuration option")
    let unboundSingle = InstalledWidget(kind: MarketWidgetKind.single.timelineKind, intent: MarketSingleInstanceIntent())
    let unboundList = InstalledWidget(kind: MarketWidgetKind.list.timelineKind, intent: MarketWatchlistInstanceIntent())
    precondition(
      MarketWidgetQuoteReloader.unboundHomeWidgetCounts(configurations: [unboundSingle, first, second, spot(chart, btc)])
        == ["single": 1],
      "A single unbound home widget counts as one and ignores bound and lock screen widgets"
    )
    precondition(
      MarketWidgetQuoteReloader.unboundHomeWidgetCounts(configurations: [unboundSingle, legacy, unboundList, first, second])
        == ["single": 2, "list": 1],
      "Count unbound and legacy default widgets per kind independently"
    )
    if let firstID = MarketWidgetQuoteReloader.homeInstanceID(for: first)?.uuidString {
      let resolved = MarketWidgetConfigurationEntity.existing(id: firstID, kind: .list, store: store)
      precondition(resolved.id == firstID && String(localized: resolved.title) == "#1",
        "Bound configuration entity resolves its assigned instance number")
      let crossKindResolved = MarketWidgetConfigurationEntity.existing(id: firstID, kind: .single, store: store)
      precondition(crossKindResolved.id == firstID && String(localized: crossKindResolved.title) == "#1",
        "Default query lookup still resolves a list instance number by UUID")
    } else {
      preconditionFailure("Expected bound list widget to have an instance ID")
    }
    // The removed widget is the sole owner of this token's cached quote.
    let removed = MarketWidgetInstanceBinding(id: UUID(), kind: .list)
    try store.bindInstance(removed)
    let profile = MarketWidgetProfile(id: removed.id.uuidString, kind: .list, name: "Removed", source: .hot,
      assets: [otherBTC, eth, sol])
    let payload = String(decoding: try JSONEncoder().encode(profile), as: UTF8.self)
    _ = try store.saveSettings(json: payload, draftAssets: [otherBTC], instance: removed)
    let now = Date()
    try store.saveQuote(MarketWidgetQuote(asset: otherBTC, price: "123", change24h: nil, fetchedAt: now))
    let snapshot = try store.storedInstanceSettings()
    let installed = Set(snapshot.map(\.id)).subtracting([removed.id.uuidString.lowercased()])
    try store.reconcileInstanceSettings(snapshot: snapshot, installed: installed, now: now)
    precondition(store.quote(for: otherBTC) != nil, "One missing observation must preserve the quote")
    let marked = try store.storedInstanceSettings()
    try store.bindInstance(removed)
    let later = now.addingTimeInterval(86_401)
    try store.reconcileInstanceSettings(snapshot: marked, installed: installed, now: later)
    precondition(store.quote(for: otherBTC) != nil, "Rebinding while the lookup was in flight must preserve settings")
    try store.reconcileInstanceSettings(snapshot: store.storedInstanceSettings(), installed: installed, now: now)
    try store.reconcileInstanceSettings(snapshot: store.storedInstanceSettings(), installed: installed, now: later)
    let remaining = try store.storedInstanceSettings()
    precondition(Set(remaining.map(\.id)) == installed && store.quote(for: otherBTC) == nil,
      "Prune only removed configurations and exclusively owned cached quotes")
    try store.rememberLockScreenAssets([otherBTC])
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
    precondition(kinds([btc, eth, sol, otherBTC], widgets).isEmpty, "A masked widget displays no quote")
    if let firstID = MarketWidgetQuoteReloader.homeInstanceID(for: first)?.uuidString {
      let maskedEntity = MarketWidgetConfigurationEntity.existing(id: firstID, kind: .list, store: store)
      precondition(maskedEntity.id == firstID && String(localized: maskedEntity.title) != "#1",
        "Travel Mode must not expose persisted instance numbers during entity resolution")
    }
    let maskedOptions = await MarketWidgetConfigurationOptions.suggestedEntities(for: .list, store: store)
    precondition(maskedOptions.map(\.id) == [MarketWidgetConfigurationEntity.defaultID],
      "Travel Mode must not offer creating new widget configurations")
    let masked = MarketWidgetQuoteReloader.assetsForForegroundRefresh(configurations: widgets, store: store)
    precondition(masked.isEmpty && !store.permitsRequests(for: otherBTC),
      "Foreground preparation cannot restore Lock Screen permissions while privacy is masked")
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":false}"#)
    precondition(!store.permitsRequests(for: otherBTC), "Unmasking alone does not restore a Lock Screen permission")
    let registry = directory.appendingPathComponent("lock-screen-assets-v1.json")
    try FileManager.default.createDirectory(at: registry, withIntermediateDirectories: true)
    let failedRegistration = MarketWidgetQuoteReloader.assetsForForegroundRefresh(configurations: Array(widgets.reversed()), store: store)
    precondition(Set(failedRegistration.map(\.id)) == selected,
      "A failed Lock Screen registry write must not discard the foreground batch")
    precondition(store.permitsRequests(for: btc) && !store.permitsRequests(for: otherBTC),
      "Home permissions survive while an unregistered Lock Screen asset stays blocked")
    let homeQuote = MarketWidgetQuote(asset: btc, price: "123", change24h: "2.5", fetchedAt: Date())
    try store.saveQuote(homeQuote)
    let service = MarketWidgetService(store: store)
    let refreshed = try await service.price(for: btc, locale: "en-US", maximumCacheAge: 15)
    precondition(refreshed.price == homeQuote.price, "The Home quote cache remains usable after a registry write failure")
    do {
      _ = try await service.price(for: otherBTC, locale: "en-US", maximumCacheAge: 15)
      preconditionFailure("An unsuccessful permission write must not authorize a request")
    } catch MarketWidgetError.invalidConfiguration {}
    try FileManager.default.removeItem(at: registry)
    let foreground = MarketWidgetQuoteReloader.assetsForForegroundRefresh(configurations: widgets, store: store)
    precondition(Set(foreground.map(\.id)) == selected && store.permitsRequests(for: otherBTC),
      "Installed Lock Screen intents restore their evicted permissions before foreground prices are fetched")
  }

  @MainActor
  static func main() async throws {
    if #available(iOS 17.0, *) { try await testInstalledSelections() }
    let (batches, observed) = AsyncStream<Set<String>>.makeStream()
    let reloader = MarketWidgetQuoteReloader { batch in
      observed.yield(batch)
      if batch.contains("asset:btc") { throw MarketWidgetError.storageUnavailable }
    }
    var iterator = batches.makeAsyncIterator()
    reloader.enqueue("asset:btc")
    reloader.enqueue("asset:eth")
    reloader.enqueue("asset:btc")
    let first = await iterator.next()
    precondition(first == ["asset:btc", "asset:eth"], "Merge repeated and mixed quotes")
    reloader.enqueue("asset:sol")
    let second = await iterator.next()
    precondition(second == ["asset:btc", "asset:eth", "asset:sol"], "Merge fresh quotes into the retry")
    let third = await iterator.next()
    precondition(third == ["asset:sol"], "Only fresh observations retry after the second failure")
    reloader.enqueue("asset:eth")
    let fourth = await iterator.next()
    precondition(fourth == ["asset:eth"], "A successful retry leaves the next batch clean")
    let started = Date()
    reloader.enqueue("asset:sol")
    reloader.flushForBackground()
    let flushed = await iterator.next()
    precondition(flushed == ["asset:sol"] && Date().timeIntervalSince(started) < 2,
      "Backgrounding submits the pending quote without waiting for the batch window")
    if #available(iOS 17.0, *) {
      let refreshDir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      defer { try? FileManager.default.removeItem(at: refreshDir) }
      let refreshStore = MarketWidgetStore(directory: refreshDir)
      try refreshStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
      let btc = MarketWidgetAsset.defaults[0]
      let now = Date()
      try refreshStore.saveQuote(MarketWidgetQuote(asset: btc, price: "65000", change24h: "1.2", fetchedAt: now))
      let appSyncPayload: [String: Any] = [
        "currency": "usd",
        "quote": [
          "asset": ["kind": "asset", "assetId": "btc", "symbol": "BTC", "name": "Bitcoin"],
          "price": "64000",
          "change24h": "0.5",
          "fetchedAt": now.timeIntervalSince1970 * 1000,
          "chartMode": "simple",
        ],
      ]
      let syncJSON = String(decoding: try JSONSerialization.data(withJSONObject: appSyncPayload), as: UTF8.self)
      _ = try refreshStore.syncQuote(json: syncJSON)
      precondition(refreshStore.quoteSnapshot(for: btc, fallback: nil, mode: .simple, at: now).appQuote != nil,
        "App quote override is stored before manual refresh")
      precondition(MarketWidgetRefreshIntent.performRefresh(kindRawValue: "single", store: refreshStore),
        "Manual refresh succeeds when privacy mask is off")
      let afterRefresh = refreshStore.quoteSnapshot(for: btc, fallback: nil, mode: .simple, at: now)
      precondition(afterRefresh.appQuote == nil && afterRefresh.detail?.price == "65000",
        "Manual refresh clears stale App quote overrides while preserving detail cache fallback")
      try refreshStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
      precondition(!MarketWidgetRefreshIntent.performRefresh(kindRawValue: "single", store: refreshStore),
        "Manual refresh is suppressed under Travel Mode")
    }
    print("PASS: targeted quote selection and consecutive quote batches")
  }
}
