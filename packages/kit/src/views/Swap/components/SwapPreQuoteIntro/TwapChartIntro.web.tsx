// The TWAP pre-quote card: a made-up price line over time. The order shows
// first as an order card, whose amount bar cuts mark into equal parts. The
// parts drop out of the card to their slots along the bottom, and the card
// goes. Then the time axis and the legend come in, and a cursor runs along
// the line at an even pace. Shortly before the cursor gets to each part's
// moment, the part leaves its slot, which stays behind in a lighter gray,
// and waits on the price line as a gray dot. It turns green when the cursor
// reaches it: it has filled at the price of its moment, and the average of
// the filled parts settles. The chart has no price axis: it shows how the
// order runs, not what price it will get.
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ESpotlightTour } from '@onekeyhq/shared/src/spotlight';
import { getSwapTwapTotalDurationSeconds } from '@onekeyhq/shared/src/utils/swapTwapUtils';

import { formatTwapDuration } from '../../twap/utils/twapDisplayUtils';

import {
  CollapsibleCaption,
  FadeSwapText,
  FeaturesOrSteps,
  INTRO_MIN_HEIGHT,
  IntroHeader,
  ReplayButton,
  StageNotes,
  useCollapseLayout,
  useIntroRuns,
  usePrefersReducedMotion,
  useSettledValue,
  useTwapFeatures,
  useTwapIntroSteps,
} from './introParts.web';
import {
  PanelRect,
  StageCorner,
  blend,
  clamp01,
  easeInOutCubic,
  easeOutCubic,
  fmt,
  progress,
  runFade,
  useStageColors,
  useStageLoop,
  useStageWidth,
  writeAt,
  writeAttr,
  writeOpacity,
  writeStyle,
} from './introStage.web';

import type { ICaption, IStageClock } from './introStage.web';
import type { ITwapPreQuoteIntroProps } from './types';

// More parts than this are drawn as this many; the copy keeps the real count.
const MAX_DEMO_PARTS = 8;

const PAD_X = 20;
const STAGE_H = 176;
const MID_Y = 86;
const AMP = 28;
const AXIS_Y = 132;
const BAR_Y = 140;
const BAR_H = 6;
const BAR_MID = BAR_Y + BAR_H / 2;
const TICK_Y = 158;
// The order: a card above the line the parts will stand on, a title and two
// rows of a label and a value over its amount bar.
const CARD_W = 104;
const CARD_H = 76;
const CARD_R = 10;
const CARD_PAD = 12;
const CARD_TOP = 34;
const CARD_TEXT_TOP = CARD_TOP + CARD_PAD;
const AMOUNT_W = CARD_W - CARD_PAD * 2;
const AMOUNT_H = 10;
const AMOUNT_MID = CARD_TOP + CARD_H - CARD_PAD - AMOUNT_H / 2;
// The title, then two rows of a label on the left and a value on the right,
// from the top of the card's text.
const CARD_LINE_H = 6;
const CARD_LINES = [
  { side: 'left', top: 0, width: 40, strong: true },
  { side: 'left', top: 12, width: 22, strong: false },
  { side: 'right', top: 12, width: 30, strong: false },
  { side: 'left', top: 24, width: 28, strong: false },
  { side: 'right', top: 24, width: 18, strong: false },
] as const;

// The card fades in, then cuts come in one by one across its amount bar, one
// before each part after the first, with a tick above and below. After a
// beat a gap opens at each cut, then the parts drop out together, so none
// passes another on the way to its slot. The card goes as they land.
const CARD_START_MS = 150;
const CARD_IN_MS = 420;
const CUT_START_MS = 620;
const CUT_STAGGER_MS = 70;
const CUT_IN_MS = 200;
const CUT_HOLD_MS = 160;
const CUT_GAP = 3;
const OPEN_MS = 280;
const OPEN_HOLD_MS = 120;
const DROP_MS = 700;
const CARD_OUT_MS = 360;

// Once the parts have settled, the time axis and the legend fade in, then
// the cursor, and the run starts.
const FRAME_DELAY_MS = 120;
const FRAME_IN_MS = 300;
const CURSOR_IN_MS = 200;
const SEG_MS = 760;
// Each part takes this long to fly from its slot up to the price line, then
// waits there this long for the cursor, and turns green over FILL_MS once the
// cursor reaches it. The next part lifts off only after that, so a moment
// just after a fill shows the next part still in its slot: SEG_MS must stay
// above FLIGHT_MS + WAIT_MS + FILL_MS + 20.
const FLIGHT_MS = 420;
const WAIT_MS = 100;
const FILL_MS = 180;
const DOT_R = 5;
// The demo rests this long after the last part, once the cursor has gone and
// the average has settled.
const REST_AFTER_MS = 800;

// A made-up market price, 0 where it starts; up is pricier.
const MARKET = [0, 0.32, -0.12, 0.5, 1, 0.42, -0.38, -0.62, -0.12, 0.22];
// Two parts read MARKET where the second part is the cheaper one, so price
// protection would skip the part filled now. They read the same market from
// its other end, where the second part is the dearer one.
const MARKET_TWO_PARTS = MARKET.toReversed();

// The made-up market for this many parts. From two parts up, the part price
// protection skips comes after the first, and the protection line sits above
// the first part's price.
function demoMarket(count: number) {
  return count === 2 ? MARKET_TWO_PARTS : MARKET;
}

