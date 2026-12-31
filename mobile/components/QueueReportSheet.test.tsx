import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { QueueReportSheet, validateQueueReportForm } from "./QueueReportSheet";
import { QueueCorridor } from "./QueueEstimateCard";
import { AuthContextValue, useAuth } from "../hooks/useAuth";
import {
  QueueCooldownError,
  QueueNetworkError,
  QueueUnauthorizedError,
  QueueValidationError,
  submitQueueReport,
} from "../services/queueService";

jest.mock("../hooks/useAuth", () => ({
  useAuth: jest.fn(),
}));

jest.mock("../services/queueService", () => {
  const actual = jest.requireActual(
    "../services/queueService",
  ) as typeof import("../services/queueService");
  return {
    ...actual,
    submitQueueReport: jest.fn(),
  };
});

const mockedUseAuth = jest.mocked(useAuth);
const mockedSubmit = submitQueueReport as jest.MockedFunction<
  typeof submitQueueReport
>;

const corridor: QueueCorridor = {
  fromTerminalId: "term-meg",
  toTerminalId: "term-mex",
  fromName: "Megenagna",
  toName: "Mexico",
};

function baseAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    status: "authenticated",
    user: {
      id: "user-1",
      email: "dawit@example.com",
      role: "user",
      reputation_score: 0,
      report_count: 0,
      accuracy_rate: 0,
      avatar: "default",
    },
    token: "jwt-token",
    sessionExpired: false,
    login: jest.fn<(email: string, password: string) => Promise<void>>(),
    register: jest.fn<(email: string, password: string) => Promise<void>>(),
    logout: jest.fn<() => Promise<void>>(),
    updateAvatar: jest.fn<(avatarId: string) => Promise<void>>(),
    handleUnauthorized: jest.fn<() => Promise<void>>(),
    dismissSessionExpired: jest.fn<() => void>(),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedUseAuth.mockReturnValue(baseAuth());
  mockedSubmit.mockResolvedValue("report-1");
});

function renderSheet(overrides: {
  onClose?: jest.Mock;
  onSubmitted?: jest.Mock;
  onSessionExpired?: jest.Mock;
} = {}) {
  return render(
    <QueueReportSheet
      visible
      corridor={corridor}
      onClose={overrides.onClose ?? jest.fn()}
      onSubmitted={overrides.onSubmitted ?? jest.fn()}
      onSessionExpired={overrides.onSessionExpired ?? jest.fn()}
    />,
  );
}

describe("validateQueueReportForm", () => {
  it("requires at least one observation", () => {
    expect(
      validateQueueReportForm({
        crowdLevel: null,
        waitMinutes: null,
        queueLength: null,
        notes: "only notes",
      }),
    ).toBe("Add at least a crowd level, wait time, or queue length.");
  });

  it("enforces wait, queue, and notes bounds", () => {
    expect(
      validateQueueReportForm({
        crowdLevel: null,
        waitMinutes: 91,
        queueLength: null,
        notes: "",
      }),
    ).toBe("Wait time must be between 0 and 90 minutes.");
    expect(
      validateQueueReportForm({
        crowdLevel: null,
        waitMinutes: null,
        queueLength: 201,
        notes: "",
      }),
    ).toBe("Queue length must be between 0 and 200 people.");
    expect(
      validateQueueReportForm({
        crowdLevel: "busy",
        waitMinutes: null,
        queueLength: null,
        notes: "x".repeat(241),
      }),
    ).toBe("Notes must be 240 characters or fewer.");
    expect(
      validateQueueReportForm({
        crowdLevel: null,
        waitMinutes: 90,
        queueLength: 200,
        notes: "x".repeat(240),
      }),
    ).toBeNull();
  });
});

