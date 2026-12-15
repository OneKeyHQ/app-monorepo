import AVFoundation
import CoreVideo

/// Turns the live chart into video frames, which is all the system's picture in
/// picture can show. Drawing on the CPU keeps working in the background, where
/// the app may not use the GPU.
final class FloatingChartStream {
  /// Trades arrive many times a second; the picture does not need to.
  private static let frameInterval: TimeInterval = 0.5
  private static let scale: CGFloat = 4

  private let queue = DispatchQueue(label: "so.onekey.wallet.floating-chart", qos: .userInitiated)
  private let layer: AVSampleBufferDisplayLayer
  private let renderer = FloatingChartRenderer()
  private lazy var feed = FloatingChartFeed(queue: queue) { [weak self] in self?.scheduleFrame() }
  private lazy var pool = Result { try Self.makePool() }
  private var config: FloatingChartConfig
  private var isPaused = false
  private var isStopped = false
  private var isFrameScheduled = false
  private var lastFrameAt = DispatchTime(uptimeNanoseconds: 0)

  init(layer: AVSampleBufferDisplayLayer, config: FloatingChartConfig) {
    self.layer = layer
    self.config = config
  }

  /// Draws the first frame off the main thread, then calls back on the main
  /// queue, also when the frame could not be made. The system refuses to start
  /// a picture whose layer has yet to show a frame.
  func start(onFirstFrame: @escaping () -> Void) {
    queue.async {
      self.enqueueFrame(isFirst: true)
      DispatchQueue.main.async(execute: onFirstFrame)
      self.feed.start(self.config.instrument)
    }
  }

  func show(_ config: FloatingChartConfig) {
    queue.async {
      guard !self.isStopped else { return }
      let isSameInstrument = self.config.instrument == config.instrument
      self.config = config
      if !isSameInstrument { self.feed.start(config.instrument) }
      self.enqueueFrame()
    }
  }

  func show(_ appearance: FloatingChartAppearance) {
    queue.async {
      guard !self.isStopped, self.config.appearance != appearance else { return }
      self.config = FloatingChartConfig(instrument: self.config.instrument, appearance: appearance)
      self.enqueueFrame()
    }
  }

  /// A paused picture keeps its last frame.
  func setPaused(_ isPaused: Bool) {
    queue.async {
      guard !self.isStopped, self.isPaused != isPaused else { return }
      self.isPaused = isPaused
      if !isPaused { self.enqueueFrame() }
    }
  }

  func stop() {
    queue.async {
      guard !self.isStopped else { return }
      self.isStopped = true
      self.feed.invalidate()
    }
  }

  private func scheduleFrame() {
    guard !isPaused, !isStopped, !isFrameScheduled else { return }
    isFrameScheduled = true
    queue.asyncAfter(deadline: max(.now(), lastFrameAt + Self.frameInterval)) { [weak self] in
      guard let self else { return }
      self.isFrameScheduled = false
      if !self.isPaused, !self.isStopped { self.enqueueFrame() }
    }
  }

  private func enqueueFrame(isFirst: Bool = false) {
    lastFrameAt = .now()
    // A layer the system interrupted, e.g. while the device was locked, takes
    // no frames until it is flushed.
    if layer.status == .failed || layer.requiresFlushToResumeDecoding { layer.flush() }
    do {
      layer.enqueue(try makeFrame())
    } catch {
      // The system then refuses the picture, and its error does not tell why.
      // Only the first: later frames are due twice a second.
      if isFirst { FloatingChartLog.warn("first frame failed: \(error)") }
    }
  }

  private func makeFrame() throws -> CMSampleBuffer {
    let pool = try self.pool.get()
    let pixelBuffer = try Self.make("pixel buffer") { CVPixelBufferPoolCreatePixelBuffer(nil, pool, &$0) }
    draw(into: pixelBuffer)
    let description = try Self.make("format description") {
      CMVideoFormatDescriptionCreateForImageBuffer(
        allocator: nil, imageBuffer: pixelBuffer, formatDescriptionOut: &$0)
    }
    var timing = CMSampleTimingInfo(
      duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
    let frame = try Self.make("sample buffer") {
      CMSampleBufferCreateReadyWithImageBuffer(
        allocator: nil, imageBuffer: pixelBuffer, formatDescription: description, sampleTiming: &timing,
        sampleBufferOut: &$0)
    }
    // The chart has no timeline: every frame replaces the one before it.
    if let attachments = CMSampleBufferGetSampleAttachmentsArray(frame, createIfNecessary: true),
       let attachment = (attachments as NSArray).firstObject as? NSMutableDictionary {
      attachment[kCMSampleAttachmentKey_DisplayImmediately as NSString] = true
    }
    return frame
  }

  private func draw(into pixelBuffer: CVPixelBuffer) {
    CVPixelBufferLockBaseAddress(pixelBuffer, [])
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, []) }
    guard let space = CGColorSpace(name: CGColorSpace.sRGB), let context = CGContext(
      data: CVPixelBufferGetBaseAddress(pixelBuffer), width: CVPixelBufferGetWidth(pixelBuffer),
      height: CVPixelBufferGetHeight(pixelBuffer), bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(pixelBuffer), space: space,
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    else { return }
    context.translateBy(x: 0, y: CGFloat(CVPixelBufferGetHeight(pixelBuffer)))
    context.scaleBy(x: Self.scale, y: -Self.scale)
    renderer.draw(
      FloatingChartRenderer.Content(
        instrument: config.instrument, appearance: config.appearance, candles: feed.candles,
        lastTradePrice: feed.lastTradePrice, changePercent: feed.changePercent, isStale: feed.isStale),
      in: context)
  }

  private static func makePool() throws -> CVPixelBufferPool {
    let attributes: [CFString: Any] = [
      kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey: Int(FloatingChartRenderer.size.width * scale),
      kCVPixelBufferHeightKey: Int(FloatingChartRenderer.size.height * scale),
      kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary,
      kCVPixelBufferCGBitmapContextCompatibilityKey: true,
    ]
    return try make("pixel buffer pool") { CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &$0) }
  }

  /// The step of making a frame that failed, and the system's status code.
  private struct FrameError: Error, CustomStringConvertible {
    let step: String
    let status: OSStatus
    var description: String { "\(step) \(status)" }
  }

  private static func make<T>(_ step: String, _ create: (inout T?) -> OSStatus) throws -> T {
    var made: T?
    let status = create(&made)
    guard status == noErr, let made else { throw FrameError(step: step, status: status) }
    return made
  }
}
