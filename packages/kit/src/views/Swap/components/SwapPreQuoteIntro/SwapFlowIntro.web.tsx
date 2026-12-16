// The Swap & Bridge pre-quote card: the swap fades in and asks six sources
// at once, its links drawing out to all of them together, and six quotes come
// back. Two fail a check and drop out, the other four close up, and the best
// one, the second, earns a medal and links through to the result, which shows
// only once the link lands. The bars carry no amounts: they show how quotes
// are compared, not what a quote will be.
import { useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { Icon, XStack, YStack } from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ESpotlightTour } from '@onekeyhq/shared/src/spotlight';

import {
  CollapsibleCaption,
  FadeSwapText,
  FeaturesOrSteps,
  INTRO_MIN_HEIGHT,
  IntroHeader,
  ReplayButton,
  useCollapseLayout,
  useIntroRuns,
  usePrefersReducedMotion,
  useSettledValue,
  useSwapFeatures,
  useSwapIntroSteps,
} from './introParts.web';
import {
  DISSOLVE_MS,
  PanelRect,
  StageCorner,
  blend,
  easeInOutCubic,
  easeOutCubic,
  fmt,
  progress,
  runFade,
  swell,
  useStageColors,
  useStageLoop,
  useStageWidth,
  writeAttr,
  writeOpacity,
  writeStyle,
} from './introStage.web';

import type { ICaption, IStageClock, IStageColors } from './introStage.web';

const STAGE_H = 140;
const NODE_R = 20;
const ROW_GAP = 22;
const BAR_H = 6;
// The six quotes first stand this far apart, before two drop out and the
// rest close up into their rows.
const SLOT_GAP = 20;

const INTRO_MS = 700;
// The swap fades in on its own once a replay's still of the old moment has
// faded out, so it comes in on an empty panel rather than dipping and coming
// back in place.
const SOURCE_IN_START_MS = DISSOLVE_MS;
const SOURCE_IN_MS = 360;
// The swap asks every source at once: all its links draw out together. A
// moment after they land, all the quotes come back and their bars grow.
const ASK_MS = 500;
const ANSWER_DELAY_MS = 150;
const ARRIVE_MS = 200;
const GROW_MS = 700;
// The quotes that fail a check dim, then drop out, and the rest close up.
const DIM_MS = 240;
const DROP_MS = 220;
const CLOSE_MS = 380;
const ROUTE_MS = 480;
// The best quote's medal, and the space around it.
const MEDAL_SIZE = 16;
const MEDAL_GAP = 4;
// The demo rests this long after the route lands, once everything has
// settled.
const REST_AFTER_MS = 600;

// Relative output of the four quotes that pass; the second one is the best.
const SAMPLE_QUOTES = [0.86, 1, 0.78, 0.93];
const BEST = 1;

interface IAskedQuote {
  // Relative output.
  value: number;
  // Its place in SAMPLE_QUOTES, for the ones that pass.
  pass?: number;
}

// The quotes that come back, top to bottom; the two with no place in
// SAMPLE_QUOTES fail a check.
const QUOTES: IAskedQuote[] = [
  { value: SAMPLE_QUOTES[0], pass: 0 },
  { value: 0.62 },
  { value: SAMPLE_QUOTES[1], pass: 1 },
  { value: SAMPLE_QUOTES[2], pass: 2 },
  { value: 0.7 },
  { value: SAMPLE_QUOTES[3], pass: 3 },
];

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

function layoutStage(width: number) {
  const mid = STAGE_H / 2;
  const source = { x: 22 + NODE_R, y: mid };
  const result = { x: width - 22 - NODE_R, y: mid };
  const rows = SAMPLE_QUOTES.map(
    (_, index) => mid + (index - (SAMPLE_QUOTES.length - 1) / 2) * ROW_GAP,
  );
  const slots = QUOTES.map(
    (_, index) => mid + (index - (QUOTES.length - 1) / 2) * SLOT_GAP,
  );
  const barMax = Math.min(120, (result.x - source.x) * 0.38);
  const center = (source.x + result.x) / 2;
  const dotX = center - barMax / 2 - 8;
  const barX = dotX + 8;
  const bars = SAMPLE_QUOTES.map((value) => barMax * value);
  // The link from the swap to a quote at this height.
  const linkFrom = { x: source.x + NODE_R + 3, y: mid };
  const linkTo = (y: number) => linkPath(linkFrom, { x: dotX - 6, y });
  // The best has its medal right after its bar; the route leaves past it.
  const routeStart = (index: number) => ({
    x: barX + bars[index] + (index === BEST ? MEDAL_SIZE + MEDAL_GAP * 2 : 6),
    y: rows[index],
  });
  const routeEnd = { x: result.x - NODE_R - 3, y: mid };
  return {
    width,
    source,
    result,
    rows,
    slots,
    barMax,
    dotX,
    barX,
    bars,
    linkTo,
    routeStart,
    routeEnd,
  };
}

