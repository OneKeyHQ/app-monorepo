import AppIntents
import SwiftUI
import WidgetKit

@main
struct OneKeyMarketWidgets: WidgetBundle {
  var body: some Widget {
    singleWidget()
    listWidget()
    if #available(iOS 17.0, *) {
      MarketLockScreenWatchlistWidget()
      MarketLockScreenCompactWidget()
      MarketLockScreenPriceWidget()
      MarketLockScreenChartWidget()
    }
  }

  private func singleWidget() -> some Widget {
    if #available(iOS 17.0, *) {
      return WidgetBundleBuilder.buildOptional(WidgetBundleBuilder.buildLimitedAvailability(MarketSingleWidget()))
    } else {
      return WidgetBundleBuilder.buildOptional(WidgetBundleBuilder.buildLimitedAvailability(LegacyMarketSingleWidget()))
    }
  }
  private func listWidget() -> some Widget {
    if #available(iOS 17.0, *) {
      return WidgetBundleBuilder.buildOptional(WidgetBundleBuilder.buildLimitedAvailability(MarketWatchlistWidget()))
    } else {
      return WidgetBundleBuilder.buildOptional(WidgetBundleBuilder.buildLimitedAvailability(LegacyMarketWatchlistWidget()))
    }
  }
}

@available(iOS 17.0, *)
struct MarketLockScreenWatchlistWidget: Widget {
  let kind = "OneKeyMarketLockScreenWatchlist"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: MarketLockScreenListIntent.self, provider: MarketLockScreenListProvider()) {
      MarketLockScreenView(entry: $0, style: .watchlist)
    }
    .configurationDisplayName("market_widget_lock_watchlist__title")
    .description("market_widget_lock_setup__desc")
    .supportedFamilies([.accessoryRectangular])
    .contentMarginsDisabled()
  }
}

@available(iOS 17.0, *)
struct MarketLockScreenCompactWidget: Widget {
  let kind = "OneKeyMarketLockScreenCompact"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: MarketLockScreenSpotIntent.self,
                           provider: MarketLockScreenSpotProvider(includingChart: false)) {
      MarketLockScreenView(entry: $0, style: .compact)
    }
    .configurationDisplayName("market_widget_lock_spot__title")
    .description("market_widget_lock_setup__desc")
    .supportedFamilies([.accessoryCircular])
    .contentMarginsDisabled()
  }
}

@available(iOS 17.0, *)
struct MarketLockScreenPriceWidget: Widget {
  let kind = "OneKeyMarketLockScreenPrice"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: MarketLockScreenSpotIntent.self,
                           provider: MarketLockScreenSpotProvider(includingChart: false)) {
      MarketLockScreenView(entry: $0, style: .price)
    }
    .configurationDisplayName("market_widget_lock_spot__title")
    .description("market_widget_lock_setup__desc")
    .supportedFamilies([.accessoryRectangular])
    .contentMarginsDisabled()
  }
}

@available(iOS 17.0, *)
struct MarketLockScreenChartWidget: Widget {
  let kind = "OneKeyMarketLockScreenChart"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: MarketLockScreenSpotIntent.self,
                           provider: MarketLockScreenSpotProvider(includingChart: true)) {
      MarketLockScreenView(entry: $0, style: .chart)
    }
    .configurationDisplayName("market_widget_lock_spot__title")
    .description("market_widget_lock_setup__desc")
    .supportedFamilies([.accessoryRectangular])
    .contentMarginsDisabled()
  }
}

