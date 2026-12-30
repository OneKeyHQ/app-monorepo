import Foundation

// Run with swiftc alongside SharedMarketWidget sources and OneKeyMarketWidget/MarketWidgetProvider.swift.
@main
struct MarketWidgetDataTests {
  static var checks = 0
  static func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    checks += 1
    precondition(condition(), message)
  }

  static func rejects(_ message: String, _ action: () throws -> Void) {
    do { try action(); preconditionFailure(message) } catch { checks += 1 }
  }

  static func json(_ value: String) -> Data { Data(value.utf8) }

  private static func testQuotePermissionReads() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    for _ in 0..<3 { try store.bindInstance(MarketWidgetInstanceBinding(id: UUID(), kind: .list)) }
    var reads: [String: Int] = [:]
    let reader = MarketWidgetStore(directory: directory) { url in
      reads[url.lastPathComponent, default: 0] += 1
      return try Data(contentsOf: url)
    }
    let asset = MarketWidgetAsset.defaults[2]
    expect(reader.permitsRequests(for: asset), "Unedited list widgets permit their default coins")
    expect(reads["trending-v1.json"] == 1 && reads["configuration-v1.json"] == 1,
      "All widget permissions must share one catalog and watchlist read")
    let ranked = MarketWidgetAsset(kind: .asset, assetId: "ranked", chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "RANK", name: "Ranked")
    try store.saveTrending(MarketWidgetCatalog(assets: [ranked], fetchedAt: Date()))
    expect(reader.permitsRequests(for: ranked), "The next permission check must observe the new catalog")
    try store.saveTrending(MarketWidgetCatalog(assets: [MarketWidgetAsset.defaults[0]], fetchedAt: Date()))
    expect(!reader.permitsRequests(for: ranked), "The next permission check must observe the replaced catalog")
    expect(reader.permitsRequests(for: asset), "The default list does not depend on the hot ranking")
  }

  // OK-68184: an unedited list showed the top three of the hot search ranking.
  private static func testUneditedListUsesDefaultCoins() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let ranking = (0..<5).map { index in
      MarketWidgetAsset(kind: .asset, assetId: "meme-\(index)", chainId: nil,
        contractAddress: nil, isNative: nil, symbol: "MEME\(index)", name: "Trending")
    }
    try store.saveTrending(MarketWidgetCatalog(assets: ranking, fetchedAt: Date()))
    let defaults = MarketWidgetAsset.defaults.map(\.id)
    let binding = MarketWidgetInstanceBinding(id: UUID(), kind: .list)
    try store.bindInstance(binding)
    expect(store.selection(kind: .list).assets.map(\.id) == defaults
      && store.selection(kind: .list, instanceID: binding.id).assets.map(\.id) == defaults,
      "New and already-installed unedited lists show BTC, ETH and SOL instead of the hot ranking")
    expect(store.selection(kind: .single).assets.map(\.id) == [defaults[0]], "The single-coin default is unchanged")
    for instance in [nil, binding] {
      let editor = try store.editorState(instance: instance)
      expect(editor.settings.first { $0.kind == .list }?.assets?.map(\.id) == defaults,
        "The editor prefills an unedited list with the default coins")
      expect(editor.hot.map(\.id) == ranking.map(\.id), "The hot ranking still feeds the coin picker")
    }
    let draftJSON = try JSONSerialization.data(withJSONObject: [
      "assets": try JSONSerialization.jsonObject(with: JSONEncoder().encode(MarketWidgetAsset.defaults)),
      "visibleAssets": []
    ])
    let draft = try store.editorDraft(json: String(decoding: draftJSON, as: UTF8.self), previous: [], instance: binding)
    let kept = try store.saveSettings(json: settingsJSON(kind: .list, assets: MarketWidgetAsset.defaults),
      draftAssets: draft, instance: binding)
    expect(kept.assets?.map(\.id) == defaults, "The prefilled defaults can be saved while absent from the ranking")
    let picked = [ranking[0], MarketWidgetAsset.defaults[1], ranking[1]]
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: picked), instance: binding)
    expect(store.selection(kind: .list, instanceID: binding.id).assets.map(\.id) == picked.map(\.id),
      "A manual selection replaces the default coins")
    let watchlist = MarketWidgetConfiguration(schemaVersion: 1, assets: Array(ranking.prefix(2)), greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(watchlist), as: UTF8.self))
    _ = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist))
    expect(store.selection(kind: .list).assets.map(\.id) == ranking.prefix(2).map(\.id),
      "An unpinned watchlist list keeps following the watchlist")
  }

  private static func testLockScreenPermissionDuringMasking() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let asset = MarketWidgetAsset(kind: .asset, assetId: "lock-only", chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "LOCK", name: "Lock only")
    let configuration = directory.appendingPathComponent("configuration-v1.json")
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    try store.rememberLockScreenAssets([asset])
    expect(store.permitsRequests(for: asset), "An unmasked Lock Screen selection permits a quote")
    let reader = MarketWidgetStore(directory: directory) { url in
      if url.lastPathComponent == "trending-v1.json" {
        // Pause the writer after it publishes the mask, before it removes the Lock Screen file.
        try json(#"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
          .write(to: configuration, options: .atomic)
      }
      return try Data(contentsOf: url)
    }
    expect(!reader.permitsRequests(for: asset), "A newly masked selection cannot authorize a quote")
  }

  private static func testIndependentListSettings() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let a = MarketWidgetInstanceBinding(id: UUID(), kind: .list)
    let b = MarketWidgetInstanceBinding(id: UUID(), kind: .list)
    let original = MarketWidgetAsset.defaults
    let first = Array(original.reversed())
    let second = [original[1], original[2], original[0]]
    rejects("A link alone cannot create an editable configuration") {
      _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: first), instance: a)
    }
    let missing = try store.editorState(instance: a)
    expect(missing.settings.isEmpty, "An unknown instance cannot open shared settings")
    let legacy = MarketWidgetProfile(id: a.id.uuidString.lowercased(), kind: .list, name: "Legacy list", source: .hot)
    try JSONEncoder().encode([legacy]).write(to: directory.appendingPathComponent("desktop-instances-v1.json"))
    var numberReloads = [Set<MarketWidgetKind>]()
    let beforeEdits = try store.installedInstancePreviews(for: [a, b]) { numberReloads.append($0) }
    _ = try store.installedInstancePreviews(for: [a, b]) { numberReloads.append($0) }
    expect(numberReloads == [[.list]], "Request one reload per kind with new numbers, only when numbering changes")
    expect(beforeEdits.map(\.instanceNumber) == [1, 2] && beforeEdits.map(\.symbols) == [original, original].map { $0.map(\.displaySymbol) },
      "Upgraded and new widgets with identical assets receive distinct numbers")
    let wrongKind = try store.editorState(instance: MarketWidgetInstanceBinding(id: a.id, kind: .single))
    expect(wrongKind.settings.isEmpty, "A mismatched kind cannot open shared settings")
    try store.bindInstance(b)
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: [original[0], original[0], original[0]]))
    expect(store.permitsRequests(for: original[2]), "A bound Hot Coins list permits its fallback quote")
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: original))
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: first), instance: a)
    expect(store.selection(kind: .list, instanceID: b.id).assets == original, "Editing A leaves B at its initial selection")
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: second), instance: b)
    let reopened = MarketWidgetStore(directory: directory)
    try reopened.bindInstance(a)
    for (binding, assets, number) in [(a, first, 1), (b, second, 2)] {
      let editor = try reopened.editorState(instance: binding)
      expect(editor.settings.count == 1 && editor.settings.first?.assets == assets, "Each editor reopens its own saved order")
      let entry = MarketWidgetEntry.snapshot(isWatchlist: true, instanceID: binding.id, store: reopened)
      expect(entry.rows.map(\.asset) == assets, "Each widget renders its own saved order")
      expect(entry.instanceNumber == number, "The widget uses the same number as its App row after an edit")
      let query = URLComponents(url: entry.editorURL!, resolvingAgainstBaseURL: false)?.queryItems
      expect(query?.contains(URLQueryItem(name: "profileId", value: binding.id.uuidString.lowercased())) == true,
        "The gear opens the editor for the same configuration as the timeline")
    }
    expect(reopened.selection(kind: .list).assets == original, "Independent edits preserve the existing list default")
    let newlyInstalled = MarketWidgetInstanceBinding(id: UUID(), kind: .list)
    let installed = try reopened.installedInstancePreviews(for: [a, newlyInstalled, a])
    expect(installed.map(\.id) == [a, newlyInstalled].map { $0.id.uuidString.lowercased() },
      "The settings list uses installed bindings, omits removed widgets, and deduplicates repeated bindings")
    expect(installed.map(\.symbols) == [first, original].map { $0.map(\.displaySymbol) },
      "The settings list shows each installed widget's own assets")
    expect(installed.map(\.instanceNumber) == [1, 3], "Reading installed widgets preserves assigned numbers")
    let newEditor = try reopened.editorState(instance: newlyInstalled)
    expect(newEditor.settings.first?.id == newlyInstalled.id.uuidString.lowercased(),
      "An installed widget is editable in the App before its first timeline runs")
    rejects("A list editor cannot overwrite a single-coin configuration") {
      _ = try reopened.saveSettings(json: settingsJSON(asset: original[0]), instance: a)
    }
  }

  private static func testDesktopStockSearchCandidates() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let stocks = try MarketWidgetService.decodeStockSearch(json(#"{"code":0,"data":{"items":[{"stockId":"QQQ","symbol":"QQQ","name":"Invesco QQQ Trust","currency":"USD"},{"stockId":"AAPL","symbol":"AAPL","name":"Apple","currency":"USD"}]}}"#))
    rejects("A stock identity from JS alone cannot be selected") {
      _ = try store.saveSettings(json: settingsJSON(asset: stocks[0], assets: [stocks[0]]))
    }
    let unrelated = MarketWidgetAsset(kind: .asset, assetId: "unselected", chainId: nil, contractAddress: nil,
      isNative: nil, symbol: "UNSELECTED", name: "Unselected", logoURL: nil)
    try store.cacheLockScreenCandidates(stocks + [unrelated])
    let snapshot = try store.editorState()
    expect(snapshot.searchAssets?.map(\.stockId) == stocks.map(\.stockId), "Desktop stock search exposes native stock candidates only")
    expect(snapshot.watchlist.isEmpty, "Searching stocks does not add them to the watchlist")
    expect(!store.permitsRequests(for: stocks[0]), "Search metadata alone cannot authorize quote requests")
    _ = try store.saveSettings(json: settingsJSON(asset: stocks[0], assets: [stocks[0]]))
    let mixed = [MarketWidgetAsset.defaults[0], stocks[1], stocks[0]]
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: mixed))
    let reopened = MarketWidgetStore(directory: directory)
    expect(reopened.selection(kind: .single).assets.first?.stockId == "QQQ", "Selected QQQ survives reopening")
    expect(reopened.selection(kind: .list).assets.map(\.id) == mixed.map(\.id), "Token and searched stocks keep their slot order")
    for start in stride(from: 0, to: 200, by: 100) {
      try store.cacheLockScreenCandidates((start..<(start + 100)).map { index in
        MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
          isNative: nil, symbol: "STOCK\(index)", name: "Stock \(index)", logoURL: nil, stockId: "STOCK\(index)")
      })
    }
    try store.cacheLockScreenCandidates(stocks)
    let populated = try store.editorState()
    expect(populated.searchAssets?.contains { $0.stockId == "QQQ" } == true,
      "An unchanged search result remains selectable beyond the first hundred cached candidates")
    rejects("A non-stock catalog candidate cannot bypass desktop selection validation") {
      _ = try store.saveSettings(json: settingsJSON(asset: unrelated, assets: [unrelated]))
    }
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
    let hidden = try store.editorState()
    expect(hidden.privacyMasked && hidden.searchAssets == nil, "Privacy masking hides all search candidates")
    rejects("Cached stock candidates cannot bypass privacy masking") {
      _ = try store.saveSettings(json: settingsJSON(asset: stocks[0], assets: [stocks[0]]))
    }
  }

  private static func testEditorDraftSurvivesCandidateEviction() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    func stock(_ id: String) -> MarketWidgetAsset {
      MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
        isNative: nil, symbol: id, name: "Stock \(id)", logoURL: nil, stockId: id)
    }
    func encode(_ assets: [MarketWidgetAsset], visible: [MarketWidgetAsset] = []) throws -> String {
      struct Input: Encodable { let assets: [MarketWidgetAsset]; let visibleAssets: [MarketWidgetAsset] }
      return String(decoding: try JSONEncoder().encode(Input(assets: assets, visibleAssets: visible)), as: UTF8.self)
    }
    let qqq = stock("QQQ"), apple = stock("AAPL"), bitcoin = MarketWidgetAsset.defaults[0]
    try store.cacheLockScreenCandidates([qqq])
    let draft = try store.editorDraft(json: encode([qqq]), previous: [])
    for batch in 0..<4 { try store.cacheLockScreenCandidates((0..<100).map { stock("S\(batch)X\($0)") }) }
    expect(tryValue { try store.editorState() }?.searchAssets?.contains { $0.id == qqq.id } == false,
      "The bounded candidate cache can evict an unsaved selected stock")
    var search = MarketWidgetEditorSearch()
    let initial = search.begin(query: "QQ")
    try search.publish([qqq], for: initial, masked: false)
    let retry = search.begin(query: "QQ")
    try search.publish([apple], for: retry, masked: false)
    let firstTap = try store.editorDraft(json: encode([qqq]), previous: [], searchCandidates: search.selectable)
    expect(firstTap.map(\.id) == [qqq.id] && !store.permitsRequests(for: qqq),
      "A tap on the previous visible result succeeds after a retry replaces the result snapshot")
    _ = search.begin(query: "AAPL")
    rejects("An old response cannot restore candidates after the query changes") {
      try search.publish([qqq], for: retry, masked: false)
    }
    expect(search.selectable.isEmpty, "Changing the query clears both retained search snapshots")
    rejects("Closing an editor discards its unsaved trust grant") {
      _ = try store.editorDraft(json: encode([qqq]), previous: [])
    }
    try store.cacheLockScreenCandidates([apple])
    let canceled = try store.editorDraft(json: encode([apple], visible: [qqq]), previous: draft)
    for batch in 4..<8 { try store.cacheLockScreenCandidates((0..<100).map { stock("S\(batch)X\($0)") }) }
    expect(canceled.map(\.id) == [qqq.id, apple.id], "A pending replacement retains the visible selection until JS accepts it")
    _ = try store.saveSettings(json: settingsJSON(kind: .single, asset: qqq, assets: [qqq]), draftAssets: canceled)
    expect(store.selection(kind: .single).assets.first?.id == qqq.id,
      "Canceling a replacement after candidate eviction leaves the visible selection saveable")
    expect(!store.permitsRequests(for: apple), "An abandoned proposal never grants quote permission")
    let next = try store.editorDraft(json: encode([bitcoin], visible: [qqq, stock("FORGED")]), previous: canceled)
    expect(next.map(\.id) == [qqq.id, bitcoin.id], "The next proposal drops abandoned pins and ignores unknown visible identities")
    rejects("An abandoned proposal loses its draft trust after the next selection") {
      _ = try store.editorDraft(json: encode([apple]), previous: next)
    }
    let slots = try store.editorDraft(json: encode([qqq, apple, bitcoin]), previous: canceled)
    expect(slots.map(\.id) == [qqq, apple, bitcoin].map(\.id), "Selected draft assets survive later searches in slot order")
    expect(!store.permitsRequests(for: apple),
      "Draft retention does not authorize price or chart requests for the unsaved replacement")
    rejects("An unknown JS stock cannot enter a trusted draft") {
      _ = try store.editorDraft(json: encode([stock("FORGED")]), previous: draft)
    }
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: slots), draftAssets: slots)
    expect(store.selection(kind: .list).assets.map(\.id) == slots.map(\.id),
      "Saving accepts native-trusted selections even after candidate cache eviction")
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
    rejects("An editor draft cannot bypass privacy masking") {
      _ = try store.editorDraft(json: encode([qqq]), previous: draft)
    }
  }

  private static func testDesktopStockSearchNetwork() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    MarketWidgetTestURLProtocol.configure { request in
      precondition(request.url?.path == "/utility/v1/stocks/search")
      let query = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "query" }?.value ?? ""
      return json("{\"code\":0,\"data\":{\"items\":[{\"stockId\":\"\(query)\",\"symbol\":\"\(query)\",\"name\":\"Stock\",\"currency\":\"USD\"}]}}")
    }
    let service = MarketWidgetService(store: store, session: session)
    for query in ["QQQ", "AAPL", "QQQ"] {
      let result = try await service.search(query: query, locale: "en-US", stocksOnly: true)
      expect(result.first?.stockId == query, "Desktop stock search resolves \(query)")
    }
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2, "Stock search reuses cached results and avoids token search requests")
    let discovered = try store.editorState().searchAssets?.compactMap(\.stockId) ?? []
    expect(Set(discovered) == Set(["QQQ", "AAPL"]),
      "Network results become native-validated desktop stock candidates")
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
    do {
      _ = try await service.search(query: "QQQ", locale: "en-US", stocksOnly: true)
      preconditionFailure("Masked stock searches must reject cached results")
    } catch { checks += 1 }
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2, "Masking prevents additional search requests")
  }

  private static func testIncompleteSearchCanRetry() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let service = MarketWidgetService(store: store, session: URLSession(configuration: configuration))
    func stockSearch() -> Data { json(#"{"code":0,"data":{"items":[]}}"#) }
    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path == "/utility/v1/stocks/search" { return stockSearch() }
      throw URLError(.notConnectedToInternet)
    }
    let incomplete = try await service.searchCatalog(query: "ETH", locale: "en-US")
    expect(incomplete.assets.isEmpty && !incomplete.isComplete,
      "An empty result from one provider plus a failed provider exposes a retryable partial search")
    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path == "/utility/v1/stocks/search" { return stockSearch() }
      return json(#"{"code":0,"data":[{"assetId":"eth","symbol":"ETH","name":"Ethereum"}]}"#)
    }
    let recovered = try await service.searchCatalog(query: "ETH", locale: "en-US")
    expect(recovered.isComplete && recovered.assets.first?.assetId == "eth"
      && MarketWidgetTestURLProtocol.recordedPaths.count == 2,
      "Retrying the same query after recovery requests both providers and returns the missing asset")
  }

  private static func testManualSlots() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let btc = MarketWidgetAsset.defaults[0]
    let eth = MarketWidgetAsset.defaults[1]
    let sol = MarketWidgetAsset.defaults[2]
    let pinned = [sol, btc, eth]
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: pinned))
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: eth, assets: [eth]))
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    try store.saveTrending(MarketWidgetCatalog(assets: [btc], fetchedAt: Date()))
    expect(store.selection(kind: .list).assets.map(\.id) == pinned.map(\.id),
           "Manual slots retain their exact order after watchlist removal and hot ranking changes")
    expect(store.selection(kind: .single).assets.map(\.id) == [eth.id],
           "Single and list settings stay independent even when they share a coin")
    expect(store.permitsRequests(for: sol) && store.permitsRequests(for: eth),
           "Pinned assets remain eligible for quotes after disappearing from candidate sources")
    let reloaded = MarketWidgetStore(directory: directory)
    expect(tryValue { try reloaded.editorState().settings.first { $0.kind == .list }?.assets?.map(\.id) } == pinned.map(\.id),
           "A new process reads all three ordered slots")
    _ = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist, assets: Array(pinned.reversed())))
    expect(store.selection(kind: .list).assets.map(\.id) == pinned.reversed().map(\.id),
           "Reediting pinned coins does not require their original source membership")
    rejects("A list must contain exactly three slots") {
      _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: [btc, eth]))
    }
    let unknown = MarketWidgetAsset(kind: .asset, assetId: "unknown-widget-test", chainId: nil,
      contractAddress: nil, isNative: nil, requestTokenAddress: nil, symbol: "UNKNOWN", name: "Unknown")
    rejects("Manual input cannot authorize an arbitrary asset") {
      _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: [btc, eth, unknown]))
    }
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"privacyMasked":true,"greenUp":true,"locale":"en-US"}"#)
    expect(store.selection(kind: .list).assets.isEmpty && !store.permitsRequests(for: sol),
           "Privacy masks manual selections and prevents their quote requests")
    rejects("Privacy blocks manual saves") {
      _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: pinned))
    }
  }

  private static func testDesktopAssetSearchAndFullLists() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let watchlist = (0..<25).map { index in
      MarketWidgetAsset(kind: .asset, assetId: "watch-\(index)", chainId: nil,
        contractAddress: nil, isNative: nil, symbol: "WATCH\(index)", name: "Watchlist")
    }
    let configuration = MarketWidgetConfiguration(schemaVersion: 1, assets: watchlist, greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(configuration), as: UTF8.self))
    let trending = (0..<25).map { index in
      ["assetId": "hot-\(index)", "symbol": "HOT\(index)", "name": "Trending"]
    }
    let trendingPayload = try JSONSerialization.data(withJSONObject: ["code": 0, "data": trending])
    try store.saveTrending(MarketWidgetService.decodeTrending(trendingPayload, fetchedAt: Date()))
    let editor = try store.editorState()
    expect(editor.watchlist.map(\.id) == watchlist.map(\.id), "Desktop suggestions retain the full public watchlist")
    expect(editor.hot.count == 25 && editor.hot.last?.assetId == "hot-24", "Desktop suggestions retain the full trending response")

    let sessionConfiguration = URLSessionConfiguration.ephemeral
    sessionConfiguration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path == "/utility/v2/market/search" {
        return json(#"{"code":0,"data":[{"assetId":"outside","symbol":"OUT","name":"Off-list token"},{"perpsCoin":"OUT","symbol":"OUT","name":"Perp"}]}"#)
      }
      precondition(request.url?.path == "/utility/v1/stocks/search")
      return json(#"{"code":0,"data":{"items":[{"stockId":"OUT","symbol":"OUT","name":"Outside Stock","currency":"USD"}]}}"#)
    }
    let service = MarketWidgetService(store: store, session: URLSession(configuration: sessionConfiguration))
    let results = try await service.search(query: "OUT", locale: "en-US")
    expect(results.map(\.id) == ["asset:outside", "stock:OUT"], "Desktop search returns off-list tokens and stocks and excludes perps")
    guard let asset = results.first else { preconditionFailure("Expected an off-list search result") }
    expect(!store.permitsRequests(for: asset), "A search result alone does not authorize quote requests")
    let draftJSON = try JSONSerialization.data(withJSONObject: [
      "assets": try JSONSerialization.jsonObject(with: JSONEncoder().encode([asset])),
      "visibleAssets": []
    ])
    let draft = try store.editorDraft(json: String(decoding: draftJSON, as: UTF8.self), previous: [])
    let saved = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: asset, assets: [asset]), draftAssets: draft)
    expect(saved.asset?.id == asset.id && store.permitsRequests(for: asset), "An off-list token can be pinned from the watchlist tab")
  }

  private static func settingsJSON(kind: MarketWidgetKind = .single, source: MarketWidgetSource = .hot,
                                   asset: MarketWidgetAsset? = nil, id: String? = nil, assets: [MarketWidgetAsset]? = nil) throws -> String {
    var value: [String: Any] = ["kind": kind.rawValue, "name": "Market", "source": source.rawValue]
    if let asset { value["asset"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(asset)) }
    if let id { value["id"] = id }
    if let assets { value["assets"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(assets)) }
    return String(decoding: try JSONSerialization.data(withJSONObject: value), as: UTF8.self)
  }

  private static func testStocks() throws {
    let now = Date()
    let stock = MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "NVDA", name: "NVIDIA", stockId: "NVDA")
    expect(stock.isValid && stock.id == "stock:NVDA", "A stock has its own identity namespace")
    expect(stock.detailURL?.absoluteString == "onekey-wallet://market_widget?stockId=NVDA", "Stock taps retain the underlying stock identity")
    let url = try MarketWidgetService.request(for: stock, locale: "en-US").url
    expect(url?.path == "/utility/v1/stocks/NVDA", "Stock quotes use the existing public stocks service")
    var invalid = stock
    invalid.stockId = ".."
    expect(!invalid.isValid, "A stock identifier cannot address a parent path")
    let payload: [String: Any] = ["stockId": "NVDA", "currency": "USD", "symbol": "NVDA", "name": "NVIDIA",
      "price": "205.25", "priceChange24hPercent": "-1.2", "marketStatus": ["isOpen": false],
      "priceUpdatedAt": ISO8601DateFormatter().string(from: now.addingTimeInterval(-2 * 86400)),
      "sparkline": (0..<960).map { 200 + Double($0) / 100 }]
    func response(_ fields: [String: Any]) throws -> Data {
      try JSONSerialization.data(withJSONObject: ["code": 0, "data": fields])
    }
    let quote = try MarketWidgetService.decode(response(payload), asset: stock, fetchedAt: now)
    expect(quote.price == "205.25" && quote.marketClosed == true, "A closed exchange still returns its last real quote")
    expect(quote.priceUpdatedAt != nil && quote.priceUpdatedAt! < now.addingTimeInterval(-86400),
      "The last traded price timestamp is not replaced by the fetch timestamp")
    expect(quote.stockSparkline?.count == 24 && quote.stockSparkline?.first == 200 && quote.stockSparkline?.last == 209.59,
      "Stock curves are bounded while preserving their endpoints")
    expect(quote.withFreshChart(at: now).plotPoints?.count == 24,
      "A freshly fetched weekend curve does not require eighteen hours of candles")
    var appSynced = quote
    appSynced.stockSparkline = (0..<96).map { 200 + Double($0) }
    let appSyncedPoints = appSynced.withFreshChart(at: now).plotPoints
    expect(appSyncedPoints?.count == MarketWidgetQuote.maxPlotPoints
      && appSyncedPoints?.first?.value == 200 && appSyncedPoints?.last?.value == 295,
      "An App-synced 96-sample stock curve is drawn within the cap with both ends")
    expect(quote.withFreshChart(at: now.addingTimeInterval(3601)).stockSparkline == nil,
      "A stock curve still expires when the client stops receiving updates")
    var wrong = payload
    wrong["stockId"] = "AAPL"
    rejects("A different ticker must never replace the selected stock") { _ = try MarketWidgetService.decode(response(wrong), asset: stock, fetchedAt: now) }
    wrong = payload
    wrong["currency"] = "HKD"
    rejects("A non-USD quote must not be labeled USD") { _ = try MarketWidgetService.decode(response(wrong), asset: stock, fetchedAt: now) }
    wrong = payload
    wrong["sparkline"] = [200, "bad", 201]
    let noChart = try MarketWidgetService.decode(response(wrong), asset: stock, fetchedAt: now)
    expect(noChart.stockSparkline == nil && noChart.price == "205.25", "Malformed history does not create a fabricated curve or hide a valid price")
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let assets = [MarketWidgetAsset.defaults[0], stock, MarketWidgetAsset.defaults[1]]
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(MarketWidgetConfiguration(
      schemaVersion: 1, assets: assets, greenUp: true, locale: "en-US")), as: UTF8.self))
    _ = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist, assets: assets))
    try store.saveQuote(quote)
    let reopened = MarketWidgetStore(directory: directory)
    expect(reopened.selection(kind: .list).assets.map(\.id) == assets.map(\.id), "Mixed slot order survives a process restart")
    let editorState = try reopened.editorState()
    expect(editorState.watchlist[1].stockId == "NVDA", "Metadata enrichment retains stock identity in the editor")
    expect(reopened.quote(for: stock)?.stockSparkline == quote.stockSparkline, "The native quote cache preserves stock curves")
  }

  private static func testFirstSnapshotAndForegroundPrices() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let service = MarketWidgetService(store: store, session: session)
    let btc = MarketWidgetAsset.defaults[0]
    let eth = MarketWidgetAsset.defaults[1]
    try store.setChartMode(.simple)
    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path == "/bitcoin.png" {
        return Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5WQAAAAASUVORK5CYII=")!
      }
      let id = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "assetId" }?.value ?? ""
      return json("{\"code\":0,\"data\":{\"asset\":{\"assetId\":\"\(id)\",\"symbol\":\"BTC\",\"name\":\"Bitcoin\",\"logoUrl\":\"https://coin-images.coingecko.com/bitcoin.png\"},\"market\":{\"price\":\"10\"}}}")
    }
    expect(MarketWidgetEntry.snapshot(isWatchlist: false, store: store).rows.first?.quote == nil,
      "A clean install starts without a fabricated price")
    let loaded = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    expect(loaded.rows.first?.quote?.price == "10", "The first real snapshot fetches its price without opening the App")
    expect(MarketWidgetTestURLProtocol.recordedPaths == ["/utility/v1/market/asset/detail", "/bitcoin.png"]
      && store.icon(for: btc) != nil,
      "The first snapshot loads its quote and icon without requesting rankings or charts")
    _ = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2, "A populated snapshot reuses both the quote and icon")

    let offlineStore = MarketWidgetStore(directory: directory.appendingPathComponent("offline"))
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    let offline = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: offlineStore,
      service: MarketWidgetService(store: offlineStore, session: session))
    expect(offline.rows.first?.quote == nil && offline.rows.first?.failed == true,
      "A failed first snapshot presents an unavailable state instead of an unmarked empty price")

    for scenario in ["writeFailure", "privacyChanged", "selectionChanged", "appQuoteChanged"] {
      let transientDirectory = directory.appendingPathComponent(scenario)
      let transientStore = MarketWidgetStore(directory: transientDirectory)
      try transientStore.saveQuote(MarketWidgetQuote(asset: btc, price: "1", change24h: nil, fetchedAt: Date()))
      let quoteFile = try FileManager.default.contentsOfDirectory(at: transientDirectory, includingPropertiesForKeys: nil)
        .first { $0.lastPathComponent.hasPrefix("quote-") }!
      try FileManager.default.removeItem(at: quoteFile)
      try FileManager.default.createDirectory(at: quoteFile, withIntermediateDirectories: false)
      MarketWidgetTestURLProtocol.configure { _ in
        if scenario == "privacyChanged" {
          try transientStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
        } else if scenario == "selectionChanged" {
          _ = try transientStore.saveSettings(json: settingsJSON(asset: eth))
        } else if scenario == "appQuoteChanged" {
          let appQuote = MarketWidgetQuote(asset: btc, price: "130", change24h: "2", fetchedAt: Date(),
            isDetailQuote: nil, chartMode: .pro)
          let encoder = JSONEncoder()
          encoder.dateEncodingStrategy = .millisecondsSince1970
          let value = try encoder.encode(appQuote)
          _ = try transientStore.syncQuote(json: "{\"currency\":\"usd\",\"quote\":\(String(decoding: value, as: UTF8.self))}")
        }
        return json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin"},"market":{"price":"123"}}}"#)
      }
      let transient = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: transientStore,
        service: MarketWidgetService(store: transientStore, session: session))
      if scenario == "writeFailure" {
        expect(transient.rows.first?.quote?.price == "123" && transient.rows.first?.failed == false
          && transientStore.quote(for: btc) == nil,
          "A successful first price remains visible when cache persistence fails")
      } else if scenario == "privacyChanged" {
        expect(transient.rows.isEmpty && transient.configuration?.privacyMasked == true,
          "An in-memory first price cannot bypass privacy enabled during its request")
      } else if scenario == "selectionChanged" {
        expect(transient.rows.first?.asset.id == eth.id && transient.rows.first?.quote == nil,
          "An in-memory first price cannot replace a different selection made during its request")
      } else {
        expect(transient.rows.first?.quote?.price == "130" && transient.rows.first?.quote?.chartMode == .pro,
          "An in-memory detail price preserves the current App chart mode's price source")
      }
    }

    let foregroundStore = MarketWidgetStore(directory: directory.appendingPathComponent("foreground"))
    let foregroundService = MarketWidgetService(store: foregroundStore, session: session)
    let old = Date().addingTimeInterval(-60)
    try foregroundStore.saveQuote(MarketWidgetQuote(asset: btc, price: "1", change24h: nil, fetchedAt: old))
    try foregroundStore.saveQuote(MarketWidgetQuote(asset: eth, price: "2", change24h: nil, fetchedAt: old))
    MarketWidgetTestURLProtocol.configure { request in
      let id = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "assetId" }?.value ?? ""
      if id == "eth" { throw URLError(.notConnectedToInternet) }
      return json("{\"code\":0,\"data\":{\"asset\":{\"assetId\":\"\(id)\",\"symbol\":\"BTC\",\"name\":\"Bitcoin\",\"logoUrl\":\"https://coin-images.coingecko.com/bitcoin.png\"},\"market\":{\"price\":\"20\"}}}")
    }
    await foregroundService.refreshPrices(assets: [btc, eth, btc], locale: "en-US")
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2, "Foreground prices bypass the five-minute cache and deduplicate shared coins")
    expect(foregroundStore.quote(for: btc)?.price == "20" && foregroundStore.quote(for: eth)?.price == "2"
      && foregroundStore.quote(for: eth)?.fetchedAt == old,
      "One failed coin preserves its timestamp and cannot block another widget's price")
    await foregroundService.refreshPrices(assets: [btc], locale: "en-US")
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2,
      "Repeated foreground triggers retain the short request cooldown without waiting for a missing icon")

    try foregroundStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
    await foregroundService.refreshPrices(assets: [btc, eth], locale: "en-US")
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2, "Foreground refresh cannot request prices after privacy masking")
  }

  private static func testSelectedTokenSnapshotIcons() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let pump = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn", isNative: false, symbol: "PUMP", name: "Pump")
    let ethereumUSDC = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--1",
      contractAddress: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", isNative: false,
      symbol: "USDC", name: "USD Coin", logoURL: "https://uni.onekey-asset.com/ethereum-usdc.png")
    let solanaUSDC = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", isNative: false,
      symbol: "USDC", name: "USD Coin")
    let configuration = MarketWidgetConfiguration(schemaVersion: 1, assets: [pump, ethereumUSDC, solanaUSDC],
      greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: try JSONEncoder().encode(configuration), as: UTF8.self))
    let sessionConfiguration = URLSessionConfiguration.ephemeral
    sessionConfiguration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: sessionConfiguration)
    defer { session.invalidateAndCancel() }
    let service = MarketWidgetService(store: store, session: session)
    let icons = [
      "/pump.png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgONwCAAIOAUhrTNHRAAAAAElFTkSuQmCC",
      "/ethereum-usdc.png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQC7sDAAHmAVGimmEtAAAAAElFTkSuQmCC",
      "/solana-usdc.png": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMIt+gFAAIGAR1S1yAhAAAAAElFTkSuQmCC",
    ]

    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: pump))
    MarketWidgetTestURLProtocol.configure { request in
      if let path = request.url?.path, let png = icons[path] { return Data(base64Encoded: png)! }
      return json(#"{"code":0,"data":{"token":{"networkId":"sol--101","address":"pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn","symbol":"PUMP","price":"0.003","logoUrl":"https://uni.onekey-asset.com/pump.png"}}}"#)
    }
    let first = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    expect(first.rows.first?.quote?.asset.id == pump.id && store.icon(for: pump) != nil
      && MarketWidgetTestURLProtocol.recordedPaths == ["/utility/v2/market/token/detail", "/pump.png"],
      "A cold PUMP snapshot loads its exact token logo from detail")

    var untrustedLogo = ethereumUSDC
    untrustedLogo.logoURL = "https://example.invalid/usdc.png"
    for asset in [untrustedLogo, solanaUSDC] {
      try store.saveQuote(MarketWidgetQuote(asset: asset, price: "1", change24h: nil, fetchedAt: Date()))
    }
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: ethereumUSDC))
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    let offline = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    expect(offline.rows.first?.quote?.asset.id == ethereumUSDC.id && store.icon(for: ethereumUSDC) == nil,
      "An unavailable logo does not hide an already loaded quote")

    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path == "/utility/v2/market/token/detail" {
        return json(#"{"code":0,"data":{"token":{"networkId":"sol--101","address":"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v","symbol":"USDC","price":"10","logoUrl":"https://uni.onekey-asset.com/solana-usdc.png"}}}"#)
      }
      guard let path = request.url?.path, let png = icons[path] else { throw URLError(.unsupportedURL) }
      if path == "/ethereum-usdc.png" {
        _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: solanaUSDC))
      }
      return Data(base64Encoded: png)!
    }
    let changed = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    expect(changed.rows.first?.asset.id == solanaUSDC.id && store.icon(for: ethereumUSDC) != nil
      && store.icon(for: solanaUSDC) == nil,
      "A recovered icon is keyed to its original chain even if the selected USDC changes")
    let selected = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    expect(selected.rows.first?.quote?.asset.id == solanaUSDC.id && selected.rows.first?.quote?.price == "1"
      && store.icon(for: solanaUSDC) != nil
      && store.icon(for: solanaUSDC) != store.icon(for: ethereumUSDC)
      && MarketWidgetTestURLProtocol.recordedPaths == ["/ethereum-usdc.png", "/utility/v2/market/token/detail", "/solana-usdc.png"],
      "Same-symbol tokens get separate logos, keeping cached prices during an icon-only detail lookup")

    let noLogo = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--1",
      contractAddress: "0x000000000000000000000000000000000000nolo", isNative: false,
      symbol: "NOLO", name: "No Logo")
    let coalesced = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--1",
      contractAddress: "0x000000000000000000000000000000000000coal", isNative: false,
      symbol: "COAL", name: "Coalesced", logoURL: "https://uni.onekey-asset.com/missing-coal.png")
    let extendedConfig = MarketWidgetConfiguration(schemaVersion: 1,
      assets: [pump, ethereumUSDC, solanaUSDC, noLogo, coalesced], greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: try JSONEncoder().encode(extendedConfig), as: UTF8.self))
    try store.saveQuote(MarketWidgetQuote(asset: noLogo, price: "1", change24h: nil, fetchedAt: Date()))
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: noLogo))
    MarketWidgetTestURLProtocol.configure { request in
      guard request.url?.path == "/utility/v2/market/token/detail" else { throw URLError(.unsupportedURL) }
      return json(#"{"code":0,"data":{"token":{"networkId":"evm--1","address":"0x000000000000000000000000000000000000nolo","symbol":"NOLO","price":"1"}}}"#)
    }
    _ = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    _ = await MarketWidgetEntry.loadedSnapshot(isWatchlist: false, store: store, service: service)
    expect(store.icon(for: noLogo) == nil
      && MarketWidgetTestURLProtocol.recordedPaths == ["/utility/v2/market/token/detail"],
      "A logo-less token caches its recent detail lookup instead of re-fetching on every snapshot")

    let (enteredStream, enteredContinuation) = AsyncStream<Void>.makeStream()
    let releaseMissing = DispatchSemaphore(value: 0)
    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path == "/missing-coal.png" {
        enteredContinuation.yield()
        enteredContinuation.finish()
        _ = releaseMissing.wait(timeout: .now() + 2)
        throw URLError(.resourceUnavailable)
      }
      if request.url?.path == "/pump.png", let png = icons["/pump.png"] {
        return Data(base64Encoded: png)!
      }
      throw URLError(.unsupportedURL)
    }
    var coalescedWithLogo = coalesced
    coalescedWithLogo.logoURL = "https://uni.onekey-asset.com/pump.png"
    let weakIcon = Task { await service.cacheIcon(for: coalesced, quoteAsset: nil, detailLocale: nil, timeout: 2) }
    for await _ in enteredStream { break }
    let strongIcon = Task { await service.cacheIcon(for: coalesced, quoteAsset: coalescedWithLogo, detailLocale: nil, timeout: 6) }
    try await Task.sleep(nanoseconds: 50_000_000)
    releaseMissing.signal()
    let (weakResult, strongResult) = await (weakIcon.value, strongIcon.value)
    expect(!weakResult && strongResult && store.icon(for: coalesced) != nil,
      "A stronger concurrent icon request retries with its quoteAsset when an in-flight weaker request fails")
  }

  private static func testHomeQuoteExpiry() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let date = Date(timeIntervalSince1970: floor(Date().timeIntervalSince1970))
    let asset = MarketWidgetAsset.defaults[0]
    let quote = MarketWidgetQuote(asset: asset, price: "1", change24h: nil, fetchedAt: date)
    let row = MarketWidgetRow(asset: asset, quote: quote, failed: false)
    let base = MarketWidgetEntry(date: date, configuration: .initial, rows: [row], isWatchlist: false, selectionUnavailable: false)
    let timeline = MarketWidgetEntry.homeTimeline(base, store: store)
    expect(timeline.entries.count == 2 && timeline.entries.first?.rows.first?.cacheDate(at: date) == nil,
      "A fresh Home Screen quote schedules a future stale state")
    let expired = timeline.entries.last!
    expect(expired.date == date.addingTimeInterval(900)
      && expired.rows.first?.cacheDate(at: expired.date) == date,
      "The Home Screen marks an expired quote without another network request")
    let failed = MarketWidgetRow(asset: asset, quote: quote, failed: true)
    expect(failed.cacheDate(at: date) == date, "A failed refresh marks even a recent cached quote")
    let stock = MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
      isNative: nil, symbol: "AAPL", name: "Apple", stockId: "AAPL")
    let closing = date.addingTimeInterval(-2 * 86400)
    let stockQuote = MarketWidgetQuote(asset: stock, price: "123", change24h: nil, fetchedAt: date,
      priceUpdatedAt: closing, marketClosed: true)
    let stockRow = MarketWidgetRow(asset: stock, quote: stockQuote, failed: false)
    expect(stockRow.priceDate == closing && stockRow.cacheDate(at: date) == nil
      && stockRow.cacheDate(at: date.addingTimeInterval(900)) == stockRow.priceDate,
      "A successful weekend stock refresh and its later cached state show the same source timestamp")
    for mode in MarketWidgetChartMode.allCases {
      try store.setChartMode(mode)
      let appQuote = MarketWidgetQuote(asset: asset, price: "20", change24h: "2", fetchedAt: date,
        isDetailQuote: nil, chartMode: mode)
      let encoder = JSONEncoder()
      encoder.dateEncodingStrategy = .millisecondsSince1970
      let value = try encoder.encode(appQuote)
      _ = try store.syncQuote(json: "{\"currency\":\"usd\",\"quote\":\(String(decoding: value, as: UTF8.self))}")
      var offline = base
      offline.rows = [failed]
      let rendered = MarketWidgetEntry.homeTimeline(offline, store: store).entries.first!.rows.first!
      expect(rendered.quote?.price == "20" && rendered.failed && rendered.cacheDate(at: date) == date,
        "A failed Home refresh keeps its warning while showing the selected App chart price")
      expect(!MarketWidgetTimelineQuotes(base: offline, store: store).entry(at: date).rows.first!.failed,
        "The Home warning does not change Lock Screen handling of a recent App quote")
    }
    var missing = base
    missing.rows = [MarketWidgetRow(asset: asset, quote: nil, failed: true)]
    expect(MarketWidgetEntry.homeTimeline(missing, store: store).policy == .after(date.addingTimeInterval(60)),
      "A failed first load requests an earlier retry")

    let assets = MarketWidgetAsset.defaults
    try store.saveTrending(MarketWidgetCatalog(assets: assets, fetchedAt: Date()))
    for asset in assets {
      try store.saveQuote(MarketWidgetQuote(asset: asset, price: "2", change24h: "1", fetchedAt: Date()))
    }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let service = MarketWidgetService(store: store, session: session)
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    for isWatchlist in [false, true] {
      let timeline = await MarketWidgetEntry.timeline(isWatchlist: isWatchlist, store: store, service: service)
      let entry = timeline.entries.first!
      expect(entry.rows.count == (isWatchlist ? assets.count : 1) && entry.rows.allSatisfy { $0.failed },
        "An offline Home Screen refresh enters the retry state even if every cached quote was just fetched")
      expect(timeline.policy == .after(entry.date.addingTimeInterval(60)),
        "A recent cache hit cannot delay the next refresh after going offline")
    }
    expect(MarketWidgetTestURLProtocol.recordedPaths.filter { $0 == "/utility/v1/market/asset/detail" }.count == 4,
      "Explicit offline errors do not trigger extra transport retries")
  }

  private static func testTransientRefreshRetryAndFallback() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let btc = MarketWidgetAsset.defaults[0]
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let service = MarketWidgetService(store: store, session: session, retryDelayNanoseconds: 0)
    let detailPayload = json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin"},"market":{"price":"90123.45","priceChange24hPercent":"1.5"}}}"#)

    // 1. A single transient timeout self-heals via the built-in retry.
    var attempt = 0
    MarketWidgetTestURLProtocol.configure { _ in
      attempt += 1
      if attempt == 1 { throw URLError(.timedOut) }
      return detailPayload
    }
    let recovered = await MarketWidgetEntry.timeline(isWatchlist: false, store: store, service: service)
    let recoveredRow = recovered.entries.first!.rows.first!
    expect(!recoveredRow.failed && recoveredRow.quote?.price == "90123.45" && attempt == 2,
      "A transient timeout retries once and recovers live quotes")

    // 2. A transient HTTP 503 retries once and recovers.
    var statusAttempt = 0
    MarketWidgetTestURLProtocol.configureResponse { _ in
      statusAttempt += 1
      return statusAttempt == 1 ? (503, Data()) : (200, detailPayload)
    }
    let recovered503 = await MarketWidgetEntry.timeline(isWatchlist: false, store: store, service: service)
    expect(!recovered503.entries.first!.rows.first!.failed && statusAttempt == 2,
      "A transient HTTP 503 retries once and recovers")

    // 3. Persistent transient timeout preserves a fresh cached quote instead of blanking the single widget,
    //    while keeping the refresh-failure warning, 60s early retry, and 30-minute cutoff entry.
    let freshDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: freshDirectory) }
    let freshStore = MarketWidgetStore(directory: freshDirectory)
    try freshStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let freshService = MarketWidgetService(store: freshStore, session: session, retryDelayNanoseconds: 0)
    let freshTime = Date(timeIntervalSince1970: floor(Date().timeIntervalSince1970))
    try freshStore.saveQuote(MarketWidgetQuote(asset: btc, price: "88000.00", change24h: "-1.2", fetchedAt: freshTime))
    var persistentAttempts = 0
    MarketWidgetTestURLProtocol.configure { _ in
      persistentAttempts += 1
      throw URLError(.timedOut)
    }
    let preserved = await MarketWidgetEntry.timeline(isWatchlist: false, store: freshStore, service: freshService)
    let preservedEntry = preserved.entries.first!
    let preservedRow = preservedEntry.rows.first!
    expect(persistentAttempts == 2 && preservedRow.failed && preservedRow.preservedTransientFallback
      && !preservedRow.needsRetry && preservedRow.quote?.price == "88000.00"
      && preservedRow.cacheDate(at: preservedEntry.date) == freshTime,
      "A transient failure preserves a fresh cached quote while retaining refresh-failure metadata")
    expect(preserved.policy == .after(preservedEntry.date.addingTimeInterval(60)),
      "Preserving a fresh quote after a transient failure still schedules a 60s retry")
    let cutoffDate = freshTime.addingTimeInterval(MarketWidgetEntry.transientFallbackMaxAge)
    let cutoffEntry = preserved.entries.first { $0.date == cutoffDate }
    expect(cutoffEntry != nil && cutoffEntry?.rows.first?.failed == true
      && cutoffEntry?.rows.first?.preservedTransientFallback == false
      && cutoffEntry?.rows.first?.needsRetry == true,
      "A transient fallback schedules a 30-minute cutoff entry that transitions to retryState")

    // 4. Persistent transient HTTP 429 preserves a fresh App-synced quote even when detail cache is stale,
    //    and re-evaluates freshness at App quote expiry so the stale detail quote enters retryState.
    let staleDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: staleDirectory) }
    let appStore = MarketWidgetStore(directory: staleDirectory)
    try appStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    try appStore.setChartMode(.pro)
    let appQuoteTime = Date(timeIntervalSince1970: floor(Date().timeIntervalSince1970))
    try appStore.saveQuote(MarketWidgetQuote(asset: btc, price: "80000.00", change24h: "0.1",
      fetchedAt: appQuoteTime.addingTimeInterval(-1800)))
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .millisecondsSince1970
    let appQuoteData = try encoder.encode(MarketWidgetQuote(asset: btc, price: "89500.00", change24h: "-2.15",
      fetchedAt: appQuoteTime, isDetailQuote: nil, chartMode: .pro))
    _ = try appStore.syncQuote(json: "{\"currency\":\"usd\",\"quote\":\(String(decoding: appQuoteData, as: UTF8.self))}")
    let appService = MarketWidgetService(store: appStore, session: session, retryDelayNanoseconds: 0)
    var rateLimitAttempts = 0
    MarketWidgetTestURLProtocol.configureResponse { _ in
      rateLimitAttempts += 1
      return (429, Data())
    }
    let appPreserved = await MarketWidgetEntry.timeline(isWatchlist: false, store: appStore, service: appService)
    let appPreservedRow = appPreserved.entries.first!.rows.first!
    expect(rateLimitAttempts == 1 && appPreservedRow.failed && appPreservedRow.preservedTransientFallback
      && !appPreservedRow.needsRetry && appPreservedRow.quote?.price == "89500.00",
      "A transient 429 skips immediate retry and does not wipe out a fresh App-synced chart quote")
    let appExpiryEntry = appPreserved.entries.first {
      $0.date == appQuoteTime.addingTimeInterval(MarketWidgetQuote.appQuoteLifetime)
    }
    expect(appExpiryEntry != nil && appExpiryEntry?.rows.first?.quote?.price == "80000.00"
      && appExpiryEntry?.rows.first?.preservedTransientFallback == false
      && appExpiryEntry?.rows.first?.needsRetry == true,
      "When the fresh App quote expires back to a stale detail quote, the scheduled entry enters retryState")

    // 5. Switching chart mode during a transient retry evaluates fallback eligibility against the rendered mode.
    let modeSwitchDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: modeSwitchDirectory) }
    let modeStore = MarketWidgetStore(directory: modeSwitchDirectory)
    try modeStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    try modeStore.setChartMode(.pro)
    let modeNow = Date()
    try modeStore.saveQuote(MarketWidgetQuote(asset: btc, price: "80000.00", change24h: "0.1",
      fetchedAt: modeNow.addingTimeInterval(-3600)))
    let proQuoteData = try encoder.encode(MarketWidgetQuote(asset: btc, price: "89500.00", change24h: "-2.15",
      fetchedAt: modeNow, isDetailQuote: nil, chartMode: .pro))
    _ = try modeStore.syncQuote(json: "{\"currency\":\"usd\",\"quote\":\(String(decoding: proQuoteData, as: UTF8.self))}")
    let modeService = MarketWidgetService(store: modeStore, session: session, retryDelayNanoseconds: 0)
    MarketWidgetTestURLProtocol.configure { _ in
      try modeStore.setChartMode(.simple)
      throw URLError(.timedOut)
    }
    let modeTimeline = await MarketWidgetEntry.timeline(isWatchlist: false, store: modeStore, service: modeService)
    let modeRow = modeTimeline.entries.first!.rows.first!
    expect(modeRow.quote?.price == "80000.00" && !modeRow.preservedTransientFallback && modeRow.needsRetry,
      "Switching from Pro to Simple during a transient failure evaluates freshness against the rendered Simple fallback")

    // 6. On a partially refreshed watchlist, a transient-failed row keeps its cached-price warning indicator.
    let listDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: listDirectory) }
    let listStore = MarketWidgetStore(directory: listDirectory)
    let eth = MarketWidgetAsset.defaults[1]
    let sol = MarketWidgetAsset.defaults[2]
    try listStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let tenMinutesAgo = Date().addingTimeInterval(-600)
    try listStore.saveQuote(MarketWidgetQuote(asset: eth, price: "2500.00", change24h: "0.5", fetchedAt: tenMinutesAgo))
    try listStore.saveQuote(MarketWidgetQuote(asset: sol, price: "150.00", change24h: "1.0", fetchedAt: tenMinutesAgo))
    let listService = MarketWidgetService(store: listStore, session: session, retryDelayNanoseconds: 0)
    MarketWidgetTestURLProtocol.configure { request in
      let query = request.url?.query ?? ""
      if query.contains("assetId=btc") { return detailPayload }
      if query.contains("assetId=eth") { throw URLError(.timedOut) }
      if query.contains("assetId=sol") {
        return json(#"{"code":0,"data":{"asset":{"assetId":"sol","symbol":"SOL","name":"Solana"},"market":{"price":"155.00","priceChange24hPercent":"2.0"}}}"#)
      }
      return json(#"{"code":0,"data":[]}"#)
    }
    let listTimeline = await MarketWidgetEntry.timeline(isWatchlist: true, store: listStore, service: listService)
    let listEntry = listTimeline.entries.first!
    let ethRow = listEntry.rows.first { $0.asset.id == eth.id }!
    expect(ethRow.failed && ethRow.preservedTransientFallback && !ethRow.needsRetry
      && ethRow.cacheDate(at: listEntry.date) == tenMinutesAgo,
      "A partially refreshed watchlist keeps the cached-price warning on transient-failed rows")

    // 7. A fresh stock quote synced by the App while a widget request is in flight is merged into the fallback.
    let stockDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: stockDirectory) }
    let stockStore = MarketWidgetStore(directory: stockDirectory)
    let stock = MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
      isNative: nil, symbol: "AAPL", name: "Apple", stockId: "AAPL")
    try stockStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    try stockStore.cacheLockScreenCandidates([stock])
    _ = try stockStore.saveSettings(json: settingsJSON(asset: stock, assets: [stock]))
    try stockStore.saveQuote(MarketWidgetQuote(asset: stock, price: "180.00", change24h: "-0.5",
      fetchedAt: Date().addingTimeInterval(-3600)))
    let stockService = MarketWidgetService(store: stockStore, session: session, retryDelayNanoseconds: 0)
    let freshStockTime = Date()
    MarketWidgetTestURLProtocol.configure { _ in
      let synced = try encoder.encode(MarketWidgetQuote(asset: stock, price: "215.00", change24h: "1.8",
        fetchedAt: freshStockTime))
      _ = try stockStore.syncQuote(json: "{\"currency\":\"usd\",\"quote\":\(String(decoding: synced, as: UTF8.self))}")
      throw URLError(.timedOut)
    }
    let stockTimeline = await MarketWidgetEntry.timeline(isWatchlist: false, store: stockStore, service: stockService)
    let stockRow = stockTimeline.entries.first!.rows.first!
    expect(stockRow.quote?.price == "215.00" && stockRow.failed && stockRow.preservedTransientFallback && !stockRow.needsRetry,
      "A stock transient fallback merges a fresher stock quote synced while the request was in flight")

    // 8. Once the cached quote exceeds the 30-minute transient grace window with no fresh App quote,
    //    a transient failure enters retryState.
    let expiredDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: expiredDirectory) }
    let staleStore = MarketWidgetStore(directory: expiredDirectory)
    try staleStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    try staleStore.saveQuote(MarketWidgetQuote(asset: btc, price: "80000.00", change24h: "0.1",
      fetchedAt: Date().addingTimeInterval(-1900)))
    let staleService = MarketWidgetService(store: staleStore, session: session, retryDelayNanoseconds: 0)
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.timedOut) }
    let staleTimeline = await MarketWidgetEntry.timeline(isWatchlist: false, store: staleStore, service: staleService)
    expect(staleTimeline.entries.first!.rows.first!.needsRetry,
      "A transient failure enters retryState when the cached quote is past the transient grace window")

    // 9. Non-retryable HTTP 400 fails immediately without retrying and enters retryState.
    var badRequestAttempts = 0
    MarketWidgetTestURLProtocol.configureResponse { _ in
      badRequestAttempts += 1
      return (400, Data())
    }
    let badRequestTimeline = await MarketWidgetEntry.timeline(isWatchlist: false, store: store, service: service)
    expect(badRequestAttempts == 1 && badRequestTimeline.entries.first!.rows.first!.needsRetry,
      "Non-retryable HTTP 400 does not retry and enters retryState")

    // 10. DNS resolution failures (e.g. Wi-Fi without internet) enter retryState rather than masking offline state.
    var dnsAttempts = 0
    MarketWidgetTestURLProtocol.configure { _ in
      dnsAttempts += 1
      throw URLError(.cannotFindHost)
    }
    let dnsTimeline = await MarketWidgetEntry.timeline(isWatchlist: false, store: store, service: service)
    expect(dnsAttempts == 1 && dnsTimeline.entries.first!.rows.first!.needsRetry,
      "DNS lookup failures do not preserve cached quotes as transient errors")

    // 11. Enabling Travel Mode during attempt 1 stops any retry from being sent, and optional
    //     trending/chart/metadata calls stay single-attempt.
    let privacyDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: privacyDirectory) }
    let privacyStore = MarketWidgetStore(directory: privacyDirectory)
    try privacyStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let privacyService = MarketWidgetService(store: privacyStore, session: session, retryDelayNanoseconds: 0)
    var privacyAttempts = 0
    MarketWidgetTestURLProtocol.configure { _ in
      privacyAttempts += 1
      try privacyStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
      throw URLError(.timedOut)
    }
    do {
      _ = try await privacyService.price(for: btc, locale: "en-US", maximumCacheAge: nil)
      expect(false, "Travel Mode enabled during attempt 1 must abort quote refresh")
    } catch {}
    expect(privacyAttempts == 1,
      "Enabling Travel Mode during attempt 1 must prevent dispatching a second retry request")

    try privacyStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    var trendingAttempts = 0
    MarketWidgetTestURLProtocol.configure { _ in
      trendingAttempts += 1
      throw URLError(.timedOut)
    }
    _ = try? await privacyService.trending(locale: "en-US")
    expect(trendingAttempts == 1, "Optional trending ranking requests stay single-attempt")

    var chartAttempts = 0
    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path.contains("kline") == true {
        chartAttempts += 1
        throw URLError(.timedOut)
      }
      return detailPayload
    }
    _ = try await privacyService.quote(for: btc, locale: "en-US", includingChart: true, maximumCacheAge: nil)
    expect(chartAttempts == 1, "Optional chart requests stay single-attempt")

    // 12. Managed session leases defer invalidation while concurrent borrowers are active, and retire
    //     the failed session even when a fresh-session retry recovers.
    let leaseDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: leaseDirectory) }
    let leaseStore = MarketWidgetStore(directory: leaseDirectory)
    try leaseStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    final class SessionCounter: @unchecked Sendable {
      private let lock = NSLock()
      private var count = 0
      func increment() { lock.withLock { count += 1 } }
      func value() -> Int { lock.withLock { count } }
    }
    let sessionCounter = SessionCounter()
    let managedService = MarketWidgetService(store: leaseStore, retryDelayNanoseconds: 0) {
      sessionCounter.increment()
      let config = URLSessionConfiguration.ephemeral
      config.protocolClasses = [MarketWidgetTestURLProtocol.self]
      return URLSession(configuration: config)
    }
    let ethStarted = DispatchSemaphore(value: 0)
    let releaseEth = DispatchSemaphore(value: 0)
    var btcManagedAttempts = 0
    MarketWidgetTestURLProtocol.configure { request in
      let query = request.url?.query ?? ""
      if query.contains("assetId=eth") {
        ethStarted.signal()
        _ = releaseEth.wait(timeout: .now() + 5)
        return json(#"{"code":0,"data":{"asset":{"assetId":"eth","symbol":"ETH","name":"Ethereum"},"market":{"price":"2600.00","priceChange24hPercent":"1.0"}}}"#)
      }
      if query.contains("assetId=btc") {
        btcManagedAttempts += 1
        if btcManagedAttempts == 1 { throw URLError(.timedOut) }
        return detailPayload
      }
      return json(#"{"code":0,"data":{"asset":{"assetId":"sol","symbol":"SOL","name":"Solana"},"market":{"price":"160.00","priceChange24hPercent":"1.0"}}}"#)
    }
    let ethTask = Task { try await managedService.price(for: eth, locale: "en-US", maximumCacheAge: nil) }
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      DispatchQueue.global().async {
        _ = ethStarted.wait(timeout: .now() + 5)
        continuation.resume()
      }
    }
    let btcRecovered = try await managedService.price(for: btc, locale: "en-US", maximumCacheAge: nil)
    releaseEth.signal()
    let ethCompleted = try await ethTask.value
    let solFollowUp = try await managedService.price(for: sol, locale: "en-US", maximumCacheAge: nil)
    expect(btcRecovered.price == "90123.45" && ethCompleted.price == "2600.00" && solFollowUp.price == "160.00"
      && btcManagedAttempts == 2 && sessionCounter.value() == 2,
      "Transient retry retires the suspect session for new work without invalidating an in-flight borrower")

    // HTTP 429 and 503 prove the transport is working and must not retire the live session.
    var http429Attempts = 0
    MarketWidgetTestURLProtocol.configureResponse { _ in
      http429Attempts += 1
      return (429, Data())
    }
    _ = try? await managedService.price(for: btc, locale: "en-US", maximumCacheAge: nil)
    var http503Attempts = 0
    MarketWidgetTestURLProtocol.configureResponse { _ in
      http503Attempts += 1
      return http503Attempts == 1 ? (503, Data()) : (200, detailPayload)
    }
    let recovered503Managed = try await managedService.price(for: btc, locale: "en-US", maximumCacheAge: nil)
    expect(http429Attempts == 1 && http503Attempts == 2 && recovered503Managed.price == "90123.45"
      && sessionCounter.value() == 2,
      "HTTP 429 skips immediate retry and HTTP 429/503 keep the working session without rotating it")

    // A cache-write failure in fetchIcon must not double-release a shared session's lease.
    let iconLeaseDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: iconLeaseDirectory) }
    let iconLeaseStore = MarketWidgetStore(directory: iconLeaseDirectory)
    try iconLeaseStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let iconPNG = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgONwCAAIOAUhrTNHRAAAAAElFTkSuQmCC")!
    // Block icon persistence by replacing the target icon file path with a directory so saveIcon throws.
    try iconLeaseStore.saveIcon(iconPNG, for: btc)
    let iconFile = try FileManager.default.contentsOfDirectory(at: iconLeaseDirectory, includingPropertiesForKeys: nil)
      .first { $0.lastPathComponent.hasPrefix("icon-") }!
    try FileManager.default.removeItem(at: iconFile)
    try FileManager.default.createDirectory(at: iconFile, withIntermediateDirectories: false)
    let iconSessionCounter = SessionCounter()
    let iconManagedService = MarketWidgetService(store: iconLeaseStore, retryDelayNanoseconds: 0) {
      iconSessionCounter.increment()
      let config = URLSessionConfiguration.ephemeral
      config.protocolClasses = [MarketWidgetTestURLProtocol.self]
      return URLSession(configuration: config)
    }
    let ethIconStarted = DispatchSemaphore(value: 0)
    let releaseEthIcon = DispatchSemaphore(value: 0)
    MarketWidgetTestURLProtocol.configure { request in
      if request.url?.path == "/btc.png" { return iconPNG }
      if request.url?.query?.contains("assetId=eth") == true {
        ethIconStarted.signal()
        _ = releaseEthIcon.wait(timeout: .now() + 5)
        return json(#"{"code":0,"data":{"asset":{"assetId":"eth","symbol":"ETH","name":"Ethereum"},"market":{"price":"2600.00","priceChange24hPercent":"1.0"}}}"#)
      }
      throw URLError(.timedOut)
    }
    let ethLeaseTask = Task { try await iconManagedService.price(for: eth, locale: "en-US", maximumCacheAge: nil) }
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      DispatchQueue.global().async {
        _ = ethIconStarted.wait(timeout: .now() + 5)
        continuation.resume()
      }
    }
    var btcWithLogo = btc
    btcWithLogo.logoURL = "https://uni.onekey-asset.com/btc.png"
    let iconSaved = await iconManagedService.cacheIcon(for: btcWithLogo, quoteAsset: btcWithLogo)
    // Trigger a concurrent transport failure while ethLeaseTask is still holding its lease.
    _ = try? await iconManagedService.price(for: sol, locale: "en-US", maximumCacheAge: nil)
    releaseEthIcon.signal()
    let ethAfterIconFail = try await ethLeaseTask.value
    expect(!iconSaved && ethAfterIconFail.price == "2600.00" && iconSessionCounter.value() >= 2,
      "A failed store.saveIcon releases its session lease once and cannot prematurely invalidate another borrower")

    // Revoking permission during session acquisition must abort both quote and icon sends.
    let revokeDirectory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: revokeDirectory) }
    let revokeStore = MarketWidgetStore(directory: revokeDirectory)
    try revokeStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    var sentAfterRevoke = 0
    MarketWidgetTestURLProtocol.configure { _ in
      sentAfterRevoke += 1
      return detailPayload
    }
    let revokeService = MarketWidgetService(store: revokeStore, retryDelayNanoseconds: 0) {
      _ = try? revokeStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
      let config = URLSessionConfiguration.ephemeral
      config.protocolClasses = [MarketWidgetTestURLProtocol.self]
      return URLSession(configuration: config)
    }
    _ = try? await revokeService.price(for: btc, locale: "en-US", maximumCacheAge: nil)
    try revokeStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let iconRevokeService = MarketWidgetService(store: revokeStore, retryDelayNanoseconds: 0) {
      _ = try? revokeStore.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US","privacyMasked":true}"#)
      let config = URLSessionConfiguration.ephemeral
      config.protocolClasses = [MarketWidgetTestURLProtocol.self]
      return URLSession(configuration: config)
    }
    let iconAfterRevoke = await iconRevokeService.cacheIcon(for: btcWithLogo, quoteAsset: btcWithLogo)
    expect(!iconAfterRevoke && sentAfterRevoke == 0,
      "Enabling Travel Mode while acquiring a session stops both quote and icon requests before dispatch")
  }

  static func main() async throws {
    try await testFirstSnapshotAndForegroundPrices()
    try await testSelectedTokenSnapshotIcons()
    try await testHomeQuoteExpiry()
    try await testTransientRefreshRetryAndFallback()
    for isWatchlist in [false, true] {
      let preview = MarketWidgetEntry.preview(isWatchlist: isWatchlist)
      expect(preview.isGalleryPreview && preview.rows.count == (isWatchlist ? 3 : 1),
        "Offline gallery previews contain public sample assets for each home widget size")
      expect(preview.rows.allSatisfy { $0.asset.previewIconName != nil && $0.quote != nil },
        "Gallery sample prices and bundled brand icons do not depend on a prior quote or image download")
      expect(preview.editorURL == nil, "Gallery previews do not display a settings link")
    }
    try testQuotePermissionReads()
    try testUneditedListUsesDefaultCoins()
    try testLockScreenPermissionDuringMasking()
    try testIndependentListSettings()
    try testDesktopStockSearchCandidates()
    try testEditorDraftSurvivesCandidateEviction()
    try await testDesktopStockSearchNetwork()
    try await testIncompleteSearchCanRetry()
    try await testDesktopAssetSearchAndFullLists()
    try await testMissingListIcons()
    try await testMissingIconMetadataRetry()
    try await testCachedQuoteMissingIcon()
    try testAppQuoteSync()
    try testStocks()
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    expect(store.configuration().configuration?.displayAssets.count == 3, "First run has public defaults")
    let initialEditor = try store.editorState()
    expect(!initialEditor.privacyMasked && initialEditor.profiles.isEmpty,
           "An unsynced first launch uses available defaults without reporting privacy mode")
    let empty = #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#
    try store.saveConfiguration(json: empty)
    expect(store.configuration().configuration?.assets.isEmpty == true, "Empty watchlist is a valid configuration")
    expect(tryValue { try store.saveConfiguration(json: empty) } == false, "Unchanged configuration does not request reload")
    rejects("Malformed configuration must fail") { try store.saveConfiguration(json: "{") }
    expect(store.configuration().configuration?.assets.isEmpty == true, "Malformed bridge input preserves previous configuration")
    rejects("Future schema must fail") {
      try store.saveConfiguration(json: empty.replacingOccurrences(of: "schemaVersion\":1", with: "schemaVersion\":2"))
    }
    for malformed in ["1garbage", "NaN", "Infinity", "", "1\n", "1,234", " 1", "1 ", "1e999"] {
      expect(MarketWidgetQuote.decimal(malformed) == nil, "Reject non-finite or partial numeric value: \(malformed)")
    }
    expect(MarketWidgetQuote.decimal("0.000000000000000001") != nil, "Preserve small prices")
    expect(MarketWidgetQuote.decimal("-1.25e-4") != nil, "Accept complete signed scientific notation")
    let response = json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin"},"market":{"price":"67000.12","priceChange24hPercent":"-2.5"}}}"#)
    let date = Date().addingTimeInterval(-30)
    let quote = try MarketWidgetService.decode(response, asset: bitcoin, fetchedAt: date)
    expect(quote.price == "67000.12" && quote.change24h == "-2.5", "Decode price and percent without ratio conversion")
    expect(quote.fetchedAt == date, "Use supplied fetch timestamp without inventing source time")
    rejects("Wrong asset identity must fail") { _ = try MarketWidgetService.decode(response, asset: ethereum, fetchedAt: date) }
    rejects("Business error must fail") {
      _ = try MarketWidgetService.decode(json(#"{"code":1,"data":null}"#), asset: bitcoin, fetchedAt: date)
    }
    rejects("Missing price must never become zero") {
      _ = try MarketWidgetService.decode(json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin"},"market":{}}}"#), asset: bitcoin, fetchedAt: date)
    }
    let native = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "", isNative: true, requestTokenAddress: "11111111111111111111111111111111",
      symbol: "", name: "")
    expect(native.isValid, "Identity remains valid without display metadata")
    let oldNative = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "", isNative: true, requestTokenAddress: "old", symbol: "", name: "")
    let nativeConfiguration = MarketWidgetConfiguration(schemaVersion: 1, assets: [native], greenUp: true, locale: "en-US")
    expect(nativeConfiguration.asset(withID: oldNative.id)?.requestTokenAddress == native.requestTokenAddress,
           "Saved instance identities resolve the current request address")
    expect(MarketWidgetConfiguration.initial.asset(withID: native.id) == nil,
           "A cleared export cannot resolve an old private watchlist selection")
    let request = try MarketWidgetService.request(for: native, locale: "en-US")
    let query = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!.queryItems!
    expect(query.first { $0.name == "tokenAddress" }?.value == native.requestTokenAddress,
           "Use resolved native address in API request")
    expect(query.first { $0.name == "currency" }?.value == "usd", "Quote currency is USD")
    let linkQuery = URLComponents(url: native.detailURL!, resolvingAgainstBaseURL: false)!.queryItems!
    expect(linkQuery.first { $0.name == "contractAddress" }?.value == "", "Deep link retains canonical native identity")
    expect(linkQuery.first { $0.name == "isNative" }?.value == "true", "Deep link preserves native flag")
    rejects("Native fallback requires a returned network identity") {
      _ = try MarketWidgetService.decode(json(#"{"code":0,"data":{"token":{"address":"wrong","isNative":true,"price":"1"}}}"#), asset: native, fetchedAt: date)
    }
    rejects("Explicit non-native response cannot satisfy a native selection") {
      _ = try MarketWidgetService.decode(json(#"{"code":0,"data":{"token":{"networkId":"sol--101","address":"11111111111111111111111111111111","isNative":false,"price":"1"}}}"#), asset: native, fetchedAt: date)
    }
    let verifiedNative = try MarketWidgetService.decode(json(#"{"code":0,"data":{"token":{"networkId":"sol--101","address":"","isNative":true,"price":"1"}}}"#), asset: native, fetchedAt: date)
    expect(verifiedNative.price == "1", "Allow normalized native address with verified chain and native marker")
    for network in ["btc--0", "evm--1", "sol--101"] {
      let emptyNative = MarketWidgetAsset(kind: .token, assetId: nil, chainId: network,
        contractAddress: "", isNative: true, requestTokenAddress: "", symbol: "", name: "")
      let nativeRequest = try MarketWidgetService.request(for: emptyNative, locale: "en-US")
      let nativeQuery = URLComponents(url: nativeRequest.url!, resolvingAgainstBaseURL: false)!.queryItems!
      expect(nativeQuery.first { $0.name == "tokenAddress" }?.value == "",
             "Preserve the API's empty native address for \(network)")
      let nativeResponse = json("""
        {"code":0,"data":{"token":{"networkId":"\(network)","address":"","isNative":true,"price":"1"}}}
        """)
      let nativeQuote = try MarketWidgetService.decode(nativeResponse, asset: emptyNative, fetchedAt: date)
      expect(nativeQuote.price == "1", "Accept a verified empty native address for \(network)")
    }
    let emptyEthereum = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--1",
      contractAddress: "", isNative: true, requestTokenAddress: "", symbol: "", name: "")
    for invalidToken in [
      #"{"address":"","price":"123"}"#,
      #"{"address":"","isNative":true,"price":"123"}"#,
      #"{"networkId":"evm--1","address":"","price":"123"}"#,
      #"{"networkId":"evm--1","address":"","isNative":null,"price":"123"}"#,
      #"{"networkId":"evm--10","address":"","isNative":true,"price":"123"}"#,
      #"{"networkId":"evm--1","address":"","isNative":false,"price":"123"}"#,
    ] {
      rejects("Empty native addresses require both the requested network and a true native marker") {
        let invalidResponse = json("{\"code\":0,\"data\":{\"token\":\(invalidToken)}}")
        _ = try MarketWidgetService.decode(invalidResponse, asset: emptyEthereum, fetchedAt: date)
      }
    }
    let sui = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sui--mainnet",
      contractAddress: "0x2::sui::SUI", isNative: true,
      requestTokenAddress: "0x2::sui::SUI", symbol: "", name: "")
    let suiResponse = json(#"{"code":0,"data":{"token":{"networkId":"sui--mainnet","address":"0x2::sui::SUI","isNative":true,"price":"0.9382729644825767"}}}"#)
    let suiQuote = try MarketWidgetService.decode(suiResponse, asset: sui, fetchedAt: date)
    expect(suiQuote.price == "0.9382729644825767", "Preserve the native SUI type-tag response")
    let addressOnlySui = try MarketWidgetService.decode(json(#"{"code":0,"data":{"token":{"address":"0x2::sui::SUI","price":"1"}}}"#), asset: sui, fetchedAt: date)
    expect(addressOnlySui.price == "1", "Preserve nonempty exact-address matching")
    let token = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--1",
      contractAddress: "0xAbC", isNative: false, symbol: "", name: "")
    let tokenResponse = json(#"{"code":0,"data":{"token":{"networkId":"evm--1","address":"0xabc","symbol":"TEST","name":"Test","price":"0.0001"}}}"#)
    let tokenQuote = try MarketWidgetService.decode(tokenResponse, asset: token, fetchedAt: date)
    expect(tokenQuote.asset.symbol == "TEST" && tokenQuote.change24h == nil, "Populate metadata and keep missing percent unavailable")
    let otherNetwork = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--10",
      contractAddress: "0xAbC", isNative: false, symbol: "", name: "")
    rejects("Cross-network quote must fail") { _ = try MarketWidgetService.decode(tokenResponse, asset: otherNetwork, fetchedAt: date) }
    let bitcoinWatchlist = MarketWidgetConfiguration(schemaVersion: 1, assets: [bitcoin], greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(bitcoinWatchlist), as: UTF8.self))
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: bitcoin))
    _ = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist))
    try store.saveQuote(quote)
    expect(store.quote(for: bitcoin)?.fetchedAt == date, "Cache preserves last successful fetch time")
    try store.saveQuote(MarketWidgetQuote(asset: bitcoin, price: "1", change24h: nil, fetchedAt: date.addingTimeInterval(-60)))
    expect(store.quote(for: bitcoin)?.price == quote.price, "Older parallel request cannot overwrite newer cache")
    let config = MarketWidgetConfiguration(schemaVersion: 1, assets: [ethereum], greenUp: false, locale: "zh-CN")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(config), as: UTF8.self))
    expect(store.quote(for: bitcoin) == nil, "Changing watchlist prunes removed public identities")
    rejects("Late request for removed identity cannot repopulate cache") { try store.saveQuote(quote) }
    let now = Date()
    let nowSeconds = Int(now.timeIntervalSince1970)
    let chartRows = (0..<24).map { index in
      let close = index.isMultiple(of: 2) ? "\"1e-5\"" : "0.00002"
      return "{\"t\":\(nowSeconds - (23 - index) * 3600 - 300),\"c\":\(close)}"
    }
    let chartResponse = json("{\"code\":0,\"data\":{\"points\":[\((chartRows + [chartRows.last!]).joined(separator: ","))]}}")
    let chart = try MarketWidgetService.decodeChart(chartResponse, asset: bitcoin, now: now)
    expect(chart.count == 24 && chart[0].value == 0.00001, "Decode scientific and numeric closes and deduplicate timestamps")
    rejects("A single point cannot invent a chart") {
      _ = try MarketWidgetService.decodeChart(json("{\"code\":0,\"data\":{\"points\":[{\"t\":\(nowSeconds),\"c\":1}]}}"), asset: bitcoin, now: now)
    }
    let dayRows = (0..<200).map { index in
      "{\"t\":\(nowSeconds - (200 - index) * 300),\"c\":\(index == 0 ? 60_870.50 : 61_000)}"
    }
    let dayResponse = json("{\"code\":0,\"data\":{\"points\":[\(dayRows.joined(separator: ","))]}}")
    let day = try MarketWidgetService.decodeChart(dayResponse, asset: bitcoin, now: now)
    expect(day.count == 24 && day.first?.value == 60_870.50 && day.last?.value == 61_000,
      "Downsampling the App's 5-minute series preserves its opening price")
    let dailyQuote = MarketWidgetQuote(asset: bitcoin, price: "61222.40", change24h: "2.55402",
      fetchedAt: now, chart: day, chartFetchedAt: now, chartUsesSimpleDay: true)
    expect(dailyQuote.plotPoints?.first?.value == 60_870.50
      && dailyQuote.plotPoints?.last?.value == 61_222.40,
      "A capped five-minute response keeps the App's day series visible and pins the live price")
    expect(dailyQuote.plotPoints?.count == MarketWidgetQuote.maxPlotPoints,
      "Appending the live price keeps the drawn curve within the point cap")
    let cachedRows = (0..<96).map { index in
      MarketWidgetChartPoint(timestamp: Double(nowSeconds - (96 - index) * 300 - 300), value: index == 0 ? 60_870.50 : 61_000)
    }
    let cachedQuote = MarketWidgetQuote(asset: bitcoin, price: "61222.40", change24h: "2.55402",
      fetchedAt: now, chart: cachedRows, chartFetchedAt: now, chartUsesSimpleDay: true)
    expect(cachedQuote.plotPoints?.count == MarketWidgetQuote.maxPlotPoints
      && cachedQuote.plotPoints?.first?.value == 60_870.50 && cachedQuote.plotPoints?.last?.value == 61_222.40,
      "A cached 96-point curve is drawn within the cap with its opening and live prices")
    let nativeBtc = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "btc--0",
      contractAddress: "", isNative: true, symbol: "BTC", name: "Bitcoin")
    let nativeRows = (0..<199).map { "{\"t\":\(nowSeconds - 15 - (199 - $0) * 300),\"c\":\($0 == 198 ? 47_887.9 : 47_800)}" }
      + ["{\"t\":\(nowSeconds - 15),\"c\":47575.4}"]
    let nativeChart = try MarketWidgetService.decodeChart(
      json("{\"code\":0,\"data\":{\"points\":[\(nativeRows.joined(separator: ","))]}}"), asset: nativeBtc, now: now)
    expect(nativeChart.count == 24 && nativeChart.last?.value == 47_887.9, "Decode drops open trailing buckets before downsampling")
    let healed = MarketWidgetQuote(asset: nativeBtc, price: "47893", change24h: "0.05", fetchedAt: now, chart: [
      .init(timestamp: Double(nowSeconds - 615), value: 47_880),
      .init(timestamp: Double(nowSeconds - 315), value: 47_887.9),
      .init(timestamp: Double(nowSeconds - 15), value: 47_575.4),
    ], chartFetchedAt: now, chartUsesSimpleDay: true).plotPoints
    let olderPrice = MarketWidgetQuote(asset: nativeBtc, price: "47000", change24h: "-1",
      fetchedAt: now.addingTimeInterval(-120), chart: nativeChart, chartFetchedAt: now, chartUsesSimpleDay: true)
    expect(healed?.count == 3 && healed?[1].value == 47_887.9 && healed?.last?.value == 47_893
      && olderPrice.plotPoints?.last?.value == 47_887.9,
      "Plot points strip cached open tail buckets and reject quotes earlier than the last candle close")
    let withExpiredChart = dailyQuote.withFreshChart(at: now.addingTimeInterval(3600))
    expect(withExpiredChart.chart == nil && withExpiredChart.change24h == "2.55402",
      "The fetched day change is available independently of the chart")
    let chartRequest = try MarketWidgetService.chartRequest(for: sui, locale: "zh-CN", now: now)
    let chartQuery = URLComponents(url: chartRequest.url!, resolvingAgainstBaseURL: false)!.queryItems!
    expect(chartRequest.url!.path == "/utility/v2/market/token/kline", "Token curve uses the verified endpoint")
    expect(chartQuery.first { $0.name == "timeFrom" }?.value == String(nowSeconds - 86400), "Chart requests 24 hours in epoch seconds")
    expect(chartQuery.first { $0.name == "interval" }?.value == "5m", "Token charts use the App's five-minute buckets")
    let assetRequest = try MarketWidgetService.chartRequest(for: bitcoin, locale: "en-US", now: now)
    let assetQuery = URLComponents(url: assetRequest.url!, resolvingAgainstBaseURL: false)!.queryItems!
    expect(assetRequest.url!.path == "/utility/v1/market/asset/kline"
      && assetQuery.first { $0.name == "timeFrom" }?.value == String(nowSeconds - 86100),
      "Asset charts use the same sub-day window as the App to get five-minute buckets")
    let trending = try MarketWidgetService.decodeTrending(json(#"{"code":0,"data":[{"network":"btc--0","address":"","isNative":true,"symbol":"BTC","name":"Bitcoin","logoUrl":"https://coin-images.coingecko.com/coins/images/1/small/bitcoin.png?1"},{"network":"evm--1","address":"","isNative":true,"symbol":"ETH","name":"Ethereum"}]}"#), fetchedAt: now)
    expect(trending.assets.count == 2 && trending.assets[0].contractAddress == "", "Trending preserves public native token identities")
    expect(MarketWidgetService.validIconURL(trending.assets[0].logoURL) != nil, "Allow official CDN image query strings")
    expect(MarketWidgetService.validIconURL("http://coin-images.coingecko.com/coin.png") == nil, "Reject insecure icons")
    expect(MarketWidgetService.validIconURL("https://coin-images.coingecko.com.attacker.invalid/coin.png") == nil, "Reject deceptive icon hosts")
    try store.saveTrending(trending)
    try store.rememberHotAsset(trending.assets[0])
    let hotQuote = MarketWidgetQuote(asset: trending.assets[0], price: "80000", change24h: "1", fetchedAt: now,
      chart: chart, chartFetchedAt: now)
    try store.saveQuote(hotQuote)
    expect(store.quote(for: trending.assets[0], now: now.addingTimeInterval(3599))?.chart?.count == 24,
           "A recent cached daily chart remains available during an outage")
    let expired = store.quote(for: trending.assets[0], now: now.addingTimeInterval(3600))
    expect(expired?.chart == nil && expired?.chartFetchedAt == nil,
           "An outage cannot display a chart after its independent one-hour freshness limit")
    expect(expired?.price == hotQuote.price && expired?.fetchedAt == hotQuote.fetchedAt,
           "Chart expiry preserves the last price and its original timestamp")
    let oldChart = chart.map { MarketWidgetChartPoint(timestamp: $0.timestamp - 3 * 86400, value: $0.value) }
    let oldQuote = MarketWidgetQuote(asset: trending.assets[1], price: "2000", change24h: "-1",
      fetchedAt: now.addingTimeInterval(-3 * 86400), chart: oldChart, chartFetchedAt: now.addingTimeInterval(-3 * 86400))
    try store.saveQuote(oldQuote)
    expect(store.quote(for: trending.assets[1], now: now)?.chart == nil && store.quote(for: trending.assets[1], now: now)?.price == "2000",
           "A multi-day offline cache keeps its price without showing an old 24-hour chart")
    try store.saveTrending(MarketWidgetCatalog(assets: [trending.assets[1]], fetchedAt: now))
    expect(store.quote(for: trending.assets[0]) != nil, "A chosen Hot Coin keeps its cached data after leaving the ranking")
    try store.saveIcon(Data([1, 2, 3]), for: trending.assets[0])
    let masked = MarketWidgetConfiguration(schemaVersion: 1, assets: [], greenUp: true, locale: "en-US", privacyMasked: true)
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(masked), as: UTF8.self))
    expect(store.assets(for: .hot).isEmpty && store.assets(for: .watchlist).isEmpty, "Privacy masks both data sources")
    expect(store.quote(for: trending.assets[0]) == nil && store.icon(for: trending.assets[0]) == nil, "Privacy removes quote/chart/icon caches")
    expect(store.trending() == nil, "Privacy clears cached catalog")
    rejects("Late quote cannot repopulate masked storage") { try store.saveQuote(hotQuote) }
    rejects("Late icon cannot repopulate masked storage") { try store.saveIcon(Data([1, 2, 3]), for: trending.assets[0]) }
    rejects("Late catalog cannot repopulate masked storage") { try store.saveTrending(trending) }
    rejects("Masked widget cannot restore a saved hot identity") { try store.rememberHotAsset(trending.assets[0]) }
    try json("broken").write(to: directory.appendingPathComponent("configuration-v1.json"))
    expect(store.configuration().configuration == nil, "Corrupt on-disk configuration is not treated as an empty watchlist")
    do {
      _ = try store.editorState()
      preconditionFailure("An unavailable configuration must surface a retryable editor error")
    } catch MarketWidgetError.invalidConfiguration { checks += 1 }
    try checkProfiles()
    try checkDesktopSettings()
    try await checkEditorMetadata()
    try await checkTrendingMetadata()
    try await checkFollowupRequests(chartResponse: chartResponse)
    try await checkQuoteRequests(chartResponse: chartResponse)
    try await checkTimelineRequests(chartResponse: chartResponse)
    try await checkLockScreenCatalog()
    try await checkNonblockingLockScreenSuggestions()
    try testManualSlots()
    try testAppChartMode()
    try testProDetailFallback()
    print("PASS: \(checks) market widget data checks")
  }

  private static func testAppChartMode() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let asset = MarketWidgetAsset.defaults[0]
    let now = Date(timeIntervalSince1970: floor(Date().timeIntervalSince1970))
    let config = MarketWidgetConfiguration(schemaVersion: 1, assets: [asset], greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(config), as: UTF8.self))
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: asset))
    let chart = [
      MarketWidgetChartPoint(timestamp: now.timeIntervalSince1970 - 86_400, value: 50),
      MarketWidgetChartPoint(timestamp: now.timeIntervalSince1970 - 300, value: 55),
    ]
    try store.saveQuote(MarketWidgetQuote(asset: asset, price: "90", change24h: "2",
      fetchedAt: now, chart: chart, chartFetchedAt: now, chartUsesSimpleDay: true))
    func sync(_ mode: MarketWidgetChartMode, price: String, change: String,
              detailAt: Date? = nil, fetchedAt: Date? = nil) throws -> Bool {
      let quote = MarketWidgetQuote(asset: asset, price: price, change24h: change,
        fetchedAt: fetchedAt ?? now, isDetailQuote: nil, chartMode: mode, detailFetchedAt: detailAt)
      let encoder = JSONEncoder()
      encoder.dateEncodingStrategy = .millisecondsSince1970
      let value = try encoder.encode(quote)
      return try store.syncQuote(json: "{\"currency\":\"usd\",\"quote\":\(String(decoding: value, as: UTF8.self))}") == quote.asset.id
    }
    func rendered() -> MarketWidgetQuote? {
      MarketWidgetEntry.snapshot(isWatchlist: false, store: MarketWidgetStore(directory: directory)).rows.first?.quote
    }
    expect(tryValue { try store.setChartMode(.simple) } == true, "Persisting a different App mode requests a refresh")
    expect(rendered()?.price == "90" && rendered()?.change24h == "80",
      "Simple mode pairs the current detail price with the day opening, not the historical closing price")
    let withoutChart = store.quoteSnapshot(for: asset, fallback: nil, mode: .simple, at: now)
      .quote(at: now.addingTimeInterval(MarketWidgetQuote.chartLifetime))
    expect(withoutChart?.price == "90" && withoutChart?.change24h == "2",
      "An unavailable day chart preserves both fields from the detail quote")
    expect(tryValue { try sync(.simple, price: "110", change: "10") } == true
      && tryValue { try sync(.pro, price: "130", change: "2", detailAt: now.addingTimeInterval(-20)) } == true,
      "Store App chart pairs by mode, independent of the standalone quote")
    expect(rendered()?.price == "110" && rendered()?.change24h == "10" && rendered()?.chart?.first?.value == 50,
      "Simple mode uses both fields from the App's day view and keeps the widget's day chart")
    expect(tryValue { try store.setChartMode(.pro) } == true && MarketWidgetStore(directory: directory).chartMode() == .pro,
      "WidgetKit can reload using the latest mode across processes")
    expect(rendered()?.price == "130" && rendered()?.change24h == "2",
      "Switching to Pro immediately selects its title price and rolling day change")
    expect(tryValue { try sync(.pro, price: "130", change: "3", detailAt: now.addingTimeInterval(-10)) } == true
      && rendered()?.change24h == "3",
      "A newer detail response can update the Pro percentage without waiting for another price tick")
    expect(tryValue { try sync(.pro, price: "130", change: "2", detailAt: now.addingTimeInterval(-20)) } == false,
      "An out-of-order detail response cannot revert the Pro percentage")
    let lockSnapshot = MarketLockScreenTimeline.snapshot(assets: [asset], isWatchlist: false, store: store, at: now)
    let timeline = MarketLockScreenTimeline.result(lockSnapshot, includingChart: false, store: store)
    let expiry = now.addingTimeInterval(MarketWidgetQuote.appQuoteLifetime)
    expect(timeline.entries.first?.rows.first?.quote?.price == "130"
      && timeline.entries.first { $0.date == expiry }?.rows.first?.quote?.price == "90",
      "The Lock Screen schedules a switch to the provider quote when the app quote expires")
    let expired = store.quoteSnapshot(for: asset, fallback: nil, mode: .pro, at: now)
      .quote(at: now.addingTimeInterval(301))
    expect(expired?.price == "90" && expired?.change24h == "2", "A stale Pro title falls back to the standalone detail pair")
    let captured = MarketWidgetTimelineQuotes(base: lockSnapshot, store: store)
    let later = now.addingTimeInterval(20)
    expect(tryValue { try sync(.pro, price: "140", change: "4", fetchedAt: later) } == true,
      "The App can publish another quote after the timeline captures its sources")
    _ = try store.setChartMode(.simple)
    expect(captured.appQuoteExpiryDates == [expiry]
      && captured.entry(at: later).rows.first?.quote?.price == "130"
      && captured.entry(at: expiry).rows.first?.quote?.price == "90",
      "The captured quotes and mode determine both the expiry dates and what future entries show")
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"privacyMasked":true,"greenUp":true,"locale":"en-US"}"#)
    expect(store.quoteSnapshot(for: asset, fallback: nil, mode: .pro, at: now).quote(at: now) == nil,
      "Privacy masking clears cached App chart pairs")
  }

  private static func testProDetailFallback() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let assets = Array(MarketWidgetAsset.defaults.prefix(2))
    let now = Date(timeIntervalSince1970: floor(Date().timeIntervalSince1970))
    let config = MarketWidgetConfiguration(schemaVersion: 1, assets: assets, greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(config), as: UTF8.self))
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .millisecondsSince1970
    func sync(_ quote: MarketWidgetQuote) throws -> Bool {
      let value = try encoder.encode(quote)
      return try store.syncQuote(json: "{\"currency\":\"usd\",\"quote\":\(String(decoding: value, as: UTF8.self))}") == quote.asset.id
    }
    let fallbackAt = now.addingTimeInterval(-20)
    for asset in assets {
      _ = try sync(MarketWidgetQuote(asset: asset, price: "100", change24h: "2", fetchedAt: now.addingTimeInterval(-80),
        isDetailQuote: nil, chartMode: .pro))
    }
    let offline = assets[0]
    let updated = assets[1]
    try store.saveQuote(MarketWidgetQuote(asset: updated, price: "120", change24h: "5", fetchedAt: now))
    for asset in assets {
      expect(tryValue { try sync(MarketWidgetQuote(asset: asset, price: "110", change24h: "4", fetchedAt: fallbackAt,
        proFallbackAt: fallbackAt)) } == true, "The ordinary cache records a Pro fallback even if its price is older")
    }
    let offlineQuote = store.quoteSnapshot(for: offline, fallback: nil, mode: .pro, at: now)
      .quote(at: now.addingTimeInterval(MarketWidgetQuote.appQuoteLifetime))
    expect(offlineQuote?.price == "110" && offlineQuote?.change24h == "4",
      "The App detail pair remains available offline after the previous chart quote expires")
    let latestDetail = store.quoteSnapshot(for: updated, fallback: nil, mode: .pro, at: now).quote(at: now)
    expect(latestDetail?.price == "120" && latestDetail?.change24h == "5",
      "A previously accepted newer provider pair wins when the Pro chart has fallen back")
    try store.saveQuote(MarketWidgetQuote(asset: offline, price: "125", change24h: "6", fetchedAt: now))
    let refreshedDetail = store.quoteSnapshot(for: offline, fallback: nil, mode: .pro, at: now).quote(at: now)
    expect(refreshedDetail?.price == "125", "A native refresh preserves the Pro fallback observation")
    _ = try sync(MarketWidgetQuote(asset: offline, price: "130", change24h: "6", fetchedAt: now,
      isDetailQuote: nil, chartMode: .pro))
    let resumed = store.quoteSnapshot(for: offline, fallback: nil, mode: .pro, at: now).quote(at: now)
    expect(resumed?.price == "130", "A live Pro tick newer than the fallback restores chart priority")
  }

  private static func testAppQuoteSync() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let asset = MarketWidgetAsset.defaults[0]
    let now = Date()
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(MarketWidgetConfiguration(
      schemaVersion: 1, assets: [asset], greenUp: true, locale: "en-US")), as: UTF8.self))
    let points = (0..<24).map { MarketWidgetChartPoint(timestamp: now.timeIntervalSince1970 - Double(23 - $0) * 3600, value: 100) }
    try store.saveQuote(MarketWidgetQuote(asset: asset, price: "500", change24h: "50",
      fetchedAt: now, isDetailQuote: nil))
    expect(store.quote(for: asset) == nil, "A cached quote from before the source marker cannot suppress a detail request")
    let offline = MarketLockScreenTimeline.snapshot(assets: [asset], isWatchlist: false, store: store, at: now)
      .usingChartMode(in: store)
    expect(offline.rows.first?.quote?.price == "500" && offline.rows.first?.quote?.fetchedAt == now,
      "An identity-matched pre-upgrade quote remains available offline with its original observation time")
    let nativeSOL = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101", contractAddress: "",
      isNative: true, symbol: "SOL", name: "Solana")
    try store.rememberLockScreenAssets([nativeSOL])
    try store.saveQuote(MarketWidgetQuote(asset: nativeSOL, price: "500", change24h: "50",
      fetchedAt: now, isDetailQuote: nil))
    expect(store.quote(for: nativeSOL, allowLegacy: true) == nil,
      "An unmarked empty-address native quote is excluded even when offline")
    try store.saveQuote(MarketWidgetQuote(asset: asset, price: "100", change24h: "1",
      fetchedAt: now.addingTimeInterval(-20), chart: points, chartFetchedAt: now.addingTimeInterval(-20)))
    var payload: [String: Any] = ["currency": "usd", "quote": [
      "asset": try JSONSerialization.jsonObject(with: JSONEncoder().encode(asset)),
      "price": "105", "change24h": "2", "fetchedAt": now.addingTimeInterval(-5).timeIntervalSince1970 * 1000]]
    func sync() throws -> Bool {
      try store.syncQuote(json: String(decoding: JSONSerialization.data(withJSONObject: payload), as: UTF8.self)) == asset.id
    }
    expect(tryValue { try sync() } == false, "An old bridge payload may contain a live chart price")
    guard var quoteInput = payload["quote"] as? [String: Any] else { preconditionFailure("Missing App quote") }
    quoteInput["isDetailQuote"] = true
    payload["quote"] = quoteInput
    expect(tryValue { try sync() } == true, "A fresh App detail response updates both quote fields")
    expect(store.quote(for: asset)?.price == "105" && store.quote(for: asset)?.change24h == "2"
      && store.quote(for: asset)?.chart?.count == 24, "A new quote pair preserves the 1-day chart")
    expect(tryValue { try sync() } == false, "Duplicate App observations do not spend timeline reloads")
    try store.saveQuote(MarketWidgetQuote(asset: asset, price: "90", change24h: "-1", fetchedAt: now.addingTimeInterval(-10)))
    expect(store.quote(for: asset)?.price == "105" && store.quote(for: asset)?.change24h == "2",
      "A native request started earlier cannot overwrite either field in the App quote")
    quoteInput["change24h"] = "3"
    quoteInput["fetchedAt"] = now.addingTimeInterval(-1).timeIntervalSince1970 * 1000
    payload["quote"] = quoteInput
    expect(tryValue { try sync() } == true && store.quote(for: asset)?.change24h == "3",
      "A new detail snapshot refreshes the day change even when its price is unchanged")
    quoteInput["price"] = "106"
    quoteInput["change24h"] = nil
    quoteInput["fetchedAt"] = now.timeIntervalSince1970 * 1000
    payload["quote"] = quoteInput
    expect(tryValue { try sync() } == true && store.quote(for: asset)?.price == "106"
      && store.quote(for: asset)?.change24h == nil,
      "A newer response with an unavailable change updates the price and clears the previous statistic")
    payload["currency"] = "eur"
    rejects("Converted prices cannot be labeled USD") { _ = try sync() }
    payload["currency"] = "usd"
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"privacyMasked":true,"greenUp":true,"locale":"en-US"}"#)
    expect(tryValue { try sync() } == false && store.quote(for: asset) == nil,
      "An in-flight bridge write cannot restore prices after privacy masking")
  }

  private static func checkNonblockingLockScreenSuggestions() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    let local = MarketWidgetConfiguration(schemaVersion: 1, assets: [bitcoin], greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(local), as: UTF8.self))
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let service = MarketWidgetService(store: store, session: session)
    let requestStarted = DispatchSemaphore(value: 0)
    let releaseRequest = DispatchSemaphore(value: 0)
    let suggestionsReturned = DispatchSemaphore(value: 0)
    MarketWidgetTestURLProtocol.configure { request in
      precondition(request.url?.path == "/utility/v2/market/trending")
      requestStarted.signal()
      guard releaseRequest.wait(timeout: .now() + 5) == .success else { throw URLError(.timedOut) }
      return json(#"{"code":0,"data":[{"assetId":"eth","symbol":"ETH","name":"Ethereum"}]}"#)
    }
    let pending = Task {
      let assets = await service.suggestedAssets(locale: "en-US")
      suggestionsReturned.signal()
      return assets
    }
    let started = await semaphoreResult(requestStarted, timeout: 3)
    let returned = await semaphoreResult(suggestionsReturned, timeout: 0.5)
    releaseRequest.signal()
    let suggestions = await pending.value
    _ = try await service.trending(locale: "en-US")
    expect(started == .success && returned == .success,
           "Cached watchlist suggestions return while a hot-list request is still suspended")
    expect(suggestions.map(\.id) == [bitcoin.id],
           "The initial menu presents immediately available local candidates")
    expect(store.trending()?.assets.map(\.id) == [ethereum.id]
      && MarketWidgetTestURLProtocol.recordedPaths.count == 1,
           "The detached refresh updates shared hot suggestions through the existing deduplicated request")
    let refreshed = await service.suggestedAssets(locale: "en-US")
    expect(refreshed.map(\.id) == [bitcoin.id, ethereum.id],
           "The next suggestion query includes the refreshed catalog without replacing watchlist order")

    let emptyDirectory = directory.appendingPathComponent("first-launch")
    let emptyStore = MarketWidgetStore(directory: emptyDirectory)
    let emptyService = MarketWidgetService(store: emptyStore, session: session)
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    let fallback = await emptyService.suggestedAssets(locale: "en-US")
    expect(fallback.map(\.id) == MarketWidgetAsset.defaults.map(\.id),
           "A first launch with no cache falls back to public defaults after a failed catalog request")
  }

  private static func semaphoreResult(_ semaphore: DispatchSemaphore, timeout: TimeInterval) async -> DispatchTimeoutResult {
    await withCheckedContinuation { continuation in
      DispatchQueue.global().async {
        continuation.resume(returning: semaphore.wait(timeout: .now() + timeout))
      }
    }
  }

  private static func checkLockScreenCatalog() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    func configure(_ assets: [MarketWidgetAsset] = [], masked: Bool = false) throws {
      let value = MarketWidgetConfiguration(schemaVersion: 1, assets: assets, greenUp: true,
        locale: "en-US", privacyMasked: masked)
      try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(value), as: UTF8.self))
    }
    try configure([bitcoin])
    try store.saveTrending(MarketWidgetCatalog(assets: [bitcoin, ethereum], fetchedAt: Date()))
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let service = MarketWidgetService(store: store, session: session)
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    let suggestions = await service.suggestedAssets(locale: "en-US")
    expect(suggestions.map(\.id) == [bitcoin.id, ethereum.id],
           "Suggestions keep watchlist order and deduplicate exact hot identities")
    expect(MarketWidgetTestURLProtocol.recordedPaths.isEmpty,
           "Cached suggestions do not fetch per-candidate prices, charts or metadata")
    let catalog = json(#"{"code":0,"data":[{"assetId":"business-btc","symbol":"BTC","name":"Bitcoin"},{"assetId":"business-btc","symbol":"BTC","name":"Bitcoin duplicate"},{"network":"evm--1","address":"0xabc","isNative":false,"symbol":"USD","name":"Ethereum token"},{"network":"evm--10","address":"0xabc","isNative":false,"symbol":"USD","name":"Optimism token"},{"network":"sol--101","address":"","isNative":true,"symbol":"SOL","name":"Solana"},{"stockId":"stock","assetId":"stock","symbol":"STOCK","name":"Stock listing"},{"perpsCoin":"BTC","assetId":"perp","symbol":"BTC","name":"Perpetual"},{"network":"evm--1","address":"../bad address","symbol":"BAD","name":"Invalid identity"}]}"#)
    let decoded = try MarketWidgetService.decodeSearch(catalog)
    expect(decoded.count == 5 && decoded[0].assetId == "business-btc" && decoded[4].stockId == "STOCK",
           "Search retains asset and stock identities while removing duplicates, perps and invalid identities")
    expect(decoded[1].id != decoded[2].id && decoded[1].displaySymbol == decoded[2].displaySymbol,
           "Same-symbol, same-address tokens remain distinct across networks")
    expect(decoded[3].isNative == true && decoded[3].requestTokenAddress == "",
           "Search preserves the API's native address representation")
    expect(tryValue { try MarketWidgetService.decodeSearch(json(#"{"code":0,"data":[]}"#)) }?.isEmpty == true,
           "An empty search is valid rather than an invented default result")
    rejects("Business errors cannot become successful empty searches") {
      _ = try MarketWidgetService.decodeSearch(json(#"{"code":1,"data":[]}"#))
    }
    let many = Array(repeating: #"{"assetId":"btc","symbol":"BTC","name":"Bitcoin"}"#, count: 101).joined(separator: ",")
    rejects("Search decoding rejects an unbounded result set") {
      _ = try MarketWidgetService.decodeSearch(json("{\"code\":0,\"data\":[\(many)]}"))
    }
    MarketWidgetTestURLProtocol.configure { request in
      let components = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!
      precondition(["/utility/v2/market/search", "/utility/v1/stocks/search"].contains(components.path))
      precondition(components.queryItems == [URLQueryItem(name: "query", value: "BTC & ETH")])
      precondition(request.value(forHTTPHeaderField: "X-Onekey-Request-Currency") == "usd")
      precondition(request.value(forHTTPHeaderField: "X-Onekey-Request-Locale") == "en-US")
      Thread.sleep(forTimeInterval: 0.03)
      return components.path == "/utility/v1/stocks/search" ? json(#"{"code":0,"data":{"items":[]}}"#) : catalog
    }
    async let firstSearch = service.search(query: "  BTC & ETH  ", locale: "en-US")
    async let secondSearch = service.search(query: "BTC & ETH", locale: "en-US")
    let results = try await (firstSearch, secondSearch)
    expect(results.0.map(\.id) == decoded.map(\.id) && results.1.map(\.id) == decoded.map(\.id),
           "Concurrent searches return normalized entities without losing identity")
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2,
           "Concurrent identical queries share one request per market data source")
    let catalogURL = directory.appendingPathComponent("lock-screen-catalog-v1.json")
    let previousModificationDate = Date(timeIntervalSince1970: 100)
    try FileManager.default.setAttributes([.modificationDate: previousModificationDate], ofItemAtPath: catalogURL.path)
    _ = try await service.search(query: "BTC & ETH", locale: "en-US")
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2, "Repeated search uses the short-lived cache")
    let catalogAttributes = try FileManager.default.attributesOfItem(atPath: catalogURL.path)
    expect(catalogAttributes[.modificationDate] as? Date == previousModificationDate,
           "An identical search cache hit does not rewrite the public metadata catalog")
    expect(!store.permitsRequests(for: decoded[0]), "Merely appearing in a search does not register a selected asset")
    let identity = MarketWidgetAsset(kind: decoded[0].kind, assetId: decoded[0].assetId,
      chainId: decoded[0].chainId, contractAddress: decoded[0].contractAddress,
      isNative: decoded[0].isNative, requestTokenAddress: decoded[0].requestTokenAddress, symbol: "", name: "")
    let restoredCandidate = MarketWidgetStore(directory: directory).assetWithMetadata(identity)
    expect(restoredCandidate == decoded[0] && store.lockScreenAsset(id: identity.id) == nil
      && store.quote(for: identity) == nil,
           "An identity-only entity restores display metadata across processes before selection or a quote request")
    let canceled = Task { try await service.search(query: "canceled-prefix", locale: "en-US") }
    canceled.cancel()
    do { _ = try await canceled.value; preconditionFailure("Canceled search must stop") }
    catch { checks += 1 }
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2, "Canceled prefixes never start an API request")

    try store.rememberLockScreenAssets([identity])
    expect(store.lockScreenAsset(id: decoded[0].id) == decoded[0] && store.permitsRequests(for: decoded[0]),
           "An identity-only selection retains searched metadata outside the watchlist and hot ranking")
    try store.saveQuote(MarketWidgetQuote(asset: decoded[0], price: "12", change24h: nil, fetchedAt: Date()))
    let extra = (0..<40).map { index in
      MarketWidgetAsset(kind: .asset, assetId: "extra\(index)", chainId: nil, contractAddress: nil,
        isNative: nil, symbol: "X\(index)", name: "Extra \(index)")
    }
    try store.rememberLockScreenAssets(extra)
    try configure([])
    try store.saveTrending(MarketWidgetCatalog(assets: [ethereum], fetchedAt: Date()))
    expect(store.lockScreenAsset(id: decoded[0].id) != nil && store.quote(for: decoded[0])?.price == "12",
           "More than twenty other selections and removal from source lists do not invalidate a lock-screen choice")
    expect(MarketWidgetStore(directory: directory).lockScreenAsset(id: decoded[0].id) != nil,
           "Independent app and extension store instances can restore the same selected identity")
    for batch in 0..<3 {
      let more = (0..<100).map { index in
        MarketWidgetAsset(kind: .asset, assetId: "batch\(batch)-\(index)", chainId: nil, contractAddress: nil,
          isNative: nil, symbol: "B", name: "Bounded selection")
      }
      try store.rememberLockScreenAssets(more)
    }
    let registry = try Data(contentsOf: directory.appendingPathComponent("lock-screen-assets-v1.json"))
    let stored = try JSONSerialization.jsonObject(with: registry) as! [String: Any]
    expect((stored["assets"] as? [Any])?.count == 256, "The shared selection cache remains bounded")
    expect(store.lockScreenAsset(id: decoded[0].id) == nil, "The bounded cache can evict an old public identity")
    try store.rememberLockScreenAssets([decoded[0]])
    expect(store.lockScreenAsset(id: decoded[0].id) == decoded[0] && store.permitsRequests(for: decoded[0]),
           "An intent carrying its full asset can restore a selection evicted from the bounded cache")

    let publicCatalog = try Data(contentsOf: catalogURL)
    MarketWidgetTestURLProtocol.configure { _ in
      try configure([], masked: true)
      return catalog
    }
    do {
      _ = try await service.search(query: "mask-during-request", locale: "en-US")
      preconditionFailure("Privacy enabled during a request must discard search results")
    } catch { checks += 1 }
    expect(store.lockScreenAsset(id: decoded[0].id) == nil && !store.permitsRequests(for: decoded[0]),
           "Privacy mode clears registered lock-screen choices and disallows their requests")
    expect(!FileManager.default.fileExists(atPath: catalogURL.path),
           "Privacy mode removes public picker metadata along with selected identities")
    try publicCatalog.write(to: catalogURL)
    expect(store.assetWithMetadata(identity).name.isEmpty && store.assetWithMetadata(identity).symbol.isEmpty,
           "A leftover public catalog cannot reveal metadata while widgets are masked")
    rejects("A late search cannot restore candidate metadata while privacy mode is enabled") {
      try store.cacheLockScreenCandidates(decoded)
    }
    rejects("A late entity resolution cannot restore selections while privacy mode is enabled") {
      try store.rememberLockScreenAssets([decoded[0]])
    }
    let requestsBeforeMaskedSuggestions = MarketWidgetTestURLProtocol.recordedPaths.count
    let maskedSuggestions = await service.suggestedAssets(locale: "en-US")
    expect(maskedSuggestions.isEmpty && MarketWidgetTestURLProtocol.recordedPaths.count == requestsBeforeMaskedSuggestions,
           "Masked suggestions cannot reveal cached identities or start requests")
    try configure([])
    MarketWidgetTestURLProtocol.configure { request in
      request.url?.path == "/utility/v1/stocks/search" ? json(#"{"code":0,"data":{"items":[]}}"#) : catalog
    }
    _ = try await service.search(query: "BTC & ETH", locale: "en-US")
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2,
           "An observed privacy transition clears the in-memory search cache")
    for batch in 0..<3 {
      let candidates = (0..<100).map { index in
        MarketWidgetAsset(kind: .asset, assetId: "catalog\(batch)-\(index)", chainId: nil, contractAddress: nil,
          isNative: nil, symbol: "C", name: "Candidate")
      }
      try store.cacheLockScreenCandidates(candidates)
    }
    var catalogObject = try JSONSerialization.jsonObject(with: Data(contentsOf: catalogURL)) as! [String: Any]
    expect((catalogObject["assets"] as? [Any])?.count == 256,
           "Public picker metadata stays bounded independently of selected assets")
    let candidateIdentity = MarketWidgetAsset(kind: .asset, assetId: "catalog2-99", chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "", name: "")
    expect(store.assetWithMetadata(candidateIdentity).name == "Candidate" && !store.permitsRequests(for: candidateIdentity),
           "Catalog-only identities remain displayable without gaining quote request permission")
    catalogObject["schemaVersion"] = 2
    try JSONSerialization.data(withJSONObject: catalogObject).write(to: catalogURL)
    expect(store.assetWithMetadata(candidateIdentity).name.isEmpty,
           "An incompatible picker catalog fails closed without returning stale metadata")
  }

  private static func checkProfiles() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    func configure(_ assets: [MarketWidgetAsset], masked: Bool = false) throws {
      let configuration = MarketWidgetConfiguration(schemaVersion: 1, assets: assets,
        greenUp: true, locale: "en-US", privacyMasked: masked)
      try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(configuration), as: UTF8.self))
    }
    func profileJSON(id: String? = nil, kind: String = "single", name: String = "My coin",
                     source: String = "watchlist", asset: MarketWidgetAsset? = nil) throws -> String {
      var value: [String: Any] = ["kind": kind, "name": name, "source": source]
      if let id { value["id"] = id }
      if let asset { value["asset"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(asset)) }
      return String(decoding: try JSONSerialization.data(withJSONObject: value), as: UTF8.self)
    }
    try configure([bitcoin, ethereum])
    try store.saveTrending(MarketWidgetCatalog(assets: [bitcoin, ethereum], fetchedAt: Date()))
    let profileFile = directory.appendingPathComponent("profiles-v1.json")
    let legacy = store.selection(kind: .single, legacySource: .watchlist, legacyAsset: ethereum)
    expect(legacy.profileID == nil && legacy.assets.first?.id == bitcoin.id,
           "Desktop defaults ignore obsolete per-instance coin selection")
    expect(store.selection(kind: .list, legacySource: .hot).assets == MarketWidgetAsset.defaults,
           "Unedited desktop lists show the fixed default coins, not the hot ranking")
    expect(!FileManager.default.fileExists(atPath: profileFile.path),
           "Resolving an unbound widget does not generate a profile or UUID")
    let first = try store.saveProfile(json: profileJSON(name: " BTC 1 ", asset: bitcoin))
    let second = try store.saveProfile(json: profileJSON(name: "BTC 2", asset: bitcoin))
    expect(first.id != second.id && first.id == first.id.lowercased() && first.name == "BTC 1",
           "Explicit creation generates independent canonical IDs even for identical selections")
    let beforeEdit = store.selection(kind: .single, profileID: first.id)
    let changed = try store.saveProfile(json: profileJSON(id: first.id.uppercased(), name: "ETH", asset: ethereum))
    expect(changed.id == first.id && changed.asset?.id == ethereum.id,
           "Uppercase bridge IDs update the canonical profile without creating a copy")
    expect(store.profile(id: second.id, kind: .single)?.asset?.id == bitcoin.id,
           "Editing one configuration never changes another identical configuration")
    let firstInstance = store.selection(kind: .single, profileID: first.id)
    let secondInstance = store.selection(kind: .single, profileID: first.id)
    expect(firstInstance == secondInstance && firstInstance.assets.first?.id == bitcoin.id,
           "Desktop instances ignore old bindings and use the last profile as migration fallback")
    expect(beforeEdit == firstInstance, "Editing an older profile does not replace the last migration fallback")
    let reopened = MarketWidgetStore(directory: directory)
    expect(reopened.profile(id: first.id, kind: .single) == changed,
           "Profile identity and content survive a fresh native store instance")
    let list = try store.saveProfile(json: profileJSON(kind: "list", name: "Market", source: "hot"))
    expect(store.selection(kind: .list, profileID: list.id).assets == MarketWidgetAsset.defaults,
           "Hot list profiles without pinned coins resolve to the fixed default coins")
    expect(store.profiles(kind: .single).count == 2 && store.profiles(kind: .list).count == 1,
           "System profile choices are filtered by widget kind")
    for invalidID in ["invalid", UUID().uuidString] {
      rejects("A supplied ID must identify an existing profile") {
        _ = try store.saveProfile(json: profileJSON(id: invalidID, asset: bitcoin))
      }
      let missing = store.selection(kind: .single, profileID: invalidID, legacySource: .hot, legacyAsset: bitcoin)
      expect(!missing.profileUnavailable && missing.assets.first?.id == bitcoin.id,
             "Invalid or missing old bindings cannot block shared desktop settings")
    }
    expect(store.selection(kind: .single, profileID: list.id).assets.first?.id == bitcoin.id,
           "A binding to another kind cannot override shared desktop settings")
    rejects("A profile kind is immutable") {
      _ = try store.saveProfile(json: profileJSON(id: first.id, kind: "list"))
    }
    for name in ["", "   ", String(repeating: "a", count: 41), "bad\nname"] {
      rejects("Invalid profile names fail") { _ = try store.saveProfile(json: profileJSON(name: name, asset: bitcoin)) }
    }
    rejects("Unknown sources fail") { _ = try store.saveProfile(json: profileJSON(source: "unknown", asset: bitcoin)) }
    rejects("Single profiles require a real selected asset") { _ = try store.saveProfile(json: profileJSON()) }
    rejects("List profiles cannot carry a hidden single-coin selection") {
      _ = try store.saveProfile(json: profileJSON(kind: "list", asset: bitcoin))
    }
    rejects("Bridge payload limits apply before decoding") {
      _ = try store.saveProfile(json: String(repeating: " ", count: 8193))
    }
    let unknown = MarketWidgetAsset(kind: .asset, assetId: "unlisted", chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "FAKE", name: "Fake")
    rejects("A caller cannot introduce an asset outside the actual source") {
      _ = try store.saveProfile(json: profileJSON(asset: unknown))
    }
    let forged = MarketWidgetAsset(kind: .asset, assetId: bitcoin.assetId, chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "FORGED", name: "Forged display name")
    let canonical = try store.saveProfile(json: profileJSON(id: second.id, asset: forged))
    expect(canonical.asset?.symbol == bitcoin.symbol && canonical.asset?.name == bitcoin.name,
           "Selected display metadata comes from native source data rather than bridge input")
    let enriched = MarketWidgetAsset(kind: .asset, assetId: bitcoin.assetId, chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "BTC", name: "Bitcoin enriched",
      logoURL: "https://coin-images.coingecko.com/bitcoin.png")
    try store.saveQuote(MarketWidgetQuote(asset: enriched, price: "80000", change24h: "1", fetchedAt: Date()))
    let editor = try store.editorState()
    expect(editor.watchlist.first?.name == enriched.name && editor.watchlist.first?.logoURL == enriched.logoURL,
           "Editor asset choices include verified quote display metadata")
    expect(editor.profiles.first { $0.id == second.id }?.asset?.name == enriched.name,
           "Editor profile selections also include verified quote display metadata")
    let hot = try store.saveProfile(json: profileJSON(name: "Hot BTC", source: "hot", asset: bitcoin))
    try store.saveTrending(MarketWidgetCatalog(assets: [ethereum], fetchedAt: Date()))
    let retained = try store.saveProfile(json: profileJSON(id: hot.id, name: "Retained BTC", source: "hot", asset: bitcoin))
    expect(retained.asset?.id == bitcoin.id && store.selection(kind: .single, profileID: hot.id).assets.first?.id == bitcoin.id,
           "An already-selected Hot Coin remains editable after leaving the ranking")
    rejects("Off-ranking coins cannot be introduced into a new Hot Coin profile") {
      _ = try store.saveProfile(json: profileJSON(source: "hot", asset: bitcoin))
    }
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: bitcoin))
    try configure([ethereum])
    let removed = store.selection(kind: .single, profileID: second.id)
    expect(removed.selectionUnavailable && removed.assets.isEmpty,
           "Removing the shared watchlist coin makes it unavailable rather than choosing a replacement")
    rejects("Removed watchlist coins cannot be resaved") {
      _ = try store.saveProfile(json: profileJSON(id: second.id, asset: bitcoin))
    }
    expect(store.permitsRequests(for: bitcoin), "An off-ranking Hot Coin profile keeps its own quote permission")
    let retainedQuote = MarketWidgetQuote(asset: bitcoin, price: "81000", change24h: "1", fetchedAt: Date())
    try store.saveQuote(retainedQuote)
    let profileCount = store.profiles().count
    try configure([], masked: true)
    let masked = try store.editorState()
    expect(masked.privacyMasked && masked.profiles.isEmpty && masked.settings.isEmpty && masked.watchlist.isEmpty && masked.hot.isEmpty,
           "Privacy exposes no profiles or asset choices through the native editor")
    expect(store.profiles().isEmpty && store.profile(id: hot.id, kind: .single) == nil,
           "Privacy also hides configuration names from system entity queries")
    let maskedSelection = store.selection(kind: .single, profileID: hot.id)
    expect(maskedSelection.assets.isEmpty && maskedSelection.profile == nil && maskedSelection != firstInstance,
           "A profile cannot bypass global privacy, including in-flight selection validation")
    do {
      _ = try store.saveProfile(json: profileJSON(id: hot.id, source: "hot", asset: bitcoin))
      preconditionFailure("Privacy must reject profile edits")
    } catch MarketWidgetError.privacyMasked { checks += 1 }
    rejects("A late profile quote cannot reintroduce masked data") { try store.saveQuote(retainedQuote) }
    try configure([ethereum])
    expect(store.profiles().count == profileCount && store.profile(id: hot.id, kind: .single)?.id == hot.id,
           "Unmasking preserves explicit profile IDs without silently recreating or reassigning them")
    let link = MarketWidgetEditorLink.url(profileID: first.id.uppercased(), kind: .single)!
    let query = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems
    expect(link.scheme == "onekey-wallet" && link.host == "market_widget_config"
      && query?.first?.name == "profileId" && query?.first?.value == first.id,
           "Bound gear links identify the canonical profile")
    let unboundLink = MarketWidgetEditorLink.url(profileID: nil, kind: .list)!
    expect(URLComponents(url: unboundLink, resolvingAgainstBaseURL: false)?.queryItems?.first?.value == "list",
           "Unbound gear links open creation with widget kind rather than inventing a profile")
    while store.profiles().count < 20 {
      _ = try store.saveProfile(json: profileJSON(kind: "list", name: "More", source: "watchlist"))
    }
    rejects("Profile count is bounded") { _ = try store.saveProfile(json: profileJSON(kind: "list")) }
    _ = try store.saveProfile(json: profileJSON(id: list.id, kind: "list", name: "Updated at capacity"))
    expect(store.profiles().count == 20, "Existing profiles remain editable at the creation limit")
    try json("broken").write(to: profileFile)
    rejects("Malformed storage must not be overwritten with a fresh profile list") {
      _ = try store.saveProfile(json: profileJSON(kind: "list"))
    }
    expect(tryValue { try Data(contentsOf: profileFile) } == json("broken"),
           "A failed edit preserves malformed storage for recovery")
  }

  private static func checkDesktopSettings() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    let settingsFile = directory.appendingPathComponent("desktop-settings-v1.json")
    let profileFile = directory.appendingPathComponent("profiles-v1.json")
    func configure(_ assets: [MarketWidgetAsset], masked: Bool = false) throws {
      let config = MarketWidgetConfiguration(schemaVersion: 1, assets: assets,
        greenUp: true, locale: "en-US", privacyMasked: masked)
      try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(config), as: UTF8.self))
    }
    let defaults = try store.editorState()
    expect(defaults.settings.count == 2 && defaults.settings.allSatisfy { $0.source == .hot },
           "First launch exposes both desktop settings without creating a profile")
    expect(store.selection(kind: .single).assets == [bitcoin]
      && store.selection(kind: .list).assets == MarketWidgetAsset.defaults
      && defaults.hot == MarketWidgetAsset.defaults,
           "Offline first launch supplies BTC and three public list defaults")
    expect(!FileManager.default.fileExists(atPath: settingsFile.path)
      && !FileManager.default.fileExists(atPath: profileFile.path),
           "Reading desktop defaults never creates persisted settings or legacy profiles")
    try configure([ethereum])
    let list = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist))
    expect(store.selection(kind: .list).assets == [ethereum]
      && store.selection(kind: .single).assets == [bitcoin],
           "The first list save needs no profile and leaves single-coin settings independent")
    let single = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: ethereum, id: "obsolete-id"))
    let secondSave = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: ethereum))
    expect(single.id == secondSave.id && single.id != list.id && UUID(uuidString: single.id) != nil
      && store.profiles().isEmpty && (tryValue { try store.editorState().settings.count }) == 2,
           "Settings upsert by kind with stable internal IDs and ignore obsolete input IDs")
    let snapshot = MarketWidgetEntry.snapshot(isWatchlist: false, selected: [bitcoin], source: .hot,
      profileID: UUID().uuidString, store: store)
    expect(snapshot.rows.first?.asset.id == ethereum.id && !snapshot.profileUnavailable,
           "A desktop snapshot reads shared settings despite an obsolete binding and selection")
    let link = URLComponents(url: snapshot.editorURL!, resolvingAgainstBaseURL: false)?.queryItems
    expect(link == [URLQueryItem(name: "kind", value: "single")],
           "An unbound single-coin gear opens its editable default settings")
    let listLink = URLComponents(url: MarketWidgetEntry.snapshot(isWatchlist: true, store: store).editorURL!,
      resolvingAgainstBaseURL: false)?.queryItems
    expect(listLink == [URLQueryItem(name: "kind", value: "list")],
           "An unbound list gear opens its own default settings without affecting single-coin settings")
    _ = try store.saveSettings(json: settingsJSON(source: .hot, asset: bitcoin))
    try store.saveTrending(MarketWidgetCatalog(assets: [ethereum], fetchedAt: Date()))
    let retained = try store.saveSettings(json: settingsJSON(asset: bitcoin))
    expect(retained.asset?.id == bitcoin.id && store.permitsRequests(for: bitcoin),
           "A selected Hot coin remains editable and requestable after leaving the ranking")
    _ = try store.saveSettings(json: settingsJSON(asset: ethereum))
    rejects("A new selection cannot introduce an off-ranking Hot coin") {
      _ = try store.saveSettings(json: settingsJSON(asset: bitcoin))
    }
    expect(!store.permitsRequests(for: bitcoin),
           "Changing the only owner of an off-ranking coin removes its request permission")
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: ethereum))
    try configure([])
    expect(store.selection(kind: .single).selectionUnavailable && store.selection(kind: .single).assets.isEmpty,
           "A removed shared watchlist selection stays unavailable without choosing another asset")
    rejects("A removed watchlist selection cannot be resaved") {
      _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: ethereum))
    }
    let settingsBeforeMask = try Data(contentsOf: settingsFile)
    try configure([], masked: true)
    expect(store.desktopSettings(kind: .single) == nil && store.desktopSettings(kind: .list) == nil
      && (tryValue { try store.editorState().settings.isEmpty }) == true
      && store.selection(kind: .list).assets.isEmpty && !store.permitsRequests(for: ethereum),
           "Privacy hides desktop settings and prevents both kinds from making requests")
    rejects("Privacy rejects settings writes") { _ = try store.saveSettings(json: settingsJSON(kind: .list)) }
    expect(tryValue { try Data(contentsOf: settingsFile) } == settingsBeforeMask,
           "Privacy preserves settings without rewriting or exposing them")
    try configure([ethereum])
    expect(store.desktopSettings(kind: .single)?.asset?.id == ethereum.id,
           "Unmasking restores the user's shared settings")
    try json("broken").write(to: settingsFile)
    rejects("Malformed desktop settings cannot be overwritten silently") {
      _ = try store.saveSettings(json: settingsJSON(kind: .list))
    }
    expect(tryValue { try Data(contentsOf: settingsFile) } == json("broken"),
           "Rejected writes preserve malformed desktop settings for recovery")

    let legacyStore = MarketWidgetStore(directory: directory.appendingPathComponent("legacy"))
    let legacyConfiguration = MarketWidgetConfiguration(schemaVersion: 1, assets: [bitcoin, ethereum], greenUp: true, locale: "en-US")
    try legacyStore.saveConfiguration(json: String(decoding: JSONEncoder().encode(legacyConfiguration), as: UTF8.self))
    _ = try legacyStore.saveProfile(json: settingsJSON(source: .watchlist, asset: bitcoin))
    let last = try legacyStore.saveProfile(json: settingsJSON(source: .watchlist, asset: ethereum))
    _ = try legacyStore.saveProfile(json: settingsJSON(kind: .list, source: .watchlist))
    expect(legacyStore.desktopSettings(kind: .single) == last
      && legacyStore.selection(kind: .list).assets == [bitcoin, ethereum],
           "Upgrade uses the last legacy profile of each kind before its first settings save")
    let legacyFile = directory.appendingPathComponent("legacy/profiles-v1.json")
    let legacyData = try Data(contentsOf: legacyFile)
    _ = try legacyStore.saveSettings(json: settingsJSON(source: .watchlist, asset: bitcoin))
    expect(legacyStore.selection(kind: .single, profileID: last.id).assets == [bitcoin]
      && legacyStore.desktopSettings(kind: .list)?.source == .watchlist,
           "New shared settings override old bindings without changing the other kind's fallback")
    expect(tryValue { try Data(contentsOf: legacyFile) } == legacyData,
           "Migrating a desktop kind leaves legacy profile data intact")
  }

  private static func testMissingListIcons() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    let assets = MarketWidgetAsset.defaults
    try store.saveTrending(MarketWidgetCatalog(assets: assets, fetchedAt: Date()))
    let binding = MarketWidgetInstanceBinding(id: UUID(), kind: .list)
    try store.bindInstance(binding)
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: assets), instance: binding)
    _ = try store.saveSettings(json: settingsJSON(kind: .list, assets: [assets[0], assets[0], assets[0]]))
    try store.saveTrending(MarketWidgetCatalog(assets: [assets[0]], fetchedAt: Date()))
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    MarketWidgetTestURLProtocol.configure { request in
      let id = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?
        .first { $0.name == "assetId" }?.value ?? ""
      return json("""
      {"code":0,"data":{"asset":{"assetId":"\(id)","symbol":"\(id.uppercased())","name":"\(id)","logoUrl":"https://coin-images.coingecko.com/\(id).png"},"market":{"price":"1"}}}
      """)
    }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    let selected = try store.editorState(instance: binding).settings.first?.assets
    expect(selected?.last?.assetId == "sol" && selected?.last?.logoURL?.hasSuffix("sol.png") == true,
      "A named SOL selection receives its missing icon even when only an independent list retains it")
    expect(MarketWidgetTestURLProtocol.recordedPaths.allSatisfy { $0.hasSuffix("/detail") },
      "Editor icon metadata does not request prices, charts or image bytes separately")
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.isEmpty,
      "Complete icon metadata is reused without a request on the next editor refresh")
  }

  private static func testCachedQuoteMissingIcon() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    var asset = MarketWidgetAsset.defaults[0]
    asset.logoURL = "https://coin-images.coingecko.com/bitcoin.png"
    let configuration = MarketWidgetConfiguration(schemaVersion: 1, assets: [asset], greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(configuration), as: UTF8.self))
    let quote = MarketWidgetQuote(asset: MarketWidgetAsset.defaults[0], price: "100", change24h: "1", fetchedAt: Date())
    try store.saveQuote(quote)
    let sessionConfiguration = URLSessionConfiguration.ephemeral
    sessionConfiguration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: sessionConfiguration)
    defer { session.invalidateAndCancel() }
    MarketWidgetTestURLProtocol.configure { _ in
      Thread.sleep(forTimeInterval: 0.05)
      return Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5WQAAAAASUVORK5CYII=")!
    }
    let service = MarketWidgetService(store: store, session: session)
    let results = try await withThrowingTaskGroup(of: MarketWidgetQuote.self) { group in
      for _ in 0..<3 {
        group.addTask { try await service.quote(for: asset, locale: "en-US") }
      }
      var results: [MarketWidgetQuote] = []
      for try await result in group { results.append(result) }
      return results
    }
    expect(results.count == 3 && results.allSatisfy { $0.price == quote.price }
      && MarketWidgetTestURLProtocol.recordedPaths == ["/bitcoin.png"],
      "Concurrent cached quotes use the selected asset's logo and download it once without fetching prices")
    expect(store.icon(for: asset) != nil, "The recovered icon is available to WidgetKit rendering")
  }

  private static func testMissingIconMetadataRetry() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let asset = MarketWidgetAsset.defaults[0]
    try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
    try store.saveTrending(MarketWidgetCatalog(assets: [asset], fetchedAt: Date()))
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2,
      "Failed detail requests remain retryable on the next editor refresh")
    MarketWidgetTestURLProtocol.configure { _ in
      json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin"},"market":{"price":"1"}}}"#)
    }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    await MarketWidgetService.prepareEditorMetadata(store: MarketWidgetStore(directory: directory), session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 1,
      "Successful details without a logo are reused across editor refreshes and store instances")
    let metadataFile = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
      .first { $0.lastPathComponent.hasPrefix("metadata-") }!
    try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(3600)], ofItemAtPath: metadataFile.path)
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 2,
      "Moving the device clock backward cannot extend the missing-logo retry interval")
    try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(-301)], ofItemAtPath: metadataFile.path)
    MarketWidgetTestURLProtocol.configure { _ in
      json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin","logoUrl":"https://coin-images.coingecko.com/bitcoin.png"},"market":{"price":"1"}}}"#)
    }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 1
      && store.assetWithMetadata(asset).logoURL?.hasSuffix("bitcoin.png") == true,
      "Missing logos can recover after the five-minute metadata retry interval")
  }

  private static func checkEditorMetadata() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let assets = (0..<6).map { index in
      MarketWidgetAsset(kind: .asset, assetId: "coin\(index)", chainId: nil,
        contractAddress: nil, isNative: nil,
        symbol: index == 4 ? "COIN4" : "", name: index == 4 ? "Name coin4" : "")
    }
    func configure(_ values: [MarketWidgetAsset], masked: Bool = false) throws {
      let configuration = MarketWidgetConfiguration(schemaVersion: 1, assets: values,
        greenUp: true, locale: "en-US", privacyMasked: masked)
      try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(configuration), as: UTF8.self))
    }
    try configure(assets)
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    func response(_ assetID: String) -> Data {
      json("""
      {"code":0,"data":{"asset":{"assetId":"\(assetID)","symbol":"\(assetID.uppercased())","name":"Name \(assetID)","logoUrl":"https://coin-images.coingecko.com/\(assetID).png"},"market":{"price":"1","priceChange24hPercent":"1"}}}
      """)
    }
    MarketWidgetTestURLProtocol.configure { request in
      let id = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?
        .first { $0.name == "assetId" }?.value ?? ""
      return id == "coin5" ? json(#"{"code":1,"data":null}"#) : response(id)
    }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    let editor = try store.editorState()
    expect(editor.watchlist.count == 6 && editor.watchlist[4].symbol == "COIN4"
      && editor.watchlist[4].name == "Name coin4" && editor.watchlist[4].logoURL?.hasSuffix("coin4.png") == true,
           "Editor resolves names, symbols and logo URLs beyond the three visible widget rows")
    expect(editor.watchlist[5].symbol == "coin5" && !editor.watchlist[5].name.isEmpty,
           "Failed metadata requests retain a recognizable, searchable identity fallback")
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 9
      && MarketWidgetTestURLProtocol.recordedPaths.allSatisfy { $0.hasSuffix("/detail") },
           "Editor metadata fetches details only, never charts or image files")
    expect(store.quote(for: assets[4]) == nil,
           "Editor metadata does not introduce a fresh quote that suppresses widget chart refresh")
    try store.saveQuote(MarketWidgetQuote(asset: assets[4], price: "1", change24h: nil, fetchedAt: Date()))
    let merged = try store.editorState().watchlist[4]
    expect(merged.symbol == "COIN4" && merged.name == "Name coin4" && merged.logoURL?.hasSuffix("coin4.png") == true,
           "An old empty quote cannot overwrite successfully resolved metadata display fields")
    let saved = MarketWidgetProfile(id: UUID().uuidString.lowercased(), kind: .single,
      name: "Fifth", source: .watchlist, asset: assets[4])
    let inputData = try JSONSerialization.jsonObject(with: JSONEncoder().encode(saved)) as! [String: Any]
    var newInput = inputData
    newInput.removeValue(forKey: "id")
    let profile = try store.saveProfile(json: String(decoding: JSONSerialization.data(withJSONObject: newInput), as: UTF8.self))
    expect(profile.asset?.name == "Name coin4", "Saving uses verified native metadata for an otherwise blank exported asset")
    MarketWidgetTestURLProtocol.configure { _ in json(#"{"code":1,"data":null}"#) }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 1,
           "Successfully resolved metadata is reused while failed assets can retry")
    try configure([assets[5]])
    expect(store.metadata(for: assets[4]) == nil, "Removing watchlist identities prunes their editor metadata cache")
    MarketWidgetTestURLProtocol.configure { _ in
      try configure([], masked: true)
      return response("coin5")
    }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    let masked = try store.editorState()
    expect(masked.privacyMasked && masked.watchlist.isEmpty && masked.profiles.isEmpty,
           "Privacy enabled during metadata fetch returns a freshly masked editor state")
    expect(store.metadata(for: assets[5]) == nil,
           "Late metadata cannot repopulate storage after privacy is enabled")
    let currentNative = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "", isNative: true, requestTokenAddress: "current-address", symbol: "", name: "")
    let cachedNative = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "", isNative: true, requestTokenAddress: "old-address", symbol: "SOL", name: "Solana")
    try configure([currentNative])
    try store.saveMetadata(cachedNative)
    try store.saveQuote(MarketWidgetQuote(asset: cachedNative, price: "1", change24h: nil, fetchedAt: Date()))
    let currentAsset = try store.editorState().watchlist[0]
    expect(currentAsset.symbol == "SOL" && currentAsset.name == "Solana"
      && currentAsset.requestTokenAddress == "current-address" && currentAsset.id == currentNative.id,
           "Display metadata enrichment preserves the current source's request address and identity")
    let nativeValue: [String: Any] = ["kind": "single", "name": "Native coin", "source": "watchlist",
      "asset": try JSONSerialization.jsonObject(with: JSONEncoder().encode(cachedNative))]
    let nativeProfile = try store.saveProfile(json: String(decoding: JSONSerialization.data(withJSONObject: nativeValue), as: UTF8.self))
    expect(nativeProfile.asset?.requestTokenAddress == "current-address" && nativeProfile.asset?.symbol == "SOL",
           "Saving an enriched profile keeps the canonical source request identity")
  }

  private static func checkFollowupRequests(chartResponse: Data) async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let bitcoin = MarketWidgetAsset.defaults[0]
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let detail = json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin","logoUrl":"https://coin-images.coingecko.com/bitcoin.png"},"market":{"price":"67000.12","priceChange24hPercent":"-2.5"}}}"#)
    for transition in ["unchanged", "masked", "removed", "cleared"] {
      try store.saveConfiguration(json: #"{"schemaVersion":1,"assets":[],"greenUp":true,"locale":"en-US"}"#)
      let initial = MarketWidgetConfiguration(schemaVersion: 1, assets: [bitcoin], greenUp: true, locale: "en-US")
      try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(initial), as: UTF8.self))
      _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: bitcoin))
      _ = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist))
      MarketWidgetTestURLProtocol.configure { request in
        if request.url?.path.hasSuffix("/detail") == true {
          if transition != "unchanged" {
            let changed = MarketWidgetConfiguration(schemaVersion: 1,
              assets: transition == "removed" ? [MarketWidgetAsset.defaults[1]] : [], greenUp: true, locale: "en-US",
              privacyMasked: transition == "masked")
            try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(changed), as: UTF8.self))
          }
          return detail
        }
        return request.url?.path.hasSuffix("/kline") == true ? chartResponse : Data()
      }
      do {
        _ = try await MarketWidgetService(store: store, session: session)
          .quote(for: bitcoin, locale: "en-US", includingChart: true)
        expect(transition == "unchanged", "A disallowed asset cannot finish the quote pipeline")
      } catch {
        expect(transition != "unchanged", "The unchanged control must complete the quote pipeline")
      }
      let paths = MarketWidgetTestURLProtocol.recordedPaths
      if transition == "unchanged" {
        expect(paths.count == 3 && paths.contains(where: { $0.hasSuffix("/kline") }) && paths.contains("/bitcoin.png"),
               "The control starts real chart and icon requests after detail")
      } else {
        expect(paths.count == 1 && paths[0].hasSuffix("/detail"),
               "A \(transition) asset after detail prevents follow-up chart and icon requests")
      }
    }
    let ethereum = MarketWidgetAsset.defaults[1]
    let initial = MarketWidgetConfiguration(schemaVersion: 1, assets: [ethereum], greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(initial), as: UTF8.self))
    try store.saveTrending(MarketWidgetCatalog(assets: [bitcoin, ethereum], fetchedAt: Date()))
    let input = #"{"kind":"single","name":"Race","source":"hot","asset":{"kind":"asset","assetId":"btc","symbol":"BTC","name":"Bitcoin"}}"#
    let profile = try store.saveSettings(json: input)
    try store.saveTrending(MarketWidgetCatalog(assets: [ethereum], fetchedAt: Date()))
    let pendingSelection = store.selection(kind: .single, profileID: profile.id)
    MarketWidgetTestURLProtocol.configure { _ in
      let changed = MarketWidgetProfile(id: profile.id, kind: .single, name: profile.name, source: .hot, asset: ethereum)
      _ = try store.saveSettings(json: String(decoding: JSONEncoder().encode(changed), as: UTF8.self))
      return detail
    }
    do {
      _ = try await MarketWidgetService(store: store, session: session)
        .quote(for: bitcoin, locale: "en-US", includingChart: true)
      preconditionFailure("Editing shared settings must invalidate their exclusive in-flight asset request")
    } catch { checks += 1 }
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 1,
           "Settings changed after detail block stale follow-up chart and icon requests")
    expect(store.selection(kind: .single, profileID: profile.id) != pendingSelection,
           "Timeline publication can detect settings edited during its network request")
  }

  private static func checkQuoteRequests(chartResponse: Data) async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let bitcoin = MarketWidgetAsset.defaults[0]
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let service = MarketWidgetService(store: store, session: session)
    let detail = json(#"{"code":0,"data":{"asset":{"assetId":"btc","symbol":"BTC","name":"Bitcoin"},"market":{"price":"67000.12","priceChange24hPercent":"-2.5"}}}"#)
    let chart = try MarketWidgetService.decodeChart(chartResponse, asset: bitcoin)
    func configure(_ assets: [MarketWidgetAsset], masked: Bool = false) throws {
      let value = MarketWidgetConfiguration(schemaVersion: 1, assets: assets, greenUp: true,
        locale: "en-US", privacyMasked: masked)
      try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(value), as: UTF8.self))
    }
    func reset(priceAge: TimeInterval? = nil, chartAge: TimeInterval? = nil) throws {
      try configure([])
      try configure([bitcoin])
      if let priceAge {
        try store.saveQuote(MarketWidgetQuote(asset: bitcoin, price: "66000", change24h: "1",
          fetchedAt: Date().addingTimeInterval(-priceAge), chart: chartAge == nil ? nil : chart,
          chartFetchedAt: chartAge.map { Date().addingTimeInterval(-$0) },
          chartUsesSimpleDay: chartAge == nil ? nil : true))
      }
    }
    func respond(delayDetail: Bool = false) {
      MarketWidgetTestURLProtocol.configure { request in
        if request.url?.path.hasSuffix("/detail") == true {
          if delayDetail { Thread.sleep(forTimeInterval: 0.05) }
          return detail
        }
        return chartResponse
      }
    }
    func count(_ suffix: String) -> Int {
      MarketWidgetTestURLProtocol.recordedPaths.filter { $0.hasSuffix(suffix) }.count
    }

    try configure([bitcoin])
    _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: bitcoin))
    _ = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist))
    try reset()
    respond()
    let single = try await service.quote(for: bitcoin, locale: "en-US")
    expect(single.price == "67000.12" && single.change24h == "-2.5"
      && single.chart == nil && count("/detail") == 1 && count("/kline") == 0,
           "A single-coin refresh gets both fields without requesting a chart")
    let list = try await service.quote(for: bitcoin, locale: "en-US", includingChart: true)
    expect(list.chart?.count == 24 && count("/detail") == 1 && count("/kline") == 1,
           "A list fetches the chart while reusing the quote pair")
    _ = try await service.quote(for: bitcoin, locale: "en-US", includingChart: true)
    expect(count("/detail") == 1 && count("/kline") == 1, "Both cache hits avoid network requests")

    try reset(priceAge: 301, chartAge: 20)
    respond()
    let refreshedSingle = try await service.quote(for: bitcoin, locale: "en-US")
    expect(refreshedSingle.price == "67000.12" && refreshedSingle.chart?.count == 24,
           "A price-only update preserves a list's existing chart")
    let refreshedList = try await service.quote(for: bitcoin, locale: "en-US", includingChart: true)
    expect(refreshedList.chart?.count == 24 && count("/detail") == 1 && count("/kline") == 0,
           "Refreshing an expired price does not refetch a fresh independent chart")

    try reset(priceAge: 180, chartAge: 61)
    respond()
    let chartOnly = try await service.quote(for: bitcoin, locale: "en-US", includingChart: true)
    expect(chartOnly.price == "66000" && count("/detail") == 0 && count("/kline") == 1,
           "An expired chart refresh does not refetch a fresh price")
    expect(chartOnly.chartFetchedAt.map { Date().timeIntervalSince($0) < 10 } == true,
           "A successful chart refresh advances only its own timestamp")
    let persistedChart = try await MarketWidgetService(store: store, session: session)
      .quote(for: bitcoin, locale: "en-US", includingChart: true)
    expect(persistedChart.chart?.count == 24 && count("/detail") == 0 && count("/kline") == 1,
           "A chart newer than a 180-second-old price persists and survives a service restart without refetching")
    expect(MarketWidgetQuote(asset: bitcoin, price: "1", change24h: nil,
      fetchedAt: Date().addingTimeInterval(-600), chart: chart, chartFetchedAt: Date()).isValid,
           "Chart freshness is independent of an older price timestamp")
    rejects("A future chart timestamp cannot enter the cache") {
      try store.saveQuote(MarketWidgetQuote(asset: bitcoin, price: "1", change24h: nil,
        fetchedAt: Date(), chart: chart, chartFetchedAt: Date().addingTimeInterval(120)))
    }

    try reset()
    respond(delayDetail: true)
    async let concurrentSingle = service.quote(for: bitcoin, locale: "en-US")
    async let concurrentList = service.quote(for: bitcoin, locale: "en-US", includingChart: true)
    async let otherList = service.quote(for: bitcoin, locale: "en-US", includingChart: true)
    let concurrent = try await (concurrentSingle, concurrentList, otherList)
    expect(concurrent.1.chart?.count == 24 && concurrent.2.chart?.count == 24,
           "Concurrent lists cannot inherit a chartless single-coin response")
    expect(count("/detail") == 1 && count("/kline") == 1,
           "Concurrent single and list widgets share one detail and one chart request")

    try reset(priceAge: 0, chartAge: 61)
    MarketWidgetTestURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    let fallback = try await service.quote(for: bitcoin, locale: "en-US", includingChart: true)
    expect(fallback.chart?.count == 24 && count("/kline") == 1,
           "A failed chart refresh preserves the original chart within its one-hour fallback window")
    expect(fallback.chartFetchedAt.map { Date().timeIntervalSince($0) > 60 } == true,
           "A failed chart refresh never marks the old chart fresh")

    let newChartDate = Date()
    let newerPrice = MarketWidgetQuote(asset: bitcoin, price: "68000", change24h: "2", fetchedAt: newChartDate)
    try store.saveQuote(newerPrice)
    let lateChart = MarketWidgetQuote(asset: bitcoin, price: "1", change24h: nil,
      fetchedAt: newChartDate.addingTimeInterval(-60), chart: chart, chartFetchedAt: newChartDate)
    try store.saveQuote(lateChart)
    expect(store.quote(for: bitcoin)?.price == "68000" && store.quote(for: bitcoin)?.change24h == "2"
      && store.quote(for: bitcoin)?.chartFetchedAt == newChartDate,
           "A late chart completion preserves the newer detail pair")
    try store.saveQuote(MarketWidgetQuote(asset: bitcoin, price: "69000", change24h: "3",
      fetchedAt: newChartDate.addingTimeInterval(1)))
    expect(store.quote(for: bitcoin)?.price == "69000" && store.quote(for: bitcoin)?.chartFetchedAt == newChartDate,
           "A later single-coin write cannot erase a concurrently saved chart")

    try reset(priceAge: 0)
    MarketWidgetTestURLProtocol.configure { _ in
      try configure([], masked: true)
      return chartResponse
    }
    do {
      _ = try await service.quote(for: bitcoin, locale: "en-US", includingChart: true)
      preconditionFailure("Privacy enabled during a chart request must reject its result")
    } catch { checks += 1 }
    expect(store.quote(for: bitcoin) == nil && count("/kline") == 1,
           "A late chart response cannot repopulate privacy-cleared caches")
  }

  private static func tryValue<T>(_ action: () throws -> T) -> T? { try? action() }

  private static func checkTrendingMetadata() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = MarketWidgetStore(directory: directory)
    let native = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "", isNative: true, requestTokenAddress: "current-address", symbol: "", name: "")
    let catalogNative = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "sol--101",
      contractAddress: "", isNative: true, requestTokenAddress: "catalog-address", symbol: "SOL", name: "Solana",
      logoURL: "https://coin-images.coingecko.com/sol.png")
    let localBitcoin = MarketWidgetAsset(kind: .asset, assetId: "btc", chainId: nil,
      contractAddress: nil, isNative: nil, symbol: "LOCAL", name: "Local Bitcoin",
      logoURL: "https://coin-images.coingecko.com/bitcoin.png")
    let token = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--1",
      contractAddress: "0xabc", isNative: false, symbol: "", name: "")
    let anotherNetwork = MarketWidgetAsset(kind: .token, assetId: nil, chainId: "evm--10",
      contractAddress: "0xabc", isNative: false, symbol: "WRONG", name: "Another Network",
      logoURL: "https://coin-images.coingecko.com/other.png")
    let config = MarketWidgetConfiguration(schemaVersion: 1, assets: [native, localBitcoin, token], greenUp: true, locale: "en-US")
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(config), as: UTF8.self))
    try store.saveTrending(MarketWidgetCatalog(assets: [catalogNative, localBitcoin, anotherNetwork], fetchedAt: Date()))
    let enriched = store.assetWithMetadata(native)
    expect(enriched.symbol == "SOL" && enriched.name == "Solana" && enriched.logoURL == catalogNative.logoURL,
           "An exact catalog identity supplies missing editor metadata without another detail request")
    expect(enriched.kind == native.kind && enriched.id == native.id && enriched.chainId == native.chainId
      && enriched.contractAddress == native.contractAddress && enriched.isNative == native.isNative
      && enriched.requestTokenAddress == "current-address",
           "Catalog display enrichment never replaces the original request identity")
    expect(store.assetWithMetadata(localBitcoin).symbol == "LOCAL"
      && store.assetWithMetadata(localBitcoin).name == "Local Bitcoin",
           "Existing source display fields take priority over the catalog fallback")
    let partial = MarketWidgetAsset(kind: native.kind, assetId: native.assetId, chainId: native.chainId,
      contractAddress: native.contractAddress, isNative: native.isNative,
      requestTokenAddress: native.requestTokenAddress, symbol: "", name: "Source Native Name")
    expect(store.assetWithMetadata(partial).symbol == "SOL"
      && store.assetWithMetadata(partial).name == "Source Native Name",
           "Catalog fallback fills only the missing display field")
    expect(store.assetWithMetadata(token).symbol.isEmpty && store.assetWithMetadata(token).name.isEmpty,
           "Matching addresses on a different network cannot reuse catalog metadata")
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    MarketWidgetTestURLProtocol.configure { _ in
      json(#"{"code":0,"data":{"token":{"networkId":"evm--1","address":"0xabc","symbol":"ACTUAL","name":"Actual Token","logoUrl":"https://coin-images.coingecko.com/token.png","price":"1"}}}"#)
    }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 1
      && MarketWidgetTestURLProtocol.recordedPaths[0].hasSuffix("/detail"),
           "Editor metadata requests only the unresolved identity, without fetching charts or catalog-covered details")
    let incompleteCatalog = MarketWidgetAsset(kind: native.kind, assetId: native.assetId, chainId: native.chainId,
      contractAddress: native.contractAddress, isNative: native.isNative, symbol: "SOL", name: "")
    try store.saveTrending(MarketWidgetCatalog(assets: [incompleteCatalog], fetchedAt: Date()))
    MarketWidgetTestURLProtocol.configure { _ in
      json(#"{"code":0,"data":{"token":{"networkId":"sol--101","address":"current-address","isNative":true,"symbol":"SOL","name":"Solana","price":"1"}}}"#)
    }
    await MarketWidgetService.prepareEditorMetadata(store: store, session: session)
    expect(MarketWidgetTestURLProtocol.recordedPaths.count == 1 && store.assetWithMetadata(native).name == "Solana",
           "Incomplete catalog metadata still falls back to a detail request")
    let metadata = MarketWidgetAsset(kind: native.kind, assetId: native.assetId, chainId: native.chainId,
      contractAddress: native.contractAddress, isNative: native.isNative, symbol: "META", name: "Metadata Name")
    try store.saveMetadata(metadata)
    let quoted = MarketWidgetAsset(kind: native.kind, assetId: native.assetId, chainId: native.chainId,
      contractAddress: native.contractAddress, isNative: native.isNative, symbol: "QUOTE", name: "")
    try store.saveQuote(MarketWidgetQuote(asset: quoted, price: "1", change24h: nil, fetchedAt: Date()))
    expect(store.assetWithMetadata(native).symbol == "QUOTE" && store.assetWithMetadata(native).name == "Metadata Name",
           "Nonempty quote and metadata values retain priority over the catalog")
    let masked = MarketWidgetConfiguration(schemaVersion: 1, assets: [], greenUp: true, locale: "en-US", privacyMasked: true)
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(masked), as: UTF8.self))
    expect(store.assetWithMetadata(native).symbol.isEmpty && store.trending() == nil,
           "Catalog metadata cannot survive privacy cache removal")
  }

  private static func checkTimelineRequests(chartResponse: Data) async throws {
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    let allAssets = MarketWidgetAsset.defaults
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [MarketWidgetTestURLProtocol.self]
    let session = URLSession(configuration: configuration)
    defer { session.invalidateAndCancel() }
    let trending = json(#"{"code":0,"data":[{"assetId":"btc","symbol":"BTC","name":"Bitcoin"},{"assetId":"eth","symbol":"ETH","name":"Ethereum"},{"assetId":"sol","symbol":"SOL","name":"Solana"}]}"#)
    for scenario in ["savedSingle", "legacyFallback", "defaultHot", "hotList", "watchlist", "watchlistList",
                     "obsoleteBinding", "settingsChanged", "privacyChanged", "masked"] {
      let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      defer { try? FileManager.default.removeItem(at: directory) }
      let store = MarketWidgetStore(directory: directory)
      let config = MarketWidgetConfiguration(schemaVersion: 1, assets: [ethereum], greenUp: true, locale: "en-US")
      try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(config), as: UTF8.self))
      try store.saveTrending(MarketWidgetCatalog(assets: allAssets, fetchedAt: Date().addingTimeInterval(-1800)))
      var profileID: String?
      if scenario == "savedSingle" || scenario == "legacyFallback" || scenario == "settingsChanged" {
        let input = #"{"kind":"single","name":"Pinned","source":"hot","asset":{"kind":"asset","assetId":"btc","symbol":"BTC","name":"Bitcoin"}}"#
        profileID = try scenario == "legacyFallback" ? store.saveProfile(json: input).id : store.saveSettings(json: input).id
      } else if scenario == "watchlist" || scenario == "obsoleteBinding" {
        _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: ethereum))
        profileID = UUID().uuidString.lowercased()
      } else if scenario == "watchlistList" {
        _ = try store.saveSettings(json: settingsJSON(kind: .list, source: .watchlist))
      }
      try store.saveTrending(MarketWidgetCatalog(assets: [ethereum], fetchedAt: Date().addingTimeInterval(-1800)))
      if scenario == "masked" {
        let masked = MarketWidgetConfiguration(schemaVersion: 1, assets: [], greenUp: true, locale: "en-US", privacyMasked: true)
        try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(masked), as: UTF8.self))
      }
      MarketWidgetTestURLProtocol.configure { request in
        if request.url?.path.hasSuffix("/trending") == true { return trending }
        if request.url?.path.hasSuffix("/kline") == true { return chartResponse }
        if scenario == "settingsChanged" {
          _ = try store.saveSettings(json: settingsJSON(source: .watchlist, asset: ethereum))
        } else if scenario == "privacyChanged" {
          let masked = MarketWidgetConfiguration(schemaVersion: 1, assets: [], greenUp: true, locale: "en-US", privacyMasked: true)
          try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(masked), as: UTF8.self))
        }
        let id = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "assetId" }?.value ?? ""
        return json("{\"code\":0,\"data\":{\"asset\":{\"assetId\":\"\(id)\",\"symbol\":\"\(id.uppercased())\",\"name\":\"\(id)\"},\"market\":{\"price\":\"1\"}}}")
      }
      let result = await MarketWidgetEntry.timeline(isWatchlist: scenario == "hotList" || scenario == "watchlistList",
        selected: [bitcoin],
        source: scenario == "watchlist" ? .watchlist : .hot, profileID: profileID,
        store: store, service: MarketWidgetService(store: store, session: session))
      let paths = MarketWidgetTestURLProtocol.recordedPaths
      let detailCount = paths.filter { $0.hasSuffix("/detail") }.count
      let chartCount = paths.filter { $0.hasSuffix("/kline") }.count
      let trendingCount = paths.filter { $0.hasSuffix("/trending") }.count
      if scenario == "savedSingle" || scenario == "legacyFallback" || scenario == "defaultHot" {
        expect(detailCount == 1 && chartCount == 0 && trendingCount == 0,
               "\(scenario) only requests its fixed coin quote, even with an expired ranking")
        expect(result.entries.first?.rows.first?.asset.id == bitcoin.id,
               "\(scenario) keeps a selected coin after it leaves the ranking")
      } else if scenario == "hotList" {
        expect(detailCount == 3 && chartCount == 3 && trendingCount == 0,
               "An unedited list fetches its three prices and charts without requesting the ranking")
        expect(result.entries.first?.rows.map(\.asset.id) == MarketWidgetAsset.defaults.map(\.id),
               "An unedited list shows the fixed default coins instead of the hot ranking")
        expect(result.entries.first?.rows.allSatisfy { $0.quote?.chart?.count == 24 } == true,
               "Every default list row receives its chart")
      } else if scenario == "watchlist" || scenario == "obsoleteBinding" {
        expect(detailCount == 1 && chartCount == 0 && trendingCount == 0,
               "A watchlist single skips the Hot ranking and day chart")
        expect(result.entries.first?.rows.first?.asset.id == ethereum.id
          && result.entries.first?.profileUnavailable == false,
               "An obsolete binding or per-instance coin cannot block the shared watchlist selection")
      } else if scenario == "watchlistList" {
        expect(detailCount == 1 && chartCount == 1 && trendingCount == 0
          && result.entries.first?.rows.first?.asset.id == ethereum.id,
               "The list uses its own saved watchlist source independently of single-coin defaults")
      } else if scenario == "settingsChanged" {
        expect(detailCount == 1 && result.entries.first?.rows.first?.asset.id == ethereum.id
          && result.entries.first?.rows.first?.quote == nil,
               "A settings edit during a request publishes the new selection without the stale coin's quote")
      } else if scenario == "privacyChanged" {
        expect(detailCount == 1 && result.entries.first?.rows.isEmpty == true
          && result.entries.first?.configuration?.privacyMasked == true,
               "Privacy enabled during a request removes its assets before timeline publication")
      } else {
        expect(paths.isEmpty && result.entries.first?.rows.isEmpty == true,
               "\(scenario) cannot introduce price, chart, or ranking requests")
      }
    }
  }
}

