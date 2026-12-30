package terminals

import (
	"time"

	"github.com/google/uuid"
)

type Terminal struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	Location  string    `json:"location"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// RouteEdge represents a directed route between two terminals with travel time.
// Geometry holds the road path as [lng, lat] pairs and DistanceMeters the
// road distance; both are nil until the Task 6 geometry seed is applied.
type RouteEdge struct {
	ID                uuid.UUID   `json:"id"`
	FromTerminalID    uuid.UUID   `json:"from_terminal_id"`
	ToTerminalID      uuid.UUID   `json:"to_terminal_id"`
	TravelTimeMinutes int         `json:"travel_time_minutes"`
	Geometry          [][]float64 `json:"geometry,omitempty"`
	DistanceMeters    *int        `json:"distance_meters,omitempty"`
	CreatedAt         time.Time   `json:"created_at"`
	UpdatedAt         time.Time   `json:"updated_at"`
}

// RouteSegment represents a single hop within an alternative route.
// Geometry/DistanceMeters mirror the underlying edge and are omitted when
// the edge has not been seeded with road geometry yet.
type RouteSegment struct {
	FromTerminalID       uuid.UUID   `json:"from_terminal_id"`
	ToTerminalID         uuid.UUID   `json:"to_terminal_id"`
	TravelTimeMinutes    int         `json:"travel_time_minutes"`
	EstimatedWaitMinutes int         `json:"estimated_wait_minutes,omitempty"`
	QueueConfidence      float32     `json:"queue_confidence,omitempty"`
	Geometry             [][]float64 `json:"geometry,omitempty"`
	DistanceMeters       *int        `json:"distance_meters,omitempty"`
}

// AlternativeRoute represents one possible path from origin to destination.
type AlternativeRoute struct {
	RouteID                  string        `json:"route_id"`
	TotalTravelTimeMinutes   int           `json:"total_travel_time_minutes"`
	TotalEstimatedWaitMinutes int          `json:"total_estimated_wait_minutes"`
	TotalTimeMinutes         int           `json:"total_time_minutes"`
	Segments                 []RouteSegment `json:"segments"`
	HopCount                 int           `json:"hop_count"`
}