// A smooth curve through evenly spaced values, read at u in [0, 1].
function smoothAt(knots: number[], u: number) {
  const n = knots.length - 1;
  const f = clamp01(u) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const s = f - i;
  const p0 = knots[Math.max(0, i - 1)];
  const p1 = knots[i];
  const p2 = knots[i + 1];
  const p3 = knots[Math.min(n, i + 2)];
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * s +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * s * s +
      (-p0 + 3 * p1 - 3 * p2 + p3) * s * s * s)
  );
}

// A rounded rectangle as one closed, clockwise subpath. The left and right
// ends can round off by different radii.
function roundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  leftRadius: number,
  rightRadius: number = leftRadius,
) {
  const fit = (radius: number) =>
    Number(fmt(Math.max(0, Math.min(radius, width / 2, height / 2))));
  const rl = fit(leftRadius);
  const rr = fit(rightRadius);
  const left = x;
  const right = x + width;
  const top = y;
  const bottom = y + height;
  return [
    `M${fmt(left + rl)} ${fmt(top)}`,
    `H${fmt(right - rr)}`,
    `A${rr} ${rr} 0 0 1 ${fmt(right)} ${fmt(top + rr)}`,
    `V${fmt(bottom - rr)}`,
    `A${rr} ${rr} 0 0 1 ${fmt(right - rr)} ${fmt(bottom)}`,
    `H${fmt(left + rl)}`,
    `A${rl} ${rl} 0 0 1 ${fmt(left)} ${fmt(bottom - rl)}`,
    `V${fmt(top + rl)}`,
    `A${rl} ${rl} 0 0 1 ${fmt(left + rl)} ${fmt(top)}Z`,
  ].join('');
}

function useSvgId() {
  return useId().replace(/[^a-zA-Z0-9_-]/g, '');
}

export function layoutChart(width: number, count: number) {
  const x0 = PAD_X;
  const x1 = width - PAD_X;
  const step = (x1 - x0) / count;
  const market = demoMarket(count);
  const priceY = (x: number) =>
    MID_Y - smoothAt(market, (x - x0) / (x1 - x0)) * AMP;
  const parts = Array.from({ length: count }, (_, i) => {
    const x = x0 + step * (i + 0.5);
    return { x, y: priceY(x) };
  });
  const samples = 64;
  const curve = Array.from({ length: samples + 1 }, (_, i) => {
    const x = x0 + ((x1 - x0) * i) / samples;
    return `${i === 0 ? 'M' : 'L'} ${fmt(x)} ${fmt(priceY(x))}`;
  }).join(' ');
  // The dearest part crosses the protection line, drawn halfway between it
  // and the next dearest.
  const byPrice = parts
    .map((part, index) => ({ index, y: part.y }))
    .toSorted((a, b) => a.y - b.y);
  const skipIndex = byPrice[0].index;
  const thresholdY =
    byPrice.length > 1
      ? (byPrice[0].y + byPrice[1].y) / 2
      : byPrice[0].y + AMP * 0.3;
  const barW = step - Math.min(6, step * 0.12);
  return {
    width,
    x0,
    x1,
    step,
    parts,
    curve,
    priceY,
    skipIndex,
    thresholdY,
    barW,
  };
}

type IChartLayout = ReturnType<typeof layoutChart>;

function chartTimeline(count: number) {
  // The cut before part `index`, from the second part on, comes in.
  const cutStart = (index: number) =>
    CUT_START_MS + (index - 1) * CUT_STAGGER_MS;
  // Then the cuts open, and then the parts drop out to their slots.
  const openStart = cutStart(Math.max(1, count - 1)) + CUT_IN_MS + CUT_HOLD_MS;
  const dropStart = openStart + OPEN_MS + OPEN_HOLD_MS;
  // When a part shows in its slot; its time label comes in then.
  const inSlot = (index: number) => dropStart + DROP_MS * 0.6 + index * 30;
  // When the parts have settled in their slots.
  const split = dropStart + DROP_MS;
  const frameIn = split + FRAME_DELAY_MS;
  const runStart = frameIn + FRAME_IN_MS + CURSOR_IN_MS;
  const hit = (index: number) => runStart + (index + 0.5) * SEG_MS;
  const lift = (index: number) => hit(index) - WAIT_MS - FLIGHT_MS;
  // Just after a part has turned green, before the next one lifts off.
  const afterFill = (index: number) => hit(index) + FILL_MS + 20;
  const done = runStart + count * SEG_MS;
  return {
    cutStart,
    openStart,
    dropStart,
    inSlot,
    split,
    frameIn,
    runStart,
    hit,
    lift,
    afterFill,
    done,
    rest: done + REST_AFTER_MS,
  };
}

type IChartTimeline = ReturnType<typeof chartTimeline>;

interface IChartNodes {
  content: SVGGElement | null;
  axis: SVGLineElement | null;
  legend: HTMLDivElement | null;
  reveal: SVGRectElement | null;
  cursor: SVGGElement | null;
  cursorDot: SVGCircleElement | null;
  average: SVGLineElement | null;
  averageNote: HTMLDivElement | null;
  threshold: SVGLineElement | null;
  thresholdNote: HTMLDivElement | null;
  bracket: SVGPathElement | null;
  bracketNote: HTMLDivElement | null;
  barsFocus: SVGRectElement | null;
  guide: SVGLineElement | null;
  // Each part on its way up from its slot, and then its gray dot on the line.
  partDots: Array<SVGRectElement | null>;
  // The green over each dot once its part has filled.
  partFills: Array<SVGCircleElement | null>;
  pointSkip: Array<SVGCircleElement | null>;
  // Holds barsBase and barsMass, so the order fades in as one shape.
  bars: SVGGElement | null;
  // Every slot, in the lighter gray.
  barsBase: SVGPathElement | null;
  // The amount still in its slots, over them.
  barsMass: SVGPathElement | null;
  barSkip: Array<SVGRectElement | null>;
  ticks: Array<HTMLDivElement | null>;
  skipNote: HTMLDivElement | null;
  // The order card around its amount bar, and the cut across the bar before
  // each part after the first.
  card: SVGGElement | null;
  cuts: Array<SVGGElement | null>;
}

