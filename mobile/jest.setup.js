/* global jest */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Mock expo-secure-store so token storage resolves without native code.
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

// Mock expo modules used by hooks and components
jest.mock("expo-location", () => ({
  getForegroundPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: "granted", canAskAgain: true }),
  requestForegroundPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: "granted", canAskAgain: true }),
  hasServicesEnabledAsync: jest.fn().mockResolvedValue(true),
  enableNetworkProviderAsync: jest.fn().mockResolvedValue(undefined),
  getLastKnownPositionAsync: jest.fn().mockResolvedValue(null),
  getCurrentPositionAsync: jest.fn().mockResolvedValue({
    coords: { latitude: 9.03, longitude: 38.74 },
  }),
  watchPositionAsync: jest.fn().mockResolvedValue({
    remove: jest.fn(),
  }),
  Accuracy: { Balanced: 3 },
}));

// Mock MapLibre to avoid native module issues in tests while exposing Camera & Marker events
jest.mock("@maplibre/maplibre-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");

  const Map = ({
    children,
    style,
    onDidFinishLoadingMap,
  }) => {
    React.useEffect(() => {
      onDidFinishLoadingMap?.();
    }, [onDidFinishLoadingMap]);
    return React.createElement(View, { style, testID: "maplibre-map" }, children);
  };

  const Camera = React.forwardRef(({ children }, ref) => {
    React.useImperativeHandle(ref, () => ({
      setStop: jest.fn().mockResolvedValue(undefined),
      easeTo: jest.fn(),
      flyTo: jest.fn(),
      jumpTo: jest.fn(),
      fitBounds: jest.fn(),
      zoomTo: jest.fn(),
    }));
    return React.createElement(View, {}, children);
  });

  const Marker = ({ children, id, onPress }) =>
    React.createElement(View, { testID: id, onPress }, children);

  const GeoJSONSource = () => null;
  const Layer = () => null;

  return { Map, Camera, Marker, GeoJSONSource, Layer };
});

// Mock expo-blur (native module) as plain Views for tests.
jest.mock("expo-blur", () => {
  const React = require("react");
  const { View } = require("react-native");
  const BlurView = ({ children, style, testID }) =>
    React.createElement(View, { style, testID: testID ?? "blur-view" }, children);
  const BlurTargetView = React.forwardRef(({ children, style }, ref) =>
    React.createElement(View, { style, ref, testID: "blur-target" }, children),
  );
  return { BlurView, BlurTargetView };
});

// Mock react-native-svg (native module) as plain Views for tests; the
// artwork structure is asserted via accessibility labels, not pixels.
jest.mock("react-native-svg", () => {
  const React = require("react");
  const { View, Text } = require("react-native");
  const make = (name) => {
    const Component = ({ children, style, testID }) =>
      React.createElement(
        View,
        { style, testID: testID ?? `svg-${name}` },
        children,
      );
    Component.displayName = name;
    return Component;
  };
  const Svg = make("Svg");
  return {
    __esModule: true,
    default: Svg,
    Svg,
    Circle: make("Circle"),
    Ellipse: make("Ellipse"),
    ClipPath: make("ClipPath"),
    Defs: make("Defs"),
    G: make("G"),
    LinearGradient: make("LinearGradient"),
    Path: make("Path"),
    Polygon: make("Polygon"),
    RadialGradient: make("RadialGradient"),
    Rect: make("Rect"),
    Stop: make("Stop"),
    // SVG <Text> carries string children, so mock it with RN Text.
    Text: ({ children, testID }) =>
      React.createElement(Text, { testID: testID ?? "svg-Text" }, children),
  };
});
