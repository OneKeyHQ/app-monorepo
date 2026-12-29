import { useEffect, useLayoutEffect, useRef } from 'react';

import {
  SIGN_GUARD_BEAM_FADE_IN_MS,
  SIGN_GUARD_BEAM_FADE_OUT_MS,
  SIGN_GUARD_BEAM_TURN_MS,
  SignGuardBeamLook,
  joinSignGuardBeam,
  leaveSignGuardBeam,
  signGuardBeamFadeAt,
} from './signGuardBeam';

// The phone's border beam (SignGuardBorderBeam.native) on desktop, the extension and the web, drawn on a canvas the same
// way: the shape in white, the still colors put into it, then the turning window cut out of them. The glow's soft edge is
// stacked strokes rather than a canvas filter, which Safari doesn't draw.
const GLOW_STROKES: [number, number][] = [
  [SignGuardBeamLook.glowReach * 2, 0.12],
  [SignGuardBeamLook.glowReach * 1.5, 0.18],
  [SignGuardBeamLook.glowReach, 0.28],
  [SignGuardBeamLook.glowReach * 0.5, 0.42],
];
const BREATH_MS = 1600;

function easeOut(t: number) {
  return 1 - (1 - t) ** 3;
}

function capsule(width: number, height: number, inset: number) {
  const radius = height / 2 - inset;
  const left = inset + radius;
  const right = width - inset - radius;
  const path = new Path2D();
  path.moveTo(left, inset);
  path.lineTo(right, inset);
  path.arc(right, height / 2, radius, -Math.PI / 2, Math.PI / 2);
  path.lineTo(left, height - inset);
  path.arc(left, height / 2, radius, Math.PI / 2, (Math.PI * 3) / 2);
  path.closePath();
  return path;
}

// Fills the box with a sweep read with the capsule squeezed round about its centre, so it goes round the edge at an even
// pace (as on the phone).
function fillSweep({
  context,
  width,
  height,
  scale,
  angle,
  colors,
  positions,
}: {
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
  scale: number;
  angle: number;
  colors: readonly string[];
  positions: readonly number[];
}) {
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.translate(width / 2, height / 2);
  context.scale(width / height, 1);
  const sweep = context.createConicGradient(angle, 0, 0);
  colors.forEach((color, index) => sweep.addColorStop(positions[index], color));
  context.fillStyle = sweep;
  context.fillRect(-height / 2, -height / 2, height, height);
}

function drawLayer({
  context,
  width,
  height,
  scale,
  angle,
  isGlow,
  isWindowed,
}: {
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
  scale: number;
  angle: number;
  isGlow: boolean;
  isWindowed: boolean;
}) {
  context.globalCompositeOperation = 'source-over';
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  const outline = capsule(width, height, SignGuardBeamLook.lineWidth / 2);
  context.save();
  context.clip(capsule(width, height, 0));
  if (isGlow) {
    GLOW_STROKES.forEach(([strokeWidth, alpha]) => {
      context.lineWidth = strokeWidth;
      context.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
      context.stroke(outline);
    });
  } else {
    context.lineWidth = SignGuardBeamLook.lineWidth;
    context.strokeStyle = 'rgb(255, 255, 255)';
    context.stroke(outline);
  }
  context.restore();
  context.globalCompositeOperation = 'source-in';
  fillSweep({
    context,
    width,
    height,
    scale,
    angle: 0,
    colors: isGlow ? SignGuardBeamLook.spots : SignGuardBeamLook.rainbow,
    positions: isGlow ? SignGuardBeamLook.spotsAt : SignGuardBeamLook.rainbowAt,
  });
  if (isWindowed) {
    context.globalCompositeOperation = 'destination-in';
    fillSweep({
      context,
      width,
      height,
      scale,
      angle,
      colors: SignGuardBeamLook.window,
      positions: SignGuardBeamLook.windowAt,
    });
  }
  context.globalCompositeOperation = 'source-over';
  context.setTransform(1, 0, 0, 1, 0, 0);
}

