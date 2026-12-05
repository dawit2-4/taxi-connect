import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus, Linking, Platform } from "react-native";
import * as Location from "expo-location";
import { Coordinates } from "../utils/geo";

export type LocationStatus =
  | "not_requested"
  | "requesting_permission"
  | "permission_granted"
  | "permission_denied"
  | "permanently_denied"
  | "enabling_services"
  | "services_disabled"
  | "services_prompt_declined"
  | "locating"
  | "error"
  | "ready";

export interface ActivateLocationOptions {
  /**
   * Whether the Android system enable-location dialog (`enableNetworkProviderAsync`)
   * may be shown if device location services are currently off.
   */
  allowSystemDialog?: boolean;
}

export interface UseUserLocationResult {
  location: Coordinates | null;
  status: LocationStatus;
  errorMessage: string | null;
  refreshLocation: (
    options?: ActivateLocationOptions,
  ) => Promise<Coordinates | null>;
  openLocationSettings: () => Promise<void>;
}

export function useUserLocation(): UseUserLocationResult {
  const [location, setLocation] = useState<Coordinates | null>(null);
  const [status, setStatus] = useState<LocationStatus>("not_requested");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const statusRef = useRef<LocationStatus>("not_requested");
  const watchSubRef = useRef<Location.LocationSubscription | null>(null);

  const updateStatus = useCallback((next: LocationStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const stopWatching = useCallback(() => {
    if (watchSubRef.current) {
      watchSubRef.current.remove();
      watchSubRef.current = null;
    }
  }, []);

  const startWatching = useCallback(async () => {
    stopWatching();
    if (typeof Location.watchPositionAsync !== "function") return;
    try {
      const subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 50,
          timeInterval: 10000,
          mayShowUserSettingsDialog: false,
        },
        (pos) => {
          if (!mountedRef.current) return;
          setLocation({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
          updateStatus("ready");
          setErrorMessage(null);
        },
      );
      if (mountedRef.current) {
        watchSubRef.current = subscription;
      } else {
        subscription.remove();
      }
    } catch {
      // Non-fatal: one-shot getCurrentPositionAsync still provides the current fix.
    }
  }, [stopWatching, updateStatus]);

  const refreshLocation = useCallback(
    async (
      options: ActivateLocationOptions = {},
    ): Promise<Coordinates | null> => {
      const { allowSystemDialog = true } = options;
      if (!mountedRef.current || inFlightRef.current) return null;

      inFlightRef.current = true;
      setErrorMessage(null);

      try {
        // 1. Check existing permission first before prompting unnecessarily.
        let permission =
          typeof Location.getForegroundPermissionsAsync === "function"
            ? await Location.getForegroundPermissionsAsync()
            : null;

        if (!mountedRef.current) return null;

        if (!permission || permission.status !== "granted") {
          const canAsk = permission?.canAskAgain !== false;
          if (!permission || canAsk) {
            updateStatus("requesting_permission");
            permission = await Location.requestForegroundPermissionsAsync();
            if (!mountedRef.current) return null;
          }
        }

        if (permission.status !== "granted") {
          stopWatching();
          if (permission.canAskAgain === false) {
            updateStatus("permanently_denied");
            setErrorMessage(
              "Location permission was denied permanently. Open Settings to allow location access for Taxi Connect.",
            );
          } else {
            updateStatus("permission_denied");
            setErrorMessage(
              "Allow location access so Taxi Connect can find taxi terminals near you.",
            );
          }
          return null;
        }

        updateStatus("permission_granted");

        // 2. Check whether device location services (GPS / network location) are enabled.
        let servicesEnabled = await Location.hasServicesEnabledAsync();
        if (!mountedRef.current) return null;

        // 3. If disabled on Android, automatically prompt the system enable-location dialog.
        if (!servicesEnabled) {
          stopWatching();

          if (Platform.OS === "android" && allowSystemDialog) {
            updateStatus("enabling_services");
            let userDeclinedDialog = false;

            try {
              await Location.enableNetworkProviderAsync();
            } catch {
              userDeclinedDialog = true;
            }

            if (!mountedRef.current) return null;

            // Always recheck device location services after the system dialog closes.
            servicesEnabled = await Location.hasServicesEnabledAsync();
            if (!mountedRef.current) return null;

            if (!servicesEnabled) {
              if (userDeclinedDialog) {
                updateStatus("services_prompt_declined");
                setErrorMessage(
                  "Location services stayed off. Turn on location to see your position and nearby taxi terminals.",
                );
              } else {
                updateStatus("services_disabled");
                setErrorMessage(
                  "Please turn on device location in Android Settings to discover nearby terminals.",
                );
              }
              return null;
            }
          } else {
            updateStatus("services_disabled");
            setErrorMessage(
              "Device location services are off. Turn on location to discover nearby terminals.",
            );
            return null;
          }
        }

        // 4. Acquire last-known position quickly, then refresh with live GPS fix.
        updateStatus("locating");

        let resolved: Coordinates | null = null;
        const lastKnown = await Location.getLastKnownPositionAsync().catch(
          () => null,
        );
        if (lastKnown && mountedRef.current) {
          resolved = {
            latitude: lastKnown.coords.latitude,
            longitude: lastKnown.coords.longitude,
          };
          setLocation(resolved);
        }

        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          mayShowUserSettingsDialog: false,
        });
        if (!mountedRef.current) return null;

        resolved = {
          latitude: current.coords.latitude,
          longitude: current.coords.longitude,
        };
        setLocation(resolved);
        updateStatus("ready");
        setErrorMessage(null);

        void startWatching();
        return resolved;
      } catch {
        if (!mountedRef.current) return null;
        updateStatus("error");
        setErrorMessage(
          "Could not get your current location. Check your GPS signal or try again.",
        );
        return null;
      } finally {
        inFlightRef.current = false;
      }
    },
    [startWatching, stopWatching, updateStatus],
  );

  const openLocationSettings = useCallback(async () => {
    await Linking.openSettings().catch(() => {});
  }, []);

  // Run initial location activation flow on mount.
  useEffect(() => {
    mountedRef.current = true;
    void refreshLocation({ allowSystemDialog: true });
    return () => {
      mountedRef.current = false;
      stopWatching();
    };
  }, [refreshLocation, stopWatching]);

  // Automatically recheck when returning from Android Settings or background,
  // without re-opening the system location dialog unexpectedly.
  useEffect(() => {
    let previousState: AppStateStatus = AppState.currentState;
    const subscription = AppState.addEventListener("change", (nextState) => {
      const wasInactive =
        previousState === "background" || previousState === "inactive";
      previousState = nextState;

      if (!wasInactive || nextState !== "active") return;
      if (inFlightRef.current) return;

      const s = statusRef.current;
      if (
        s === "permission_denied" ||
        s === "permanently_denied" ||
        s === "services_disabled" ||
        s === "services_prompt_declined" ||
        s === "error"
      ) {
        void refreshLocation({ allowSystemDialog: false });
      }
    });

    return () => {
      subscription.remove();
    };
  }, [refreshLocation]);

  return {
    location,
    status,
    errorMessage,
    refreshLocation,
    openLocationSettings,
  };
}
