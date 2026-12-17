import Foundation

// Compile with SharedMarketWidget sources and both market timeline provider files.
@main
struct MarketLockScreenTests {
  private static var checks = 0

  private static func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    checks += 1
    precondition(condition(), message)
  }

  static func main() async throws {
    try await checkSlotOrderAndQuoteSharing()
    try await checkIndependentSelections()
    try await checkChartRequests()
    try await checkPrivacyDuringRequest()
    try await checkPrivacyAfterTimelinePublished()
    try await checkWatchlistChangedDuringRefresh()
    try checkUnstoredQuoteAfterWatchlistChange()
    try checkCacheWrittenDuringRefresh()
    try await checkSelectionWriteFailure()
    try await checkEmptySelection()
    try await checkCachedQuotes()
    try await checkChartExpiresDuringCachedDisplay()
    print("MarketLockScreenTests: \(checks) checks passed")
  }

  private static func checkSlotOrderAndQuoteSharing() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    let ethereumFinished = LockScreenRequestGate()
    LockScreenURLProtocol.configure { request in
      if assetID(request) == "btc" {
        await ethereumFinished.wait()
      } else {
        await ethereumFinished.open()
      }
      return try response(request)
    }

    let list = await MarketLockScreenTimeline.timeline(assets: [bitcoin, ethereum, bitcoin],
      isWatchlist: true, includingChart: false, store: fixture.store, service: fixture.service)
    expect(list.entries.first?.rows.map(\.asset.id) == [bitcoin.id, ethereum.id, bitcoin.id],
           "Repeated assets keep their configured slots when requests complete out of order")
    expect(list.entries.first?.rows.map { $0.quote?.price } == ["77000.12", "2200.34", "77000.12"],
           "Each completed price belongs to its original slot")
    expect(LockScreenURLProtocol.requests.count == 2,
           "A duplicate list slot shares its in-flight price request")

    for kind in ["compact", "price"] {
      let single = await MarketLockScreenTimeline.timeline(assets: [bitcoin],
        isWatchlist: false, includingChart: false, store: fixture.store, service: fixture.service)
      expect(single.entries.first?.rows.first?.quote?.price == "77000.12",
             "The \(kind) instance reuses the list's cached quote")
    }
    expect(LockScreenURLProtocol.requests.count == 2,
           "List, compact and price instances share prices without extra requests")
    expect(LockScreenURLProtocol.requests.allSatisfy { $0.url?.path.hasSuffix("/detail") == true },
           "Price-only lock-screen widgets never request a chart or ranking")
  }

  private static func checkIndependentSelections() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    let solana = MarketWidgetAsset.defaults[2]
    try fixture.configure([bitcoin])
    try fixture.store.saveTrending(MarketWidgetCatalog(assets: [bitcoin], fetchedAt: Date()))
    LockScreenURLProtocol.configure { request in try response(request) }

    _ = await MarketLockScreenTimeline.timeline(assets: [bitcoin],
      isWatchlist: false, includingChart: false, store: fixture.store, service: fixture.service)
    let secondSelection = [bitcoin]
    let edited = await MarketLockScreenTimeline.timeline(assets: [ethereum],
      isWatchlist: false, includingChart: false, store: fixture.store, service: fixture.service)
    expect(edited.entries.first?.rows.first?.asset.id == ethereum.id,
           "A searched asset can become a widget's selection without joining the watchlist or ranking")
    let unchanged = MarketLockScreenTimeline.snapshot(assets: secondSelection,
      isWatchlist: false, store: fixture.store)
    expect(unchanged.rows.first?.asset.id == bitcoin.id && unchanged.rows.first?.quote?.price == "77000.12",
           "Editing one previously identical widget leaves the other's selected asset and quote intact")

    try fixture.configure([solana])
    try fixture.store.saveTrending(MarketWidgetCatalog(assets: [solana], fetchedAt: Date()))
    let reopened = MarketWidgetStore(directory: fixture.directory)
    expect(reopened.lockScreenAsset(id: bitcoin.id)?.id == bitcoin.id && reopened.permitsRequests(for: bitcoin),
           "A selected asset remains available after leaving both watchlist and ranking")
    let old = MarketWidgetQuote(asset: bitcoin, price: "76000", change24h: "-2",
      fetchedAt: Date().addingTimeInterval(-600))
    let directoryForRefresh = fixture.directory.appendingPathComponent("fresh-selection")
    let refreshStore = MarketWidgetStore(directory: directoryForRefresh)
    try refreshStore.rememberLockScreenAssets([bitcoin])
    try refreshStore.saveQuote(old)
    let refreshReader = MarketWidgetStore(directory: directoryForRefresh)
    let refreshService = MarketWidgetService(store: refreshReader, session: fixture.session)
    let refreshed = await MarketLockScreenTimeline.timeline(assets: secondSelection,
      isWatchlist: false, includingChart: false, store: refreshReader, service: refreshService)
    expect(refreshed.entries.first?.rows.first?.quote?.price == "77000.12",
           "A persisted off-ranking selection can fetch a fresh price after cached data expires")
  }

  private static func checkChartRequests() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let bitcoin = MarketWidgetAsset.defaults[0]
    LockScreenURLProtocol.configure { request in try response(request) }
    async let first = MarketLockScreenTimeline.timeline(assets: [bitcoin],
      isWatchlist: false, includingChart: true, store: fixture.store, service: fixture.service)
    async let second = MarketLockScreenTimeline.timeline(assets: [bitcoin],
      isWatchlist: false, includingChart: true, store: fixture.store, service: fixture.service)
    let results = await [first, second]
    expect(results.allSatisfy { $0.entries.first?.rows.first?.quote?.chart?.count == 24 },
           "Both chart instances receive the 24-hour series")
    expect(LockScreenURLProtocol.requests.filter { $0.url?.path.hasSuffix("/detail") == true }.count == 1,
           "Concurrent chart instances share the price request")
    expect(LockScreenURLProtocol.requests.filter { $0.url?.path.hasSuffix("/kline") == true }.count == 1,
           "Concurrent chart instances share the chart request")
    let chartRequest = LockScreenURLProtocol.requests.first { $0.url?.path.hasSuffix("/kline") == true }!
    let parameters = URLComponents(url: chartRequest.url!, resolvingAgainstBaseURL: false)?.queryItems ?? []
    let from = parameters.first { $0.name == "timeFrom" }.flatMap { Int($0.value ?? "") }
    let to = parameters.first { $0.name == "timeTo" }.flatMap { Int($0.value ?? "") }
    expect(from != nil && to != nil && to! - from! == 86100,
           "The lock-screen asset chart requests the simple-day history window")

    let reopened = MarketWidgetStore(directory: fixture.directory)
    let anotherService = MarketWidgetService(store: reopened, session: fixture.session)
    let cached = await MarketLockScreenTimeline.timeline(assets: [bitcoin],
      isWatchlist: false, includingChart: true, store: reopened, service: anotherService)
    expect(cached.entries.first?.rows.first?.quote?.chart?.count == 24 && LockScreenURLProtocol.requests.count == 2,
           "A new service instance reuses the shared price and chart files")
  }

  private static func checkPrivacyDuringRequest() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let bitcoin = MarketWidgetAsset.defaults[0]
    let started = LockScreenRequestGate()
    let resume = LockScreenRequestGate()
    LockScreenURLProtocol.configure { request in
      await started.open()
      await resume.wait()
      return try response(request)
    }
    let pending = Task {
      await MarketLockScreenTimeline.timeline(assets: [bitcoin], isWatchlist: false,
        includingChart: true, store: fixture.store, service: fixture.service)
    }
    await started.wait()
    try fixture.configure([], masked: true)
    await resume.open()
    let result = await pending.value
    expect(result.entries.first?.rows.isEmpty == true,
           "Privacy enabled during a suspended price request publishes no rows")
    expect(fixture.store.quote(for: bitcoin) == nil && fixture.store.lockScreenAsset(id: bitcoin.id) == nil,
           "A late price response cannot restore masked quotes or selections")
    expect(LockScreenURLProtocol.requests.count == 1,
           "Privacy interrupts the price-to-chart sequence before a chart request starts")
    let snapshot = MarketLockScreenTimeline.snapshot(assets: [bitcoin], isWatchlist: false, store: fixture.store)
    expect(snapshot.rows.isEmpty, "Masked snapshot never exposes the intent's selected asset")
  }

  private static func checkPrivacyAfterTimelinePublished() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let asset = MarketWidgetAsset.defaults[0]
    try fixture.configure([asset])
    let fetchedAt = Date().addingTimeInterval(-30)
    let quote = MarketWidgetQuote(asset: asset, price: "123.45", change24h: "2.5", fetchedAt: fetchedAt)
    try fixture.store.saveQuote(quote)
    LockScreenURLProtocol.configure { try response($0) }

    let published = await MarketLockScreenTimeline.timeline(assets: [asset], isWatchlist: false,
      includingChart: false, store: fixture.store, service: fixture.service)
    expect(published.entries.first?.rows.first?.quote?.price == quote.price &&
      published.entries.allSatisfy { $0.canDisplayOnLockScreen(store: fixture.store) },
      "Unmasked timeline entries can archive their cached quotes")

    try fixture.configure([], masked: true)
    expect(published.entries.allSatisfy { !$0.canDisplayOnLockScreen(store: fixture.store) },
      "Views archived after a privacy change hide quotes from an already generated timeline")
    expect(MarketWidgetEntry.preview(isWatchlist: false).canDisplayOnLockScreen(store: fixture.store),
      "The Widget gallery can still archive synthetic placeholder data")

    let masked = await MarketLockScreenTimeline.timeline(assets: [asset], isWatchlist: false,
      includingChart: true, store: fixture.store, service: fixture.service)
    expect(masked.entries.allSatisfy { $0.rows.isEmpty }, "A reload after masking publishes no assets")
    expect(LockScreenURLProtocol.requests.isEmpty, "Cached display and masked reload start no market requests")
  }

  private static func checkWatchlistChangedDuringRefresh() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    let solana = MarketWidgetAsset.defaults[2]
    try fixture.configure([bitcoin, ethereum])
    let cachedAt = Date().addingTimeInterval(-6 * 60)
    try fixture.store.saveQuote(MarketWidgetQuote(asset: ethereum, price: "2222", change24h: nil, fetchedAt: cachedAt))
    let started = LockScreenRequestGate()
    let resume = LockScreenRequestGate()
    LockScreenURLProtocol.configure { request in
      if assetID(request) == "eth" { throw URLError(.notConnectedToInternet) }
      await started.open()
      await resume.wait()
      return try response(request)
    }
    let pending = Task {
      await MarketLockScreenTimeline.timeline(assets: [bitcoin, ethereum], isWatchlist: true,
        includingChart: false, store: fixture.store, service: fixture.service)
    }

    await started.wait()
    try fixture.configure([bitcoin, ethereum, solana])
    await resume.open()
    let timeline = await pending.value
    let entry = timeline.entries[0]
    expect(entry.rows.map { $0.quote?.price } == ["77000.12", "2222"],
      "The final snapshot displays the saved BTC quote and the ETH fallback after a watchlist edit")
    expect(entry.rows.map { $0.lockScreenCacheDate(at: entry.date) } == [nil, cachedAt],
      "Only the failed ETH request shows a cache marker when the watchlist changes")
  }

  private static func checkUnstoredQuoteAfterWatchlistChange() throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let bitcoin = MarketWidgetAsset.defaults[0]
    let ethereum = MarketWidgetAsset.defaults[1]
    let now = Date()
    let cachedAt = now.addingTimeInterval(-360)
    try fixture.configure([bitcoin])
    try fixture.store.saveQuote(MarketWidgetQuote(asset: bitcoin, price: "123.45", change24h: nil, fetchedAt: cachedAt))
    let initial = MarketLockScreenTimeline.snapshot(assets: [bitcoin], isWatchlist: false, store: fixture.store)
    try fixture.configure([bitcoin, ethereum])

    // A request can return its quote even after the cache write fails.
    let fetched = MarketWidgetQuote(asset: bitcoin, price: "77000", change24h: nil, fetchedAt: now.addingTimeInterval(-1))
    let stale = MarketLockScreenTimeline.finishRefresh(initial: initial, fetched: [bitcoin.id: fetched], store: fixture.store)
    expect(stale.rows.first?.quote?.price == "123.45" && stale.rows.first?.lockScreenCacheDate(at: stale.date) == cachedAt,
      "An unsaved refresh must keep the cached timestamp when a configuration change selects the older shared quote")

    try fixture.store.saveQuote(MarketWidgetQuote(asset: bitcoin, price: "78000", change24h: nil, fetchedAt: now))
    let updated = MarketLockScreenTimeline.finishRefresh(initial: initial, fetched: [bitcoin.id: fetched], store: fixture.store)
    expect(updated.rows.first?.quote?.price == "78000" && updated.rows.first?.lockScreenCacheDate(at: updated.date) == nil,
      "A newer quote written by the App still displays as fresh")
  }

  private static func checkCacheWrittenDuringRefresh() throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let bitcoin = MarketWidgetAsset.defaults[0], ethereum = MarketWidgetAsset.defaults[1]
    try fixture.configure([bitcoin, ethereum])
    let initial = MarketLockScreenTimeline.snapshot(assets: [ethereum, bitcoin, ethereum],
      isWatchlist: true, store: fixture.store)
    expect(initial.rows.allSatisfy { $0.quote == nil }, "The refresh begins with an empty cache")
    // ETH failed, then the App wrote its first quote before BTC finished.
    let update = MarketWidgetQuote(asset: ethereum, price: "2222", change24h: nil, fetchedAt: Date())
    try MarketWidgetStore(directory: fixture.directory).saveQuote(update)
    let btc = MarketWidgetQuote(asset: bitcoin, price: "77000", change24h: nil, fetchedAt: Date())
    let entry = MarketLockScreenTimeline.finishRefresh(initial: initial, fetched: [bitcoin.id: btc], store: fixture.store)
    expect(entry.rows.map { $0.quote?.price } == ["2222", "77000", "2222"],
      "Both failed slots pick up the late ETH quote and retain their configured order")
    expect(entry.rows.map { $0.lockScreenCacheDate(at: entry.date) } == [update.fetchedAt, nil, update.fetchedAt],
      "Only failed slots show the cache marker")
  }

  private static func checkSelectionWriteFailure() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let asset = MarketWidgetAsset.defaults[0]
    try fixture.configure([asset])
    let timestamp = Date().addingTimeInterval(-360)
    try fixture.store.saveQuote(MarketWidgetQuote(asset: asset, price: "123.45", change24h: nil, fetchedAt: timestamp))
    // Force the atomic file replacement to fail while the quote and configuration remain readable.
    try FileManager.default.createDirectory(at: fixture.directory.appendingPathComponent("lock-screen-assets-v1.json"),
      withIntermediateDirectories: false)
    LockScreenURLProtocol.configure { try response($0) }
    let timeline = await MarketLockScreenTimeline.timeline(assets: [asset], isWatchlist: false,
      includingChart: false, store: fixture.store, service: fixture.service)
    let entry = timeline.entries[0]
    expect(entry.rows[0].quote?.price == "123.45" && entry.rows[0].lockScreenCacheDate(at: entry.date) == timestamp,
      "Skipping the refresh after a write failure marks even a six-minute-old price as cached")
    expect(LockScreenURLProtocol.requests.isEmpty, "A failed selection write never starts a market request")
  }

  private static func checkEmptySelection() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    try fixture.configure(MarketWidgetAsset.defaults)
    try fixture.store.saveTrending(MarketWidgetCatalog(assets: MarketWidgetAsset.defaults, fetchedAt: Date()))
    LockScreenURLProtocol.configure { request in try response(request) }
    for isWatchlist in [false, true] {
      let result = await MarketLockScreenTimeline.timeline(assets: [], isWatchlist: isWatchlist,
        includingChart: true, store: fixture.store, service: fixture.service)
      expect(result.entries.first?.rows.isEmpty == true && result.entries.first?.selectionUnavailable == true,
             "An empty selection remains empty instead of adopting a default or ranked asset")
    }
    expect(LockScreenURLProtocol.requests.isEmpty, "An empty selection does not start market requests")
  }

  private static func checkCachedQuotes() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let asset = MarketWidgetAsset.defaults[0]
    try fixture.configure([asset])
    let now = Date()
    try fixture.store.saveQuote(MarketWidgetQuote(asset: asset, price: "123.45", change24h: "2.5",
      fetchedAt: now.addingTimeInterval(-7 * 86400)))
    let snapshot = MarketLockScreenTimeline.snapshot(assets: [asset], isWatchlist: false, store: fixture.store, at: now)
    let cached = snapshot.rows[0]
    expect(cached.quote?.price == "123.45" && cached.lockScreenCacheDate(at: now) == cached.quote?.fetchedAt,
      "A seven-day-old snapshot retains the price and identifies the time of the last quote")
    LockScreenURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    for chart in [false, true] {
      let timeline = await MarketLockScreenTimeline.timeline(assets: [asset], isWatchlist: false,
        includingChart: chart, store: fixture.store, service: fixture.service)
      expect(timeline.entries[0].rows[0].quote?.price == "123.45" && timeline.entries[0].rows[0].failed,
        "An offline refresh keeps the cached price after rereading the unmasked configuration")
      expect(timeline.entries.allSatisfy { entry in
        entry.rows.first?.quote?.price == "123.45" && entry.rows.first?.lockScreenCacheDate(at: entry.date) == cached.quote?.fetchedAt
      }, "A delayed reload keeps the last quoted price and time")
    }
    let missing = MarketWidgetAsset.defaults[1]
    let offline = await MarketLockScreenTimeline.timeline(assets: [asset, missing], isWatchlist: true,
      includingChart: false, store: fixture.store, service: fixture.service)
    expect(offline.entries[0].rows.map { $0.quote?.price } == ["123.45", nil],
      "A failed watchlist slot cannot borrow another asset's cached price")
    let recent = now.addingTimeInterval(-6 * 60)
    try fixture.store.saveQuote(MarketWidgetQuote(asset: asset, price: "222", change24h: nil, fetchedAt: recent))
    let failed = await MarketLockScreenTimeline.timeline(assets: [asset], isWatchlist: false,
      includingChart: false, store: fixture.store, service: fixture.service)
    expect(failed.entries[0].rows[0].lockScreenCacheDate(at: now) == recent,
      "A failed refresh marks even a six-minute-old quote as cached")
    LockScreenURLProtocol.configure { try response($0) }
    let refreshed = await MarketLockScreenTimeline.timeline(assets: [asset], isWatchlist: false,
      includingChart: true, store: fixture.store, service: fixture.service)
    let first = refreshed.entries[0]
    let row = first.rows[0]
    expect(row.quote?.price == "77000.12" && row.lockScreenCacheDate(at: first.date) == nil,
      "A successful refresh replaces the cached quote and clears its marker")
    let quote = row.quote!
    let staleAt = quote.fetchedAt.addingTimeInterval(15 * 60)
    let stale = refreshed.entries.first { $0.date == staleAt }
    expect(stale?.rows.first?.quote?.price == quote.price &&
      stale?.rows.first?.lockScreenCacheDate(at: staleAt) == quote.fetchedAt,
      "The normal widget keeps the price and shows its timestamp when the quote reaches 15 minutes")
    let delayedDate = first.date.addingTimeInterval(24 * 3600)
    let displayed = refreshed.entries.last { $0.date <= delayedDate }
    expect(displayed?.rows.first?.quote?.price == quote.price &&
      displayed?.rows.first?.lockScreenCacheDate(at: delayedDate) == quote.fetchedAt,
      "The last scheduled entry still shows the cached price and time if WidgetKit has not reloaded")
    expect(LockScreenURLProtocol.requests.count == 2, "Future presentation entries add no price or chart requests")
    let second = MarketWidgetAsset.defaults[1]
    let fetched = Date().addingTimeInterval(-30)
    try fixture.store.saveQuote(MarketWidgetQuote(asset: second, price: "2200.34", change24h: nil, fetchedAt: fetched))
    let delayed = await MarketLockScreenTimeline.timeline(assets: [second, asset], isWatchlist: true,
      includingChart: false, store: fixture.store, service: fixture.service)
    let boundary = fetched.addingTimeInterval(900)
    let mixed = delayed.entries.first { $0.date == boundary }
    expect(mixed?.rows.map { $0.quote?.price } == ["2200.34", "77000.12"] &&
      mixed?.rows.map { $0.lockScreenCacheDate(at: boundary) } == [fetched, nil],
      "A reused quote shows its timestamp at expiry and both list prices remain visible")
    expect(LockScreenURLProtocol.requests.count == 2, "A second timeline can reuse both cached prices")
  }

  private static func checkChartExpiresDuringCachedDisplay() async throws {
    let fixture = try LockScreenFixture()
    defer { fixture.close() }
    let asset = MarketWidgetAsset.defaults[0]
    try fixture.configure([asset])
    let now = Date()
    let points = (0..<24).map { offset in
      MarketWidgetChartPoint(timestamp: now.timeIntervalSince1970 - Double(23 - offset) * 3600, value: 123.45)
    }
    let chartFetchedAt = now.addingTimeInterval(-55 * 60)
    try fixture.store.saveQuote(MarketWidgetQuote(asset: asset, price: "123.45", change24h: "2.5",
      fetchedAt: chartFetchedAt, chart: points, chartFetchedAt: chartFetchedAt))
    LockScreenURLProtocol.configure { _ in throw URLError(.notConnectedToInternet) }
    let timeline = await MarketLockScreenTimeline.timeline(assets: [asset], isWatchlist: false,
      includingChart: true, store: fixture.store, service: fixture.service)
    let expiry = chartFetchedAt.addingTimeInterval(3600)
    let expired = timeline.entries.first { $0.date == expiry }
    expect(timeline.entries[0].rows[0].quote?.chart?.count == 24,
      "The offline timeline can show a still-valid cached chart")
    expect(expired?.rows[0].quote?.price == "123.45" && expired?.rows[0].quote?.chart == nil,
      "Chart expiry removes only the curve within the cached display window")
    expect(timeline.entries.last?.rows.first?.quote?.price == "123.45",
      "The last scheduled entry retains the quote when the curve expires")
  }

  private static func assetID(_ request: URLRequest) -> String? {
    guard let url = request.url else { return nil }
    return URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
      .first { $0.name == "assetId" }?.value
  }

  private static func response(_ request: URLRequest) throws -> Data {
    guard let url = request.url, let id = assetID(request),
          let index = MarketWidgetAsset.defaults.firstIndex(where: { $0.assetId == id }) else {
      throw URLError(.badURL)
    }
    if url.path.hasSuffix("/kline") {
      guard let end = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
        .first(where: { $0.name == "timeTo" })?.value.flatMap(Double.init) else {
        throw URLError(.badURL)
      }
      let points = (0..<24).map { index in
        ["t": end - Double(23 - index) * 3600 - 300, "c": 70000 + Double(index)]
      }
      return try JSONSerialization.data(withJSONObject: ["code": 0, "data": ["points": points]])
    }
    guard url.path.hasSuffix("/detail") else { throw URLError(.unsupportedURL) }
    let asset = MarketWidgetAsset.defaults[index]
    return try JSONSerialization.data(withJSONObject: ["code": 0, "data": [
      "asset": ["assetId": id, "symbol": asset.symbol, "name": asset.name],
      "market": ["price": ["77000.12", "2200.34", "95.67"][index], "priceChange24hPercent": "-2.3"],
    ]])
  }
}