@available(iOS 17.0, *)
struct MarketHomeWidgetProvider: AppIntentTimelineProvider {
  let isWatchlist: Bool
  func placeholder(in context: Context) -> MarketWidgetEntry { .preview(isWatchlist: isWatchlist) }
  private func boundID(_ configuration: MarketWidgetInstanceIntent, preview: Bool) -> UUID? {
    guard !preview, let id = configuration.instanceID else { return nil }
    let binding = MarketWidgetInstanceBinding(id: id, kind: isWatchlist ? .list : .single)
    do {
      try MarketWidgetStore().bindInstance(binding)
      return id
    } catch {
      MarketWidgetDiagnostics.event("instance.bind_failed", error: error)
      return nil
    }
  }
  func snapshot(for configuration: MarketWidgetInstanceIntent, in context: Context) async -> MarketWidgetEntry {
    if context.isPreview { return .preview(isWatchlist: isWatchlist) }
    return await .loadedSnapshot(isWatchlist: isWatchlist, instanceID: boundID(configuration, preview: false))
  }
  func timeline(for configuration: MarketWidgetInstanceIntent, in context: Context) async -> Timeline<MarketWidgetEntry> {
    await MarketWidgetEntry.timeline(isWatchlist: isWatchlist, instanceID: boundID(configuration, preview: context.isPreview))
  }
}

@available(iOS 17.0, *)
struct MarketSingleWidget: Widget {
  let kind = "OneKeyMarketSingle"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: MarketWidgetInstanceIntent.self, provider: MarketHomeWidgetProvider(isWatchlist: false)) {
      MarketWidgetView(entry: $0)
    }
    .configurationDisplayName("market_widget_single__title")
    .description("market_widget_single__desc")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
  }
}

struct LegacyMarketSingleWidget: Widget {
  let kind = "OneKeyMarketSingle"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: MarketWidgetProvider(isWatchlist: false)) {
      MarketWidgetView(entry: $0)
    }
    .configurationDisplayName("market_widget_single__title")
    .description("market_widget_single__desc")
    .supportedFamilies([.systemSmall])
  }
}

@available(iOS 17.0, *)
struct MarketWatchlistWidget: Widget {
  let kind = "OneKeyMarketWatchlist"
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: kind, intent: MarketWidgetInstanceIntent.self, provider: MarketHomeWidgetProvider(isWatchlist: true)) {
      MarketWidgetView(entry: $0)
    }
    .configurationDisplayName("market_widget_list__title")
    .description("market_widget_list__desc")
    .supportedFamilies([.systemMedium])
    .contentMarginsDisabled()
  }
}

struct LegacyMarketWatchlistWidget: Widget {
  let kind = "OneKeyMarketWatchlist"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: MarketWidgetProvider(isWatchlist: true)) {
      MarketWidgetView(entry: $0)
    }
    .configurationDisplayName("market_widget_list__title")
    .description("market_widget_list__desc")
    .supportedFamilies([.systemMedium])
  }
}

struct MarketWidgetView: View {
  let entry: MarketWidgetEntry
  @Environment(\.colorScheme) private var colorScheme
  private var locale: Locale { Locale(identifier: entry.configuration?.locale ?? "en-US") }
  private var timeLocale: Locale { MarketWidgetTimeFormatting.locale(locale) }

  private var foreground: Color { colorScheme == .dark ? Color(red: 0.90, green: 0.91, blue: 0.93) : Color(red: 0.12, green: 0.14, blue: 0.16) }
  private var secondary: Color { colorScheme == .dark ? Color(red: 0.48, green: 0.50, blue: 0.54) : Color(red: 0.48, green: 0.51, blue: 0.55) }
  // Header chrome stays behind the quotes with design-system grays: `textDisabled` for the title,
  // instance number and refresh time and `iconSubdued` for refresh (both neutral9: grayA9 / grayDarkA9);
  // the edit icon is lighter still with `iconDisabled` (neutral8: grayA8 / grayDarkA8).
  private var textDisabled: Color { colorScheme == .dark ? Color.white.opacity(0.391) : Color.black.opacity(0.447) }
  private var iconSubdued: Color { textDisabled }
  private var iconDisabled: Color { colorScheme == .dark ? Color.white.opacity(0.332) : Color.black.opacity(0.267) }
  private var background: LinearGradient {
    LinearGradient(colors: colorScheme == .dark
      ? [Color(red: 0.09, green: 0.105, blue: 0.14), Color(red: 0.135, green: 0.145, blue: 0.175), Color(red: 0.12, green: 0.14, blue: 0.16)]
      : [Color.white, Color(red: 0.97, green: 0.98, blue: 0.98)], startPoint: .top, endPoint: .bottom)
  }

