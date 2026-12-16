// The TWAP pre-quote card. Its demo runs one order over a made-up price line
// and follows it through the three features in the cells under it, in their
// order:
// - Split into parts: the order shows first as an order card, whose amount bar
//   cuts mark into equal parts. The parts drop out of the card to their slots
//   along the bottom, and the card goes.
// - On a schedule: the time axis comes in, and the line draws at an even pace,
//   with a dot at its head for now. Shortly before it gets to a part's moment,
//   the part leaves its slot and waits on its way as a gray dot, which turns
//   green when the line reaches it: it has filled at the price of its moment.
//   The average price of the parts filled so far is a line of its own, which
//   moves with each fill.
// - Price protection: the limit comes in as a line, the price climbs over it,
//   and the last part, which waits there, is crossed out instead of filled.
//   The average stays where it is.
// The demo ends on the whole picture, with the average brought out. The cell of
// the feature the demo is at lights up with it. The chart has no price axis: it
// shows how the order runs, not what price it will get.
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { formatTwapDuration } from '../../twap/utils/twapDisplayUtils';

import {
  FeatureCells,
  ReplayButton,
  useIntroRuns,
  usePrefersReducedMotion,
  useTwapFeatures,
} from './introParts.web';
import {
  ENTER_PAUSE_MS,
  IntroTitle,
  PanelRect,
  StageCorner,
  blend,
  clamp01,
  easeInOutCubic,
  easeOutCubic,
  fmt,
  progress,
  runFade,
  swell,
  useStageColors,
  useStageLoop,
  useStageSize,
  writeAttr,
  writeOpacity,
  writeStyle,
} from './introStage.web';

import type { IStageClock } from './introStage.web';
import type { IPreQuoteIntroProps, ITwapIntroOrder } from './types';

// The card's least height, inside the panel's 1px border.
const CARD_MIN_H = 478;

// The demo always shows this many parts, whatever the form is set to.
const PARTS = 5;
// The last one, whose price is over the limit.
const SKIPPED = PARTS - 1;

const PAD_X = 20;
// The stage fills what the card leaves it, and is never shorter than this.
const STAGE_MIN_H = 176;
// Measured up from the stage's bottom edge.
const TICK_UP = 18;
const BAR_UP = 36;
const AXIS_UP = 44;
const BAR_H = 6;
// The dearest price sits this far from the top, clear of the replay button,
// and the cheapest this far above the axis.
const PRICE_TOP = 44;
const PRICE_BOTTOM_UP = 18;
// The order: a card above the line the parts will stand on, a title and two
// rows of a label and a value over its amount bar.
const CARD_W = 104;
const CARD_H = 76;
const CARD_R = 10;
const CARD_PAD = 12;
const AMOUNT_W = CARD_W - CARD_PAD * 2;
const AMOUNT_H = 10;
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

// Once the parts have settled, the time axis fades in, then the line's head,
// and the run starts.
const FRAME_DELAY_MS = 120;
const FRAME_IN_MS = 300;
const HEAD_IN_MS = 200;
// The time between two fills.
const PART_MS = 1100;
// Each part flies from its slot up to the line's way, then waits there for its
// head, and turns green once the head reaches it.
const FLIGHT_MS = 480;
const WAIT_MS = 120;
const FILL_MS = 180;
const DOT_R = 5;
// How long the average takes to its new place after a fill. Half of PART_MS at
// most, so it is there before the limit comes in.
const AVERAGE_MOVE_MS = 460;
// Price protection: the line rests while the limit draws across the chart,
// then goes on to the last part, where it rests again as the part is skipped.
const LIMIT_IN_MS = 480;
const LIMIT_HOLD_MS = 260;
const CLIMB_MS = 640;
const SKIP_IN_MS = 260;
const SKIP_HOLD_MS = 1600;
// The end: the line runs out, and the average swells with the parts that count
// in it.
const LEAVE_MS = 320;
const SETTLE_DELAY_MS = 180;
const SETTLE_MS = 640;
// The demo rests this long after that, once everything has settled.
const REST_AFTER_MS = 500;