type IStageLayout = ReturnType<typeof layoutStage>;

function stageTimeline() {
  const ask = INTRO_MS + 100;
  const back = ask + ASK_MS + ANSWER_DELAY_MS;
  // When every bar has grown; the check starts a moment later.
  const compared = back + GROW_MS;
  const dim = compared + 150;
  const drop = dim + DIM_MS + 260;
  const close = drop + DROP_MS - 60;
  const pick = close + CLOSE_MS + 200;
  const done = pick + 120 + ROUTE_MS;
  return {
    ask,
    back,
    compared,
    dim,
    drop,
    close,
    pick,
    done,
    rest: done + REST_AFTER_MS,
  };
}

type IStageTimeline = ReturnType<typeof stageTimeline>;

interface IStageNodes {
  content: SVGGElement | null;
  source: SVGGElement | null;
  focus: SVGCircleElement | null;
  result: SVGGElement | null;
  route: SVGPathElement | null;
  // One link, dot and bar per quote in QUOTES.
  links: Array<SVGPathElement | null>;
  dots: Array<SVGCircleElement | null>;
  bars: Array<SVGRectElement | null>;
  // One of each per quote that passes, in SAMPLE_QUOTES order.
  linkLit: Array<SVGPathElement | null>;
  barLit: Array<SVGRectElement | null>;
  barHover: Array<SVGRectElement | null>;
  medal: HTMLDivElement | null;
  medalLit: HTMLDivElement | null;
}

function createStageNodes(): IStageNodes {
  return {
    content: null,
    source: null,
    focus: null,
    result: null,
    route: null,
    links: [],
    dots: [],
    bars: [],
    linkLit: [],
    barLit: [],
    barHover: [],
    medal: null,
    medalLit: null,
  };
}

interface IStageScene {
  nodes: IStageNodes;
  layout: IStageLayout;
  timeline: IStageTimeline;
}