  var body: some View {
    content
      .foregroundStyle(foreground)
      .widgetURL(widgetURL)
      .environment(\.locale, locale)
      .modifier(MarketWidgetBackground(background: background))
  }

  @ViewBuilder private var content: some View {
    if entry.isWatchlist {
      VStack(alignment: .leading, spacing: 0) {
        let needsRetry = !entry.rows.isEmpty && entry.rows.allSatisfy { $0.failed || $0.quote == nil }
        listHeader.padding(.top, 2).padding(.bottom, 6)
        if needsRetry { retryState }
        else if entry.rows.isEmpty { emptyState }
        else {
          ForEach(Array(entry.rows.enumerated()), id: \.offset) { index, row in
            if let url = row.asset.detailURL {
              Link(destination: url) { listRow(row) }
            }
            if index < entry.rows.count - 1 {
              // Start under the symbol, clear of the token icon column.
              Rectangle().fill(secondary.opacity(colorScheme == .dark ? 0.06 : 0.14)).frame(height: 0.5)
                .padding(.leading, Self.listIconSize + Self.listIconSpacing)
            }
          }
        }
      }
      .padding(.horizontal, 17)
      .padding(.vertical, 8)
    } else {
      VStack(alignment: .leading, spacing: 0) {
        let row = entry.rows.first
        let needsRetry = row.map { $0.failed || $0.quote == nil } ?? false
        header
        if needsRetry {
          retryState
        } else if let row {
          HStack(alignment: .top, spacing: 0) {
            MarketWidgetTokenIcon(asset: row.quote?.asset ?? row.asset, size: 32, isPreview: entry.isGalleryPreview)
            Spacer(minLength: 0)
            if row.quote?.marketClosed == true {
              Text(localized("market_widget_market_closed__title"))
                .font(.system(size: 11, weight: .medium)).foregroundStyle(secondary)
                .lineLimit(1).minimumScaleFactor(0.8)
            }
          }
          .padding(.top, 17)
          Spacer(minLength: 10)
          VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
              Text(row.quote?.asset.displaySymbol ?? row.asset.displaySymbol)
                .font(.system(size: 14, weight: .medium)).lineLimit(1)
              change(row.quote?.change24h, size: 13, isStock: row.asset.kind == .stock)
                .layoutPriority(1)
            }
            quotePrice(row.quote?.price, size: 28, minimumScaleFactor: 0.5)
              .accessibilityLabel(localized("market_widget_usd_price__desc", arguments: [price(row.quote?.price, currency: false)]))
          }
        } else { emptyState }
      }
      .padding(17)
    }
  }

  /// The latest successful quote fetch across the rows. A stock's own trade time can be hours
  /// old while the market is closed, so the list reports when it last refreshed instead.
  private var lastRefreshDate: Date? {
    guard entry.configuration?.privacyMasked != true else { return nil }
    return entry.rows.compactMap { $0.quote?.fetchedAt }.max()
  }

  static let listIconSize: CGFloat = 28
  static let listIconSpacing: CGFloat = 10

  // Brand, title and edit lead; refresh time and refresh trail, so edit sits away from refresh.
  private var listHeader: some View {
    HStack(spacing: 6) {
      brandLogo(size: 16)
      // Icons keep an 18pt tap frame around a 10pt glyph; the 2pt spacing next to them keeps the
      // visible gap to the neighbouring text at about 6pt, like the other header items.
      HStack(spacing: Self.headerIconSpacing) {
        HStack(spacing: 6) {
          Text(localized("market_widget_list__title"))
            .font(.system(size: 11, weight: .medium)).foregroundStyle(textDisabled)
            .lineLimit(1).minimumScaleFactor(0.65)
            .allowsTightening(true)
          if let number = entry.instanceNumber {
            Text(verbatim: "#\(number)")
              .font(.system(size: 10)).monospacedDigit()
              .foregroundStyle(textDisabled)
          }
        }
        editLink(glyphSize: 10)
      }
      Spacer(minLength: 4)
      HStack(spacing: Self.headerIconSpacing) {
        if let lastRefreshDate {
          MarketWidgetClockText(date: lastRefreshDate, style: .dateTime.month(.defaultDigits).day().hour().minute().locale(timeLocale))
            .font(.system(size: 10)).monospacedDigit()
            .foregroundStyle(textDisabled)
            .lineLimit(1).fixedSize()
        }
        refreshButton
      }
    }
  }

  static let headerIconSpacing: CGFloat = 2

  // Like the list, brand and edit lead and refresh time and refresh trail, so edit sits away from
  // refresh; edit stays available after a failed refresh so a failing coin can be replaced.
  // The time is the last successful fetch, also after a failed refresh. On a narrow card the
  // instance number goes first, then the time shrinks and truncates; both controls always stay whole.
  private var header: some View {
    ViewThatFits(in: .horizontal) {
      headerRow(showsNumber: true)
      headerRow(showsNumber: false)
    }
  }

  private func headerRow(showsNumber: Bool) -> some View {
    HStack(spacing: 6) {
      HStack(spacing: Self.headerIconSpacing) {
        HStack(spacing: 6) {
          brandLogo(size: 16)
          if showsNumber, let number = entry.instanceNumber {
            Text(verbatim: "#\(number)")
              .font(.system(size: 10)).monospacedDigit()
              .foregroundStyle(textDisabled)
              .fixedSize()
          }
        }
        editLink(glyphSize: 10)
      }
      .layoutPriority(1)
      Spacer(minLength: 4)
      HStack(spacing: Self.headerIconSpacing) {
        if let date = lastRefreshDate {
          // The small card drops the date for the timeline day's refreshes so the header fits.
          Group {
            if Calendar.current.isDate(date, inSameDayAs: entry.date) {
              MarketWidgetClockText(date: date, style: .dateTime.hour().minute().locale(timeLocale))
            } else {
              Text(date, format: .dateTime.month(.defaultDigits).day())
            }
          }
          .font(.system(size: 10)).monospacedDigit()
          .foregroundStyle(textDisabled)
          .lineLimit(1).minimumScaleFactor(0.7)
          .modifier(MarketWidgetFitsWhole(enabled: showsNumber))
        }
        refreshButton.layoutPriority(1)
      }
    }
  }

  // The App's SliderHorOutline icon for the edit entry; the frame keeps a fixed tap area around the smaller glyph.
  @ViewBuilder private func editLink(glyphSize: CGFloat) -> some View {
    if #available(iOS 17.0, *), let editorURL = entry.editorURL {
      Link(destination: editorURL) {
        Image("MarketWidgetEdit").renderingMode(.template)
          .resizable().scaledToFit().frame(width: glyphSize, height: glyphSize)
          .frame(width: 18, height: 18)
          .foregroundStyle(iconDisabled)
      }
      .accessibilityLabel(localized("market_widget_edit__title"))
    }
  }

  private func brandLogo(size: CGFloat) -> some View {
    Image(decorative: entry.configuration?.privacyMasked == true ? "MarketWidgetTravelMode" : "MarketWidgetOneKey")
      .resizable().scaledToFit().frame(width: size, height: size)
  }

  private var widgetURL: URL? {
    if entry.rows.count == 1 { return entry.rows.first?.asset.detailURL }
    if #available(iOS 17.0, *), entry.rows.isEmpty { return entry.editorURL }
    return URL(string: "onekey-wallet://market_widget")
  }

  private var emptyTitle: String {
    if entry.profileUnavailable { return "market_widget_configuration_unavailable__msg" }
    if entry.selectionUnavailable { return "market_widget_coin_unavailable__msg" }
    return entry.source == .watchlist ? "market_widget_watchlist_empty__msg" : "wallet.price_unavailable"
  }

  private var emptyMessage: String {
    if entry.profileUnavailable { return "market_widget_check_configuration__msg" }
    if entry.selectionUnavailable { return "market_widget_choose_another_coin__msg" }
    if entry.source == .watchlist { return "market_widget_add_or_edit__msg" }
    return "market_widget_open_retry__msg"
  }

  private var emptyState: some View {
    VStack(alignment: .leading, spacing: 8) {
      Spacer(minLength: 0)
      Text(localized(emptyTitle)).font(.system(size: 14, weight: .semibold))
      Text(localized(emptyMessage)).font(.system(size: 12)).foregroundStyle(secondary)
      Spacer(minLength: 0)
    }.frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder private var refreshButton: some View {
    if #available(iOS 17.0, *), !entry.isGalleryPreview,
       entry.configuration?.privacyMasked != true {
      Button(intent: MarketWidgetRefreshIntent(kind: entry.isWatchlist ? .list : .single, instanceID: entry.profileID)) {
        Image(systemName: "arrow.clockwise")
          .font(.system(size: 10, weight: .medium))
          .frame(width: 18, height: 18)
          .foregroundStyle(iconSubdued)
      }
      .buttonStyle(.borderless)
      .accessibilityLabel(localized("global.refresh"))
    }
  }

  @ViewBuilder private var retryState: some View {
    let content = VStack(spacing: 8) {
      Text(localized("wallet.price_unavailable")).font(.system(size: 14, weight: .semibold))
      Text(localized("market_widget_open_retry__msg")).font(.system(size: 12)).foregroundStyle(secondary)
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    if #available(iOS 17.0, *), !entry.isGalleryPreview,
       entry.configuration?.privacyMasked != true {
      Button(intent: MarketWidgetRefreshIntent(kind: entry.isWatchlist ? .list : .single, instanceID: entry.profileID)) {
        content
      }
      .buttonStyle(.borderless)
      .accessibilityLabel(localized("global.refresh"))
    } else {
      content
    }
  }

  private func listRow(_ row: MarketWidgetRow) -> some View {
    let asset = row.quote?.asset ?? row.asset
    return GeometryReader { geometry in
      HStack(spacing: 0) {
        HStack(spacing: Self.listIconSpacing) {
          MarketWidgetTokenIcon(asset: asset, size: Self.listIconSize, isPreview: entry.isGalleryPreview)
          VStack(alignment: .leading, spacing: 1) {
            Text(asset.displaySymbol).font(.system(size: 14, weight: .medium)).lineLimit(1)
            Text(row.quote?.marketClosed == true ? localized("market_widget_market_closed__title") : asset.name)
              .font(.system(size: 11)).foregroundStyle(secondary).lineLimit(1)
          }
        }
        .frame(width: geometry.size.width * 0.46, alignment: .leading)
        Group {
          if let chart = row.quote?.plotPoints, chart.count >= 2 {
            let color = changeColor(row.quote?.change24h)
            // Matches the App's market list: a line-colored fill fading from 20% to clear.
            ZStack {
              MarketWidgetSparkline(points: chart, closesToBottom: true)
                .fill(LinearGradient(colors: [color.opacity(0.2), color.opacity(0)], startPoint: .top, endPoint: .bottom))
              MarketWidgetSparkline(points: chart)
                .stroke(color, style: StrokeStyle(lineWidth: 1, lineCap: .round, lineJoin: .round))
            }
          } else {
            Text("—").font(.system(size: 12)).foregroundStyle(secondary)
          }
        }
        .frame(width: geometry.size.width * 0.195, height: 24)
        .accessibilityLabel(asset.kind == .stock ? localized("market_widget_stock_chart__desc")
          : localized(row.quote?.plotPoints != nil ? "market_widget_chart__desc" : "market_widget_chart_unavailable__msg"))
        Spacer(minLength: 6)
        VStack(alignment: .trailing, spacing: 0) {
          quotePrice(row.quote?.price, size: 14, minimumScaleFactor: 0.65)
          if row.quote != nil {
            change(row.quote?.change24h, size: 12, isStock: asset.kind == .stock)
              .accessibilityHidden(row.cacheDate(at: entry.date) != nil)
          }
          if row.cacheDate(at: entry.date) != nil || row.quote == nil {
            quoteStatus(row, size: 9)
          }
        }
        .padding(.trailing, 1)
        .frame(maxWidth: .infinity, alignment: .trailing)
      }
      .frame(height: geometry.size.height)
    }
    .frame(maxHeight: .infinity)
    .accessibilityElement(children: .combine)
  }

  @ViewBuilder private func quoteStatus(_ row: MarketWidgetRow, size: CGFloat) -> some View {
    if let date = row.priceDate {
      HStack(spacing: 3) {
        Image(systemName: row.cacheDate(at: entry.date) != nil ? "exclamationmark.circle" : "clock")
        MarketWidgetClockText(date: date, style: .dateTime.month().day().hour().minute().locale(timeLocale))
      }
      .font(.system(size: size)).foregroundStyle(secondary)
      .lineLimit(1).minimumScaleFactor(0.7)
      .accessibilityLabel(quoteStatusAccessibilityLabel(row, date: date))
    } else if row.failed {
      Text(localized("wallet.price_unavailable"))
        .font(.system(size: size)).foregroundStyle(secondary).lineLimit(1).minimumScaleFactor(0.7)
    }
  }

  func quoteStatusAccessibilityLabel(_ row: MarketWidgetRow, date: Date) -> String {
    localized(row.cacheDate(at: entry.date) != nil
      ? "market_widget_quote_cached__desc" : "market_widget_quote__desc",
      arguments: [row.asset.displaySymbol, price(row.quote?.price, currency: false), formattedChange(row.quote?.change24h)])
      + " " + date.formatted(date: .abbreviated, time: .shortened)
  }

  private func localized(_ key: String, arguments: [CVarArg] = []) -> String {
    MarketWidgetLocalization.text(key, locale: locale, arguments: arguments)
  }

  @ViewBuilder private func quotePrice(_ value: String?, size: CGFloat, minimumScaleFactor: CGFloat) -> some View {
    let label = Text(price(value)).font(.system(size: size, weight: .medium))
      .monospacedDigit().lineLimit(1).minimumScaleFactor(minimumScaleFactor)
    if #available(iOS 17.0, *) {
      label.contentTransition(.numericText())
    } else {
      label
    }
  }

  private func price(_ text: String?, currency: Bool = true) -> String {
    MarketWidgetPriceFormatting.price(text, locale: locale, currency: currency)
  }

  private func changeColor(_ text: String?) -> Color {
    guard let value = MarketWidgetQuote.decimal(text) else { return secondary }
    let green = (value >= 0) == (entry.configuration?.greenUp ?? true)
    return green ? Color(red: 0.18, green: 0.74, blue: 0.54) : Color(red: 0.97, green: 0.27, blue: 0.39)
  }

  private func formattedChange(_ text: String?) -> String {
    let number = MarketWidgetQuote.decimal(text)
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.minimumFractionDigits = 2
    formatter.maximumFractionDigits = 2
    return number.flatMap { formatter.string(from: NSDecimalNumber(decimal: $0)) }
      .map { "\((number ?? 0) >= 0 ? "+" : "")\($0)%" } ?? "—"
  }

  @ViewBuilder private func change(_ text: String?, size: CGFloat, isStock: Bool = false) -> some View {
    let label = formattedChange(text)
    let view = Text(label).font(.system(size: size, weight: .medium)).monospacedDigit()
      .foregroundStyle(changeColor(text)).lineLimit(1).minimumScaleFactor(0.75)
      .accessibilityLabel(isStock ? label : localized("market_widget_change__desc", arguments: [label]))
    if #available(iOS 17.0, *) {
      view.contentTransition(.numericText())
    } else {
      view
    }
  }
}

