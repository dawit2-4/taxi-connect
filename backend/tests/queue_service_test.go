package tests

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"

	"taxi-connect/backend/internal/queue"
	terminalrepo "taxi-connect/backend/internal/terminals"
)

type MockQueueRepository struct {
	mock.Mock
}

func (m *MockQueueRepository) StoreReportWithCooldown(
	ctx context.Context,
	report queue.QueueReport,
	cooldown time.Duration,
) (uuid.UUID, error) {
	args := m.Called(ctx, report, cooldown)

	var id uuid.UUID
	if args.Get(0) != nil {
		id, _ = args.Get(0).(uuid.UUID)
	}
	return id, mockError(args, 1)
}

func (m *MockQueueRepository) GetRecentReportsSince(
	ctx context.Context,
	fromID, toID uuid.UUID,
	cutoff time.Time,
) ([]queue.QueueReport, error) {
	args := m.Called(ctx, fromID, toID, cutoff)

	var reports []queue.QueueReport
	if args.Get(0) != nil {
		reports, _ = args.Get(0).([]queue.QueueReport)
	}
	return reports, mockError(args, 1)
}

type MockTerminalRepository struct {
	mock.Mock
}

// MockUserRepository mocks the user repository.
type MockUserRepository struct {
	mock.Mock
}

func (m *MockUserRepository) IncrementReportCount(ctx context.Context, id uuid.UUID) error {
	args := m.Called(ctx, id)
	return args.Error(0)
}

// Compile-time interface check.
var _ queue.UserRepository = (*MockUserRepository)(nil)

func (m *MockTerminalRepository) GetByID(
	ctx context.Context,
	id uuid.UUID,
) (*terminalrepo.Terminal, error) {
	args := m.Called(ctx, id)

	var terminal *terminalrepo.Terminal
	if args.Get(0) != nil {
		terminal, _ = args.Get(0).(*terminalrepo.Terminal)
	}
	return terminal, mockError(args, 1)
}

func (m *MockTerminalRepository) GetByName(
	ctx context.Context,
	name string,
) (*terminalrepo.Terminal, error) {
	panic("not implemented")
}

func (m *MockTerminalRepository) List(
	ctx context.Context,
) ([]terminalrepo.Terminal, error) {
	panic("not implemented")
}

func (m *MockTerminalRepository) Update(
	ctx context.Context,
	terminal terminalrepo.Terminal,
) error {
	panic("not implemented")
}

func (m *MockTerminalRepository) Delete(
	ctx context.Context,
	id uuid.UUID,
) error {
	panic("not implemented")
}

func (m *MockTerminalRepository) FindNearby(
	ctx context.Context,
	latitude, longitude, radiusMeters float64,
) ([]terminalrepo.Terminal, error) {
	panic("not implemented")
}

func (m *MockTerminalRepository) Create(
	ctx context.Context,
	terminal terminalrepo.Terminal,
) (uuid.UUID, error) {
	args := m.Called(ctx, terminal)

	var id uuid.UUID
	if args.Get(0) != nil {
		id, _ = args.Get(0).(uuid.UUID)
	}
	return id, mockError(args, 1)
}

func (m *MockTerminalRepository) GetRouteEdges(
	ctx context.Context,
) ([]terminalrepo.RouteEdge, error) {
	args := m.Called(ctx)

	var edges []terminalrepo.RouteEdge
	if args.Get(0) != nil {
		edges, _ = args.Get(0).([]terminalrepo.RouteEdge)
	}

	return edges, mockError(args, 1)
}

func (m *MockTerminalRepository) EdgeExists(
	ctx context.Context,
	fromID, toID uuid.UUID,
) (bool, error) {
	args := m.Called(ctx, fromID, toID)
	return args.Bool(0), args.Error(1)
}

func mockError(args mock.Arguments, index int) error {
	if args.Get(index) == nil {
		return nil
	}
	err, _ := args.Get(index).(error)
	return err
}

func ptrInt(v int) *int {
	return &v
}

