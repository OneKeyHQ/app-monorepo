import Foundation

/// The live candles and 24h change of one instrument, straight from the
/// exchange. The app's JavaScript runtimes stop their timers in the background,
/// so the window cannot depend on them.
///
/// Everything runs on `queue`.
final class FloatingChartFeed: NSObject {
  private static let infoURL = URL(string: "https://api.hyperliquid.xyz/info")!
  private static let socketURL = URL(string: "wss://api.hyperliquid.xyz/ws")!
  private static let checkInterval: TimeInterval = 5
  private static let pingInterval: TimeInterval = 10
  /// The socket answers every ping, so silence means it is gone.
  private static let silenceLimit: TimeInterval = 20
  private static let retryLimit: TimeInterval = 30

  private let queue: DispatchQueue
  private let onChange: () -> Void
  private lazy var session: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 30
    configuration.httpShouldSetCookies = false
    configuration.urlCache = nil
    let operationQueue = OperationQueue()
    operationQueue.underlyingQueue = queue
    operationQueue.maxConcurrentOperationCount = 1
    return URLSession(configuration: configuration, delegate: nil, delegateQueue: operationQueue)
  }()

  private var instrument: FloatingChartInstrument?
  private var series: FloatingChartSeries?
  private var previousDayPrice: Double?
  private var markPrice: Double?
  private var socket: URLSessionWebSocketTask?
  private var timer: DispatchSourceTimer?
  /// Callbacks of a socket or a history request that was replaced are ignored.
  private var socketGeneration = 0
  private var historyGeneration = 0
  private var startedAt = Date.distantPast
  private var lastMessageAt = Date.distantPast
  private var lastPingAt = Date.distantPast
  private var connectAt = Date.distantPast
  private var connectAttempts = 0
  private var historyAttempts = 0

  init(queue: DispatchQueue, onChange: @escaping () -> Void) {
    self.queue = queue
    self.onChange = onChange
  }

  var candles: [FloatingChartCandle] { series?.candles ?? [] }

  /// Against the mark price, as in the header of the app's chart page.
  var changePercent: Double? {
    guard let markPrice, let previousDayPrice, previousDayPrice > 0 else { return nil }
    return (markPrice - previousDayPrice) / previousDayPrice * 100
  }

  /// The latest trade's price as the exchange sent it, for a market with no
  /// trade in the candles' time. The app's price header shows it too.
  private(set) var lastTradePrice: String?

  /// The prices may have moved on since: nothing has arrived for a while.
  var isStale: Bool { Date().timeIntervalSince(max(lastMessageAt, startedAt)) > Self.silenceLimit }

  func start(_ instrument: FloatingChartInstrument) {
    stop()
    self.instrument = instrument
    series = FloatingChartSeries(interval: instrument.interval, historyBoundary: instrument.historyBoundary)
    startedAt = Date()
    connect()
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + Self.checkInterval, repeating: Self.checkInterval)
    timer.setEventHandler { [weak self] in self?.check() }
    timer.resume()
    self.timer = timer
  }

  func stop() {
    historyGeneration += 1
    timer?.cancel()
    timer = nil
    closeSocket()
    instrument = nil
    series = nil
    previousDayPrice = nil
    markPrice = nil
    lastTradePrice = nil
    lastMessageAt = .distantPast
    connectAttempts = 0
    historyAttempts = 0
  }

  func invalidate() {
    stop()
    session.invalidateAndCancel()
  }

  private func closeSocket() {
    socketGeneration += 1
    socket?.cancel(with: .goingAway, reason: nil)
    socket = nil
  }

  // MARK: - Live updates

  private func connect() {
    guard let instrument else { return }
    closeSocket()
    connectAttempts += 1
    connectAt = Date()
    let current = socketGeneration
    let socket = session.webSocketTask(with: Self.socketURL)
    self.socket = socket
    socket.resume()
    for subscription in [
      ["type": "candle", "coin": instrument.coin, "interval": instrument.interval.source],
      ["type": "activeAssetCtx", "coin": instrument.coin],
    ] {
      send(["method": "subscribe", "subscription": subscription])
    }
    lastPingAt = Date()
    receive(socket, current)
    // After every connection: the updates it missed are only in the history.
    historyGeneration += 1
    historyAttempts = 0
    fetchHistory(historyGeneration)
  }

  private func send(_ message: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: message),
          let text = String(data: data, encoding: .utf8) else { return }
    // A failed send shows up as a failed receive.
    socket?.send(.string(text)) { _ in }
  }

  private func receive(_ socket: URLSessionWebSocketTask, _ current: Int) {
    socket.receive { [weak self] result in
      guard let self, current == self.socketGeneration else { return }
      switch result {
      case .success(let message):
        self.lastMessageAt = Date()
        self.connectAttempts = 0
        if case .string(let text) = message { self.handle(Data(text.utf8)) }
        self.receive(socket, current)
      case .failure:
        // The check reconnects, at a pace that backs off.
        self.closeSocket()
      }
    }
  }

  private struct Envelope: Decodable {
    let channel: String
  }

  private struct CandleMessage: Decodable {
    struct Identity: Decodable {
      let s: String
      let i: String
    }

    let candle: FloatingChartCandle
    let identity: Identity

    private enum Keys: String, CodingKey { case data }

    init(from decoder: Decoder) throws {
      let container = try decoder.container(keyedBy: Keys.self)
      candle = try container.decode(FloatingChartCandle.self, forKey: .data)
      identity = try container.decode(Identity.self, forKey: .data)
    }
  }

  private struct ContextMessage: Decodable {
    struct Payload: Decodable {
      struct Context: Decodable {
        let prevDayPx: String?
        let markPx: String?
      }

      let coin: String
      let ctx: Context
    }

    let data: Payload
  }

  private func handle(_ data: Data) {
    let decoder = JSONDecoder()
    guard let instrument, let envelope = try? decoder.decode(Envelope.self, from: data) else { return }
    switch envelope.channel {
    case "candle":
      guard let message = try? decoder.decode(CandleMessage.self, from: data),
            message.identity.s == instrument.coin,
            message.identity.i == instrument.interval.source else { return }
      series?.apply(message.candle)
      onChange()
    case "activeAssetCtx", "activeSpotAssetCtx":
      guard let message = try? decoder.decode(ContextMessage.self, from: data),
            message.data.coin == instrument.coin else { return }
      previousDayPrice = message.data.ctx.prevDayPx.flatMap(Double.init) ?? previousDayPrice
      markPrice = message.data.ctx.markPx.flatMap(Double.init) ?? markPrice
      onChange()
    default:
      break
    }
  }

  private func check() {
    let now = Date()
    let wasSilent = isStale
    if socket != nil, now.timeIntervalSince(lastPingAt) >= Self.pingInterval {
      lastPingAt = now
      send(["method": "ping"])
    }
    // A new connection gets as long as an old one may stay silent.
    let silent = now.timeIntervalSince(max(lastMessageAt, connectAt)) > Self.silenceLimit
    if socket == nil || silent {
      let delay = min(pow(2, Double(min(connectAttempts, 5))), Self.retryLimit)
      if now.timeIntervalSince(connectAt) >= delay { connect() }
    }
    // Shows that the price stopped being live, with no update to do so.
    if wasSilent { onChange() }
  }

  // MARK: - History

  private func fetchHistory(_ current: Int) {
    guard let instrument, let series, current == historyGeneration else { return }
    let now = Date().timeIntervalSince1970 * 1000
    let span = Double(series.sourceLimit * instrument.interval.sourceSeconds) * 1000
    var request = URLRequest(url: Self.infoURL)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: [
      "type": "candleSnapshot",
      "req": [
        "coin": instrument.coin,
        "interval": instrument.interval.source,
        "startTime": Int64(now - span),
        "endTime": Int64(now),
      ],
    ] as [String: Any])
    session.dataTask(with: request) { [weak self] data, response, _ in
      guard let self, current == self.historyGeneration else { return }
      guard (response as? HTTPURLResponse)?.statusCode == 200, let data,
            let candles = try? JSONDecoder().decode([FloatingChartCandle].self, from: data) else {
        self.historyAttempts += 1
        let delay = min(pow(2, Double(min(self.historyAttempts, 5))), Self.retryLimit)
        self.queue.asyncAfter(deadline: .now() + delay) { [weak self] in self?.fetchHistory(current) }
        return
      }
      self.historyAttempts = 0
      self.series?.merge(candles)
      self.onChange()
      if self.series?.candles.isEmpty == true { self.fetchLatestTrade(current) }
    }.resume()
  }

  private func fetchLatestTrade(_ current: Int) {
    guard let instrument, current == historyGeneration else { return }
    var request = URLRequest(url: Self.infoURL)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: ["type": "recentTrades", "coin": instrument.coin])
    session.dataTask(with: request) { [weak self] data, response, _ in
      // Without it, the next trade arrives as a candle.
      guard let self, current == self.historyGeneration, (response as? HTTPURLResponse)?.statusCode == 200,
            let data, let price = FloatingChartTrades.latestPrice(data, coin: instrument.coin) else { return }
      self.lastTradePrice = price
      self.onChange()
    }.resume()
  }
}
