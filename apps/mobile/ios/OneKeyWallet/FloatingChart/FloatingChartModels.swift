import CoreGraphics
import Foundation

/// A `#RRGGBB` or `#RRGGBBAA` color, the only spelling JS sends.
struct FloatingChartColor: Decodable, Equatable {
  let cgColor: CGColor

  init?(hex: String) {
    let digits = hex.dropFirst()
    guard hex.hasPrefix("#"), digits.count == 6 || digits.count == 8,
          let value = UInt32(digits, radix: 16) else { return nil }
    let rgba = digits.count == 8 ? value : (value << 8) | 0xff
    let channel = { (shift: UInt32) in CGFloat((rgba >> shift) & 0xff) / 255 }
    cgColor = CGColor(srgbRed: channel(24), green: channel(16), blue: channel(8), alpha: channel(0))
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    guard let color = FloatingChartColor(hex: try container.decode(String.self)) else {
      throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid color")
    }
    self = color
  }
}

/// What the window shows. JS owns every choice in here and in the appearance:
/// the window looks nothing up in the app's settings, wallet or storage.
struct FloatingChartInstrument: Decodable, Equatable {
  struct Interval: Decodable, Equatable {
    enum Calendar: String, Decodable {
      case week, month
    }

    /// As the chart's interval row names it, e.g. `1H`.
    let label: String
    /// The exchange interval to request, e.g. `1h`.
    let source: String
    let sourceSeconds: Int
    /// Builds weekly or monthly candles from the requested daily ones. The
    /// exchange's own weeks start on Thursdays.
    let calendar: Calendar?
  }

  /// Where the exchange's own chart starts an instrument whose earlier data
  /// it does not show. The app's chart follows the same rule.
  struct HistoryBoundary: Decodable, Equatable {
    /// Candles that closed before this time, in milliseconds, are left out.
    let startTime: Double
    /// Caps the prices of the candle open at `startTime`.
    let openingPriceCap: Double
  }

  /// Hyperliquid coin id, e.g. `BTC`, `xyz:NVDA` or `@107`.
  let coin: String
  let title: String
  let badge: String
  let interval: Interval
  let historyBoundary: HistoryBoundary?
}

struct FloatingChartAppearance: Decodable, Equatable {
  struct Colors: Decodable, Equatable {
    let background: FloatingChartColor
    let text: FloatingChartColor
    let textSubdued: FloatingChartColor
    let badgeBackground: FloatingChartColor
    let border: FloatingChartColor
    let positive: FloatingChartColor
    let negative: FloatingChartColor
    let candleUp: FloatingChartColor
    let candleDown: FloatingChartColor
    let wickUp: FloatingChartColor
    let wickDown: FloatingChartColor
    let priceLineUp: FloatingChartColor
    let priceLineDown: FloatingChartColor
  }

  struct Fonts: Decodable, Equatable {
    let regular: String
    let medium: String
    let semibold: String
  }

  struct Labels: Decodable, Equatable {
    let price: String
  }

  let colors: Colors
  let fonts: Fonts
  let labels: Labels
  /// BCP 47 tag the numbers are formatted in.
  let locale: String
}

struct FloatingChartConfig: Decodable, Equatable {
  let instrument: FloatingChartInstrument
  let appearance: FloatingChartAppearance
}

struct FloatingChartCandle: Equatable {
  /// Open time in milliseconds.
  var time: Int64
  /// Close time in milliseconds.
  var closeTime: Int64
  var open: Double
  var high: Double
  var low: Double
  var close: Double
  /// The close as the exchange sent it, whose decimals the price keeps.
  var closeText: String
  /// Only ever grows for one candle, so it tells which copy is newer.
  var trades: Int
}

extension FloatingChartCandle: Decodable {
  private enum Keys: String, CodingKey {
    case time = "t", closeTime = "T", open = "o", high = "h", low = "l", close = "c", trades = "n"
  }

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Keys.self)
    func number(_ key: Keys) throws -> Double {
      guard let value = Double(try container.decode(String.self, forKey: key)), value.isFinite else {
        throw DecodingError.dataCorruptedError(forKey: key, in: container, debugDescription: "Invalid price")
      }
      return value
    }
    time = try container.decode(Int64.self, forKey: .time)
    closeTime = try container.decodeIfPresent(Int64.self, forKey: .closeTime) ?? time
    open = try number(.open)
    high = try number(.high)
    low = try number(.low)
    close = try number(.close)
    closeText = try container.decode(String.self, forKey: .close)
    trades = try container.decodeIfPresent(Int.self, forKey: .trades) ?? 0
    guard high >= low else {
      throw DecodingError.dataCorruptedError(forKey: .high, in: container, debugDescription: "Invalid range")
    }
  }
}

