import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import { Colors } from "../theme";

/**
 * Opening splash, ported from Taxi_Connect_Opening_Animation.html.
 *
 * The HTML is a standalone preview page: a 360x740 phone frame (status
 * bar, notch, home indicator) plus Replay / Reduce-motion controls around
 * it, looping a 5.4s CSS cycle. Only the scene inside the phone is the
 * splash: dark-map backdrop (green glows, road grid, lime roads, blocks,
 * BOLE / PIASSA labels), the curved dotted lime route line drawing itself
 * between two popping terminal dots, the blue/white minibus (roof rack,
 * destination board, doors, mirror, bumpers, spoked wheels) driving in
 * with speed lines and dust, bouncing, wheels spinning 900deg, braking
 * with an overshoot, headlight glow + beam switching on, the redat
 * leaning out of the sliding-door window in profile (striped shirt,
 * gripping hand on the door frame, beckoning arm, head bobbing), then
 * "Taxi Connect" / tagline rising and three queue dots pulsing in.
 *
 * Timing: every CSS keyframe percentage below is copied from the HTML.
 * The preview cycle is 5.4s because it holds and fades to loop; its own
 * note calls the sequence "~3.5s full", so the percentages are mapped
 * onto 3.5s here (the 89%-96% fade becomes the exit fade). `brief`
 * (app reopened) plays the same keyframes at half duration.
 *
 * Contract: never traps the user — finishes on its own, on tap, or via
 * the safety timeout; the app renders underneath. Reduce-motion users
 * get the HTML's static final frame briefly.
 */

interface SplashAnimationProps {
  onFinish: () => void;
  /** Test override; when undefined the system reduce-motion setting wins. */
  reducedMotion?: boolean;
  /** Shorter version, used when the app returns from the background. */
  brief?: boolean;
}

export const SPLASH_FULL_DURATION_MS = 3500;
export const SPLASH_BRIEF_DURATION_MS = 1750;
const REDUCED_MOTION_HOLD_MS = 900;

/** [cycle percent, value] keyframes, copied from the HTML CSS. */
type Frames = readonly (readonly [number, number])[];

const SCENE_OPACITY: Frames = [[0, 1], [89, 1], [96, 0], [100, 0]];
const ROUTE_REVEAL: Frames = [[0, 0], [3, 0], [19, 1], [100, 1]];
const TERMINAL_A_SCALE: Frames = [[0, 0], [4, 0], [9, 1.45], [13, 1], [100, 1]];
const TERMINAL_B_SCALE: Frames = [[0, 0], [16, 0], [21, 1.45], [25, 1], [100, 1]];
const DRIVE_X_PERCENT: Frames = [[0, -138], [11, -138], [43, 1.6], [49, 0], [100, 0]];
const BOUNCE_Y: Frames = [
  [0, 0], [12, 0], [16, -2.5], [20, 0.5], [24, -2.5], [28, 0.5],
  [32, -2], [36, 0.5], [40, -1.2], [45, 1], [50, 3.5], [55, -1],
  [60, 0], [100, 0],
];
const BOUNCE_ROTATE: Frames = [
  [0, 0], [12, 0], [16, -0.35], [20, 0.25], [24, -0.3], [28, 0.2],
  [32, -0.25], [36, 0.15], [40, -0.12], [45, 0.35], [50, 0], [55, 0],
  [60, 0], [100, 0],
];
const WHEEL_ROTATE: Frames = [[0, 0], [11, 0], [49, 900], [100, 900]];
const SPEED_OPACITY: Frames = [[0, 0], [13, 0], [20, 0.85], [36, 0.85], [44, 0], [100, 0]];
const SPEED_X: Frames = [[0, 6], [13, 6], [20, -4], [36, -4], [44, -12], [100, -12]];
const DUST_OPACITY: Frames = [[0, 0], [14, 0], [24, 0.5], [38, 0.5], [47, 0], [100, 0]];
const DUST_X: Frames = [[0, 4], [14, 4], [24, -8], [38, -8], [47, -16], [100, -16]];
const DUST_Y: Frames = [[0, 0], [14, 0], [24, -2], [38, -2], [47, -4], [100, -4]];
const DUST_SCALE: Frames = [[0, 0.7], [14, 0.7], [24, 1.05], [38, 1.05], [47, 1.25], [100, 1.25]];
const GLOW_OPACITY: Frames = [[0, 0], [50, 0], [53, 0.95], [56, 0.35], [59, 0.9], [100, 0.9]];
const BEAM_OPACITY: Frames = [[0, 0], [50, 0], [53, 0.5], [56, 0.15], [59, 0.42], [100, 0.42]];
const REDAT_X: Frames = [
  [0, 0], [11, 0], [19, 0], [26, 0], [34, 0], [42, 0], [49, 0],
  [56, 3], [63, 2.5], [70, 3], [100, 3],
];
const REDAT_Y: Frames = [
  [0, 10], [11, 10], [19, 1], [26, -1.5], [34, 0.5], [42, -1],
  [49, 2.5], [56, -1], [63, 0], [70, -0.5], [100, -0.5],
];
const REDAT_ROTATE: Frames = [
  [0, -2], [11, -2], [19, 2], [26, 3], [34, 2.2], [42, 3], [49, 1],
  [56, 5.5], [63, 4.5], [70, 5], [100, 5],
];
const GRIP_Y: Frames = [
  [0, 10], [11, 10], [19, 1], [26, -1.5], [34, 0.5], [42, -1],
  [49, 2.5], [56, -1], [63, 0], [70, -0.5], [100, -0.5],
];
const WAVE_ROTATE: Frames = [
  [0, 18], [12, 18], [18, -12], [24, 8], [30, -12], [36, 8],
  [42, -10], [49, 14], [55, -16], [61, 10], [67, -14], [73, -6],
  [100, -6],
];
const HEAD_ROTATE: Frames = [
  [0, -3], [12, -3], [22, 2], [32, -1.5], [42, 2], [52, 0],
  [60, 3.5], [68, 2.5], [100, 2.5],
];
const WORDMARK_OPACITY: Frames = [[0, 0], [52, 0], [64, 1], [100, 1]];
const WORDMARK_Y: Frames = [[0, 18], [52, 18], [64, 0], [100, 0]];
const TAGLINE_OPACITY: Frames = [[0, 0], [59, 0], [70, 1], [100, 1]];
const TAGLINE_Y: Frames = [[0, 14], [59, 14], [70, 0], [100, 0]];
const DOTS_OPACITY: Frames = [[0, 0], [66, 0], [72, 1], [100, 1]];

