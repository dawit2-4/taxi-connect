package queue

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	terminalrepo "taxi-connect/backend/internal/terminals"

	"github.com/google/uuid"
)

// UserRepository defines the interface for user data access.
// This is defined here to avoid import cycles with the user package.
type UserRepository interface {
	IncrementReportCount(ctx context.Context, id uuid.UUID) error
}

// QueueService provides business logic for queue operations
type QueueService struct {
	repo     QueueRepository
	userRepo UserRepository
	termRepo terminalrepo.TerminalRepository
	notifier QueueNotifier
	now      func() time.Time
}

type QueueNotifier interface {
	NotifyQueueUpdate(fromID, toID uuid.UUID)
}

// NewQueueService creates a new QueueService with the given repositories
func NewQueueService(repo QueueRepository, userRepo UserRepository, termRepo terminalrepo.TerminalRepository, notifier QueueNotifier) *QueueService {
	return &QueueService{
		repo:     repo,
		userRepo: userRepo,
		termRepo: termRepo,
		notifier: notifier,
		now:      time.Now,
	}
}

// Custom error types for the service layer
var (
	ErrNoRecentData      = errors.New("no recent wait-time data available")
	ErrInvalidReport     = errors.New("invalid queue report")
	ErrSameTerminals     = errors.New("origin and destination terminals cannot be the same")
	ErrTerminalNotFound  = errors.New("terminal not found")
	ErrRouteEdgeNotFound = errors.New("no directed route exists between the specified terminals")
	ErrUnauthenticated   = errors.New("authentication required to submit a queue report")
	ErrCooldownActive    = errors.New("cooldown active for this user and corridor")
)

func (s *QueueService) notifyQueueUpdate(fromID, toID uuid.UUID) {
	if s.notifier != nil {
		s.notifier.NotifyQueueUpdate(fromID, toID)
	}
}

// StoreReport validates and stores an authenticated user's queue observation,
// enforcing directed route-edge existence, numeric/text bounds, server UTC timestamping,
// and a 5-minute per-user per-corridor cooldown.
func (s *QueueService) StoreReport(
	ctx context.Context,
	report QueueReport,
) (uuid.UUID, error) {
	// Require authenticated user ID from context (set by JWT middleware).
	userIDVal := ctx.Value("userID")
	userID, ok := userIDVal.(uuid.UUID)
	if !ok || userID == uuid.Nil {
		return uuid.Nil, ErrUnauthenticated
	}
	report.UserID = &userID

	// Validate required terminal IDs.
	if report.FromTerminalID == uuid.Nil || report.ToTerminalID == uuid.Nil {
		return uuid.Nil, ErrInvalidReport
	}

	// Reject identical terminals before making repository calls.
	if report.FromTerminalID == report.ToTerminalID {
		return uuid.Nil, ErrSameTerminals
	}

	// Normalize and validate optional crowd level.
	if report.CrowdLevel != nil {
		normalized := strings.ToLower(strings.TrimSpace(*report.CrowdLevel))
		if !IsValidCrowdLevel(normalized) {
			return uuid.Nil, fmt.Errorf("%w: unsupported crowd_level", ErrInvalidReport)
		}
		report.CrowdLevel = &normalized
	}

	// Require at least one observation (crowd level, wait time, or queue length).
	if report.CrowdLevel == nil &&
		report.ReportedWaitMinutes == nil &&
		report.ReportedQueueLength == nil {
		return uuid.Nil, fmt.Errorf("%w: crowd_level, reported_wait_minutes, or reported_queue_length is required", ErrInvalidReport)
	}

	// Validate numeric bounds.
	if report.ReportedWaitMinutes != nil {
		wait := *report.ReportedWaitMinutes
		if wait < MinWaitMinutes || wait > MaxWaitMinutes {
			return uuid.Nil, fmt.Errorf("%w: reported_wait_minutes must be between %d and %d", ErrInvalidReport, MinWaitMinutes, MaxWaitMinutes)
		}
	}

	if report.ReportedQueueLength != nil {
		length := *report.ReportedQueueLength
		if length < MinQueueLength || length > MaxQueueLength {
			return uuid.Nil, fmt.Errorf("%w: reported_queue_length must be between %d and %d", ErrInvalidReport, MinQueueLength, MaxQueueLength)
		}
	}

	// Validate and normalize reporter notes.
	report.ReporterNotes = strings.TrimSpace(report.ReporterNotes)
	if utf8.RuneCountInString(report.ReporterNotes) > MaxReporterNotesLength {
		return uuid.Nil, fmt.Errorf("%w: reporter_notes cannot exceed %d characters", ErrInvalidReport, MaxReporterNotesLength)
	}

	// Validate both terminals exist.
	if _, err := s.termRepo.GetByID(ctx, report.FromTerminalID); err != nil {
		if errors.Is(err, terminalrepo.ErrTerminalNotFound) {
			return uuid.Nil, fmt.Errorf("origin terminal not found: %w", ErrTerminalNotFound)
		}
		return uuid.Nil, fmt.Errorf("failed to validate origin terminal: %w", err)
	}

	if _, err := s.termRepo.GetByID(ctx, report.ToTerminalID); err != nil {
		if errors.Is(err, terminalrepo.ErrTerminalNotFound) {
			return uuid.Nil, fmt.Errorf("destination terminal not found: %w", ErrTerminalNotFound)
		}
		return uuid.Nil, fmt.Errorf("failed to validate destination terminal: %w", err)
	}

	// Confirm the directed (from_terminal_id -> to_terminal_id) route edge exists.
	edgeExists, err := s.termRepo.EdgeExists(ctx, report.FromTerminalID, report.ToTerminalID)
	if err != nil {
		return uuid.Nil, fmt.Errorf("failed to verify directed route edge: %w", err)
	}
	if !edgeExists {
		return uuid.Nil, ErrRouteEdgeNotFound
	}

	// Always enforce server-generated UTC timestamp (never trust client clocks).
	report.ReportedAt = s.now().UTC()

	// Store atomically with 5-minute per-user per-corridor cooldown.
	id, err := s.repo.StoreReportWithCooldown(ctx, report, ReportCooldown)
	if err != nil {
		return uuid.Nil, err
	}

	// Increment the user's report count cleanly when userRepo is configured.
	if s.userRepo != nil {
		if err := s.userRepo.IncrementReportCount(ctx, userID); err != nil {
			fmt.Printf("Warning: failed to increment report count for user %s: %v\n", userID.String(), err)
		}
	}

	s.notifyQueueUpdate(report.FromTerminalID, report.ToTerminalID)

	return id, nil
}