// A made-up market price over the run, as [time, price]; up is pricier. Each
// part trades in the middle of its share of the time: the first four stay well
// under LIMIT, and the price then climbs over it at the last one.
const MARKET = [
  [0, -0.05],
  [0.1, 0.18],
  [0.3, 0.12],
  [0.5, -0.4],
  [0.7, -0.26],
  [0.9, 0.95],
  [1, 1.02],
] as const;
const PRICE_HIGH = 1.02;
const PRICE_LOW = -0.5;
const LIMIT = 0.62;

// The moments of the demo, as the stage reports them. The first three after
// Before are the places of their features in the cells.
export enum ETwapDemoPhase {
  Before = -1,
  Split = 0,
  Pace = 1,
  Protection = 2,
  Done = 3,
}

// A natural cubic spline: neither the slope nor the bend of the curve jumps at
// the points it goes through, so none of them shows as a corner.
function splineThrough(points: ReadonlyArray<readonly [number, number]>) {
  const last = points.length - 1;
  const gap = (i: number) => points[i + 1][0] - points[i][0];
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / gap(i);
  // The second derivative at each point, 0 at both ends, solved so that the
  // first one is the same on either side of a point.
  const diagonal = points.map(() => 1);
  const bend = points.map(() => 0);
  for (let i = 1; i < last; i += 1) {
    const carried = i > 1 ? gap(i - 1) / diagonal[i - 1] : 0;
    diagonal[i] = 2 * (gap(i - 1) + gap(i)) - carried * gap(i - 1);
    bend[i] = 6 * (slope(i) - slope(i - 1)) - carried * bend[i - 1];
  }
  for (let i = last - 1; i > 0; i -= 1) {
    bend[i] = (bend[i] - gap(i) * bend[i + 1]) / diagonal[i];
  }
  return (x: number) => {
    const found = points.findIndex(([end], index) => index > 0 && x <= end);
    const i = found < 0 ? last - 1 : found - 1;
    const b = (x - points[i][0]) / gap(i);
    const a = 1 - b;
    return (
      a * points[i][1] +
      b * points[i + 1][1] +
      (((a ** 3 - a) * bend[i] + (b ** 3 - b) * bend[i + 1]) * gap(i) ** 2) / 6
    );
  };
}

const marketPrice = splineThrough(MARKET);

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

export function layoutChart(width: number, height: number) {
  const x0 = PAD_X;
  const x1 = width - PAD_X;
  const step = (x1 - x0) / PARTS;
  const axisY = height - AXIS_UP;
  const barY = height - BAR_UP;
  const yOf = (price: number) =>
    blend(
      axisY - PRICE_BOTTOM_UP,
      PRICE_TOP,
      (price - PRICE_LOW) / (PRICE_HIGH - PRICE_LOW),
    );
  const priceY = (x: number) => yOf(marketPrice((x - x0) / (x1 - x0)));
  const parts = Array.from({ length: PARTS }, (_, i) => {
    const x = x0 + step * (i + 0.5);
    return { x, y: priceY(x) };
  });
  const samples = 96;
  const curve = Array.from({ length: samples + 1 }, (_, i) => {
    const x = x0 + ((x1 - x0) * i) / samples;
    return `${i === 0 ? 'M' : 'L'} ${fmt(x)} ${fmt(priceY(x))}`;
  }).join(' ');
  const cardTop = Math.round((axisY - CARD_H) / 2) + 6;
  return {
    width,
    height,
    x0,
    x1,
    center: (x0 + x1) / 2,
    axisY,
    barY,
    barMid: barY + BAR_H / 2,
    tickY: height - TICK_UP,
    cardTop,
    amountMid: cardTop + CARD_H - CARD_PAD - AMOUNT_H / 2,
    parts,
    curve,
    priceY,
    limitY: yOf(LIMIT),
    // Where the last part's share of the time starts.
    climbX: x0 + step * SKIPPED,
    barW: step - Math.min(6, step * 0.12),
  };
}