// CSS timing functions from the HTML, as cubic beziers.
const EASE_LINEAR = Easing.linear;
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);
const EASE_IN_OUT = Easing.bezier(0.42, 0, 0.58, 1);
const EASE_DRIVE = Easing.bezier(0.22, 0.75, 0.3, 1);
const EASE_RISE = Easing.bezier(0.2, 0.8, 0.3, 1);

/**
 * Animates `value` 0 -> 1 through the keyframe percents, applying the
 * CSS easing between each pair of keyframes, exactly as the browser
 * would. Rendered values come from interpolating the same frames.
 */
function keyframeAnimation(
  value: Animated.Value,
  frames: Frames,
  totalMs: number,
  easing: (input: number) => number,
  useNativeDriver = true,
): Animated.CompositeAnimation {
  const steps: Animated.CompositeAnimation[] = [];
  for (let i = 1; i < frames.length; i += 1) {
    steps.push(
      Animated.timing(value, {
        toValue: frames[i][0] / 100,
        duration: ((frames[i][0] - frames[i - 1][0]) / 100) * totalMs,
        easing,
        useNativeDriver,
      }),
    );
  }
  return Animated.sequence(steps);
}

function interp(
  value: Animated.Value,
  frames: Frames,
  scale = 1,
): Animated.AnimatedInterpolation<number> {
  return value.interpolate({
    inputRange: frames.map(([pct]) => pct / 100),
    outputRange: frames.map(([, v]) => v * scale),
  });
}

function interpDeg(
  value: Animated.Value,
  frames: Frames,
): Animated.AnimatedInterpolation<string> {
  return value.interpolate({
    inputRange: frames.map(([pct]) => pct / 100),
    outputRange: frames.map(([, v]) => `${v}deg`),
  });
}

