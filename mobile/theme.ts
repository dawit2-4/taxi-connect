export const Colors = {
  // Brand & accent colors (restrained deep teal + neutral off-white/charcoal)
  primary: "#0F766E",
  primaryDark: "#115E59",
  primarySoft: "#CCFBF1",
  primaryTint: "#F0FDFA",

  // Surfaces
  background: "#F5F7F8",
  surface: "#FFFFFF",
  surfaceSubtle: "#F1F4F6",

  // Typography
  primaryText: "#181C20",
  secondaryText: "#5B6470",
  mutedText: "#8A94A0",
  onPrimary: "#FFFFFF",

  // Borders & dividers
  border: "#E3E7EC",
  handle: "#CBD2D9",

  // Semantic states
  error: "#B91C1C",
  errorSoft: "#FEF2F2",
  warning: "#B45309",
  warningSoft: "#FFFBEB",
  success: "#0F766E",
  userLocation: "#0284C7",
  userLocationHalo: "rgba(2, 132, 199, 0.20)",

  // Map-specific status tokens
  terminalNeutral: "#F0F0F0",
  terminalGood: "#0F766E",
  terminalWarning: "#D97706",
  terminalBad: "#DC2626",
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
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
};

export const Shadows = {
  card: {
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  sheet: {
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 10,
  },
};

export const Typography = {
  h1: { fontSize: 22, fontWeight: "700" as const, letterSpacing: -0.3 },
  h2: { fontSize: 18, fontWeight: "700" as const, letterSpacing: -0.2 },
  subtitle: { fontSize: 15, fontWeight: "600" as const },
  body: { fontSize: 14, fontWeight: "400" as const },
  caption: { fontSize: 12, fontWeight: "500" as const },
};
