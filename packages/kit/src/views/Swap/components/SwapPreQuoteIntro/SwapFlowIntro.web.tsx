// The Swap & Bridge pre-quote card. Its demo follows one swap through the
// three features in the cells under it, in their order:
// - High liquidity: the swap asks every source at once, and all the links and
//   the quotes that come back light up together.
// - Smart routing: the best quote, the second one, stays lit while the others
//   turn gray.
// - MEV protection: the route goes on from it to a shield, and only past the
//   shield to the check that ends the swap.
// The cell of the feature the demo is at lights up with it. The bars carry no
// amounts: they show how quotes are compared, not what a quote will be.
import { useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  FeatureCells,
  FeatureMark,
  ReplayButton,
  useIntroRuns,
  usePrefersReducedMotion,
  useSwapFeatures,
} from './introParts.web';
import {
  DISSOLVE_MS,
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

import type { IStageClock, IStageColors } from './introStage.web';
import type { IPreQuoteIntroProps } from './types';

// The stage fills what the card leaves it, and is never shorter than this.
const STAGE_MIN_H = 132;
const NODE_R = 22;
const BAR_H = 8;
// How far the glow around a lit bar reaches.
const HALO = 4;
// As large as the circle of the MEV Shield cell, which it repeats.
const SHIELD_SIZE = 28;
const CHECK_SCALE = 0.85;

// The swap fades in on its own once a replay's still of the old moment has
// faded out, so it comes in on an empty panel rather than dipping and coming
// back in place.
const SOURCE_IN_START_MS = DISSOLVE_MS;
const SOURCE_IN_MS = 360;
// High Liquidity: all the links draw out together, all the quotes come back,
// and everything stays lit for a moment.
const ASK_MS = 500;
const ANSWER_DELAY_MS = 150;
const ARRIVE_MS = 200;
const GROW_MS = 600;
const LIQUIDITY_HOLD_MS = 1400;
// A light runs along every link at once, this many times.
const BEATS = 2;
const BEAT_GAP_MS = 1300;
const SPARK_MS = 800;
const RIPPLE_MS = 900;
// Smart Routing: the best quote is picked, and stays alone for a moment.
const PICK_MS = 420;
const ROUTING_HOLD_MS = 1300;
// MEV Shield: the route reaches the shield, rests there, and goes on.
const TO_SHIELD_MS = 320;
const SHIELD_IN_MS = 280;
const SHIELD_HOLD_MS = 1100;
const TO_RESULT_MS = 380;
const CHECK_MS = 320;
// The demo rests this long after the route lands, once everything has
// settled, the last ripple included.
const REST_AFTER_MS = RIPPLE_MS;

// Relative output of the quotes; the second one is the best.
const QUOTES = [0.86, 1, 0.78, 0.93];
const BEST = 1;

// How lit the links and the bars are while all of them are.
const GLOW = 0.5;
const GLOW_BEAT = 0.5;
// How far the other quotes step back once the best is picked.
const STEP_BACK = 0.45;

// The moments of the demo, as the stage reports them. The first three are the
// places of their features in the cells.
export enum ESwapDemoPhase {
  Before = -1,
  Liquidity = 0,
  Routing = 1,
  Shield = 2,
  Done = 3,
}

const SWAP_ARROWS_PATH =
  'M-9 -4.5 H8 M4 -8.5 L8 -4.5 L4 -0.5 M9 4.5 H-8 M-4 0.5 L-8 4.5 L-4 8.5';
const CHECK_PATH = 'M-7.5 0.5 L-2.5 5.5 L8 -5.5';

interface IPoint {
  x: number;
  y: number;
}

// An S-shaped link between two points that leaves and arrives level.
function linkPath(from: IPoint, to: IPoint) {
  const mid = (from.x + to.x) / 2;
  return `M ${fmt(from.x)} ${fmt(from.y)} C ${fmt(mid)} ${fmt(from.y)} ${fmt(
    mid,
  )} ${fmt(to.y)} ${fmt(to.x)} ${fmt(to.y)}`;
}

function layoutStage(width: number, height: number) {
  const mid = height / 2;
  const source = { x: 22 + NODE_R, y: mid };
  const result = { x: width - 22 - NODE_R, y: mid };
  // The rows spread out with the stage, up to a point.
  const rowGap = Math.min(38, Math.max(22, (height - 64) / QUOTES.length));
  const rows = QUOTES.map(
    (_, index) => mid + (index - (QUOTES.length - 1) / 2) * rowGap,
  );
  // Links, quotes and route share the room between the two nodes.
  const linkFrom = { x: source.x + NODE_R + 3, y: mid };
  const routeEnd = { x: result.x - NODE_R - 3, y: mid };
  const span = routeEnd.x - linkFrom.x;
  const dotX = linkFrom.x + span * 0.27;
  const barX = dotX + 9;
  const barMax = span * 0.34;
  const routeStart = { x: barX + barMax * QUOTES[BEST] + 6, y: rows[BEST] };
  // The shield sits level with the best quote, halfway to the result.
  const shield = { x: (routeStart.x + routeEnd.x) / 2, y: rows[BEST] };
  const shieldReach = SHIELD_SIZE / 2 + 3;
  return {
    width,
    height,
    source,
    result,
    rows,
    dotX,
    barX,
    bars: QUOTES.map((value) => barMax * value),
    links: rows.map((y) => linkPath(linkFrom, { x: dotX - 6, y })),
    shield,
    toShield: linkPath(routeStart, {
      x: shield.x - shieldReach,
      y: shield.y,
    }),
    toResult: linkPath({ x: shield.x + shieldReach, y: shield.y }, routeEnd),
  };
}

type IStageLayout = ReturnType<typeof layoutStage>;

export function swapDemoTimeline() {
  const ask = SOURCE_IN_START_MS + SOURCE_IN_MS + 100;
  const back = ask + ASK_MS + ANSWER_DELAY_MS;
  const pick = back + GROW_MS + LIQUIDITY_HOLD_MS;
  const guard = pick + ROUTING_HOLD_MS;
  const shieldIn = guard + TO_SHIELD_MS - 60;
  const finish = shieldIn + SHIELD_HOLD_MS;
  const done = finish + TO_RESULT_MS;
  return {
    ask,
    back,
    pick,
    guard,
    shieldIn,
    finish,
    done,
    rest: done + REST_AFTER_MS,
  };
}

type IStageTimeline = ReturnType<typeof swapDemoTimeline>;

export function swapDemoPhase(t: number, tl: IStageTimeline): ESwapDemoPhase {
  if (t < tl.ask) {
    return ESwapDemoPhase.Before;
  }
  if (t < tl.pick) {
    return ESwapDemoPhase.Liquidity;
  }
  if (t < tl.guard) {
    return ESwapDemoPhase.Routing;
  }
  return t < tl.done ? ESwapDemoPhase.Shield : ESwapDemoPhase.Done;
}

// Where the demo rests while the pointer is on a feature's cell: the last
// moment of the feature, with all of it shown.
function featureMoment(feature: number | undefined, tl: IStageTimeline) {
  switch (feature) {
    case ESwapDemoPhase.Liquidity:
      return tl.pick - 1;
    case ESwapDemoPhase.Routing:
      return tl.guard - 1;
    case ESwapDemoPhase.Shield:
      return tl.finish - 1;
    default:
      return undefined;
  }
}

interface IStageNodes {
  content: SVGGElement | null;
  source: SVGGElement | null;
  sourceLit: SVGCircleElement | null;
  ripples: Array<SVGCircleElement | null>;
  // One of each per quote.
  links: Array<SVGPathElement | null>;
  linkLit: Array<SVGPathElement | null>;
  sparks: Array<SVGPathElement | null>;
  dots: Array<SVGCircleElement | null>;
  dotLit: Array<SVGCircleElement | null>;
  bars: Array<SVGRectElement | null>;
  barLit: Array<SVGRectElement | null>;
  halos: Array<SVGRectElement | null>;
  toShield: SVGPathElement | null;
  shield: HTMLDivElement | null;
  shieldRipple: SVGCircleElement | null;
  toResult: SVGPathElement | null;
  result: SVGGElement | null;
  resultRipple: SVGCircleElement | null;
  check: SVGPathElement | null;
}

function createStageNodes(): IStageNodes {
  return {
    content: null,
    source: null,
    sourceLit: null,
    ripples: [],
    links: [],
    linkLit: [],
    sparks: [],
    dots: [],
    dotLit: [],
    bars: [],
    barLit: [],
    halos: [],
    toShield: null,
    shield: null,
    shieldRipple: null,
    toResult: null,
    result: null,
    resultRipple: null,
    check: null,
  };
}

interface IStageScene {
  nodes: IStageNodes;
  layout: IStageLayout;
  timeline: IStageTimeline;
}

// A ring that leaves a node's edge and fades as it spreads.
function drawRipple(
  ring: SVGCircleElement | null | undefined,
  radius: number,
  t: number,
  start: number,
) {
  const p = progress(t, start, RIPPLE_MS);
  writeAttr(ring, 'r', fmt(radius + 14 * easeOutCubic(p)));
  writeOpacity(ring, p > 0 ? 0.5 * (1 - p) : 0);
}

// Draws a path out from its start. A positive offset hides it from its end.
function drawOut(path: SVGPathElement | null | undefined, amount: number) {
  writeAttr(path, 'stroke-dashoffset', fmt(1 - amount));
  writeOpacity(path, amount > 0 ? 1 : 0);
}

// A node that pops in: it grows to its size and a little over it, and back.
function popScale(t: number, start: number, landed: number) {
  return (
    blend(0.6, 1, easeOutCubic(landed)) +
    0.16 * swell(progress(t, start, SHIELD_IN_MS * 2))
  );
}

const SPARK_LENGTH = 0.28;

function drawStage(scene: IStageScene, clock: IStageClock): number {
  const { nodes, layout, timeline: tl } = scene;
  const { t } = clock;
  writeOpacity(nodes.content, runFade(t));

  // The swap comes in, and swells a little as it asks.
  writeOpacity(
    nodes.source,
    easeInOutCubic(progress(t, SOURCE_IN_START_MS, SOURCE_IN_MS)),
  );
  writeAttr(
    nodes.source,
    'transform',
    `translate(${fmt(layout.source.x)} ${fmt(layout.source.y)}) scale(${fmt(
      1 + 0.16 * swell(progress(t, tl.ask - 120, 520)),
    )})`,
  );
  nodes.ripples.forEach((ring, beat) =>
    drawRipple(ring, NODE_R, t, tl.ask + beat * BEAT_GAP_MS),
  );

  // It asks every source at once: the links draw out together and the quotes
  // come back together, all of them lit, and lit a little more on each beat.
  const asked = easeInOutCubic(progress(t, tl.ask, ASK_MS));
  const arrived = progress(t, tl.back, ARRIVE_MS);
  const grown = easeOutCubic(progress(t, tl.back, GROW_MS));
  let beat = 0;
  for (let index = 0; index < BEATS; index += 1) {
    beat += swell(progress(t, tl.ask + index * BEAT_GAP_MS, BEAT_GAP_MS));
  }
  const glow = clamp01(GLOW + GLOW_BEAT * beat);
  // Then the best is picked, and the others turn gray and step back.
  const picked = easeInOutCubic(progress(t, tl.pick, PICK_MS));
  writeOpacity(nodes.sourceLit, glow * asked * (1 - picked));

  QUOTES.forEach((_, index) => {
    const best = index === BEST;
    const lit = best ? blend(glow, 1, picked) : glow * (1 - picked);
    const kept = best ? 1 : 1 - STEP_BACK * picked;
    writeAttr(nodes.links[index], 'stroke-dashoffset', fmt(1 - asked));
    writeOpacity(nodes.links[index], kept);
    writeAttr(nodes.linkLit[index], 'stroke-dashoffset', fmt(1 - asked));
    writeOpacity(nodes.linkLit[index], lit);

    // A light runs along every link on each beat, and along the best one
    // again as it is picked.
    const starts = Array.from(
      { length: BEATS },
      (_unused, n) => tl.ask + n * BEAT_GAP_MS,
    );
    if (best) {
      starts.push(tl.pick);
    }
    const run = starts
      .map((start) => progress(t, start, SPARK_MS))
      .find((p) => p > 0 && p < 1);
    writeAttr(
      nodes.sparks[index],
      'stroke-dashoffset',
      fmt(SPARK_LENGTH - (1 + SPARK_LENGTH) * (run ?? 0)),
    );
    writeOpacity(
      nodes.sparks[index],
      run === undefined ? 0 : Math.sin(Math.PI * run),
    );

    const width = Math.max(0.01, layout.bars[index] * grown);
    writeOpacity(nodes.dots[index], arrived * kept);
    writeOpacity(nodes.dotLit[index], arrived * lit);
    writeAttr(nodes.bars[index], 'width', fmt(width));
    writeOpacity(nodes.bars[index], arrived * kept);
    writeAttr(nodes.barLit[index], 'width', fmt(width));
    writeOpacity(nodes.barLit[index], arrived * lit);
    // The glow around the bars lasts while all are lit; the best one's swells
    // once more as it is picked.
    writeAttr(nodes.halos[index], 'width', fmt(width + HALO * 2));
    writeOpacity(
      nodes.halos[index],
      arrived *
        0.2 *
        (glow * (1 - picked) +
          (best ? 2 * swell(progress(t, tl.pick, PICK_MS * 2)) : 0)),
    );
  });

  // The route leaves the best quote for the shield, which pops in as it
  // lands.
  drawOut(nodes.toShield, easeInOutCubic(progress(t, tl.guard, TO_SHIELD_MS)));
  const shielded = progress(t, tl.shieldIn, SHIELD_IN_MS);
  writeStyle(
    nodes.shield,
    'transform',
    `translate(${fmt(layout.shield.x - SHIELD_SIZE / 2)}px, ${fmt(
      layout.shield.y - SHIELD_SIZE / 2,
    )}px) scale(${fmt(popScale(t, tl.shieldIn, shielded))})`,
  );
  // It sits over the SVG, so it fades along with the drawing.
  writeOpacity(nodes.shield, shielded * runFade(t));
  drawRipple(nodes.shieldRipple, SHIELD_SIZE / 2, t, tl.shieldIn + 60);

  // Past the shield it goes on to the result, and the check draws itself.
  drawOut(nodes.toResult, easeInOutCubic(progress(t, tl.finish, TO_RESULT_MS)));
  const landed = progress(t, tl.done - 80, 240);
  writeAttr(
    nodes.result,
    'transform',
    `scale(${fmt(popScale(t, tl.done - 80, landed))})`,
  );
  writeOpacity(nodes.result, landed);
  drawOut(nodes.check, easeOutCubic(progress(t, tl.done + 40, CHECK_MS)));
  drawRipple(nodes.resultRipple, NODE_R, t, tl.done - 40);

  return swapDemoPhase(t, tl);
}

// The source: a round node with a glyph, whose edge lights up while it asks.
// The frame loop places it and fades it in, so it starts hidden.
function SourceNode({
  colors,
  nodeRef,
  litRef,
}: {
  colors: IStageColors;
  nodeRef: (el: SVGGElement | null) => void;
  litRef: (el: SVGCircleElement | null) => void;
}) {
  return (
    <g ref={nodeRef} opacity={0}>
      <circle
        r={NODE_R}
        strokeWidth={1}
        style={{ fill: colors.bg, stroke: colors.line }}
      />
      <circle
        ref={litRef}
        r={NODE_R}
        fill="none"
        strokeWidth={2}
        opacity={0}
        style={{ stroke: colors.success }}
      />
      <path
        d={SWAP_ARROWS_PATH}
        transform="scale(0.9)"
        fill="none"
        strokeWidth={2 / 0.9}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: colors.iconSubdued }}
      />
    </g>
  );
}

