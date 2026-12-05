package queue

import (
	"fmt"
	"time"

	"github.com/google/uuid"
)

const (
	CrowdLevelLow      = "low"
	CrowdLevelModerate = "moderate"
	CrowdLevelBusy     = "busy"
	CrowdLevelVeryBusy = "very_busy"

	EstimateStatusNoData        = "no_data"
	EstimateStatusInsufficient  = "insufficient"
	EstimateStatusLowConfidence = "low_confidence"
	EstimateStatusSupported     = "supported"

	MinWaitMinutes         = 0
	MaxWaitMinutes         = 90
	MinQueueLength         = 0
	MaxQueueLength         = 200
	MaxReporterNotesLength = 240
	ReportCooldown         = 5 * time.Minute

	EstimateWindow             = 20 * time.Minute
	EstimateHalfLifeMinutes    = 7.0
	MinOutlierThresholdMinutes = 10.0
	OutlierMADMultiplier       = 2.5
	MinDistinctForOutliers     = 3
	MinDistinctForSupported    = 3
	MaxSupportedNewestAgeMin   = 10.0
	MinSupportedFreshness      = 0.45
	MinSupportedAgreement      = 0.65
	MinSupportedConfidence     = 0.60
)

// IsValidCrowdLevel reports whether value matches one of the allowed crowd levels.
func IsValidCrowdLevel(value string) bool {
	switch value {
	case CrowdLevelLow, CrowdLevelModerate, CrowdLevelBusy, CrowdLevelVeryBusy:
		return true
	default:
		return false
	}
}

// CooldownError indicates a user submitted another report for the same corridor
// before the cooldown interval elapsed.
type CooldownError struct {
	RetryAfterSeconds int
}

func (e *CooldownError) Error() string {
	return fmt.Sprintf("cooldown active: retry after %d seconds", e.RetryAfterSeconds)
}

func (e *CooldownError) Is(target error) bool {
	return target == ErrCooldownActive
}

// QueueReport represents a user's queue observation.
type QueueReport struct {
	ID                  uuid.UUID  `json:"id"`
	FromTerminalID      uuid.UUID  `json:"from_terminal_id"`
	ToTerminalID        uuid.UUID  `json:"to_terminal_id"`
	CrowdLevel          *string    `json:"crowd_level,omitempty"`
	ReportedQueueLength *int       `json:"reported_queue_length,omitempty"`
	ReportedWaitMinutes *int       `json:"reported_wait_minutes,omitempty"`
	ReporterNotes       string     `json:"reporter_notes,omitempty"`
	ReportedAt          time.Time  `json:"reported_at"`
	UserID              *uuid.UUID `json:"user_id,omitempty"`
}

// QueueEstimate represents the aggregated queue status and waiting-time estimate for a route corridor.
type QueueEstimate struct {
	FromTerminalID     uuid.UUID `json:"from_terminal_id"`
	ToTerminalID       uuid.UUID `json:"to_terminal_id"`
	Status             string    `json:"status"`
	CurrentWaitTime    int       `json:"current_wait_time"`
	ConfidenceScore    float32   `json:"confidence_score"`
	ReportedCount      int       `json:"reported_count"`
	DistinctReporters  int       `json:"distinct_reporters"`
	WaitReportCount    int       `json:"wait_report_count"`
	DominantCrowdLevel *string   `json:"dominant_crowd_level,omitempty"`
	AverageQueueLength *int      `json:"average_queue_length,omitempty"`
	LastUpdated        time.Time `json:"last_updated"`
}
