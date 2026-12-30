package terminals

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type mockTerminalRepo struct {
	mock.Mock
}

func (m *mockTerminalRepo) Create(ctx context.Context, t Terminal) (uuid.UUID, error) {
	args := m.Called(ctx, t)
	return args.Get(0).(uuid.UUID), args.Error(1)
}

func (m *mockTerminalRepo) GetByID(ctx context.Context, id uuid.UUID) (*Terminal, error) {
	args := m.Called(ctx, id)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Terminal), args.Error(1)
}

func (m *mockTerminalRepo) GetByName(ctx context.Context, name string) (*Terminal, error) {
	args := m.Called(ctx, name)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).(*Terminal), args.Error(1)
}

func (m *mockTerminalRepo) List(ctx context.Context) ([]Terminal, error) {
	args := m.Called(ctx)
	return args.Get(0).([]Terminal), args.Error(1)
}

func (m *mockTerminalRepo) Update(ctx context.Context, t Terminal) error {
	return m.Called(ctx, t).Error(0)
}

func (m *mockTerminalRepo) Delete(ctx context.Context, id uuid.UUID) error {
	return m.Called(ctx, id).Error(0)
}

func (m *mockTerminalRepo) FindNearby(ctx context.Context, lat, lon, radiusMeters float64) ([]Terminal, error) {
	args := m.Called(ctx, lat, lon, radiusMeters)
	if args.Get(0) == nil {
		return nil, args.Error(1)
	}
	return args.Get(0).([]Terminal), args.Error(1)
}

func (m *mockTerminalRepo) GetRouteEdges(ctx context.Context) ([]RouteEdge, error) {
	args := m.Called(ctx)
	return args.Get(0).([]RouteEdge), args.Error(1)
}

func (m *mockTerminalRepo) EdgeExists(ctx context.Context, fromID, toID uuid.UUID) (bool, error) {
	args := m.Called(ctx, fromID, toID)
	return args.Bool(0), args.Error(1)
}

func TestTerminalService_FindTerminalsNear_ValidationAndDelegation(t *testing.T) {
	ctx := context.Background()

	t.Run("rejects non-positive radius", func(t *testing.T) {
		svc := NewTerminalService(&mockTerminalRepo{})
		_, err := svc.FindTerminalsNear(ctx, 9.03, 38.74, 0)
		assert.ErrorIs(t, err, ErrInvalidRadius)
	})

	t.Run("rejects invalid coordinates", func(t *testing.T) {
		svc := NewTerminalService(&mockTerminalRepo{})
		_, err := svc.FindTerminalsNear(ctx, 91, 38.74, 2000)
		assert.ErrorIs(t, err, ErrInvalidCoordinates)

		_, err = svc.FindTerminalsNear(ctx, 9.03, -181, 2000)
		assert.ErrorIs(t, err, ErrInvalidCoordinates)
	})

	t.Run("returns nearby terminals from repository", func(t *testing.T) {
		repo := &mockTerminalRepo{}
		expected := []Terminal{
			{ID: uuid.New(), Name: "Megenagna", Location: "POINT(38.7878 9.0375)"},
		}
		repo.On("FindNearby", ctx, 9.03, 38.74, 2000.0).Return(expected, nil)

		svc := NewTerminalService(repo)
		got, err := svc.FindTerminalsNear(ctx, 9.03, 38.74, 2000)
		require.NoError(t, err)
		assert.Equal(t, expected, got)
		repo.AssertExpectations(t)
	})
}