private struct LockScreenFixture {
  let directory: URL
  let store: MarketWidgetStore
  let session: URLSession
  let service: MarketWidgetService

  init() throws {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let store = MarketWidgetStore(directory: directory)
    self.store = store
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [LockScreenURLProtocol.self]
    session = URLSession(configuration: configuration)
    service = MarketWidgetService(store: store, session: session)
    try configure([])
  }

  func configure(_ assets: [MarketWidgetAsset], masked: Bool = false) throws {
    let configuration = MarketWidgetConfiguration(schemaVersion: 1, assets: assets,
      greenUp: true, locale: "en-US", privacyMasked: masked)
    try store.saveConfiguration(json: String(decoding: JSONEncoder().encode(configuration), as: UTF8.self))
  }

  func close() {
    session.invalidateAndCancel()
    try? FileManager.default.removeItem(at: directory)
  }
}

private actor LockScreenRequestGate {
  private var opened = false
  private var waiters: [CheckedContinuation<Void, Never>] = []

  func wait() async {
    if opened { return }
    await withCheckedContinuation { waiters.append($0) }
  }

  func open() {
    opened = true
    let waiting = waiters
    waiters = []
    for waiter in waiting { waiter.resume() }
  }
}

private final class LockScreenURLProtocol: URLProtocol, @unchecked Sendable {
  private static let lock = NSLock()
  private static var handler: ((URLRequest) async throws -> Data)?
  private static var recorded: [URLRequest] = []

  static func configure(_ handler: @escaping (URLRequest) async throws -> Data) {
    lock.lock()
    self.handler = handler
    recorded = []
    lock.unlock()
  }

  static var requests: [URLRequest] {
    lock.lock()
    defer { lock.unlock() }
    return recorded
  }

  private static func begin(_ request: URLRequest) -> ((URLRequest) async throws -> Data)? {
    lock.lock()
    defer { lock.unlock() }
    recorded.append(request)
    return handler
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    let handler = Self.begin(request)
    Task {
      do {
        guard let handler, let url = request.url,
              let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil) else {
          throw URLError(.badServerResponse)
        }
        let data = try await handler(request)
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
      } catch {
        client?.urlProtocol(self, didFailWithError: error)
      }
    }
  }

  override func stopLoading() {}
}