export function SplashAnimation({
  onFinish,
  reducedMotion,
  brief = false,
}: SplashAnimationProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [systemReduceMotion, setSystemReduceMotion] = useState<
    boolean | null
  >(null);
  const reduceMotion = reducedMotion ?? systemReduceMotion;

  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  // One progress value per CSS animation in the HTML.
  const [progress] = useState(() => ({
    scene: new Animated.Value(0),
    route: new Animated.Value(0),
    terminalA: new Animated.Value(0),
    terminalB: new Animated.Value(0),
    drive: new Animated.Value(0),
    bounce: new Animated.Value(0),
    wheel: new Animated.Value(0),
    speed: new Animated.Value(0),
    dust: new Animated.Value(0),
    glow: new Animated.Value(0),
    beam: new Animated.Value(0),
    redat: new Animated.Value(0),
    grip: new Animated.Value(0),
    wave: new Animated.Value(0),
    head: new Animated.Value(0),
    wordmark: new Animated.Value(0),
    tagline: new Animated.Value(0),
    dots: new Animated.Value(0),
    dotPulses: [
      new Animated.Value(0),
      new Animated.Value(0),
      new Animated.Value(0),
    ],
  }));

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinishRef.current();
  }, []);

  // Resolve the system reduce-motion setting (unless overridden).
  useEffect(() => {
    if (reducedMotion !== undefined) return;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setSystemReduceMotion(enabled);
      })
      .catch(() => {
        if (mounted) setSystemReduceMotion(false);
      });
    return () => {
      mounted = false;
    };
  }, [reducedMotion]);

  useEffect(() => {
    if (reduceMotion === null) return; // still resolving; safety net below

    const totalMs = brief
      ? SPLASH_BRIEF_DURATION_MS
      : SPLASH_FULL_DURATION_MS;
    const safety = setTimeout(finish, totalMs + 600);
    const loops: Animated.CompositeAnimation[] = [];
    let sequence: Animated.CompositeAnimation | null = null;
    let holdTimer: ReturnType<typeof setTimeout> | null = null;

    if (reduceMotion) {
      // The HTML's static frame: everything at its final keyframe, except
      // the wheels (unrotated), speed lines and dust (hidden).
      progress.scene.setValue(0.89); // opacity 1, before the loop fade
      progress.route.setValue(1);
      progress.terminalA.setValue(1);
      progress.terminalB.setValue(1);
      progress.drive.setValue(1);
      progress.bounce.setValue(1);
      progress.wheel.setValue(0);
      progress.speed.setValue(1);
      progress.dust.setValue(1);
      progress.glow.setValue(1);
      progress.beam.setValue(1);
      progress.redat.setValue(1);
      progress.grip.setValue(1);
      progress.wave.setValue(1);
      progress.head.setValue(1);
      progress.wordmark.setValue(1);
      progress.tagline.setValue(1);
      progress.dots.setValue(1);
      holdTimer = setTimeout(finish, REDUCED_MOTION_HOLD_MS);
    } else {
      sequence = Animated.parallel([
        keyframeAnimation(progress.scene, SCENE_OPACITY, totalMs, EASE_LINEAR),
        // Route reveal animates a clip width, so it runs on the JS driver.
        keyframeAnimation(progress.route, ROUTE_REVEAL, totalMs, EASE_LINEAR, false),
        keyframeAnimation(progress.terminalA, TERMINAL_A_SCALE, totalMs, EASE_OUT),
        keyframeAnimation(progress.terminalB, TERMINAL_B_SCALE, totalMs, EASE_OUT),
        keyframeAnimation(progress.drive, DRIVE_X_PERCENT, totalMs, EASE_DRIVE),
        keyframeAnimation(progress.bounce, BOUNCE_Y, totalMs, EASE_LINEAR),
        keyframeAnimation(progress.wheel, WHEEL_ROTATE, totalMs, EASE_DRIVE),
        keyframeAnimation(progress.speed, SPEED_OPACITY, totalMs, EASE_LINEAR),
        keyframeAnimation(progress.dust, DUST_OPACITY, totalMs, EASE_LINEAR),
        keyframeAnimation(progress.glow, GLOW_OPACITY, totalMs, EASE_LINEAR),
        keyframeAnimation(progress.beam, BEAM_OPACITY, totalMs, EASE_LINEAR),
        keyframeAnimation(progress.redat, REDAT_Y, totalMs, EASE_IN_OUT),
        keyframeAnimation(progress.grip, GRIP_Y, totalMs, EASE_IN_OUT),
        keyframeAnimation(progress.wave, WAVE_ROTATE, totalMs, EASE_IN_OUT),
        keyframeAnimation(progress.head, HEAD_ROTATE, totalMs, EASE_IN_OUT),
        keyframeAnimation(progress.wordmark, WORDMARK_OPACITY, totalMs, EASE_RISE),
        keyframeAnimation(progress.tagline, TAGLINE_OPACITY, totalMs, EASE_RISE),
        keyframeAnimation(progress.dots, DOTS_OPACITY, totalMs, EASE_LINEAR),
      ]);

      // Queue dots pulse 0.9s ease-in-out, staggered 0.18s, forever
      // (the container opacity above hides them until 66%).
      progress.dotPulses.forEach((dot, index) => {
        const pulse = Animated.sequence([
          Animated.delay(index * 180),
          Animated.loop(
            Animated.sequence([
              Animated.timing(dot, {
                toValue: 0.45,
                duration: 405,
                easing: EASE_IN_OUT,
                useNativeDriver: true,
              }),
              Animated.timing(dot, {
                toValue: 1,
                duration: 495,
                easing: EASE_IN_OUT,
                useNativeDriver: true,
              }),
              Animated.timing(dot, {
                toValue: 0,
                duration: 0,
                useNativeDriver: true,
              }),
            ]),
          ),
        ]);
        loops.push(pulse);
        pulse.start();
      });
      sequence.start(({ finished }) => {
        if (finished) finish();
      });
    }

    return () => {
      clearTimeout(safety);
      if (holdTimer) clearTimeout(holdTimer);
      sequence?.stop();
      loops.forEach((loop) => loop.stop());
    };
  }, [reduceMotion, finish, brief, progress]);

  // Scene geometry from the HTML phone frame: bus left 11%, top 30%,
  // width 78%; route top calc(50.5% - 30px), height 60; copy top 59.1%.
  // The frame is capped so tablets keep the phone proportions.
  const sceneWidth = Math.min(windowWidth, 430);
  const sceneLeft = (windowWidth - sceneWidth) / 2;
  const busWidth = sceneWidth * 0.78;
  const pxScale = sceneWidth / 360;
  const wordmarkSize = Math.min(38, Math.max(30, sceneWidth * 0.094));

  return (
    <Pressable
      testID="splash-animation"
      accessibilityRole="button"
      accessibilityLabel="Taxi Connect. Tap to skip the opening animation."
      onPress={finish}
      style={styles.overlay}
    >
      <MapBackdrop />
      <Animated.View
        style={[
          styles.scene,
          {
            left: sceneLeft,
            width: sceneWidth,
            opacity: interp(progress.scene, SCENE_OPACITY),
          },
        ]}
        pointerEvents="none"
      >
        {/* Lime route line the minibus drives along. */}
        <View
          style={[
            styles.route,
            { top: windowHeight * 0.505 - 30, width: sceneWidth },
          ]}
        >
          <Animated.View
            style={{
              width: interp(progress.route, ROUTE_REVEAL, sceneWidth),
              height: 60,
              overflow: "hidden",
            }}
          >
            <Svg
              width={sceneWidth}
              height={60}
              viewBox="0 0 360 60"
              preserveAspectRatio="none"
            >
              <Path
                d="M28 32 C 120 20, 240 44, 332 28"
                fill="none"
                stroke={Colors.splashRouteHalo}
                strokeWidth={7}
                strokeLinecap="round"
              />
              <Path
                d="M28 32 C 120 20, 240 44, 332 28"
                fill="none"
                stroke={Colors.accent}
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeDasharray="0.1 11"
              />
            </Svg>
            <Animated.View
              style={[
                styles.terminal,
                {
                  left: (28 / 360) * sceneWidth - 11,
                  top: 32 - 11,
                  transform: [
                    { scale: interp(progress.terminalA, TERMINAL_A_SCALE) },
                  ],
                },
              ]}
            >
              <Svg width={22} height={22} viewBox="0 0 22 22">
                <Circle
                  cx="11"
                  cy="11"
                  r="8"
                  fill={Colors.background}
                  stroke={Colors.accent}
                  strokeWidth={3}
                />
                <Circle cx="11" cy="11" r="2.6" fill={Colors.accent} />
              </Svg>
            </Animated.View>
            <Animated.View
              style={[
                styles.terminal,
                {
                  left: (332 / 360) * sceneWidth - 11,
                  top: 28 - 11,
                  transform: [
                    { scale: interp(progress.terminalB, TERMINAL_B_SCALE) },
                  ],
                },
              ]}
            >
              <Svg width={22} height={22} viewBox="0 0 22 22">
                <Circle cx="11" cy="11" r="8" fill={Colors.accent} />
                <Circle cx="11" cy="11" r="3" fill={Colors.onAccent} />
              </Svg>
            </Animated.View>
          </Animated.View>
        </View>

        {/* The minibus drives in, bouncing, and brakes to a stop. */}
        <Animated.View
          style={[
            styles.busWrap,
            {
              left: sceneWidth * 0.11,
              top: windowHeight * 0.3,
              width: busWidth,
              transform: [
                {
                  translateX: interp(
                    progress.drive,
                    DRIVE_X_PERCENT,
                    busWidth / 100,
                  ),
                },
              ],
            },
          ]}
        >
          <Animated.View
            style={{
              transform: [
                { translateY: interp(progress.bounce, BOUNCE_Y, pxScale) },
                { rotate: interpDeg(progress.bounce, BOUNCE_ROTATE) },
              ],
            }}
          >
            <MinibusWithRedat
              width={busWidth}
              progress={progress}
            />
          </Animated.View>
        </Animated.View>

        <View style={[styles.copy, { top: windowHeight * 0.591 }]}>
          <Animated.Text
            style={[
              styles.wordmark,
              {
                fontSize: wordmarkSize,
                lineHeight: wordmarkSize * 1.08,
                letterSpacing: -0.025 * wordmarkSize,
                opacity: interp(progress.wordmark, WORDMARK_OPACITY),
                transform: [
                  { translateY: interp(progress.wordmark, WORDMARK_Y, pxScale) },
                ],
              },
            ]}
          >
            Taxi <Text style={styles.wordmarkAccent}>Connect</Text>
          </Animated.Text>
          <Animated.Text
            style={[
              styles.tagline,
              {
                opacity: interp(progress.tagline, TAGLINE_OPACITY),
                transform: [
                  { translateY: interp(progress.tagline, TAGLINE_Y, pxScale) },
                ],
              },
            ]}
          >
            Addis Ababa minibus routes &amp; live queues
          </Animated.Text>
          <Animated.View
            style={[
              styles.dotsRow,
              { opacity: interp(progress.dots, DOTS_OPACITY) },
            ]}
          >
            {progress.dotPulses.map((dot, index) => (
              <Animated.View
                key={index}
                testID={`splash-queue-dot-${index}`}
                style={[
                  styles.queueDot,
                  reduceMotion
                    ? { opacity: index === 0 ? 0.9 : 0.35 }
                    : {
                        opacity: dot.interpolate({
                          inputRange: [0, 0.45, 1],
                          outputRange: [0.25, 1, 0.25],
                        }),
                        transform: [
                          {
                            translateY: dot.interpolate({
                              inputRange: [0, 0.45, 1],
                              outputRange: [0, -4 * pxScale, 0],
                            }),
                          },
                          {
                            scale: dot.interpolate({
                              inputRange: [0, 0.45, 1],
                              outputRange: [0.85, 1.15, 0.85],
                            }),
                          },
                        ],
                      },
                ]}
              />
            ))}
          </Animated.View>
        </View>
      </Animated.View>
    </Pressable>
  );
}