type weightedWaitObs struct {
	wait   float64
	weight float64
	ageMin float64
}

// GetEstimate calculates a deterministic, deduplicated, outlier-resistant queue estimate
// over a 20-minute window using exponential recency decay (7-minute half-life).
// Crowd levels and queue lengths are summarized separately and never converted into wait minutes.
func (s *QueueService) GetEstimate(ctx context.Context, fromID, toID uuid.UUID) (*QueueEstimate, error) {
	now := s.now().UTC()
	cutoff := now.Add(-EstimateWindow)

	rawReports, err := s.repo.GetRecentReportsSince(ctx, fromID, toID, cutoff)
	if err != nil {
		return nil, fmt.Errorf("failed to get recent reports: %w", err)
	}

	// Enforce freshness window deterministically in Go and sort newest-first
	// so per-user deduplication always keeps each reporter's latest submission.
	freshReports := make([]QueueReport, 0, len(rawReports))
	for _, r := range rawReports {
		if r.ReportedAt.UTC().Before(cutoff) {
			continue
		}
		freshReports = append(freshReports, r)
	}
	if len(freshReports) == 0 {
		return nil, ErrNoRecentData
	}

	sort.SliceStable(freshReports, func(i, j int) bool {
		ti := freshReports[i].ReportedAt.UTC()
		tj := freshReports[j].ReportedAt.UTC()
		if !ti.Equal(tj) {
			return ti.After(tj)
		}
		return freshReports[i].ID.String() > freshReports[j].ID.String()
	})

	deduped := make([]QueueReport, 0, len(freshReports))
	seenUsers := make(map[uuid.UUID]bool)
	for _, r := range freshReports {
		if r.UserID != nil && *r.UserID != uuid.Nil {
			if seenUsers[*r.UserID] {
				continue
			}
			seenUsers[*r.UserID] = true
		}
		deduped = append(deduped, r)
	}

	reportedCount := len(deduped)
	if reportedCount == 0 {
		return nil, ErrNoRecentData
	}
	// Only distinct authenticated UserIDs count toward DistinctReporters.
	verifiedReporters := len(seenUsers)

	var mostRecent time.Time
	var authWaitObs []weightedWaitObs
	var anonWaitObs []weightedWaitObs
	crowdWeights := make(map[string]float64)
	crowdOrder := []string{CrowdLevelLow, CrowdLevelModerate, CrowdLevelBusy, CrowdLevelVeryBusy}
	var lengthWeightedSum float64
	var lengthWeightTotal float64
	hasQueueLength := false

	decayLambda := math.Ln2 / EstimateHalfLifeMinutes
	for _, r := range deduped {
		repUTC := r.ReportedAt.UTC()
		if repUTC.After(mostRecent) {
			mostRecent = repUTC
		}

		ageMin := now.Sub(repUTC).Minutes()
		if ageMin < 0 {
			ageMin = 0
		}
		w := math.Exp(-decayLambda * ageMin)

		if r.ReportedWaitMinutes != nil {
			obs := weightedWaitObs{
				wait:   float64(*r.ReportedWaitMinutes),
				weight: w,
				ageMin: ageMin,
			}
			if r.UserID != nil && *r.UserID != uuid.Nil {
				authWaitObs = append(authWaitObs, obs)
			} else {
				anonWaitObs = append(anonWaitObs, obs)
			}
		}
		if r.CrowdLevel != nil && IsValidCrowdLevel(*r.CrowdLevel) {
			crowdWeights[*r.CrowdLevel] += w
		}
		if r.ReportedQueueLength != nil {
			hasQueueLength = true
			lengthWeightedSum += float64(*r.ReportedQueueLength) * w
			lengthWeightTotal += w
		}
	}

	var dominantCrowd *string
	bestCrowdWeight := -1.0
	for _, level := range crowdOrder {
		if cw := crowdWeights[level]; cw > 0 && cw > bestCrowdWeight {
			bestCrowdWeight = cw
			lvl := level
			dominantCrowd = &lvl
		}
	}

	var avgQueueLen *int
	if hasQueueLength && lengthWeightTotal > 0 {
		v := int(math.Round(lengthWeightedSum / lengthWeightTotal))
		avgQueueLen = &v
	}

	waitCount := len(authWaitObs)
	if waitCount == 0 {
		// If only anonymous wait reports exist, expose an informational wait summary
		// with DistinctReporters=0, ConfidenceScore=0, and Status="insufficient"
		// so unverified anonymous observations never influence supported status or routing.
		informationalWait := 0
		if len(anonWaitObs) > 0 {
			var anonWeightedSum, anonWeightTotal float64
			for _, obs := range anonWaitObs {
				anonWeightedSum += obs.wait * obs.weight
				anonWeightTotal += obs.weight
			}
			if anonWeightTotal > 0 {
				informationalWait = int(math.Round(anonWeightedSum / anonWeightTotal))
			}
		}
		return &QueueEstimate{
			FromTerminalID:     fromID,
			ToTerminalID:       toID,
			Status:             EstimateStatusInsufficient,
			CurrentWaitTime:    informationalWait,
			ConfidenceScore:    0,
			ReportedCount:      reportedCount,
			DistinctReporters:  verifiedReporters,
			WaitReportCount:    0,
			DominantCrowdLevel: dominantCrowd,
			AverageQueueLength: avgQueueLen,
			LastUpdated:        mostRecent,
		}, nil
	}

	// Only verified authenticated wait observations drive estimation, MAD outlier trimming,
	// sample-size factor, confidence scoring, and supported classification.
	medianWait := weightedMedianWait(authWaitObs)
	mad := weightedMAD(authWaitObs, medianWait)

	// Reject outliers when at least 3 distinct authenticated reporters provide wait-time observations.
	// When MAD == 0 (e.g. a tight consensus cluster), max(10, 2.5*0) = 10 minutes
	// avoids collapsing the threshold to zero while rejecting distant outliers.
	inliers := authWaitObs
	if waitCount >= MinDistinctForOutliers {
		threshold := math.Max(MinOutlierThresholdMinutes, OutlierMADMultiplier*mad)
		filtered := make([]weightedWaitObs, 0, waitCount)
		for _, obs := range authWaitObs {
			if math.Abs(obs.wait-medianWait) <= threshold {
				filtered = append(filtered, obs)
			}
		}
		if len(filtered) > 0 {
			inliers = filtered
		}
	}

	var sumWeightedWait float64
	var sumWeights float64
	var sumWeightedAge float64
	newestAge := inliers[0].ageMin

	for _, obs := range inliers {
		sumWeightedWait += obs.wait * obs.weight
		sumWeights += obs.weight
		sumWeightedAge += obs.ageMin * obs.weight
		if obs.ageMin < newestAge {
			newestAge = obs.ageMin
		}
	}

	estimatedWait := 0
	if sumWeights > 0 {
		estimatedWait = int(math.Round(sumWeightedWait / sumWeights))
	}

	// Calculate confidence from agreeing authenticated inlier reporters, freshness, and agreement.
	inlierCount := len(inliers)
	sampleFactor := 1.0 - math.Exp(-float64(inlierCount)/2.0)
	meanAge := sumWeightedAge / math.Max(sumWeights, 1e-9)
	freshnessFactor := 0.5*math.Exp(-decayLambda*newestAge) + 0.5*math.Exp(-decayLambda*meanAge)

	agreementFactor := 0.5
	if waitCount >= 2 {
		stdDev := weightedStdDev(inliers, float64(estimatedWait))
		spreadAgreement := 1.0 / (1.0 + stdDev/math.Max(5.0, medianWait))
		inlierRatio := float64(inlierCount) / float64(waitCount)
		agreementFactor = spreadAgreement * inlierRatio
	}

	rawConf := sampleFactor * (0.55*freshnessFactor + 0.45*agreementFactor)
	if rawConf < 0 {
		rawConf = 0
	} else if rawConf > 1 {
		rawConf = 1
	}
	confidenceScore := float32(math.Round(rawConf*100) / 100)

	status := EstimateStatusInsufficient
	switch {
	case waitCount < 2:
		status = EstimateStatusInsufficient
	case inlierCount >= MinDistinctForSupported &&
		newestAge <= MaxSupportedNewestAgeMin &&
		freshnessFactor >= MinSupportedFreshness &&
		agreementFactor >= MinSupportedAgreement &&
		float64(confidenceScore) >= MinSupportedConfidence:
		status = EstimateStatusSupported
	default:
		status = EstimateStatusLowConfidence
	}

	return &QueueEstimate{
		FromTerminalID:     fromID,
		ToTerminalID:       toID,
		Status:             status,
		CurrentWaitTime:    estimatedWait,
		ConfidenceScore:    confidenceScore,
		ReportedCount:      reportedCount,
		DistinctReporters:  verifiedReporters,
		WaitReportCount:    waitCount,
		DominantCrowdLevel: dominantCrowd,
		AverageQueueLength: avgQueueLen,
		LastUpdated:        mostRecent,
	}, nil
}