function drawStage(scene: IStageScene, clock: IStageClock): number {
  const { nodes, layout, timeline: tl } = scene;
  const { t, amounts } = clock;
  writeOpacity(nodes.content, runFade(t));
  // The swap comes in first, before it asks.
  writeOpacity(
    nodes.source,
    easeInOutCubic(progress(t, SOURCE_IN_START_MS, SOURCE_IN_MS)),
  );
  writeOpacity(nodes.focus, amounts.focus ?? 0);

  // The swap asks every source at once, and all the quotes come back
  // together.
  const asked = easeInOutCubic(progress(t, tl.ask, ASK_MS));
  const arrived = progress(t, tl.back, ARRIVE_MS);
  const grown = easeOutCubic(progress(t, tl.back, GROW_MS));
  // Then the ones that fail a check dim and drop out, and the rest close up
  // into their rows.
  const failed =
    (1 - 0.7 * easeInOutCubic(progress(t, tl.dim, DIM_MS))) *
    (1 - progress(t, tl.drop, DROP_MS));
  const closed = easeInOutCubic(progress(t, tl.close, CLOSE_MS));
  const picked = progress(t, tl.pick, 300);

  QUOTES.forEach((quote, index) => {
    let y = layout.slots[index];
    if (quote.pass !== undefined) {
      y = blend(y, layout.rows[quote.pass], closed);
    }
    const kept = quote.pass === undefined ? failed : 1;
    // Its link draws out from the swap, then goes wherever the quote goes.
    // A positive offset draws the dash from the start.
    const link = layout.linkTo(y);
    writeAttr(nodes.links[index], 'd', link);
    writeAttr(nodes.links[index], 'stroke-dashoffset', fmt(1 - asked));
    writeOpacity(nodes.links[index], kept);
    const shown = arrived * kept;
    const barY = fmt(y - BAR_H / 2);
    const width = fmt(Math.max(0.01, layout.barMax * quote.value * grown));
    writeAttr(nodes.dots[index], 'cy', fmt(y));
    writeOpacity(nodes.dots[index], shown);
    writeAttr(nodes.bars[index], 'y', barY);
    writeAttr(nodes.bars[index], 'width', width);
    if (quote.pass === undefined) {
      writeOpacity(nodes.bars[index], shown);
      return;
    }
    const pass = quote.pass;
    const chosen = amounts[`chosen${pass}`] ?? 0;
    const hovered = amounts[`hover${pass}`] ?? 0;
    // The others step back once one is picked, unless pointed at.
    writeOpacity(
      nodes.bars[index],
      shown * (1 - 0.45 * picked * (1 - chosen) * (1 - hovered)),
    );
    writeAttr(nodes.linkLit[pass], 'd', link);
    writeOpacity(nodes.linkLit[pass], picked * chosen);
    writeAttr(nodes.barLit[pass], 'y', barY);
    writeAttr(nodes.barLit[pass], 'width', width);
    writeOpacity(nodes.barLit[pass], picked * chosen);
    writeAttr(nodes.barHover[pass], 'y', barY);
    writeAttr(nodes.barHover[pass], 'width', width);
    writeOpacity(nodes.barHover[pass], hovered * (1 - picked * chosen));
  });
  // The best keeps its medal; it is green while it is the chosen one.
  const best = layout.routeStart(BEST);
  const medalIn = progress(t, tl.pick, 260);
  const medalScale = medalIn * (1 + 0.3 * swell(progress(t, tl.pick, 460)));
  writeStyle(
    nodes.medal,
    'transform',
    `translate(${fmt(best.x - MEDAL_GAP - MEDAL_SIZE)}px, ${fmt(
      best.y - MEDAL_SIZE / 2,
    )}px) scale(${fmt(medalScale)})`,
  );
  // It sits over the SVG, so it fades along with the drawing.
  writeOpacity(nodes.medal, medalIn * runFade(t));
  writeOpacity(nodes.medalLit, amounts[`chosen${BEST}`] ?? 0);
  // The route leaves whichever bar is chosen and slides when that changes.
  const from = {
    x: amounts.routeX ?? best.x,
    y: amounts.routeY ?? best.y,
  };
  writeAttr(nodes.route, 'd', linkPath(from, layout.routeEnd));
  const routed = easeInOutCubic(progress(t, tl.pick + 120, ROUTE_MS));
  writeAttr(nodes.route, 'stroke-dashoffset', fmt(1 - routed));
  writeOpacity(nodes.route, routed > 0 ? 1 : 0);
  // The result's check shows only once the route lands, with a small pop.
  const landed = progress(t, tl.done - 80, 240);
  writeAttr(
    nodes.result,
    'transform',
    `scale(${fmt(
      blend(0.6, 1, easeOutCubic(landed)) +
        0.12 * swell(progress(t, tl.done - 80, 520)),
    )})`,
  );
  writeOpacity(nodes.result, landed);

  if (t < INTRO_MS) {
    return 0;
  }
  return t < tl.pick ? 1 : 2;
}

// The source: a round node with a glyph, and a focus ring that marks it while
// its step is pointed at. The frame loop fades it in, so it starts hidden.
function SourceNode({
  x,
  y,
  glyph,
  glyphScale,
  colors,
  nodeRef,
  focusRef,
}: {
  x: number;
  y: number;
  glyph: string;
  glyphScale: number;
  colors: IStageColors;
  nodeRef: (el: SVGGElement | null) => void;
  focusRef: (el: SVGCircleElement | null) => void;
}) {
  return (
    <g ref={nodeRef} transform={`translate(${x} ${y})`} opacity={0}>
      <circle
        ref={focusRef}
        r={NODE_R + 6}
        fill="none"
        strokeWidth={2}
        opacity={0}
        style={{ stroke: colors.success }}
      />
      <circle
        r={NODE_R}
        strokeWidth={1}
        style={{ fill: colors.bg, stroke: colors.line }}
      />
      <path
        d={glyph}
        transform={`scale(${glyphScale})`}
        fill="none"
        strokeWidth={2 / glyphScale}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ stroke: colors.iconSubdued }}
      />
    </g>
  );
}

