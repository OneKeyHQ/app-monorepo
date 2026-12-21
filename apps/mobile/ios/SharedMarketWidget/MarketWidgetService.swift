import Foundation
import ImageIO
import UniformTypeIdentifiers

struct MarketWidgetSearchResult {
  let assets: [MarketWidgetAsset]
  let isComplete: Bool
}

actor MarketWidgetService {
  static let shared = MarketWidgetService()
  static let defaultRetryDelayNanoseconds: UInt64 = 500_000_000
  /// WidgetKit freezes the extension between 15-minute timelines; NAT/LB idle timeouts often
  /// half-close pooled HTTP/2 sockets well before the next wake, causing 10s -1001 timeouts.
  static let idleSessionResetInterval: TimeInterval = 45

  private let store: MarketWidgetStore
  private let injectedSession: URLSession?
  private let sessionFactory: (@Sendable () -> URLSession)?
  private var liveSession: URLSession?
  private var lastSessionActivityAt: Date?
  private var sessionLeases: [ObjectIdentifier: Int] = [:]
  private var retiredSessions: [ObjectIdentifier: URLSession] = [:]
  private let retryDelayNanoseconds: UInt64
  private var trendingRequest: Task<MarketWidgetCatalog, Error>?
  private var requests: [String: Task<MarketWidgetQuote, Error>] = [:]
  private var iconRequests: [String: (id: UUID, timeout: TimeInterval, task: Task<Bool, Never>)] = [:]
  private var chartRequests: [String: Task<MarketWidgetQuote, Error>] = [:]
  private var searchRequests: [String: (id: UUID, task: Task<MarketWidgetSearchResult, Error>)] = [:]
  private var searchCache: [String: (assets: [MarketWidgetAsset], fetchedAt: Date)] = [:]
  private var suggestionRefresh: (id: UUID, task: Task<Void, Never>)?
  private var editorMetadataRequest: Task<Void, Never>?

  init(store: MarketWidgetStore = MarketWidgetStore(), session: URLSession = .shared,
       retryDelayNanoseconds: UInt64 = defaultRetryDelayNanoseconds,
       sessionFactory: (@Sendable () -> URLSession)? = nil) {
    self.store = store
    self.sessionFactory = sessionFactory
    self.injectedSession = sessionFactory == nil && session !== URLSession.shared ? session : nil
    self.retryDelayNanoseconds = retryDelayNanoseconds
  }

  private static func makeEphemeralSession() -> URLSession {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.urlCache = nil
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    configuration.waitsForConnectivity = false
    return URLSession(configuration: configuration)
  }

  private func acquireSession(now: Date = Date()) -> URLSession {
    if let injectedSession { return injectedSession }
    if let liveSession, let lastSessionActivityAt {
      let idle = now.timeIntervalSince(lastSessionActivityAt)
      if idle >= 0 && idle < Self.idleSessionResetInterval {
        self.lastSessionActivityAt = now
        sessionLeases[ObjectIdentifier(liveSession), default: 0] += 1
        return liveSession
      }
      markSessionRetired(liveSession)
    }
    let fresh = sessionFactory?() ?? Self.makeEphemeralSession()
    liveSession = fresh
    lastSessionActivityAt = now
    sessionLeases[ObjectIdentifier(fresh)] = 1
    return fresh
  }

  private func markSessionRetired(_ session: URLSession) {
    guard injectedSession == nil else { return }
    let id = ObjectIdentifier(session)
    if liveSession === session {
      liveSession = nil
      lastSessionActivityAt = nil
    }
    if (sessionLeases[id] ?? 0) <= 0 {
      retiredSessions.removeValue(forKey: id)
      session.finishTasksAndInvalidate()
    } else {
      retiredSessions[id] = session
    }
  }

  private func releaseSession(_ session: URLSession, failedTransiently: Bool, at now: Date = Date()) {
    guard injectedSession == nil else { return }
    let id = ObjectIdentifier(session)
    if failedTransiently {
      markSessionRetired(session)
    } else if liveSession === session {
      lastSessionActivityAt = now
    }
    let remaining = (sessionLeases[id] ?? 1) - 1
    if remaining <= 0 {
      sessionLeases.removeValue(forKey: id)
      if let retired = retiredSessions.removeValue(forKey: id) {
        retired.finishTasksAndInvalidate()
      }
    } else {
      sessionLeases[id] = remaining
    }
  }

  func quote(for asset: MarketWidgetAsset, locale: String, includingChart: Bool = false,
             maximumCacheAge: TimeInterval? = 300) async throws -> MarketWidgetQuote {
    guard store.permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
    var quote = try await price(for: asset, locale: locale, maximumCacheAge: maximumCacheAge)
    await cacheIcon(for: asset, quoteAsset: quote.asset)
    if asset.kind != .stock && (includingChart || store.chartMode() == .simple) {
      quote = await withChart(quote, asset: asset, locale: locale)
    }
    guard store.permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
    return quote.merging(store.quote(for: asset))
  }

  func price(for asset: MarketWidgetAsset, locale: String, maximumCacheAge: TimeInterval? = 300) async throws -> MarketWidgetQuote {
    guard store.permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
    if let maximumCacheAge, let cached = store.quote(for: asset),
       Date().timeIntervalSince(cached.fetchedAt) < maximumCacheAge {
      MarketWidgetDiagnostics.event("quote.cache_hit", ["ageSeconds": Int(Date().timeIntervalSince(cached.fetchedAt))])
      return cached
    }
    if let request = requests[asset.id] {
      MarketWidgetDiagnostics.event("quote.request_coalesced")
      return try await request.value
    }
    let acquire: @Sendable () async -> URLSession = { await self.acquireSession() }
    let release: @Sendable (URLSession, Bool) async -> Void = { await self.releaseSession($0, failedTransiently: $1) }
    let request = Task {
      let quote = try await Self.fetch(asset: asset, locale: locale, store: store,
        retryDelayNanoseconds: retryDelayNanoseconds, acquireSession: acquire, releaseSession: release)
      do { try store.saveQuote(quote); MarketWidgetDiagnostics.event("quote.cached") }
      catch { MarketWidgetDiagnostics.event("quote.cache_write_failed", error: error) }
      return quote
    }
    requests[asset.id] = request
    defer { requests[asset.id] = nil }
    return try await request.value
  }

  func refreshPrices(assets: [MarketWidgetAsset], locale: String) async {
    var seen = Set<String>()
    let unique = assets.filter { seen.insert($0.id).inserted }
    await withTaskGroup(of: Void.self) { group in
      for asset in unique {
        group.addTask {
          do { _ = try await self.price(for: asset, locale: locale, maximumCacheAge: 15) }
          catch { MarketWidgetDiagnostics.event("quote.foreground_failed", error: error) }
        }
      }
    }
    MarketWidgetDiagnostics.event("quote.foreground_completed", ["assetCount": unique.count])
  }

  @discardableResult
  func cacheIcon(for asset: MarketWidgetAsset, quoteAsset: MarketWidgetAsset? = nil,
                 detailLocale: String? = nil, timeout: TimeInterval = 6) async -> Bool {
    if let request = iconRequests[asset.id] {
      if request.timeout > timeout { return false }
      if await request.task.value { return true }
      guard request.timeout < timeout || quoteAsset != nil || detailLocale != nil else { return false }
      if iconRequests[asset.id]?.id == request.id { iconRequests[asset.id] = nil }
      if let active = iconRequests[asset.id] {
        return active.timeout <= timeout ? await active.task.value : false
      }
    }
    guard store.permitsRequests(for: asset), store.icon(for: asset) == nil else { return false }
    let acquire: @Sendable () async -> URLSession = { await self.acquireSession() }
    let release: @Sendable (URLSession, Bool) async -> Void = { await self.releaseSession($0, failedTransiently: $1) }
    let requestID = UUID()
    let request = Task {
      let deadline = ProcessInfo.processInfo.systemUptime + timeout
      func remainingTime() -> TimeInterval {
        deadline - ProcessInfo.processInfo.systemUptime
      }
      let observedLogo = quoteAsset?.id == asset.id ? quoteAsset?.logoURL : nil
      let logos = [observedLogo, store.assetWithMetadata(asset).logoURL,
        asset.logoURL, store.metadata(for: asset)?.logoURL]
      var attempted = Set<URL>()
      for url in logos.compactMap(Self.validIconURL) where attempted.insert(url).inserted {
        let remaining = remainingTime()
        guard remaining > 0 else { return false }
        if await Self.fetchIcon(from: url, for: asset, store: store, timeout: remaining,
          acquireSession: acquire, releaseSession: release) {
          return true
        }
      }
      let detailTimeout = remainingTime()
      guard let detailLocale, detailTimeout > 0,
            !store.hasRecentMetadata(for: asset),
            let quote = try? await Self.fetch(asset: asset, locale: detailLocale, store: store,
              timeout: detailTimeout, acquireSession: acquire, releaseSession: release) else { return false }
      // Record the detail lookup so logo-less assets do not re-hit detail on every snapshot.
      try? store.saveMetadata(quote.asset)
      guard let url = Self.validIconURL(quote.asset.logoURL), attempted.insert(url).inserted else { return false }
      let remaining = remainingTime()
      guard remaining > 0 else { return false }
      return await Self.fetchIcon(from: url, for: asset, store: store, timeout: remaining,
        acquireSession: acquire, releaseSession: release)
    }
    iconRequests[asset.id] = (id: requestID, timeout: timeout, task: request)
    defer { if iconRequests[asset.id]?.id == requestID { iconRequests[asset.id] = nil } }
    return await request.value
  }

  private func withChart(_ quote: MarketWidgetQuote, asset: MarketWidgetAsset, locale: String) async -> MarketWidgetQuote {
    let current = quote.merging(store.quote(for: asset))
    if current.chartUsesSimpleDay == true, let fetchedAt = current.chartFetchedAt,
       Date().timeIntervalSince(fetchedAt) < 60 {
      MarketWidgetDiagnostics.event("chart.cache_hit", ["ageSeconds": Int(Date().timeIntervalSince(fetchedAt))])
      return current
    }
    if let request = chartRequests[asset.id] {
      return current.merging(try? await request.value)
    }
    let acquire: @Sendable () async -> URLSession = { await self.acquireSession() }
    let release: @Sendable (URLSession, Bool) async -> Void = { await self.releaseSession($0, failedTransiently: $1) }
    let request = Task {
      let startedAt = Date()
      let points = try await Self.fetchChart(asset: asset, locale: locale, now: startedAt, store: store,
        acquireSession: acquire, releaseSession: release)
      guard store.permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
      var updated = quote
      updated.chart = points
      updated.chartFetchedAt = startedAt
      updated.chartUsesSimpleDay = true
      do { try store.saveQuote(updated); MarketWidgetDiagnostics.event("chart.cached") }
      catch { MarketWidgetDiagnostics.event("chart.cache_write_failed", error: error) }
      return updated
    }
    chartRequests[asset.id] = request
    defer { chartRequests[asset.id] = nil }
    return current.merging(try? await request.value)
  }

  func trending(locale: String) async throws -> MarketWidgetCatalog {
    guard let configuration = store.configuration().configuration, configuration.privacyMasked != true else {
      throw MarketWidgetError.invalidConfiguration
    }
    if let cached = store.trending(), Date().timeIntervalSince(cached.fetchedAt) < 900 { return cached }
    if let trendingRequest { return try await trendingRequest.value }
    let acquire: @Sendable () async -> URLSession = { await self.acquireSession() }
    let release: @Sendable (URLSession, Bool) async -> Void = { await self.releaseSession($0, failedTransiently: $1) }
    let store = self.store
    let task = Task {
      var request = try Self.request(for: MarketWidgetAsset.defaults[0], locale: locale)
      request.url = URL(string: "https://utility.onekeycn.com/utility/v2/market/trending")
      let data = try await Self.response(for: request,
        isPermitted: { store.configuration().configuration.map { $0.privacyMasked != true } == true },
        acquireSession: acquire, releaseSession: release)
      let catalog = try Self.decodeTrending(data, fetchedAt: Date())
      try store.saveTrending(catalog)
      return catalog
    }
    trendingRequest = task
    defer { trendingRequest = nil }
    return try await task.value
  }

  func suggestedAssets(locale: String) async -> [MarketWidgetAsset] {
    guard permitsCatalogRequests else { clearSearches(); return [] }
    guard !Task.isCancelled else { return [] }
    var assets = store.assets(for: .watchlist) + store.assets(for: .hot)
    if assets.isEmpty {
      _ = try? await trending(locale: locale)
      assets = store.assets(for: .watchlist) + store.assets(for: .hot)
    } else if suggestionRefresh == nil {
      let id = UUID()
      let task = Task {
        _ = try? await trending(locale: locale)
        if suggestionRefresh?.id == id { suggestionRefresh = nil }
      }
      suggestionRefresh = (id, task)
    }
    guard !Task.isCancelled, permitsCatalogRequests else { return [] }
    var seen = Set<String>()
    let suggestions = (assets.isEmpty ? MarketWidgetAsset.defaults : assets)
      .filter { seen.insert($0.id).inserted }
    // Suggestion rows use available display metadata without fetching a quote for every candidate.
    let enriched = suggestions.map { store.assetWithMetadata($0) }
    try? store.cacheLockScreenCandidates(enriched)
    guard !Task.isCancelled, permitsCatalogRequests else { return [] }
    return enriched
  }

  func search(query: String, locale: String, stocksOnly: Bool = false) async throws -> [MarketWidgetAsset] {
    let result = try await searchCatalog(query: query, locale: locale, stocksOnly: stocksOnly)
    try Task.checkCancellation()
    if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      try store.cacheLockScreenCandidates(result.assets)
    }
    return result.assets
  }

  func searchCatalog(query: String, locale: String, stocksOnly: Bool = false) async throws -> MarketWidgetSearchResult {
    try Task.checkCancellation()
    guard permitsCatalogRequests else { clearSearches(); throw MarketWidgetError.privacyMasked }
    let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !query.isEmpty else { return await MarketWidgetSearchResult(assets: suggestedAssets(locale: locale), isComplete: true) }
    guard query.count <= 200, !query.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) else {
      throw MarketWidgetError.invalidConfiguration
    }
    let key = (stocksOnly ? "stocks|" : "") + locale + "|" + query
    searchCache = searchCache.filter { Date().timeIntervalSince($0.value.fetchedAt) < 300 }
    if let cached = searchCache[key] {
      return MarketWidgetSearchResult(assets: cached.assets, isComplete: true)
    }
    // System search calls can arrive for each keystroke; canceled prefixes must not start network requests.
    try await Task.sleep(nanoseconds: 250_000_000)
    guard permitsCatalogRequests else { clearSearches(); throw MarketWidgetError.privacyMasked }
    if let cached = searchCache[key] {
      return MarketWidgetSearchResult(assets: cached.assets, isComplete: true)
    }
    let request: (id: UUID, task: Task<MarketWidgetSearchResult, Error>)
    if let pending = searchRequests[key] { request = pending }
    else {
      let acquire: @Sendable () async -> URLSession = { await self.acquireSession() }
      let release: @Sendable (URLSession, Bool) async -> Void = { await self.releaseSession($0, failedTransiently: $1) }
      let store = self.store
      let isPermitted: @Sendable () -> Bool = {
        store.configuration().configuration.map { $0.privacyMasked != true } == true
      }
      request = (UUID(), Task {
        if stocksOnly {
          let assets = try Self.decodeStockSearch(await Self.response(
            for: Self.searchRequest(query: query, locale: locale, stocks: true),
            isPermitted: isPermitted, acquireSession: acquire, releaseSession: release))
          return MarketWidgetSearchResult(assets: assets, isComplete: true)
        }
        async let tokens = try? Self.decodeSearch(await Self.response(
          for: Self.searchRequest(query: query, locale: locale),
          isPermitted: isPermitted, acquireSession: acquire, releaseSession: release))
        async let stocks = try? Self.decodeStockSearch(await Self.response(
          for: Self.searchRequest(query: query, locale: locale, stocks: true),
          isPermitted: isPermitted, acquireSession: acquire, releaseSession: release))
        let results = await (tokens, stocks)
        guard results.0 != nil || results.1 != nil else { throw MarketWidgetError.invalidResponse }
        var seen = Set<String>()
        let assets = ((results.0 ?? []) + (results.1 ?? [])).filter { seen.insert($0.id).inserted }
        return MarketWidgetSearchResult(assets: assets, isComplete: results.0 != nil && results.1 != nil)
      })
      searchRequests[key] = request
    }
    defer { if searchRequests[key]?.id == request.id { searchRequests[key] = nil } }
    let result = try await request.task.value
    try Task.checkCancellation()
    guard permitsCatalogRequests else { clearSearches(); throw MarketWidgetError.privacyMasked }
    guard result.isComplete else { return result }
    if searchCache.count >= 20, let oldest = searchCache.min(by: { $0.value.fetchedAt < $1.value.fetchedAt })?.key {
      searchCache[oldest] = nil
    }
    searchCache[key] = (result.assets, Date())
    return result
  }

  private var permitsCatalogRequests: Bool {
    store.configuration().configuration.map { $0.privacyMasked != true } == true
  }

  private func clearSearches() {
    suggestionRefresh?.task.cancel()
    suggestionRefresh = nil
    searchRequests.values.forEach { $0.task.cancel() }
    searchRequests.removeAll()
    searchCache.removeAll()
  }

  static func searchRequest(query: String, locale: String, stocks: Bool = false) throws -> URLRequest {
    var request = try self.request(for: MarketWidgetAsset.defaults[0], locale: locale)
    guard let url = request.url, var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
      throw URLError(.badURL)
    }
    components.path = stocks ? "/utility/v1/stocks/search" : "/utility/v2/market/search"
    components.queryItems = [URLQueryItem(name: "query", value: query)]
    request.url = components.url
    return request
  }

  static func decodeSearch(_ data: Data) throws -> [MarketWidgetAsset] {
    guard data.count <= 1_048_576 else { throw MarketWidgetError.invalidResponse }
    let envelope = try JSONDecoder().decode(TrendingEnvelope.self, from: data)
    guard envelope.code == 0, let entries = envelope.data, entries.count <= 100 else {
      throw MarketWidgetError.invalidResponse
    }
    var seen = Set<String>()
    return entries.compactMap { entry in
      guard entry.perpsCoin == nil else { return nil }
      let asset: MarketWidgetAsset
      if let stockId = entry.stockId, (entry.network ?? "").isEmpty {
        asset = .init(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
          isNative: nil, symbol: entry.symbol, name: entry.name, logoURL: entry.logoUrl,
          stockId: stockId.uppercased())
      } else if let assetId = entry.assetId, !assetId.isEmpty {
        asset = .init(kind: .asset, assetId: assetId, chainId: nil, contractAddress: nil,
          isNative: nil, symbol: entry.symbol, name: entry.name, logoURL: entry.logoUrl)
      } else {
        asset = .init(kind: .token, assetId: nil, chainId: entry.network, contractAddress: entry.address,
          isNative: entry.isNative ?? false, requestTokenAddress: entry.address,
          symbol: entry.symbol, name: entry.name, logoURL: entry.logoUrl)
      }
      return asset.isValid && seen.insert(asset.id).inserted ? asset : nil
    }
  }

  static func decodeStockSearch(_ data: Data) throws -> [MarketWidgetAsset] {
    let envelope = try JSONDecoder().decode(StockSearchEnvelope.self, from: data)
    guard envelope.code == 0, let items = envelope.data?.items, items.count <= 100 else {
      throw MarketWidgetError.invalidResponse
    }
    return items.compactMap { item in
      guard item.currency == "USD" else { return nil }
      let asset = MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
        isNative: nil, symbol: item.symbol ?? item.stockId, name: item.name ?? "",
        logoURL: item.logoUrl, stockId: item.stockId.uppercased())
      return asset.isValid ? asset : nil
    }
  }

  func refreshEditorMetadata() async {
    guard let configuration = store.configuration().configuration, configuration.privacyMasked != true else { return }
    if let request = editorMetadataRequest { await request.value; return }
    let acquire: @Sendable () async -> URLSession = { await self.acquireSession() }
    let release: @Sendable (URLSession, Bool) async -> Void = { await self.releaseSession($0, failedTransiently: $1) }
    let request = Task {
      _ = try? await trending(locale: configuration.locale)
      await Self.prepareEditorMetadata(store: store, acquireSession: acquire, releaseSession: release)
    }
    editorMetadataRequest = request
    defer { editorMetadataRequest = nil }
    await request.value
  }

  static func prepareEditorMetadata(store: MarketWidgetStore = MarketWidgetStore(),
                                    session: URLSession = .shared) async {
    await prepareEditorMetadata(store: store, session: session, acquireSession: nil, releaseSession: nil)
  }

  private static func prepareEditorMetadata(store: MarketWidgetStore,
                                            session: URLSession = .shared,
                                            acquireSession: (@Sendable () async -> URLSession)?,
                                            releaseSession: (@Sendable (URLSession, Bool) async -> Void)?) async {
    guard let configuration = store.configuration().configuration, configuration.privacyMasked != true else { return }
    var seen = Set<String>()
    let settings = store.profiles() + [MarketWidgetKind.single, .list].compactMap { store.desktopSettings(kind: $0) }
      + ((try? store.storedInstanceSettings()) ?? [])
    let selected = settings.flatMap { $0.assets ?? $0.asset.map { [$0] } ?? [] }
    let assets = (store.assets(for: .watchlist) + (store.trending()?.assets ?? MarketWidgetAsset.defaults) + selected)
      .filter { seen.insert($0.id).inserted }
      .filter { asset in
        let known = store.assetWithMetadata(asset)
        let incomplete = known.symbol.isEmpty || known.name.isEmpty
          || (known.logoURL?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
        return incomplete && !store.hasRecentMetadata(for: asset)
      }
    // Only display metadata is needed here; charts and icon downloads remain widget work.
    for start in stride(from: 0, to: assets.count, by: 4) {
      await withTaskGroup(of: Void.self) { group in
        for asset in assets[start..<min(start + 4, assets.count)] {
          group.addTask {
            guard store.permitsRequests(for: asset) else { return }
            do {
              let data = try await response(for: request(for: asset, locale: configuration.locale),
                session: session, isPermitted: { store.permitsRequests(for: asset) },
                acquireSession: acquireSession, releaseSession: releaseSession)
              let quote = try decode(data, asset: asset, fetchedAt: Date())
              try store.saveMetadata(quote.asset)
            } catch { return }
          }
        }
      }
    }
  }

  static func request(for asset: MarketWidgetAsset, locale: String) throws -> URLRequest {
    guard asset.isValid else { throw MarketWidgetError.invalidConfiguration }
    var components = URLComponents()
    components.scheme = "https"
    components.host = "utility.onekeycn.com"
    if asset.kind == .stock {
      components.path = "/utility/v1/stocks/\(asset.stockId ?? "")"
    } else if asset.kind == .asset {
      components.path = "/utility/v1/market/asset/detail"
      components.queryItems = [URLQueryItem(name: "assetId", value: asset.assetId)]
    } else {
      components.path = "/utility/v2/market/token/detail"
      components.queryItems = [
        URLQueryItem(name: "networkId", value: asset.chainId),
        URLQueryItem(name: "tokenAddress", value: asset.requestTokenAddress ?? asset.contractAddress),
      ]
    }
    components.queryItems?.append(URLQueryItem(name: "currency", value: "usd"))
    guard let url = components.url else { throw URLError(.badURL) }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1"
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("OneKeyWallet/\(version)", forHTTPHeaderField: "User-Agent")
    request.setValue("ios", forHTTPHeaderField: "X-Onekey-Request-Platform")
    request.setValue("OneKey Market Widget", forHTTPHeaderField: "X-Onekey-Request-Platform-Name")
    request.setValue("OneKey Market Widget", forHTTPHeaderField: "X-Onekey-Request-Device-Name")
    request.setValue("usd", forHTTPHeaderField: "X-Onekey-Request-Currency")
    request.setValue(locale, forHTTPHeaderField: "X-Onekey-Request-Locale")
    request.setValue(version, forHTTPHeaderField: "X-Onekey-Request-Version")
    request.setValue(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1",
                     forHTTPHeaderField: "X-Onekey-Request-Build-Number")
    let requestId = UUID().uuidString
    request.setValue(requestId, forHTTPHeaderField: "X-Onekey-Request-ID")
    request.setValue(requestId, forHTTPHeaderField: "X-Amzn-Trace-Id")
    return request
  }

  static func isTransportFailure(_ error: Error) -> Bool {
    guard let urlError = error as? URLError else { return false }
    switch urlError.code {
    case .timedOut, .networkConnectionLost, .cannotConnectToHost, .badServerResponse:
      return true
    default:
      return false
    }
  }

  static func isTransientRefreshError(_ error: Error) -> Bool {
    if case MarketWidgetError.transientHTTPStatus = error { return true }
    return isTransportFailure(error)
  }

  private static func isImmediatelyRetryable(_ error: Error) -> Bool {
    if case let MarketWidgetError.transientHTTPStatus(status) = error {
      return (500..<600).contains(status)
    }
    return isTransportFailure(error)
  }

  private static func isTransientHTTPStatus(_ status: Int) -> Bool {
    status == 429 || (500..<600).contains(status)
  }

  private static func response(for request: URLRequest, session: URLSession = .shared,
                               retryDelayNanoseconds: UInt64 = defaultRetryDelayNanoseconds,
                               allowRetry: Bool = false,
                               isPermitted: @Sendable () -> Bool = { true },
                               acquireSession: (@Sendable () async -> URLSession)? = nil,
                               releaseSession: (@Sendable (URLSession, Bool) async -> Void)? = nil) async throws -> Data {
    let path = request.url?.path ?? ""
    let operation = path.contains("kline") ? "chart" : path.contains("trending") ? "ranking"
      : path.contains("search") ? "search" : "quote"
    let maxAttempts = allowRetry && operation != "search" ? 2 : 1
    var currentRequest = request
    var firstAttemptSession: URLSession?
    for attempt in 0..<maxAttempts {
      guard isPermitted() else { throw MarketWidgetError.invalidConfiguration }
      let started = Date()
      let requestID = currentRequest.value(forHTTPHeaderField: "X-Onekey-Request-ID") ?? UUID().uuidString
      var status = 0
      let fallbackRetrySession: URLSession? = (attempt > 0 && acquireSession == nil && session === URLSession.shared)
        ? makeEphemeralSession() : nil
      defer { fallbackRetrySession?.finishTasksAndInvalidate() }
      let attemptSession: URLSession
      if let fallbackRetrySession {
        attemptSession = fallbackRetrySession
      } else if let acquireSession {
        attemptSession = await acquireSession()
        if !isPermitted() {
          if let releaseSession { await releaseSession(attemptSession, false) }
          throw MarketWidgetError.invalidConfiguration
        }
      } else {
        attemptSession = session
      }
      if attempt == 0 { firstAttemptSession = attemptSession }
      let usedFreshSession = attempt > 0 && (fallbackRetrySession != nil || attemptSession !== firstAttemptSession)
      MarketWidgetDiagnostics.event("request.started", [
        "requestId": requestID, "operation": operation, "attempt": attempt + 1, "freshSession": usedFreshSession,
      ])
      do {
        let (data, response) = try await attemptSession.data(for: currentRequest)
        status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if isTransientHTTPStatus(status) { throw MarketWidgetError.transientHTTPStatus(status) }
        guard (200..<300).contains(status), data.count <= 1_048_576 else { throw MarketWidgetError.invalidResponse }
        if fallbackRetrySession == nil, let releaseSession { await releaseSession(attemptSession, false) }
        MarketWidgetDiagnostics.event("request.completed", ["requestId": requestID, "operation": operation,
          "httpStatus": status, "durationMs": Int(Date().timeIntervalSince(started) * 1000), "attempt": attempt + 1])
        return data
      } catch {
        let shouldRetireSession = isTransportFailure(error)
        if fallbackRetrySession == nil, let releaseSession { await releaseSession(attemptSession, shouldRetireSession) }
        let permitted = isPermitted()
        let willRetry = attempt + 1 < maxAttempts && !Task.isCancelled && permitted && isImmediatelyRetryable(error)
        MarketWidgetDiagnostics.event("request.failed", ["requestId": requestID, "operation": operation,
          "httpStatus": status, "durationMs": Int(Date().timeIntervalSince(started) * 1000),
          "attempt": attempt + 1, "retrying": willRetry], error: error)
        if !permitted { throw MarketWidgetError.invalidConfiguration }
        guard willRetry else { throw error }
        if retryDelayNanoseconds > 0 {
          try await Task.sleep(nanoseconds: retryDelayNanoseconds)
        }
        guard isPermitted() else { throw MarketWidgetError.invalidConfiguration }
        let retryID = UUID().uuidString
        currentRequest.setValue(retryID, forHTTPHeaderField: "X-Onekey-Request-ID")
        currentRequest.setValue(retryID, forHTTPHeaderField: "X-Amzn-Trace-Id")
        currentRequest.timeoutInterval = min(currentRequest.timeoutInterval, 8)
      }
    }
    throw MarketWidgetError.invalidResponse
  }

  static func fetch(asset: MarketWidgetAsset, locale: String, store: MarketWidgetStore = MarketWidgetStore(),
                    session: URLSession = .shared, timeout: TimeInterval? = nil,
                    retryDelayNanoseconds: UInt64 = defaultRetryDelayNanoseconds,
                    acquireSession: (@Sendable () async -> URLSession)? = nil,
                    releaseSession: (@Sendable (URLSession, Bool) async -> Void)? = nil) async throws -> MarketWidgetQuote {
    guard store.permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
    let startedAt = Date()
    var request = try request(for: asset, locale: locale)
    if let timeout { request.timeoutInterval = timeout }
    let data = try await response(for: request, session: session,
      retryDelayNanoseconds: retryDelayNanoseconds, allowRetry: timeout == nil,
      isPermitted: { store.permitsRequests(for: asset) },
      acquireSession: acquireSession, releaseSession: releaseSession)
    let quote = try decode(data, asset: asset, fetchedAt: startedAt)
    // A detail request can finish after the host masks widgets or removes this asset.
    guard store.permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
    return quote.merging(store.quote(for: asset))
  }

  static func chartRequest(for asset: MarketWidgetAsset, locale: String, now: Date = Date()) throws -> URLRequest {
    guard asset.kind != .stock else { throw MarketWidgetError.invalidConfiguration }
    var request = try self.request(for: asset, locale: locale)
    guard let url = request.url, var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
      throw MarketWidgetError.invalidConfiguration
    }
    components.path = components.path.replacingOccurrences(of: "/detail", with: "/kline")
    let end = Int(now.timeIntervalSince1970)
    var query = components.queryItems ?? []
    if asset.kind == .token {
      query.removeAll { $0.name == "tokenAddress" }
      query.append(URLQueryItem(name: "tokenAddress", value: asset.contractAddress))
    }
    components.queryItems = query + [
      URLQueryItem(name: "interval", value: "5m"),
      URLQueryItem(name: "timeFrom", value: String(end - simpleDayWindow(for: asset))),
      URLQueryItem(name: "timeTo", value: String(end)),
    ]
    request.url = components.url
    return request
  }

  private static func simpleDayWindow(for asset: MarketWidgetAsset) -> Int {
    // Match the App's asset chart. The endpoint switches to hourly buckets at 24h.
    return asset.kind == .asset ? 86_100 : 86_400
  }

  private static func fetchChart(asset: MarketWidgetAsset, locale: String, now: Date, store: MarketWidgetStore,
                                 session: URLSession = .shared,
                                 acquireSession: (@Sendable () async -> URLSession)? = nil,
                                 releaseSession: (@Sendable (URLSession, Bool) async -> Void)? = nil) async throws -> [MarketWidgetChartPoint] {
    guard store.permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
    let request = try chartRequest(for: asset, locale: locale, now: now)
    return try decodeChart(try await response(for: request, session: session,
      isPermitted: { store.permitsRequests(for: asset) },
      acquireSession: acquireSession, releaseSession: releaseSession), asset: asset, now: now)
  }

  static func decodeChart(_ data: Data, asset: MarketWidgetAsset, now: Date = Date()) throws -> [MarketWidgetChartPoint] {
    let envelope = try JSONDecoder().decode(ChartEnvelope.self, from: data)
    guard envelope.code == 0, let values = envelope.data?.points, values.count <= 512 else {
      throw MarketWidgetError.invalidResponse
    }
    let end = floor(now.timeIntervalSince1970)
    let start = end - Double(simpleDayWindow(for: asset))
    let firstAllowed = asset.kind == .asset ? start : start - MarketWidgetQuote.simpleDayBucketSeconds
    // Exclude still-open 5m buckets so stale/incomplete tail candles never enter the chart cache.
    let lastClosed = end - MarketWidgetQuote.simpleDayBucketSeconds
    var timestamps = Set<Double>()
    let points = values.compactMap { point -> MarketWidgetChartPoint? in
      guard let close = point.c.value, let number = Double(close), number.isFinite, number > 0,
            point.t.isFinite, point.t >= firstAllowed,
            point.t <= lastClosed, timestamps.insert(point.t).inserted else { return nil }
      return .init(timestamp: point.t, value: number)
    }.sorted { $0.timestamp < $1.timestamp }
    guard points.count >= 2 else { throw MarketWidgetError.invalidResponse }
    // Keep both ends, including the exact opening price used for the day change.
    return MarketWidgetQuote.cappedPlotPoints(points)
  }

  static func decodeTrending(_ data: Data, fetchedAt: Date) throws -> MarketWidgetCatalog {
    let envelope = try JSONDecoder().decode(TrendingEnvelope.self, from: data)
    guard envelope.code == 0, let entries = envelope.data, entries.count <= 100 else {
      throw MarketWidgetError.invalidResponse
    }
    var seen = Set<String>()
    let assets = entries.compactMap { entry -> MarketWidgetAsset? in
      guard entry.stockId == nil, entry.perpsCoin == nil else { return nil }
      let asset: MarketWidgetAsset
      if let assetId = entry.assetId, !assetId.isEmpty {
        asset = .init(kind: .asset, assetId: assetId, chainId: nil, contractAddress: nil,
          isNative: nil, symbol: entry.symbol, name: entry.name, logoURL: entry.logoUrl)
      } else {
        asset = .init(kind: .token, assetId: nil, chainId: entry.network,
          contractAddress: entry.address, isNative: entry.isNative,
          requestTokenAddress: entry.address, symbol: entry.symbol, name: entry.name, logoURL: entry.logoUrl)
      }
      return asset.isValid && seen.insert(asset.id).inserted ? asset : nil
    }
    let catalog = MarketWidgetCatalog(assets: assets, fetchedAt: fetchedAt)
    guard catalog.isValid else { throw MarketWidgetError.invalidResponse }
    return catalog
  }

  static func validIconURL(_ value: String?) -> URL? {
    guard let value, value.count <= 2048, let url = URL(string: value), url.scheme == "https",
          url.user == nil, url.password == nil, url.port == nil,
          let host = url.host?.lowercased(),
          host == "onekey-asset.com" || host.hasSuffix(".onekey-asset.com")
            || host == "coin-images.coingecko.com" || host == "assets.coingecko.com" else { return nil }
    return url
  }

  private static func fetchIcon(from url: URL, for asset: MarketWidgetAsset, store: MarketWidgetStore,
                                session: URLSession = .shared, timeout: TimeInterval,
                                acquireSession: (@Sendable () async -> URLSession)? = nil,
                                releaseSession: (@Sendable (URLSession, Bool) async -> Void)? = nil) async -> Bool {
    guard store.permitsRequests(for: asset), store.icon(for: asset) == nil else { return false }
    let attemptSession: URLSession
    if let acquireSession {
      attemptSession = await acquireSession()
      guard store.permitsRequests(for: asset), store.icon(for: asset) == nil else {
        if let releaseSession { await releaseSession(attemptSession, false) }
        return false
      }
    } else {
      attemptSession = session
    }
    let data: Data
    let response: URLResponse
    do {
      (data, response) = try await attemptSession.data(for: URLRequest(url: url, timeoutInterval: timeout))
      if let releaseSession { await releaseSession(attemptSession, false) }
    } catch {
      if let releaseSession { await releaseSession(attemptSession, isTransportFailure(error)) }
      return false
    }
    guard let response = response as? HTTPURLResponse, response.statusCode == 200,
          validIconURL(response.url?.absoluteString) != nil, data.count <= 262_144,
          let source = CGImageSourceCreateWithData(data as CFData, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 96,
            kCGImageSourceCreateThumbnailWithTransform: true,
          ] as CFDictionary) else { return false }
    let png = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil) else { return false }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { return false }
    do {
      try store.saveIcon(png as Data, for: asset)
      return store.icon(for: asset) != nil
    } catch {
      return false
    }
  }

  static func decode(_ data: Data, asset: MarketWidgetAsset, fetchedAt: Date) throws -> MarketWidgetQuote {
    if asset.kind == .stock { return try decodeStock(data, asset: asset, fetchedAt: fetchedAt) }
    let envelope = try JSONDecoder().decode(Envelope.self, from: data)
    guard envelope.code == 0, let payload = envelope.data else { throw MarketWidgetError.invalidResponse }
    let fields: QuoteFields
    let symbol: String
    let name: String
    let logoURL: String?
    if asset.kind == .asset {
      guard let identity = payload.asset, identity.assetId == asset.assetId,
            let market = payload.market else { throw MarketWidgetError.invalidResponse }
      fields = market
      symbol = identity.symbol
      name = identity.name
      logoURL = identity.logoUrl
    } else {
      guard let token = payload.token,
            token.networkId == nil || token.networkId == asset.chainId else {
        throw MarketWidgetError.invalidResponse
      }
      let expected = asset.requestTokenAddress ?? asset.contractAddress ?? ""
      // Empty addresses need the returned network and native marker to identify the coin.
      let addressesMatch = !expected.isEmpty && (asset.chainId?.hasPrefix("evm--") == true
        ? token.address?.lowercased() == expected.lowercased() : token.address == expected)
      let verifiedNative = asset.isNative == true && token.isNative == true
        && token.networkId == asset.chainId
      guard !(asset.isNative == true && token.isNative == false),
            addressesMatch || verifiedNative else {
        throw MarketWidgetError.invalidResponse
      }
      fields = token
      symbol = token.symbol ?? asset.symbol
      name = token.name ?? asset.name
      logoURL = token.logoUrl
    }
    guard let price = fields.price?.value,
          let value = MarketWidgetQuote.decimal(price), value >= 0 else {
      throw MarketWidgetError.invalidQuote
    }
    let enriched = MarketWidgetAsset(kind: asset.kind, assetId: asset.assetId,
      chainId: asset.chainId, contractAddress: asset.contractAddress, isNative: asset.isNative,
      requestTokenAddress: asset.requestTokenAddress,
      symbol: symbol, name: name, logoURL: logoURL ?? asset.logoURL)
    let quote = MarketWidgetQuote(asset: enriched, price: price,
      change24h: fields.priceChange24hPercent?.value.flatMap {
        MarketWidgetQuote.decimal($0) == nil ? nil : $0
      }, fetchedAt: fetchedAt)
    guard quote.isValid else { throw MarketWidgetError.invalidQuote }
    return quote
  }

  static func decodeStock(_ data: Data, asset: MarketWidgetAsset, fetchedAt: Date) throws -> MarketWidgetQuote {
    let envelope = try JSONDecoder().decode(StockEnvelope.self, from: data)
    guard envelope.code == 0, let payload = envelope.data,
          payload.stockId.uppercased() == asset.stockId, payload.currency == "USD",
          let price = payload.price?.value, let value = MarketWidgetQuote.decimal(price), value >= 0 else {
      throw MarketWidgetError.invalidResponse
    }
    let enriched = MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
      isNative: nil, symbol: payload.symbol ?? asset.symbol, name: payload.name ?? asset.name,
      logoURL: payload.logoUrl ?? asset.logoURL, stockId: asset.stockId)
    let prices = payload.sparkline?.compactMap { $0.value.flatMap(Double.init) } ?? []
    let validSamples = (2...10_000).contains(prices.count)
      && prices.count == payload.sparkline?.count && prices.allSatisfy { $0.isFinite && $0 > 0 }
    let count = min(prices.count, MarketWidgetQuote.maxPlotPoints)
    let samples = validSamples ? (0..<count).map { prices[$0 * (prices.count - 1) / (count - 1)] } : nil
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    var updated = payload.priceUpdatedAt.flatMap { formatter.date(from: $0) }
    if updated == nil {
      formatter.formatOptions = [.withInternetDateTime]
      updated = payload.priceUpdatedAt.flatMap { formatter.date(from: $0) }
    }
    if let date = updated, date.timeIntervalSince1970 <= 0 || date > fetchedAt.addingTimeInterval(60) { updated = nil }
    let quote = MarketWidgetQuote(asset: enriched, price: price,
      change24h: payload.priceChange24hPercent?.value.flatMap { MarketWidgetQuote.decimal($0) == nil ? nil : $0 },
      fetchedAt: fetchedAt, stockSparkline: samples, priceUpdatedAt: updated,
      marketClosed: payload.marketStatus.map { !$0.isOpen })
    guard quote.isValid else { throw MarketWidgetError.invalidQuote }
    return quote
  }

  private struct StockEnvelope: Decodable { let code: Int; let data: StockPayload? }
  private struct StockSearchEnvelope: Decodable { let code: Int; let data: StockSearchPayload? }
  private struct StockSearchPayload: Decodable { let items: [StockPayload] }
  private struct StockPayload: Decodable {
    let stockId: String
    let currency: String
    let symbol: String?
    let name: String?
    let logoUrl: String?
    let price: NumericValue?
    let priceChange24hPercent: NumericValue?
    let priceUpdatedAt: String?
    let sparkline: [NumericValue]?
    let marketStatus: StockMarketStatus?
  }
  private struct StockMarketStatus: Decodable { let isOpen: Bool }

  private struct Envelope: Decodable { let code: Int; let data: Payload? }
  private struct Payload: Decodable {
    let asset: AssetIdentity?
    let market: QuoteFields?
    let token: QuoteFields?
  }
  private struct AssetIdentity: Decodable {
    let assetId: String
    let symbol: String
    let name: String
    let logoUrl: String?
  }
  private struct QuoteFields: Decodable {
    let price: NumericValue?
    let priceChange24hPercent: NumericValue?
    let address: String?
    let networkId: String?
    let isNative: Bool?
    let symbol: String?
    let name: String?
    let logoUrl: String?
  }
  private struct ChartEnvelope: Decodable { let code: Int; let data: ChartPayload? }
  private struct ChartPayload: Decodable { let points: [ChartPoint] }
  private struct ChartPoint: Decodable { let t: Double; let c: NumericValue }
  private struct TrendingEnvelope: Decodable { let code: Int; let data: [TrendingAsset]? }
  private struct TrendingAsset: Decodable {
    let assetId: String?
    let stockId: String?
    let perpsCoin: String?
    let network: String?
    let address: String?
    let isNative: Bool?
    let symbol: String
    let name: String
    let logoUrl: String?
  }
  private struct NumericValue: Decodable {
    let value: String?
    init(from decoder: Decoder) throws {
      let container = try decoder.singleValueContainer()
      if let string = try? container.decode(String.self) { value = string }
      else if let number = try? container.decode(Decimal.self) { value = NSDecimalNumber(decimal: number).stringValue }
      else { value = nil }
    }
  }
}
