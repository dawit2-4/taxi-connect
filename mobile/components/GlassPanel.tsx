import React, { createContext, useContext, useRef } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { BlurTargetView, BlurView } from "expo-blur";
import { Colors, Radius } from "../theme";

// Android blur (expo-blur SDK 57): a BlurView only blurs content inside a
// BlurTargetView it is pointed at via the `blurTarget` ref, and the map must
// render with androidView="texture" to be capturable. GlassBlurTarget wraps
// the map once (in App) and shares its ref through context so every
// GlassPanel above the map blurs the map behind it.
const BlurTargetContext = createContext<React.RefObject<View | null> | null>(null);

export function GlassBlurTarget({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const targetRef = useRef<View | null>(null);
  return (
    <BlurTargetContext.Provider value={targetRef}>
      <BlurTargetView ref={targetRef} style={style}>
        {children}
      </BlurTargetView>
    </BlurTargetContext.Provider>
  );
}

// Below Android 12 (API 31) native blur is too costly on low-end phones;
// render a more opaque panel instead. blurMethod "dimezisBlurViewSdk31Plus"
// also falls back to no-blur natively below API 31.
export function isBlurSupported(): boolean {
  return Platform.OS !== "android" || Number(Platform.Version) >= 31;
}

interface GlassPanelProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  borderRadius?: number;
  testID?: string;
}

export function GlassPanel({
  children,
  style,
  intensity = 40,
  borderRadius = Radius.lg,
  testID,
}: GlassPanelProps) {
  const blurTarget = useContext(BlurTargetContext);
  const panelStyle = [styles.panel, { borderRadius }, style];

  if (!isBlurSupported()) {
    return (
      <View style={[panelStyle, styles.opaque]} testID={testID}>
        {children}
      </View>
    );
  }

  return (
    <BlurView
      intensity={intensity}
      tint="dark"
      blurMethod="dimezisBlurViewSdk31Plus"
      blurTarget={blurTarget ?? undefined}
      style={panelStyle}
      testID={testID}
    >
      <View style={[styles.tint, { borderRadius }]} pointerEvents="none" />
      {children}
    </BlurView>
  );
}

const styles = StyleSheet.create({
  panel: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    borderTopColor: Colors.glassHighlight,
    backgroundColor: Colors.glass,
  },
  tint: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.glass,
  },
  opaque: {
    backgroundColor: Colors.glassOpaque,
  },
});
