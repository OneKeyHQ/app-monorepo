// Renaiss uses the same square studio composition for the front and back of each template.
const renderSize = 2000;
const renderFrames = {
  full: { x: 0, y: 0, width: renderSize, height: renderSize, radius: 0 },
  scan: { x: 36, y: 24, width: 1928, height: 1952, radius: 72 },
  graded: { x: 544, y: 142, width: 922, height: 1610, radius: 54 },
  raw: { x: 500, y: 345, width: 1000, height: 1400, radius: 26 },
};
const renderPath =
  /\/(graded|raw)-cards-renders\/[^/?#]+\/nft_image(?:_back)?(?:_(?:silver|golden|diamond))?\.jpg(?:[?#]|$)/;

export function getCardImageFrame(
  uri: string | null | undefined,
  width: number,
  height: number,
) {
  const sourceRatio = width / height;
  // Portrait slab scans have a narrow dark margin baked into the image.
  const isSlabScan = sourceRatio > 0.48 && sourceRatio < 0.7;
  const template = renderPath.exec(uri ?? '')?.[1];
  let frame = renderFrames.full;
  if (isSlabScan) frame = renderFrames.scan;
  else if (template === 'graded' || template === 'raw')
    frame = renderFrames[template];
  return {
    x: (frame.x * width) / renderSize,
    y: (frame.y * height) / renderSize,
    width: (frame.width * width) / renderSize,
    height: (frame.height * height) / renderSize,
    radius: (frame.radius * width) / renderSize,
  };
}
