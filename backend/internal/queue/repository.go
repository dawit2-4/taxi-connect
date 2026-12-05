package queue

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// QueueRepository defines the interface for queue data access.
type QueueRepository interface {
	StoreReportWithCooldown(ctx context.Context, report QueueReport, cooldown time.Duration) (uuid.UUID, error)
	GetRecentReportsSince(ctx context.Context, fromID, toID uuid.UUID, cutoff time.Time) ([]QueueReport, error)
}
