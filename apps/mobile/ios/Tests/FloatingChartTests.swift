import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// Run with swiftc alongside OneKeyWallet/FloatingChart/FloatingChartModels.swift
// and FloatingChartRenderer.swift. With a directory as its argument it also
// writes the rendered windows there as PNG files.
@main
struct FloatingChartTests {
  static var checks = 0
  static func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    checks += 1
    precondition(condition(), message)
  }

  static func main() throws {
    testColors()
    try testConfig()
    try testCandles()
    testTrades()
    testSeries()
    testCalendarBuckets()
    testFormat()
    testTimeAxis()
    try testRenderer(output: CommandLine.arguments.dropFirst().first)
    print("FloatingChartTests: \(checks) checks passed")
  }

  private static let hour = FloatingChartInstrument.Interval(
    label: "1H", source: "1h", sourceSeconds: 3600, calendar: nil)

  private static func candle(_ time: Int64, closeTime: Int64? = nil, open: Double = 10, high: Double = 12,
                             low: Double = 8, close: Double = 11, trades: Int = 1) -> FloatingChartCandle {
    FloatingChartCandle(time: time, closeTime: closeTime ?? time, open: open, high: high, low: low, close: close,
                        closeText: String(close), trades: trades)
  }

  private static func configJSON(dark: Bool = false, title: String = "BTCUSDC", locale: String = "en-US") -> String {
    let background = dark ? "#0F0F0F" : "#FFFFFF"
    let text = dark ? "#FFFFFFED" : "#000000DF"
    let subdued = dark ? "#FFFFFFAF" : "#0000009B"
    return """
    {"instrument":{"coin":"BTC","title":"\(title)","badge":"Perp",
    "interval":{"label":"1H","source":"1h","sourceSeconds":3600}},
    "appearance":{"colors":{"background":"\(background)","text":"\(text)","textSubdued":"\(subdued)",
    "badgeBackground":"\(dark ? "#FFFFFF12" : "#0000000F")","border":"\(dark ? "#FFFFFF12" : "#0000000F")",
    "positive":"#30A46C","negative":"#E5484D","candleUp":"#30A46C","candleDown":"#E5484D",
    "wickUp":"#30A46C","wickDown":"#E5484D","priceLineUp":"#30A46C","priceLineDown":"#E5484D"},
    "fonts":{"regular":"Roobert-Regular","medium":"Roobert-Medium","semibold":"Roobert-SemiBold"},
    "labels":{"price":"Last price"},"locale":"\(locale)"}}
    """
  }

  private static func testColors() {
    let color = FloatingChartColor(hex: "#30A46C80")?.cgColor.components ?? []
    expect(color.count == 4 && abs(color[0] - 48 / 255) < 0.001 && abs(color[3] - 128 / 255) < 0.001,
      "A color with alpha keeps all four channels")
    expect(FloatingChartColor(hex: "#FFFFFF")?.cgColor.alpha == 1, "A color without alpha is opaque")
    expect(FloatingChartColor(hex: "FFFFFF") == nil && FloatingChartColor(hex: "#FFF") == nil
      && FloatingChartColor(hex: "#GGGGGG") == nil, "Other spellings are refused")
  }

  private static func testConfig() throws {
    let config = try JSONDecoder().decode(FloatingChartConfig.self, from: Data(configJSON().utf8))
    expect(config.instrument.interval == hour && config.instrument.historyBoundary == nil,
      "Optional fields can be left out")
    let bounded = configJSON().replacingOccurrences(
      of: #""badge":"Perp","#,
      with: #""badge":"Perp","historyBoundary":{"startTime":1739556000000,"openingPriceCap":98998},"#)
    let boundary = try JSONDecoder().decode(FloatingChartConfig.self, from: Data(bounded.utf8)).instrument
      .historyBoundary
    expect(boundary == .init(startTime: 1_739_556_000_000, openingPriceCap: 98_998), "The history boundary is read")
    do {
      let broken = configJSON().replacingOccurrences(of: "\"#30A46C\"", with: "\"green\"")
      _ = try JSONDecoder().decode(FloatingChartConfig.self, from: Data(broken.utf8))
      preconditionFailure("An unknown color must be refused")
    } catch { checks += 1 }
  }

  private static func testTrades() {
    let json = #"[{"coin":"BTC","px":"101.5","time":2000},{"coin":"BTC","px":"102.0","time":3000},"#
      + #"{"coin":"ETH","px":"9.0","time":4000},{"coin":"BTC","px":"x","time":5000},{"coin":"BTC","px":"100.0","time":1000}]"#
    expect(FloatingChartTrades.latestPrice(Data(json.utf8), coin: "BTC") == "102.0",
      "The latest trade of the coin gives its price")
    expect(FloatingChartTrades.latestPrice(Data("[]".utf8), coin: "BTC") == nil
      && FloatingChartTrades.latestPrice(Data("null".utf8), coin: "BTC") == nil, "No trade, no price")
  }

  private static func testCandles() throws {
    let json = #"{"t":1796137200000,"T":1796140799999,"s":"BTC","i":"1h","o":"61070.0","c":"60823.0","h":"61073.0","l":"60419.0","v":"5651.63796","n":27692}"#
    let candle = try JSONDecoder().decode(FloatingChartCandle.self, from: Data(json.utf8))
    expect(candle.time == 1_796_137_200_000 && candle.closeTime == 1_796_140_799_999 && candle.close == 60823
      && candle.closeText == "60823.0" && candle.trades == 27692, "A candle keeps its close as sent")
    for broken in [json.replacingOccurrences(of: "61073.0", with: "1.0"),
                   json.replacingOccurrences(of: "\"61070.0\"", with: "\"x\"")] {
      do {
        _ = try JSONDecoder().decode(FloatingChartCandle.self, from: Data(broken.utf8))
        preconditionFailure("A malformed candle must be refused")
      } catch { checks += 1 }
    }
  }

  private static func testSeries() {
    var series = FloatingChartSeries(interval: hour)
    series.merge([candle(2, close: 9, trades: 5), candle(1), candle(3)])
    expect(series.candles.map(\.time) == [1, 2, 3], "Candles are kept oldest first")
    series.apply(candle(3, close: 12, trades: 2))
    expect(series.candles.last?.close == 12, "A newer copy replaces the last candle")
    series.apply(candle(2, close: 1, trades: 4))
    expect(series.candles[1].close == 9, "An older copy of a candle is ignored")
    series.apply(candle(4))
    expect(series.candles.map(\.time) == [1, 2, 3, 4], "The next candle is appended")
    series.merge((5...200).map { candle($0) })
    expect(series.candles.count == FloatingChartSeries.visibleLimit && series.candles.last?.time == 200,
      "Only the latest candles are kept")

    testHistoryBoundary()
  }

  /// The @142 boundary of the app's chart (hyperliquidCandleUtils.test.ts).
  private static func testHistoryBoundary() {
    let day: Int64 = 86_400_000
    let start: Int64 = 1_739_556_000_000
    let boundary = FloatingChartInstrument.HistoryBoundary(startTime: Double(start), openingPriceCap: 98_998)
    // 2025-02-14, the day the boundary falls on.
    let boundaryDay: Int64 = 1_739_491_200_000
    let crossing = candle(boundaryDay, closeTime: boundaryDay + day - 1, open: 240_000, high: 240_000,
                          low: 96_000, close: 97_578)
    let capped = FloatingChartSeries.bounded(crossing, boundary)
    expect(capped?.open == 98_998 && capped?.high == 98_998 && capped?.low == 96_000 && capped?.close == 97_578
      && capped?.closeText == "97578.0", "The candle open at the boundary has its prices capped")
    var above = crossing
    above.low = 120_000
    above.close = 200_000
    above.closeText = "200000.5"
    let allCapped = FloatingChartSeries.bounded(above, boundary)
    expect(allCapped?.low == 98_998 && allCapped?.close == 98_998 && allCapped?.closeText == "98998.0",
      "A capped close keeps the decimals it was sent with")
    var earlier = crossing
    earlier.closeTime = start - 1
    expect(FloatingChartSeries.bounded(earlier, boundary) == nil, "A candle that closed before the boundary is left out")
    earlier.closeTime = start
    expect(FloatingChartSeries.bounded(earlier, boundary) != nil, "A candle that ends at the boundary is kept")
    let later = candle(start, closeTime: start + day - 1, open: 240_000, high: 240_000)
    expect(FloatingChartSeries.bounded(later, boundary) == later && FloatingChartSeries.bounded(crossing, nil) == crossing,
      "Later candles and other instruments keep their prices")

    let month = FloatingChartInstrument.Interval(label: "1M", source: "1d", sourceSeconds: 86_400, calendar: .month)
    var series = FloatingChartSeries(interval: month, historyBoundary: boundary)
    series.merge([
      candle(boundaryDay - day, closeTime: boundaryDay - 1, open: 6_969_696, high: 6_969_696, low: 6_969_696,
             close: 6_969_696),
      crossing,
      candle(boundaryDay + day, closeTime: boundaryDay + 2 * day - 1, open: 97_578, high: 99_000, low: 97_000,
             close: 98_500),
    ])
    let candles = series.candles
    expect(candles.count == 1 && candles[0].open == 98_998 && candles[0].high == 99_000 && candles[0].low == 96_000
      && candles[0].close == 98_500, "The month opens with the capped boundary day, as on the app's chart")
  }

  private static func testCalendarBuckets() {
    let day: Int64 = 86_400_000
    // 2026-11-30 is a Monday.
    let monday: Int64 = 1_795_996_800_000
    expect(FloatingChartSeries.bucketStart(monday, .week) == monday
      && FloatingChartSeries.bucketStart(monday + 6 * day, .week) == monday
      && FloatingChartSeries.bucketStart(monday - 1, .week) == monday - 7 * day, "Weeks start on Monday")
    let december = monday + day
    expect(FloatingChartSeries.bucketStart(december + 5 * day, .month) == december
      && FloatingChartSeries.bucketStart(monday, .month) == monday - 29 * day, "Months start on the 1st")

    let week = FloatingChartInstrument.Interval(label: "1W", source: "1d", sourceSeconds: 86_400, calendar: .week)
    var series = FloatingChartSeries(interval: week)
    series.merge([
      candle(monday, open: 10, high: 15, low: 9, close: 12), candle(monday + day, open: 12, high: 20, low: 11, close: 18),
      candle(monday + 2 * day, open: 18, high: 19, low: 5, close: 6), candle(monday + 7 * day, open: 6, close: 11),
    ])
    let candles = series.candles
    expect(candles.count == 2 && candles[0].open == 10 && candles[0].high == 20 && candles[0].low == 5
      && candles[0].close == 6 && candles[0].closeText == "6.0", "A week is built from its days")
  }

  private static func testFormat() {
    let english = FloatingChartFormat(locale: "en-US")
    expect(english.price("61267.0") == "61,267.0" && english.price("0.003535") == "0.003535"
      && english.price("158") == "158", "A price keeps the exchange's decimals")
    expect(english.price("abc") == "abc", "Text that is no price is shown as it is")
    expect(FloatingChartFormat(locale: "de").price("61267.5") == "61.267,5", "Separators follow the locale")
    expect(english.level(61267, decimals: 1) == "61267" && english.level(158.7, decimals: 2) == "158.7",
      "A level drops the zeros that say nothing")
    expect(english.percent(2.784) == "+2.78%" && english.percent(-0.5) == "-0.50%"
      && english.percent(-0.001) == "+0.00%", "A change carries its sign")
  }

  private static func testTimeAxis() {
    let utc = TimeZone(identifier: "UTC")!
    let midnight: Int64 = 1_796_083_200_000
    let hours = (0..<37).map { midnight + Int64($0 - 13) * 3_600_000 }
    let ticks = FloatingChartTimeAxis.ticks(times: hours, intervalSeconds: 3600, minimumGap: 12, timeZone: utc)
    expect(ticks.map(\.label) == ["12:00", "12/01", "12:00"] && ticks.map(\.index) == [1, 13, 25],
      "A new day is named by its date, other ticks by their time")
    // Half-hour offsets never open a candle on the hour.
    let india = FloatingChartTimeAxis.ticks(
      times: hours, intervalSeconds: 3600, minimumGap: 12, timeZone: TimeZone(identifier: "Asia/Kolkata")!)
    expect(india.map(\.label) == ["12/01", "12:30", "12/02"] && india.map(\.index) == [8, 20, 32],
      "Ticks follow the local time")
    let days = (0..<40).map { midnight + Int64($0 - 39) * 86_400_000 }
    let dayTicks = FloatingChartTimeAxis.ticks(times: days, intervalSeconds: 86_400, minimumGap: 14, timeZone: utc)
    expect(!dayTicks.isEmpty && dayTicks.allSatisfy { $0.label.contains("/") }, "Daily ticks are dates")
    let months = FloatingChartTimeAxis.ticks(
      times: (0..<36).map { midnight - Int64(35 - $0) * 30 * 86_400_000 }, intervalSeconds: 30 * 86_400,
      minimumGap: 14, timeZone: utc)
    expect(months.allSatisfy { $0.label.count == 7 }, "Long ranges name the year")
    expect(FloatingChartTimeAxis.ticks(times: [], intervalSeconds: 60, minimumGap: 14, timeZone: utc).isEmpty,
      "No candles, no ticks")
  }

  private static func render(_ content: FloatingChartRenderer.Content, scale: CGFloat = 4) -> CGImage {
    let size = FloatingChartRenderer.size
    let context = CGContext(
      data: nil, width: Int(size.width * scale), height: Int(size.height * scale), bitsPerComponent: 8, bytesPerRow: 0,
      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.translateBy(x: 0, y: size.height * scale)
    context.scaleBy(x: scale, y: -scale)
    FloatingChartRenderer(timeZone: TimeZone(identifier: "UTC")!).draw(content, in: context)
    return context.makeImage()!
  }

  private static func pixel(_ image: CGImage, _ x: Int, _ y: Int) -> [UInt8] {
    let data = image.dataProvider!.data! as Data
    let offset = y * image.bytesPerRow + x * 4
    return Array(data[offset..<offset + 4])
  }

  private static func testRenderer(output: String?) throws {
    var random: UInt64 = 7
    func next() -> Double {
      random = random &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
      return Double(random >> 33) / Double(UInt32.max >> 1)
    }
    var price = 59_800.0
    let candles: [FloatingChartCandle] = (0..<60).map { index in
      let open = price
      price += (next() - 0.47) * 420
      let close = price.rounded()
      let time = 1_796_137_200_000 - Int64(59 - index) * 3_600_000
      return FloatingChartCandle(
        time: time, closeTime: time + 3_599_999, open: open,
        high: max(open, close) + next() * 180, low: min(open, close) - next() * 180, close: close,
        closeText: String(format: "%.1f", close), trades: 1)
    }
    func content(dark: Bool = false, title: String = "BTCUSDC", candles: [FloatingChartCandle], change: Double? = 2.784,
                 stale: Bool = false, locale: String = "en-US", lastTradePrice: String? = nil) throws
      -> FloatingChartRenderer.Content {
      let config = try JSONDecoder().decode(
        FloatingChartConfig.self, from: Data(configJSON(dark: dark, title: title, locale: locale).utf8))
      return FloatingChartRenderer.Content(
        instrument: config.instrument, appearance: config.appearance, candles: candles,
        lastTradePrice: lastTradePrice, changePercent: change, isStale: stale)
    }
    let contents: [(String, FloatingChartRenderer.Content)] = try [
      ("light", content(candles: candles)),
      ("dark", content(dark: true, candles: candles, change: -1.2)),
      ("loading", content(candles: [], change: nil)),
      ("quiet", content(candles: [], change: nil, lastTradePrice: "0.012340")),
      ("stale", content(candles: candles, stale: true)),
      ("long", content(title: "FARTCOINUSDC", candles: candles.map {
        var tiny = $0
        tiny.closeText = "0.0000061267"
        return tiny
      }, locale: "de")),
      ("flat", content(candles: candles.map { candle($0.time, open: 5, high: 5, low: 5, close: 5) })),
      ("few", content(candles: Array(candles.suffix(3)))),
    ]
    var images: [String: CGImage] = [:]
    for (name, content) in contents {
      let image = render(content)
      images[name] = image
      guard let output else { continue }
      let url = URL(fileURLWithPath: output).appendingPathComponent("floating-chart-\(name).png")
      let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
      CGImageDestinationAddImage(destination, image, nil)
      expect(CGImageDestinationFinalize(destination), "Could not write \(url.path)")
    }
    expect(pixel(images["light"]!, 2, 2) == [255, 255, 255, 255] && pixel(images["dark"]!, 2, 2) == [15, 15, 15, 255],
      "The window is filled with the theme's background")
    // The logo's green, left of its mark.
    expect(pixel(images["light"]!, 4 * 14, 4 * 19)[1] > 200 && pixel(images["light"]!, 4 * 14, 4 * 19)[0] < 100,
      "The logo is drawn upright at the top left")
    func columnHasCandle(_ image: CGImage) -> Bool {
      (4 * 115..<4 * 225).contains { y in
        let color = pixel(image, 4 * 148 + 1, y)
        return (color[1] > 140 && color[0] < 80) || (color[0] > 200 && color[1] < 100)
      }
    }
    expect(columnHasCandle(images["light"]!) && !columnHasCandle(images["loading"]!),
      "The last candle stands before the right padding")
    expect(images["quiet"]!.dataProvider!.data! as Data != images["loading"]!.dataProvider!.data! as Data,
      "The latest trade's price shows where no candle has one")
  }
}