func TestServiceReportValidations(t *testing.T) {
	userID := uuid.MustParse("cccccccc-cccc-cccc-cccc-cccccccccccc")
	ctx := context.WithValue(context.Background(), "userID", userID)
	fromID := uuid.MustParse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
	toID := uuid.MustParse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")

	tests := []struct {
		name          string
		report        queue.QueueReport
		setup         func(*MockTerminalRepository, *MockQueueRepository, *MockUserRepository)
		expectedError error
	}{
		{
			name: "missing origin ID",
			report: queue.QueueReport{
				ToTerminalID:        toID,
				ReportedWaitMinutes: ptrInt(10),
			},
			expectedError: queue.ErrInvalidReport,
		},
		{
			name: "missing destination ID",
			report: queue.QueueReport{
				FromTerminalID:      fromID,
				ReportedWaitMinutes: ptrInt(10),
			},
			expectedError: queue.ErrInvalidReport,
		},
		{
			name: "origin terminal not found",
			report: queue.QueueReport{
				FromTerminalID:      fromID,
				ToTerminalID:        toID,
				ReportedWaitMinutes: ptrInt(10),
			},
			setup: func(tr *MockTerminalRepository, _ *MockQueueRepository, _ *MockUserRepository) {
				tr.On("GetByID", mock.Anything, fromID).
					Return(nil, terminalrepo.ErrTerminalNotFound).Once()
			},
			expectedError: queue.ErrTerminalNotFound,
		},
		{
			name: "destination terminal not found",
			report: queue.QueueReport{
				FromTerminalID:      fromID,
				ToTerminalID:        toID,
				ReportedWaitMinutes: ptrInt(10),
			},
			setup: func(tr *MockTerminalRepository, _ *MockQueueRepository, _ *MockUserRepository) {
				tr.On("GetByID", mock.Anything, fromID).
					Return(&terminalrepo.Terminal{ID: fromID, Name: "Origin"}, nil).Once()
				tr.On("GetByID", mock.Anything, toID).
					Return(nil, terminalrepo.ErrTerminalNotFound).Once()
			},
			expectedError: queue.ErrTerminalNotFound,
		},
		{
			name: "same terminals",
			report: queue.QueueReport{
				FromTerminalID:      fromID,
				ToTerminalID:        fromID,
				ReportedWaitMinutes: ptrInt(10),
			},
			// Same-terminal validation happens before repository calls.
			expectedError: queue.ErrSameTerminals,
		},
		{
			name: "missing wait time and queue length",
			report: queue.QueueReport{
				FromTerminalID: fromID,
				ToTerminalID:   toID,
			},
			// Invalid report validation happens before repository calls.
			expectedError: queue.ErrInvalidReport,
		},
		{
			name: "negative wait time",
			report: queue.QueueReport{
				FromTerminalID:      fromID,
				ToTerminalID:        toID,
				ReportedWaitMinutes: ptrInt(-5),
			},
			expectedError: queue.ErrInvalidReport,
		},
		{
			name: "negative queue length",
			report: queue.QueueReport{
				FromTerminalID:      fromID,
				ToTerminalID:        toID,
				ReportedQueueLength: ptrInt(-3),
			},
			expectedError: queue.ErrInvalidReport,
		},
		{
			name: "valid report",
			report: queue.QueueReport{
				FromTerminalID:      fromID,
				ToTerminalID:        toID,
				ReportedWaitMinutes: ptrInt(12),
				ReportedQueueLength: ptrInt(5),
				ReporterNotes:       "Test note",
				ReportedAt:          time.Now(),
			},
			setup: func(tr *MockTerminalRepository, qr *MockQueueRepository, ur *MockUserRepository) {
				tr.On("GetByID", mock.Anything, fromID).
					Return(&terminalrepo.Terminal{ID: fromID, Name: "Origin"}, nil).Once()
				tr.On("GetByID", mock.Anything, toID).
					Return(&terminalrepo.Terminal{ID: toID, Name: "Destination"}, nil).Once()
				tr.On("EdgeExists", mock.Anything, fromID, toID).
					Return(true, nil).Once()
				qr.On("StoreReportWithCooldown", mock.Anything, mock.Anything, queue.ReportCooldown).
					Return(fromID, nil).Once()
				ur.On("IncrementReportCount", mock.Anything, userID).
					Return(nil).Once()
			},
			expectedError: nil,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tr := new(MockTerminalRepository)
			qr := new(MockQueueRepository)

			// Create mock notifier for testing
			mockConnMgr := &queue.ConnectionManager{}
			mockNotifier := &queue.SimpleQueueNotifier{ConnMgr: mockConnMgr}
			mockUserRepo := &MockUserRepository{}
			service := queue.NewQueueService(qr, mockUserRepo, tr, mockNotifier)

			if tt.setup != nil {
				tt.setup(tr, qr, mockUserRepo)
			}

			id, err := service.StoreReport(ctx, tt.report)

			if tt.expectedError != nil {
				assert.ErrorIs(t, err, tt.expectedError)
				assert.Equal(t, uuid.Nil, id)
			} else {
				assert.NoError(t, err)
				assert.NotEqual(t, uuid.Nil, id)
			}

			tr.AssertExpectations(t)
			qr.AssertExpectations(t)
			if tt.expectedError == queue.ErrInvalidReport ||
				tt.expectedError == queue.ErrSameTerminals {
				tr.AssertNotCalled(t, "GetByID", mock.Anything, mock.Anything)
				qr.AssertNotCalled(t, "StoreReportWithCooldown", mock.Anything, mock.Anything, mock.Anything)
			}
		})
	}
}