type IChartLayout = ReturnType<typeof layoutChart>;

function demoTimeline() {
  // The cut before part `index`, from the second part on, comes in.
  const cutStart = (index: number) =>
    CUT_START_MS + (index - 1) * CUT_STAGGER_MS;
  // Then the cuts open, and then the parts drop out to their slots.
  const openStart = cutStart(PARTS - 1) + CUT_IN_MS + CUT_HOLD_MS;
  const dropStart = openStart + OPEN_MS + OPEN_HOLD_MS;
  // When a part shows in its slot; its time label comes in then.
  const inSlot = (index: number) => dropStart + DROP_MS * 0.6 + index * 30;
  const frameIn = dropStart + DROP_MS + FRAME_DELAY_MS;
  const runStart = frameIn + FRAME_IN_MS + HEAD_IN_MS;
  // The limit comes in where the last part's share of the time starts.
  const guard = runStart + SKIPPED * PART_MS;
  const climb = guard + LIMIT_IN_MS + LIMIT_HOLD_MS;
  const skip = climb + CLIMB_MS;
  // When the line reaches a part.
  const hit = (index: number) =>
    index === SKIPPED ? skip : runStart + (index + 0.5) * PART_MS;
  const lift = (index: number) => hit(index) - WAIT_MS - FLIGHT_MS;
  const finish = skip + SKIP_HOLD_MS;
  const settle = finish + SETTLE_DELAY_MS;
  return {
    cutStart,
    openStart,
    dropStart,
    inSlot,
    frameIn,
    runStart,
    guard,
    climb,
    skip,
    hit,
    lift,
    finish,
    settle,
    rest: settle + SETTLE_MS + REST_AFTER_MS,
  };
}

export const TWAP_DEMO_TIMELINE = demoTimeline();

export function twapDemoPhase(t: number): ETwapDemoPhase {
  const tl = TWAP_DEMO_TIMELINE;
  if (t < CARD_START_MS) {
    return ETwapDemoPhase.Before;
  }
  if (t < tl.frameIn) {
    return ETwapDemoPhase.Split;
  }
  if (t < tl.guard) {
    return ETwapDemoPhase.Pace;
  }
  return t < tl.finish ? ETwapDemoPhase.Protection : ETwapDemoPhase.Done;
}

// Where the demo rests while the pointer is on a feature's cell: the last
// moment of the feature, with all of it shown.
function featureMoment(feature: number | undefined) {
  const tl = TWAP_DEMO_TIMELINE;
  switch (feature) {
    case ETwapDemoPhase.Split:
      return tl.frameIn - 1;
    case ETwapDemoPhase.Pace:
      return tl.guard - 1;
    case ETwapDemoPhase.Protection:
      return tl.finish - 1;
    default:
      return undefined;
  }
}

interface IChartNodes {
  content: SVGGElement | null;
  axis: SVGLineElement | null;
  reveal: SVGRectElement | null;
  // The dot at the head of the price line.
  head: SVGCircleElement | null;
  average: SVGLineElement | null;
  averageNote: HTMLDivElement | null;
  limit: SVGLineElement | null;
  limitNote: HTMLDivElement | null;
  bracket: SVGPathElement | null;
  bracketNote: HTMLDivElement | null;
  // Each part on its way up from its slot, and then its gray dot on the line.
  partDots: Array<SVGRectElement | null>;
  // The green over each dot once its part has filled.
  partFills: Array<SVGCircleElement | null>;
  // The cross on the skipped part, and its empty slot.
  skipMark: SVGGElement | null;
  skipSlot: SVGRectElement | null;
  // Holds barsBase and barsMass, so the order fades in as one shape.
  bars: SVGGElement | null;
  // Every slot, in the lighter gray.
  barsBase: SVGPathElement | null;
  // The amount still in its slots, over them.
  barsMass: SVGPathElement | null;
  ticks: Array<HTMLDivElement | null>;
  // The order card around its amount bar, and the cut across the bar before
  // each part after the first.
  card: SVGGElement | null;
  cuts: Array<SVGGElement | null>;
}