// The result: a green check, hidden until the route lands; the frame loop
// pops it in and draws the check.
function ResultNode({
  x,
  y,
  colors,
  popRef,
  checkRef,
}: {
  x: number;
  y: number;
  colors: IStageColors;
  popRef: (el: SVGGElement | null) => void;
  checkRef: (el: SVGPathElement | null) => void;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g ref={popRef} opacity={0}>
        <circle r={NODE_R} style={{ fill: colors.success }} />
        <path
          ref={checkRef}
          d={CHECK_PATH}
          transform={`scale(${CHECK_SCALE})`}
          pathLength={1}
          strokeDasharray="1 2"
          fill="none"
          strokeWidth={2 / CHECK_SCALE}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0}
          style={{ stroke: colors.onSuccess }}
        />
      </g>
    </g>
  );
}

// The MEV Shield cell's mark on the route, laid over the stage; the frame
// loop places it.
function ShieldMark({
  markRef,
}: {
  markRef: (el: HTMLDivElement | null) => void;
}) {
  return (
    <div
      ref={markRef}
      aria-hidden
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: SHIELD_SIZE,
        height: SHIELD_SIZE,
        opacity: 0,
        pointerEvents: 'none',
      }}
    >
      <FeatureMark icon="Shield2CheckSolid" />
    </div>
  );
}

