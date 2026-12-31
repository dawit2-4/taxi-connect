import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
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
import { Colors, Radius, Spacing, Typography, Pressed } from "../theme";
import { BackButton } from "./BackButton";
import { GlassPanel } from "./GlassPanel";
import { MinibusIcon } from "./MinibusIcon";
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
  /**
   * Set when the rider tapped Report before choosing a route: show a
   * short hint that a trip must be planned first (the report targets
   * the first leg of the selected route).
   */
  reportHint?: boolean;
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
  reportHint = false,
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
      <KeyboardAvoidingView
        style={styles.keyboardAvoider}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <GlassPanel borderRadius={Radius.sheet} style={styles.sheet}>
      <View style={styles.header}>
        <BackButton
          testID="close-search-button"
          onPress={() => {
            Keyboard.dismiss();
            onClose();
          }}
        />
        <Text style={styles.headerTitle}>Plan your trip</Text>
        <View style={styles.headerSpacer} />
      </View>

      {reportHint && (
        <View style={styles.reportHintBanner} testID="report-guidance">
          <Text style={styles.reportHintText}>
            Plan a trip first, then report its queue.
          </Text>
        </View>
      )}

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
                hitSlop={10}
                style={({ pressed }) => [styles.clearBtn, pressed && Pressed]}
              >
                <Text style={styles.clearBtnText}>×</Text>
              </Pressable>
            )}
          </View>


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
                hitSlop={10}
                style={({ pressed }) => [styles.clearBtn, pressed && Pressed]}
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
          style={({ pressed }) => [styles.swapButton, pressed && Pressed]}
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
            <Pressable onPress={retryTerminals} style={({ pressed }) => [styles.retryPill, pressed && Pressed]}>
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
              <MinibusIcon size={30} />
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
                <Pressable onPress={retryPlaces} style={({ pressed }) => [styles.retryPill, pressed && Pressed]}>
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
        </GlassPanel>
      </KeyboardAvoidingView>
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
    paddingTop: topInset,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    zIndex: 50,
    elevation: 50,
  },
  keyboardAvoider: {
    flex: 1,
  },
  sheet: {
    flex: 1,
    paddingTop: Spacing.lg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  reportHintBanner: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.accent,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  reportHintText: {
    ...Typography.caption,
    fontSize: 13,
    color: Colors.accent,
    fontWeight: "700",
    textAlign: "center",
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.primaryText,
  },
  headerSpacer: {
    width: 44,
  },
  inputsCard: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: Spacing.lg,
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  rail: {
    width: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  originDot: {
    width: 11,
    height: 11,
    borderRadius: Radius.pill,
    borderWidth: 2.5,
    borderColor: Colors.accent,
    backgroundColor: "transparent",
  },
  railLine: {
    width: 0,
    height: 40,
    borderLeftWidth: 2,
    borderStyle: "dotted",
    borderColor: Colors.handle,
    marginVertical: 5,
  },
  destinationSquare: {
    width: 11,
    height: 11,
    borderRadius: 3,
    backgroundColor: Colors.accent,
  },
  fieldsColumn: {
    flex: 1,
    gap: Spacing.sm,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    minHeight: 56,
  },
  inputRowFocused: {
    borderColor: Colors.accent,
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
    width: 32,
    height: 32,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  clearBtnText: {
    fontSize: 20,
    color: Colors.secondaryText,
    lineHeight: 22,
  },
  swapButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  swapButtonText: {
    fontSize: 17,
    fontWeight: "700",
    color: Colors.accent,
  },
  quickActionRow: {
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.md,
  },
  currentLocationChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    gap: 6,
  },
  currentLocationChipActive: {
    backgroundColor: Colors.primaryTint,
    borderColor: Colors.accent,
  },
  currentLocationIcon: {
    fontSize: 15,
    color: Colors.accent,
    fontWeight: "700",
  },
  currentLocationText: {
    ...Typography.caption,
    color: Colors.primaryText,
    fontWeight: "700",
  },
  currentLocationTextActive: {
    color: Colors.accent,
  },
  noticeBanner: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    backgroundColor: Colors.warningSoft,
    borderRadius: Radius.lg,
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
    backgroundColor: Colors.surfaceSubtle,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.md,
    minHeight: 64,
  },
  resultRowPressed: {
    backgroundColor: Colors.primaryTint,
  },
  terminalIconBadge: {
    width: 46,
    height: 46,
    borderRadius: Radius.pill,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  placeIconBadge: {
    width: 46,
    height: 46,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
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
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  distanceChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.accent,
  },
  stateBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.errorSoft,
    borderRadius: Radius.lg,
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
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.pill,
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
    backgroundColor: Colors.accent,
    borderRadius: Radius.pill,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  findRoutesButtonMuted: {
    opacity: 0.78,
  },
  findRoutesText: {
    ...Typography.subtitle,
    color: Colors.onAccent,
    fontWeight: "700",
  },
  pressedOpacity: {
    opacity: 0.88,
  },
});