function createChartNodes(): IChartNodes {
  return {
    content: null,
    axis: null,
    legend: null,
    reveal: null,
    cursor: null,
    cursorDot: null,
    average: null,
    averageNote: null,
    threshold: null,
    thresholdNote: null,
    bracket: null,
    bracketNote: null,
    barsFocus: null,
    guide: null,
    partDots: [],
    partFills: [],
    pointSkip: [],
    bars: null,
    barsBase: null,
    barsMass: null,
    barSkip: [],
    ticks: [],
    skipNote: null,
    card: null,
    cuts: [],
  };
}

interface IChartScene {
  nodes: IChartNodes;
  layout: IChartLayout;
  timeline: IChartTimeline;
  count: number;
  hoveredPart: number | undefined;
  reduced: boolean;
}

// With many parts only the first two and the last are labelled.
const tickShownFor = (count: number) => (index: number) =>
  count <= 5 || index === 0 || index === 1 || index === count - 1;

// The order card fades in above the parts' line, and cuts mark its amount
// bar into the parts. A gap opens at each cut, then the parts drop out of
// the card together, each widening and thinning into its slot's bar, and the
// card goes. The parts are one path, so the bar shows no seams: the theme's
// grays are translucent and would darken wherever two shapes overlapped.
function drawOrder(scene: IChartScene, t: number) {
  const { nodes, layout, timeline: tl, count } = scene;
  const { x0, x1, parts } = layout;
  const center = (x0 + x1) / 2;
  const shown = easeInOutCubic(progress(t, CARD_START_MS, CARD_IN_MS));
  const cutW = AMOUNT_W / count;
  const amountLeft = center - AMOUNT_W / 2;
  const opened = easeOutCubic(progress(t, tl.openStart, OPEN_MS));
  const dropped = progress(t, tl.dropStart, DROP_MS);
  // The parts fall a little ahead of spreading, so they clear the card
  // before they reach for their slots.
  const down = easeInOutCubic(progress(dropped, 0, 0.8));
  const across = easeInOutCubic(progress(dropped, 0.1, 0.9));
  // How far part `index` stands off its place once the cuts have opened.
  const gapAt = (index: number) => (index - (count - 1) / 2) * CUT_GAP * opened;
  let barsPath = '';
  // The same, less the parts that have left their slots.
  let waitingPath = '';
  if (t < tl.openStart) {
    // The amount bar, whole until the cuts open.
    barsPath = roundedRectPath(
      amountLeft,
      AMOUNT_MID - AMOUNT_H / 2,
      AMOUNT_W,
      AMOUNT_H,
      AMOUNT_H / 2,
    );
    waitingPath = barsPath;
  } else {
    for (let i = 0; i < count; i += 1) {
      const x = blend(
        amountLeft + cutW * (i + 0.5) + gapAt(i),
        parts[i].x,
        across,
      );
      const width = blend(cutW, layout.barW, across);
      const height = blend(AMOUNT_H, BAR_H, down);
      const mid = blend(AMOUNT_MID, BAR_MID, down);
      // The bar's two ends stay round; the cuts round off as they open.
      const end = height / 2;
      const cut = end * Math.max(0.4 * opened, across);
      const partPath = roundedRectPath(
        x - width / 2,
        mid - height / 2,
        width,
        height,
        i === 0 ? end : cut,
        i === count - 1 ? end : cut,
      );
      barsPath += partPath;
      if (t < tl.lift(i)) {
        waitingPath += partPath;
      }
    }
  }
  writeOpacity(nodes.bars, shown);
  writeAttr(nodes.barsBase, 'd', barsPath);
  // The amount keeps its gray until each part leaves; a slot a part has left
  // shows the lighter gray under it. An empty path is not valid path data; a
  // lone move draws nothing.
  writeAttr(nodes.barsMass, 'd', waitingPath || 'M0 0');
  // The card goes as its parts land.
  writeOpacity(
    nodes.card,
    shown * (1 - progress(t, tl.dropStart + DROP_MS * 0.25, CARD_OUT_MS)),
  );
  // A cut comes in, then goes as its gap opens, moving with the gap.
  nodes.cuts.forEach((cutNode, index) => {
    writeOpacity(
      cutNode,
      progress(t, tl.cutStart(index + 1), CUT_IN_MS) *
        (1 - progress(t, tl.openStart, 120)),
    );
    writeAttr(
      cutNode,
      'transform',
      `translate(${fmt((gapAt(index) + gapAt(index + 1)) / 2)} 0)`,
    );
  });
}

