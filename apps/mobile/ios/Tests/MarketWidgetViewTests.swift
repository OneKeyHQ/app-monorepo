import SwiftUI
import UIKit

// Compile with the widget sources, omitting the WidgetBundle's @main attribute.
// Include the widget's en/de Localizable.strings in the test executable's bundle.
@main
struct MarketWidgetViewTests {
  static func testTimeFollowsSystemClock() {
    // 2027-01-15 16:00 in Shanghai.
    let date = Date(timeIntervalSince1970: 1_800_000_000)
    let zone = TimeZone(identifier: "Asia/Shanghai")!
    func time(_ id: String, _ uses24: Bool, withDate: Bool = false) -> String {
      let locale = MarketWidgetTimeFormatting.locale(Locale(identifier: id), uses24HourClock: uses24)
      var style = withDate ? Date.FormatStyle.dateTime.month(.defaultDigits).day().hour().minute()
        : Date.FormatStyle.dateTime.hour().minute()
      style.timeZone = zone
      return date.formatted(style.locale(locale))
    }
    for id in ["en-US", "zh-CN", "zh-TW", "ja-JP", "de"] {
      precondition(time(id, true) == "16:00", "\(id) must use 24-hour time when the system clock does, got \(time(id, true))")
      precondition(time(id, false) != "16:00" && time(id, false).contains("4:00"),
        "\(id) must use 12-hour time when the system clock does, got \(time(id, false))")
    }
    precondition(time("en-US", false) == "4:00\u{202F}PM" || time("en-US", false) == "4:00 PM",
      "English keeps its day period wording")
    precondition(time("zh-TW", false) == "下午4:00", "Traditional Chinese keeps its day period wording")
    precondition(time("en-US", true, withDate: true) == "1/15, 16:00", "The list keeps the App language's date order")
    precondition(time("de", true, withDate: true) == "15.1., 16:00", "The list keeps the App language's date order")
  }

  static func testPriceFormatting() {
    let us = Locale(identifier: "en_US")
    for (input, expected) in [
      ("2.125", "$2.13"), ("1234.5", "$1,234.50"), ("0.5", "$0.5"), ("0.028765", "$0.02877"),
      ("0.00000000123456789", "$1.235E-9"), ("0.000000000000000001234567", "$1.235E-18"),
      ("0.000000001", "$1E-9"),
    ] {
      let actual = MarketWidgetPriceFormatting.price(input, locale: us)
      precondition(actual == expected, "Price \(input) should render \(expected), got \(actual)")
    }
    precondition(MarketWidgetPriceFormatting.price("0.00000000123456789", locale: Locale(identifier: "de_DE"),
      currency: false) == "1,235E-9", "Scientific mantissas keep four significant digits in every locale")
  }

  // `Text(_:format:)` re-applies the environment locale and drops the hour cycle, so an English
  // widget on a 24-hour device showed 4:00 PM. The clock text must render the hour cycle it was given.
  @MainActor static func testClockTextKeepsTheHourCycle() {
    let date = Date(timeIntervalSince1970: 1_800_000_000)
    func image(_ view: some View) -> Data {
      let renderer = ImageRenderer(content: view.font(.system(size: 10))
        .environment(\.locale, Locale(identifier: "en_US"))
        .environment(\.timeZone, TimeZone(identifier: "Asia/Shanghai")!))
      renderer.scale = 3
      guard let data = renderer.uiImage?.pngData() else { preconditionFailure("Unable to render the clock text") }
      return data
    }
    for (uses24, expected) in [(true, "16:00"), (false, "4:00\u{202F}PM")] {
      var style = Date.FormatStyle.dateTime.hour().minute()
        .locale(MarketWidgetTimeFormatting.locale(Locale(identifier: "en_US"), uses24HourClock: uses24))
      style.timeZone = TimeZone(identifier: "Asia/Shanghai")!
      precondition(image(MarketWidgetClockText(date: date, style: style)) == image(Text(verbatim: expected)),
        "The clock text must render \(expected)")
    }
    print("PASS: widget clock text keeps the device hour cycle under the App locale")
  }

