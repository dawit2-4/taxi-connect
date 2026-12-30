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
  G,
  LinearGradient,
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
 * wordmark rises. Artwork is SVG (react-native-svg, approved by Dawit
 * 2026-12-30) matching the approved preview; motion is RN Animated.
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
}

const SAFETY_TIMEOUT_MS = 3200;
const REDUCED_MOTION_HOLD_MS = 900;

export function SplashAnimation({
  onFinish,
  reducedMotion,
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
          duration: 300,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.parallel([
          Animated.timing(busX, {
            toValue: 0,
            duration: 1050,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(wheelSpin, {
            toValue: 1,
            duration: 1050,
            easing: Easing.out(Easing.cubic),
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
        Animated.delay(600),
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
    glowOpacity,
    wordmarkOpacity,
    wordmarkY,
    dotPulses,
  ]);

  const wheelRotate = wheelSpin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "720deg"],
  });
  // The minibus is the hero, filling most of the width like the preview
  // (240pt artwork scaled up on wider phones).
  const busScale = Math.min(1.4, Math.max(1, (windowWidth - 32) / 240));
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
      <View style={styles.scene}>
        <Animated.View
          style={[
            styles.busWrap,
            {
              height: 152 * busScale,
              transform: [
                { translateX: busX },
                { translateY: busY },
                { scale: busScale },
              ],
            },
          ]}
        >
          <MinibusWithRedat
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
          <Text style={styles.wordmark}>Taxi Connect</Text>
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

/**
 * Side-view minibus (240x152pt, SVG viewBox 480x304) with the redat
 * leaning out of the open sliding-door window. His head is in profile
 * facing right — the direction of travel — mouth open calling, one hand
 * gripping the door frame, the other beckoning. Wheels and the beckoning
 * arm are animated overlays so they can rotate independently.
 */
function MinibusWithRedat({
  wheelRotate,
  armRotate,
  glowOpacity,
}: {
  wheelRotate: Animated.AnimatedInterpolation<string>;
  armRotate: Animated.AnimatedInterpolation<string>;
  glowOpacity: Animated.Value;
}) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Minibus with the redat calling passengers"
      style={styles.bus}
    >
      <Svg width={240} height={152} viewBox="0 0 480 304">
        <Defs>
          <LinearGradient id="busWhite" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={Colors.minibusWhite} />
            <Stop offset="1" stopColor={Colors.hubcap} />
          </LinearGradient>
          <LinearGradient id="busBlue" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={Colors.minibusBlueLight} />
            <Stop offset="0.35" stopColor={Colors.minibusBlue} />
            <Stop offset="1" stopColor={Colors.minibusBlueDark} />
          </LinearGradient>
          <LinearGradient id="busWindow" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={Colors.minibusWindow} />
            <Stop offset="1" stopColor={Colors.background} />
          </LinearGradient>
          <ClipPath id="windowClip">
            <Rect x="30" y="72" width="62" height="72" rx="13" />
            <Rect x="104" y="72" width="62" height="72" rx="13" />
            <Path d="M356 72 L408 72 Q434 72 446 104 L454 144 L356 144 Z" />
          </ClipPath>
        </Defs>

        {/* Body with wheel-arch cutouts (white upper). */}
        <Path
          d="M10 258 L10 104 Q10 54 62 54 L386 54 Q428 54 452 104 L466 150 Q472 168 472 192 L472 232 Q472 258 446 258 L434 258 A52 52 0 0 0 330 258 L150 258 A52 52 0 0 0 46 258 L24 258 Q10 258 10 244 Z"
          fill="url(#busWhite)"
        />
        {/* Blue lower body. */}
        <Path
          d="M10 168 L472 168 L472 232 Q472 258 446 258 L434 258 A52 52 0 0 0 330 258 L150 258 A52 52 0 0 0 46 258 L24 258 Q10 258 10 244 Z"
          fill="url(#busBlue)"
        />
        {/* Dividing stripe. */}
        <Rect x="10" y="162" width="462" height="7" fill={Colors.minibusBlueDark} opacity={0.55} />

        {/* Tinted windows with diagonal reflection. */}
        <G clipPath="url(#windowClip)">
          <Rect x="24" y="66" width="436" height="84" fill="url(#busWindow)" />
          <Path
            d="M44 150 L96 66 L118 66 L66 150 Z M372 150 L424 66 L442 66 L390 150 Z"
            fill={Colors.minibusWindowReflection}
          />
        </G>

        {/* Open sliding-door window (dark opening the redat leans from). */}
        <Rect x="178" y="72" width="104" height="72" rx="13" fill={Colors.background} />
        <Rect
          x="178"
          y="72"
          width="104"
          height="72"
          rx="13"
          fill="none"
          stroke={Colors.minibusBlue}
          strokeWidth={4}
        />
        {/* Sliding-door outline on the blue lower body. */}
        <Rect
          x="178"
          y="174"
          width="104"
          height="80"
          rx="10"
          fill="none"
          stroke={Colors.minibusWhite}
          strokeOpacity={0.55}
          strokeWidth={3.5}
        />

        {/* Headlight. */}
        <Circle cx="452" cy="196" r="13" fill={Colors.headlight} />
        <Circle cx="452" cy="196" r="13" fill="none" stroke={Colors.warning} strokeWidth={3} />

        {/* Redat torso (striped shirt) leaning out of the doorway. */}
        <G transform="rotate(7 215 190)">
          <Path
            d="M182 252 L186 168 Q188 146 212 144 L238 144 Q260 146 262 170 L264 252 Z"
            fill={Colors.redatShirt}
          />
          <Rect x="184" y="172" width="80" height="13" fill={Colors.minibusWhite} />
          <Rect x="184" y="198" width="80" height="13" fill={Colors.minibusWhite} />
          <Rect x="184" y="224" width="80" height="13" fill={Colors.minibusWhite} />
        </G>
        {/* Grip arm up-back to the door frame, hand on the frame. */}
        <Path
          d="M200 158 Q168 128 176 96"
          fill="none"
          stroke={Colors.redatSkin}
          strokeWidth={19}
          strokeLinecap="round"
        />
        <Circle cx="177" cy="92" r="13" fill={Colors.redatSkin} />

        {/* Profile head facing right (direction of travel), mouth open. */}
        <Path
          d="M222 128 Q214 84 238 58 Q262 34 292 44 Q316 52 320 78 L332 96 Q336 102 328 106 L322 108 Q326 116 320 122 Q326 130 318 136 Q306 152 282 154 L252 154 Q228 152 222 128 Z"
          fill={Colors.redatSkin}
        />
        {/* Open calling mouth. */}
        <Path
          d="M306 118 Q320 120 319 130 Q318 141 305 140 Q299 129 306 118 Z"
          fill={Colors.redatHair}
        />
        {/* Hair cap. */}
        <Path
          d="M220 104 Q214 58 244 40 Q276 22 306 40 Q322 50 324 72 Q300 54 272 56 Q238 58 228 92 Q224 104 220 104 Z"
          fill={Colors.redatHair}
        />
        {/* Eye + ear. */}
        <Circle cx="298" cy="88" r="5" fill={Colors.redatHair} />
        <Path
          d="M252 92 Q242 94 243 106 Q244 118 254 119"
          fill="none"
          stroke={Colors.redatHair}
          strokeWidth={4}
          strokeLinecap="round"
        />
      </Svg>

      {/* Headlight glow (fades in on braking). */}
      <Animated.View style={[styles.glow, { opacity: glowOpacity }]}>
        <Svg width={64} height={64} viewBox="0 0 64 64">
          <Defs>
            <RadialGradient id="headlightGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={Colors.headlight} stopOpacity={0.85} />
              <Stop offset="0.55" stopColor={Colors.warning} stopOpacity={0.35} />
              <Stop offset="1" stopColor={Colors.warning} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx="32" cy="32" r="32" fill="url(#headlightGlow)" />
        </Svg>
      </Animated.View>

      {/* Beckoning arm reaching forward, animated wave from the shoulder. */}
      <Animated.View
        style={[styles.beckonArm, { transform: [{ rotate: armRotate }] }]}
      >
        <Svg width={64} height={30} viewBox="0 0 128 60">
          <Path
            d="M8 34 Q52 22 96 26"
            fill="none"
            stroke={Colors.redatSkin}
            strokeWidth={19}
            strokeLinecap="round"
          />
          {/* Hand with curled beckoning fingers. */}
          <Circle cx="104" cy="27" r="14" fill={Colors.redatSkin} />
          <Path
            d="M112 16 Q124 18 122 28 M114 30 Q126 34 120 42"
            fill="none"
            stroke={Colors.redatSkin}
            strokeWidth={8}
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>

      <Wheel rotate={wheelRotate} style={styles.wheelRear} />
      <Wheel rotate={wheelRotate} style={styles.wheelFront} />
    </View>
  );
}

function Wheel({
  rotate,
  style,
}: {
  rotate: Animated.AnimatedInterpolation<string>;
  style: object;
}) {
  return (
    <Animated.View style={[styles.wheel, style, { transform: [{ rotate }] }]}>
      <Svg width={46} height={46} viewBox="0 0 92 92">
        <Circle cx="46" cy="46" r="44" fill={Colors.tireBlack} />
        <Circle
          cx="46"
          cy="46"
          r="44"
          fill="none"
          stroke={Colors.surfaceSubtle}
          strokeWidth={4}
        />
        <G stroke={Colors.secondaryText} strokeWidth={7} strokeLinecap="round">
          <Path d="M46 16 L46 76" />
          <Path d="M20 31 L72 61" />
          <Path d="M72 31 L20 61" />
        </G>
        <Circle cx="46" cy="46" r="14" fill={Colors.hubcap} />
        <Circle cx="46" cy="46" r="5" fill={Colors.tireBlack} />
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

  // --- Minibus + redat art (240 x 152pt) ---
  bus: {
    width: 240,
    height: 152,
    position: "relative",
  },
  glow: {
    position: "absolute",
    // Headlight center is (226, 98)pt in bus coords.
    right: -18,
    top: 66,
    width: 64,
    height: 64,
  },
  beckonArm: {
    position: "absolute",
    // Shoulder at ~(124, 80)pt; pivot near the shoulder for the wave.
    left: 118,
    top: 66,
    width: 64,
    height: 30,
    transformOrigin: "6px 50%",
  },
  wheel: {
    position: "absolute",
    bottom: 0,
    width: 46,
    height: 46,
  },
  wheelRear: {
    left: 26,
  },
  wheelFront: {
    right: 26,
  },
});