function drawChart(scene: IChartScene, clock: IStageClock): number {
  const { nodes, layout, timeline: tl, count } = scene;
  const { t, amounts } = clock;
  const { x0, x1, parts } = layout;
  const tickShown = tickShownFor(count);
  writeOpacity(nodes.content, runFade(t));

  drawOrder(scene, t);
  for (let i = 0; i < count; i += 1) {
    writeOpacity(
      nodes.ticks[i],
      tickShown(i) ? progress(t, tl.inSlot(i), 260) : 0,
    );
  }

  // The time axis and the legend stay out of the split and come in after it.
  const framed = progress(t, tl.frameIn, FRAME_IN_MS);
  writeOpacity(nodes.axis, framed);
  // The legend sits over the SVG, so it fades along with the drawing.
  writeOpacity(nodes.legend, framed * runFade(t));

  // Time runs left to right at an even pace; the price is only known up to
  // now, so the line draws behind the cursor.
  const cursorX = blend(
    x0,
    x1,
    progress(t, tl.runStart, tl.done - tl.runStart),
  );
  writeAttr(nodes.reveal, 'width', fmt(Math.max(0, cursorX - x0)));
  writeAt(nodes.cursor, cursorX, 0);
  writeOpacity(
    nodes.cursor,
    progress(t, tl.runStart - CURSOR_IN_MS, CURSOR_IN_MS) *
      (1 - progress(t, tl.done, 300)),
  );
  writeAttr(nodes.cursorDot, 'cy', fmt(layout.priceY(cursorX)));

  const skip = amounts.skip ?? 0;
  let weightSum = 0;
  let weighted = 0;
  for (let i = 0; i < count; i += 1) {
    const skipped = i === layout.skipIndex ? skip : 0;
    // The part leaves its slot, draws in to a dot on the way up, and lands
    // on the line a moment before the cursor gets there. A ring in the
    // panel's color grows around it as it goes. It waits there in gray, and
    // turns green when the cursor reaches it.
    const gone = t >= tl.lift(i);
    const flight = progress(t, tl.lift(i), FLIGHT_MS);
    const dotted = easeInOutCubic(clamp01(flight / 0.6));
    const width = blend(layout.barW, DOT_R * 2, dotted);
    const height = blend(BAR_H, DOT_R * 2, dotted);
    const cy = blend(BAR_MID, parts[i].y, easeOutCubic(flight));
    const partDot = nodes.partDots[i];
    writeAttr(partDot, 'x', fmt(parts[i].x - width / 2));
    writeAttr(partDot, 'y', fmt(cy - height / 2));
    writeAttr(partDot, 'width', fmt(width));
    writeAttr(partDot, 'height', fmt(height));
    writeAttr(partDot, 'rx', fmt(height / 2));
    writeAttr(partDot, 'stroke-width', fmt(2 * dotted));
    writeOpacity(partDot, gone ? 1 - skipped : 0);
    // The gray gives way as the green comes in, so a filled dot is the same
    // green as the legend's: both are translucent.
    const filled = progress(t, tl.hit(i), FILL_MS);
    writeAttr(partDot, 'fill-opacity', fmt(1 - filled));
    writeOpacity(nodes.partFills[i], filled * (1 - skipped));
    const landed = t >= tl.hit(i) ? 1 : 0;
    writeOpacity(nodes.pointSkip[i], landed * skipped);
    writeOpacity(nodes.barSkip[i], skipped);
    const weight = filled * (1 - skipped);
    weightSum += weight;
    weighted += weight * parts[i].y;
  }

  // The average of what has filled, eased so it settles rather than jumps.
  // With reduced motion it moves straight there, as the clock does.
  const target = weightSum > 0 ? weighted / weightSum : parts[0].y;
  const previous = amounts.averageY ?? target;
  const averageY = scene.reduced
    ? target
    : previous + (target - previous) * 0.16;
  amounts.averageY = averageY;
  const averageIn = progress(t, tl.hit(0), 300);
  writeAttr(nodes.average, 'y1', fmt(averageY));
  writeAttr(nodes.average, 'y2', fmt(averageY));
  writeOpacity(nodes.average, averageIn);
  writeStyle(nodes.averageNote, 'top', `${fmt(averageY - 10)}px`);
  writeOpacity(nodes.averageNote, averageIn);

  writeOpacity(nodes.threshold, skip);
  writeOpacity(nodes.thresholdNote, skip);
  writeOpacity(nodes.skipNote, skip);
  writeOpacity(nodes.bracket, amounts.bracket ?? 0);
  writeOpacity(nodes.bracketNote, amounts.bracket ?? 0);
  writeOpacity(nodes.barsFocus, amounts.focus ?? 0);

  const hovered = scene.hoveredPart;
  writeOpacity(nodes.guide, amounts.hover ?? 0);
  if (hovered !== undefined && hovered < count) {
    writeAttr(nodes.guide, 'x1', fmt(parts[hovered].x));
    writeAttr(nodes.guide, 'x2', fmt(parts[hovered].x));
  }

  if (t < tl.runStart) {
    return 0;
  }
  return t < tl.done ? 1 : 2;
}

// A small label over the stage. With a ref the frame loop fades it, so it
// starts hidden. Like the chart under it, it is kept from screen readers,
// which only fading would not do: the caption under the stage says what the
// moment shows.
function StageNote({
  noteRef,
  x,
  y,
  align = 'center',
  children,
}: {
  noteRef?: (el: HTMLDivElement | null) => void;
  x: number;
  y: number;
  align?: 'left' | 'center' | 'right';
  children: ReactNode;
}) {
  let shift = '-50%';
  if (align === 'left') {
    shift = '0';
  } else if (align === 'right') {
    shift = '-100%';
  }
  return (
    <div
      ref={noteRef}
      aria-hidden
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: 'max-content',
        transform: `translate(${shift}, -50%)`,
        opacity: noteRef ? 0 : 1,
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </div>
  );
}

