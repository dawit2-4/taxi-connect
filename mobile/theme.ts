// Dark frosted-glass design tokens (Stage 1 redesign, 2026-12-30).
// All component colors must come from here — no hard-coded hex/rgba in components.
export const Colors = {
  // Brand & accent (lime accent on dark glass; no purple anywhere)
  primary: "#C8F26A",
  primaryDark: "#A8D94E",
  primarySoft: "rgba(200, 242, 106, 0.16)",
  primaryTint: "rgba(200, 242, 106, 0.08)",
  accent: "#C8F26A",
  onAccent: "#10160A",

  // Surfaces
  background: "#0B0F0E",
  surface: "rgba(14, 20, 18, 0.92)",
  surfaceSubtle: "rgba(255, 255, 255, 0.07)",
  glass: "rgba(14, 20, 18, 0.76)",
  glassOpaque: "rgba(14, 20, 18, 0.94)",
  glassBorder: "rgba(255, 255, 255, 0.14)",
  glassHighlight: "rgba(255, 255, 255, 0.24)",

  // Typography
  primaryText: "#F4F7F5",
  secondaryText: "#B9C4BE",
  mutedText: "#8FA39A",
  onPrimary: "#10160A",

  // Borders & dividers
  border: "rgba(255, 255, 255, 0.14)",
  handle: "rgba(255, 255, 255, 0.3)",

  // Semantic states
  error: "#FF8A7A",
  errorSoft: "rgba(255, 138, 122, 0.14)",
  warning: "#FFC46B",
  warningSoft: "rgba(255, 196, 107, 0.14)",
  success: "#C8F26A",
  userLocation: "#4DA3FF",
  userLocationHalo: "rgba(77, 163, 255, 0.22)",

  // Minibus identity (original small blue/white glyph)
  minibusBlue: "#2F6FE0",
  minibusBlueDark: "#1D4FA3",
  minibusBlueLight: "#5B8DEF",
  minibusWhite: "#FFFFFF",
  minibusWindow: "#12262B",
  minibusWindowReflection: "rgba(255, 255, 255, 0.32)",
  tireBlack: "#101314",
  hubcap: "#D8DEE2",
  headlight: "#FFE9A8",

  // Redat (conductor) illustration — splash animation + walkthrough art
  redatShirt: "#D64541",
  redatSkin: "#96613F",
  redatHair: "#1A120B",

  // Splash artwork, exact palette of Taxi_Connect_Opening_Animation.html.
  // Kept separate so matching the preview never shifts other components.
  splashMapGlowA: "#1D4A30",
  splashMapGlowB: "#14382A",
  splashMapRoad: "rgba(244, 247, 245, 0.055)",
  splashMapLimeRoad: "rgba(200, 242, 106, 0.07)",
  splashMapBlock: "rgba(244, 247, 245, 0.045)",
  splashMapLabel: "rgba(185, 196, 190, 0.5)",
  splashRouteHalo: "rgba(200, 242, 106, 0.22)",
  splashWhite: "#F4F7F5",
  splashBlueDark: "#2A63C9",
  splashBlueShade: "rgba(255, 255, 255, 0.10)",
  splashSillShade: "rgba(185, 196, 190, 0.25)",
  splashBodyOutline: "rgba(10, 16, 12, 0.4)",
  splashSeal: "#17201B",
  splashArch: "#1C2420",
  splashGlassTop: "#2C3E46",
  splashGlassBottom: "#131E24",
  splashGlassReflection: "rgba(244, 247, 245, 0.15)",
  splashBoardGrey: "#8A978F",
  splashDoorSeam: "rgba(10, 16, 12, 0.26)",
  splashRailSeam: "rgba(10, 16, 12, 0.25)",
  splashWindowDark: "#0D1417",
  splashSkin: "#8A552C",
  splashSkinDark: "#7C4A26",
  splashSkinShadow: "#5F3719",
  splashHair: "#16110D",
  splashMouth: "#4A2418",
  splashCheek: "rgba(214, 69, 65, 0.30)",
  splashShirtShade: "rgba(10, 16, 12, 0.10)",
  splashMirrorGlass: "#3D525C",
  splashTailLight: "#E5484D",
  splashLamp: "#FFD76E",
  splashHeadlightLens: "#FFF3C4",
  splashIndicator: "#FFC46B",
  splashBumperStroke: "#5C6A61",
  splashHubcap: "#D8DED9",
  splashHubcapDark: "#5C6A61",
  splashTireRing: "#2B332E",
  splashShadow: "rgba(0, 0, 0, 0.45)",
  splashSpeedLine: "rgba(185, 196, 190, 0.75)",
  splashDust: "rgba(185, 196, 190, 0.55)",

  // Dim scrim behind the onboarding tour highlight.
  scrim: "rgba(4, 8, 7, 0.72)",

  // Preset avatar discs (inclusive abstract glyphs, lime-family palette).
  avatarSunriseBg: "#8A5A1D",
  avatarCityBg: "#1D4FA3",
  avatarStarBg: "#3E4A1E",
  avatarLeafBg: "#1E4A34",
  avatarLeaf: "#4CC38A",
  avatarWaveBg: "#173F57",
  avatarWave: "#6FC3E7",
  avatarBoltBg: "#4A421E",
  avatarSmileBg: "#5C3A21",
  avatarDefaultBg: "#C8F26A",

  // Map-specific status tokens (visible on the dark map)
  terminalNeutral: "#F4F7F5",
  terminalGood: "#C8F26A",
  terminalWarning: "#FFC46B",
  terminalBad: "#FF8A7A",
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const Radius = {
  sm: 14,
  md: 20,
  lg: 28,
  xl: 32,
  sheet: 36,
  pill: 999,
};

export const Shadows = {
  card: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.32,
    shadowRadius: 20,
    elevation: 6,
  },
  sheet: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 10,
  },
};

export const Typography = {
  h1: { fontSize: 22, fontWeight: "600" as const, letterSpacing: -0.3 },
  h2: { fontSize: 18, fontWeight: "600" as const, letterSpacing: -0.2 },
  subtitle: { fontSize: 15, fontWeight: "600" as const },
  body: { fontSize: 14, fontWeight: "400" as const },
  caption: { fontSize: 12, fontWeight: "500" as const },
  // Large light-weight numerals for wait/travel times in the redesign.
  displayNumber: { fontSize: 44, fontWeight: "300" as const, letterSpacing: -1, fontVariant: ["tabular-nums" as const] },
  mediumNumber: { fontSize: 30, fontWeight: "300" as const, letterSpacing: -0.6, fontVariant: ["tabular-nums" as const] },
};

// Shared press feedback for every tappable surface.
export const Pressed = { opacity: 0.75, transform: [{ scale: 0.97 }] };