private final class MarketWidgetTestURLProtocol: URLProtocol, @unchecked Sendable {
  private static let lock = NSLock()
  private static var handler: ((URLRequest) throws -> (Int, Data))?
  private static var paths: [String] = []

  static func configure(_ handler: @escaping (URLRequest) throws -> Data) {
    configureResponse { (200, try handler($0)) }
  }

  static func configureResponse(_ handler: @escaping (URLRequest) throws -> (Int, Data)) {
    lock.lock()
    self.handler = handler
    paths = []
    lock.unlock()
  }

  static var recordedPaths: [String] {
    lock.lock()
    defer { lock.unlock() }
    return paths
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    Self.lock.lock()
    Self.paths.append(request.url?.path ?? "")
    let handler = Self.handler
    Self.lock.unlock()
    do {
      guard let handler, let url = request.url else {
        throw URLError(.badServerResponse)
      }
      let (statusCode, data) = try handler(request)
      guard let response = HTTPURLResponse(url: url, statusCode: statusCode, httpVersion: nil, headerFields: nil) else {
        throw URLError(.badServerResponse)
      }
      client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
      client?.urlProtocol(self, didLoad: data)
      client?.urlProtocolDidFinishLoading(self)
    } catch {
      client?.urlProtocol(self, didFailWithError: error)
    }
  }
  override func stopLoading() {}
}
