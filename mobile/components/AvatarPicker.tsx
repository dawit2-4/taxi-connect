import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  AuthNetworkError,
  AuthSessionExpiredError,
  InvalidAvatarError,
} from "../services/authService";
import { Colors, Pressed, Radius, Shadows, Spacing, Typography } from "../theme";
import { AVATAR_OPTIONS, AvatarArt, AvatarId, isAvatarId } from "./Avatar";
import { GlassPanel } from "./GlassPanel";

interface AvatarPickerProps {
  visible: boolean;
  currentAvatar: string;
  /** Email initial for the default avatar preview. */
  initial?: string;
  /** Persists via useAuth.updateAvatar; rejects with a typed error. */
  onSave: (avatarId: string) => Promise<void>;
  onClose: () => void;
}

const SAVE_ERROR = "Could not save your avatar. Please try again.";

/**
 * Avatar picker sheet: tap previews large with a selected ring, Save
 * persists, Cancel keeps the old avatar. A failed save stays open with a
 * friendly error so Save doubles as retry. Single screen, no upload.
 */
export function AvatarPicker({
  visible,
  currentAvatar,
  initial,
  onSave,
  onClose,
}: AvatarPickerProps) {
  const [selected, setSelected] = useState<AvatarId>(
    isAvatarId(currentAvatar) ? currentAvatar : "default",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Re-seed from the saved avatar every time the picker opens
  // (render-phase adjustment, same pattern as the old walkthrough).
  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setSelected(isAvatarId(currentAvatar) ? currentAvatar : "default");
      setSaving(false);
      setError(null);
    }
  }

  if (!visible) return null;

  const handleSave = async () => {
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      await onSave(selected);
      onClose();
    } catch (err) {
      // Only typed, friendly messages are shown; raw server text never is.
      setError(
        err instanceof InvalidAvatarError ||
          err instanceof AuthNetworkError ||
          err instanceof AuthSessionExpiredError
          ? err.message
          : SAVE_ERROR,
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.overlay} testID="avatar-picker">
      <GlassPanel borderRadius={Radius.sheet} style={styles.sheet}>
        <Text style={styles.title}>Choose your avatar</Text>

        <View style={styles.previewWrap}>
          <AvatarArt
            avatarId={selected}
            size={96}
            initial={initial}
            testID="avatar-preview"
          />
          <Text style={styles.previewLabel}>
            {AVATAR_OPTIONS.find((option) => option.id === selected)?.label}
          </Text>
        </View>

        <View style={styles.grid}>
          {AVATAR_OPTIONS.map((option) => {
            const isSelected = option.id === selected;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityLabel={`${option.label} avatar`}
                accessibilityState={{ selected: isSelected }}
                testID={`avatar-option-${option.id}`}
                disabled={saving}
                onPress={() => {
                  setSelected(option.id);
                  setError(null);
                }}
                style={({ pressed }) => [
                  styles.option,
                  isSelected && styles.optionSelected,
                  pressed && Pressed,
                ]}
              >
                <AvatarArt avatarId={option.id} size={52} initial={initial} />
              </Pressable>
            );
          })}
        </View>

        {error && (
          <Text style={styles.errorText} testID="avatar-picker-error">
            {error}
          </Text>
        )}

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            testID="avatar-picker-cancel"
            disabled={saving}
            onPress={onClose}
            style={({ pressed }) => [
              styles.cancelButton,
              pressed && Pressed,
            ]}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            testID="avatar-picker-save"
            disabled={saving}
            onPress={handleSave}
            style={({ pressed }) => [
              styles.saveButton,
              saving && styles.saveButtonDisabled,
              pressed && Pressed,
            ]}
          >
            {saving ? (
              <ActivityIndicator size="small" color={Colors.onAccent} />
            ) : (
              <Text style={styles.saveText}>{error ? "Try again" : "Save"}</Text>
            )}
          </Pressable>
        </View>
      </GlassPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
    zIndex: 50,
    elevation: 50,
  },
  sheet: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    ...Shadows.sheet,
  },
  title: {
    ...Typography.h2,
    color: Colors.primaryText,
    textAlign: "center",
  },
  previewWrap: {
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.lg,
  },
  previewLabel: {
    ...Typography.caption,
    color: Colors.secondaryText,
    fontWeight: "700",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: Spacing.md,
  },
  option: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: Colors.glassBorder,
  },
  optionSelected: {
    borderColor: Colors.accent,
  },
  errorText: {
    ...Typography.caption,
    color: Colors.error,
    fontWeight: "600",
    textAlign: "center",
    marginTop: Spacing.md,
  },
  actions: {
    flexDirection: "row",
    gap: Spacing.md,
    marginTop: Spacing.lg,
  },
  cancelButton: {
    minHeight: 52,
    minWidth: 104,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.glassBorder,
    backgroundColor: Colors.surfaceSubtle,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
  },
  cancelText: {
    ...Typography.subtitle,
    color: Colors.secondaryText,
  },
  saveButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.lg,
  },
  saveButtonDisabled: {
    opacity: 0.55,
  },
  saveText: {
    ...Typography.subtitle,
    color: Colors.onAccent,
    fontWeight: "700",
  },
});