// The canvas fills the button and measures itself, so the light starts with the button rather than after a re-render.
export function SignGuardBorderBeam({ isActive }: { isActive: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motion = useRef({
    fade: 0,
    from: 0,
    to: 0,
    since: 0,
    duration: 1,
    startedAt: 0,
    frame: 0,
    width: 0,
    height: 0,
  });
  // Declared before the light's effect, so that on unmount this cleanup runs first and the light's own can tell that
  // the button is going away (handing the light over) rather than the light going off.
  const isUnmounting = useRef(false);
  useLayoutEffect(() => {
    isUnmounting.current = false;
    return () => {
      isUnmounting.current = true;
    };
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return undefined;
    }
    const observer = new ResizeObserver(([entry]) => {
      motion.current.width = entry.contentRect.width;
      motion.current.height = entry.contentRect.height;
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  // A layout effect, so that a button taking the light over draws it before the browser paints, with no blank frame.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) {
      return undefined;
    }
    const reduceMotion = globalThis.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const layers = [
      document.createElement('canvas'),
      document.createElement('canvas'),
    ];
    const [glowContext, lineContext] = layers.map((layer) =>
      layer.getContext('2d'),
    );
    if (!glowContext || !lineContext) {
      return undefined;
    }
    const state = motion.current;
    if (!state.width || !state.height) {
      state.width = canvas.clientWidth;
      state.height = canvas.clientHeight;
    }
    const now = performance.now();
    state.from = state.fade;
    state.since = now;
    if (isActive) {
      const { elapsed, isTakingOver } = joinSignGuardBeam(now);
      state.startedAt = now - elapsed;
      state.to = 1;
      if (isTakingOver) {
        state.from = Math.max(state.fade, signGuardBeamFadeAt(elapsed));
      }
      state.duration = isTakingOver
        ? Math.max(SIGN_GUARD_BEAM_FADE_IN_MS - elapsed, 1)
        : SIGN_GUARD_BEAM_FADE_IN_MS;
    } else {
      state.to = 0;
      state.duration = SIGN_GUARD_BEAM_FADE_OUT_MS;
    }
    let drawnWidth = 0;
    let drawnHeight = 0;
    let scale = 1;

    const draw = (time: number) => {
      const { width, height } = state;
      if (width !== drawnWidth || height !== drawnHeight) {
        drawnWidth = width;
        drawnHeight = height;
        scale = globalThis.devicePixelRatio || 1;
        [canvas, ...layers].forEach((target) => {
          target.width = Math.round(width * scale);
          target.height = Math.round(height * scale);
        });
      }
      const progress = Math.min((time - state.since) / state.duration, 1);
      state.fade = state.from + (state.to - state.from) * easeOut(progress);
      let fade = state.fade;
      if (isActive && reduceMotion) {
        // The whole edge breathes while the check runs, instead of the window going round.
        const low = SignGuardBeamLook.breathLow;
        fade *=
          low +
          (1 - low) *
            (0.5 +
              0.5 *
                Math.cos((2 * Math.PI * (time - state.startedAt)) / BREATH_MS));
      }
      const angle =
        (((time - state.startedAt) % SIGN_GUARD_BEAM_TURN_MS) /
          SIGN_GUARD_BEAM_TURN_MS) *
        Math.PI *
        2;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (fade > 0.001 && width > height && height > 0) {
        [
          { layerContext: glowContext, isGlow: true },
          { layerContext: lineContext, isGlow: false },
        ].forEach(({ layerContext, isGlow }) => {
          drawLayer({
            context: layerContext,
            width,
            height,
            scale,
            angle,
            isGlow,
            isWindowed: !reduceMotion,
          });
          context.globalAlpha =
            fade *
            (isGlow
              ? SignGuardBeamLook.glowOpacity
              : SignGuardBeamLook.lineOpacity);
          context.drawImage(layerContext.canvas, 0, 0);
        });
        context.globalAlpha = 1;
      }
      if (isActive || state.fade > 0.001) {
        state.frame = requestAnimationFrame(draw);
      }
    };
    cancelAnimationFrame(state.frame);
    draw(now);
    return () => {
      cancelAnimationFrame(state.frame);
      if (isActive) {
        leaveSignGuardBeam(performance.now(), isUnmounting.current);
      }
    };
  }, [isActive]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    />
  );
}