/** Faint dark-map backdrop from the HTML, labels included. */
function MapBackdrop() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 360 740"
        preserveAspectRatio="xMidYMid slice"
      >
        <Defs>
          <RadialGradient id="splashGlowA" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={Colors.splashMapGlowA} stopOpacity={0.55} />
            <Stop offset="1" stopColor={Colors.splashMapGlowA} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="splashGlowB" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={Colors.splashMapGlowB} stopOpacity={0.6} />
            <Stop offset="1" stopColor={Colors.splashMapGlowB} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="360" height="740" fill={Colors.background} />
        <Ellipse cx="70" cy="150" rx="190" ry="150" fill="url(#splashGlowA)" />
        <Ellipse cx="320" cy="560" rx="210" ry="180" fill="url(#splashGlowB)" />
        <Ellipse cx="180" cy="360" rx="230" ry="120" fill="url(#splashGlowB)" opacity={0.55} />
        <G fill="none" stroke={Colors.splashMapRoad} strokeWidth={7} strokeLinecap="round">
          <Path d="M-30 120 C 90 90, 210 150, 400 96" />
          <Path d="M-30 300 C 110 268, 240 330, 400 282" />
          <Path d="M-30 520 C 120 486, 250 548, 400 500" />
          <Path d="M-30 672 C 130 640, 260 696, 400 652" />
          <Path d="M64 -30 C 84 180, 40 460, 78 770" />
          <Path d="M196 -30 C 176 200, 226 470, 190 770" />
          <Path d="M312 -30 C 292 190, 338 480, 306 770" />
        </G>
        <G fill="none" stroke={Colors.splashMapLimeRoad} strokeWidth={2} strokeLinecap="round">
          <Path d="M-20 210 C 120 176, 250 232, 390 188" />
          <Path d="M130 -20 C 116 230, 158 500, 128 760" />
          <Path d="M-20 612 C 130 578, 260 632, 390 592" />
        </G>
        <G fill={Colors.splashMapBlock}>
          <Rect x="92" y="140" width="52" height="34" rx="5" transform="rotate(-6 118 157)" />
          <Rect x="228" y="176" width="44" height="30" rx="5" transform="rotate(8 250 191)" />
          <Rect x="36" y="420" width="48" height="32" rx="5" transform="rotate(5 60 436)" />
          <Rect x="262" y="452" width="56" height="36" rx="5" transform="rotate(-7 290 470)" />
          <Rect x="110" y="618" width="50" height="32" rx="5" transform="rotate(6 135 634)" />
        </G>
        <G fill={Colors.splashMapLabel} fontSize={10} fontWeight="600" letterSpacing={1.6}>
          <SvgText x="34" y="104" transform="rotate(-7 34 104)">BOLE</SvgText>
          <SvgText x="268" y="646" transform="rotate(-5 268 646)">PIASSA</SvgText>
        </G>
      </Svg>
    </View>
  );
}

