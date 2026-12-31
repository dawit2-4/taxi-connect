import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { describe, expect, it, jest } from "@jest/globals";
import { AvatarPicker } from "./AvatarPicker";
import { AVATAR_OPTIONS } from "./Avatar";

async function renderPicker(
  overrides: Partial<React.ComponentProps<typeof AvatarPicker>> = {},
) {
  const props = {
    visible: true,
    currentAvatar: "default",
    initial: "D",
    onSave: jest.fn<(avatarId: string) => Promise<void>>().mockResolvedValue(undefined),
    onClose: jest.fn(),
    ...overrides,
  };
  return { props, ...(await render(<AvatarPicker {...props} />)) };
}

describe("AvatarPicker", () => {
  it("renders nothing when hidden", async () => {
    const { queryByTestId } = await renderPicker({ visible: false });
    expect(queryByTestId("avatar-picker")).toBeNull();
  });

  it("shows all ten allowlist avatars including default, current selected", async () => {
    const { getByTestId } = await renderPicker({ currentAvatar: "star" });
    expect(AVATAR_OPTIONS).toHaveLength(10);
    for (const option of AVATAR_OPTIONS) {
      expect(getByTestId(`avatar-option-${option.id}`)).toBeTruthy();
    }
    expect(
      getByTestId("avatar-option-star").props.accessibilityState.selected,
    ).toBe(true);
    expect(getByTestId("avatar-preview").props.accessibilityLabel).toBe(
      "Star avatar",
    );
  });

  it("tap previews large and moves the selected ring", async () => {
    const { getByTestId, getByText } = await renderPicker();
    await fireEvent.press(getByTestId("avatar-option-minibus"));
    expect(getByTestId("avatar-preview").props.accessibilityLabel).toBe(
      "Minibus avatar",
    );
    expect(getByText("Minibus")).toBeTruthy();
    expect(
      getByTestId("avatar-option-minibus").props.accessibilityState.selected,
    ).toBe(true);
    expect(
      getByTestId("avatar-option-default").props.accessibilityState.selected,
    ).toBe(false);
  });

  it("Save persists the previewed avatar and closes", async () => {
    const { props, getByTestId } = await renderPicker();
    await fireEvent.press(getByTestId("avatar-option-wave"));
    await act(async () => {
      fireEvent.press(getByTestId("avatar-picker-save"));
    });
    await waitFor(() => {
      expect(props.onSave).toHaveBeenCalledWith("wave");
    });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("Cancel keeps the old avatar", async () => {
    const { props, getByTestId } = await renderPicker({
      currentAvatar: "leaf",
    });
    await fireEvent.press(getByTestId("avatar-option-bolt"));
    await fireEvent.press(getByTestId("avatar-picker-cancel"));
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("failed save shows a friendly error, stays open, and Save retries", async () => {
    const onSave = jest
      .fn<(avatarId: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error("PATCH failed (HTTP 500) raw server text"))
      .mockResolvedValueOnce(undefined);
    const { props, getByTestId, getByText, queryByText } = await renderPicker({
      onSave,
    });
    await fireEvent.press(getByTestId("avatar-option-smile"));
    await act(async () => {
      fireEvent.press(getByTestId("avatar-picker-save"));
    });

    await waitFor(() => {
      expect(getByTestId("avatar-picker-error")).toBeTruthy();
    });
    expect(
      getByText("Could not save your avatar. Please try again."),
    ).toBeTruthy();
    // Raw server text is never shown.
    expect(queryByText(/raw server text/)).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(getByText("Try again")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId("avatar-picker-save"));
    });
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(2);
    });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("does not double-submit while saving", async () => {
    let resolveSave: () => void = () => undefined;
    const onSave = jest.fn<(avatarId: string) => Promise<void>>(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const { getByTestId } = await renderPicker({ onSave });
    await act(async () => {
      fireEvent.press(getByTestId("avatar-picker-save"));
    });
    await act(async () => {
      fireEvent.press(getByTestId("avatar-picker-save"));
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveSave();
    });
  });
});
