import React from "react";
import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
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
        {/* Roof rack. */}
        <Path d="M16 3 H42 M20 3 V7 M38 3 V7" fill="none" stroke={Colors.mutedText} strokeWidth={1.8} strokeLinecap="round" />
        {/* Body: white upper, blue lower, sloped windscreen and short nose. */}
        <Path
          d="M5 42 V13 Q5 6 12 6 H58 Q64 6 68 11 L77 24 Q84 25 85 30 Q86 32 86 36 V42 Q86 44 84 44 H74 A9 9 0 0 0 56 44 H32 A9 9 0 0 0 14 44 H7 Q5 44 5 42 Z"
          fill={Colors.minibusWhite}
        />
        <Path
          d="M5 28 H81 Q86 31 86 36 V42 Q86 44 84 44 H74 A9 9 0 0 0 56 44 H32 A9 9 0 0 0 14 44 H7 Q5 44 5 42 Z"
          fill={Colors.minibusBlue}
        />
        <Path d="M5 27 H80 L83 29 H5 Z" fill={Colors.accent} />
        {/* Windows. */}
        <Rect x="10" y="11" width="13" height="12" rx="3" fill={Colors.minibusWindow} />
        <Rect x="26" y="11" width="13" height="12" rx="3" fill={Colors.minibusWindow} />
        <Rect x="42" y="11" width="14" height="12" rx="3" fill={Colors.minibusWindow} />
        <Path d="M59 11 H63 Q66 11 68 14 L74 23 H59 Z" fill={Colors.minibusWindow} />
        <Path d="M13 23 L20 11 H23 L16 23 Z M45 23 L52 11 H55 L48 23 Z" fill={Colors.minibusWindowReflection} />
        {/* Door seam, headlight. */}
        <Path d="M42 30 V42 M58 30 V38" stroke={Colors.minibusBlueDark} strokeWidth={1.4} />
        <Circle cx="82" cy="34" r="2.6" fill={Colors.headlight} />
        {/* Wheels with hubcaps. */}
        <Circle cx="23" cy="44" r="7.5" fill={Colors.tireBlack} />
        <Circle cx="23" cy="44" r="3.8" fill={Colors.hubcap} />
        <Circle cx="23" cy="44" r="1.3" fill={Colors.minibusBlue} />
        <Circle cx="65" cy="44" r="7.5" fill={Colors.tireBlack} />
        <Circle cx="65" cy="44" r="3.8" fill={Colors.hubcap} />
        <Circle cx="65" cy="44" r="1.3" fill={Colors.minibusBlue} />
      </Svg>
    </View>
  );
}