// Artwork coordinate system from the HTML bus SVG (viewBox 0 0 340 178),
// extended so the speed lines (x -66) and headlight beam (x 372) that
// overflow the bus in the HTML are not clipped here.
const ART_MIN_X = -72;
const ART_MIN_Y = -42;
const ART_WIDTH = 484;
const ART_HEIGHT = 220;
const ART_VIEW_BOX = `${ART_MIN_X} ${ART_MIN_Y} ${ART_WIDTH} ${ART_HEIGHT}`;
const BODY_PATH =
  "M34 132 V54 Q34 34 56 33 H206 Q225 33 237 47 L268 83 Q293 87 299 101 Q302 108 302 118 V132 Q302 138 296 138 H272 A32 32 0 0 0 208 138 H116 A32 32 0 0 0 52 138 H40 Q34 138 34 132 Z";

type Progress = {
  speed: Animated.Value;
  dust: Animated.Value;
  glow: Animated.Value;
  beam: Animated.Value;
  grip: Animated.Value;
  redat: Animated.Value;
  wave: Animated.Value;
  head: Animated.Value;
  wheel: Animated.Value;
};

/**
 * Side-view minibus with the redat leaning out of the sliding-door
 * window, face in profile looking ahead. Layers mirror the HTML groups
 * so each animated part (grip, lean, wave, head, wheels, glow) moves on
 * its own transform origin from the CSS.
 */
