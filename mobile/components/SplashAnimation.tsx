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
  Defs,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { Colors, Spacing } from "../theme";

/**
 * Opening splash animation: the blue/white Addis minibus drives along a
 * dotted lime route line, the redat (conductor) peeking out of the
 * sliding-door window in profile — facing the direction of travel — and
 * beckoning riders in. It brakes to center, headlight glows, and the
 * wordmark rises. Artwork is SVG (react-native-svg) matching the redrawn
 * preview of 2026-12-31; motion is RN Animated. The full version plays on
 * a cold start and a shorter `brief` one when the app is reopened.
 *
 * Contract: this overlay must NEVER trap the user. It finishes on its own
 * (<= ~2.6s), on tap, or via a hard safety timeout, and the app renders
 * and loads underneath it the whole time. Reduce-motion users get the
 * static final frame briefly instead of movement.
 */

interface SplashAnimationProps {
  onFinish: () => void;
  /** Test override; when undefined the system reduce-motion setting wins. */
  reducedMotion?: boolean;
  /** Shorter version, used when the app returns from the background. */
  brief?: boolean;
}

const SAFETY_TIMEOUT_MS = 3200;
const REDUCED_MOTION_HOLD_MS = 900;

export function SplashAnimation({
  onFinish,
  reducedMotion,
  brief = false,
}: SplashAnimationProps) {
  const { width: windowWidth } = useWindowDimensions();
  const [systemReduceMotion, setSystemReduceMotion] = useState<
    boolean | null
  >(null);
  const reduceMotion = reducedMotion ?? systemReduceMotion;

  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  const [routeOpacity] = useState(() => new Animated.Value(0));
  const [busX] = useState(
    () => new Animated.Value(-(windowWidth / 2 + 190)),
  );
  const [busY] = useState(() => new Animated.Value(0));
  const [wheelSpin] = useState(() => new Animated.Value(0));
  const [armWave] = useState(() => new Animated.Value(0));
  const [redatRise] = useState(() => new Animated.Value(0));
  const [glowOpacity] = useState(() => new Animated.Value(0));
  const [wordmarkOpacity] = useState(() => new Animated.Value(0));
  const [wordmarkY] = useState(() => new Animated.Value(16));
  const [dotPulses] = useState(() => [
    new Animated.Value(0.35),
    new Animated.Value(0.35),
    new Animated.Value(0.35),
  ]);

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

    const safety = setTimeout(finish, SAFETY_TIMEOUT_MS);
    const loops: Animated.CompositeAnimation[] = [];
    let sequence: Animated.CompositeAnimation | null = null;
    let holdTimer: ReturnType<typeof setTimeout> | null = null;

    if (reduceMotion) {
      // Static final frame: everything in place, brief hold, done.
      routeOpacity.setValue(1);
      busX.setValue(0);
      busY.setValue(0);
      redatRise.setValue(1);
      glowOpacity.setValue(1);
      wordmarkOpacity.setValue(1);
      wordmarkY.setValue(0);
      dotPulses.forEach((dot) => dot.setValue(1));
      holdTimer = setTimeout(finish, REDUCED_MOTION_HOLD_MS);
    } else {
      const bounce = Animated.loop(
        Animated.sequence([
          Animated.timing(busY, {
            toValue: -3,
            duration: 110,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(busY, {
            toValue: 0,
            duration: 110,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      );
      const wave = Animated.loop(
        Animated.sequence([
          Animated.timing(armWave, {
            toValue: 1,
            duration: 240,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(armWave, {
            toValue: 0,
            duration: 240,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
        ]),
      );
      loops.push(bounce, wave);

      sequence = Animated.sequence([
        Animated.timing(routeOpacity, {
          toValue: 1,
          duration: brief ? 150 : 300,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.parallel([
          Animated.timing(busX, {
            toValue: 0,
            duration: brief ? 650 : 1050,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(wheelSpin, {
            toValue: 1,
            duration: brief ? 650 : 1050,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(redatRise, {
            toValue: 1,
            duration: brief ? 450 : 700,
            easing: Easing.out(Easing.back(1.4)),
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          // Braking dip as the minibus settles.
          Animated.sequence([
            Animated.timing(busY, {
              toValue: 3,
              duration: 110,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.timing(busY, {
              toValue: 0,
              duration: 130,
              easing: Easing.inOut(Easing.quad),
              useNativeDriver: true,
            }),
          ]),
          Animated.timing(glowOpacity, {
            toValue: 1,
            duration: 260,
            useNativeDriver: true,
          }),
          Animated.timing(wordmarkOpacity, {
            toValue: 1,
            duration: 420,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(wordmarkY, {
            toValue: 0,
            duration: 420,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
        Animated.delay(brief ? 250 : 600),
      ]);

      bounce.start();
      wave.start();
      // Queue dots pulse in sequence once the wordmark is up.
      dotPulses.forEach((dot, index) => {
        const pulse = Animated.loop(
          Animated.sequence([
            Animated.delay(index * 160),
            Animated.timing(dot, {
              toValue: 1,
              duration: 280,
              useNativeDriver: true,
            }),
            Animated.timing(dot, {
              toValue: 0.35,
              duration: 280,
              useNativeDriver: true,
            }),
            Animated.delay((dotPulses.length - index - 1) * 160),
          ]),
        );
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
  }, [
    reduceMotion,
    finish,
    routeOpacity,
    busX,
    busY,
    wheelSpin,
    armWave,
    redatRise,
    brief,
    glowOpacity,
    wordmarkOpacity,
    wordmarkY,
    dotPulses,
  ]);

  const wheelRotate = wheelSpin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "720deg"],
  });
  // The minibus is the hero, filling most of the width like the preview.
  const busWidth = Math.min(380, Math.max(240, windowWidth - 32));
  const armRotate = armWave.interpolate({
    inputRange: [0, 1],
    outputRange: ["-14deg", "18deg"],
  });

  return (
    <Pressable
      testID="splash-animation"
      accessibilityRole="button"
      accessibilityLabel="Taxi Connect. Tap to skip the opening animation."
      onPress={finish}
      style={styles.overlay}
    >
      <MapBackdrop />
      <View style={styles.scene}>
        <Animated.View
          style={[
            styles.busWrap,
            {
              transform: [{ translateX: busX }, { translateY: busY }],
            },
          ]}
        >
          <MinibusWithRedat
            width={busWidth}
            redatRise={redatRise}
            wheelRotate={wheelRotate}
            armRotate={armRotate}
            glowOpacity={glowOpacity}
          />
        </Animated.View>

        <Animated.View style={[styles.routeRow, { opacity: routeOpacity }]}>
          <Svg width="100%" height={14} viewBox="0 0 320 14">
            <Path
              d="M14 7 L306 7"
              stroke={Colors.accent}
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray="1 10"
              opacity={0.9}
            />
            <Circle cx="8" cy="7" r="6" fill={Colors.accent} />
            <Circle cx="312" cy="7" r="6" fill={Colors.accent} />
          </Svg>
        </Animated.View>

        <Animated.View
          style={[
            styles.wordmarkWrap,
            {
              opacity: wordmarkOpacity,
              transform: [{ translateY: wordmarkY }],
            },
          ]}
        >
          <Text style={styles.wordmark}>
            Taxi <Text style={styles.wordmarkAccent}>Connect</Text>
          </Text>
          <Text style={styles.tagline}>
            Addis Ababa minibus routes &amp; live queues
          </Text>
          <View style={styles.dotsRow}>
            {dotPulses.map((dot, index) => (
              <Animated.View
                key={index}
                style={[
                  styles.queueDot,
                  {
                    opacity: dot,
                    transform: [
                      {
                        scale: dot.interpolate({
                          inputRange: [0.35, 1],
                          outputRange: [0.8, 1.25],
                        }),
                      },
                    ],
                  },
                ]}
              />
            ))}
          </View>
        </Animated.View>
      </View>
    </Pressable>
  );
}

/** Faint road grid behind the scene, matching the preview's dark map. */
function MapBackdrop() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 360 740"
        preserveAspectRatio="xMidYMid slice"
      >
        <Path
          d="M-30 120 C90 90 210 150 400 96 M-30 300 C110 268 240 330 400 282 M-30 520 C120 486 250 548 400 500 M-30 672 C130 640 260 696 400 652 M64 -30 C84 180 40 460 78 770 M196 -30 C176 200 226 470 190 770 M312 -30 C292 190 338 480 306 770"
          fill="none"
          stroke={Colors.surfaceSubtle}
          strokeWidth={7}
          strokeLinecap="round"
        />
        <Path
          d="M-20 210 C120 176 250 232 390 188 M130 -20 C116 230 158 500 128 760 M-20 612 C130 578 260 632 390 592"
          fill="none"
          stroke={Colors.primaryTint}
          strokeWidth={2}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

// Artwork coordinate system shared by every minibus layer.
const ART_WIDTH = 340;
const ART_HEIGHT = 178;
const ART_VIEW_BOX = `0 0 ${ART_WIDTH} ${ART_HEIGHT}`;
/** The redat is hidden below this line (the window sill). */
const SILL_Y = 91;

/**
 * Side-view minibus with the redat leaning out of the sliding-door window,
 * facing the direction of travel. The redat, his beckoning arm and the
 * wheels are separate layers so each can move on its own.
 */
function MinibusWithRedat({
  width,
  redatRise,
  wheelRotate,
  armRotate,
  glowOpacity,
}: {
  width: number;
  redatRise: Animated.Value;
  wheelRotate: Animated.AnimatedInterpolation<string>;
  armRotate: Animated.AnimatedInterpolation<string>;
  glowOpacity: Animated.Value;
}) {
  const unit = width / ART_WIDTH;
  const height = ART_HEIGHT * unit;
  const redatY = redatRise.interpolate({
    inputRange: [0, 1],
    outputRange: [22 * unit, 0],
  });

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Minibus with the redat calling passengers"
      style={{ width, height }}
    >
      <Svg width={width} height={height} viewBox={ART_VIEW_BOX}>
        {/* Ground shadow and roof rack. */}
        <Path
          d="M26 165 Q26 157 168 157 Q310 157 310 165 Q310 173 168 173 Q26 173 26 165 Z"
          fill={Colors.tireBlack}
          opacity={0.6}
        />
        <Path
          d="M58 25 H142 M66 25 V34 M100 25 V34 M134 25 V34"
          fill="none"
          stroke={Colors.minibusWindow}
          strokeWidth={3}
          strokeLinecap="round"
        />

        {/* Body: white upper, blue lower, lime dividing stripe. */}
        <Path d="M34 132 V54 Q34 34 56 33 H206 Q225 33 237 47 L268 83 Q293 87 299 101 Q302 108 302 118 V132 Q302 138 296 138 H272 A32 32 0 0 0 208 138 H116 A32 32 0 0 0 52 138 H40 Q34 138 34 132 Z" fill={Colors.minibusWhite} />
        <Path
          d="M34 92 H298 Q302 105 302 118 V132 Q302 138 296 138 H272 A32 32 0 0 0 208 138 H116 A32 32 0 0 0 52 138 H40 Q34 138 34 132 Z"
          fill={Colors.minibusBlue}
        />
        <Path
          d="M34 124 H55 Q53 130 52 138 H40 Q34 138 34 132 Z M113 124 H211 Q209 130 208 138 H116 Q115 130 113 124 Z M269 124 H302 V132 Q302 138 296 138 H272 Q271 130 269 124 Z"
          fill={Colors.minibusBlueDark}
          opacity={0.6}
        />
        <Path d="M34 90 H275 L289 95 H34 Z" fill={Colors.accent} />
        <Path
          d="M52 138 A32 32 0 0 1 116 138 M208 138 A32 32 0 0 1 272 138"
          fill="none"
          stroke={Colors.tireBlack}
          strokeWidth={5}
          strokeLinecap="round"
        />

        {/* Windows with rubber seals and reflections. */}
        <Path
          d="M53 44 H84 Q92 44 92 52 V76 Q92 84 84 84 H53 Q45 84 45 76 V52 Q45 44 53 44 Z M106 44 H136 Q144 44 144 52 V76 Q144 84 136 84 H106 Q98 84 98 76 V52 Q98 44 106 44 Z M214 44 H222 Q229 44 234 50 L260 80 Q263 84 258 84 H214 Q210 84 210 80 V48 Q210 44 214 44 Z"
          fill={Colors.minibusWindow}
          stroke={Colors.tireBlack}
          strokeWidth={2.5}
        />
        <Path
          d="M58 83 L81 45 H90 L67 83 Z M112 83 L135 45 H141 L118 83 Z M222 83 L237 58 L244 66 L232 83 Z"
          fill={Colors.minibusWindowReflection}
          opacity={0.45}
        />

        {/* Destination board. */}
        <Rect x="216" y="70" width="30" height="11" rx="2.5" fill={Colors.minibusWhite} />
        <Path d="M220 74 H238" stroke={Colors.minibusBlue} strokeWidth={2.4} strokeLinecap="round" />
        <Path d="M220 78 H231" stroke={Colors.mutedText} strokeWidth={2} strokeLinecap="round" />

        {/* Door seams and handles. */}
        <Path
          d="M148 134 V46 Q148 40 154 40 H200 Q206 40 206 46 V134 M208 106 V46 Q208 40 214 40 H223 Q232 40 238 48 L266 81 V108"
          fill="none"
          stroke={Colors.tireBlack}
          strokeOpacity={0.28}
          strokeWidth={1.8}
        />
        <Rect x="153" y="103" width="14" height="4.5" rx="2.25" fill={Colors.tireBlack} />
        <Rect x="212" y="101" width="13" height="4.5" rx="2.25" fill={Colors.tireBlack} />

        {/* Open sliding-door window. */}
        <Rect
          x="150"
          y="43"
          width="54"
          height="47"
          rx="8"
          fill={Colors.background}
          stroke={Colors.tireBlack}
          strokeWidth={3}
        />

        {/* Mirror, tail light, headlight, grille and bumpers. */}
        <Path
          d="M258 82 Q268 80 271 70"
          fill="none"
          stroke={Colors.tireBlack}
          strokeWidth={3}
          strokeLinecap="round"
        />
        <Rect x="265" y="55" width="12" height="20" rx="5" fill={Colors.tireBlack} />
        <Rect x="268" y="58" width="6" height="14" rx="3" fill={Colors.minibusWindow} />
        <Rect x="34" y="96" width="7" height="20" rx="3" fill={Colors.error} />
        <Path
          d="M287 100 Q298 99 299 108 Q299 117 290 117 Q285 117 285 110 V103 Q285 100 287 100 Z"
          fill={Colors.headlight}
          stroke={Colors.tireBlack}
          strokeWidth={2}
        />
        <Rect x="277" y="103" width="5" height="10" rx="2.5" fill={Colors.warning} />
        <Path
          d="M284 122 H301 M286 126 H301"
          stroke={Colors.tireBlack}
          strokeWidth={2}
          strokeLinecap="round"
        />
        <Rect x="276" y="130" width="31" height="11" rx="5" fill={Colors.tireBlack} />
        <Rect x="28" y="130" width="22" height="11" rx="5" fill={Colors.tireBlack} />
      </Svg>

      {/* The redat rises into the window; clipped at the sill. */}
      <View style={[styles.sillClip, { width, height: SILL_Y * unit }]}>
        <Animated.View style={{ transform: [{ translateY: redatY }] }}>
          <Svg width={width} height={height} viewBox={ART_VIEW_BOX}>
            {/* Arm and hand holding the door frame. */}
            <Path d="M177 85 L158 79" stroke={Colors.redatShirt} strokeWidth={11} strokeLinecap="round" />
            <Path d="M158 79 L152 58" stroke={Colors.redatSkin} strokeWidth={7.5} strokeLinecap="round" />
            <Rect x="147" y="49" width="11" height="12" rx="5" fill={Colors.redatSkin} />
            {/* Striped shirt. */}
            <Path d="M162 108 L164 87 Q166 76 178 74 L191 73 Q203 74 205 86 L208 108 Z" fill={Colors.redatShirt} />
            <Path d="M164.5 82 H204 M163.5 89 H205.5" stroke={Colors.minibusWhite} strokeWidth={3.2} />
            {/* Neck and collar. */}
            <Path d="M179 63 L178 76 Q185 83 193 75 L192 66 Z" fill={Colors.redatSkin} />
            <Path d="M176 75 Q185 85 196 74" fill="none" stroke={Colors.redatShirt} strokeWidth={3.5} strokeLinecap="round" />
            {/* Head in profile, facing forward. */}
            <Path d="M172 54 Q172 39 187 39 Q201 39 202 52 Q202 55 205 59 Q207 62 202.5 63 Q203 72 196 75 Q188 78 181 72 Q172 66 172 54 Z" fill={Colors.redatSkin} />
            <Path d="M172 60 Q167 50 172 43 Q173 36 182 36 Q188 32 194 36 Q203 37 203 47 Q203 50 201 51 Q198 45 190 46 Q186 46 185 52 L183 55 Q177 53 176 60 Q175 64 172 60 Z" fill={Colors.redatHair} />
            <Circle cx="180.5" cy="59" r="4.2" fill={Colors.redatSkin} stroke={Colors.redatHair} strokeOpacity={0.45} strokeWidth={1.3} />
            <Path d="M191 51.5 Q195 49.5 199 51" fill="none" stroke={Colors.redatHair} strokeWidth={1.8} strokeLinecap="round" />
            <Circle cx="196" cy="56" r="2.1" fill={Colors.redatHair} />
            <Path d="M192 66 Q197 68 201.5 65.5 Q200.5 72 196 71.5 Q193 70.5 192 66 Z" fill={Colors.redatHair} />
            <Path d="M193.2 66.8 Q197 68 200.6 66.4 L200.2 68 Q197 69.4 194 68.4 Z" fill={Colors.minibusWhite} />
            <Circle cx="190" cy="63" r="2.8" fill={Colors.redatShirt} opacity={0.3} />
          </Svg>
        </Animated.View>
      </View>

      {/* Window sill he leans over. */}
      <View
        style={[
          styles.sill,
          {
            left: 148 * unit,
            top: 89 * unit,
            width: 58 * unit,
            height: 5 * unit,
          },
        ]}
      />

      {/* Beckoning arm, waving from the shoulder. */}
      <Animated.View
        style={[
          styles.artLayer,
          {
            transformOrigin: `${199 * unit}px ${84 * unit}px`,
            transform: [{ translateY: redatY }, { rotate: armRotate }],
          },
        ]}
      >
        <Svg width={width} height={height} viewBox={ART_VIEW_BOX}>
          <Path d="M199 83 L213 93" stroke={Colors.redatShirt} strokeWidth={11} strokeLinecap="round" />
          <Path d="M211 87.5 L207 93.5" stroke={Colors.minibusWhite} strokeWidth={3} />
          <Path d="M214 93.5 L229 80" stroke={Colors.redatSkin} strokeWidth={7.5} strokeLinecap="round" />
          <Circle cx="231.5" cy="76.5" r="5.8" fill={Colors.redatSkin} />
          <Path d="M230 74 L231 66.5 M233.5 74.5 L237 68 M235.5 77.5 L241 73.5 M228 76 L224 72" fill="none" stroke={Colors.redatSkin} strokeWidth={2.8} strokeLinecap="round" />
        </Svg>
      </Animated.View>

      {/* Headlight glow and beam (fade in on braking). */}
      <Animated.View style={[styles.artLayer, { opacity: glowOpacity }]}>
        <Svg width={width} height={height} viewBox={ART_VIEW_BOX}>
          <Defs>
            <RadialGradient id="headlightGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={Colors.headlight} stopOpacity={0.85} />
              <Stop offset="0.55" stopColor={Colors.warning} stopOpacity={0.35} />
              <Stop offset="1" stopColor={Colors.warning} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Path d="M300 101 L340 88 V130 L300 115 Z" fill={Colors.headlight} opacity={0.18} />
          <Circle cx="297" cy="108" r="26" fill="url(#headlightGlow)" />
        </Svg>
      </Animated.View>

      <Wheel cx={84} unit={unit} rotate={wheelRotate} />
      <Wheel cx={240} unit={unit} rotate={wheelRotate} />
    </View>
  );
}

function Wheel({
  cx,
  unit,
  rotate,
}: {
  cx: number;
  unit: number;
  rotate: Animated.AnimatedInterpolation<string>;
}) {
  const size = 50 * unit;
  return (
    <Animated.View
      style={[
        styles.wheel,
        {
          left: (cx - 25) * unit,
          top: (140 - 25) * unit,
          width: size,
          height: size,
          transform: [{ rotate }],
        },
      ]}
    >
      <Svg width={size} height={size} viewBox="0 0 50 50">
        <Circle cx="25" cy="25" r="25" fill={Colors.tireBlack} />
        <Circle cx="25" cy="25" r="21" fill="none" stroke={Colors.minibusWindow} strokeWidth={2.5} />
        <Circle cx="25" cy="25" r="15" fill={Colors.hubcap} />
        <Circle cx="25" cy="25" r="12" fill={Colors.mutedText} />
        <Path d="M25 25 L25.0 14.0 M25 25 L35.5 21.6 M25 25 L31.5 33.9 M25 25 L18.5 33.9 M25 25 L14.5 21.6" stroke={Colors.hubcap} strokeWidth={4} strokeLinecap="round" />
        <Circle cx="25" cy="25" r="8.6" fill={Colors.hubcap} />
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
    alignItems: "center",
    justifyContent: "center",
  },
  scene: {
    alignItems: "center",
    width: "100%",
    paddingHorizontal: Spacing.xl,
  },
  busWrap: {
    marginBottom: Spacing.md,
    justifyContent: "center",
  },
  routeRow: {
    width: "88%",
    alignItems: "center",
  },
  wordmarkWrap: {
    alignItems: "center",
    marginTop: Spacing.xl,
  },
  wordmark: {
    fontSize: 40,
    fontWeight: "700",
    letterSpacing: -0.5,
    color: Colors.primaryText,
  },
  tagline: {
    fontSize: 14,
    color: Colors.secondaryText,
    marginTop: Spacing.xs,
    textAlign: "center",
  },
  dotsRow: {
    flexDirection: "row",
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },
  queueDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: Colors.accent,
  },

  wordmarkAccent: {
    color: Colors.accent,
  },

  // --- Minibus + redat layers ---
  artLayer: {
    position: "absolute",
    top: 0,
    left: 0,
  },
  sillClip: {
    position: "absolute",
    top: 0,
    left: 0,
    overflow: "hidden",
  },
  sill: {
    position: "absolute",
    borderRadius: 3,
    backgroundColor: Colors.tireBlack,
  },
  wheel: {
    position: "absolute",
  },
});