func TestServiceGetEstimate(t *testing.T) {
	fromID := uuid.MustParse("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
	toID := uuid.MustParse("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")
	u1 := uuid.MustParse("11111111-1111-1111-1111-111111111111")
	u2 := uuid.MustParse("22222222-2222-2222-2222-222222222222")
	u3 := uuid.MustParse("33333333-3333-3333-3333-333333333333")
	now := time.Now().UTC()

	tests := []struct {
		name           string
		reports        []queue.QueueReport
		expectedError  error
		expectedStatus string
		expectedWait   int
		expectedCount  int
		expectedAvgLen *int
		minConfidence  float32
		maxConfidence  float32
	}{
		{
			name:          "no reports",
			reports:       []queue.QueueReport{},
			expectedError: queue.ErrNoRecentData,
		},
		{
			name: "reports without wait times return summary with zero wait",
			reports: []queue.QueueReport{
				{
					FromTerminalID:      fromID,
					ToTerminalID:        toID,
					UserID:              &u1,
					ReportedQueueLength: ptrInt(5),
					ReportedAt:          now.Add(-2 * time.Minute),
				},
			},
			expectedStatus: queue.EstimateStatusInsufficient,
			expectedWait:   0,
			expectedCount:  1,
			expectedAvgLen: ptrInt(5),
			minConfidence:  0,
			maxConfidence:  0,
		},
		{
			name: "single wait time report is insufficient",
			reports: []queue.QueueReport{
				{
					FromTerminalID:      fromID,
					ToTerminalID:        toID,
					UserID:              &u1,
					ReportedWaitMinutes: ptrInt(10),
					ReportedAt:          now.Add(-2 * time.Minute),
				},
			},
			expectedStatus: queue.EstimateStatusInsufficient,
			expectedWait:   10,
			expectedCount:  1,
			minConfidence:  0.1,
			maxConfidence:  0.4,
		},
		{
			name: "three distinct recent agreeing reports reach supported",
			reports: []queue.QueueReport{
				{
					FromTerminalID:      fromID,
					ToTerminalID:        toID,
					UserID:              &u1,
					ReportedWaitMinutes: ptrInt(8),
					ReportedAt:          now.Add(-1 * time.Minute),
				},
				{
					FromTerminalID:      fromID,
					ToTerminalID:        toID,
					UserID:              &u2,
					ReportedWaitMinutes: ptrInt(10),
					ReportedAt:          now.Add(-2 * time.Minute),
				},
				{
					FromTerminalID:      fromID,
					ToTerminalID:        toID,
					UserID:              &u3,
					ReportedWaitMinutes: ptrInt(12),
					ReportedAt:          now.Add(-3 * time.Minute),
				},
			},
			expectedStatus: queue.EstimateStatusSupported,
			expectedWait:   10,
			expectedCount:  3,
			minConfidence:  0.6,
			maxConfidence:  1.0,
		},
		{
			name: "queue-length-only report summarizes queue length without altering wait estimate",
			reports: []queue.QueueReport{
				{
					FromTerminalID:      fromID,
					ToTerminalID:        toID,
					UserID:              &u1,
					ReportedWaitMinutes: ptrInt(14),
					ReportedAt:          now.Add(-3 * time.Minute),
				},
				{
					FromTerminalID:      fromID,
					ToTerminalID:        toID,
					UserID:              &u2,
					ReportedQueueLength: ptrInt(7),
					ReportedAt:          now.Add(-1 * time.Minute),
				},
			},
			expectedStatus: queue.EstimateStatusInsufficient,
			expectedWait:   14,
			expectedCount:  2,
			expectedAvgLen: ptrInt(7),
			minConfidence:  0.1,
			maxConfidence:  0.4,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			qr := new(MockQueueRepository)
			tr := new(MockTerminalRepository)

			// Create mock notifier for testing
			mockConnMgr := &queue.ConnectionManager{}
			mockNotifier := &queue.SimpleQueueNotifier{ConnMgr: mockConnMgr}
			mockUserRepo := &MockUserRepository{}
			service := queue.NewQueueService(qr, mockUserRepo, tr, mockNotifier)

			qr.On(
				"GetRecentReportsSince",
				mock.Anything,
				fromID,
				toID,
				mock.Anything,
			).Return(tt.reports, nil).Once()

			estimate, err := service.GetEstimate(context.Background(), fromID, toID)

			if tt.expectedError != nil {
				assert.ErrorIs(t, err, tt.expectedError)
				assert.Nil(t, estimate)
			} else {
				assert.NoError(t, err)
				if assert.NotNil(t, estimate) {
					assert.Equal(t, fromID, estimate.FromTerminalID)
					assert.Equal(t, toID, estimate.ToTerminalID)
					assert.Equal(t, tt.expectedStatus, estimate.Status)
					assert.Equal(t, tt.expectedWait, estimate.CurrentWaitTime)
					assert.GreaterOrEqual(t, estimate.ConfidenceScore, tt.minConfidence)
					assert.LessOrEqual(t, estimate.ConfidenceScore, tt.maxConfidence)
					assert.Equal(t, tt.expectedCount, estimate.ReportedCount)
					assert.Equal(t, tt.expectedAvgLen, estimate.AverageQueueLength)
				}
			}

			qr.AssertExpectations(t)
		})
	}
}