type INoteTone = 'subdued' | 'default' | 'success' | 'caution';

const NOTE_COLORS = {
  subdued: '$textSubdued',
  default: '$text',
  success: '$textSuccess',
  caution: '$textCaution',
} as const;

function NoteText({
  children,
  tone = 'subdued',
}: {
  children: ReactNode;
  tone?: INoteTone;
}) {
  return (
    <SizableText size="$bodyXsMedium" color={NOTE_COLORS[tone]}>
      {children}
    </SizableText>
  );
}

function LegendItem({
  mark,
  color,
  children,
}: {
  mark: 'dot' | 'line';
  color: string;
  children: ReactNode;
}) {
  return (
    // Kept from screen readers, as the chart marks it names are.
    <div aria-hidden style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      <svg width={14} height={10} aria-hidden>
        {mark === 'dot' ? (
          <circle cx={7} cy={5} r={3.5} style={{ fill: color }} />
        ) : (
          <line
            x1={1}
            x2={13}
            y1={5}
            y2={5}
            strokeWidth={2}
            strokeLinecap="round"
            style={{ stroke: color }}
          />
        )}
      </svg>
      <NoteText>{children}</NoteText>
    </div>
  );
}

// One caption under the chart: what the moment shows, and a detail.
function ChartCaption({ caption }: { caption: ICaption }) {
  return (
    <YStack gap="$0.5">
      <FadeSwapText size="$headingSm" text={caption.title} />
      <FadeSwapText size="$bodySm" color="$textSubdued" text={caption.desc} />
    </YStack>
  );
}

function usePartTexts(intervalSeconds: number) {
  const intl = useIntl();
  return useMemo(
    () => ({
      title: (index: number) =>
        intl.formatMessage(
          { id: ETranslations.swap_twap_part_number__title },
          { number: index + 1 },
        ),
      when: (index: number) =>
        index === 0
          ? intl.formatMessage({
              id: ETranslations.swap_twap_right_after_setup__desc,
            })
          : `+${formatTwapDuration(intl, intervalSeconds * index)}`,
      tick: (index: number) =>
        index === 0
          ? intl.formatMessage({ id: ETranslations.swap_twap_intro_now__title })
          : `+${formatTwapDuration(intl, intervalSeconds * index)}`,
    }),
    [intl, intervalSeconds],
  );
}

interface IStageTexts {
  interval: string;
  skip: string;
  average: string;
  threshold: string;
  tick: (index: number) => string;
}

function useStageTexts(
  intervalSeconds: number,
  priceProtectionPercent: number,
): IStageTexts {
  const intl = useIntl();
  const partTexts = usePartTexts(intervalSeconds);
  const intervalText = formatTwapDuration(intl, intervalSeconds);
  return useMemo(
    () => ({
      interval: `${intl.formatMessage({
        id: ETranslations.swap_twap_every__title,
      })} ${intervalText}`,
      skip: intl.formatMessage({ id: ETranslations.label_skipped }),
      average: intl.formatMessage({
        id: ETranslations.swap_twap_avg_price__title,
      }),
      threshold: intl.formatMessage(
        { id: ETranslations.swap_twap_intro_threshold__desc },
        { percent: priceProtectionPercent },
      ),
      tick: partTexts.tick,
    }),
    [intl, intervalText, partTexts, priceProtectionPercent],
  );
}