func TestTerminalHandler_FindTerminalsNearHandler(t *testing.T) {
	t.Run("missing parameters returns 400", func(t *testing.T) {
		handler := NewTerminalHandler(NewTerminalService(&mockTerminalRepo{}), nil)
		req := httptest.NewRequest(http.MethodGet, "/terminals/near?lat=9.03", nil)
		rec := httptest.NewRecorder()

		handler.FindTerminalsNearHandler(rec, req)
		assert.Equal(t, http.StatusBadRequest, rec.Code)
	})

	t.Run("invalid numeric parameter returns 400", func(t *testing.T) {
		handler := NewTerminalHandler(NewTerminalService(&mockTerminalRepo{}), nil)
		req := httptest.NewRequest(http.MethodGet, "/terminals/near?lat=abc&lon=38.74&radius=2000", nil)
		rec := httptest.NewRecorder()

		handler.FindTerminalsNearHandler(rec, req)
		assert.Equal(t, http.StatusBadRequest, rec.Code)
	})

	t.Run("invalid coordinates returns 400", func(t *testing.T) {
		handler := NewTerminalHandler(NewTerminalService(&mockTerminalRepo{}), nil)
		req := httptest.NewRequest(http.MethodGet, "/terminals/near?lat=95&lon=38.74&radius=2000", nil)
		rec := httptest.NewRecorder()

		handler.FindTerminalsNearHandler(rec, req)
		assert.Equal(t, http.StatusBadRequest, rec.Code)
	})

	t.Run("valid request returns terminals JSON", func(t *testing.T) {
		repo := &mockTerminalRepo{}
		termID := uuid.New()
		now := time.Now().UTC()
		repo.On("FindNearby", mock.Anything, 9.03, 38.74, 2000.0).Return([]Terminal{
			{
				ID:        termID,
				Name:      "Megenagna",
				Location:  "POINT(38.7878 9.0375)",
				CreatedAt: now,
				UpdatedAt: now,
			},
		}, nil)

		handler := NewTerminalHandler(NewTerminalService(repo), nil)
		req := httptest.NewRequest(http.MethodGet, "/terminals/near?lat=9.03&lon=38.74&radius=2000", nil)
		rec := httptest.NewRecorder()

		handler.FindTerminalsNearHandler(rec, req)
		require.Equal(t, http.StatusOK, rec.Code)

		var resp []Terminal
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &resp))
		require.Len(t, resp, 1)
		assert.Equal(t, termID, resp[0].ID)
		assert.Equal(t, "Megenagna", resp[0].Name)
		assert.Equal(t, "POINT(38.7878 9.0375)", resp[0].Location)
	})
}

func makeSeedLikeNetwork() (
	megenagna, garment, bole, mexico, saris uuid.UUID,
	terminalsByID map[uuid.UUID]*Terminal,
	edges []RouteEdge,
) {
	megenagna = uuid.MustParse("222d9384-7d1f-4d21-b76d-02fe4efa8e1e")
	garment = uuid.MustParse("24c593fe-6b72-4262-a211-60d063eed3a6")
	bole = uuid.MustParse("cf074f4b-b281-4524-bf1b-de0cf8286893")
	mexico = uuid.MustParse("95612b2f-2ea7-4144-8733-15ff2a153eb8")
	saris = uuid.MustParse("dde83ff9-f6e2-43a0-9f42-1cb80c4e776c")

	terminalsByID = map[uuid.UUID]*Terminal{
		megenagna: {ID: megenagna, Name: "Megenagna"},
		garment:   {ID: garment, Name: "Garment"},
		bole:      {ID: bole, Name: "Bole"},
		mexico:    {ID: mexico, Name: "Mexico"},
		saris:     {ID: saris, Name: "Saris Abo"},
	}

	edges = []RouteEdge{
		{FromTerminalID: megenagna, ToTerminalID: garment, TravelTimeMinutes: 15},
		{FromTerminalID: megenagna, ToTerminalID: bole, TravelTimeMinutes: 10},
		{FromTerminalID: bole, ToTerminalID: garment, TravelTimeMinutes: 12},
		{FromTerminalID: megenagna, ToTerminalID: saris, TravelTimeMinutes: 14},
		{FromTerminalID: saris, ToTerminalID: garment, TravelTimeMinutes: 16},
		{FromTerminalID: megenagna, ToTerminalID: mexico, TravelTimeMinutes: 20},
		{FromTerminalID: mexico, ToTerminalID: garment, TravelTimeMinutes: 18},
	}
	return
}

func setupRoutingRepo(terminalsByID map[uuid.UUID]*Terminal, edges []RouteEdge) *mockTerminalRepo {
	repo := &mockTerminalRepo{}
	repo.On("GetRouteEdges", mock.Anything).Return(edges, nil)
	for id, term := range terminalsByID {
		tCopy := term
		repo.On("GetByID", mock.Anything, id).Return(tCopy, nil)
	}
	repo.On("GetByID", mock.Anything, mock.Anything).Return(nil, ErrTerminalNotFound)
	return repo
}