// The result: a green check, hidden until the route lands; the frame loop
// pops it in.
function ResultNode({
  x,
  y,
  colors,
  popRef,
}: {
  x: number;
  y: number;
  colors: IStageColors;
  popRef: (el: SVGGElement | null) => void;
}) {
  const glyphScale = 0.8;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g ref={popRef} opacity={0}>
        <circle r={NODE_R} style={{ fill: colors.success }} />
        <path
          d={CHECK_PATH}
          transform={`scale(${glyphScale})`}
          fill="none"
          strokeWidth={2 / glyphScale}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ stroke: colors.onSuccess }}
        />
      </g>
    </g>
  );
}

// The best quote's medal, laid over the stage; the frame loop places it. The
// lit copy turns it green.
function MedalMark({
  markRef,
  litRef,
}: {
  markRef: (el: HTMLDivElement | null) => void;
  litRef: (el: HTMLDivElement | null) => void;
}) {
  return (
    <div
      ref={markRef}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: MEDAL_SIZE,
        height: MEDAL_SIZE,
        opacity: 0,
        pointerEvents: 'none',
      }}
    >
      <Icon name="MedalWinSolid" size="$4" color="$iconSubdued" />
      <div ref={litRef} style={{ position: 'absolute', inset: 0, opacity: 0 }}>
        <Icon name="MedalWinSolid" size="$4" color="$iconSuccess" />
      </div>
    </div>
  );
}

