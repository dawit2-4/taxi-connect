import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocationSearch } from "../hooks/useLocationSearch";
import { LocationStatus } from "../hooks/useUserLocation";
import {
  PlaceSuggestion,
  RouteSearchPayload,
  SelectedLocation,
  Terminal,
  buildRouteSearchPayload,
  validateRouteSelection,
} from "../services/terminalService";
import { Colors, Radius, Shadows, Spacing, Typography } from "../theme";
import { Coordinates, formatDistance } from "../utils/geo";

type ActiveField = "origin" | "destination";

interface RouteSearchSheetProps {
  visible: boolean;
  origin: SelectedLocation | null;
  destination: SelectedLocation | null;
  userLocation: Coordinates | null;
  locationStatus: LocationStatus;
  locationError: string | null;
  nearbyTerminals: Terminal[];
  onDirectoryLoaded?: (terminals: Terminal[]) => void;
  onChangeOrigin: (loc: SelectedLocation | null) => void;
  onChangeDestination: (loc: SelectedLocation | null) => void;
  onSwapLocations: () => void;
  onRequestLocation: () => void;
  onClose: () => void;
  onFindRoutes: (payload: RouteSearchPayload) => void;
}

export function RouteSearchSheet({
  visible,
  origin,
  destination,
  userLocation,
  locationStatus,
  locationError,
  nearbyTerminals,
  onDirectoryLoaded,
  onChangeOrigin,
  onChangeDestination,
  onSwapLocations,
  onRequestLocation,
  onClose,
  onFindRoutes,
}: RouteSearchSheetProps) {
  const [activeField, setActiveField] = useState<ActiveField>(
    origin && !destination ? "destination" : "origin",
  );
  const [originText, setOriginText] = useState(origin?.name ?? "");
  const [destinationText, setDestinationText] = useState(
    destination?.name ?? "",
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);

  const activeQuery =
    activeField === "origin" ? originText : destinationText;
  const activeSelection = activeField === "origin" ? origin : destination;
  const skipPlaceSearch =
    activeSelection !== null &&
    activeSelection.name === activeQuery.trim();

  const {
    terminalResults,
    placeResults,
    terminalsLoading,
    terminalsError,
    placesLoading,
    placesError,
    retryTerminals,
    retryPlaces,
  } = useLocationSearch({
    enabled: visible,
    query: activeQuery,
    nearbyTerminals,
    userLocation,
    skipPlaceSearch,
  });

  useEffect(() => {
    if (terminalResults.length > 0 && onDirectoryLoaded) {
      onDirectoryLoaded(terminalResults);
    }
  }, [terminalResults, onDirectoryLoaded]);

  if (!visible) return null;

  const handleOriginChange = (text: string) => {
    setOriginText(text);
    setValidationError(null);
    setGpsNotice(null);
    if (origin && text !== origin.name) {
      onChangeOrigin(null);
    }
  };

  const handleDestinationChange = (text: string) => {
    setDestinationText(text);
    setValidationError(null);
    if (destination && text !== destination.name) {
      onChangeDestination(null);
    }
  };

  const applySelection = (loc: SelectedLocation) => {
    Keyboard.dismiss();
    setValidationError(null);
    setGpsNotice(null);

    if (activeField === "origin") {
      onChangeOrigin(loc);
      setOriginText(loc.name);
      if (!destination) {
        setActiveField("destination");
      }
    } else {
      onChangeDestination(loc);
      setDestinationText(loc.name);
      if (!origin) {
        setActiveField("origin");
      }
    }
  };

  const handleUseCurrentLocation = () => {
    setValidationError(null);
    if (!userLocation) {
      onRequestLocation();
      setGpsNotice(
        locationError ??
          (locationStatus === "locating" ||
          locationStatus === "enabling_services" ||
          locationStatus === "requesting_permission"
            ? "Getting your current GPS location…"
            : "Current GPS location is not available yet. Grant location permission or turn on GPS."),
      );
      return;
    }

    const currentLoc: SelectedLocation = {
      type: "current_location",
      id: "current-location",
      name: "Current location",
      subtitle: "Your GPS position",
      latitude: userLocation.latitude,
      longitude: userLocation.longitude,
    };

    Keyboard.dismiss();
    setGpsNotice(null);
    onChangeOrigin(currentLoc);
    setOriginText(currentLoc.name);
    if (!destination) {
      setActiveField("destination");
    }
  };

  const handleSelectTerminal = (terminal: Terminal) => {
    applySelection({
      type: "terminal",
      id: terminal.id,
      name: terminal.name,
      subtitle: "Taxi terminal",
      latitude: terminal.latitude,
      longitude: terminal.longitude,
    });
  };

  const handleSelectPlace = (place: PlaceSuggestion) => {
    applySelection({
      type: "place",
      id: place.id,
      name: place.name,
      subtitle: place.displayName,
      latitude: place.latitude,
      longitude: place.longitude,
    });
  };

  const handleSwap = () => {
    setValidationError(null);
    setGpsNotice(null);
    const nextOriginText = destination?.name ?? destinationText;
    const nextDestText = origin?.name ?? originText;
    setOriginText(nextOriginText);
    setDestinationText(nextDestText);
    onSwapLocations();
  };

  const handleClearOrigin = () => {
    onChangeOrigin(null);
    setOriginText("");
    setValidationError(null);
    setActiveField("origin");
  };

  const handleClearDestination = () => {
    onChangeDestination(null);
    setDestinationText("");
    setValidationError(null);
    setActiveField("destination");
  };

  const handleFindRoutesPress = () => {
    const check = validateRouteSelection(origin, destination);
    if (!check.valid || !origin || !destination) {
      setValidationError(check.error ?? "Select valid origin and destination.");
      return;
    }
    Keyboard.dismiss();
    setValidationError(null);
    onFindRoutes(buildRouteSearchPayload(origin, destination));
  };

  const trimmedQuery = activeQuery.trim();
  const showPlaceSection = !skipPlaceSearch && trimmedQuery.length >= 3;

  return (
    <View style={styles.overlay} testID="route-search-sheet">
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close route search"
          testID="close-search-button"
          onPress={() => {
            Keyboard.dismiss();
            onClose();
          }}
          style={styles.backButton}
        >
          <Text style={styles.backButtonText}>←</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Plan your trip</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.inputsCard}>
        <View style={styles.rail}>
          <View style={styles.originDot} />
          <View style={styles.railLine} />
          <View style={styles.destinationSquare} />
        </View>

        <View style={styles.fieldsColumn}>
          <View
            style={[
              styles.inputRow,
              activeField === "origin" && styles.inputRowFocused,
            ]}
          >
            <View style={styles.inputWrap}>
              <Text style={styles.fieldLabel}>ORIGIN</Text>
              <TextInput
                testID="origin-input"
                style={styles.input}
                placeholder="Choose starting point"
                placeholderTextColor={Colors.mutedText}
                value={originText}
                onFocus={() => setActiveField("origin")}
                onChangeText={handleOriginChange}
                returnKeyType="search"
                autoCorrect={false}
              />
            </View>
            {originText.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear origin"
                testID="clear-origin-button"
                onPress={handleClearOrigin}
                style={styles.clearBtn}
              >
                <Text style={styles.clearBtnText}>×</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.fieldDivider} />

          <View
            style={[
              styles.inputRow,
              activeField === "destination" && styles.inputRowFocused,
            ]}
          >
            <View style={styles.inputWrap}>
              <Text style={styles.fieldLabel}>DESTINATION</Text>
              <TextInput
                testID="destination-input"
                style={styles.input}
                placeholder="Where are you going?"
                placeholderTextColor={Colors.mutedText}
                value={destinationText}
                onFocus={() => setActiveField("destination")}
                onChangeText={handleDestinationChange}
                returnKeyType="search"
                autoCorrect={false}
              />
            </View>
            {destinationText.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear destination"
                testID="clear-destination-button"
                onPress={handleClearDestination}
                style={styles.clearBtn}
              >
                <Text style={styles.clearBtnText}>×</Text>
              </Pressable>
            )}
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Swap origin and destination"
          testID="swap-locations-button"
          onPress={handleSwap}
          style={styles.swapButton}
        >
          <Text style={styles.swapButtonText}>⇅</Text>
        </Pressable>
      </View>

      <View style={styles.quickActionRow}>
        <Pressable
          accessibilityRole="button"
          testID="use-current-location-button"
          onPress={handleUseCurrentLocation}
          style={({ pressed }) => [
            styles.currentLocationChip,
            origin?.type === "current_location" &&
              styles.currentLocationChipActive,
            pressed && styles.pressedOpacity,
          ]}
        >
          <Text style={styles.currentLocationIcon}>◎</Text>
          <Text
            style={[
              styles.currentLocationText,
              origin?.type === "current_location" &&
                styles.currentLocationTextActive,
            ]}
          >
            Use current location as origin
          </Text>
        </Pressable>
      </View>

      {gpsNotice && (
        <View style={styles.noticeBanner}>
          <Text style={styles.noticeText}>{gpsNotice}</Text>
        </View>
      )}

      <ScrollView
        style={styles.resultsScroll}
        contentContainerStyle={styles.resultsContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>
            {trimmedQuery ? "Matching taxi terminals" : "Taxi terminals"}
          </Text>
          {terminalsLoading && (
            <ActivityIndicator size="small" color={Colors.primary} />
          )}
        </View>

        {terminalsError && terminalResults.length === 0 && (
          <View style={styles.stateBanner}>
            <Text style={styles.stateErrorText}>{terminalsError}</Text>
            <Pressable onPress={retryTerminals} style={styles.retryPill}>
              <Text style={styles.retryPillText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {!terminalsLoading &&
          !terminalsError &&
          terminalResults.length === 0 && (
            <Text style={styles.emptyHint}>
              No taxi terminals match &ldquo;{trimmedQuery}&rdquo;.
            </Text>
          )}

        {terminalResults.map((terminal) => (
          <Pressable
            key={terminal.id}
            accessibilityRole="button"
            testID={`search-terminal-${terminal.id}`}
            onPress={() => handleSelectTerminal(terminal)}
            style={({ pressed }) => [
              styles.resultRow,
              pressed && styles.resultRowPressed,
            ]}
          >
            <View style={styles.terminalIconBadge}>
              <Text style={styles.terminalIconText}>T</Text>
            </View>
            <View style={styles.resultTextWrap}>
              <Text style={styles.resultTitle} numberOfLines={1}>
                {terminal.name}
              </Text>
              <Text style={styles.resultSubtitle}>Taxi terminal</Text>
            </View>
            {terminal.distanceMeters != null && (
              <View style={styles.distanceChip}>
                <Text style={styles.distanceChipText}>
                  {formatDistance(terminal.distanceMeters)}
                </Text>
              </View>
            )}
          </Pressable>
        ))}

        {showPlaceSection && (
          <View style={styles.placesSection}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Places</Text>
              {placesLoading && (
                <ActivityIndicator size="small" color={Colors.primary} />
              )}
            </View>

            {placesError && (
              <View style={styles.stateBanner}>
                <Text style={styles.stateErrorText}>{placesError}</Text>
                <Pressable onPress={retryPlaces} style={styles.retryPill}>
                  <Text style={styles.retryPillText}>Retry</Text>
                </Pressable>
              </View>
            )}

            {!placesLoading && !placesError && placeResults.length === 0 && (
              <Text style={styles.emptyHint}>
                No places found for &ldquo;{trimmedQuery}&rdquo;.
              </Text>
            )}

            {placeResults.map((place) => (
              <Pressable
                key={place.id}
                accessibilityRole="button"
                onPress={() => handleSelectPlace(place)}
                style={({ pressed }) => [
                  styles.resultRow,
                  pressed && styles.resultRowPressed,
                ]}
              >
                <View style={styles.placeIconBadge}>
                  <Text style={styles.placeIconText}>⌖</Text>
                </View>
                <View style={styles.resultTextWrap}>
                  <Text style={styles.resultTitle} numberOfLines={1}>
                    {place.name}
                  </Text>
                  <Text style={styles.resultSubtitle} numberOfLines={2}>
                    {place.displayName}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}

        {!showPlaceSection &&
          !skipPlaceSearch &&
          trimmedQuery.length > 0 &&
          trimmedQuery.length < 3 && (
            <Text style={styles.tipText}>
              Type at least 3 characters to also search Addis Ababa places and
              landmarks.
            </Text>
          )}
      </ScrollView>

      <View style={styles.footer}>
        {validationError && (
          <Text style={styles.validationError} testID="route-validation-error">
            {validationError}
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          testID="find-routes-button"
          onPress={handleFindRoutesPress}
          style={({ pressed }) => [
            styles.findRoutesButton,
            (!origin || !destination) && styles.findRoutesButtonMuted,
            pressed && styles.pressedOpacity,
          ]}
        >
          <Text style={styles.findRoutesText}>Find Routes</Text>
        </Pressable>
      </View>
    </View>
  );
}

const topInset = Platform.select({
  ios: 54,
  android: (StatusBar.currentHeight ?? 24) + 8,
  default: 16,
});

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.background,
    paddingTop: topInset,
    zIndex: 50,
    elevation: 50,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  backButtonText: {
    fontSize: 20,
    color: Colors.primaryText,
    fontWeight: "600",
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.primaryText,
  },
  headerSpacer: {
    width: 40,
  },
  inputsCard: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
    ...Shadows.card,
  },
  rail: {
    width: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  originDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2.5,
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
  },
  railLine: {
    width: 1.5,
    height: 36,
    backgroundColor: Colors.border,
    marginVertical: 4,
  },
  destinationSquare: {
    width: 10,
    height: 10,
    borderRadius: 2.5,
    backgroundColor: Colors.terminalWarning,
  },
  fieldsColumn: {
    flex: 1,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
  },
  inputRowFocused: {
    backgroundColor: Colors.primaryTint,
  },
  inputWrap: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: Colors.mutedText,
    letterSpacing: 0.6,
  },
  input: {
    ...Typography.body,
    color: Colors.primaryText,
    fontWeight: "600",
    paddingVertical: 4,
    paddingHorizontal: 0,
  },
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  clearBtnText: {
    fontSize: 20,
    color: Colors.secondaryText,
    lineHeight: 22,
  },
  fieldDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 4,
  },
  swapButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  swapButtonText: {
    fontSize: 17,
    fontWeight: "700",
    color: Colors.primary,
  },
  quickActionRow: {
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.md,
  },
  currentLocationChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: Colors.surface,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    gap: 6,
  },
  currentLocationChipActive: {
    backgroundColor: Colors.primaryTint,
    borderColor: Colors.primary,
  },
  currentLocationIcon: {
    fontSize: 15,
    color: Colors.primary,
    fontWeight: "700",
  },
  currentLocationText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
  },
  currentLocationTextActive: {
    color: Colors.primaryDark,
  },
  noticeBanner: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    backgroundColor: Colors.warningSoft,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  noticeText: {
    ...Typography.caption,
    color: Colors.warning,
  },
  resultsScroll: {
    flex: 1,
    marginTop: Spacing.md,
  },
  resultsContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    ...Typography.caption,
    color: Colors.secondaryText,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  placesSection: {
    marginTop: Spacing.lg,
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.md,
  },
  resultRowPressed: {
    backgroundColor: Colors.surfaceSubtle,
  },
  terminalIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  terminalIconText: {
    fontSize: 15,
    fontWeight: "800",
    color: Colors.primaryDark,
  },
  placeIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surfaceSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  placeIconText: {
    fontSize: 18,
    color: Colors.secondaryText,
    fontWeight: "700",
  },
  resultTextWrap: {
    flex: 1,
  },
  resultTitle: {
    ...Typography.subtitle,
    color: Colors.primaryText,
  },
  resultSubtitle: {
    ...Typography.caption,
    color: Colors.secondaryText,
    marginTop: 2,
  },
  distanceChip: {
    backgroundColor: Colors.background,
    borderRadius: Radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  distanceChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primaryText,
  },
  stateBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.errorSoft,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  stateErrorText: {
    flex: 1,
    ...Typography.caption,
    color: Colors.error,
  },
  retryPill: {
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
    borderRadius: Radius.sm,
  },
  retryPillText: {
    ...Typography.caption,
    color: Colors.error,
    fontWeight: "800",
  },
  emptyHint: {
    ...Typography.body,
    color: Colors.secondaryText,
    paddingVertical: Spacing.sm,
  },
  tipText: {
    ...Typography.caption,
    color: Colors.mutedText,
    marginTop: Spacing.sm,
  },
  footer: {
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Platform.OS === "ios" ? 28 : Spacing.lg,
    gap: Spacing.sm,
  },
  validationError: {
    ...Typography.caption,
    color: Colors.error,
    fontWeight: "600",
    textAlign: "center",
  },
  findRoutesButton: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  findRoutesButtonMuted: {
    opacity: 0.78,
  },
  findRoutesText: {
    ...Typography.subtitle,
    color: Colors.onPrimary,
    fontWeight: "700",
  },
  pressedOpacity: {
    opacity: 0.88,
  },
});
