internal import CryptoKit
import Foundation

struct MarketWidgetAsset: Codable, Hashable, Identifiable {
  enum Kind: String, Codable { case asset, token, stock }
  let kind: Kind
  let assetId: String?
  let chainId: String?
  let contractAddress: String?
  let isNative: Bool?
  var requestTokenAddress: String? = nil
  let symbol: String
  let name: String
  var logoURL: String? = nil
  var stockId: String? = nil

  var id: String {
    switch kind {
    case .stock: return "stock:\(stockId ?? "")"
    case .asset: return "asset:\(assetId ?? "")"
    case .token: return "token:\(chainId ?? "")|\(isNative == true)|\(contractAddress ?? "")"
    }
  }

  var displaySymbol: String {
    if !symbol.isEmpty { return symbol }
    if let stockId { return stockId }
    if let assetId { return assetId }
    if isNative == true { return chainId ?? "—" }
    let address = contractAddress ?? ""
    return address.count > 14 ? "\(address.prefix(6))…\(address.suffix(4))" : address
  }

  var detailURL: URL? {
    var components = URLComponents()
    components.scheme = "onekey-wallet"
    components.host = "market_widget"
    if kind == .stock {
      components.queryItems = [URLQueryItem(name: "stockId", value: stockId)]
    } else if kind == .asset {
      components.queryItems = [URLQueryItem(name: "assetId", value: assetId)]
    } else {
      components.queryItems = [
        URLQueryItem(name: "chainId", value: chainId),
        URLQueryItem(name: "contractAddress", value: contractAddress),
        URLQueryItem(name: "isNative", value: isNative == true ? "true" : "false"),
      ]
    }
    return components.url
  }