func TestFindAlternativeRoutes_DirectRouteDiscoversAllAlternativesUpToMaxRoutes(t *testing.T) {
	ctx := context.Background()
	meg, gar, _, _, _, terms, edges := makeSeedLikeNetwork()
	repo := setupRoutingRepo(terms, edges)
	svc := NewTerminalService(repo)

	// maxRoutes = 3 must discover direct (15m) + via Bole (22m) + via Saris Abo (30m),
	// even though shortest path has only 1 edge.
	routes, err := svc.FindAlternativeRoutes(ctx, meg, gar, 3, nil)
	require.NoError(t, err)
	require.Len(t, routes, 3)

	assert.Equal(t, 15, routes[0].TotalTimeMinutes)
	assert.Equal(t, 1, routes[0].HopCount)

	assert.Equal(t, 22, routes[1].TotalTimeMinutes)
	assert.Equal(t, 2, routes[1].HopCount)

	assert.Equal(t, 30, routes[2].TotalTimeMinutes)
	assert.Equal(t, 2, routes[2].HopCount)

	// Respects maxRoutes = 4 (all 4 unique paths, no duplicates)
	allFour, err := svc.FindAlternativeRoutes(ctx, meg, gar, 4, nil)
	require.NoError(t, err)
	require.Len(t, allFour, 4)
	assert.Equal(t, 38, allFour[3].TotalTimeMinutes)

	seenIDs := make(map[string]bool)
	for _, r := range allFour {
		assert.False(t, seenIDs[r.RouteID], "duplicate route %s", r.RouteID)
		seenIDs[r.RouteID] = true
	}

	// Respects maxRoutes = 2
	twoOnly, err := svc.FindAlternativeRoutes(ctx, meg, gar, 2, nil)
	require.NoError(t, err)
	require.Len(t, twoOnly, 2)
}

func TestFindAlternativeRoutes_MultipleMultiHopAlternatives(t *testing.T) {
	ctx := context.Background()
	a := uuid.New()
	b := uuid.New()
	c := uuid.New()
	d := uuid.New()
	e := uuid.New()

	terms := map[uuid.UUID]*Terminal{
		a: {ID: a, Name: "A"},
		b: {ID: b, Name: "B"},
		c: {ID: c, Name: "C"},
		d: {ID: d, Name: "D"},
		e: {ID: e, Name: "E"},
	}
	// No direct edge A->E; 3 multi-hop paths:
	// A->B->E (10+10=20), A->B->C->E (10+5+8=23), A->D->E (12+15=27)
	edges := []RouteEdge{
		{FromTerminalID: a, ToTerminalID: b, TravelTimeMinutes: 10},
		{FromTerminalID: b, ToTerminalID: e, TravelTimeMinutes: 10},
		{FromTerminalID: b, ToTerminalID: c, TravelTimeMinutes: 5},
		{FromTerminalID: c, ToTerminalID: e, TravelTimeMinutes: 8},
		{FromTerminalID: a, ToTerminalID: d, TravelTimeMinutes: 12},
		{FromTerminalID: d, ToTerminalID: e, TravelTimeMinutes: 15},
	}

	svc := NewTerminalService(setupRoutingRepo(terms, edges))
	routes, err := svc.FindAlternativeRoutes(ctx, a, e, 3, nil)
	require.NoError(t, err)
	require.Len(t, routes, 3)

	assert.Equal(t, 20, routes[0].TotalTravelTimeMinutes)
	assert.Equal(t, 2, routes[0].HopCount)
	assert.Equal(t, 23, routes[1].TotalTravelTimeMinutes)
	assert.Equal(t, 3, routes[1].HopCount)
	assert.Equal(t, 27, routes[2].TotalTravelTimeMinutes)
	assert.Equal(t, 2, routes[2].HopCount)
}

