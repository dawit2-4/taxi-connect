import React from "react";
import { StyleSheet, View } from "react-native";
import { Colors } from "../theme";

// Side-view Addis Ababa minibus (white upper body, blue lower body), drawn
// with plain Views — react-native-svg is not a dependency. `size` is the
// body width; height is ~0.59 * size. Reads at 22-44px in markers and rows.
export function MinibusIcon({ size = 28 }: { size?: number }) {
  const u = size / 44;
  const wheel = 9 * u;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Minibus"
      style={[styles.root, { width: size, height: 26 * u }]}
    >
      <View
        style={[
          styles.body,
          {
            width: size,
            height: 21 * u,
            borderTopLeftRadius: 7 * u,
            borderTopRightRadius: 9 * u,
            borderBottomLeftRadius: 4 * u,
            borderBottomRightRadius: 4 * u,
          },
        ]}
      >
        <View style={[styles.upper, { height: 12 * u }]}>
          <View
            style={[
              styles.windowBand,
              {
                height: 7 * u,
                marginTop: 2.5 * u,
                marginHorizontal: 3 * u,
                borderRadius: 2.5 * u,
              },
            ]}
          >
            <View style={[styles.windowDivider, { width: 1.6 * u }]} />
            <View style={[styles.windowDivider, { width: 1.6 * u }]} />
            <View style={[styles.windowDivider, { width: 1.6 * u }]} />
          </View>
        </View>
        <View style={[styles.lower, { height: 9 * u }]}>
          <View
            style={[
              styles.doorOutline,
              {
                width: 9 * u,
                height: 8 * u,
                marginLeft: 13 * u,
                borderWidth: Math.max(0.75, 1 * u),
                borderRadius: 1.5 * u,
              },
            ]}
          />
          <View
            style={[
              styles.headlight,
              {
                width: 3.5 * u,
                height: 3.5 * u,
                borderRadius: 1.75 * u,
                marginRight: 2 * u,
              },
            ]}
          />
        </View>
      </View>
      <View
        style={[
          styles.wheel,
          {
            width: wheel,
            height: wheel,
            borderRadius: wheel / 2,
            left: 6 * u,
            bottom: 0,
          },
        ]}
      >
        <View
          style={[
            styles.hub,
            { width: 4 * u, height: 4 * u, borderRadius: 2 * u },
          ]}
        />
      </View>
      <View
        style={[
          styles.wheel,
          {
            width: wheel,
            height: wheel,
            borderRadius: wheel / 2,
            right: 6 * u,
            bottom: 0,
          },
        ]}
      >
        <View
          style={[
            styles.hub,
            { width: 4 * u, height: 4 * u, borderRadius: 2 * u },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: "relative",
  },
  body: {
    overflow: "hidden",
  },
  upper: {
    backgroundColor: Colors.minibusWhite,
  },
  windowBand: {
    backgroundColor: Colors.background,
    flexDirection: "row",
    alignItems: "stretch",
    justifyContent: "space-evenly",
  },
  windowDivider: {
    backgroundColor: Colors.minibusWhite,
  },
  lower: {
    backgroundColor: Colors.minibusBlue,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  doorOutline: {
    borderColor: Colors.minibusWhite,
    opacity: 0.55,
  },
  headlight: {
    backgroundColor: Colors.minibusWhite,
    marginTop: 2,
  },
  wheel: {
    position: "absolute",
    backgroundColor: Colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  hub: {
    backgroundColor: Colors.minibusWhite,
  },
});