function ChartStage({
  autoPlay,
  numberOfParts,
  pinnedStep,
  hoveredPart,
  onHoverPart,
  onPhase,
  onRunEnd,
  replay,
  onReplay,
  collapsed,
  texts,
  legend,
}: {
  autoPlay: boolean;
  numberOfParts: number;
  pinnedStep: number | undefined;
  hoveredPart: number | undefined;
  onHoverPart: (index: number | undefined) => void;
  onPhase: (phase: number) => void;
  onRunEnd: (run: number) => void;
  replay: number;
  onReplay: () => void;
  collapsed: boolean;
  texts: IStageTexts;
  legend: ReactNode;
}) {
  const colors = useStageColors();
  const reduced = usePrefersReducedMotion();
  const uid = useSvgId();
  const { host, setHost, width } = useStageWidth();
  const count = Math.max(1, Math.min(numberOfParts, MAX_DEMO_PARTS));
  const layout = useMemo(
    () => (width > 0 ? layoutChart(width, count) : undefined),
    [width, count],
  );
  const timeline = useMemo(() => chartTimeline(count), [count]);
  const [nodes] = useState(createChartNodes);

  let pinTarget: number | undefined;
  if (hoveredPart !== undefined && hoveredPart < count) {
    pinTarget = timeline.afterFill(hoveredPart);
  } else if (pinnedStep === 0) {
    // The parts just split, before the chart comes in.
    pinTarget = timeline.frameIn;
  } else if (pinnedStep === 1) {
    pinTarget = timeline.afterFill(Math.min(1, count - 1));
  } else if (pinnedStep === 2) {
    pinTarget = timeline.rest;
  }

  useStageLoop<IChartScene>(
    {
      scene: layout
        ? { nodes, layout, timeline, count, hoveredPart, reduced }
        : undefined,
      autoPlay,
      host,
      pinTarget,
      restT: timeline.rest,
      reduced,
      replay,
      onPhase,
      onRunEnd,
      goals: {
        focus: pinnedStep === 0 ? 1 : 0,
        bracket: pinnedStep === 1 && count > 1 ? 1 : 0,
        skip: pinnedStep === 2 && count > 1 ? 1 : 0,
        hover: hoveredPart === undefined ? 0 : 1,
      },
    },
    drawChart,
  );

  const guideTop = MID_Y - AMP - 14;
  const center = layout ? (layout.x0 + layout.x1) / 2 : 0;
  const cutW = AMOUNT_W / count;

  return (
    <div
      ref={setHost}
      onMouseLeave={() => onHoverPart(undefined)}
      style={{ position: 'relative', width: '100%', height: STAGE_H }}
    >
      {layout ? (
        <svg
          width={layout.width}
          height={STAGE_H}
          viewBox={`0 0 ${layout.width} ${STAGE_H}`}
          style={{ display: 'block' }}
          aria-hidden
        >
          <PanelRect width={layout.width} height={STAGE_H} colors={colors} />
          <defs>
            <clipPath id={`${uid}-reveal`}>
              <rect
                ref={(el) => {
                  nodes.reveal = el;
                }}
                x={layout.x0}
                y={0}
                height={STAGE_H}
              />
            </clipPath>
          </defs>
          <g
            ref={(el) => {
              nodes.content = el;
            }}
            opacity={0}
          >
            <line
              ref={(el) => {
                nodes.axis = el;
              }}
              x1={layout.x0}
              x2={layout.x1}
              y1={AXIS_Y}
              y2={AXIS_Y}
              strokeWidth={1}
              opacity={0}
              style={{ stroke: colors.line }}
            />
            <line
              ref={(el) => {
                nodes.threshold = el;
              }}
              x1={layout.x0}
              x2={layout.x1}
              y1={layout.thresholdY}
              y2={layout.thresholdY}
              strokeWidth={1.5}
              strokeDasharray="5 4"
              opacity={0}
              style={{ stroke: colors.caution }}
            />
            <line
              ref={(el) => {
                nodes.guide = el;
              }}
              y1={guideTop}
              y2={AXIS_Y}
              strokeWidth={1}
              opacity={0}
              style={{ stroke: colors.lineStrong }}
            />
            <path
              d={layout.curve}
              clipPath={`url(#${uid}-reveal)`}
              fill="none"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ stroke: colors.lineStrong }}
            />
            <line
              ref={(el) => {
                nodes.average = el;
              }}
              x1={layout.x0}
              x2={layout.x1}
              strokeWidth={2}
              strokeDasharray="4 4"
              strokeLinecap="round"
              opacity={0}
              style={{ stroke: colors.success }}
            />
            <g
              ref={(el) => {
                nodes.cursor = el;
              }}
              opacity={0}
            >
              <line
                x1={0}
                x2={0}
                y1={guideTop}
                y2={AXIS_Y}
                strokeWidth={1}
                strokeDasharray="2 3"
                style={{ stroke: colors.lineStrong }}
              />
              <circle
                ref={(el) => {
                  nodes.cursorDot = el;
                }}
                cx={0}
                r={3}
                style={{ fill: colors.text }}
              />
            </g>
            <g
              ref={(el) => {
                nodes.bars = el;
              }}
              opacity={0}
            >
              <path
                ref={(el) => {
                  nodes.barsBase = el;
                }}
                style={{ fill: colors.line }}
              />
              <path
                ref={(el) => {
                  nodes.barsMass = el;
                }}
                style={{ fill: colors.lineStrong }}
              />
            </g>
            {/* The order card around its amount bar, which the bars draw,
                and the cuts across the bar. */}
            <g
              ref={(el) => {
                nodes.card = el;
              }}
              opacity={0}
            >
              <rect
                x={center - CARD_W / 2 + 0.75}
                y={CARD_TOP + 0.75}
                width={CARD_W - 1.5}
                height={CARD_H - 1.5}
                rx={CARD_R}
                fill="none"
                strokeWidth={1.5}
                style={{ stroke: colors.line }}
              />
              {CARD_LINES.map((line) => (
                <rect
                  key={`${line.side}-${line.top}`}
                  x={
                    line.side === 'left'
                      ? center - CARD_W / 2 + CARD_PAD
                      : center + CARD_W / 2 - CARD_PAD - line.width
                  }
                  y={CARD_TEXT_TOP + line.top}
                  width={line.width}
                  height={CARD_LINE_H}
                  rx={CARD_LINE_H / 2}
                  style={{
                    fill: line.strong ? colors.lineStrong : colors.line,
                  }}
                />
              ))}
            </g>
            {layout.parts.slice(1).map((_, index) => {
              const x = center - AMOUNT_W / 2 + cutW * (index + 1);
              const top = AMOUNT_MID - AMOUNT_H / 2;
              const bottom = AMOUNT_MID + AMOUNT_H / 2;
              return (
                <g
                  key={`cut-${index}`}
                  ref={(el) => {
                    nodes.cuts[index] = el;
                  }}
                  opacity={0}
                >
                  <line
                    x1={x}
                    x2={x}
                    y1={top - 7}
                    y2={top - 3}
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    style={{ stroke: colors.lineStrong }}
                  />
                  <line
                    x1={x}
                    x2={x}
                    y1={bottom + 3}
                    y2={bottom + 7}
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    style={{ stroke: colors.lineStrong }}
                  />
                  <line
                    x1={x}
                    x2={x}
                    y1={top - 1}
                    y2={bottom + 1}
                    strokeWidth={2}
                    style={{ stroke: colors.panel }}
                  />
                </g>
              );
            })}
            {layout.parts.map((part, index) => (
              <g key={index}>
                <rect
                  ref={(el) => {
                    nodes.barSkip[index] = el;
                  }}
                  x={part.x - layout.barW / 2 + 0.75}
                  y={BAR_Y + 0.75}
                  width={layout.barW - 1.5}
                  height={BAR_H - 1.5}
                  rx={(BAR_H - 1.5) / 2}
                  strokeWidth={1.5}
                  strokeDasharray="3 2"
                  opacity={0}
                  style={{ fill: colors.panel, stroke: colors.caution }}
                />
                <rect
                  ref={(el) => {
                    nodes.partDots[index] = el;
                  }}
                  opacity={0}
                  style={{ fill: colors.lineStrong, stroke: colors.panel }}
                />
                <circle
                  ref={(el) => {
                    nodes.partFills[index] = el;
                  }}
                  cx={part.x}
                  cy={part.y}
                  r={DOT_R}
                  strokeWidth={2}
                  opacity={0}
                  style={{ fill: colors.success, stroke: colors.panel }}
                />
                <circle
                  ref={(el) => {
                    nodes.pointSkip[index] = el;
                  }}
                  cx={part.x}
                  cy={part.y}
                  r={DOT_R - 0.5}
                  strokeWidth={1.5}
                  strokeDasharray="2 2"
                  opacity={0}
                  style={{ fill: colors.panel, stroke: colors.caution }}
                />
              </g>
            ))}
            <rect
              ref={(el) => {
                nodes.barsFocus = el;
              }}
              x={layout.parts[0].x - layout.barW / 2 - 5}
              y={BAR_Y - 5}
              width={
                layout.parts[count - 1].x - layout.parts[0].x + layout.barW + 10
              }
              height={BAR_H + 10}
              rx={8}
              fill="none"
              strokeWidth={1.5}
              opacity={0}
              style={{ stroke: colors.success }}
            />
            {count > 1 ? (
              <path
                ref={(el) => {
                  nodes.bracket = el;
                }}
                d={`M ${fmt(layout.parts[0].x)} ${AXIS_Y - 5} V ${AXIS_Y} H ${fmt(
                  layout.parts[1].x,
                )} V ${AXIS_Y - 5}`}
                fill="none"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0}
                style={{ stroke: colors.success }}
              />
            ) : null}
          </g>
          {layout.parts.map((part, index) => (
            <rect
              key={`band-${index}`}
              data-testid={`swap-intro-chart-part-${index}`}
              x={part.x - layout.step / 2}
              y={guideTop - 2}
              width={layout.step}
              height={BAR_Y + BAR_H - guideTop + 2}
              fill="transparent"
              onMouseEnter={() => onHoverPart(index)}
              onMouseLeave={() => onHoverPart(undefined)}
            />
          ))}
        </svg>
      ) : null}
      {/* Collapsed, the notes and the legend fade away and leave the
          drawing alone. */}
      <StageNotes collapsed={collapsed}>
        {layout ? (
          <>
            {layout.parts.map((part, index) => (
              <StageNote
                key={`tick-${index}`}
                noteRef={(el) => {
                  nodes.ticks[index] = el;
                }}
                x={part.x}
                y={TICK_Y}
              >
                <NoteText tone={hoveredPart === index ? 'default' : 'subdued'}>
                  {texts.tick(index)}
                </NoteText>
              </StageNote>
            ))}
            <StageNote
              noteRef={(el) => {
                nodes.averageNote = el;
              }}
              x={layout.x1}
              y={0}
              align="right"
            >
              <NoteText tone="success">{texts.average}</NoteText>
            </StageNote>
            <StageNote
              noteRef={(el) => {
                nodes.thresholdNote = el;
              }}
              x={layout.x0 + 2}
              y={layout.thresholdY - 10}
              align="left"
            >
              <NoteText tone="caution">{texts.threshold}</NoteText>
            </StageNote>
            <StageNote
              noteRef={(el) => {
                nodes.skipNote = el;
              }}
              x={layout.parts[layout.skipIndex].x}
              y={layout.parts[layout.skipIndex].y - 15}
            >
              <NoteText tone="caution">{texts.skip}</NoteText>
            </StageNote>
            {count > 1 ? (
              <StageNote
                noteRef={(el) => {
                  nodes.bracketNote = el;
                }}
                x={(layout.parts[0].x + layout.parts[1].x) / 2}
                y={AXIS_Y - 12}
              >
                <NoteText tone="success">{texts.interval}</NoteText>
              </StageNote>
            ) : null}
          </>
        ) : null}
        {/* The legend's first mark starts where the chart does, and the row
          lines up with the replay button across the top. */}
        <StageCorner
          side="left"
          top={13}
          inset={PAD_X - 1}
          cornerRef={(el) => {
            nodes.legend = el;
          }}
        >
          {legend}
        </StageCorner>
      </StageNotes>
      <StageCorner side="right">
        {reduced ? null : (
          <ReplayButton onPress={onReplay} hidden={collapsed} />
        )}
      </StageCorner>
    </div>
  );
}

