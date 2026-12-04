import CoreGraphics
import CoreText
import Foundation

/// Draws the floating chart into any Core Graphics context, in points of a
/// window `size` with its origin at the top left.
final class FloatingChartRenderer {
  static let size = CGSize(width: 170, height: 260)

  struct Content {
    let instrument: FloatingChartInstrument
    let appearance: FloatingChartAppearance
    let candles: [FloatingChartCandle]
    /// For when no candle has the latest price.
    var lastTradePrice: String?
    let changePercent: Double?
    let isStale: Bool
  }

  private enum Layout {
    static let padding: CGFloat = 12
    static let logoTop: CGFloat = 12
    static let logoSize: CGFloat = 14
    static let brandBaseline: CGFloat = 23.5
    static let titleBaseline: CGFloat = 46
    static let badgeTop: CGFloat = 34.5
    static let badgeHeight: CGFloat = 15
    static let priceBaseline: CGFloat = 71
    static let changeBaseline: CGFloat = 89
    static let chartTop: CGFloat = 102
    static let chartBottom: CGFloat = 238
    static let timeBaseline: CGFloat = 251
    /// Room for the labels of the highest and the lowest price.
    static let extremumPadding: CGFloat = 13
    static let candleStep: CGFloat = 4
    static let candleBody: CGFloat = 3
    /// Between the last candle and the edge, as on the app's chart.
    static let rightPadding: CGFloat = 20
    static let timeLabelGap: CGFloat = 48
  }

  private let timeZone: TimeZone
  private var fonts: [String: CTFont] = [:]
  private var format: (locale: String, value: FloatingChartFormat)?

  init(timeZone: TimeZone = .current) {
    self.timeZone = timeZone
  }

  func draw(_ content: Content, in context: CGContext) {
    let colors = content.appearance.colors
    context.setFillColor(colors.background.cgColor)
    context.fill(CGRect(origin: .zero, size: Self.size))
    drawBrand(content, context)
    drawTitle(content, context)
    drawQuote(content, context)
    context.setFillColor(colors.border.cgColor)
    context.fill(CGRect(x: 0, y: Layout.chartBottom, width: Self.size.width, height: 0.5))
    let plotWidth = Self.size.width - Layout.rightPadding
    let candles = Array(content.candles.suffix(Int((plotWidth - 2) / Layout.candleStep)))
    let x = { (index: Int) in
      plotWidth - CGFloat(candles.count - 1 - index) * Layout.candleStep - Layout.candleBody / 2
    }
    drawTimes(candles, content, x, context)
    drawCandles(candles, content, x, context)
  }

  // MARK: - Header

  private func drawBrand(_ content: Content, _ context: CGContext) {
    context.saveGState()
    context.translateBy(x: Layout.padding, y: Layout.logoTop)
    context.scaleBy(x: Layout.logoSize / 24, y: Layout.logoSize / 24)
    Self.drawLogo(context)
    context.restoreGState()
    let line = text("OneKey", font(content.appearance.fonts.semibold, 12), content.appearance.colors.text)
    draw(line, x: Layout.padding + Layout.logoSize + 5, baseline: Layout.brandBaseline, context)
  }

  private func drawTitle(_ content: Content, _ context: CGContext) {
    let appearance = content.appearance
    let badge = text(content.instrument.badge, font(appearance.fonts.regular, 10), appearance.colors.textSubdued)
    let badgeWidth = width(badge) + 8
    let interval = text(
      "· " + content.instrument.interval.label, font(appearance.fonts.medium, 12), appearance.colors.text)
    let space = Self.size.width - 2 * Layout.padding - badgeWidth - width(interval) - 8
    let title = fitted(
      content.instrument.title, appearance.fonts.semibold, size: 13, minimum: 9, width: space,
      appearance.colors.text)
    var x = Layout.padding
    draw(title, x: x, baseline: Layout.titleBaseline, context)
    x += min(width(title), space) + 4
    context.setFillColor(appearance.colors.badgeBackground.cgColor)
    context.addPath(CGPath(
      roundedRect: CGRect(x: x, y: Layout.badgeTop, width: badgeWidth, height: Layout.badgeHeight),
      cornerWidth: 3, cornerHeight: 3, transform: nil))
    context.fillPath()
    draw(badge, x: x + 4, baseline: Layout.badgeTop + 11, context)
    x += badgeWidth + 4
    draw(interval, x: x, baseline: Layout.titleBaseline, context)
  }

