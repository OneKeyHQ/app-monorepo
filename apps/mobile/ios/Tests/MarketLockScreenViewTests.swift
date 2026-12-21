import SwiftUI

// Compile with the shared widget sources, MarketWidgetProvider, and MarketLockScreenView.
@main
struct MarketLockScreenViewTests {
  private static var checks = 0

  private static func expect(_ condition: @autoclosure () -> Bool, _ message: String) {
    checks += 1
    precondition(condition(), message)
  }

  @MainActor static func main() {
    let locale = Locale(identifier: "en-US")
    let now = Date()
    let asset = MarketWidgetAsset.defaults[0]
    let quote = MarketWidgetQuote(asset: asset, price: "123.45", change24h: "2.5",
      fetchedAt: now.addingTimeInterval(-7 * 86400))
    let stale = MarketWidgetRow(asset: asset, quote: quote, failed: false).forLockScreen(at: now)
    expect(MarketLockScreenFormatting.price(stale.quote?.price, locale: locale) == "123.45"
      && stale.lockScreenCacheDate(at: now) == quote.fetchedAt,
      "An old price remains readable with its original timestamp")
    let stock = MarketWidgetAsset(kind: .stock, assetId: nil, chainId: nil, contractAddress: nil,
      isNative: nil, symbol: "AAPL", name: "Apple", logoURL: nil, stockId: "AAPL")
    let stockQuote = MarketWidgetQuote(asset: stock, price: "123.45", change24h: nil, fetchedAt: now,
      priceUpdatedAt: now.addingTimeInterval(-86400), marketClosed: true)
    expect(MarketWidgetRow(asset: stock, quote: stockQuote, failed: true).lockScreenCacheDate(at: now) == stockQuote.priceUpdatedAt,
      "Use the reported market time when available")
    expect(stale.forLockScreen(at: quote.fetchedAt.addingTimeInterval(-61)).quote == nil,
      "A quote from the future remains unavailable")
    for invalid in [nil, "", "NaN", "Infinity", "-1", "1garbage", "1\n", "1,234"] as [String?] {
      expect(MarketLockScreenFormatting.price(invalid, locale: locale) == "—",
             "Invalid or missing prices must remain unavailable, not zero")
    }
    expect(MarketLockScreenFormatting.price("0", locale: locale, currency: true, fixedDecimals: true) == "$0.00",
           "A real zero keeps the large-price decimal format")
    for compact in [false, true] {
      expect(MarketLockScreenFormatting.price("123.5", locale: locale, compact: compact) == "123.50"
        && MarketLockScreenFormatting.price("1", locale: locale, compact: compact) == "1.00"
        && MarketLockScreenFormatting.price("9999.99", locale: locale, compact: compact) == "9,999.99",
        "Prices from 1 up to the compact threshold keep two fixed decimals like the App")
    }
    expect(MarketLockScreenFormatting.price("77447.7", locale: locale) == "77,447.7",
           "The watchlist price omits the currency symbol while retaining numeric precision")
    expect(MarketLockScreenFormatting.price("77447.7", locale: locale, currency: true) == "$77,447.7",
           "The compact rectangular formats preserve meaningful decimals without padding")
    expect(MarketLockScreenFormatting.price("77447.7", locale: locale, currency: true, fixedDecimals: true) == "$77,447.70",
           "The large price uses two decimal places")
    for (currency, compact) in [(false, false), (true, false), (false, true)] {
      let prefix = currency ? "$" : ""
      for (input, expected) in [
        ("9999.99", "9,999.99"),
        ("9999.994", "9,999.99"),
        ("9999.99999999999999999999", "10,000.00"),
        ("10000", "10,000.0"),
        ("10000.04", "10,000.0"),
        ("10000.05", "10,000.1"),
        ("10000.06", "10,000.1"),
        ("77447.24", "77,447.2"),
        ("77447.26", "77,447.3"),
        ("99999.96", "100,000.0"),
        ("123456789.12", "123,456,789.1"),
        ("9007199254740993.25", "9,007,199,254,740,993.3"),
      ] {
        expect(MarketLockScreenFormatting.price(input, locale: locale, currency: currency,
          compact: compact) == prefix + expected,
          "List, chart and circular prices use one decimal starting at five integer digits")
      }
      expect(MarketLockScreenFormatting.price("77447.26", locale: Locale(identifier: "de-DE"),
        currency: currency, compact: compact) == prefix + "77.447,3",
        "The one-decimal rule preserves locale-specific grouping and decimal separators")
    }
    for (input, expected) in [
      ("10000.06", "$10,000.06"),
      ("77447.24", "$77,447.24"),
      ("123456789.12", "$123,456,789.12"),
    ] {
      expect(MarketLockScreenFormatting.price(input, locale: locale, currency: true,
        fixedDecimals: true) == expected,
        "The large-price card retains two decimals above the compact-format threshold")
    }
    for compact in [false, true] {
      expect(MarketLockScreenFormatting.price("2.125", locale: locale, compact: compact) == "2.13"
        && MarketLockScreenFormatting.price("2.135", locale: locale, compact: compact) == "2.14",
        "Two-decimal prices round half up like the App and the Home Screen widgets")
    }
    expect(MarketLockScreenFormatting.price("0.028765", locale: locale) == "0.02877",
           "Sub-dollar prices keep their leading zeros plus four significant digits, like the App")
    expect(MarketLockScreenFormatting.price("0.028765", locale: locale, compact: true) == "0.02877",
           "The circular price follows the same sub-dollar rule")
    expect(MarketLockScreenFormatting.price("0.54088576", locale: locale) == "0.5409"
      && MarketLockScreenFormatting.price("0.00303386", locale: locale) == "0.003034"
      && MarketLockScreenFormatting.price("0.5", locale: locale) == "0.5",
           "Sub-dollar prices round half up and drop trailing zeros")
    for (price, exponent) in [("0.000000001", "-9"), ("0.000000000000000001", "-18")] {
      expect(MarketLockScreenFormatting.price(price, locale: locale, compact: true) == "1E\(exponent)",
             "Tiny positive circular prices must not display a false zero")
      expect(MarketLockScreenFormatting.price(price, locale: locale, currency: true) == "$1E\(exponent)",
             "Tiny positive rectangular prices must not display a false zero")
    }
    expect(MarketLockScreenFormatting.price("77447.7", locale: Locale(identifier: "de-DE"),
      currency: true, fixedDecimals: true) == "$77.447,70", "Price separators follow the configured locale")
    expect(MarketLockScreenFormatting.change(nil, locale: locale) == "—", "A missing change is not flat performance")
    expect(MarketLockScreenFormatting.change("NaN", locale: locale) == "—", "An invalid change remains unavailable")
    expect(MarketLockScreenFormatting.change("-4.24", locale: locale) == "-4.24%", "A decline keeps its sign")
    expect(MarketLockScreenFormatting.change("2", locale: locale) == "+2.00%", "A gain has an explicit positive sign")
    expect(MarketLockScreenFormatting.change("0", locale: locale) == "0.00%", "An unchanged price is neutral")

    let rect = CGRect(x: 10, y: 20, width: 150, height: 40)
    let points = [MarketWidgetChartPoint(timestamp: 100, value: 20),
                  MarketWidgetChartPoint(timestamp: 125, value: 30),
                  MarketWidgetChartPoint(timestamp: 200, value: 10)]
    let coordinates = MarketLockScreenChartGeometry(points: points).coordinates(in: rect)
    expect(coordinates.count == points.count, "Each real sample has one plotted point")
    expect(coordinates.first?.x == rect.minX && coordinates.last?.x == rect.maxX,
           "The chart uses the full horizontal range")
    expect(coordinates[1].x == rect.minX + rect.width * 0.25,
           "Horizontal positions respect timestamps rather than equal array spacing")
    expect(coordinates[1].y == rect.minY + 1 && coordinates[2].y == rect.maxY - 1,
           "Highest and lowest values remain inside the stroke inset")
    expect(coordinates[0].y == rect.midY,
           "The first-point reference line shares the same price scale as the chart")
    expect(coordinates.allSatisfy {
      $0.x.isFinite && $0.y.isFinite && (rect.minX...rect.maxX).contains($0.x)
        && (rect.minY...rect.maxY).contains($0.y)
    },
           "Every plotted coordinate stays finite and within its drawing bounds")

    let flat = [MarketWidgetChartPoint(timestamp: 100, value: 20),
                MarketWidgetChartPoint(timestamp: 200, value: 20)]
    expect(MarketLockScreenChartGeometry(points: flat).coordinates(in: rect).allSatisfy { $0.y == rect.midY },
           "Flat prices render as a centered horizontal line without division by zero")
    let invalidCharts: [[MarketWidgetChartPoint]] = [
      [], [points[0]],
      [points[0], MarketWidgetChartPoint(timestamp: 200, value: .nan)],
      [points[0], MarketWidgetChartPoint(timestamp: 200, value: .infinity)],
      [points[0], MarketWidgetChartPoint(timestamp: 200, value: 0)],
      [points[0], MarketWidgetChartPoint(timestamp: 200, value: -1)],
      [points[0], MarketWidgetChartPoint(timestamp: .nan, value: 30)],
      [points[0], MarketWidgetChartPoint(timestamp: .infinity, value: 30)],
      [points[0], MarketWidgetChartPoint(timestamp: 100, value: 30)],
      [points[0], MarketWidgetChartPoint(timestamp: 99, value: 30)],
    ]
    for invalid in invalidCharts {
      expect(!MarketLockScreenChartGeometry.isValid(invalid), "Incomplete or invalid charts are not drawable")
      expect(MarketLockScreenChartGeometry(points: invalid).coordinates(in: rect).isEmpty,
             "Invalid chart data must not fabricate a trend")
    }
    let zeroSize = MarketLockScreenChartGeometry(points: points).coordinates(in: .zero)
    expect(zeroSize.count == 3 && zeroSize.allSatisfy { $0 == .zero },
           "A zero-sized layout keeps coordinates finite")
    for style in [MarketLockScreenStyle.watchlist, .compact, .price, .chart] {
      let cached = renderCachedPrice("123.45", age: 86400, at: now, style: style)
      expect(cached == renderCachedPrice("123.45", age: 3 * 86400, at: now, style: style),
             "\(style) renders the same layout regardless of the cache date")
      expect(cached != renderCachedPrice("456.78", age: 86400, at: now, style: style),
             "\(style) still renders the cached price")
    }
    print("MarketLockScreenViewTests: \(checks) checks passed")
  }

  @MainActor private static func renderCachedPrice(_ price: String, age: TimeInterval, at now: Date,
                                                   style: MarketLockScreenStyle) -> Data {
    let asset = MarketWidgetAsset.defaults[0]
    let quote = MarketWidgetQuote(asset: asset, price: price, change24h: "2.5",
      fetchedAt: now.addingTimeInterval(-age))
    let row = MarketWidgetRow(asset: asset, quote: quote, failed: true)
    let entry = MarketWidgetEntry(date: now, configuration: .initial, rows: [row],
      isWatchlist: style == .watchlist, selectionUnavailable: false, isGalleryPreview: true)
    let renderer = ImageRenderer(content: MarketLockScreenView(entry: entry, style: style)
      .frame(width: style == .compact ? 64 : 160, height: 64)
      .environment(\.colorScheme, .light))
    renderer.scale = 2
    guard let data = renderer.cgImage?.dataProvider?.data else {
      preconditionFailure("Unable to render \(style)")
    }
    return data as Data
  }
}
