import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { Colors } from "../theme";
import { MinibusIcon } from "./MinibusIcon";

/**
 * Preset avatars. The ids are the backend allowlist (migration 009 /
 * PATCH /auth/me/avatar) — never invent new ones client-side. Art is
 * abstract/inclusive glyphs drawn in theme colors; no photos, no upload.
 */
export const AVATAR_OPTIONS = [
  { id: "default", label: "Default" },
  { id: "minibus", label: "Minibus" },
  { id: "redat", label: "Redat" },
  { id: "sunrise", label: "Sunrise" },
  { id: "city", label: "City" },
  { id: "star", label: "Star" },
  { id: "leaf", label: "Leaf" },
  { id: "wave", label: "Wave" },
  { id: "bolt", label: "Bolt" },
  { id: "smile", label: "Smile" },
] as const;

export type AvatarId = (typeof AVATAR_OPTIONS)[number]["id"];

export function isAvatarId(value: string): value is AvatarId {
  return AVATAR_OPTIONS.some((option) => option.id === value);
}

const BACKGROUNDS: Record<AvatarId, string> = {
  default: Colors.avatarDefaultBg,
  minibus: Colors.surfaceSubtle,
  redat: Colors.primarySoft,
  sunrise: Colors.avatarSunriseBg,
  city: Colors.avatarCityBg,
  star: Colors.avatarStarBg,
  leaf: Colors.avatarLeafBg,
  wave: Colors.avatarWaveBg,
  bolt: Colors.avatarBoltBg,
  smile: Colors.avatarSmileBg,
};

function Glyph({ id, size }: { id: AvatarId; size: number }) {
  const s = size;
  switch (id) {
    case "minibus":
      return <MinibusIcon size={Math.round(s * 0.82)} />;
    case "redat":
      // Conductor leaning out, arm raised to call riders.
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Circle cx="30" cy="18" r="8" fill={Colors.redatSkin} />
          <Path d="M22 16 Q30 6 38 16 L38 13 Q30 5 22 13 Z" fill={Colors.redatHair} />
          <Path d="M20 56 L24 30 Q30 25 36 30 L40 56 Z" fill={Colors.redatShirt} />
          <Path d="M36 32 L50 18" stroke={Colors.redatSkin} strokeWidth="6" strokeLinecap="round" />
          <Circle cx="51" cy="17" r="4" fill={Colors.redatSkin} />
          <Path d="M24 34 L14 46" stroke={Colors.redatSkin} strokeWidth="6" strokeLinecap="round" />
        </Svg>
      );
    case "sunrise":
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Path d="M18 44 A14 14 0 0 1 46 44 Z" fill={Colors.warning} />
          <Path d="M32 14 V20 M16 22 L20 27 M48 22 L44 27" stroke={Colors.warning} strokeWidth="4" strokeLinecap="round" />
          <Path d="M10 50 H54" stroke={Colors.accent} strokeWidth="4" strokeLinecap="round" />
        </Svg>
      );
    case "city":
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Rect x="12" y="26" width="12" height="28" rx="2" fill={Colors.minibusWhite} />
          <Rect x="27" y="14" width="13" height="40" rx="2" fill={Colors.accent} />
          <Rect x="43" y="32" width="10" height="22" rx="2" fill={Colors.minibusBlueLight} />
          <Rect x="31" y="20" width="5" height="5" fill={Colors.onAccent} />
          <Rect x="31" y="29" width="5" height="5" fill={Colors.onAccent} />
          <Rect x="15" y="32" width="5" height="5" fill={Colors.minibusWindow} />
        </Svg>
      );
    case "star":
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Path
            d="M32 10 L39 26 L56 27 L43 38 L47 55 L32 45 L17 55 L21 38 L8 27 L25 26 Z"
            fill={Colors.accent}
          />
        </Svg>
      );
    case "leaf":
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Path d="M50 12 Q18 16 14 46 Q14 52 20 52 Q48 50 50 12 Z" fill={Colors.avatarLeaf} />
          <Path d="M18 50 Q30 32 46 18" stroke={Colors.avatarLeafBg} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </Svg>
      );
    case "wave":
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Path d="M6 26 Q16 16 26 26 T46 26 T66 26" stroke={Colors.avatarWave} strokeWidth="5" fill="none" strokeLinecap="round" />
          <Path d="M6 40 Q16 30 26 40 T46 40 T66 40" stroke={Colors.accent} strokeWidth="5" fill="none" strokeLinecap="round" />
        </Svg>
      );
    case "bolt":
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Path d="M36 6 L14 38 H29 L24 58 L50 26 H35 Z" fill={Colors.warning} />
        </Svg>
      );
    case "smile":
      return (
        <Svg width={s} height={s} viewBox="0 0 64 64">
          <Circle cx="32" cy="32" r="20" fill={Colors.redatSkin} />
          <Path d="M12 30 Q14 10 32 10 Q50 10 52 30 Q44 18 32 18 Q20 18 12 30 Z" fill={Colors.redatHair} />
          <Circle cx="25" cy="32" r="2.6" fill={Colors.redatHair} />
          <Circle cx="39" cy="32" r="2.6" fill={Colors.redatHair} />
          <Path d="M24 41 Q32 48 40 41" stroke={Colors.redatHair} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </Svg>
      );
    default:
      return null;
  }
}

interface AvatarArtProps {
  avatarId: string;
  size?: number;
  /** Email initial shown for the "default" avatar when available. */
  initial?: string;
  testID?: string;
}

/** Current avatar disc. Unknown ids fall back to the default art. */
export function AvatarArt({
  avatarId,
  size = 64,
  initial,
  testID,
}: AvatarArtProps) {
  const id: AvatarId = isAvatarId(avatarId) ? avatarId : "default";
  const label =
    AVATAR_OPTIONS.find((option) => option.id === id)?.label ?? "Default";
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${label} avatar`}
      style={[
        styles.disc,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: BACKGROUNDS[id],
        },
      ]}
    >
      {id === "default" ? (
        initial ? (
          <Text
            style={[styles.initial, { fontSize: Math.round(size * 0.44) }]}
          >
            {initial}
          </Text>
        ) : (
          <MinibusIcon size={Math.round(size * 0.82)} />
        )
      ) : (
        <Glyph id={id} size={Math.round(size * 0.86)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  disc: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  initial: {
    fontWeight: "700",
    color: Colors.onAccent,
  },
});