func TestFindAlternativeRoutes_ReverseAndUnidirectionalRoutes(t *testing.T) {
	ctx := context.Background()
	meg, gar, bole, _, _, terms, unidirEdges := makeSeedLikeNetwork()

	// Unidirectional seed-like graph has no reverse route Garment -> Megenagna
	unidirSvc := NewTerminalService(setupRoutingRepo(terms, unidirEdges))
	_, err := unidirSvc.FindAlternativeRoutes(ctx, gar, meg, 3, nil)
	assert.ErrorIs(t, err, ErrNoRouteFound)

	// Bidirectional edges enable reverse routes and alternatives
	bidirEdges := append([]RouteEdge{}, unidirEdges...)
	for _, e := range unidirEdges {
		bidirEdges = append(bidirEdges, RouteEdge{
			FromTerminalID:    e.ToTerminalID,
			ToTerminalID:      e.FromTerminalID,
			TravelTimeMinutes: e.TravelTimeMinutes + 1,
		})
	}

	bidirSvc := NewTerminalService(setupRoutingRepo(terms, bidirEdges))
	revRoutes, err := bidirSvc.FindAlternativeRoutes(ctx, gar, meg, 3, nil)
	require.NoError(t, err)
	require.Len(t, revRoutes, 3)
	assert.Equal(t, 16, revRoutes[0].TotalTravelTimeMinutes)
	assert.Equal(t, gar, revRoutes[0].Segments[0].FromTerminalID)
	assert.Equal(t, meg, revRoutes[0].Segments[0].ToTerminalID)

	// Cross-hub reverse via Megenagna: Bole -> Megenagna -> Garment or Bole -> Garment
	crossRoutes, err := bidirSvc.FindAlternativeRoutes(ctx, bole, meg, 3, nil)
	require.NoError(t, err)
	require.GreaterOrEqual(t, len(crossRoutes), 2)
}

func TestFindAlternativeRoutes_DisconnectedTerminalsAndSameTerminal(t *testing.T) {
	ctx := context.Background()
	a := uuid.New()
	b := uuid.New()
	c := uuid.New()
	d := uuid.New()

	terms := map[uuid.UUID]*Terminal{
		a: {ID: a, Name: "A"},
		b: {ID: b, Name: "B"},
		c: {ID: c, Name: "C"},
		d: {ID: d, Name: "D"},
	}
	edges := []RouteEdge{
		{FromTerminalID: a, ToTerminalID: b, TravelTimeMinutes: 10},
		{FromTerminalID: c, ToTerminalID: d, TravelTimeMinutes: 10},
	}

	svc := NewTerminalService(setupRoutingRepo(terms, edges))

	_, err := svc.FindAlternativeRoutes(ctx, a, a, 3, nil)
	assert.ErrorIs(t, err, ErrSameTerminals)

	_, err = svc.FindAlternativeRoutes(ctx, a, c, 3, nil)
	assert.ErrorIs(t, err, ErrNoRouteFound)
}