  private func drawQuote(_ content: Content, _ context: CGContext) {
    let appearance = content.appearance
    let format = formatter(appearance.locale)
    let space = Self.size.width - 2 * Layout.padding
    let price = fitted(
      (content.candles.last?.closeText ?? content.lastTradePrice).map { format.price($0) } ?? "--",
      appearance.fonts.semibold,
      size: 22, minimum: 12, width: space,
      content.isStale ? appearance.colors.textSubdued : appearance.colors.text)
    draw(price, x: Layout.padding, baseline: Layout.priceBaseline, context)

    var x = Layout.padding
    if let change = content.changePercent {
      var color = change < 0 ? appearance.colors.negative : appearance.colors.positive
      if content.isStale { color = appearance.colors.textSubdued }
      let line = text(format.percent(change) + " ", font(appearance.fonts.medium, 11), color)
      draw(line, x: x, baseline: Layout.changeBaseline, context)
      x += width(line)
    }
    let label = (x > Layout.padding ? "· " : "") + appearance.labels.price
    let line = fitted(
      label, appearance.fonts.regular, size: 11, minimum: 8,
      width: Self.size.width - Layout.padding - x, appearance.colors.textSubdued)
    draw(line, x: x, baseline: Layout.changeBaseline, context)
  }

  // MARK: - Chart

  private func drawCandles(_ candles: [FloatingChartCandle], _ content: Content, _ x: (Int) -> CGFloat,
                           _ context: CGContext) {
    let appearance = content.appearance
    let colors = appearance.colors
    guard let last = candles.last,
          let high = candles.map(\.high).max(), let low = candles.map(\.low).min() else { return }
    let top = Layout.chartTop + Layout.extremumPadding
    let bottom = Layout.chartBottom - Layout.extremumPadding
    // A market that has not moved is drawn in the middle.
    let range = high > low ? high - low : max(abs(high), 1) * 0.001
    let middle = (high + low) / 2
    func y(_ price: Double) -> CGFloat {
      (top + bottom) / 2 - CGFloat((price - middle) / range) * (bottom - top)
    }

    context.saveGState()
    if content.isStale {
      // As one picture, so overlapping bodies and wicks do not show through.
      context.setAlpha(0.5)
      context.beginTransparencyLayer(auxiliaryInfo: nil)
    }
    defer {
      if content.isStale { context.endTransparencyLayer() }
      context.restoreGState()
    }

    let lineY = pixelAligned(y(last.close))
    context.setStrokeColor((last.close < last.open ? colors.priceLineDown : colors.priceLineUp).cgColor)
    context.setLineWidth(0.75)
    context.setLineDash(phase: 0, lengths: [3, 3])
    context.move(to: CGPoint(x: 0, y: lineY))
    context.addLine(to: CGPoint(x: Self.size.width, y: lineY))
    context.strokePath()
    context.setLineDash(phase: 0, lengths: [])

    for (index, candle) in candles.enumerated() {
      let isDown = candle.close < candle.open
      let center = x(index)
      context.setFillColor((isDown ? colors.wickDown : colors.wickUp).cgColor)
      context.fill(CGRect(
        x: center - 0.4, y: y(candle.high), width: 0.8, height: max(y(candle.low) - y(candle.high), 0.8)))
      let bodyTop = y(max(candle.open, candle.close))
      context.setFillColor((isDown ? colors.candleDown : colors.candleUp).cgColor)
      context.fill(CGRect(
        x: center - Layout.candleBody / 2, y: bodyTop, width: Layout.candleBody,
        height: max(y(min(candle.open, candle.close)) - bodyTop, 0.8)))
    }

    let decimals = candles.map { FloatingChartFormat.decimals($0.closeText) }.max() ?? 0
    let format = formatter(appearance.locale)
    if let index = candles.firstIndex(where: { $0.high == high }) {
      drawExtremum(format.level(high, decimals: decimals), at: CGPoint(x: x(index), y: y(high)), above: true,
                   appearance, context)
    }
    if high > low, let index = candles.firstIndex(where: { $0.low == low }) {
      drawExtremum(format.level(low, decimals: decimals), at: CGPoint(x: x(index), y: y(low)), above: false,
                   appearance, context)
    }
  }

  /// A short line to the candle and the price beside it, on the side with room.
  private func drawExtremum(_ label: String, at point: CGPoint, above: Bool,
                            _ appearance: FloatingChartAppearance, _ context: CGContext) {
    let line = text(label, font(appearance.fonts.regular, 10), appearance.colors.text)
    let labelWidth = width(line)
    let length: CGFloat = 8
    let gap: CGFloat = 3
    let isRight = point.x < Self.size.width / 2
    let lineY = pixelAligned(point.y + (above ? -2 : 2))
    let end = point.x + (isRight ? length : -length)
    context.setStrokeColor(appearance.colors.text.cgColor)
    context.setLineWidth(0.75)
    context.move(to: CGPoint(x: point.x, y: lineY))
    context.addLine(to: CGPoint(x: end, y: lineY))
    context.strokePath()
    let labelX = isRight ? end + gap : end - gap - labelWidth
    draw(line, x: max(2, min(labelX, Self.size.width - labelWidth - 2)), baseline: lineY + 3.5, context)
  }