export function TwapChartIntro({
  intervalSeconds,
  numberOfParts,
  priceProtectionPercent,
}: ITwapPreQuoteIntroProps) {
  const intl = useIntl();
  const colors = useStageColors();
  const {
    autoPlay,
    replay,
    playAgain,
    onRunEnd,
    playing,
    hoveredStep,
    setHoveredStep,
    settledStep,
    collapsed,
    toggleCollapsed,
  } = useIntroRuns(ESpotlightTour.swapTwapIntroDemo);
  // Inside the panel's 1px border, so the panel is as tall as the Swap one.
  const { middleRef, cardProps } = useCollapseLayout(
    collapsed,
    INTRO_MIN_HEIGHT - 2,
  );
  const [pointedPart, setPointedPart] = useState<number | undefined>();
  const settledPart = useSettledValue(pointedPart, 90);
  // A part pointed at while the demo plays counts once the run has ended.
  const hoveredPart = playing || collapsed ? undefined : settledPart;
  const [phase, setPhase] = useState(0);
  const steps = useTwapIntroSteps({
    intervalSeconds,
    numberOfParts,
    priceProtectionPercent,
  });
  const features = useTwapFeatures();
  const partTexts = usePartTexts(intervalSeconds);
  const texts = useStageTexts(intervalSeconds, priceProtectionPercent);
  const intervalText = formatTwapDuration(intl, intervalSeconds);
  // The same total as the form's schedule line and the review.
  const totalText = formatTwapDuration(
    intl,
    getSwapTwapTotalDurationSeconds({ numberOfParts, intervalSeconds }),
  );
  const count = Math.max(1, Math.min(numberOfParts, MAX_DEMO_PARTS));

  const partPrices = useMemo(
    () =>
      Array.from({ length: count }, (_, i) =>
        smoothAt(demoMarket(count), (i + 0.5) / count),
      ),
    [count],
  );

  const paceTitle = intl.formatMessage(
    { id: ETranslations.swap_twap_intro_pace__title },
    { interval: intervalText },
  );
  let caption: ICaption = {
    title: intl.formatMessage({
      id: ETranslations.swap_twap_intro_big_order__title,
    }),
    desc: intl.formatMessage(
      { id: ETranslations.swap_twap_intro_split_parts__desc },
      { count: numberOfParts },
    ),
  };
  if (hoveredPart !== undefined && hoveredPart < count) {
    // A hovered part takes the chart back to just after it filled, where the
    // average line is that of the parts filled so far. The caption reads the
    // part against that same line.
    const filled = partPrices.slice(0, hoveredPart + 1);
    const averageSoFar =
      filled.reduce((sum, value) => sum + value, 0) / filled.length;
    const diff = partPrices[hoveredPart] - averageSoFar;
    let descId = ETranslations.swap_twap_intro_part_near_avg__desc;
    if (diff > 0.12) {
      descId = ETranslations.swap_twap_intro_part_above_avg__desc;
    } else if (diff < -0.12) {
      descId = ETranslations.swap_twap_intro_part_below_avg__desc;
    }
    caption = {
      title: `${partTexts.title(hoveredPart)} · ${partTexts.when(hoveredPart)}`,
      desc: intl.formatMessage({ id: descId }),
    };
  } else if (settledStep === 0) {
    caption = {
      title: intl.formatMessage(
        { id: ETranslations.swap_twap_intro_total_split__title },
        { count: numberOfParts },
      ),
      desc: intl.formatMessage({
        id: ETranslations.swap_twap_intro_equal_parts__desc,
      }),
    };
  } else if (settledStep === 1) {
    caption = {
      title: paceTitle,
      desc: intl.formatMessage(
        { id: ETranslations.swap_twap_intro_done_in__desc },
        { duration: totalText },
      ),
    };
  } else if (settledStep === 2) {
    caption = {
      title: intl.formatMessage({
        id: ETranslations.swap_twap_price_protection__title,
      }),
      desc: intl.formatMessage(
        { id: ETranslations.swap_twap_intro_skip_rule__desc },
        { percent: priceProtectionPercent },
      ),
    };
  } else if (phase === 1) {
    caption = {
      title: paceTitle,
      desc: intl.formatMessage({
        id: ETranslations.swap_twap_intro_market_each__desc,
      }),
    };
  } else if (phase === 2) {
    caption = {
      title: intl.formatMessage({
        id: ETranslations.swap_twap_intro_spread_fills__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_twap_intro_even_out__desc,
      }),
    };
  }

  return (
    <YStack flex={1} p="$6" gap="$5" {...cardProps} testID="swap-twap-intro">
      <IntroHeader
        lines={[
          intl.formatMessage({
            id: ETranslations.swap_twap_intro_headline1__title,
          }),
          intl.formatMessage({
            id: ETranslations.swap_twap_intro_headline2__title,
          }),
        ]}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
      />
      <YStack ref={middleRef} flex={1} justifyContent="center">
        <ChartStage
          autoPlay={autoPlay}
          numberOfParts={numberOfParts}
          pinnedStep={settledStep}
          hoveredPart={hoveredPart}
          onHoverPart={setPointedPart}
          onPhase={setPhase}
          onRunEnd={onRunEnd}
          replay={replay}
          onReplay={playAgain}
          collapsed={collapsed}
          texts={texts}
          legend={
            <>
              <LegendItem mark="line" color={colors.lineStrong}>
                {intl.formatMessage({
                  id: ETranslations.swap_twap_intro_market_price__title,
                })}
              </LegendItem>
              <LegendItem mark="dot" color={colors.success}>
                {intl.formatMessage({
                  id: ETranslations.swap_twap_intro_each_part__title,
                })}
              </LegendItem>
            </>
          }
        />
        <CollapsibleCaption collapsed={collapsed}>
          <ChartCaption caption={caption} />
        </CollapsibleCaption>
      </YStack>
      <FeaturesOrSteps
        features={features}
        steps={steps}
        hoveredStep={hoveredStep}
        settledStep={settledStep}
        onHoverStep={setHoveredStep}
        collapsed={collapsed}
      />
    </YStack>
  );
}