func TestFindAlternativeRoutes_HandlesCyclesAndWaitEnrichment(t *testing.T) {
	ctx := context.Background()
	a := uuid.New()
	b := uuid.New()
	c := uuid.New()

	terms := map[uuid.UUID]*Terminal{
		a: {ID: a, Name: "A"},
		b: {ID: b, Name: "B"},
		c: {ID: c, Name: "C"},
	}
	// Graph with 2-cycles, 3-cycle, and a self-loop
	edges := []RouteEdge{
		{FromTerminalID: a, ToTerminalID: a, TravelTimeMinutes: 1},
		{FromTerminalID: a, ToTerminalID: b, TravelTimeMinutes: 5},
		{FromTerminalID: b, ToTerminalID: a, TravelTimeMinutes: 5},
		{FromTerminalID: b, ToTerminalID: c, TravelTimeMinutes: 5},
		{FromTerminalID: c, ToTerminalID: b, TravelTimeMinutes: 5},
		{FromTerminalID: c, ToTerminalID: a, TravelTimeMinutes: 5},
		{FromTerminalID: a, ToTerminalID: c, TravelTimeMinutes: 12},
	}

	// Queue enrichment makes the 12m direct edge (with 1m wait = 13m) beat A->B->C (10m + 8m wait = 18m)
	estimateFn := func(fromID, toID uuid.UUID) (int, float32, error) {
		if fromID == a && toID == b {
			return 8, 0.9, nil
		}
		if fromID == a && toID == c {
			return 1, 0.7, nil
		}
		return 0, 0, errors.New("no recent data")
	}

	svc := NewTerminalService(setupRoutingRepo(terms, edges))
	routes, err := svc.FindAlternativeRoutes(ctx, a, c, 3, estimateFn)
	require.NoError(t, err)
	// Only 2 simple loopless paths exist from A to C (A->C and A->B->C)
	require.Len(t, routes, 2)

	// Re-ranked by TotalTimeMinutes (travel + wait): 13m direct beats 18m 2-hop
	assert.Equal(t, 13, routes[0].TotalTimeMinutes)
	assert.Equal(t, 12, routes[0].TotalTravelTimeMinutes)
	assert.Equal(t, 1, routes[0].TotalEstimatedWaitMinutes)
	assert.Equal(t, float32(0.7), routes[0].Segments[0].QueueConfidence)

	assert.Equal(t, 18, routes[1].TotalTimeMinutes)
	assert.Equal(t, 10, routes[1].TotalTravelTimeMinutes)
	assert.Equal(t, 8, routes[1].TotalEstimatedWaitMinutes)

	// Verify no route visits any terminal more than once (loopless)
	for _, r := range routes {
		visited := map[uuid.UUID]bool{r.Segments[0].FromTerminalID: true}
		for _, seg := range r.Segments {
			assert.False(t, visited[seg.ToTerminalID], "cycle detected in route %s", r.RouteID)
			visited[seg.ToTerminalID] = true
		}
	}
}

func TestFindAlternativeRoutes_ExpandsCandidatePoolToMaxRoutesTimesTwoAndReranks(t *testing.T) {
	ctx := context.Background()
	origin := uuid.New()
	dest := uuid.New()
	h1, h2, h3, h4 := uuid.New(), uuid.New(), uuid.New(), uuid.New()

	terms := map[uuid.UUID]*Terminal{
		origin: {ID: origin, Name: "Origin"},
		dest:   {ID: dest, Name: "Dest"},
		h1:     {ID: h1, Name: "H1"},
		h2:     {ID: h2, Name: "H2"},
		h3:     {ID: h3, Name: "H3"},
		h4:     {ID: h4, Name: "H4"},
	}

	// 4 static paths:
	// P1: Origin->H1->Dest = 10m static
	// P2: Origin->H2->Dest = 12m static
	// P3: Origin->H3->Dest = 14m static
	// P4: Origin->H4->Dest = 16m static (4th statically, outside naive k=3 cutoff!)
	edges := []RouteEdge{
		{FromTerminalID: origin, ToTerminalID: h1, TravelTimeMinutes: 5},
		{FromTerminalID: h1, ToTerminalID: dest, TravelTimeMinutes: 5},
		{FromTerminalID: origin, ToTerminalID: h2, TravelTimeMinutes: 6},
		{FromTerminalID: h2, ToTerminalID: dest, TravelTimeMinutes: 6},
		{FromTerminalID: origin, ToTerminalID: h3, TravelTimeMinutes: 7},
		{FromTerminalID: h3, ToTerminalID: dest, TravelTimeMinutes: 7},
		{FromTerminalID: origin, ToTerminalID: h4, TravelTimeMinutes: 8},
		{FromTerminalID: h4, ToTerminalID: dest, TravelTimeMinutes: 8},
	}

	// Heavy supported queues on Origin->H1 (+20m -> 30m total) and Origin->H2 (+20m -> 32m total).
	// Uncongested P4 (16m total) must be discovered via candidateLimit=maxRoutes*2=6 and win #2 after P3 (14m)!
	estimateFn := func(fromID, toID uuid.UUID) (int, float32, error) {
		if fromID == origin && (toID == h1 || toID == h2) {
			return 20, 0.85, nil
		}
		return 0, 0, errors.New("no supported queue estimate")
	}

	svc := NewTerminalService(setupRoutingRepo(terms, edges))
	routes, err := svc.FindAlternativeRoutes(ctx, origin, dest, 3, estimateFn)
	require.NoError(t, err)
	require.Len(t, routes, 3)

	// Top 3 after total-time re-ranking: P3 (14m), P4 (16m), P1 (30m)
	assert.Equal(t, 14, routes[0].TotalTimeMinutes)
	assert.Equal(t, h3, routes[0].Segments[0].ToTerminalID)
	assert.Equal(t, 16, routes[1].TotalTimeMinutes)
	assert.Equal(t, h4, routes[1].Segments[0].ToTerminalID)
	assert.Equal(t, 30, routes[2].TotalTimeMinutes)
	assert.Equal(t, h1, routes[2].Segments[0].ToTerminalID)
}