enum FloatingChartTrades {
  /// The price of the coin's latest trade among the exchange's recent ones, as
  /// the exchange sent it.
  static func latestPrice(_ data: Data, coin: String) -> String? {
    guard let trades = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return nil }
    var latest: (time: Double, price: String)?
    for trade in trades {
      guard trade["coin"] as? String == coin, let price = trade["px"] as? String, let value = Double(price),
            value > 0, let time = (trade["time"] as? NSNumber)?.doubleValue else { continue }
      if latest.map({ time > $0.time }) ?? true { latest = (time, price) }
    }
    return latest?.price
  }
}

/// The requested candles, oldest first, and the ones to draw from them.
struct FloatingChartSeries {
  /// More than the window can show, so it stays full as it is resized.
  static let visibleLimit = 64

  let interval: FloatingChartInstrument.Interval
  let historyBoundary: FloatingChartInstrument.HistoryBoundary?
  private(set) var source: [FloatingChartCandle] = []

  init(interval: FloatingChartInstrument.Interval, historyBoundary: FloatingChartInstrument.HistoryBoundary? = nil) {
    self.interval = interval
    self.historyBoundary = historyBoundary
  }

  var sourceLimit: Int {
    switch interval.calendar {
    case nil: return Self.visibleLimit
    case .week: return Self.visibleLimit * 7
    case .month: return Self.visibleLimit * 31
    }
  }

  mutating func merge(_ candles: [FloatingChartCandle]) {
    for candle in candles.sorted(by: { $0.time < $1.time }) { apply(candle) }
  }

  mutating func apply(_ candle: FloatingChartCandle) {
    guard let candle = Self.bounded(candle, historyBoundary) else { return }
    // Nearly always the last candle or the one after it.
    var index = source.count
    while index > 0, source[index - 1].time >= candle.time { index -= 1 }
    if index < source.count, source[index].time == candle.time {
      // A history response can be older than the update it arrives after.
      if candle.trades >= source[index].trades { source[index] = candle }
    } else {
      source.insert(candle, at: index)
    }
    if source.count > sourceLimit { source.removeFirst(source.count - sourceLimit) }
  }

  /// The candle as the exchange's chart shows it: nil when it closed before
  /// the boundary, its prices capped when it opened before it.
  static func bounded(_ candle: FloatingChartCandle,
                      _ boundary: FloatingChartInstrument.HistoryBoundary?) -> FloatingChartCandle? {
    guard let boundary else { return candle }
    let start = Int64(boundary.startTime)
    guard candle.closeTime >= start else { return nil }
    guard candle.time < start else { return candle }
    let cap = boundary.openingPriceCap
    var capped = candle
    capped.open = min(candle.open, cap)
    capped.high = min(candle.high, cap)
    capped.low = min(candle.low, cap)
    if candle.close > cap {
      capped.close = cap
      // With the decimals the exchange sent, which the price keeps.
      capped.closeText = String(format: "%.\(FloatingChartFormat.decimals(candle.closeText))f", cap)
    }
    return capped
  }

  var candles: [FloatingChartCandle] {
    guard let calendar = interval.calendar else { return source }
    var result: [FloatingChartCandle] = []
    for day in source {
      let start = Self.bucketStart(day.time, calendar)
      if let last = result.indices.last, result[last].time == start {
        result[last].high = max(result[last].high, day.high)
        result[last].low = min(result[last].low, day.low)
        result[last].close = day.close
        result[last].closeText = day.closeText
        result[last].closeTime = day.closeTime
      } else {
        var bucket = day
        bucket.time = start
        result.append(bucket)
      }
    }
    // The oldest bucket usually misses its first days.
    if result.count > Self.visibleLimit { result.removeFirst(result.count - Self.visibleLimit) }
    return result
  }