function FlowStage({
  autoPlay,
  pinnedStep,
  hoveredQuote,
  selected,
  onHoverQuote,
  onSelectQuote,
  onPhase,
  onRunEnd,
  replay,
  onReplay,
  collapsed,
}: {
  autoPlay: boolean;
  pinnedStep: number | undefined;
  hoveredQuote: number | undefined;
  selected: number | undefined;
  onHoverQuote: (index: number | undefined) => void;
  // Left out while the demo plays, so a click does not change its story.
  onSelectQuote: ((index: number) => void) | undefined;
  onPhase: (phase: number) => void;
  onRunEnd: (run: number) => void;
  replay: number;
  onReplay: () => void;
  collapsed: boolean;
}) {
  const colors = useStageColors();
  const reduced = usePrefersReducedMotion();
  const { host, setHost, width } = useStageWidth();
  const layout = useMemo(
    () => (width > 0 ? layoutStage(width) : undefined),
    [width],
  );
  const timeline = useMemo(() => stageTimeline(), []);
  const [nodes] = useState(createStageNodes);
  const chosen = selected ?? BEST;

  let pinTarget: number | undefined;
  if (hoveredQuote !== undefined) {
    pinTarget = timeline.rest;
  } else if (pinnedStep === 0) {
    // The swap has come in, before it asks.
    pinTarget = SOURCE_IN_START_MS + SOURCE_IN_MS;
  } else if (pinnedStep === 1) {
    // Every quote is back, before the check.
    pinTarget = timeline.compared;
  } else if (pinnedStep === 2) {
    pinTarget = timeline.rest;
  }

  const goals: Record<string, number> = {
    focus: pinnedStep === 0 ? 1 : 0,
  };
  SAMPLE_QUOTES.forEach((_, index) => {
    goals[`chosen${index}`] = index === chosen ? 1 : 0;
    goals[`hover${index}`] = index === hoveredQuote ? 1 : 0;
  });
  if (layout) {
    const from = layout.routeStart(chosen);
    goals.routeX = from.x;
    goals.routeY = from.y;
  }

  useStageLoop<IStageScene>(
    {
      scene: layout ? { nodes, layout, timeline } : undefined,
      autoPlay,
      host,
      pinTarget,
      restT: timeline.rest,
      reduced,
      replay,
      onPhase,
      onRunEnd,
      goals,
    },
    drawStage,
  );

  return (
    <div
      ref={setHost}
      onMouseLeave={() => onHoverQuote(undefined)}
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
          <g
            ref={(el) => {
              nodes.content = el;
            }}
            opacity={0}
          >
            {QUOTES.map((_, index) => (
              <path
                key={`link-${index}`}
                ref={(el) => {
                  nodes.links[index] = el;
                }}
                pathLength={1}
                strokeDasharray="1 2"
                fill="none"
                strokeWidth={1.5}
                opacity={0}
                style={{ stroke: colors.line }}
              />
            ))}
            {SAMPLE_QUOTES.map((_, pass) => (
              <path
                key={`link-lit-${pass}`}
                ref={(el) => {
                  nodes.linkLit[pass] = el;
                }}
                fill="none"
                strokeWidth={2}
                opacity={0}
                style={{ stroke: colors.success }}
              />
            ))}
            {QUOTES.map((_, index) => (
              <g key={`quote-${index}`}>
                <circle
                  ref={(el) => {
                    nodes.dots[index] = el;
                  }}
                  cx={layout.dotX}
                  r={3}
                  opacity={0}
                  style={{ fill: colors.lineStrong }}
                />
                <rect
                  ref={(el) => {
                    nodes.bars[index] = el;
                  }}
                  x={layout.barX}
                  height={BAR_H}
                  rx={BAR_H / 2}
                  opacity={0}
                  style={{ fill: colors.line }}
                />
              </g>
            ))}
            {SAMPLE_QUOTES.map((_, pass) => (
              <g key={`pass-${pass}`}>
                <rect
                  ref={(el) => {
                    nodes.barHover[pass] = el;
                  }}
                  x={layout.barX}
                  height={BAR_H}
                  rx={BAR_H / 2}
                  opacity={0}
                  style={{ fill: colors.lineStrong }}
                />
                <rect
                  ref={(el) => {
                    nodes.barLit[pass] = el;
                  }}
                  x={layout.barX}
                  height={BAR_H}
                  rx={BAR_H / 2}
                  opacity={0}
                  style={{ fill: colors.success }}
                />
              </g>
            ))}
            <path
              ref={(el) => {
                nodes.route = el;
              }}
              pathLength={1}
              strokeDasharray="1 2"
              fill="none"
              strokeWidth={2}
              strokeLinecap="round"
              opacity={0}
              style={{ stroke: colors.success }}
            />
            <SourceNode
              x={layout.source.x}
              y={layout.source.y}
              glyph={SWAP_ARROWS_PATH}
              glyphScale={0.85}
              colors={colors}
              nodeRef={(el) => {
                nodes.source = el;
              }}
              focusRef={(el) => {
                nodes.focus = el;
              }}
            />
            <ResultNode
              x={layout.result.x}
              y={layout.result.y}
              colors={colors}
              popRef={(el) => {
                nodes.result = el;
              }}
            />
          </g>
          {layout.rows.map((y, index) => (
            <rect
              key={`band-${index}`}
              data-testid={`swap-intro-flow-quote-${index}`}
              x={layout.dotX - 12}
              y={y - ROW_GAP / 2}
              width={layout.barMax + 44}
              height={ROW_GAP}
              fill="transparent"
              style={onSelectQuote ? { cursor: 'pointer' } : undefined}
              onMouseEnter={() => onHoverQuote(index)}
              onMouseLeave={() => onHoverQuote(undefined)}
              onClick={onSelectQuote ? () => onSelectQuote(index) : undefined}
            />
          ))}
        </svg>
      ) : null}
      {layout ? (
        <MedalMark
          markRef={(el) => {
            nodes.medal = el;
          }}
          litRef={(el) => {
            nodes.medalLit = el;
          }}
        />
      ) : null}
      <StageCorner side="right">
        {reduced ? null : (
          <ReplayButton onPress={onReplay} hidden={collapsed} />
        )}
      </StageCorner>
    </div>
  );
}

// The three captions under the nodes; the one the flow is at is lit.
function FlowLabels({
  labels,
  active,
}: {
  labels: [ICaption, ICaption, ICaption];
  active: number;
}) {
  const aligns = ['left', 'center', 'right'] as const;
  return (
    <XStack gap="$2">
      {labels.map((label, index) => (
        <YStack
          key={aligns[index]}
          flex={index === 1 ? 1.6 : 1.2}
          flexBasis={0}
          gap="$0.5"
          opacity={active === index ? 1 : 0.4}
          transition={['smooth', { duration: 420 }]}
          animateOnly={ANIMATE_ONLY_OPACITY}
        >
          <FadeSwapText
            size="$headingSm"
            align={aligns[index]}
            text={label.title}
          />
          <FadeSwapText
            size="$bodySm"
            color="$textSubdued"
            align={aligns[index]}
            text={label.desc}
          />
        </YStack>
      ))}
    </XStack>
  );
}

