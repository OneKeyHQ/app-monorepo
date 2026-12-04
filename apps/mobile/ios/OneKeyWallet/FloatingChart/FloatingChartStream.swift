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
  private lazy var pool = Self.makePool()
  private var config: FloatingChartConfig
  private var isPaused = false
  private var isStopped = false
  private var isFrameScheduled = false
  private var lastFrameAt = DispatchTime(uptimeNanoseconds: 0)

  init(layer: AVSampleBufferDisplayLayer, config: FloatingChartConfig) {
    self.layer = layer
    self.config = config
    // In the layer before the picture is asked for: the system refuses to
    // start a picture whose layer has yet to show a frame.
    queue.sync { self.enqueueFrame() }
    queue.async { self.feed.start(config.instrument) }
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

  private func enqueueFrame() {
    lastFrameAt = .now()
    // A layer the system interrupted, e.g. while the device was locked, takes
    // no frames until it is flushed.
    if layer.status == .failed || layer.requiresFlushToResumeDecoding { layer.flush() }
    guard let frame = makeFrame() else { return }
    layer.enqueue(frame)
  }

  private func makeFrame() -> CMSampleBuffer? {
    guard let pool else { return nil }
    var pixelBuffer: CVPixelBuffer?
    guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixelBuffer) == kCVReturnSuccess, let pixelBuffer else {
      return nil
    }
    draw(into: pixelBuffer)
    var description: CMVideoFormatDescription?
    guard CMVideoFormatDescriptionCreateForImageBuffer(
      allocator: nil, imageBuffer: pixelBuffer, formatDescriptionOut: &description) == noErr, let description
    else { return nil }
    var timing = CMSampleTimingInfo(
      duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
    var frame: CMSampleBuffer?
    guard CMSampleBufferCreateReadyWithImageBuffer(
      allocator: nil, imageBuffer: pixelBuffer, formatDescription: description, sampleTiming: &timing,
      sampleBufferOut: &frame) == noErr, let frame else { return nil }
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

  private static func makePool() -> CVPixelBufferPool? {
    let attributes: [CFString: Any] = [
      kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey: Int(FloatingChartRenderer.size.width * scale),
      kCVPixelBufferHeightKey: Int(FloatingChartRenderer.size.height * scale),
      kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary,
      kCVPixelBufferCGBitmapContextCompatibilityKey: true,
    ]
    var pool: CVPixelBufferPool?
    CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &pool)
    return pool
  }
}
