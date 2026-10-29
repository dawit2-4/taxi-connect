// Mock expo modules used by App.tsx
jest.mock("expo-location", () => ({
  requestForegroundPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted" }),
  hasServicesEnabledAsync: jest.fn().mockResolvedValue(true),
  enableNetworkProviderAsync: jest.fn().mockResolvedValue(undefined),
  getLastKnownPositionAsync: jest.fn().mockResolvedValue(null),
  getCurrentPositionAsync: jest.fn().mockResolvedValue({
    coords: { latitude: 9.03, longitude: 38.74 },
  }),
  Accuracy: { Balanced: 3 },
}));

// Mock MapLibre to avoid native module issues in tests
jest.mock("@maplibre/maplibre-react-native", () => {
  const React = require("react");
  const { View, Text } = require("react-native");

  const Map = ({ children, style, mapStyle, attribution, logo }) =>
    React.createElement(View, { style }, children);
  const Camera = ({ children, initialViewState }) =>
    React.createElement(View, {}, children);
  const Marker = ({ children, id, lngLat, onPress }) =>
    React.createElement(View, { onPress }, children);
  const GeoJSONSource = ({ id, data }) => null;
  const Layer = ({ type, id, source, paint, layout }) => null;

  return { Map, Camera, Marker, GeoJSONSource, Layer };
});
