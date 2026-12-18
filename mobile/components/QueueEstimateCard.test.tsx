import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { describe, it, expect, jest } from "@jest/globals";
import { QueueCorridor, QueueEstimateCard } from "./QueueEstimateCard";
import { QueueEstimate } from "../services/queueService";

const corridor: QueueCorridor = {
  fromTerminalId: "term-meg",
  toTerminalId: "term-mex",
  fromName: "Megenagna",
  toName: "Mexico",
};

function baseEstimate(overrides: Partial<QueueEstimate> = {}): QueueEstimate {
  return {
    from_terminal_id: corridor.fromTerminalId,
    to_terminal_id: corridor.toTerminalId,
    status: "no_data",
    current_wait_time: 0,
    confidence_score: 0,
    reported_count: 0,
    distinct_reporters: 0,
    wait_report_count: 0,
    ...overrides,
  };
}

function renderCard(estimate: QueueEstimate | null) {
  return render(
    <QueueEstimateCard
      corridor={corridor}
      estimate={estimate}
      loading={false}
      error={null}
      onRetry={jest.fn()}
      onReportQueue={jest.fn()}
    />,
  );
}

describe("QueueEstimateCard", () => {
  it("names the corridor and offers the report action", async () => {
    const onReportQueue = jest.fn();
    const { getByText, getByTestId } = await render(
      <QueueEstimateCard
        corridor={corridor}
        estimate={baseEstimate()}
        loading={false}
        error={null}
        onRetry={jest.fn()}
        onReportQueue={onReportQueue}
      />,
    );

    expect(getByText("Queue · Megenagna → Mexico")).toBeTruthy();
    await fireEvent.press(getByTestId("queue-report-button"));
    expect(onReportQueue).toHaveBeenCalledTimes(1);
  });

  it("renders no_data as a call to be the first reporter", async () => {
    const { getByTestId, queryByText } = await renderCard(baseEstimate());

    expect(getByTestId("queue-estimate-status").props.children).toBe(
      "No recent reports — be the first to report",
    );
    expect(queryByText(/min wait/)).toBeNull();
  });

  it("renders anonymous-only insufficient data as an unconfirmed hint, never verified", async () => {
    const { getByText, queryByText } = await renderCard(
      baseEstimate({
        status: "insufficient",
        current_wait_time: 18,
        confidence_score: 0,
        reported_count: 2,
        distinct_reporters: 0,
        wait_report_count: 2,
      }),
    );

    expect(
      getByText("Too few verified reports — not used for ranking"),
    ).toBeTruthy();
    expect(getByText("Unconfirmed hint: ~18 min wait")).toBeTruthy();
    expect(queryByText(/Verified by/)).toBeNull();
    expect(queryByText(/confidence \d+%/)).toBeNull();
  });

  it("renders low_confidence as early, unverified reports", async () => {
    const { getByText } = await renderCard(
      baseEstimate({
        status: "low_confidence",
        current_wait_time: 10,
        confidence_score: 0.4,
        reported_count: 2,
        distinct_reporters: 2,
        wait_report_count: 2,
        dominant_crowd_level: "moderate",
      }),
    );

    expect(getByText("Early reports — not verified yet")).toBeTruthy();
    expect(getByText("~10 min wait (approximate)")).toBeTruthy();
    expect(getByText(/Confidence 40%/)).toBeTruthy();
    expect(getByText(/Crowd: Moderate/)).toBeTruthy();
    expect(getByText(/2 reports from 2 riders/)).toBeTruthy();
  });

  it("renders supported as verified with confidence and sample size", async () => {
    const { getByText } = await renderCard(
      baseEstimate({
        status: "supported",
        current_wait_time: 12,
        confidence_score: 0.82,
        reported_count: 5,
        distinct_reporters: 4,
        wait_report_count: 4,
        dominant_crowd_level: "very_busy",
        average_queue_length: 30,
      }),
    );

    expect(getByText(/Verified by 4 riders · confidence 82%/)).toBeTruthy();
    expect(getByText("~12 min wait")).toBeTruthy();
    expect(getByText(/Crowd: Very busy/)).toBeTruthy();
    expect(getByText(/Avg queue ~30 people/)).toBeTruthy();
    expect(getByText(/5 reports from 4 riders/)).toBeTruthy();
  });

  it("shows loading and error states without blocking the report action", async () => {
    const loading = await render(
      <QueueEstimateCard
        corridor={corridor}
        estimate={null}
        loading
        error={null}
        onRetry={jest.fn()}
        onReportQueue={jest.fn()}
      />,
    );
    expect(loading.getByTestId("queue-estimate-loading")).toBeTruthy();
    expect(loading.getByTestId("queue-report-button")).toBeTruthy();

    const onRetry = jest.fn();
    const failed = await render(
      <QueueEstimateCard
        corridor={corridor}
        estimate={null}
        loading={false}
        error="Could not reach the server. Check your connection and try again."
        onRetry={onRetry}
        onReportQueue={jest.fn()}
      />,
    );
    expect(failed.getByTestId("queue-estimate-error")).toBeTruthy();
    await fireEvent.press(failed.getByTestId("queue-estimate-retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows the Live indicator only when live updates are connected", async () => {
    const live = await render(
      <QueueEstimateCard
        corridor={corridor}
        estimate={baseEstimate()}
        loading={false}
        error={null}
        onRetry={jest.fn()}
        onReportQueue={jest.fn()}
        live
      />,
    );
    expect(live.getByTestId("queue-live-indicator")).toBeTruthy();
    expect(live.getByText("● Live")).toBeTruthy();
    expect(live.getByLabelText("Live updates on")).toBeTruthy();

    const notLive = await renderCard(baseEstimate());
    expect(notLive.queryByTestId("queue-live-indicator")).toBeNull();
    expect(notLive.queryByText("● Live")).toBeNull();
  });
});