// What the last caption says about the quote pointed at or picked.
function useQuotePickCaption({
  hoveredQuote,
  selected,
}: {
  hoveredQuote: number | undefined;
  selected: number | undefined;
}): ICaption | undefined {
  const intl = useIntl();
  const chosen = selected ?? BEST;
  if (hoveredQuote !== undefined) {
    return {
      title: intl.formatMessage({
        id:
          hoveredQuote === BEST
            ? ETranslations.swap_provider_intro_best_quote__title
            : ETranslations.swap_provider_intro_other_quote__title,
      }),
      desc: intl.formatMessage({
        id:
          hoveredQuote === chosen
            ? ETranslations.swap_provider_intro_picked_quote__desc
            : ETranslations.swap_provider_intro_switch_quote__desc,
      }),
    };
  }
  if (selected !== undefined && selected !== BEST) {
    return {
      title: intl.formatMessage({
        id: ETranslations.swap_provider_intro_your_pick__title,
      }),
      desc: intl.formatMessage({
        id: ETranslations.swap_provider_intro_best_marked__desc,
      }),
    };
  }
  return undefined;
}

export function SwapFlowIntro() {
  const intl = useIntl();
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
  } = useIntroRuns(ESpotlightTour.swapProviderIntroDemo);
  // Inside the provider panel's 1px border, which the panel keeps before a
  // quote, so the panel is as tall as with quotes.
  const { middleRef, cardProps } = useCollapseLayout(
    collapsed,
    INTRO_MIN_HEIGHT - 2,
  );
  const [pointedQuote, setPointedQuote] = useState<number | undefined>();
  const settledQuote = useSettledValue(pointedQuote, 90);
  // A quote pointed at while the demo plays counts once the run has ended.
  const hoveredQuote = playing || collapsed ? undefined : settledQuote;
  // A quote picked after a run counts for that run only: a replay starts from
  // the best quote again.
  const [pick, setPick] = useState<{ run: number; quote: number }>();
  const selected = pick?.run === replay ? pick.quote : undefined;
  const selectQuote = useCallback(
    (quote: number) => setPick({ run: replay, quote }),
    [replay],
  );
  const [phase, setPhase] = useState(0);
  const steps = useSwapIntroSteps();
  const features = useSwapFeatures();
  const pickCaption = useQuotePickCaption({ hoveredQuote, selected });

  let active = phase;
  if (hoveredQuote !== undefined) {
    active = 2;
  } else if (settledStep !== undefined) {
    active = settledStep;
  }

  return (
    <YStack
      flex={1}
      p="$7"
      gap="$5"
      {...cardProps}
      testID="swap-provider-intro"
    >
      <IntroHeader
        lines={[
          intl.formatMessage({
            id: ETranslations.swap_provider_panel_title_line1,
          }),
          intl.formatMessage({
            id: ETranslations.swap_provider_panel_title_line2,
          }),
        ]}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
      />
      <YStack ref={middleRef} flex={1} justifyContent="center">
        <FlowStage
          autoPlay={autoPlay}
          pinnedStep={settledStep}
          hoveredQuote={hoveredQuote}
          selected={selected}
          onHoverQuote={setPointedQuote}
          onSelectQuote={playing || collapsed ? undefined : selectQuote}
          onPhase={setPhase}
          onRunEnd={onRunEnd}
          replay={replay}
          onReplay={playAgain}
          collapsed={collapsed}
        />
        <CollapsibleCaption collapsed={collapsed}>
          <FlowLabels
            active={active}
            labels={[
              {
                title: intl.formatMessage({
                  id: ETranslations.swap_provider_intro_your_swap__title,
                }),
                desc: intl.formatMessage({
                  id: ETranslations.swap_provider_intro_your_swap__desc,
                }),
              },
              {
                title: intl.formatMessage({
                  id: ETranslations.swap_provider_intro_compare__title,
                }),
                desc: `${intl.formatMessage({
                  id: ETranslations.swap_provider_panel_badge_dexs,
                })} · ${intl.formatMessage({
                  id: ETranslations.swap_provider_panel_badge_chains,
                })}`,
              },
              pickCaption ?? {
                title: intl.formatMessage({
                  id: ETranslations.swap_provider_intro_best_quote__title,
                }),
                desc: intl.formatMessage({
                  id: ETranslations.swap_provider_intro_best_quote__desc,
                }),
              },
            ]}
          />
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