// TestTerminalService_RepositorySentinelErrorsSurfaceAsSentinels pins the
// contract the duplicate-sentinel bug broke: the Postgres repository must
// return the terminals package's own sentinel errors (wrapping them exactly
// as the repository code does), and the service must surface them via
// errors.Is so the HTTP layer can map them to 404/409. Before the fix the
// repository defined its own identical-message copies, the service's
// errors.Is checks never matched, and real 404/409s became 500s; the mocks
// hid it because they returned the service's vars. Each case below feeds
// the mock exactly what the real repository returns for that failure.
func TestTerminalService_RepositorySentinelErrorsSurfaceAsSentinels(t *testing.T) {
	ctx := context.Background()

	t.Run("GetTerminal maps a bare repo not-found to ErrTerminalNotFound", func(t *testing.T) {
		repo := &mockTerminalRepo{}
		id := uuid.New()
		// Exactly what postgresTerminalRepository.GetByID returns on sql.ErrNoRows.
		repo.On("GetByID", ctx, id).Return(nil, ErrTerminalNotFound)
		svc := NewTerminalService(repo)

		_, err := svc.GetTerminal(ctx, id)
		require.Error(t, err)
		assert.ErrorIs(t, err, ErrTerminalNotFound)
		repo.AssertExpectations(t)
	})

	t.Run("GetTerminalByName maps a bare repo not-found to ErrTerminalNotFound", func(t *testing.T) {
		repo := &mockTerminalRepo{}
		// Exactly what postgresTerminalRepository.GetByName returns on sql.ErrNoRows.
		repo.On("GetByName", ctx, "Bole").Return(nil, ErrTerminalNotFound)
		svc := NewTerminalService(repo)

		_, err := svc.GetTerminalByName(ctx, "Bole")
		require.Error(t, err)
		assert.ErrorIs(t, err, ErrTerminalNotFound)
		repo.AssertExpectations(t)
	})

	t.Run("CreateTerminal maps a wrapped repo duplicate-name error to ErrDuplicateTerminalName", func(t *testing.T) {
		repo := &mockTerminalRepo{}
		terminal := Terminal{Name: "Bole", Location: "POINT(38.8000 8.9667)"}
		// Exactly what postgresTerminalRepository.Create returns on a 23505 unique violation.
		repo.On("Create", ctx, terminal).Return(uuid.New(), fmt.Errorf("%w: %s", ErrDuplicateTerminalName, terminal.Name))
		svc := NewTerminalService(repo)

		_, err := svc.CreateTerminal(ctx, terminal)
		require.Error(t, err)
		assert.ErrorIs(t, err, ErrDuplicateTerminalName)
		repo.AssertExpectations(t)
	})

	t.Run("UpdateTerminal maps wrapped duplicate-name and bare not-found errors", func(t *testing.T) {
		terminal := Terminal{ID: uuid.New(), Name: "Bole", Location: "POINT(38.8000 8.9667)"}

		repo := &mockTerminalRepo{}
		// Exactly what postgresTerminalRepository.Update returns on a 23505 unique violation.
		repo.On("Update", ctx, terminal).Return(fmt.Errorf("%w: %s", ErrDuplicateTerminalName, terminal.Name)).Once()
		svc := NewTerminalService(repo)

		err := svc.UpdateTerminal(ctx, terminal)
		require.Error(t, err)
		assert.ErrorIs(t, err, ErrDuplicateTerminalName)
		repo.AssertExpectations(t)

		repo2 := &mockTerminalRepo{}
		// Exactly what postgresTerminalRepository.Update returns when no row is affected.
		repo2.On("Update", ctx, terminal).Return(ErrTerminalNotFound).Once()
		svc2 := NewTerminalService(repo2)

		err = svc2.UpdateTerminal(ctx, terminal)
		require.Error(t, err)
		assert.ErrorIs(t, err, ErrTerminalNotFound)
		repo2.AssertExpectations(t)
	})

	t.Run("DeleteTerminal maps a bare repo not-found to ErrTerminalNotFound", func(t *testing.T) {
		repo := &mockTerminalRepo{}
		id := uuid.New()
		// Exactly what postgresTerminalRepository.Delete returns when no row is affected.
		repo.On("Delete", ctx, id).Return(ErrTerminalNotFound)
		svc := NewTerminalService(repo)

		err := svc.DeleteTerminal(ctx, id)
		require.Error(t, err)
		assert.ErrorIs(t, err, ErrTerminalNotFound)
		repo.AssertExpectations(t)
	})

	t.Run("FindAlternativeRoutes maps a wrapped origin not-found to ErrTerminalNotFound", func(t *testing.T) {
		meg, _, _, _, _, _, edges := makeSeedLikeNetwork()
		origin := uuid.New() // unknown to the repository
		repo := &mockTerminalRepo{}
		repo.On("GetRouteEdges", mock.Anything).Return(edges, nil)
		// A repo GetByID failure wrapped with context, as a caller would see it.
		repo.On("GetByID", mock.Anything, origin).Return(nil, fmt.Errorf("failed to get terminal: %w", ErrTerminalNotFound))
		svc := NewTerminalService(repo)

		_, err := svc.FindAlternativeRoutes(ctx, origin, meg, 3, nil)
		require.Error(t, err)
		assert.ErrorIs(t, err, ErrTerminalNotFound)
		repo.AssertExpectations(t)
	})
}

