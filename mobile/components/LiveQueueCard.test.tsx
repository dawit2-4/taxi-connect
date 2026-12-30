import React from "react";
import { render } from "@testing-library/react-native";
import { describe, it, expect } from "@jest/globals";
import { LiveQueueCard } from "./LiveQueueCard";
import { QueueCorridor } from "./QueueEstimateCard";
import { QueueEstimate } from "../services/queueService";

const corridor: QueueCorridor = {
  fromTerminalId: "term-meg",
  toTerminalId: "term-meskel",
  fromName: "Megenagna",
  toName: "Meskel Square",
};

function estimate(overrides: Partial<QueueEstimate> = {}): QueueEstimate {
  return {
    from_terminal_id: corridor.fromTerminalId,
    to_terminal_id: corridor.toTerminalId,
    status: "supported",
    current_wait_time: 8,
    confidence_score: 0.72,
    reported_count: 6,
    distinct_reporters: 4,
    wait_report_count: 5,
    dominant_crowd_level: "moderate",
    ...overrides,
  };
}

describe("LiveQueueCard honesty gate", () => {
  it("shows the verified live wait when live and supported", async () => {
    const { getByTestId, getByText } = await render(
      <LiveQueueCard corridor={corridor} estimate={estimate()} live />,
    );
    expect(getByTestId("live-queue-card")).toBeTruthy();
    expect(getByText("Live queue")).toBeTruthy();
    expect(getByText("~8")).toBeTruthy();
    expect(getByText("min wait")).toBeTruthy();
    expect(getByText("Megenagna → Meskel Square")).toBeTruthy();
    expect(getByText("Moderate crowd · verified by 4 riders")).toBeTruthy();
    expect(getByText("Queue confidence 72%")).toBeTruthy();
  });

  it("renders nothing when the socket is not live", async () => {
    const { queryByTestId } = await render(
      <LiveQueueCard corridor={corridor} estimate={estimate()} live={false} />,
    );
    expect(queryByTestId("live-queue-card")).toBeNull();
  });

  it.each(["low_confidence", "insufficient", "no_data"] as const)(
    "renders nothing for a %s estimate even when live",
    async (status) => {
      const { queryByTestId } = await render(
        <LiveQueueCard
          corridor={corridor}
          estimate={estimate({ status })}
          live
        />,
      );
      expect(queryByTestId("live-queue-card")).toBeNull();
    },
  );

  it("renders nothing without a corridor or estimate", async () => {
    const noCorridor = await render(
      <LiveQueueCard corridor={null} estimate={estimate()} live />,
    );
    expect(noCorridor.queryByTestId("live-queue-card")).toBeNull();

    const noEstimate = await render(
      <LiveQueueCard corridor={corridor} estimate={null} live />,
    );
    expect(noEstimate.queryByTestId("live-queue-card")).toBeNull();
  });

  it("still labels verification when no crowd level was reported", async () => {
    const { getByText } = await render(
      <LiveQueueCard
        corridor={corridor}
        estimate={estimate({ dominant_crowd_level: undefined })}
        live
      />,
    );
    expect(getByText("Verified by 4 riders")).toBeTruthy();
  });
});