function MinibusWithRedat({
  width,
  progress,
}: {
  width: number;
  progress: Progress;
}) {
  const unit = width / 340;
  const height = 178 * unit;
  const layer = {
    position: "absolute" as const,
    left: ART_MIN_X * unit,
    top: ART_MIN_Y * unit,
    width: ART_WIDTH * unit,
    height: ART_HEIGHT * unit,
  };
  const origin = (x: number, y: number) =>
    `${(x - ART_MIN_X) * unit}px ${(y - ART_MIN_Y) * unit}px`;
  const leanTransform = [
    { translateX: interp(progress.redat, REDAT_X, unit) },
    { translateY: interp(progress.redat, REDAT_Y, unit) },
    { rotate: interpDeg(progress.redat, REDAT_ROTATE) },
  ];

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Minibus with the redat calling passengers"
      style={{ width, height }}
    >
      {/* Speed lines + dust, behind the bus. */}
      <Animated.View
        style={[
          layer,
          {
            opacity: interp(progress.speed, SPEED_OPACITY),
            transform: [{ translateX: interp(progress.speed, SPEED_X, unit) }],
          },
        ]}
      >
        <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
          <G stroke={Colors.splashSpeedLine} strokeWidth={3.5} strokeLinecap="round">
            <Path d="M-52 66 H-8" />
            <Path d="M-66 90 H-14" />
            <Path d="M-46 114 H-10" />
          </G>
        </Svg>
      </Animated.View>
      <Animated.View
        style={[
          layer,
          {
            transformOrigin: origin(20, 152),
            opacity: interp(progress.dust, DUST_OPACITY),
            transform: [
              { translateX: interp(progress.dust, DUST_X, unit) },
              { translateY: interp(progress.dust, DUST_Y, unit) },
              { scale: interp(progress.dust, DUST_SCALE) },
            ],
          },
        ]}
      >
        <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
          <G fill={Colors.splashDust}>
            <Circle cx="22" cy="152" r="7" />
            <Circle cx="6" cy="146" r="5" />
            <Circle cx="34" cy="158" r="5.5" />
          </G>
        </Svg>
      </Animated.View>

      {/* Headlight beam + glow (behind the body, as in the HTML). */}
      <Animated.View
        style={[layer, { opacity: interp(progress.beam, BEAM_OPACITY) }]}
      >
        <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
          <Defs>
            <LinearGradient id="splashBeam" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={Colors.headlight} stopOpacity={0.55} />
              <Stop offset="1" stopColor={Colors.headlight} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Polygon points="300,100 372,84 372,132 300,116" fill="url(#splashBeam)" />
        </Svg>
      </Animated.View>
      <Animated.View
        style={[layer, { opacity: interp(progress.glow, GLOW_OPACITY) }]}
      >
        <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
          <Defs>
            <RadialGradient id="splashLampGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={Colors.headlight} stopOpacity={0.95} />
              <Stop offset="0.45" stopColor={Colors.splashLamp} stopOpacity={0.45} />
              <Stop offset="1" stopColor={Colors.splashLamp} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx="298" cy="108" rx="30" ry="24" fill="url(#splashLampGlow)" />
        </Svg>
      </Animated.View>

      {/* Body, windows, doors, mirror, lights, bumpers. */}
      <View style={layer}>
        <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
          <Defs>
            <ClipPath id="splashBodyClip">
              <Path d={BODY_PATH} />
            </ClipPath>
            <ClipPath id="splashWindowClip">
              <Rect x="45" y="44" width="47" height="40" rx="8" />
              <Rect x="98" y="44" width="46" height="40" rx="8" />
              <Path d="M214 44 H222 Q229 44 234 50 L260 80 Q263 84 258 84 H214 Q210 84 210 80 V48 Q210 44 214 44 Z" />
            </ClipPath>
            <LinearGradient id="splashGlass" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={Colors.splashGlassTop} />
              <Stop offset="1" stopColor={Colors.splashGlassBottom} />
            </LinearGradient>
          </Defs>

          <Ellipse cx="168" cy="165" rx="142" ry="8" fill={Colors.splashShadow} />
          <G stroke={Colors.splashTireRing} strokeWidth={3} strokeLinecap="round" fill="none">
            <Path d="M58 25 H142" />
            <Path d="M66 25 V34 M100 25 V34 M134 25 V34" />
          </G>

          <G clipPath="url(#splashBodyClip)">
            <Rect x="24" y="24" width="290" height="70" fill={Colors.splashWhite} />
            <Rect x="24" y="92" width="290" height="54" fill={Colors.minibusBlue} />
            <Rect x="24" y="92" width="290" height="8" fill={Colors.splashBlueShade} />
            <Rect x="24" y="124" width="290" height="22" fill={Colors.splashBlueDark} />
            <Rect x="24" y="90" width="290" height="5" fill={Colors.accent} />
            <Rect x="24" y="33" width="290" height="5" fill={Colors.minibusWhite} />
            <Rect x="24" y="84" width="290" height="6" fill={Colors.splashSillShade} />
          </G>
          <Path d={BODY_PATH} fill="none" stroke={Colors.splashBodyOutline} strokeWidth={2} />
          <G fill="none" stroke={Colors.splashArch} strokeWidth={5} strokeLinecap="round">
            <Path d="M52 138 A32 32 0 0 1 116 138" />
            <Path d="M208 138 A32 32 0 0 1 272 138" />
          </G>

          <G fill="url(#splashGlass)" stroke={Colors.splashSeal} strokeWidth={2.5}>
            <Rect x="45" y="44" width="47" height="40" rx="8" />
            <Rect x="98" y="44" width="46" height="40" rx="8" />
            <Path d="M214 44 H222 Q229 44 234 50 L260 80 Q263 84 258 84 H214 Q210 84 210 80 V48 Q210 44 214 44 Z" />
          </G>
          <G clipPath="url(#splashWindowClip)" fill={Colors.splashGlassReflection}>
            <Polygon points="56,86 82,42 94,42 68,86" />
            <Polygon points="111,86 137,42 144,42 118,86" />
            <Polygon points="220,86 242,42 252,42 230,86" />
          </G>
          <Path d="M72 44 V84" stroke={Colors.splashSeal} strokeWidth={2} />

          <G transform="rotate(3 228 76)">
            <Rect x="216" y="70" width="30" height="11" rx="2.5" fill={Colors.splashWhite} />
            <Rect x="219" y="73" width="20" height="2.4" rx="1.2" fill={Colors.minibusBlue} />
            <Rect x="219" y="77" width="13" height="2" rx="1" fill={Colors.splashBoardGrey} />
          </G>

          <G fill="none" stroke={Colors.splashDoorSeam} strokeWidth={1.8}>
            <Path d="M148 134 V46 Q148 40 154 40 H200 Q206 40 206 46 V134" />
            <Path d="M208 106 V46 Q208 40 214 40 H223 Q232 40 238 48 L266 81 V108" />
          </G>
          <Path d="M44 112 H146" stroke={Colors.splashRailSeam} strokeWidth={2.4} strokeLinecap="round" />
          <G fill={Colors.splashArch}>
            <Rect x="153" y="103" width="14" height="4.5" rx="2.25" />
            <Rect x="212" y="101" width="13" height="4.5" rx="2.25" />
          </G>

          {/* Open sliding-door window. */}
          <Rect
            x="150"
            y="43"
            width="54"
            height="47"
            rx="8"
            fill={Colors.splashWindowDark}
            stroke={Colors.splashSeal}
            strokeWidth={3}
          />

          <Path d="M258 82 Q268 80 271 70" fill="none" stroke={Colors.splashSeal} strokeWidth={3} strokeLinecap="round" />
          <Rect x="265" y="55" width="12" height="20" rx="5" fill={Colors.splashSeal} />
          <Rect x="268" y="58" width="6" height="14" rx="3" fill={Colors.splashMirrorGlass} />
          <Rect x="34" y="96" width="7" height="20" rx="3" fill={Colors.splashTailLight} />
          <Path
            d="M287 100 Q298 99 299 108 Q299 117 290 117 Q285 117 285 110 V103 Q285 100 287 100 Z"
            fill={Colors.splashHeadlightLens}
            stroke={Colors.splashArch}
            strokeWidth={2}
          />
          <Circle cx="293" cy="108" r="3.6" fill={Colors.splashLamp} />
          <Rect x="277" y="103" width="5" height="10" rx="2.5" fill={Colors.splashIndicator} />
          <Path d="M284 122 H301 M286 126 H301" stroke={Colors.splashArch} strokeWidth={2} strokeLinecap="round" />
          <G fill={Colors.splashArch} stroke={Colors.splashBumperStroke} strokeWidth={1.2}>
            <Rect x="276" y="130" width="31" height="11" rx="5" />
            <Rect x="28" y="130" width="22" height="11" rx="5" />
          </G>
        </Svg>
      </View>

      {/* Gripping hand sliding along the door frame. */}
      <Animated.View
        style={[
          layer,
          { transform: [{ translateY: interp(progress.grip, GRIP_Y, unit) }] },
        ]}
      >
        <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
          <Path d="M177 85 L158 79" stroke={Colors.redatShirt} strokeWidth={11} strokeLinecap="round" />
          <Path d="M158 79 L152 58" stroke={Colors.splashSkinDark} strokeWidth={7.5} strokeLinecap="round" />
          <Rect x="147" y="49" width="11" height="12" rx="5" fill={Colors.splashSkin} />
          <Path d="M148 53 H154 M148 57 H154" stroke={Colors.splashSkinShadow} strokeWidth={1.3} strokeLinecap="round" />
        </Svg>
      </Animated.View>

      {/* The redat, clipped at the window sill (y 91 in the HTML). */}
      <View
        style={{
          position: "absolute",
          left: ART_MIN_X * unit,
          top: ART_MIN_Y * unit,
          width: ART_WIDTH * unit,
          height: (91 - ART_MIN_Y) * unit,
          overflow: "hidden",
        }}
      >
        <Animated.View
          style={{
            width: layer.width,
            height: layer.height,
            transformOrigin: origin(177, 118),
            transform: leanTransform,
          }}
        >
          <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
            <Defs>
              <ClipPath id="splashShirtClip">
                <Path d="M162 108 L164 87 Q166 76 178 74 L191 73 Q203 74 205 86 L208 108 Z" />
              </ClipPath>
            </Defs>
            <G clipPath="url(#splashShirtClip)">
              <Rect x="150" y="66" width="70" height="46" fill={Colors.splashWhite} />
              <G fill={Colors.redatShirt}>
                <Rect x="150" y="73" width="70" height="3.2" />
                <Rect x="150" y="79.6" width="70" height="3.2" />
                <Rect x="150" y="86.2" width="70" height="3.2" />
                <Rect x="150" y="92.8" width="70" height="3.2" />
              </G>
              <Path d="M196 70 H214 V110 H201 Z" fill={Colors.splashShirtShade} />
            </G>
            <Path d="M179 63 L178 76 Q185 83 193 75 L192 66 Z" fill={Colors.splashSkinDark} />
            <Path d="M176 75 Q185 85 196 74" fill="none" stroke={Colors.redatShirt} strokeWidth={3.5} strokeLinecap="round" />
          </Svg>
          {/* Head in profile, looking ahead, bobbing on its own origin. */}
          <Animated.View
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: layer.width,
              height: layer.height,
              transformOrigin: origin(187, 82),
              transform: [{ rotate: interpDeg(progress.head, HEAD_ROTATE) }],
            }}
          >
            <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
              <Path d="M172 54 Q172 39 187 39 Q201 39 202 52 Q202 55 205 59 Q207 62 202.5 63 Q203 72 196 75 Q188 78 181 72 Q172 66 172 54 Z" fill={Colors.splashSkin} />
              <Path d="M172 60 Q167 50 172 43 Q173 36 182 36 Q188 32 194 36 Q203 37 203 47 Q203 50 201 51 Q198 45 190 46 Q186 46 185 52 L183 55 Q177 53 176 60 Q175 64 172 60 Z" fill={Colors.splashHair} />
              <Ellipse cx="180.5" cy="59" rx="3.8" ry="4.8" fill={Colors.splashSkin} stroke={Colors.splashSkinShadow} strokeWidth={1.3} />
              <Path d="M191 51.5 Q195 49.5 199 51" fill="none" stroke={Colors.splashHair} strokeWidth={1.8} strokeLinecap="round" />
              <Ellipse cx="196" cy="56" rx="1.9" ry="2.4" fill={Colors.splashHair} />
              <Circle cx="196.6" cy="55.2" r="0.7" fill={Colors.splashWhite} />
              <Path d="M192 66 Q197 68 201.5 65.5 Q200.5 72 196 71.5 Q193 70.5 192 66 Z" fill={Colors.splashMouth} />
              <Path d="M193.2 66.8 Q197 68 200.6 66.4 L200.2 68 Q197 69.4 194 68.4 Z" fill={Colors.splashWhite} />
              <Circle cx="190" cy="63" r="2.8" fill={Colors.splashCheek} />
            </Svg>
          </Animated.View>
        </Animated.View>
      </View>

      {/* Window sill he leans over. */}
      <View
        style={{
          position: "absolute",
          left: 148 * unit,
          top: 89 * unit,
          width: 58 * unit,
          height: 5 * unit,
          borderRadius: 2.5 * unit,
          backgroundColor: Colors.splashSeal,
        }}
      />

      {/* Beckoning arm: leans with the body, waves from the shoulder. */}
      <Animated.View
        style={[
          layer,
          { transformOrigin: origin(177, 118), transform: leanTransform },
        ]}
      >
        <Animated.View
          style={{
            width: layer.width,
            height: layer.height,
            transformOrigin: origin(198, 88),
            transform: [{ rotate: interpDeg(progress.wave, WAVE_ROTATE) }],
          }}
        >
          <Svg width={layer.width} height={layer.height} viewBox={ART_VIEW_BOX}>
            <Path d="M199 83 L213 93" stroke={Colors.redatShirt} strokeWidth={11} strokeLinecap="round" />
            <Path d="M211 87.5 L207 93.5" stroke={Colors.splashWhite} strokeWidth={3} />
            <Path d="M214 93.5 L229 80" stroke={Colors.splashSkinDark} strokeWidth={7.5} strokeLinecap="round" />
            <Ellipse
              cx="231.5"
              cy="76.5"
              rx="5"
              ry="6.5"
              transform="rotate(38 231.5 76.5)"
              fill={Colors.splashSkin}
            />
            <Path
              d="M230 74 L231 66.5 M233.5 74.5 L237 68 M235.5 77.5 L241 73.5 M228 76 L224 72"
              fill="none"
              stroke={Colors.splashSkin}
              strokeWidth={2.8}
              strokeLinecap="round"
            />
          </Svg>
        </Animated.View>
      </Animated.View>

      <Wheel cx={84} unit={unit} progress={progress.wheel} />
      <Wheel cx={240} unit={unit} progress={progress.wheel} />
    </View>
  );
}