  @MainActor static func main() throws {
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    testPriceFormatting()
    testTimeFollowsSystemClock()
    testClockTextKeepsTheHourCycle()
    testQuoteAnnouncements(at: now)
    testSingleQuoteFailure(at: now)
    testRetryStateOpensApp(at: now)
    testLockScreenCachedChange(at: now)
    for size in [CGSize(width: 292, height: 141), CGSize(width: 305.5, height: 141),
                 CGSize(width: 321, height: 148), CGSize(width: 329, height: 155)] {
      for scheme in [ColorScheme.light, .dark] {
        for age in [0.0, 1800.0] {
          let first = render(change: "2.5", age: age, failed: false, at: now, scheme: scheme, size: size)
          let second = render(change: "-9.25", age: age, failed: false, at: now, scheme: scheme, size: size)
          precondition(first != second, "Daily change must render at age \(age), scheme \(scheme)")
        }
        let expired = render(change: "2.5", age: 1800, failed: false, at: now, scheme: scheme, size: size)
        let older = render(change: "2.5", age: 7200, failed: false, at: now, scheme: scheme, size: size)
        precondition(expired != older, "Cached list rows must still render the quote timestamp")
        let fresh = render(change: "2.5", age: 0, failed: false, at: now, scheme: scheme, size: size)
        let failed = render(change: "2.5", age: 0, failed: true, at: now, scheme: scheme, size: size)
        let otherFailed = render(change: "-9.25", age: 0, failed: true, at: now, scheme: scheme, size: size, price: "987.65")
        precondition(failed == otherFailed && fresh != failed, "An entirely failed list must show a retry state without stale quotes")
        let partiallyRecovered = render(change: "2.5", age: 0, failed: true, at: now, scheme: scheme, size: size,
          changedRow: 0, recoveredRow: 0)
        let otherRecovered = render(change: "-9.25", age: 0, failed: true, at: now, scheme: scheme, size: size,
          changedRow: 0, recoveredRow: 0)
        precondition(partiallyRecovered != failed && otherRecovered != partiallyRecovered,
          "The list must display quotes when a row refreshes successfully")
        for index in MarketWidgetAsset.defaults.indices {
          let changed = render(change: "-9.25", age: 1800, failed: false, at: now, scheme: scheme, size: size,
            changedRow: index)
          precondition(rowImage(expired, index: index, size: size) != rowImage(changed, index: index, size: size),
            "Every cached row must display its daily change at \(size)")
          let olderRow = render(change: "2.5", age: 7200, failed: false, at: now, scheme: scheme, size: size,
            changedRow: index)
          precondition(rowImage(expired, index: index, size: size) != rowImage(olderRow, index: index, size: size),
            "Every cached row must display its timestamp at \(size)")
        }
        let output = FileManager.default.temporaryDirectory.appendingPathComponent("market-widget-cached-\(Int(size.width))-\(scheme).png")
        try expired.write(to: output)
        print("Cached list rendering: \(output.path)")
      }
    }
    print("PASS: market list renders quote rows and switches to a retry state after a complete failure")
  }

  @MainActor private static func testSingleQuoteFailure(at now: Date) {
    let size = CGSize(width: 141, height: 141)
    for scheme in [ColorScheme.light, .dark] {
      let fresh = render(change: "2.5", age: 0, failed: false, at: now, scheme: scheme, size: size, isWatchlist: false)
      let delayed = render(change: "2.5", age: 1800, failed: false, at: now, scheme: scheme, size: size, isWatchlist: false)
      precondition(fresh != delayed, "The single widget header must show the refresh time")

      // Refreshes before the timeline's day show only the month and day.
      let olderDay = render(change: "2.5", age: 3 * 86_400, failed: false, at: now, scheme: scheme, size: size,
        isWatchlist: false)
      let olderDayLater = render(change: "2.5", age: 3 * 86_400 - 60, failed: false, at: now, scheme: scheme,
        size: size, isWatchlist: false)
      precondition(olderDay == olderDayLater && olderDay != fresh,
        "An older single widget refresh must show the date without the time")

      let failed = render(change: "2.5", age: 0, failed: true, at: now, scheme: scheme, size: size, isWatchlist: false)
      let otherQuote = render(change: "-9.25", age: 0, failed: true, at: now, scheme: scheme, size: size,
        isWatchlist: false, price: "987.65")
      precondition(failed == otherQuote, "A failed single widget must hide both the cached price and daily change")
      precondition(failed != fresh, "The single widget must show the retry state until a successful refresh")

      let failedWithOlderQuote = render(change: "2.5", age: 7200, failed: true, at: now, scheme: scheme, size: size,
        isWatchlist: false)
      precondition(failed != failedWithOlderQuote, "The retry state must show the last refresh time")

      // A closed stock's older trade time must not replace the last refresh time.
      let failedAfterClose = render(change: "2.5", age: 0, failed: true, at: now, scheme: scheme, size: size,
        isWatchlist: false, tradeAge: 7200)
      precondition(failedAfterClose == failed, "The retry state must show the refresh time, not the trade time")
    }
    print("PASS: single coin hides cached values after a failed refresh in both themes")
  }