// Task 6: road geometry + distance on edges must flow through to segments
// untouched (ranking still uses travel_time_minutes only), and segments for
// unseeded edges must carry nil geometry/distance so JSON omits them.
func TestFindAlternativeRoutes_SegmentsCarryEdgeGeometryAndDistance(t *testing.T) {
	ctx := context.Background()
	a := uuid.New()
	b := uuid.New()
	c := uuid.New()

	geometry := [][]float64{{38.8012, 9.0205}, {38.7800, 9.0150}, {38.7453, 9.0101}}
	distance := 19478
	edges := []RouteEdge{
		{FromTerminalID: a, ToTerminalID: b, TravelTimeMinutes: 10, Geometry: geometry, DistanceMeters: &distance},
		{FromTerminalID: b, ToTerminalID: c, TravelTimeMinutes: 12}, // not seeded yet
		{FromTerminalID: a, ToTerminalID: c, TravelTimeMinutes: 30},
	}
	terms := map[uuid.UUID]*Terminal{
		a: {ID: a, Name: "A"},
		b: {ID: b, Name: "B"},
		c: {ID: c, Name: "C"},
	}
	svc := NewTerminalService(setupRoutingRepo(terms, edges))

	routes, err := svc.FindAlternativeRoutes(ctx, a, c, 3, nil)
	require.NoError(t, err)
	require.NotEmpty(t, routes)

	// Best route is a -> b -> c (22m); its first segment carries the seeded
	// geometry/distance, the second omits both.
	require.Len(t, routes[0].Segments, 2)
	assert.Equal(t, geometry, routes[0].Segments[0].Geometry)
	require.NotNil(t, routes[0].Segments[0].DistanceMeters)
	assert.Equal(t, distance, *routes[0].Segments[0].DistanceMeters)
	assert.Nil(t, routes[0].Segments[1].Geometry)
	assert.Nil(t, routes[0].Segments[1].DistanceMeters)

	// JSON shape: geometry/distance_meters present only when seeded.
	seededJSON, err := json.Marshal(routes[0].Segments[0])
	require.NoError(t, err)
	assert.Contains(t, string(seededJSON), `"geometry":[[38.8012,9.0205]`)
	assert.Contains(t, string(seededJSON), `"distance_meters":19478`)

	unseededJSON, err := json.Marshal(routes[0].Segments[1])
	require.NoError(t, err)
	assert.NotContains(t, string(unseededJSON), "geometry")
	assert.NotContains(t, string(unseededJSON), "distance_meters")
}