function Wheel({
  cx,
  unit,
  progress,
}: {
  cx: number;
  unit: number;
  progress: Animated.Value;
}) {
  const size = 50 * unit;
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: (cx - 25) * unit,
        top: 115 * unit,
        width: size,
        height: size,
        transform: [{ rotate: interpDeg(progress, WHEEL_ROTATE) }],
      }}
    >
      <Svg width={size} height={size} viewBox="0 0 50 50">
        <Circle cx="25" cy="25" r="25" fill={Colors.tireBlack} />
        <Circle cx="25" cy="25" r="21" fill="none" stroke={Colors.splashTireRing} strokeWidth={2.5} />
        <Circle cx="25" cy="25" r="15" fill={Colors.splashHubcap} />
        <Circle cx="25" cy="25" r="12" fill={Colors.splashHubcapDark} />
        <Path
          d="M25 25 L25 14 M25 25 L35.5 21.6 M25 25 L31.5 33.9 M25 25 L18.5 33.9 M25 25 L14.5 21.6"
          stroke={Colors.splashHubcap}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <Circle cx="25" cy="25" r="8.6" fill={Colors.splashHubcap} />
        <G fill={Colors.splashHubcapDark}>
          <Circle cx="28.8" cy="19.8" r="1.3" />
          <Circle cx="31.1" cy="27" r="1.3" />
          <Circle cx="25" cy="31.4" r="1.3" />
          <Circle cx="18.9" cy="27" r="1.3" />
          <Circle cx="21.2" cy="19.8" r="1.3" />
        </G>
        <Circle cx="25" cy="25" r="3.6" fill={Colors.minibusBlue} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.background,
    zIndex: 50,
    elevation: 50,
  },
  scene: {
    position: "absolute",
    top: 0,
    bottom: 0,
  },
  route: {
    position: "absolute",
    left: 0,
    height: 60,
    zIndex: 1,
  },
  terminal: {
    position: "absolute",
    width: 22,
    height: 22,
  },
  busWrap: {
    position: "absolute",
    zIndex: 2,
  },
  copy: {
    position: "absolute",
    left: 24,
    right: 24,
    alignItems: "center",
    zIndex: 2,
  },
  wordmark: {
    fontWeight: "600",
    color: Colors.primaryText,
    textAlign: "center",
  },
  wordmarkAccent: {
    color: Colors.accent,
  },
  tagline: {
    fontSize: 14.5,
    lineHeight: 21,
    color: Colors.secondaryText,
    marginTop: 10,
    maxWidth: 190,
    textAlign: "center",
  },
  dotsRow: {
    flexDirection: "row",
    gap: 9,
    marginTop: 30,
  },
  queueDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: Colors.accent,
  },
});