  @MainActor private static func testRetryStateOpensApp(at now: Date) {
    let btc = MarketWidgetAsset.defaults[0]
    let quote = MarketWidgetQuote(asset: btc, price: "44715.00", change24h: "-2.15", fetchedAt: now)
    let singleFailed = MarketWidgetEntry(
      date: now,
      configuration: .initial,
      rows: [MarketWidgetRow(asset: btc, quote: quote, failed: true)],
      isWatchlist: false,
      selectionUnavailable: false,
      isGalleryPreview: false
    )
    let singleView = MarketWidgetView(entry: singleFailed)
    precondition(singleView.widgetURL == btc.detailURL && singleView.widgetURL != nil,
      "A failed single widget must keep its asset detail URL so tapping the retry body opens OneKey")

    let listFailed = MarketWidgetEntry(
      date: now,
      configuration: .initial,
      rows: MarketWidgetAsset.defaults.map { MarketWidgetRow(asset: $0, quote: quote, failed: true) },
      isWatchlist: true,
      selectionUnavailable: false,
      isGalleryPreview: false
    )
    let listView = MarketWidgetView(entry: listFailed)
    precondition(listView.widgetURL == URL(string: "onekey-wallet://market_widget"),
      "A failed list widget must open OneKey Market when tapped")

    // Non-preview retry state keeps the iOS 17+ header refresh and edit controls while
    // leaving the center retry body free of a Button(intent:) wrapper so taps use widgetURL.
    let size = CGSize(width: 141, height: 141)
    let nonPreviewBody = renderImage(singleView, scheme: .light, size: size)
    if #available(iOS 17.0, *) {
      var singlePreviewFailed = singleFailed
      singlePreviewFailed.isGalleryPreview = true
      let previewBody = renderImage(MarketWidgetView(entry: singlePreviewFailed), scheme: .light, size: size)
      precondition(nonPreviewBody != previewBody,
        "Non-preview retry state must still render the header refresh and edit controls")
    }