  /// Weeks start on Monday and months on the 1st, in UTC, as on the app's chart.
  static func bucketStart(_ time: Int64, _ calendar: FloatingChartInstrument.Interval.Calendar) -> Int64 {
    let day: Int64 = 86_400_000
    let days = time / day
    switch calendar {
    case .week:
      // 1970-01-01 was a Thursday.
      return (days - (days + 3) % 7) * day
    case .month:
      var utc = Foundation.Calendar(identifier: .gregorian)
      utc.timeZone = TimeZone(identifier: "UTC") ?? .current
      let date = Date(timeIntervalSince1970: Double(days * 86_400))
      let start = utc.date(from: utc.dateComponents([.year, .month], from: date)) ?? date
      return Int64(start.timeIntervalSince1970) * 1000
    }
  }
}

struct FloatingChartFormat {
  private let formatter: NumberFormatter

  init(locale: String) {
    formatter = NumberFormatter()
    formatter.locale = Locale(identifier: locale)
    formatter.numberStyle = .decimal
  }

  /// Groups a price and keeps the decimals the exchange sent.
  func price(_ text: String) -> String {
    guard let value = Decimal(string: text, locale: Locale(identifier: "en_US_POSIX")) else { return text }
    let decimals = text.split(separator: ".", maxSplits: 1).dropFirst().first?.count ?? 0
    return number(value as NSDecimalNumber, decimals: decimals)
  }

  /// A price on the chart, without the zeros that say nothing.
  func level(_ value: Double, decimals: Int) -> String {
    formatter.usesGroupingSeparator = false
    defer { formatter.usesGroupingSeparator = true }
    formatter.minimumFractionDigits = 0
    formatter.maximumFractionDigits = decimals
    return formatter.string(from: NSNumber(value: value)) ?? String(value)
  }

  func percent(_ value: Double) -> String {
    // Rounds first, so a tiny loss does not read as minus zero.
    let rounded = (value * 100).rounded() / 100
    let text = number(NSNumber(value: abs(rounded)), decimals: 2)
    return (rounded < 0 ? "-" : "+") + text + "%"
  }

  private func number(_ value: NSNumber, decimals: Int) -> String {
    formatter.minimumFractionDigits = decimals
    formatter.maximumFractionDigits = decimals
    return formatter.string(from: value) ?? value.stringValue
  }

  static func decimals(_ text: String) -> Int {
    text.split(separator: ".", maxSplits: 1).dropFirst().first?.count ?? 0
  }
}

/// Picks the candles whose time is written under the chart.
enum FloatingChartTimeAxis {
  struct Tick: Equatable {
    let index: Int
    let label: String
  }

  private static let durations = [
    300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200,
    86_400, 2 * 86_400, 3 * 86_400, 7 * 86_400, 14 * 86_400,
  ]
  private static let months = [1, 2, 3, 6, 12, 24, 60]
  private static let monthSeconds = 30 * 86_400

  /// - Parameter minimumGap: the candles a label needs to itself.
  static func ticks(times: [Int64], intervalSeconds: Int, minimumGap: Int, timeZone: TimeZone) -> [Tick] {
    guard !times.isEmpty, intervalSeconds > 0, minimumGap > 0 else { return [] }
    let minimum = intervalSeconds * minimumGap
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let duration = intervalSeconds < monthSeconds / 4 ? durations.first { $0 >= minimum } : nil
    let monthStep = months.first { $0 * monthSeconds >= minimum } ?? months[months.count - 1]
    var ticks: [Tick] = []
    var previousBucket: Int64?
    var previousDay: Int?
    for (index, time) in times.enumerated() {
      let date = Date(timeIntervalSince1970: Double(time) / 1000)
      let parts = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
      let opensDay = previousDay != nil && previousDay != parts.day
      defer { previousDay = parts.day }
      let bucket: Int64
      if let duration {
        let local = time / 1000 + Int64(timeZone.secondsFromGMT(for: date))
        bucket = local / Int64(duration)
      } else {
        bucket = Int64(((parts.year ?? 0) * 12 + (parts.month ?? 1) - 1) / monthStep)
      }
      defer { previousBucket = bucket }
      // Only the first candle of a bucket names it, also where the candles do
      // not open on the hour the bucket starts at.
      guard let previousBucket, bucket != previousBucket else { continue }
      let label: String
      if duration == nil {
        label = String(format: "%04d/%02d", parts.year ?? 0, parts.month ?? 0)
      } else if let duration, duration < 86_400, !opensDay {
        label = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
      } else {
        label = String(format: "%02d/%02d", parts.month ?? 0, parts.day ?? 0)
      }
      ticks.append(Tick(index: index, label: label))
    }
    return ticks
  }
}