// GetSupportedWaitEstimate returns waiting-time and confidence for route ranking ONLY
// when at least three distinct authenticated users provide sufficiently fresh and
// consistent actual waiting-time observations.
func (s *QueueService) GetSupportedWaitEstimate(ctx context.Context, fromID, toID uuid.UUID) (int, float32, error) {
	estimate, err := s.GetEstimate(ctx, fromID, toID)
	if err != nil {
		return 0, 0, err
	}
	if estimate == nil ||
		estimate.Status != EstimateStatusSupported ||
		estimate.DistinctReporters < MinDistinctForSupported ||
		estimate.WaitReportCount < MinDistinctForSupported {
		return 0, 0, ErrNoRecentData
	}
	return estimate.CurrentWaitTime, estimate.ConfidenceScore, nil
}

func weightedMedianWait(obs []weightedWaitObs) float64 {
	sorted := make([]weightedWaitObs, len(obs))
	copy(sorted, obs)
	sort.Slice(sorted, func(i, j int) bool {
		return sorted[i].wait < sorted[j].wait
	})

	totalWeight := 0.0
	for _, o := range sorted {
		totalWeight += o.weight
	}
	if totalWeight <= 0 {
		return sorted[len(sorted)/2].wait
	}

	half := 0.5 * totalWeight
	cum := 0.0
	for i, o := range sorted {
		cum += o.weight
		if math.Abs(cum-half) < 1e-12 && i+1 < len(sorted) {
			return (o.wait + sorted[i+1].wait) / 2.0
		}
		if cum >= half {
			return o.wait
		}
	}
	return sorted[len(sorted)-1].wait
}

func weightedMAD(obs []weightedWaitObs, median float64) float64 {
	devs := make([]weightedWaitObs, len(obs))
	for i, o := range obs {
		devs[i] = weightedWaitObs{
			wait:   math.Abs(o.wait - median),
			weight: o.weight,
		}
	}
	return weightedMedianWait(devs)
}

func weightedStdDev(obs []weightedWaitObs, center float64) float64 {
	var sumSq float64
	var sumW float64
	for _, o := range obs {
		d := o.wait - center
		sumSq += d * d * o.weight
		sumW += o.weight
	}
	if sumW <= 0 {
		return 0
	}
	return math.Sqrt(sumSq / sumW)
}