    let singlePreserved = MarketWidgetEntry(
      date: now,
      configuration: .initial,
      rows: [MarketWidgetRow(asset: btc, quote: quote, failed: true, preservedTransientFallback: true)],
      isWatchlist: false,
      selectionUnavailable: false,
      isGalleryPreview: false
    )
    let preservedBody = renderImage(MarketWidgetView(entry: singlePreserved), scheme: .light, size: size)
    precondition(preservedBody != nonPreviewBody,
      "A single widget with a preserved transient fallback renders its price instead of retryState")
    print("PASS: retry state routes taps to widgetURL for single and list widgets")
  }

  @MainActor private static func testLockScreenCachedChange(at now: Date) {
    let asset = MarketWidgetAsset.defaults[0]
    let size = CGSize(width: 168, height: 70)
    func renderQuote(change: String, age: TimeInterval, failed: Bool) -> Data {
      let quote = MarketWidgetQuote(asset: asset, price: "59923.49", change24h: change,
        fetchedAt: now.addingTimeInterval(-age))
      let row = MarketWidgetRow(asset: asset, quote: quote, failed: failed)
      let entry = MarketWidgetEntry(date: now, configuration: .initial, rows: [row],
        isWatchlist: false, selectionUnavailable: false, isGalleryPreview: true)
      return renderImage(MarketLockScreenView(entry: entry, style: .price), scheme: .dark, size: size)
    }
    for (age, failed) in [(900.0, false), (0.0, true)] {
      let cached = renderQuote(change: "2.5", age: age, failed: failed)
      let otherChange = renderQuote(change: "-9.25", age: age, failed: failed)
      let older = renderQuote(change: "2.5", age: age + 3600, failed: failed)
      precondition(cached != otherChange, "The cached lock screen quote must show its daily change")
      precondition(cached == older, "The cached lock screen quote must hide its timestamp")
    }
    print("PASS: expired and failed lock screen quotes keep the daily change without a timestamp")
  }

  @MainActor private static func testQuoteAnnouncements(at now: Date) {
    let asset = MarketWidgetAsset.defaults[0]
    for (identifier, separator) in [("en-US", "."), ("de-DE", ",")] {
      let configuration = MarketWidgetConfiguration(schemaVersion: 1, assets: [], greenUp: true, locale: identifier)
      let cases: [(String?, String)] = [("2.5", "+2\(separator)50%"), ("-2.5", "-2\(separator)50%"),
        ("0", "+0\(separator)00%"), (nil, "—"), ("NaN", "—")]
      for (value, expected) in cases {
        for (age, failed) in [(0.0, false), (1800.0, false), (0.0, true)] {
          let date = now.addingTimeInterval(-age)
          let quote = MarketWidgetQuote(asset: asset, price: "123.45", change24h: value, fetchedAt: date)
          let row = MarketWidgetRow(asset: asset, quote: quote, failed: failed)
          let entry = MarketWidgetEntry(date: now, configuration: configuration, rows: [row],
            isWatchlist: true, selectionUnavailable: false)
          let label = MarketWidgetView(entry: entry).quoteStatusAccessibilityLabel(row, date: date)
          precondition(label.components(separatedBy: expected).count == 2,
            "The \(identifier) quote announcement must contain \(expected) exactly once: \(label)")
        }
      }
    }
    print("PASS: localized quote announcements preserve percentage units, signs and unavailable values")
  }

  private static func rowImage(_ data: Data, index: Int, size: CGSize) -> Data {
    guard let image = UIImage(data: data)?.cgImage else { preconditionFailure("Unable to decode list image") }
    let scale = CGFloat(image.width) / size.width
    let rowHeight = (size.height - 38) / 3
    let rect = CGRect(x: 0, y: (30 + CGFloat(index) * rowHeight) * scale,
      width: size.width * scale, height: rowHeight * scale).integral
    guard let cropped = image.cropping(to: rect), let pixels = cropped.dataProvider?.data else {
      preconditionFailure("Unable to crop cached row \(index)")
    }
    return pixels as Data
  }

  @MainActor private static func render(change: String, age: TimeInterval, failed: Bool,
                                        at now: Date, scheme: ColorScheme, size: CGSize, changedRow: Int? = nil,
                                        isWatchlist: Bool = true, price: String = "123.45", recoveredRow: Int? = nil,
                                        tradeAge: TimeInterval? = nil) -> Data {
    let rows = MarketWidgetAsset.defaults.prefix(isWatchlist ? 3 : 1).enumerated().map { index, asset in
      let selected = changedRow == nil || changedRow == index
      var quote = MarketWidgetQuote(asset: asset, price: price,
        change24h: selected ? change : "2.5", fetchedAt: now.addingTimeInterval(-(selected ? age : 1800)))
      quote.priceUpdatedAt = tradeAge.map { now.addingTimeInterval(-$0) }
      return MarketWidgetRow(asset: asset, quote: quote, failed: failed && recoveredRow != index)
    }
    let entry = MarketWidgetEntry(date: now, configuration: .initial, rows: rows,
      isWatchlist: isWatchlist, selectionUnavailable: false, isGalleryPreview: true)
    return renderImage(MarketWidgetView(entry: entry), scheme: scheme, size: size)
  }

  @MainActor private static func renderImage(_ view: some View, scheme: ColorScheme, size: CGSize) -> Data {
    let renderer = ImageRenderer(content: view
      .frame(width: size.width, height: size.height).environment(\.colorScheme, scheme))
    renderer.scale = 3
    guard let image = renderer.uiImage, let data = image.pngData() else {
      preconditionFailure("Unable to render the market widget")
    }
    return data
  }
}