describe("QueueReportSheet", () => {
  it("closes from the Back button", async () => {
    const onClose = jest.fn();
    const { getByLabelText, getByTestId } = await renderSheet({ onClose });
    expect(getByLabelText("Back")).toBeTruthy();
    await fireEvent.press(getByTestId("queue-close-button"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("names the first-leg corridor and blocks an empty form", async () => {
    const { getByText, getByTestId } = await renderSheet();

    expect(getByText("Megenagna → Mexico")).toBeTruthy();
    await act(async () => {
      fireEvent.press(getByTestId("queue-submit-button"));
    });

    expect(
      getByText("Add at least a crowd level, wait time, or queue length."),
    ).toBeTruthy();
    expect(mockedSubmit).not.toHaveBeenCalled();
  });

  it("submits crowd + stepper wait and shows the success state", async () => {
    const onSubmitted = jest.fn();
    const { getByTestId, getByText } = await renderSheet({ onSubmitted });

    await fireEvent.press(getByTestId("queue-crowd-busy"));
    await fireEvent.press(getByTestId("queue-wait-plus"));
    expect(getByTestId("queue-wait-value").props.children).toBe("0 min");
    await fireEvent.press(getByTestId("queue-wait-plus"));
    await fireEvent.press(getByTestId("queue-wait-plus"));
    expect(getByTestId("queue-wait-value").props.children).toBe("10 min");

    await act(async () => {
      fireEvent.press(getByTestId("queue-submit-button"));
    });

    await waitFor(() => {
      expect(getByTestId("queue-report-success")).toBeTruthy();
    });
    expect(
      getByText("Thanks — your report helps other riders"),
    ).toBeTruthy();
    expect(mockedSubmit).toHaveBeenCalledWith(
      {
        from_terminal_id: "term-meg",
        to_terminal_id: "term-mex",
        crowd_level: "busy",
        reported_wait_minutes: 10,
        reported_queue_length: undefined,
        reporter_notes: undefined,
      },
      "jwt-token",
    );
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it("shows the notes counter and blocks notes over 240 characters", async () => {
    const { getByTestId, getByText } = await renderSheet();

    await fireEvent.press(getByTestId("queue-crowd-low"));
    await fireEvent.changeText(
      getByTestId("queue-notes-input"),
      "x".repeat(241),
    );
    expect(getByTestId("queue-notes-counter").props.children).toBe("241/240");

    await act(async () => {
      fireEvent.press(getByTestId("queue-submit-button"));
    });

    expect(getByText("Notes must be 240 characters or fewer.")).toBeTruthy();
    expect(mockedSubmit).not.toHaveBeenCalled();
  });

  it("shows the cooldown countdown and disables submit on 429", async () => {
    mockedSubmit.mockRejectedValue(new QueueCooldownError(272));
    const { getByTestId, getByText, unmount } = await renderSheet();

    await fireEvent.press(getByTestId("queue-crowd-very_busy"));
    await act(async () => {
      fireEvent.press(getByTestId("queue-submit-button"));
    });

    await waitFor(() => {
      expect(
        getByText(
          "You've already reported this route. Try again in 4m 32s.",
        ),
      ).toBeTruthy();
    });
    expect(getByText("Try again in 4m 32s")).toBeTruthy();
    expect(
      getByTestId("queue-submit-button").props.accessibilityState.disabled,
    ).toBe(true);

    await unmount();
  });

  it("routes 401 through handleUnauthorized and the session-expired callback", async () => {
    const auth = baseAuth();
    jest.mocked(auth.handleUnauthorized).mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(auth);
    mockedSubmit.mockRejectedValue(new QueueUnauthorizedError());
    const onSessionExpired = jest.fn();
    const { getByTestId } = await renderSheet({ onSessionExpired });

    await fireEvent.press(getByTestId("queue-crowd-moderate"));
    await act(async () => {
      fireEvent.press(getByTestId("queue-submit-button"));
    });

    await waitFor(() => {
      expect(auth.handleUnauthorized).toHaveBeenCalledTimes(1);
    });
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it("maps server validation text to friendly copy, never raw", async () => {
    mockedSubmit.mockRejectedValue(
      new QueueValidationError(
        "no directed route exists between the specified terminals",
      ),
    );
    const { getByTestId, getByText, queryByText } = await renderSheet();

    await fireEvent.press(getByTestId("queue-crowd-busy"));
    await act(async () => {
      fireEvent.press(getByTestId("queue-submit-button"));
    });

    await waitFor(() => {
      expect(getByText(/no direct minibus route/)).toBeTruthy();
    });
    expect(
      queryByText("no directed route exists between the specified terminals"),
    ).toBeNull();
  });

  it("shows a friendly network error with retry that can succeed", async () => {
    mockedSubmit
      .mockRejectedValueOnce(new QueueNetworkError())
      .mockResolvedValueOnce("report-9");
    const onSubmitted = jest.fn();
    const { getByTestId, getByText } = await renderSheet({ onSubmitted });

    await fireEvent.press(getByTestId("queue-crowd-busy"));
    await act(async () => {
      fireEvent.press(getByTestId("queue-submit-button"));
    });

    await waitFor(() => {
      expect(getByTestId("queue-retry-button")).toBeTruthy();
    });
    expect(getByText(/Could not reach the server/)).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId("queue-retry-button"));
    });

    await waitFor(() => {
      expect(getByTestId("queue-report-success")).toBeTruthy();
    });
    expect(mockedSubmit).toHaveBeenCalledTimes(2);
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });
});