function createChartNodes(): IChartNodes {
  return {
    content: null,
    axis: null,
    reveal: null,
    head: null,
    average: null,
    averageNote: null,
    limit: null,
    limitNote: null,
    bracket: null,
    bracketNote: null,
    partDots: [],
    partFills: [],
    skipMark: null,
    skipSlot: null,
    bars: null,
    barsBase: null,
    barsMass: null,
    ticks: [],
    card: null,
    cuts: [],
  };
}

interface IChartScene {
  nodes: IChartNodes;
  layout: IChartLayout;
}

// The order card fades in above the parts' line, and cuts mark its amount
// bar into the parts. A gap opens at each cut, then the parts drop out of
// the card together, each widening and thinning into its slot's bar, and the
// card goes. The parts are one path, so the bar shows no seams: the theme's
// grays are translucent and would darken wherever two shapes overlapped.
function drawOrder(scene: IChartScene, t: number) {
  const { nodes, layout } = scene;
  const tl = TWAP_DEMO_TIMELINE;
  const { parts, center, amountMid, barMid } = layout;
  const shown = easeInOutCubic(progress(t, CARD_START_MS, CARD_IN_MS));
  const cutW = AMOUNT_W / PARTS;
  const amountLeft = center - AMOUNT_W / 2;
  const opened = easeOutCubic(progress(t, tl.openStart, OPEN_MS));
  const dropped = progress(t, tl.dropStart, DROP_MS);
  // The parts fall a little ahead of spreading, so they clear the card
  // before they reach for their slots.
  const down = easeInOutCubic(progress(dropped, 0, 0.8));
  const across = easeInOutCubic(progress(dropped, 0.1, 0.9));
  // How far part `index` stands off its place once the cuts have opened.
  const gapAt = (index: number) => (index - (PARTS - 1) / 2) * CUT_GAP * opened;
  let barsPath = '';
  // The same, less the parts that have left their slots.
  let waitingPath = '';
  if (t < tl.openStart) {
    // The amount bar, whole until the cuts open.
    barsPath = roundedRectPath(
      amountLeft,
      amountMid - AMOUNT_H / 2,
      AMOUNT_W,
      AMOUNT_H,
      AMOUNT_H / 2,
    );
    waitingPath = barsPath;
  } else {
    for (let i = 0; i < PARTS; i += 1) {
      const x = blend(
        amountLeft + cutW * (i + 0.5) + gapAt(i),
        parts[i].x,
        across,
      );
      const width = blend(cutW, layout.barW, across);
      const height = blend(AMOUNT_H, BAR_H, down);
      const mid = blend(amountMid, barMid, down);
      // The bar's two ends stay round; the cuts round off as they open.
      const end = height / 2;
      const cut = end * Math.max(0.4 * opened, across);
      const partPath = roundedRectPath(
        x - width / 2,
        mid - height / 2,
        width,
        height,
        i === 0 ? end : cut,
        i === PARTS - 1 ? end : cut,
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

// How far the line has got: at an even pace through the parts that fill, then
// at rest while the limit comes in, up to the last part, and out to the end.
function headAt(t: number, layout: IChartLayout) {
  const tl = TWAP_DEMO_TIMELINE;
  const lastX = layout.parts[SKIPPED].x;
  if (t < tl.climb) {
    return blend(
      layout.x0,
      layout.climbX,
      progress(t, tl.runStart, tl.guard - tl.runStart),
    );
  }
  if (t < tl.finish) {
    return blend(
      layout.climbX,
      lastX,
      easeInOutCubic(progress(t, tl.climb, CLIMB_MS)),
    );
  }
  return blend(
    lastX,
    layout.x1,
    easeOutCubic(progress(t, tl.finish, LEAVE_MS)),
  );
}

// The height of the average price of the parts filled so far. A fill counts in
// gradually, so the average moves to its new place instead of jumping there.
export function averageAt(t: number, layout: IChartLayout) {
  const { parts } = layout;
  let y = parts[0].y;
  for (let i = 1; i < SKIPPED; i += 1) {
    const filled = easeInOutCubic(
      progress(t, TWAP_DEMO_TIMELINE.hit(i), AVERAGE_MOVE_MS),
    );
    y = blend(y, (y * i + parts[i].y) / (i + 1), filled);
  }
  return y;
}

function drawChart(scene: IChartScene, clock: IStageClock): number {
  const { nodes, layout } = scene;
  const { t, amounts } = clock;
  const tl = TWAP_DEMO_TIMELINE;
  const { x0, x1, parts, barMid } = layout;
  writeOpacity(nodes.content, runFade(t));

  drawOrder(scene, t);
  nodes.ticks.forEach((tick, index) => {
    writeOpacity(tick, progress(t, tl.inSlot(index), 260));
  });

  // The time axis stays out of the split and comes in after it.
  writeOpacity(nodes.axis, progress(t, tl.frameIn, FRAME_IN_MS));

  // Time runs left to right, and the price is only known up to now.
  const headX = headAt(t, layout);
  writeAttr(nodes.reveal, 'width', fmt(Math.max(0, headX - x0)));
  writeAttr(nodes.head, 'cx', fmt(headX));
  writeAttr(nodes.head, 'cy', fmt(layout.priceY(headX)));
  writeOpacity(
    nodes.head,
    progress(t, tl.runStart - HEAD_IN_MS, HEAD_IN_MS) *
      (1 - progress(t, tl.finish, LEAVE_MS)),
  );

  const skipped = progress(t, tl.skip, SKIP_IN_MS);
  for (let i = 0; i < PARTS; i += 1) {
    // The part leaves its slot, draws in to a dot on the way up, and lands
    // a moment before the line gets there. A ring in the panel's color grows
    // around it as it goes. It waits there in gray, and turns green when the
    // line reaches it.
    const flight = progress(t, tl.lift(i), FLIGHT_MS);
    const dotted = easeInOutCubic(clamp01(flight / 0.6));
    const width = blend(layout.barW, DOT_R * 2, dotted);
    const height = blend(BAR_H, DOT_R * 2, dotted);
    const cy = blend(barMid, parts[i].y, easeOutCubic(flight));
    const partDot = nodes.partDots[i];
    writeAttr(partDot, 'x', fmt(parts[i].x - width / 2));
    writeAttr(partDot, 'y', fmt(cy - height / 2));
    writeAttr(partDot, 'width', fmt(width));
    writeAttr(partDot, 'height', fmt(height));
    writeAttr(partDot, 'rx', fmt(height / 2));
    writeAttr(partDot, 'stroke-width', fmt(2 * dotted));
    writeOpacity(partDot, t >= tl.lift(i) ? 1 : 0);
    // The gray gives way as the green comes in: both are translucent.
    const landed = i === SKIPPED ? skipped : progress(t, tl.hit(i), FILL_MS);
    writeAttr(partDot, 'fill-opacity', fmt(1 - landed));
    if (i !== SKIPPED) {
      // At the end, the parts that count in the average swell one by one.
      const counted = tl.settle + SETTLE_MS * 0.6 * (i / PARTS);
      writeOpacity(nodes.partFills[i], landed);
      writeAttr(
        nodes.partFills[i],
        'r',
        fmt(DOT_R + 2.5 * swell(progress(t, counted, 420))),
      );
    }
  }

  // The limit draws across from the left, and stays.
  const limited = easeInOutCubic(progress(t, tl.guard, LIMIT_IN_MS));
  writeAttr(nodes.limit, 'x2', fmt(blend(x0, x1, limited)));
  writeOpacity(nodes.limit, limited > 0 ? 1 : 0);
  writeOpacity(nodes.limitNote, progress(t, tl.guard + 120, 300));

  // The part over it is crossed out, and its slot turns empty: it has not
  // traded.
  const skipAt = parts[SKIPPED];
  writeOpacity(nodes.skipMark, skipped);
  writeAttr(
    nodes.skipMark,
    'transform',
    `translate(${fmt(skipAt.x)} ${fmt(skipAt.y)}) scale(${fmt(
      1 + 0.5 * swell(progress(t, tl.skip, SKIP_IN_MS * 2)),
    )})`,
  );
  writeOpacity(nodes.skipSlot, skipped);

  // The average comes in with the first fill and moves with each one after it.
  const averageY = averageAt(t, layout);
  const averageIn = progress(t, tl.hit(0), 300);
  writeAttr(nodes.average, 'y1', fmt(averageY));
  writeAttr(nodes.average, 'y2', fmt(averageY));
  writeAttr(
    nodes.average,
    'stroke-width',
    fmt(2 + 2 * swell(progress(t, tl.settle, SETTLE_MS))),
  );
  writeOpacity(nodes.average, averageIn);
  // Its name goes under it: the price climbs away over it on that side.
  writeStyle(nodes.averageNote, 'top', `${fmt(averageY + 11)}px`);
  writeOpacity(nodes.averageNote, averageIn);

  writeOpacity(nodes.bracket, amounts.bracket ?? 0);
  writeOpacity(nodes.bracketNote, amounts.bracket ?? 0);
  return twapDemoPhase(t);
}

// A small label over the stage. The frame loop fades it, so it starts
// hidden. Like the chart under it, it is kept from screen readers,
// which only fading would not do: the cells under the stage say what it shows.
function StageNote({
  noteRef,
  x,
  y,
  align = 'center',
  children,
}: {
  noteRef: (el: HTMLDivElement | null) => void;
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
        opacity: 0,
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </div>
  );
}

const NOTE_COLORS = {
  subdued: '$textSubdued',
  success: '$textSuccess',
  caution: '$textCaution',
} as const;

function NoteText({
  children,
  tone = 'subdued',
}: {
  children: ReactNode;
  tone?: keyof typeof NOTE_COLORS;
}) {
  return (
    <SizableText size="$bodyXsMedium" color={NOTE_COLORS[tone]}>
      {children}
    </SizableText>
  );
}

interface IStageTexts {
  interval: string;
  average: string;
  limit: string;
  tick: (index: number) => string;
}

function useStageTexts(intervalSeconds: number): IStageTexts {
  const intl = useIntl();
  return useMemo(
    () => ({
      interval: `${intl.formatMessage({
        id: ETranslations.swap_twap_every__title,
      })} ${formatTwapDuration(intl, intervalSeconds)}`,
      average: intl.formatMessage({
        id: ETranslations.swap_twap_avg_price__title,
      }),
      limit: intl.formatMessage({
        id: ETranslations.swap_twap_price_protection__title,
      }),
      tick: (index: number) =>
        index === 0
          ? intl.formatMessage({ id: ETranslations.swap_twap_intro_now__title })
          : `+${formatTwapDuration(intl, intervalSeconds * index)}`,
    }),
    [intl, intervalSeconds],
  );
}

function ChartStage({
  autoPlay,
  pinnedFeature,
  onPhase,
  onRunEnd,
  replay,
  entering,
  held,
  onReplay,
  texts,
}: {
  autoPlay: boolean;
  pinnedFeature: number | undefined;
  onPhase: (phase: number) => void;
  onRunEnd: (run: number) => void;
  replay: number;
  entering: boolean;
  held: boolean;
  onReplay: () => void;
  texts: IStageTexts;
}) {
  const colors = useStageColors();
  const reduced = usePrefersReducedMotion();
  const uid = useSvgId();
  const { host, setHost, width, height } = useStageSize();
  const layout = useMemo(
    () => (width > 0 && height > 0 ? layoutChart(width, height) : undefined),
    [width, height],
  );
  const [nodes] = useState(createChartNodes);

  useStageLoop<IChartScene>(
    {
      scene: layout ? { nodes, layout } : undefined,
      autoPlay,
      host,
      pinTarget: featureMoment(pinnedFeature),
      startT: entering ? CARD_START_MS - ENTER_PAUSE_MS : 0,
      held,
      restT: TWAP_DEMO_TIMELINE.rest,
      reduced,
      replay,
      onPhase,
      onRunEnd,
      // The time between two parts, while the pointer is on the pace.
      goals: { bracket: pinnedFeature === ETwapDemoPhase.Pace ? 1 : 0 },
    },
    drawChart,
  );

  const cutW = AMOUNT_W / PARTS;
  const skipPart = layout?.parts[SKIPPED];

  return (
    <div
      ref={setHost}
      data-testid="swap-intro-chart-stage"
      style={{
        position: 'relative',
        width: '100%',
        flex: '1 1 auto',
        minHeight: STAGE_MIN_H,
      }}
    >
      {layout && skipPart ? (
        // Out of the flow, so the drawing never holds the stage at the height
        // it was drawn for.
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{ display: 'block', position: 'absolute', left: 0, top: 0 }}
          aria-hidden
        >
          <PanelRect
            width={layout.width}
            height={layout.height}
            colors={colors}
          />
          <defs>
            <clipPath id={`${uid}-reveal`}>
              <rect
                ref={(el) => {
                  nodes.reveal = el;
                }}
                x={layout.x0}
                y={0}
                height={layout.height}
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
              y1={layout.axisY}
              y2={layout.axisY}
              strokeWidth={1}
              opacity={0}
              style={{ stroke: colors.line }}
            />
            <line
              ref={(el) => {
                nodes.limit = el;
              }}
              x1={layout.x0}
              y1={layout.limitY}
              y2={layout.limitY}
              strokeWidth={1.5}
              strokeDasharray="5 4"
              opacity={0}
              style={{ stroke: colors.caution }}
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
              strokeDasharray="4 4"
              strokeLinecap="round"
              opacity={0}
              style={{ stroke: colors.success }}
            />
            <circle
              ref={(el) => {
                nodes.head = el;
              }}
              r={3}
              opacity={0}
              style={{ fill: colors.text }}
            />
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
                x={layout.center - CARD_W / 2 + 0.75}
                y={layout.cardTop + 0.75}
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
                      ? layout.center - CARD_W / 2 + CARD_PAD
                      : layout.center + CARD_W / 2 - CARD_PAD - line.width
                  }
                  y={layout.cardTop + CARD_PAD + line.top}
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
              const x = layout.center - AMOUNT_W / 2 + cutW * (index + 1);
              const top = layout.amountMid - AMOUNT_H / 2;
              const bottom = layout.amountMid + AMOUNT_H / 2;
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
            <rect
              ref={(el) => {
                nodes.skipSlot = el;
              }}
              x={skipPart.x - layout.barW / 2 + 0.75}
              y={layout.barY + 0.75}
              width={layout.barW - 1.5}
              height={BAR_H - 1.5}
              rx={(BAR_H - 1.5) / 2}
              strokeWidth={1.5}
              strokeDasharray="3 2"
              opacity={0}
              style={{ fill: colors.panel, stroke: colors.caution }}
            />
            {layout.parts.map((part, index) => (
              <g key={index}>
                <rect
                  ref={(el) => {
                    nodes.partDots[index] = el;
                  }}
                  opacity={0}
                  style={{ fill: colors.lineStrong, stroke: colors.panel }}
                />
                {index === SKIPPED ? (
                  <g
                    ref={(el) => {
                      nodes.skipMark = el;
                    }}
                    opacity={0}
                  >
                    <circle r={DOT_R + 3} style={{ fill: colors.panel }} />
                    <path
                      d="M-4 -4 L4 4 M4 -4 L-4 4"
                      strokeWidth={2}
                      strokeLinecap="round"
                      style={{ stroke: colors.caution }}
                    />
                  </g>
                ) : (
                  <circle
                    ref={(el) => {
                      nodes.partFills[index] = el;
                    }}
                    cx={part.x}
                    cy={part.y}
                    strokeWidth={2}
                    opacity={0}
                    style={{ fill: colors.success, stroke: colors.panel }}
                  />
                )}
              </g>
            ))}
            <path
              ref={(el) => {
                nodes.bracket = el;
              }}
              d={`M ${fmt(layout.parts[0].x)} ${layout.axisY - 5} V ${
                layout.axisY
              } H ${fmt(layout.parts[1].x)} V ${layout.axisY - 5}`}
              fill="none"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0}
              style={{ stroke: colors.success }}
            />
          </g>
        </svg>
      ) : null}
      {layout && skipPart ? (
        <>
          {layout.parts.map((part, index) => (
            <StageNote
              key={`tick-${index}`}
              noteRef={(el) => {
                nodes.ticks[index] = el;
              }}
              x={part.x}
              y={layout.tickY}
            >
              <NoteText>{texts.tick(index)}</NoteText>
            </StageNote>
          ))}
          <StageNote
            noteRef={(el) => {
              nodes.averageNote = el;
            }}
            x={layout.x1}
            // The frame loop moves it with its line.
            y={0}
            align="right"
          >
            <NoteText tone="success">{texts.average}</NoteText>
          </StageNote>
          <StageNote
            noteRef={(el) => {
              nodes.limitNote = el;
            }}
            x={layout.x0 + 2}
            y={layout.limitY - 10}
            align="left"
          >
            <NoteText tone="caution">{texts.limit}</NoteText>
          </StageNote>
          <StageNote
            noteRef={(el) => {
              nodes.bracketNote = el;
            }}
            x={(layout.parts[0].x + layout.parts[1].x) / 2}
            y={layout.axisY - 12}
          >
            <NoteText tone="success">{texts.interval}</NoteText>
          </StageNote>
        </>
      ) : null}
      <StageCorner>
        {reduced ? null : <ReplayButton onPress={onReplay} />}
      </StageCorner>
    </div>
  );
}

export function TwapChartIntro({
  autoPlay: playsFirst,
  intervalSeconds,
}: IPreQuoteIntroProps & ITwapIntroOrder) {
  const intl = useIntl();
  const {
    autoPlay,
    replay,
    entering,
    held,
    playAgain,
    onRunEnd,
    pointedFeature,
    setHoveredFeature,
    setFocusedFeature,
    settledFeature,
  } = useIntroRuns('twap', playsFirst);
  const [phase, setPhase] = useState<number>(ETwapDemoPhase.Before);
  const features = useTwapFeatures();
  const texts = useStageTexts(intervalSeconds);

  return (
    <YStack
      flex={1}
      minHeight={CARD_MIN_H}
      p="$6"
      gap="$5"
      testID="swap-twap-intro"
    >
      <IntroTitle
        lines={[
          intl.formatMessage({
            id: ETranslations.swap_twap_intro_headline1__title,
          }),
          intl.formatMessage({
            id: ETranslations.swap_twap_intro_headline2__title,
          }),
        ]}
      />
      <ChartStage
        autoPlay={autoPlay}
        pinnedFeature={settledFeature}
        onPhase={setPhase}
        onRunEnd={onRunEnd}
        replay={replay}
        entering={entering}
        held={held}
        onReplay={playAgain}
        texts={texts}
      />
      <FeatureCells
        features={features}
        activeFeature={settledFeature ?? pointedFeature ?? phase}
        explainedFeature={settledFeature}
        onHoverFeature={setHoveredFeature}
        onFocusFeature={setFocusedFeature}
      />
    </YStack>
  );
}
