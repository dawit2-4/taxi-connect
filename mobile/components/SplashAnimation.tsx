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
import { Colors, Spacing } from "../theme";

/**
 * Opening splash animation (Stage 5): the blue/white Addis minibus drives
 * along a dotted lime route line, the redat (conductor) peeking out of the
 * sliding-door window in profile — facing the direction of travel — and
 * beckoning riders in. It brakes to center, headlight glows, and the
 * wordmark rises. Drawn entirely with Views + RN Animated (no new deps,
 * no react-native-svg).
 *
 * Contract: this overlay must NEVER trap the user. It finishes on its own
 * (<= ~2.4s), on tap, or via a hard safety timeout, and the app renders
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
            { transform: [{ translateX: busX }, { translateY: busY }] },
          ]}
        >
          <MinibusWithRedat
            wheelRotate={wheelRotate}
            armRotate={armRotate}
            glowOpacity={glowOpacity}
          />
        </Animated.View>

        <Animated.View style={[styles.routeRow, { opacity: routeOpacity }]}>
          <View style={styles.terminalDot} />
          <View style={styles.routeLine} />
          <View style={styles.terminalDot} />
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
 * Side-view minibus (240 wide) with the redat leaning out of the open
 * sliding-door window. His head is in profile facing right — the direction
 * of travel — one hand gripping the door frame, the other beckoning.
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
      <View style={styles.busBody}>
        <View style={styles.busUpper}>
          <View style={styles.windowBand}>
            <View style={styles.windowPane} />
            <View style={styles.windowPane} />
            {/* Open sliding-door window the redat leans out of. */}
            <View style={styles.doorWindow} />
            <View style={styles.windowPaneWide} />
          </View>
        </View>
        <View style={styles.busLower}>
          <View style={styles.doorOutline} />
          <Animated.View style={[styles.headlightGlow, { opacity: glowOpacity }]} />
          <View style={styles.headlight} />
        </View>
      </View>

      {/* Redat: torso in the doorway, head/arms outside the van. */}
      <View style={styles.redat}>
        <View style={styles.redatTorso}>
          <View style={styles.shirtStripe} />
          <View style={styles.shirtStripe} />
          <View style={styles.shirtStripe} />
        </View>
        {/* Grip arm up-back to the door frame. */}
        <View style={styles.gripArm} />
        {/* Beckoning arm reaching forward, animated wave. */}
        <Animated.View
          style={[styles.beckonArm, { transform: [{ rotate: armRotate }] }]}
        >
          <View style={styles.beckonHand} />
        </Animated.View>
        {/* Profile head facing right (direction of travel). */}
        <View style={styles.redatHead}>
          <View style={styles.redatHair} />
          <View style={styles.redatNose} />
          <View style={styles.redatEye} />
          <View style={styles.redatEar} />
        </View>
      </View>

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
    <View style={[styles.wheel, style]}>
      <Animated.View
        style={[styles.wheelInner, { transform: [{ rotate }] }]}
      >
        <View style={[styles.spoke, styles.spokeVertical]} />
        <View style={[styles.spoke, styles.spokeDiagonalA]} />
        <View style={[styles.spoke, styles.spokeDiagonalB]} />
        <View style={styles.hub} />
      </Animated.View>
    </View>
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
    marginBottom: Spacing.sm,
  },
  routeRow: {
    flexDirection: "row",
    alignItems: "center",
    width: "82%",
  },
  terminalDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.accent,
  },
  routeLine: {
    flex: 1,
    borderTopWidth: 3,
    borderStyle: "dashed",
    borderColor: Colors.accent,
    marginHorizontal: Spacing.sm,
    opacity: 0.85,
  },
  wordmarkWrap: {
    alignItems: "center",
    marginTop: Spacing.xl,
  },
  wordmark: {
    fontSize: 34,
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

  // --- Minibus + redat art (240 x ~150) ---
  bus: {
    width: 240,
    height: 152,
    position: "relative",
  },
  busBody: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 26,
    height: 104,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 34,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
    overflow: "hidden",
  },
  busUpper: {
    height: 56,
    backgroundColor: Colors.minibusWhite,
    paddingTop: 9,
    paddingHorizontal: 12,
  },
  windowBand: {
    flexDirection: "row",
    gap: 6,
    height: 38,
  },
  windowPane: {
    width: 34,
    borderRadius: 7,
    backgroundColor: Colors.background,
  },
  windowPaneWide: {
    flex: 1,
    borderRadius: 7,
    backgroundColor: Colors.background,
  },
  doorWindow: {
    width: 52,
    borderRadius: 7,
    backgroundColor: Colors.background,
    borderWidth: 2,
    borderColor: Colors.minibusBlue,
  },
  busLower: {
    flex: 1,
    backgroundColor: Colors.minibusBlue,
  },
  doorOutline: {
    position: "absolute",
    left: 86,
    top: 2,
    width: 52,
    height: 42,
    borderWidth: 2,
    borderColor: Colors.minibusWhite,
    opacity: 0.55,
    borderRadius: 6,
  },
  headlightGlow: {
    position: "absolute",
    right: 2,
    top: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.warningSoft,
  },
  headlight: {
    position: "absolute",
    right: 10,
    top: 16,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: Colors.warning,
  },

  redat: {
    position: "absolute",
    // Door window sits at left 86..138 in body coords; body top is 26.
    left: 92,
    top: 0,
    width: 84,
    height: 96,
  },
  redatTorso: {
    position: "absolute",
    left: 2,
    top: 44,
    width: 34,
    height: 52,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 14,
    backgroundColor: Colors.redatShirt,
    overflow: "hidden",
    transform: [{ rotate: "7deg" }],
  },
  shirtStripe: {
    height: 7,
    marginTop: 7,
    backgroundColor: Colors.minibusWhite,
  },
  gripArm: {
    position: "absolute",
    left: -6,
    top: 30,
    width: 30,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.redatSkin,
    transform: [{ rotate: "-38deg" }],
  },
  beckonArm: {
    position: "absolute",
    left: 26,
    top: 48,
    width: 42,
    height: 11,
    borderRadius: 6,
    backgroundColor: Colors.redatSkin,
    // Pivot near the shoulder so the wave reads as a beckon.
    transformOrigin: "4px 50%",
  },
  beckonHand: {
    position: "absolute",
    right: -6,
    top: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.redatSkin,
  },
  redatHead: {
    position: "absolute",
    left: 16,
    top: 2,
    width: 40,
    height: 44,
    borderRadius: 20,
    backgroundColor: Colors.redatSkin,
    transform: [{ rotate: "6deg" }],
  },
  redatHair: {
    position: "absolute",
    left: -2,
    top: -3,
    width: 34,
    height: 22,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 16,
    borderBottomLeftRadius: 10,
    backgroundColor: Colors.redatHair,
  },
  redatNose: {
    position: "absolute",
    right: -6,
    top: 20,
    width: 12,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.redatSkin,
  },
  redatEye: {
    position: "absolute",
    right: 9,
    top: 17,
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.redatHair,
  },
  redatEar: {
    position: "absolute",
    left: 9,
    top: 20,
    width: 8,
    height: 11,
    borderRadius: 4,
    backgroundColor: Colors.redatSkin,
    borderWidth: 1,
    borderColor: Colors.redatHair,
  },

  wheel: {
    position: "absolute",
    bottom: 0,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.background,
    borderWidth: 3,
    borderColor: Colors.surfaceSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  wheelRear: {
    left: 26,
  },
  wheelFront: {
    right: 26,
  },
  wheelInner: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  spoke: {
    position: "absolute",
    width: 4,
    height: 30,
    borderRadius: 2,
    backgroundColor: Colors.secondaryText,
  },
  spokeVertical: {},
  spokeDiagonalA: {
    transform: [{ rotate: "60deg" }],
  },
  spokeDiagonalB: {
    transform: [{ rotate: "120deg" }],
  },
  hub: {
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: Colors.minibusWhite,
  },
});
