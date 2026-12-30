import React from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from "react-native-svg";
import { Colors } from "../theme";

// Side-view Addis Ababa minibus (white upper body, blue lower body), drawn
// as SVG (react-native-svg) to match the approved splash artwork. `size`
// is the body width; height is ~0.59 * size. Reads at 22-44px in markers
// and rows.
export function MinibusIcon({ size = 28 }: { size?: number }) {
  const height = Math.round(size * 0.59);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Minibus"
      style={{ width: size, height }}
    >
      <Svg width={size} height={height} viewBox="0 0 88 52">
        <Defs>
          <LinearGradient id="minibusBlue" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={Colors.minibusBlueLight} />
            <Stop offset="1" stopColor={Colors.minibusBlueDark} />
          </LinearGradient>
        </Defs>
        {/* Body: white upper, blue lower, sloped front (right). */}
        <Path
          d="M6 44 L6 14 Q6 6 14 6 L62 6 Q72 6 78 16 L83 26 Q85 30 85 34 L85 40 Q85 44 81 44 L74 44 A9 9 0 0 0 56 44 L32 44 A9 9 0 0 0 14 44 Z"
          fill={Colors.minibusWhite}
        />
        <Path
          d="M6 30 L85 30 L85 40 Q85 44 81 44 L74 44 A9 9 0 0 0 56 44 L32 44 A9 9 0 0 0 14 44 L6 44 Z"
          fill="url(#minibusBlue)"
        />
        {/* Window band with dividers + reflection. */}
        <Rect x="11" y="11" width="13" height="13" rx="3" fill={Colors.minibusWindow} />
        <Rect x="27" y="11" width="13" height="13" rx="3" fill={Colors.minibusWindow} />
        <Rect x="43" y="11" width="15" height="13" rx="3" fill={Colors.minibusWindow} />
        <Path
          d="M61 11 L70 11 Q76 11 79 18 L80 24 L61 24 Z"
          fill={Colors.minibusWindow}
        />
        <Path
          d="M14 24 L22 11 L26 11 L18 24 Z M46 24 L54 11 L57 11 L49 24 Z"
          fill={Colors.minibusWindowReflection}
        />
        {/* Sliding-door outline + headlight. */}
        <Rect
          x="42"
          y="27"
          width="17"
          height="16"
          rx="2"
          fill="none"
          stroke={Colors.minibusWhite}
          strokeOpacity={0.55}
          strokeWidth={1.4}
        />
        <Circle cx="80" cy="35" r="2.6" fill={Colors.headlight} />
        {/* Wheels with hubcaps. */}
        <Circle cx="23" cy="44" r="7.5" fill={Colors.tireBlack} />
        <Circle cx="23" cy="44" r="3.4" fill={Colors.hubcap} />
        <Circle cx="65" cy="44" r="7.5" fill={Colors.tireBlack} />
        <Circle cx="65" cy="44" r="3.4" fill={Colors.hubcap} />
      </Svg>
    </View>
  );
}