struct MarketWidgetTokenIcon: View {
  let asset: MarketWidgetAsset
  let size: CGFloat
  var isPreview = false
  var body: some View {
    Group {
      if isPreview, let name = asset.previewIconName {
        Image(name).resizable().scaledToFit()
      } else if let data = MarketWidgetStore().icon(for: asset), let image = UIImage(data: data) {
        Image(uiImage: image).resizable().scaledToFit()
      } else {
        Image(systemName: "circle.hexagongrid.fill").resizable().scaledToFit()
          .padding(5).foregroundStyle(.secondary).background(Color.secondary.opacity(0.10))
      }
    }.frame(width: size, height: size).clipShape(Circle()).accessibilityHidden(true)
  }
}

struct MarketWidgetSparkline: Shape {
  let points: [MarketWidgetChartPoint]
  /// Closes the line down to the bottom edge, giving the area under the curve.
  var closesToBottom = false
  func path(in rect: CGRect) -> Path {
    guard points.count >= 2, let minimum = points.map(\.value).min(),
          let maximum = points.map(\.value).max(), let first = points.first, let last = points.last,
          last.timestamp > first.timestamp else { return Path() }
    let range = maximum - minimum
    return Path { path in
      for (index, point) in points.enumerated() {
        let x = (point.timestamp - first.timestamp) / (last.timestamp - first.timestamp) * rect.width
        let y = range > 0 ? (1 - (point.value - minimum) / range) * (rect.height - 2) + 1 : rect.midY
        if index == 0 { path.move(to: CGPoint(x: x, y: y)) }
        else { path.addLine(to: CGPoint(x: x, y: y)) }
      }
      if closesToBottom {
        path.addLine(to: CGPoint(x: rect.width, y: rect.maxY))
        path.addLine(to: CGPoint(x: 0, y: rect.maxY))
        path.closeSubpath()
      }
    }
  }
}