  var isValid: Bool {
    guard symbol.count <= 80, name.count <= 200, (logoURL?.count ?? 0) <= 2048 else { return false }
    switch kind {
    case .stock:
      return stockId?.range(of: #"\A[A-Z0-9][A-Z0-9._:-]{0,127}\z"#, options: .regularExpression) != nil
        && assetId == nil && chainId == nil && contractAddress == nil && isNative == nil
    case .asset:
      return Self.validIdentifier(assetId, maximum: 128) && chainId == nil && stockId == nil
    case .token:
      guard Self.validIdentifier(chainId, maximum: 64), assetId == nil, stockId == nil,
            let address = contractAddress, Self.validAddress(address)
      else { return false }
      if let requestTokenAddress,
         !Self.validAddress(requestTokenAddress) {
        return false
      }
      return isNative == true || !address.isEmpty
    }
  }

  private static let addressCharacters = CharacterSet(charactersIn:
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._:/~-")
  private static let identifierCharacters = CharacterSet(charactersIn:
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.:")

  private static func validAddress(_ value: String) -> Bool {
    value.count <= 256 && value.unicodeScalars.allSatisfy {
      addressCharacters.contains($0)
    }
  }

  private static func validIdentifier(_ value: String?, maximum: Int) -> Bool {
    guard let value, !value.isEmpty, value.count <= maximum else { return false }
    return value.unicodeScalars.allSatisfy {
      identifierCharacters.contains($0)
    }
  }

  static let defaults: [MarketWidgetAsset] = [
    .init(kind: .asset, assetId: "btc", chainId: nil, contractAddress: nil,
          isNative: nil, symbol: "BTC", name: "Bitcoin"),
    .init(kind: .asset, assetId: "eth", chainId: nil, contractAddress: nil,
          isNative: nil, symbol: "ETH", name: "Ethereum"),
    .init(kind: .asset, assetId: "sol", chainId: nil, contractAddress: nil,
          isNative: nil, symbol: "SOL", name: "Solana"),
  ]

  var previewIconName: String? {
    guard kind == .asset, let assetId, ["btc", "eth", "sol"].contains(assetId) else { return nil }
    return "MarketWidget-\(assetId)"
  }
}

struct MarketWidgetConfiguration: Codable, Equatable {
  static let maximumBytes = 1_048_576
  let schemaVersion: Int
  let assets: [MarketWidgetAsset]
  let greenUp: Bool
  let locale: String
  var privacyMasked: Bool? = nil

  var isValid: Bool {
    schemaVersion == 1 && assets.allSatisfy(\.isValid)
      && !locale.isEmpty && locale.count <= 50
      && locale.unicodeScalars.allSatisfy {
        CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_").contains($0)
      }
      && Set(assets.map(\.id)).count == assets.count
  }

  var displayAssets: [MarketWidgetAsset] {
    privacyMasked == true ? [] : (assets.isEmpty ? MarketWidgetAsset.defaults : assets)
  }

  func asset(withID id: String) -> MarketWidgetAsset? {
    displayAssets.first { $0.id == id }
  }

  static let initial = MarketWidgetConfiguration(
    schemaVersion: 1, assets: [], greenUp: true, locale: Locale.current.identifier
  )
}

enum MarketWidgetConfigurationState {
  case available(MarketWidgetConfiguration)
  case invalid

  var configuration: MarketWidgetConfiguration? {
    if case .available(let configuration) = self { return configuration }
    return nil
  }
}

struct MarketWidgetQuote: Codable {
  static let chartLifetime: TimeInterval = 3600
  static let appQuoteLifetime: TimeInterval = 300
  static let simpleDayBucketSeconds: TimeInterval = 300
  /// Points drawn in a ~90pt sparkline. Denser series read as noise at widget size.
  static let maxPlotPoints = 24

  /// Zeros between the decimal point and the first significant digit, e.g. 2 for 0.003.
  /// Prices below 1 show these plus four significant digits, matching the App's `formatPrice`.
  static func leadingZeroDecimals(_ value: Decimal) -> Int {
    var remaining = abs(value)
    guard remaining > 0, remaining < 1 else { return 0 }
    var zeros = 0
    while remaining < Decimal(sign: .plus, exponent: -1, significand: 1) {
      remaining *= 10
      zeros += 1
    }
    return zeros
  }
  let asset: MarketWidgetAsset
  let price: String
  let change24h: String?
  // Request start orders concurrent detail quote writers.
  let fetchedAt: Date
  // Older persisted quotes lack this marker and may contain an App chart price.
  var isDetailQuote: Bool? = true
  var chartMode: MarketWidgetChartMode? = nil
  var detailFetchedAt: Date? = nil
  // The last detail observation that replaced the App's Pro chart price.
  var proFallbackAt: Date? = nil
  var chart: [MarketWidgetChartPoint]? = nil
  var chartFetchedAt: Date? = nil
  var chartUsesSimpleDay: Bool? = nil
  var stockSparkline: [Double]? = nil
  var priceUpdatedAt: Date? = nil
  var marketClosed: Bool? = nil

  var plotPoints: [MarketWidgetChartPoint]? {
    guard asset.kind == .stock else {
      guard let chart else { return nil }
      if chartUsesSimpleDay == true {
        // Cap after the live quote is appended, which also trims older cached 96-point charts.
        return Self.mergingLivePrice(into: chart, livePrice: price, liveAt: fetchedAt,
          chartFetchedAt: chartFetchedAt, bucketSeconds: Self.simpleDayBucketSeconds)
          .map { Self.cappedPlotPoints($0) }
      }
      guard chart.count >= 12, let first = chart.first, let last = chart.last,
            last.timestamp - first.timestamp >= 18 * 3600 else { return nil }
      return Self.cappedPlotPoints(chart)
    }
    // The stock list feed provides ordered samples without timestamps. Use sample
    // positions only for drawing, never fabricate an intraday time range.
    // App-synced stock curves can carry up to 96 samples; draw them within the same cap.
    return withFreshChart().stockSparkline.map { Self.cappedPlotPoints($0) }?.enumerated().map {
      MarketWidgetChartPoint(timestamp: Double($0.offset), value: $0.element)
    }
  }

  /// Evenly samples at most `maxPlotPoints`, keeping both ends: the opening price used for the
  /// day change and the latest (live) price.
  static func cappedPlotPoints<Point>(_ points: [Point]) -> [Point] {
    let limit = maxPlotPoints
    guard points.count > limit else { return points }
    return (0..<limit).map { points[$0 * (points.count - 1) / (limit - 1)] }
  }

  static func mergingLivePrice(
    into chart: [MarketWidgetChartPoint],
    livePrice: String,
    liveAt: Date,
    chartFetchedAt: Date?,
    bucketSeconds: TimeInterval
  ) -> [MarketWidgetChartPoint]? {
    let cutoff = floor((chartFetchedAt ?? liveAt).timeIntervalSince1970)
    var points = chart
    // Drop still-open (or clock-ahead) trailing buckets that can carry stale backend prices.
    while let last = points.last, last.timestamp > cutoff || last.timestamp + bucketSeconds > cutoff {
      points.removeLast()
    }
    guard let lastClosed = points.last else { return nil }
    let liveTimestamp = floor(liveAt.timeIntervalSince1970)
    let lastClosedEnd = lastClosed.timestamp + bucketSeconds
    if let decimal = Self.decimal(livePrice), decimal > 0 {
      let value = NSDecimalNumber(decimal: decimal).doubleValue
      if value.isFinite, value > 0, liveTimestamp >= lastClosedEnd {
        if liveTimestamp == lastClosed.timestamp {
          points[points.count - 1] = MarketWidgetChartPoint(timestamp: liveTimestamp, value: value)
        } else {
          points.append(MarketWidgetChartPoint(timestamp: liveTimestamp, value: value))
        }
      }
    }
    return points.count >= 2 ? points : nil
  }

  func merging(_ other: MarketWidgetQuote?, at now: Date = Date()) -> MarketWidgetQuote {
    guard let other, other.asset.id == asset.id else { return withFreshChart(at: now) }
    var latestQuote = other.fetchedAt > fetchedAt ? other : self
    if asset.kind == .stock { return latestQuote.withFreshChart(at: now) }
    let latestChart = (other.chartFetchedAt ?? .distantPast) > (chartFetchedAt ?? .distantPast) ? other : self
    latestQuote.chart = latestChart.chart
    latestQuote.chartFetchedAt = latestChart.chartFetchedAt
    latestQuote.chartUsesSimpleDay = latestChart.chartUsesSimpleDay
    latestQuote.proFallbackAt = [proFallbackAt, other.proFallbackAt].compactMap { $0 }.max()
    return latestQuote.withFreshChart(at: now)
  }

  static func decimal(_ value: String?) -> Decimal? {
    guard let value, !value.isEmpty, value.count <= 100,
          value.range(of: #"\A[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\z"#,
                      options: .regularExpression) != nil,
          let number = Decimal(string: value, locale: Locale(identifier: "en_US_POSIX")),
          !number.isNaN else { return nil }
    return number
  }

  func withFreshChart(at now: Date = Date()) -> MarketWidgetQuote {
    var quote = self
    if asset.kind == .stock {
      if fetchedAt > now.addingTimeInterval(60) || now.timeIntervalSince(fetchedAt) >= Self.chartLifetime {
        quote.stockSparkline = nil
      }
      return quote
    }
    guard let chart, chart.count >= 2,
          let chartFetchedAt, chartFetchedAt <= now.addingTimeInterval(60),
          now.timeIntervalSince(chartFetchedAt) < Self.chartLifetime else {
      quote.chart = nil
      quote.chartFetchedAt = nil
      quote.chartUsesSimpleDay = nil
      return quote
    }
    return quote
  }

  var isValid: Bool {
    guard asset.isValid, let value = Self.decimal(price), value >= 0 else { return false }
    if let stockSparkline {
      guard asset.kind == .stock, (2...96).contains(stockSparkline.count),
            stockSparkline.allSatisfy({ $0.isFinite && $0 > 0 }) else { return false }
    }
    if let priceUpdatedAt {
      guard priceUpdatedAt.timeIntervalSince1970 > 0, priceUpdatedAt <= fetchedAt.addingTimeInterval(60) else { return false }
    }
    if let detailFetchedAt {
      guard chartMode == .pro, detailFetchedAt.timeIntervalSince1970 > 0, detailFetchedAt <= fetchedAt else { return false }
    }
    if let proFallbackAt {
      guard asset.kind != .stock, chartMode == nil, isDetailQuote == true,
            proFallbackAt.timeIntervalSince1970 > 0, proFallbackAt <= fetchedAt else { return false }
    }
    if let chart {
      guard chart.count >= 2, chart.count <= 96, let chartFetchedAt,
            chartFetchedAt.timeIntervalSince1970 > 0, chartFetchedAt <= Date().addingTimeInterval(60),
            chart.allSatisfy({ $0.timestamp.isFinite && $0.value.isFinite && $0.value > 0 }) else { return false }
    }
    return fetchedAt.timeIntervalSince1970 > 0 && fetchedAt <= Date().addingTimeInterval(60)
  }
}

struct MarketWidgetQuoteSnapshot {
  let mode: MarketWidgetChartMode
  let detail: MarketWidgetQuote?
  let appQuote: MarketWidgetQuote?

  var appQuoteExpiresAt: Date? {
    appQuote?.fetchedAt.addingTimeInterval(MarketWidgetQuote.appQuoteLifetime)
  }

  func quote(at now: Date) -> MarketWidgetQuote? {
    if var appQuote, let appQuoteExpiresAt, now < appQuoteExpiresAt {
      appQuote.chart = detail?.chart
      appQuote.chartFetchedAt = detail?.chartFetchedAt
      appQuote.chartUsesSimpleDay = detail?.chartUsesSimpleDay
      return appQuote.withFreshChart(at: now)
    }
    let recent = detail?.withFreshChart(at: now)
    guard mode == .simple, let recent, recent.isDetailQuote == true, recent.chartUsesSimpleDay == true,
          let opening = recent.chart?.first, let baseline = MarketWidgetQuote.decimal(String(opening.value)), baseline > 0,
          let latest = MarketWidgetQuote.decimal(recent.price) else { return recent }
    let change = NSDecimalNumber(decimal: (latest - baseline) / baseline * 100).stringValue
    return MarketWidgetQuote(asset: recent.asset,
      price: recent.price, change24h: change, fetchedAt: recent.fetchedAt,
      chart: recent.chart, chartFetchedAt: recent.chartFetchedAt, chartUsesSimpleDay: recent.chartUsesSimpleDay)
  }
}

enum MarketWidgetKind: String, Codable, Sendable {
  case single, list
  var timelineKind: String { self == .single ? "OneKeyMarketSingle" : "OneKeyMarketWatchlist" }
}

struct MarketWidgetProfile: Codable, Equatable, Identifiable {
  let id: String
  let kind: MarketWidgetKind
  let name: String
  let source: MarketWidgetSource
  var asset: MarketWidgetAsset?
  var assets: [MarketWidgetAsset]? = nil

  var missingSince: Date? = nil
  var instanceNumber: Int? = nil

  var isValid: Bool {
    UUID(uuidString: id)?.uuidString.lowercased() == id
      && !name.isEmpty && name.count <= 40
      && name == name.trimmingCharacters(in: .whitespacesAndNewlines)
      && !name.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains)
      && (kind == .single ? asset?.isValid == true : asset == nil)
      && (assets.map { $0.count == (kind == .single ? 1 : 3) && $0.allSatisfy(\.isValid)
        && (kind != .single || $0.first?.id == asset?.id) } ?? true)
  }
}

struct MarketWidgetProfileInput: Decodable {
  let id: String?
  let kind: MarketWidgetKind
  let name: String
  let source: MarketWidgetSource
  let asset: MarketWidgetAsset?
  let assets: [MarketWidgetAsset]?
}

private struct MarketWidgetProfiles: Codable {
  let schemaVersion: Int
  let profiles: [MarketWidgetProfile]
  var isValid: Bool {
    schemaVersion == 1 && profiles.count <= 20 && profiles.allSatisfy(\.isValid)
      && Set(profiles.map(\.id)).count == profiles.count
  }
}

private struct MarketWidgetDesktopSettings: Codable {
  let schemaVersion: Int
  let settings: [MarketWidgetProfile]
  var isValid: Bool {
    schemaVersion == 1 && settings.count <= 2 && settings.allSatisfy(\.isValid)
      && Set(settings.map(\.kind)).count == settings.count
  }
}

struct MarketWidgetEditorSearch {
  private var query: String?
  private var requestID: UUID?
  private var current: [MarketWidgetAsset] = []
  private var previous: [MarketWidgetAsset] = []

  var selectable: [MarketWidgetAsset] { current + previous }

  mutating func begin(query: String) -> UUID {
    if self.query != query {
      self.query = query
      current = []
      previous = []
    }
    let requestID = UUID()
    self.requestID = requestID
    return requestID
  }

  mutating func publish(_ results: [MarketWidgetAsset], for requestID: UUID, masked: Bool) throws {
    guard self.requestID == requestID else { throw CancellationError() }
    // React can still accept a tap from the previous list until it renders this response.
    previous = masked ? [] : current
    current = masked ? [] : results
  }
}

struct MarketWidgetEditorState: Codable {
  let profiles: [MarketWidgetProfile]
  let settings: [MarketWidgetProfile]
  let watchlist: [MarketWidgetAsset]
  let hot: [MarketWidgetAsset]
  let privacyMasked: Bool
  var searchAssets: [MarketWidgetAsset]? = nil
  var searchResults: [MarketWidgetAsset]? = nil
  var searchIncomplete: Bool? = nil
  var unboundCounts: [String: Int]? = nil
  static let masked = MarketWidgetEditorState(profiles: [], settings: [], watchlist: [], hot: [], privacyMasked: true)
}

struct MarketWidgetSelection: Equatable {
  let configuration: MarketWidgetConfiguration?
  let profile: MarketWidgetProfile?
  let profileID: String?
  let source: MarketWidgetSource
  let assets: [MarketWidgetAsset]
  let selectionUnavailable: Bool
  let profileUnavailable: Bool
}

struct MarketWidgetInstanceBinding {
  let id: UUID
  let kind: MarketWidgetKind
}

struct MarketWidgetInstalledInstance: Encodable {
  let id: String
  let kind: MarketWidgetKind
  let instanceNumber: Int
  let symbols: [String]
}

enum MarketWidgetEditorLink {
  static func url(instance: MarketWidgetInstanceBinding) -> URL? {
    var components = URLComponents()
    components.scheme = "onekey-wallet"
    components.host = "market_widget_config"
    components.queryItems = [URLQueryItem(name: "profileId", value: instance.id.uuidString.lowercased()),
                             URLQueryItem(name: "kind", value: instance.kind.rawValue)]
    return components.url
  }

  static func url(profileID: String?, kind: MarketWidgetKind) -> URL? {
    var components = URLComponents()
    components.scheme = "onekey-wallet"
    components.host = "market_widget_config"
    if let profileID, let id = UUID(uuidString: profileID)?.uuidString.lowercased() {
      components.queryItems = [URLQueryItem(name: "profileId", value: id)]
    } else {
      components.queryItems = [URLQueryItem(name: "kind", value: kind.rawValue)]
    }
    return components.url
  }
}

struct MarketWidgetStore {
  static let appGroup = "group.so.onekey.wallet"
  let directory: URL?

  private let readData: (URL) throws -> Data

  init(directory: URL? = FileManager.default.containerURL(
    forSecurityApplicationGroupIdentifier: appGroup
  )?.appendingPathComponent("MarketWidget", isDirectory: true),
       readData: @escaping (URL) throws -> Data = { try Data(contentsOf: $0) }) {
    self.readData = readData
    self.directory = directory
  }

  func configuration() -> MarketWidgetConfigurationState {
    guard let directory else { return .invalid }
    let url = directory.appendingPathComponent("configuration-v1.json")
    guard FileManager.default.fileExists(atPath: url.path) else { return .available(.initial) }
    guard let data = try? readData(url), data.count <= MarketWidgetConfiguration.maximumBytes,
          let configuration = try? JSONDecoder().decode(MarketWidgetConfiguration.self, from: data),
          configuration.isValid else { return .invalid }
    return .available(configuration)
  }

  func chartMode() -> MarketWidgetChartMode {
    guard let url = directory?.appendingPathComponent("chart-mode-v1.json"),
          let data = try? Data(contentsOf: url), data.count <= 64,
          let mode = try? JSONDecoder().decode(MarketWidgetChartMode.self, from: data) else { return .pro }
    return mode
  }

  @discardableResult
  func setChartMode(_ mode: MarketWidgetChartMode) throws -> Bool {
    let directory = try preparedDirectory()
    var changed = false
    try coordinateWrite(at: directory) {
      guard chartMode() != mode else { return }
      let url = directory.appendingPathComponent("chart-mode-v1.json")
      try JSONEncoder().encode(mode).write(to: url, options: .atomic)
      changed = true
    }
    return changed
  }

  @discardableResult
  func saveConfiguration(json: String) throws -> Bool {
    guard let data = json.data(using: .utf8), data.count <= MarketWidgetConfiguration.maximumBytes else {
      throw MarketWidgetError.invalidConfiguration
    }
    let configuration = try JSONDecoder().decode(MarketWidgetConfiguration.self, from: data)
    guard configuration.isValid else { throw MarketWidgetError.invalidConfiguration }
    if self.configuration().configuration == configuration { return false }
    let encoded = try JSONEncoder().encode(configuration)
    guard encoded.count <= MarketWidgetConfiguration.maximumBytes else { throw MarketWidgetError.invalidConfiguration }
    let directory = try preparedDirectory()
    try coordinateWrite(at: directory) {
      try encoded.write(
        to: directory.appendingPathComponent("configuration-v1.json"), options: .atomic
      )
      if configuration.privacyMasked == true {
        try? FileManager.default.removeItem(at: directory.appendingPathComponent("trending-v1.json"))
        try? FileManager.default.removeItem(at: directory.appendingPathComponent("selected-hot-v1.json"))
        try? FileManager.default.removeItem(at: directory.appendingPathComponent("lock-screen-assets-v1.json"))
        try? FileManager.default.removeItem(at: directory.appendingPathComponent("lock-screen-catalog-v1.json"))
        try? FileManager.default.removeItem(at: directory.appendingPathComponent("manual-refresh-v1.json"))
      }
      pruneQuotes(keeping: permittedAssets())
    }
    return true
  }

  func profiles(kind: MarketWidgetKind? = nil) -> [MarketWidgetProfile] {
    guard let configuration = configuration().configuration, configuration.privacyMasked != true else { return [] }
    return ((try? storedProfiles()) ?? []).filter { kind == nil || $0.kind == kind }
  }

  func profile(id: String, kind: MarketWidgetKind) -> MarketWidgetProfile? {
    guard let id = UUID(uuidString: id)?.uuidString.lowercased() else { return nil }
    return profiles(kind: kind).first { $0.id == id }
  }

  func desktopSettings(kind: MarketWidgetKind) -> MarketWidgetProfile? {
    guard let configuration = configuration().configuration, configuration.privacyMasked != true else { return nil }
    return Self.desktopSettings(kind: kind, saved: (try? storedDesktopSettings()) ?? [],
      profiles: (try? storedProfiles()) ?? [])
  }

  private static func desktopSettings(kind: MarketWidgetKind, saved: [MarketWidgetProfile],
                                      profiles: @autoclosure () -> [MarketWidgetProfile]) -> MarketWidgetProfile {
    if let settings = saved.first(where: { $0.kind == kind }) { return settings }
    if let previous = profiles().last(where: { $0.kind == kind }) { return previous }
    return MarketWidgetProfile(id: Self.desktopSettingsID(kind: kind), kind: kind,
      name: kind == .single ? "Single coin" : "Market list", source: .hot,
      asset: kind == .single ? MarketWidgetAsset.defaults[0] : nil)
  }

  private static func desktopSettingsID(kind: MarketWidgetKind) -> String {
    kind == .single ? "00000000-0000-4000-8000-000000000001" : "00000000-0000-4000-8000-000000000002"
  }

  private func desktopAssets(for source: MarketWidgetSource) -> [MarketWidgetAsset] {
    guard let configuration = configuration().configuration, configuration.privacyMasked != true else { return [] }
    return source == .hot ? trending()?.assets ?? MarketWidgetAsset.defaults : configuration.assets
  }

  private func storedDesktopSettings() throws -> [MarketWidgetProfile] {
    guard let directory else { throw MarketWidgetError.storageUnavailable }
    let url = directory.appendingPathComponent("desktop-settings-v1.json")
    guard FileManager.default.fileExists(atPath: url.path) else { return [] }
    let data = try Data(contentsOf: url)
    guard data.count <= 32_768 else { throw MarketWidgetError.invalidProfile }
    let stored = try JSONDecoder().decode(MarketWidgetDesktopSettings.self, from: data)
    guard stored.isValid else { throw MarketWidgetError.invalidProfile }
    return stored.settings
  }

  func storedInstanceSettings() throws -> [MarketWidgetProfile] {
    guard let directory else { throw MarketWidgetError.storageUnavailable }
    let url = directory.appendingPathComponent("desktop-instances-v1.json")
    guard FileManager.default.fileExists(atPath: url.path) else { return [] }
    let records = try JSONDecoder().decode([MarketWidgetProfile].self, from: Data(contentsOf: url))
    guard records.allSatisfy(\.isValid) else { throw MarketWidgetError.invalidProfile }
    return records
  }

  func reconcileInstanceSettings(snapshot: [MarketWidgetProfile], installed: Set<String>, now: Date = Date()) throws {
    let directory = try preparedDirectory()
    let observed = Dictionary(grouping: snapshot, by: \.id)
    try coordinateWrite(at: directory) {
      let current = try storedInstanceSettings()
      let retained = current.compactMap { record -> MarketWidgetProfile? in
        // A widget may bind or save while WidgetCenter is collecting configurations.
        guard observed[record.id]?.first == record else { return record }
        var updated = record
        if installed.contains(record.id) {
          updated.missingSince = nil
        } else if let since = record.missingSince {
          if now.timeIntervalSince(since) >= 24 * 60 * 60 { return nil }
        } else {
          updated.missingSince = now
        }
        return updated
      }
      guard retained != current else { return }
      try JSONEncoder().encode(retained).write(to: directory.appendingPathComponent("desktop-instances-v1.json"), options: .atomic)
      if retained.count < current.count { pruneQuotes(keeping: permittedAssets()) }
    }
  }

  func instanceSettings(for binding: MarketWidgetInstanceBinding) -> MarketWidgetProfile? {
    let id = binding.id.uuidString.lowercased()
    return (try? storedInstanceSettings())?.first { $0.id == id && $0.kind == binding.kind }
  }

  // Only bind configurations supplied by WidgetKit, never IDs from editor links.
  @discardableResult
  func bindInstance(_ binding: MarketWidgetInstanceBinding) throws -> Bool {
    if let existing = instanceSettings(for: binding), existing.missingSince == nil, existing.instanceNumber != nil { return false }
    let directory = try preparedDirectory()
    var assignedNumber = false
    try coordinateWrite(at: directory) {
      var records = try storedInstanceSettings()
      let id = binding.id.uuidString.lowercased()
      let usedNumbers = Set(records.compactMap(\.instanceNumber))
      var availableNumber = 1
      while usedNumbers.contains(availableNumber) { availableNumber += 1 }
      if let index = records.firstIndex(where: { $0.id == id }) {
        guard records[index].kind == binding.kind else { throw MarketWidgetError.invalidProfile }
        guard records[index].missingSince != nil || records[index].instanceNumber == nil else { return }
        records[index].missingSince = nil
        if records[index].instanceNumber == nil {
          records[index].instanceNumber = availableNumber
          assignedNumber = true
        }
      } else {
        guard let initial = desktopSettings(kind: binding.kind) else { throw MarketWidgetError.invalidConfiguration }
        records.append(MarketWidgetProfile(id: id, kind: binding.kind, name: initial.name,
          source: initial.source, asset: initial.asset, assets: initial.assets, instanceNumber: availableNumber))
        assignedNumber = true
      }
      try JSONEncoder().encode(records).write(to: directory.appendingPathComponent("desktop-instances-v1.json"), options: .atomic)
    }
    return assignedNumber
  }

  func installedInstancePreviews(for bindings: [MarketWidgetInstanceBinding],
                                onNumbersAssigned: (Set<MarketWidgetKind>) -> Void = { _ in }) throws -> [MarketWidgetInstalledInstance] {
    guard configuration().configuration.map({ $0.privacyMasked != true }) == true else { return [] }
    var seen = Set<UUID>()
    var numberedKinds = Set<MarketWidgetKind>()
    // Reload any numbers already persisted if binding a later widget fails.
    defer { if !numberedKinds.isEmpty { onNumbersAssigned(numberedKinds) } }
    let instances = try bindings.filter { seen.insert($0.id).inserted }.compactMap { binding -> MarketWidgetInstalledInstance? in
      if try bindInstance(binding) { numberedKinds.insert(binding.kind) }
      let selection = selection(kind: binding.kind, instanceID: binding.id)
      guard let instanceNumber = selection.profile?.instanceNumber else { return nil }
      return MarketWidgetInstalledInstance(id: binding.id.uuidString.lowercased(), kind: binding.kind,
        instanceNumber: instanceNumber, symbols: selection.assets.map { assetWithMetadata($0).displaySymbol })
    }
    return configuration().configuration.map { $0.privacyMasked != true } == true ? instances : []
  }

  func saveSettings(json: String, draftAssets: [MarketWidgetAsset] = [], instance: MarketWidgetInstanceBinding? = nil) throws -> MarketWidgetProfile {
    guard let data = json.data(using: .utf8), data.count <= 8192 else { throw MarketWidgetError.invalidProfile }
    let input = try JSONDecoder().decode(MarketWidgetProfileInput.self, from: data)
    let name = input.name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty, name.count <= 40,
          !name.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains),
          input.kind == .single ? input.asset?.isValid == true : input.asset == nil else {
      throw MarketWidgetError.invalidProfile
    }
    let directory = try preparedDirectory()
    var result: MarketWidgetProfile?
    try coordinateWrite(at: directory) {
      guard let configuration = configuration().configuration else { throw MarketWidgetError.invalidConfiguration }
      guard configuration.privacyMasked != true else { throw MarketWidgetError.privacyMasked }
      guard instance == nil || instance?.kind == input.kind else { throw MarketWidgetError.invalidProfile }
      var settings = instance == nil ? try storedDesktopSettings() : try storedInstanceSettings()
      let id = instance?.id.uuidString.lowercased() ?? Self.desktopSettingsID(kind: input.kind)
      let existing = settings.first { $0.id == id }
      guard instance == nil || existing?.kind == input.kind else { throw MarketWidgetError.invalidProfile }
      let previous = existing ?? desktopSettings(kind: input.kind)
      var canonicalAsset: MarketWidgetAsset?
      var canonicalAssets: [MarketWidgetAsset]?
      if let requested = input.assets {
        guard requested.count == (input.kind == .single ? 1 : 3), requested.allSatisfy(\.isValid) else {
          throw MarketWidgetError.invalidProfile
        }
        let candidates = desktopAssets(for: .watchlist) + desktopAssets(for: .hot)
          + MarketWidgetAsset.defaults + draftAssets
          + storedLockScreenAssets(filename: "lock-screen-catalog-v1.json").filter { $0.kind == .stock }
          + (previous?.assets ?? []) + (previous?.asset.map { [$0] } ?? [])
        canonicalAssets = try requested.map { requested in
          guard let asset = candidates.first(where: { $0.id == requested.id }) else {
            throw MarketWidgetError.invalidProfile
          }
          return assetWithMetadata(asset)
        }
        if input.kind == .single { canonicalAsset = canonicalAssets?.first }
      } else if input.kind == .single, let requested = input.asset {
        canonicalAsset = desktopAssets(for: input.source).first { $0.id == requested.id }
        if canonicalAsset == nil, input.source == .hot, previous?.source == .hot,
           previous?.asset?.id == requested.id { canonicalAsset = previous?.asset }
        guard let asset = canonicalAsset else { throw MarketWidgetError.invalidProfile }
        canonicalAsset = assetWithMetadata(asset)
      }
      let saved = MarketWidgetProfile(id: id, kind: input.kind,
        name: name, source: input.source, asset: canonicalAsset, assets: canonicalAssets,
        instanceNumber: existing?.instanceNumber)
      guard saved.isValid else { throw MarketWidgetError.invalidProfile }
      if let index = settings.firstIndex(where: { $0.id == id }) { settings[index] = saved }
      else { settings.append(saved) }
      if instance != nil {
        try JSONEncoder().encode(settings).write(to: directory.appendingPathComponent("desktop-instances-v1.json"), options: .atomic)
      } else {
        let encoded = try JSONEncoder().encode(MarketWidgetDesktopSettings(schemaVersion: 1, settings: settings))
        guard encoded.count <= 32_768 else { throw MarketWidgetError.invalidProfile }
        try encoded.write(to: directory.appendingPathComponent("desktop-settings-v1.json"), options: .atomic)
      }
      pruneQuotes(keeping: permittedAssets())
      result = saved
    }
    guard let result else { throw MarketWidgetError.storageUnavailable }
    return result
  }

  func editorDraft(json: String, previous: [MarketWidgetAsset],
                   searchCandidates: [MarketWidgetAsset] = [], instance: MarketWidgetInstanceBinding? = nil) throws -> [MarketWidgetAsset] {
    struct Input: Decodable {
      let assets: [MarketWidgetAsset]
      let visibleAssets: [MarketWidgetAsset]
    }
    guard let data = json.data(using: .utf8), data.count <= 16_384 else { throw MarketWidgetError.invalidProfile }
    let input = try JSONDecoder().decode(Input.self, from: data)
    guard input.assets.count <= 3, input.visibleAssets.count <= 3,
          (input.assets + input.visibleAssets).allSatisfy(\.isValid),
          let configuration = configuration().configuration, configuration.privacyMasked != true else {
      throw MarketWidgetError.invalidProfile
    }
    let saved = [MarketWidgetKind.single, .list].compactMap { desktopSettings(kind: $0) }
      .flatMap { $0.assets ?? $0.asset.map { [$0] } ?? [] }
    let bound = instance.flatMap(instanceSettings(for:))
    let pinned = bound?.assets ?? bound?.asset.map { [$0] } ?? []
    let candidates = desktopAssets(for: .watchlist) + desktopAssets(for: .hot) + MarketWidgetAsset.defaults
      + saved + pinned + previous + searchCandidates
      + storedLockScreenAssets(filename: "lock-screen-catalog-v1.json")
    let proposed = try input.assets.map { asset in
      guard let canonical = candidates.first(where: { $0.id == asset.id }) else { throw MarketWidgetError.invalidProfile }
      return assetWithMetadata(canonical)
    }
    let visible = input.visibleAssets.compactMap { asset in candidates.first { $0.id == asset.id } }
    var seen = Set<String>()
    return (visible + proposed).filter { seen.insert($0.id).inserted }
  }

  func editorState(instance binding: MarketWidgetInstanceBinding? = nil) throws -> MarketWidgetEditorState {
    let directory = try preparedDirectory()
    var state: MarketWidgetEditorState?
    var error: NSError?
    NSFileCoordinator().coordinate(readingItemAt: directory, options: [], error: &error) { _ in
      guard let configuration = configuration().configuration else { return }
      if configuration.privacyMasked == true {
        state = .masked
        return
      }
      // All caches below live only for this coordinated read. Cross-process writes and privacy
      // changes must be observed again on the next read rather than retained in a process cache.
      let rawProfiles = (try? storedProfiles()) ?? []
      let storedSettings = (try? storedDesktopSettings()) ?? []
      let catalog = trending()?.assets ?? []
      let hot = catalog.isEmpty ? MarketWidgetAsset.defaults : catalog
      let instance = binding.flatMap(instanceSettings(for:))
      if binding != nil && instance == nil {
        state = MarketWidgetEditorState(profiles: [], settings: [], watchlist: [], hot: [], privacyMasked: false)
        return
      }
      let kinds: [MarketWidgetKind] = binding.map { [$0.kind] } ?? [.single, .list]
      let settings: [MarketWidgetProfile] = kinds.map { kind in
        if let instance { return instance }
        if let saved = storedSettings.first(where: { $0.kind == kind }) { return saved }
        if let previous = rawProfiles.last(where: { $0.kind == kind }) { return previous }
        return MarketWidgetProfile(id: Self.desktopSettingsID(kind: kind), kind: kind,
            name: kind == .single ? "Single coin" : "Market list", source: .hot,
            asset: kind == .single ? MarketWidgetAsset.defaults[0] : nil)
      }
      let selected = storedLockScreenAssets(filename: "lock-screen-assets-v1.json")
      let candidates = storedLockScreenAssets(filename: "lock-screen-catalog-v1.json")
      // The coins each widget shows; the editor prefills and permits exactly these.
      let shown = settings.map { settings in
        resolvedDesktopAssets(kind: settings.kind, settings: settings,
          availableAssets: { $0 == .hot ? hot : configuration.assets }).assets
      }
      let desktop = shown.flatMap { $0 }
      let permitted = Set((configuration.assets + catalog + savedHotSelections()
        + rawProfiles.filter { $0.source == .hot }.compactMap(\.asset) + desktop + selected).map(\.id))
      func index(_ assets: [MarketWidgetAsset]) -> [String: MarketWidgetAsset] {
        Dictionary(assets.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
      }
      let catalogIndex = index(catalog)
      let selectedIndex = index(selected)
      let candidateIndex = index(candidates)
      let defaultsIndex = index(MarketWidgetAsset.defaults)
      var cached: [String: (quote: MarketWidgetAsset?, metadata: MarketWidgetAsset?)] = [:]
      func enrich(_ asset: MarketWidgetAsset) -> MarketWidgetAsset {
        if cached[asset.id] == nil {
          cached[asset.id] = (quote(for: asset)?.asset,
            metadata(for: asset, permitted: permitted.contains(asset.id)))
        }
        let values = [cached[asset.id]?.quote, cached[asset.id]?.metadata, asset,
          permitted.contains(asset.id) ? catalogIndex[asset.id] : nil,
          selectedIndex[asset.id], candidateIndex[asset.id], defaultsIndex[asset.id]].compactMap { $0 }
        return editorAsset(mergingMetadata(asset, candidates: values))
      }
      let profiles = rawProfiles.map { profile -> MarketWidgetProfile in
        var enriched = profile
        if let asset = profile.asset { enriched.asset = enrich(asset) }
        return enriched
      }
      let enrichedSettings = zip(settings, shown).map { saved, shown -> MarketWidgetProfile in
        var settings = saved
        if let asset = settings.asset { settings.asset = enrich(asset) }
        // Prefill a list with the coins its widget is showing, pinned or not.
        settings.assets = settings.kind == .list ? shown.map(enrich) : settings.assets?.map(enrich)
        return settings
      }
      state = MarketWidgetEditorState(profiles: profiles, settings: enrichedSettings,
        watchlist: configuration.assets.map(enrich), hot: hot.map(enrich), privacyMasked: false,
        searchAssets: candidates.filter { $0.kind == .stock })
    }
    if let error { throw error }
    guard let state else { throw MarketWidgetError.invalidConfiguration }
    return state
  }

  private func editorAsset(_ enriched: MarketWidgetAsset) -> MarketWidgetAsset {
    return MarketWidgetAsset(kind: enriched.kind, assetId: enriched.assetId, chainId: enriched.chainId,
      contractAddress: enriched.contractAddress, isNative: enriched.isNative,
      requestTokenAddress: enriched.requestTokenAddress,
      symbol: enriched.displaySymbol,
      name: enriched.name.isEmpty ? (enriched.assetId ?? enriched.chainId ?? enriched.contractAddress ?? enriched.displaySymbol) : enriched.name,
      logoURL: enriched.logoURL, stockId: enriched.stockId)
  }

  func assetWithMetadata(_ asset: MarketWidgetAsset) -> MarketWidgetAsset {
    let catalogAsset = permitsRequests(for: asset) ? trending()?.assets.first { $0.id == asset.id } : nil
    let candidates = [quote(for: asset)?.asset, metadata(for: asset), asset, catalogAsset,
      lockScreenAsset(id: asset.id), storedLockScreenAssets(filename: "lock-screen-catalog-v1.json").first { $0.id == asset.id },
      MarketWidgetAsset.defaults.first { $0.id == asset.id }].compactMap { $0 }
    return mergingMetadata(asset, candidates: candidates)
  }

  private func mergingMetadata(_ asset: MarketWidgetAsset, candidates: [MarketWidgetAsset]) -> MarketWidgetAsset {
    func value(_ keyPath: KeyPath<MarketWidgetAsset, String>) -> String {
      candidates.map { $0[keyPath: keyPath] }.first {
        !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      } ?? ""
    }
    let logoURL = candidates.compactMap(\.logoURL).first {
      !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
    // Cached display fields must not replace the source's current request identity.
    return MarketWidgetAsset(kind: asset.kind, assetId: asset.assetId, chainId: asset.chainId,
      contractAddress: asset.contractAddress, isNative: asset.isNative,
      requestTokenAddress: asset.requestTokenAddress, symbol: value(\.symbol), name: value(\.name),
      logoURL: logoURL, stockId: asset.stockId)
  }

  func metadata(for asset: MarketWidgetAsset) -> MarketWidgetAsset? {
    metadata(for: asset, permitted: permitsRequests(for: asset))
  }

  private func metadata(for asset: MarketWidgetAsset, permitted: Bool) -> MarketWidgetAsset? {
    guard let directory, permitted,
          let data = try? Data(contentsOf: directory.appendingPathComponent("metadata-\(digest(asset.id)).json")),
          data.count <= 8192,
          let decoded = try? JSONDecoder().decode(MarketWidgetAsset.self, from: data),
          decoded.id == asset.id, decoded.isValid else { return nil }
    return decoded
  }

  func saveMetadata(_ asset: MarketWidgetAsset) throws {
    guard asset.isValid else { throw MarketWidgetError.invalidResponse }
    let directory = try preparedDirectory()
    try coordinateWrite(at: directory) {
      guard permitsRequests(for: asset) else { throw MarketWidgetError.invalidConfiguration }
      let data = try JSONEncoder().encode(asset)
      guard data.count <= 8192 else { throw MarketWidgetError.invalidResponse }
      try data.write(to: directory.appendingPathComponent("metadata-\(digest(asset.id)).json"), options: .atomic)
    }
  }

  func hasRecentMetadata(for asset: MarketWidgetAsset) -> Bool {
    guard metadata(for: asset) != nil, let directory,
          let values = try? directory.appendingPathComponent("metadata-\(digest(asset.id)).json")
            .resourceValues(forKeys: [.contentModificationDateKey]),
          let updatedAt = values.contentModificationDate else { return false }
    // Successful detail responses can omit a logo; avoid retrying on every editor refresh.
    let age = Date().timeIntervalSince(updatedAt)
    return age >= 0 && age < 300
  }

  func saveProfile(json: String) throws -> MarketWidgetProfile {
    guard let data = json.data(using: .utf8), data.count <= 8192 else { throw MarketWidgetError.invalidProfile }
    let input = try JSONDecoder().decode(MarketWidgetProfileInput.self, from: data)
    let name = input.name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty, name.count <= 40,
          !name.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains),
          input.kind == .single ? input.asset?.isValid == true : input.asset == nil else {
      throw MarketWidgetError.invalidProfile
    }
    let directory = try preparedDirectory()
    var result: MarketWidgetProfile?
    try coordinateWrite(at: directory) {
      guard let configuration = configuration().configuration else { throw MarketWidgetError.invalidConfiguration }
      guard configuration.privacyMasked != true else { throw MarketWidgetError.privacyMasked }
      var profiles = try storedProfiles()
      let existing: MarketWidgetProfile?
      let id: String
      if let inputID = input.id {
        guard let canonicalID = UUID(uuidString: inputID)?.uuidString.lowercased() else { throw MarketWidgetError.invalidProfile }
        guard let profile = profiles.first(where: { $0.id == canonicalID }) else { throw MarketWidgetError.profileNotFound }
        guard profile.kind == input.kind else { throw MarketWidgetError.invalidProfile }
        existing = profile
        id = canonicalID
      } else {
        guard profiles.count < 20 else { throw MarketWidgetError.profileLimitReached }
        existing = nil
        id = UUID().uuidString.lowercased()
      }
      var canonicalAsset: MarketWidgetAsset?
      if input.kind == .single, let requested = input.asset {
        canonicalAsset = assets(for: input.source).first { $0.id == requested.id }
        if canonicalAsset == nil, input.source == .hot, existing?.source == .hot,
           existing?.asset?.id == requested.id { canonicalAsset = existing?.asset }
        guard let asset = canonicalAsset else { throw MarketWidgetError.invalidProfile }
        canonicalAsset = assetWithMetadata(asset)
      }
      let profile = MarketWidgetProfile(id: id, kind: input.kind, name: name, source: input.source, asset: canonicalAsset)
      guard profile.isValid else { throw MarketWidgetError.invalidProfile }
      if let index = profiles.firstIndex(where: { $0.id == id }) { profiles[index] = profile }
      else { profiles.append(profile) }
      let encoded = try JSONEncoder().encode(MarketWidgetProfiles(schemaVersion: 1, profiles: profiles))
      guard encoded.count <= 65_536 else { throw MarketWidgetError.profileLimitReached }
      try encoded.write(to: directory.appendingPathComponent("profiles-v1.json"), options: .atomic)
      pruneQuotes(keeping: permittedAssets())
      result = profile
    }
    guard let result else { throw MarketWidgetError.storageUnavailable }
    return result
  }

  func selection(kind: MarketWidgetKind, instanceID: UUID? = nil, profileID _: String? = nil,
                 legacySource _: MarketWidgetSource = .watchlist,
                 legacyAsset _: MarketWidgetAsset? = nil) -> MarketWidgetSelection {
    let configuration = configuration().configuration
    guard configuration.map({ $0.privacyMasked != true }) == true else {
      return MarketWidgetSelection(configuration: configuration, profile: nil, profileID: nil,
        source: .watchlist, assets: [], selectionUnavailable: false, profileUnavailable: false)
    }
    let instance = instanceID.flatMap { id in
      instanceSettings(for: MarketWidgetInstanceBinding(id: id, kind: kind))
    }
    let settings = instance ?? desktopSettings(kind: kind)
    let resolved = resolvedDesktopAssets(kind: kind, settings: settings, availableAssets: desktopAssets(for:))
    return MarketWidgetSelection(configuration: configuration, profile: settings, profileID: instanceID?.uuidString.lowercased(),
      source: settings?.source ?? .hot, assets: resolved.assets, selectionUnavailable: resolved.unavailable, profileUnavailable: false)
  }

  private func resolvedDesktopAssets(kind: MarketWidgetKind, settings: MarketWidgetProfile?,
                                    availableAssets: (MarketWidgetSource) -> [MarketWidgetAsset]) -> (assets: [MarketWidgetAsset], unavailable: Bool) {
    let source = settings?.source ?? .hot
    if let pinned = settings?.assets { return (pinned, false) }
    // A list nobody has edited shows the fixed mainstream coins; the hot ranking only feeds the picker.
    if kind == .list, source == .hot { return (MarketWidgetAsset.defaults, false) }
    let selected = settings?.asset
    let available = availableAssets(source)
    let resolved: [MarketWidgetAsset]
    var unavailable = false
    if kind == .single, let selected {
      let canonical = available.first { $0.id == selected.id } ?? (source == .hot && selected.isValid ? selected : nil)
      resolved = canonical.map { [$0] } ?? []
      unavailable = canonical == nil
    } else {
      resolved = Array(available.prefix(kind == .single ? 1 : 3))
    }
    return (resolved, unavailable)
  }

  private func storedProfiles() throws -> [MarketWidgetProfile] {
    guard let directory else { throw MarketWidgetError.storageUnavailable }
    let url = directory.appendingPathComponent("profiles-v1.json")
    guard FileManager.default.fileExists(atPath: url.path) else { return [] }
    let data = try Data(contentsOf: url)
    guard data.count <= 65_536 else { throw MarketWidgetError.invalidProfile }
    let stored = try JSONDecoder().decode(MarketWidgetProfiles.self, from: data)
    guard stored.isValid else { throw MarketWidgetError.invalidProfile }
    return stored.profiles
  }

  func quote(for asset: MarketWidgetAsset, now: Date = Date(), allowLegacy: Bool = false) -> MarketWidgetQuote? {
    guard let decoded = storedQuote(for: asset) else { return nil }
    if asset.kind != .stock && decoded.isDetailQuote != true {
      // An empty native address used to match unrelated tokens on the same chain.
      guard allowLegacy, !(asset.kind == .token && asset.isNative == true && asset.contractAddress == "") else { return nil }
    }
    return decoded.withFreshChart(at: now)
  }

  private func storedQuote(for asset: MarketWidgetAsset, mode: MarketWidgetChartMode? = nil) -> MarketWidgetQuote? {
    guard let url = quoteURL(for: asset, mode: mode), let data = try? Data(contentsOf: url),
          data.count <= 65_536,
          let decoded = try? JSONDecoder().decode(MarketWidgetQuote.self, from: data),
          decoded.asset.id == asset.id, decoded.chartMode == mode, decoded.isValid else { return nil }
    return decoded
  }

  func quoteSnapshot(for asset: MarketWidgetAsset, fallback: MarketWidgetQuote?,
                     mode: MarketWidgetChartMode, at now: Date) -> MarketWidgetQuoteSnapshot {
    guard permitsRequests(for: asset) else { return .init(mode: mode, detail: nil, appQuote: nil) }
    let cached = quote(for: asset, now: now, allowLegacy: true)
    let detail = fallback?.merging(cached, at: now) ?? cached
    if asset.kind == .stock { return .init(mode: mode, detail: detail, appQuote: nil) }
    var appQuote = storedQuote(for: asset, mode: mode)
    if mode == .pro, let proFallbackAt = detail?.proFallbackAt,
       let observedAt = appQuote?.fetchedAt, proFallbackAt >= observedAt {
      appQuote = nil
    }
    return .init(mode: mode, detail: detail, appQuote: appQuote)
  }

  func syncQuote(json: String) throws -> String? {
    struct Update: Decodable {
      let currency: String
      let quote: MarketWidgetQuote
    }
    guard let data = json.data(using: .utf8), data.count <= 65_536 else {
      throw MarketWidgetError.invalidQuote
    }
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .millisecondsSince1970
    let update = try decoder.decode(Update.self, from: data)
    guard update.currency == "usd", update.quote.isValid,
          update.quote.change24h.map({ MarketWidgetQuote.decimal($0) != nil }) ?? true else {
      throw MarketWidgetError.invalidQuote
    }
    guard Date().timeIntervalSince(update.quote.fetchedAt) < MarketWidgetQuote.appQuoteLifetime,
          permitsRequests(for: update.quote.asset) else { return nil }
    if let mode = update.quote.chartMode {
      guard update.quote.asset.kind != .stock else { return nil }
      return try saveChartQuote(update.quote, mode: mode) ? update.quote.asset.id : nil
    }
    guard update.quote.asset.kind == .stock || update.quote.isDetailQuote == true else { return nil }
    return try saveQuote(update.quote) ? update.quote.asset.id : nil
  }

  private func saveChartQuote(_ quote: MarketWidgetQuote, mode: MarketWidgetChartMode) throws -> Bool {
    let directory = try preparedDirectory()
    guard let url = quoteURL(for: quote.asset, mode: mode) else { throw MarketWidgetError.storageUnavailable }
    var changed = false
    try coordinateWrite(at: directory) {
      guard permitsRequests(for: quote.asset) else { return }
      if let current = storedQuote(for: quote.asset, mode: mode) {
        let detailAdvanced = (quote.detailFetchedAt ?? .distantPast) > (current.detailFetchedAt ?? .distantPast)
        guard quote.fetchedAt > current.fetchedAt || (quote.fetchedAt == current.fetchedAt && detailAdvanced) else { return }
      }
      try JSONEncoder().encode(quote).write(to: url, options: .atomic)
      changed = true
    }
    return changed
  }

  @discardableResult
  func saveQuote(_ quote: MarketWidgetQuote) throws -> Bool {
    guard quote.isValid else { throw MarketWidgetError.invalidQuote }
    let directory = try preparedDirectory()
    guard let url = quoteURL(for: quote.asset) else { throw MarketWidgetError.storageUnavailable }
    var changed = false
    try coordinateWrite(at: directory) {
      guard permittedAssets().contains(where: { $0.id == quote.asset.id }) else {
        throw MarketWidgetError.invalidConfiguration
      }
      let current = self.quote(for: quote.asset)
      if let current, quote.fetchedAt <= current.fetchedAt,
         (quote.chartFetchedAt ?? .distantPast) <= (current.chartFetchedAt ?? .distantPast),
         (quote.proFallbackAt ?? .distantPast) <= (current.proFallbackAt ?? .distantPast) { return }
      // Keep independently advancing chart and fallback observations alongside the newest detail pair.
      let merged = quote.merging(current)
      try JSONEncoder().encode(merged).write(to: url, options: .atomic)
      changed = true
    }
    return changed
  }

  func assets(for source: MarketWidgetSource) -> [MarketWidgetAsset] {
    guard let configuration = configuration().configuration, configuration.privacyMasked != true else { return [] }
    return source == .hot ? trending()?.assets ?? []
      : (configuration.privacyMasked == true ? [] : configuration.assets)
  }

  func permitsRequests(for asset: MarketWidgetAsset) -> Bool {
    permittedAssets().contains { $0.id == asset.id }
  }

  private func permittedAssets() -> [MarketWidgetAsset] {
    guard let configuration = configuration().configuration, configuration.privacyMasked != true else { return [] }
    let catalog = trending()?.assets
    let profiles = (try? storedProfiles()) ?? []
    let saved = (try? storedDesktopSettings()) ?? []
    let defaults = [MarketWidgetKind.single, .list].map {
      Self.desktopSettings(kind: $0, saved: saved, profiles: profiles)
    }
    let instances = (try? storedInstanceSettings()) ?? []
    let desktopAssets = (defaults + instances).flatMap { settings in
      resolvedDesktopAssets(kind: settings.kind, settings: settings) { source in
        source == .hot ? catalog ?? MarketWidgetAsset.defaults : configuration.assets
      }.assets
    }
    let lockScreen = readLockScreenAssets(filename: "lock-screen-assets-v1.json")
    if !lockScreen.isEmpty {
      // Travel Mode publishes the mask before deleting persisted Lock Screen selections.
      guard let current = self.configuration().configuration, current.privacyMasked != true else { return [] }
    }
    return configuration.assets + (catalog ?? []) + savedHotSelections()
      + profiles.filter { $0.source == .hot }.compactMap(\.asset)
      + desktopAssets + lockScreen
  }

  func lockScreenAsset(id: String) -> MarketWidgetAsset? {
    lockScreenAssets().first { $0.id == id }
  }

  private func lockScreenAssets() -> [MarketWidgetAsset] {
    storedLockScreenAssets(filename: "lock-screen-assets-v1.json")
  }

  private func storedLockScreenAssets(filename: String) -> [MarketWidgetAsset] {
    guard let configuration = configuration().configuration, configuration.privacyMasked != true else { return [] }
    return readLockScreenAssets(filename: filename)
  }

  private func readLockScreenAssets(filename: String) -> [MarketWidgetAsset] {
    guard let directory, let data = try? Data(contentsOf: directory.appendingPathComponent(filename)),
          data.count <= 1_048_576,
          let stored = try? JSONDecoder().decode(MarketWidgetLockScreenAssets.self, from: data),
          stored.schemaVersion == 1, stored.assets.count <= 256,
          stored.assets.allSatisfy(\.isValid), Set(stored.assets.map(\.id)).count == stored.assets.count else { return [] }
    return stored.assets
  }

  // Public picker metadata is separate from selections and never permits quote requests on its own.
  func cacheLockScreenCandidates(_ assets: [MarketWidgetAsset]) throws {
    guard assets.count <= 200, assets.allSatisfy(\.isValid) else { throw MarketWidgetError.invalidConfiguration }
    let directory = try preparedDirectory()
    try coordinateWrite(at: directory) {
      guard let configuration = configuration().configuration, configuration.privacyMasked != true else {
        throw MarketWidgetError.privacyMasked
      }
      let previous = storedLockScreenAssets(filename: "lock-screen-catalog-v1.json")
      if assets.allSatisfy({ asset in previous.contains(asset) }) { return }
      var seen = Set<String>()
      let merged = (assets + previous).filter { seen.insert($0.id).inserted }
      let stored = MarketWidgetLockScreenAssets(schemaVersion: 1, assets: Array(merged.prefix(256)))
      let data = try JSONEncoder().encode(stored)
      guard data.count <= 1_048_576 else { throw MarketWidgetError.invalidConfiguration }
      try data.write(to: directory.appendingPathComponent("lock-screen-catalog-v1.json"), options: .atomic)
    }
  }

  // Intent entities retain their public identity, so an evicted cache entry can be restored on resolution.
  func rememberLockScreenAssets(_ assets: [MarketWidgetAsset]) throws {
    guard assets.count <= 100, assets.allSatisfy(\.isValid) else { throw MarketWidgetError.invalidConfiguration }
    let directory = try preparedDirectory()
    try coordinateWrite(at: directory) {
      guard let configuration = configuration().configuration, configuration.privacyMasked != true else {
        throw MarketWidgetError.privacyMasked
      }
      var seen = Set<String>()
      let enriched = assets.map { assetWithMetadata($0) }
      let merged = (enriched + lockScreenAssets()).filter { seen.insert($0.id).inserted }
      let stored = MarketWidgetLockScreenAssets(schemaVersion: 1, assets: Array(merged.prefix(256)))
      let data = try JSONEncoder().encode(stored)
      guard data.count <= 1_048_576 else { throw MarketWidgetError.invalidConfiguration }
      try data.write(to: directory.appendingPathComponent("lock-screen-assets-v1.json"), options: .atomic)
      pruneQuotes(keeping: permittedAssets())
    }
  }

  private func savedHotSelections() -> [MarketWidgetAsset] {
    guard let directory,
          let data = try? Data(contentsOf: directory.appendingPathComponent("selected-hot-v1.json")), data.count <= 65_536,
          let catalog = try? JSONDecoder().decode(MarketWidgetCatalog.self, from: data), catalog.isValid else { return [] }
    return catalog.assets
  }

  // Keep selected public identities after they leave the ranking. WidgetKit owns the selection itself.
  func rememberHotAsset(_ asset: MarketWidgetAsset) throws {
    guard asset.isValid else { throw MarketWidgetError.invalidConfiguration }
    let directory = try preparedDirectory()
    try coordinateWrite(at: directory) {
      guard let configuration = configuration().configuration, configuration.privacyMasked != true else {
        throw MarketWidgetError.invalidConfiguration
      }
      let assets = [asset] + savedHotSelections().filter { $0.id != asset.id }
      let catalog = MarketWidgetCatalog(assets: Array(assets.prefix(20)), fetchedAt: Date())
      try JSONEncoder().encode(catalog).write(to: directory.appendingPathComponent("selected-hot-v1.json"), options: .atomic)
      pruneQuotes(keeping: permittedAssets())
    }
  }

  func trending() -> MarketWidgetCatalog? {
    guard let directory,
          let data = try? readData(directory.appendingPathComponent("trending-v1.json")),
          data.count <= 1_048_576,
          let catalog = try? JSONDecoder().decode(MarketWidgetCatalog.self, from: data),
          catalog.isValid else { return nil }
    return catalog
  }

  func saveTrending(_ catalog: MarketWidgetCatalog) throws {
    guard catalog.isValid else { throw MarketWidgetError.invalidResponse }
    let directory = try preparedDirectory()
    try coordinateWrite(at: directory) {
      guard let configuration = configuration().configuration, configuration.privacyMasked != true else { throw MarketWidgetError.invalidConfiguration }
      try JSONEncoder().encode(catalog).write(
        to: directory.appendingPathComponent("trending-v1.json"), options: .atomic)
      pruneQuotes(keeping: permittedAssets())
    }
  }

  func icon(for asset: MarketWidgetAsset) -> Data? {
    guard let directory,
          let data = try? Data(contentsOf: directory.appendingPathComponent("icon-\(digest(asset.id)).png")),
          data.count <= 131_072 else { return nil }
    return data
  }

  func saveIcon(_ data: Data, for asset: MarketWidgetAsset) throws {
    guard data.count <= 131_072 else { return }
    let directory = try preparedDirectory()
    try coordinateWrite(at: directory) {
      guard permittedAssets().contains(where: { $0.id == asset.id }) else { throw MarketWidgetError.invalidConfiguration }
      try data.write(to: directory.appendingPathComponent("icon-\(digest(asset.id)).png"), options: .atomic)
    }
  }

  private func digest(_ value: String) -> String {
    SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  private func coordinateWrite(at directory: URL, action: () throws -> Void) throws {
    var coordinationError: NSError?
    var writeError: Error?
    NSFileCoordinator().coordinate(writingItemAt: directory, options: .forMerging,
                                   error: &coordinationError) { _ in
      do { try action() } catch { writeError = error }
    }
    if let coordinationError { throw coordinationError }
    if let writeError { throw writeError }
  }

  private func pruneQuotes(keeping assets: [MarketWidgetAsset]) {
    guard let directory,
          let files = try? FileManager.default.contentsOfDirectory(at: directory,
            includingPropertiesForKeys: nil) else { return }
    let filenames = Set(assets.flatMap { asset in
      ["quote-\(digest(asset.id)).json", "icon-\(digest(asset.id)).png", "metadata-\(digest(asset.id)).json"]
        + MarketWidgetChartMode.allCases.map { "quote-\(digest(asset.id))-\($0.rawValue).json" }
    })
    for file in files where (file.lastPathComponent.hasPrefix("quote-") || file.lastPathComponent.hasPrefix("icon-") || file.lastPathComponent.hasPrefix("metadata-"))
      && !filenames.contains(file.lastPathComponent) {
      try? FileManager.default.removeItem(at: file)
    }
  }

  private func preparedDirectory() throws -> URL {
    guard let directory else { throw MarketWidgetError.storageUnavailable }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    return directory
  }

  private func quoteURL(for asset: MarketWidgetAsset, mode: MarketWidgetChartMode? = nil) -> URL? {
    let digest = digest(asset.id)
    let suffix = mode.map { "-\($0.rawValue)" } ?? ""
    return directory?.appendingPathComponent("quote-\(digest)\(suffix).json")
  }

  private static let manualRefreshLifetime: TimeInterval = 30

  private static func manualRefreshKey(kind: MarketWidgetKind, instanceID: UUID?) -> String {
    "\(kind.rawValue):\(instanceID?.uuidString.lowercased() ?? "default")"
  }

  func markManualRefresh(kind: MarketWidgetKind, instanceID: UUID? = nil, at now: Date = Date()) {
    guard configuration().configuration?.privacyMasked != true,
          let directory = try? preparedDirectory() else { return }
    let url = directory.appendingPathComponent("manual-refresh-v1.json")
    let cutoff = now.timeIntervalSince1970 - Self.manualRefreshLifetime
    let key = Self.manualRefreshKey(kind: kind, instanceID: instanceID)
    try? coordinateWrite(at: directory) {
      var markers = ((try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode([String: TimeInterval].self, from: $0) } ?? [:])
        .filter { $0.value > cutoff && $0.value <= now.timeIntervalSince1970 + 60 }
      markers[key] = now.timeIntervalSince1970
      if let encoded = try? JSONEncoder().encode(markers) {
        try? encoded.write(to: url, options: .atomic)
      }
    }
  }

  func consumeManualRefresh(kind: MarketWidgetKind, instanceID: UUID? = nil, at now: Date = Date()) -> Bool {
    guard let directory, FileManager.default.fileExists(atPath: directory.path) else { return false }
    let url = directory.appendingPathComponent("manual-refresh-v1.json")
    guard FileManager.default.fileExists(atPath: url.path) else { return false }
    let cutoff = now.timeIntervalSince1970 - Self.manualRefreshLifetime
    let key = Self.manualRefreshKey(kind: kind, instanceID: instanceID)
    var matched = false
    try? coordinateWrite(at: directory) {
      var markers = (try? Data(contentsOf: url)).flatMap { try? JSONDecoder().decode([String: TimeInterval].self, from: $0) } ?? [:]
      if let requestedAt = markers.removeValue(forKey: key),
         requestedAt > cutoff, requestedAt <= now.timeIntervalSince1970 + 60 {
        matched = true
      }
      markers = markers.filter { $0.value > cutoff && $0.value <= now.timeIntervalSince1970 + 60 }
      if markers.isEmpty {
        try? FileManager.default.removeItem(at: url)
      } else if let encoded = try? JSONEncoder().encode(markers) {
        try? encoded.write(to: url, options: .atomic)
      }
    }
    return matched
  }

  func clearAppQuotes(for asset: MarketWidgetAsset, olderThan cutoff: Date) {
    guard let directory, FileManager.default.fileExists(atPath: directory.path) else { return }
    try? coordinateWrite(at: directory) {
      for mode in MarketWidgetChartMode.allCases {
        guard let url = quoteURL(for: asset, mode: mode),
              let stored = storedQuote(for: asset, mode: mode),
              stored.fetchedAt <= cutoff else { continue }
        try? FileManager.default.removeItem(at: url)
      }
    }
  }
}

enum MarketWidgetChartMode: String, Codable, CaseIterable { case simple, pro }

enum MarketWidgetSource: String, Codable, CaseIterable, Sendable { case watchlist, hot }

struct MarketWidgetChartPoint: Codable {
  let timestamp: Double
  let value: Double
}

struct MarketWidgetCatalog: Codable {
  let assets: [MarketWidgetAsset]
  let fetchedAt: Date
  var isValid: Bool {
    !assets.isEmpty && assets.count <= 100 && assets.allSatisfy(\.isValid)
      && Set(assets.map(\.id)).count == assets.count
      && fetchedAt.timeIntervalSince1970 > 0 && fetchedAt <= Date().addingTimeInterval(60)
  }
}

private struct MarketWidgetLockScreenAssets: Codable {
  let schemaVersion: Int
  let assets: [MarketWidgetAsset]
}

enum MarketWidgetError: Error {
  case invalidConfiguration, storageUnavailable, invalidQuote, invalidResponse
  case transientHTTPStatus(Int)
  case invalidProfile, profileNotFound, profileLimitReached, privacyMasked
}