  private func drawTimes(_ candles: [FloatingChartCandle], _ content: Content, _ x: (Int) -> CGFloat,
                         _ context: CGContext) {
    let appearance = content.appearance
    let interval = content.instrument.interval
    let seconds: Int
    switch interval.calendar {
    case nil: seconds = interval.sourceSeconds
    case .week: seconds = 7 * 86_400
    case .month: seconds = 30 * 86_400
    }
    let ticks = FloatingChartTimeAxis.ticks(
      times: candles.map(\.time), intervalSeconds: seconds,
      minimumGap: Int((Layout.timeLabelGap / Layout.candleStep).rounded(.up)), timeZone: timeZone)
    var free: CGFloat = 2
    for tick in ticks {
      let line = text(tick.label, font(appearance.fonts.regular, 10), appearance.colors.textSubdued)
      let labelWidth = width(line)
      let left = x(tick.index) - labelWidth / 2
      guard left >= free, left + labelWidth <= Self.size.width - 2 else { continue }
      draw(line, x: left, baseline: Layout.timeBaseline, context)
      free = left + labelWidth + 8
    }
  }

  // MARK: - Text

  private func formatter(_ locale: String) -> FloatingChartFormat {
    if let format, format.locale == locale { return format.value }
    let value = FloatingChartFormat(locale: locale)
    format = (locale, value)
    return value
  }

  private func font(_ name: String, _ size: CGFloat) -> CTFont {
    let key = "\(name):\(size)"
    if let font = fonts[key] { return font }
    var font = CTFontCreateWithName(name as CFString, size, nil)
    // Core Text substitutes a face it does not know, which need not match the
    // system's.
    if CTFontCopyPostScriptName(font) as String != name {
      let type: CTFontUIFontType = name.lowercased().hasSuffix("regular") ? .system : .emphasizedSystem
      font = CTFontCreateUIFontForLanguage(type, size, nil) ?? font
    }
    fonts[key] = font
    return font
  }

  private func text(_ value: String, _ font: CTFont, _ color: FloatingChartColor) -> CTLine {
    let attributes = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: color.cgColor] as [CFString: Any]
    let string = CFAttributedStringCreate(nil, value as CFString, attributes as CFDictionary)
    return CTLineCreateWithAttributedString(string ?? CFAttributedStringCreate(nil, "" as CFString, nil)!)
  }

  /// Shrinks the text to the width, and cuts it short only past `minimum`.
  private func fitted(_ value: String, _ name: String, size: CGFloat, minimum: CGFloat, width available: CGFloat,
                      _ color: FloatingChartColor) -> CTLine {
    let line = text(value, font(name, size), color)
    let natural = width(line)
    guard natural > available, natural > 0 else { return line }
    let fittedSize = max(minimum, (size * available / natural * 2).rounded(.down) / 2)
    let fittedFont = font(name, fittedSize)
    let smaller = text(value, fittedFont, color)
    guard width(smaller) > available else { return smaller }
    return CTLineCreateTruncatedLine(smaller, Double(available), .end, text("…", fittedFont, color)) ?? smaller
  }

  private func width(_ line: CTLine) -> CGFloat {
    CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
  }

  private func draw(_ line: CTLine, x: CGFloat, baseline: CGFloat, _ context: CGContext) {
    // Core Text draws upwards; the context runs downwards.
    context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
    context.textPosition = CGPoint(x: x, y: baseline)
    CTLineDraw(line, context)
  }

  private func pixelAligned(_ value: CGFloat) -> CGFloat {
    (value * 4).rounded() / 4
  }

  // MARK: - Logo

  /// The OneKey mark in a 24 by 24 box.
  private static func drawLogo(_ context: CGContext) {
    let shape = CGMutablePath()
    shape.move(to: CGPoint(x: 23, y: 12))
    shape.addCurve(to: CGPoint(x: 12, y: 23), control1: CGPoint(x: 23, y: 19.5939), control2: CGPoint(x: 19.5939, y: 23))
    shape.addCurve(to: CGPoint(x: 1, y: 12), control1: CGPoint(x: 4.40608, y: 23), control2: CGPoint(x: 1, y: 19.5939))
    shape.addCurve(to: CGPoint(x: 12, y: 1), control1: CGPoint(x: 1, y: 4.40608), control2: CGPoint(x: 4.40608, y: 1))
    shape.addCurve(to: CGPoint(x: 23, y: 12), control1: CGPoint(x: 19.5939, y: 1), control2: CGPoint(x: 23, y: 4.40608))
    shape.closeSubpath()
    context.setFillColor(CGColor(srgbRed: 0x44 / 255, green: 0xd6 / 255, blue: 0x2c / 255, alpha: 1))
    context.addPath(shape)
    context.fillPath()

    context.setFillColor(CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1))
    context.addLines(between: [
      CGPoint(x: 12.994, y: 5.66455), CGPoint(x: 9.93387, y: 5.66455), CGPoint(x: 9.39701, y: 7.28792),
      CGPoint(x: 11.0967, y: 7.28792), CGPoint(x: 11.0967, y: 10.7074), CGPoint(x: 12.994, y: 10.7074),
    ])
    context.closePath()
    context.fillPath()
    let center = CGPoint(x: 12.0002, y: 14.8458)
    for radius in [3.48995, 1.5844] as [CGFloat] {
      context.addEllipse(in: CGRect(
        x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius))
    }
    context.fillPath(using: .evenOdd)
  }
}