private struct MarketWidgetBackground: ViewModifier {
  let background: LinearGradient
  func body(content: Content) -> some View {
    if #available(iOS 17.0, *) {
      content.containerBackground(for: .widget) { background }
    } else { content.background(background) }
  }
}

enum MarketWidgetPriceFormatting {
  static func price(_ text: String?, locale: Locale, currency: Bool = true) -> String {
    guard let value = MarketWidgetQuote.decimal(text) else { return "—" }
    let formatter = NumberFormatter()
    formatter.locale = locale
    let scientific = value > 0 && value < Decimal(sign: .plus, exponent: -8, significand: 1)
    formatter.numberStyle = scientific ? .scientific : .decimal
    // Mirrors the App's `formatPrice`: two fixed decimals from 1 up; below 1, the leading
    // zero decimals plus four significant digits, rounded half up, trailing zeros dropped.
    // Scientific mantissas keep four significant digits; the leading-zero budget only
    // applies to decimal notation.
    formatter.roundingMode = .halfUp
    formatter.minimumFractionDigits = value >= 1 || value == 0 ? 2 : 0
    formatter.maximumFractionDigits = scientific ? 3
      : value >= 1 || value == 0 ? 2 : MarketWidgetQuote.leadingZeroDecimals(value) + 4
    return formatter.string(from: NSDecimalNumber(decimal: value)).map { currency ? "$\($0)" : $0 } ?? "—"
  }
}

// The first header candidate keeps the time at full size so `ViewThatFits` drops the
// instance number before the time shrinks.
private struct MarketWidgetFitsWhole: ViewModifier {
  let enabled: Bool

  func body(content: Content) -> some View {
    if enabled { content.fixedSize() } else { content }
  }
}