function FlowStage({
  autoPlay,
  pinnedFeature,
  onPhase,
  onRunEnd,
  replay,
  entering,
  held,
  onReplay,
}: {
  autoPlay: boolean;
  pinnedFeature: number | undefined;
  onPhase: (phase: number) => void;
  onRunEnd: (run: number) => void;
  replay: number;
  entering: boolean;
  held: boolean;
  onReplay: () => void;
}) {
  const colors = useStageColors();
  const reduced = usePrefersReducedMotion();
  const { host, setHost, width, height } = useStageSize();
  const layout = useMemo(
    () => (width > 0 && height > 0 ? layoutStage(width, height) : undefined),
    [width, height],
  );
  const timeline = useMemo(() => swapDemoTimeline(), []);
  const [nodes] = useState(createStageNodes);

  useStageLoop<IStageScene>(
    {
      scene: layout ? { nodes, layout, timeline } : undefined,
      autoPlay,
      host,
      pinTarget: featureMoment(pinnedFeature, timeline),
      startT: entering ? SOURCE_IN_START_MS - ENTER_PAUSE_MS : 0,
      held,
      restT: timeline.rest,
      reduced,
      replay,
      onPhase,
      onRunEnd,
      goals: {},
    },
    drawStage,
  );

  return (
    <div
      ref={setHost}
      data-testid="swap-intro-flow-stage"
      style={{
        position: 'relative',
        width: '100%',
        flex: '1 1 auto',
        minHeight: STAGE_MIN_H,
      }}
    >
      {layout ? (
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
          <g
            ref={(el) => {
              nodes.content = el;
            }}
            opacity={0}
          >
            {layout.links.map((link, index) => (
              <g key={`link-${index}`} fill="none">
                <path
                  ref={(el) => {
                    nodes.links[index] = el;
                  }}
                  d={link}
                  pathLength={1}
                  strokeDasharray="1 2"
                  strokeWidth={1.5}
                  opacity={0}
                  style={{ stroke: colors.line }}
                />
                <path
                  ref={(el) => {
                    nodes.linkLit[index] = el;
                  }}
                  d={link}
                  pathLength={1}
                  strokeDasharray="1 2"
                  strokeWidth={2}
                  opacity={0}
                  style={{ stroke: colors.success }}
                />
                <path
                  ref={(el) => {
                    nodes.sparks[index] = el;
                  }}
                  d={link}
                  pathLength={1}
                  strokeDasharray={`${SPARK_LENGTH} 2`}
                  strokeWidth={3}
                  strokeLinecap="round"
                  opacity={0}
                  style={{ stroke: colors.success }}
                />
              </g>
            ))}
            {layout.rows.map((y, index) => (
              <g key={`quote-${index}`}>
                <rect
                  ref={(el) => {
                    nodes.halos[index] = el;
                  }}
                  x={layout.barX - HALO}
                  y={y - BAR_H / 2 - HALO}
                  height={BAR_H + HALO * 2}
                  rx={BAR_H / 2 + HALO}
                  opacity={0}
                  style={{ fill: colors.success }}
                />
                <circle
                  ref={(el) => {
                    nodes.dots[index] = el;
                  }}
                  cx={layout.dotX}
                  cy={y}
                  r={3}
                  opacity={0}
                  style={{ fill: colors.lineStrong }}
                />
                <circle
                  ref={(el) => {
                    nodes.dotLit[index] = el;
                  }}
                  cx={layout.dotX}
                  cy={y}
                  r={3}
                  opacity={0}
                  style={{ fill: colors.success }}
                />
                <rect
                  ref={(el) => {
                    nodes.bars[index] = el;
                  }}
                  x={layout.barX}
                  y={y - BAR_H / 2}
                  height={BAR_H}
                  rx={BAR_H / 2}
                  opacity={0}
                  style={{ fill: colors.line }}
                />
                <rect
                  ref={(el) => {
                    nodes.barLit[index] = el;
                  }}
                  x={layout.barX}
                  y={y - BAR_H / 2}
                  height={BAR_H}
                  rx={BAR_H / 2}
                  opacity={0}
                  style={{ fill: colors.success }}
                />
              </g>
            ))}
            {[layout.toShield, layout.toResult].map((path, index) => (
              <path
                key={`route-${index}`}
                ref={(el) => {
                  if (index === 0) {
                    nodes.toShield = el;
                  } else {
                    nodes.toResult = el;
                  }
                }}
                d={path}
                pathLength={1}
                strokeDasharray="1 2"
                fill="none"
                strokeWidth={2}
                strokeLinecap="round"
                opacity={0}
                style={{ stroke: colors.success }}
              />
            ))}
            {Array.from({ length: BEATS }, (_, index) => (
              <circle
                key={`ripple-${index}`}
                ref={(el) => {
                  nodes.ripples[index] = el;
                }}
                cx={layout.source.x}
                cy={layout.source.y}
                fill="none"
                strokeWidth={1.5}
                opacity={0}
                style={{ stroke: colors.success }}
              />
            ))}
            <circle
              ref={(el) => {
                nodes.shieldRipple = el;
              }}
              cx={layout.shield.x}
              cy={layout.shield.y}
              fill="none"
              strokeWidth={1.5}
              opacity={0}
              style={{ stroke: colors.success }}
            />
            <circle
              ref={(el) => {
                nodes.resultRipple = el;
              }}
              cx={layout.result.x}
              cy={layout.result.y}
              fill="none"
              strokeWidth={1.5}
              opacity={0}
              style={{ stroke: colors.success }}
            />
            <SourceNode
              colors={colors}
              nodeRef={(el) => {
                nodes.source = el;
              }}
              litRef={(el) => {
                nodes.sourceLit = el;
              }}
            />
            <ResultNode
              x={layout.result.x}
              y={layout.result.y}
              colors={colors}
              popRef={(el) => {
                nodes.result = el;
              }}
              checkRef={(el) => {
                nodes.check = el;
              }}
            />
          </g>
        </svg>
      ) : null}
      {layout ? (
        <ShieldMark
          markRef={(el) => {
            nodes.shield = el;
          }}
        />
      ) : null}
      <StageCorner>
        {reduced ? null : <ReplayButton onPress={onReplay} />}
      </StageCorner>
    </div>
  );
}

export function SwapFlowIntro({ autoPlay: playsFirst }: IPreQuoteIntroProps) {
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
  } = useIntroRuns('swap', playsFirst);
  const [phase, setPhase] = useState<number>(ESwapDemoPhase.Before);
  const features = useSwapFeatures();

  return (
    <YStack flex={1} p="$6" gap="$5" testID="swap-provider-intro">
      <IntroTitle
        lines={[
          intl.formatMessage({
            id: ETranslations.swap_provider_panel_title_line1,
          }),
          intl.formatMessage({
            id: ETranslations.swap_provider_panel_title_line2,
          }),
        ]}
      />
      <FlowStage
        autoPlay={autoPlay}
        pinnedFeature={settledFeature}
        onPhase={setPhase}
        onRunEnd={onRunEnd}
        replay={replay}
        entering={entering}
        held={held}
        onReplay={playAgain}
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
