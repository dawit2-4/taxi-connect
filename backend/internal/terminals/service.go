package terminals

import (
	"context"
	"errors"
	"fmt"
	"sort"

	"github.com/google/uuid"
)

// TerminalService provides business logic for terminal operations
type TerminalService struct {
	repo TerminalRepository
}

// NewTerminalService creates a new TerminalService with the given repository
func NewTerminalService(repo TerminalRepository) *TerminalService {
	return &TerminalService{repo: repo}
}

// Custom error types for the service layer
var (
	ErrTerminalNotFound      = errors.New("terminal not found")
	ErrDuplicateTerminalName = errors.New("terminal with this name already exists")
	ErrInvalidLocation       = errors.New("invalid location format")
	ErrUnexpectedNoRows      = errors.New("unexpected no rows returned")
	ErrEmptyName             = errors.New("terminal has no name")
	ErrNameTooLong           = errors.New("name cannot exceed 100 characters")
	ErrInvalidRadius         = errors.New("radius must be positive")
	ErrInvalidCoordinates    = errors.New("invalid coordinates: latitude must be [-90,90], longitude [-180,180]")
	ErrSameTerminals         = errors.New("origin and destination terminals cannot be the same")
)

// CreateTerminal validates input and creates a new terminal
func (s *TerminalService) CreateTerminal(ctx context.Context, terminal Terminal) (uuid.UUID, error) {
	// Business logic: Validate terminal name
	if terminal.Name == "" {
		return uuid.Nil, ErrEmptyName
	}
	if len(terminal.Name) > 100 {
		return uuid.Nil, ErrNameTooLong
	}
	// Business logic: Could add more validation here (e.g., name format, reserved words)
	// Example: if strings.Contains(strings.ToUpper(terminal.Name), "TEST") {
	//     return uuid.Nil, errors.New("terminal names cannot contain 'TEST'")
	// }

	// Delegate to repository
	id, err := s.repo.Create(ctx, terminal)
	if err != nil {
		// Add context to repository errors
		switch {
		case errors.Is(err, ErrDuplicateTerminalName):
			return uuid.Nil, fmt.Errorf("failed to create terminal: %w", err)
		case errors.Is(err, ErrInvalidLocation):
			return uuid.Nil, fmt.Errorf("failed to create terminal: %w", err)
		default:
			return uuid.Nil, fmt.Errorf("failed to create terminal: %w", err)
		}
	}

	return id, nil
}

// GetTerminal retrieves a terminal by its ID
func (s *TerminalService) GetTerminal(ctx context.Context, id uuid.UUID) (*Terminal, error) {
	terminal, err := s.repo.GetByID(ctx, id)
	if err != nil {
		// Preserve specific errors like NotFound for HTTP layer to handle
		switch {
		case errors.Is(err, ErrTerminalNotFound):
			return nil, ErrTerminalNotFound
		default:
			return nil, fmt.Errorf("failed to get terminal: %w", err)
		}
	}

	return terminal, nil
}

// GetTerminalByName retrieves a terminal by its name
func (s *TerminalService) GetTerminalByName(ctx context.Context, name string) (*Terminal, error) {
	if name == "" {
		return nil, errors.New("terminal name cannot be empty")
	}

	terminal, err := s.repo.GetByName(ctx, name)
	if err != nil {
		switch {
		case errors.Is(err, ErrTerminalNotFound):
			return nil, ErrTerminalNotFound
		default:
			return nil, fmt.Errorf("failed to get terminal by name: %w", err)
		}
	}

	return terminal, nil
}

// ListTerminals returns all terminals
func (s *TerminalService) ListTerminals(ctx context.Context) ([]Terminal, error) {
	terminals, err := s.repo.List(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to list terminals: %w", err)
	}
	return terminals, nil
}

// UpdateTerminal validates input and updates an existing terminal
func (s *TerminalService) UpdateTerminal(ctx context.Context, terminal Terminal) error {
	// Business logic: Validate terminal
	if terminal.Name == "" {
		return ErrEmptyName
	}
	if len(terminal.Name) > 100 {
		return ErrNameTooLong
	}

	// Delegate to repository
	err := s.repo.Update(ctx, terminal)
	if err != nil {
		switch {
		case errors.Is(err, ErrTerminalNotFound):
			return ErrTerminalNotFound
		case errors.Is(err, ErrDuplicateTerminalName):
			return fmt.Errorf("failed to update terminal: %w", err)
		default:
			return fmt.Errorf("failed to update terminal: %w", err)
		}
	}

	return nil
}

// DeleteTerminal removes a terminal by ID
func (s *TerminalService) DeleteTerminal(ctx context.Context, id uuid.UUID) error {
	err := s.repo.Delete(ctx, id)
	if err != nil {
		switch {
		case errors.Is(err, ErrTerminalNotFound):
			return ErrTerminalNotFound
		default:
			return fmt.Errorf("failed to delete terminal: %w", err)
		}
	}
	return nil
}

// FindTerminalsNear returns terminals within a specified distance (meters) of a point
func (s *TerminalService) FindTerminalsNear(ctx context.Context, latitude, longitude, radiusMeters float64) ([]Terminal, error) {
	// Business logic: Validate inputs (could also be done in repository)
	if radiusMeters <= 0 {
		return nil, ErrInvalidRadius
	}
	if latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 {
		return nil, ErrInvalidCoordinates
	}

	// Delegate to repository
	terminals, err := s.repo.FindNearby(ctx, latitude, longitude, radiusMeters)
	if err != nil {
		return nil, fmt.Errorf("failed to find nearby terminals: %w", err)
	}
	return terminals, nil
}

// QueueEstimateFunc is a callback for retrieving queue wait-time estimates
// for a terminal pair. Defined here to avoid an import cycle with the queue
// package; it is wired up in main.go using the queue service's GetEstimate.
type QueueEstimateFunc func(fromID, toID uuid.UUID) (waitMinutes int, confidence float32, err error)

// ErrNoRouteFound is returned when no path exists between two terminals.
var ErrNoRouteFound = errors.New("no route found between terminals")

// findShortestPath runs Dijkstra over the adjacency list and returns the
// shortest loopless path (by total travel time) from fromID to toID, avoiding
// any nodes in blockedNodes and edges in blockedEdges, or nil if none exists.
func findShortestPath(
	edges []RouteEdge,
	fromID, toID uuid.UUID,
	blockedNodes map[uuid.UUID]bool,
	blockedEdges map[string]bool,
) []RouteEdge {
	if fromID == toID || blockedNodes[fromID] || blockedNodes[toID] {
		return nil
	}

	// Build adjacency list: from_terminal_id -> list of outgoing edges
	adj := make(map[uuid.UUID][]RouteEdge)
	dist := make(map[uuid.UUID]int)
	for _, e := range edges {
		if e.FromTerminalID == e.ToTerminalID || e.TravelTimeMinutes < 0 {
			continue
		}
		if blockedNodes[e.FromTerminalID] || blockedNodes[e.ToTerminalID] {
			continue
		}
		if blockedEdges[edgeKey(e)] {
			continue
		}
		adj[e.FromTerminalID] = append(adj[e.FromTerminalID], e)
		dist[e.FromTerminalID] = -1
		dist[e.ToTerminalID] = -1
	}

	prev := make(map[uuid.UUID]RouteEdge)
	visited := make(map[uuid.UUID]bool)
	dist[fromID] = 0

	for {
		// Pick unvisited node with smallest distance (deterministic tie-break by UUID)
		var u uuid.UUID
		best := -1
		found := false
		for node, d := range dist {
			if !visited[node] && d >= 0 && (!found || d < best || (d == best && node.String() < u.String())) {
				best = d
				u = node
				found = true
			}
		}
		if !found || u == toID {
			break
		}
		visited[u] = true

		for _, e := range adj[u] {
			if visited[e.ToTerminalID] {
				continue
			}
			nd := dist[u] + e.TravelTimeMinutes
			curDist := dist[e.ToTerminalID]
			if curDist == -1 || nd < curDist || (nd == curDist && e.FromTerminalID.String() < prev[e.ToTerminalID].FromTerminalID.String()) {
				dist[e.ToTerminalID] = nd
				prev[e.ToTerminalID] = e
			}
		}
	}

	if dist[toID] == -1 {
		return nil
	}

	// Reconstruct path
	var path []RouteEdge
	for cur := toID; cur != fromID; {
		e, ok := prev[cur]
		if !ok {
			return nil
		}
		path = append(path, e)
		cur = e.FromTerminalID
	}
	// Reverse
	for i, j := 0, len(path)-1; i < j; i, j = i+1, j-1 {
		path[i], path[j] = path[j], path[i]
	}
	return path
}

// edgeKey returns a comparable key for a route edge.
func edgeKey(e RouteEdge) string {
	return e.FromTerminalID.String() + ":" + e.ToTerminalID.String()
}

// pathKey returns a comparable key for a path (sequence of edge keys).
func pathKey(path []RouteEdge) string {
	k := ""
	for _, e := range path {
		k += edgeKey(e) + ";"
	}
	return k
}

func sumTravelTime(path []RouteEdge) int {
	total := 0
	for _, e := range path {
		total += e.TravelTimeMinutes
	}
	return total
}

// FindAlternativeRoutes finds up to maxRoutes alternative loopless paths from
// fromID to toID using Yen's k-shortest paths algorithm, then enriches each
// segment with queue wait-time estimates and sorts by total journey time.
func (s *TerminalService) FindAlternativeRoutes(
	ctx context.Context,
	fromID, toID uuid.UUID,
	maxRoutes int,
	getQueueEstimate QueueEstimateFunc,
) ([]AlternativeRoute, error) {
	if fromID == toID {
		return nil, ErrSameTerminals
	}

	if maxRoutes <= 0 {
		maxRoutes = 3
	}

	edges, err := s.repo.GetRouteEdges(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to get route edges: %w", err)
	}

	if len(edges) == 0 {
		return nil, ErrNoRouteFound
	}

	// Validate that both terminals exist
	if _, err := s.repo.GetByID(ctx, fromID); err != nil {
		if errors.Is(err, ErrTerminalNotFound) {
			return nil, fmt.Errorf("origin terminal not found: %w", ErrTerminalNotFound)
		}
		return nil, fmt.Errorf("failed to validate origin terminal: %w", err)
	}
	if _, err := s.repo.GetByID(ctx, toID); err != nil {
		if errors.Is(err, ErrTerminalNotFound) {
			return nil, fmt.Errorf("destination terminal not found: %w", ErrTerminalNotFound)
		}
		return nil, fmt.Errorf("failed to validate destination terminal: %w", err)
	}

	// Find the shortest loopless path first
	shortest := findShortestPath(edges, fromID, toID, nil, nil)
	if shortest == nil {
		return nil, ErrNoRouteFound
	}

	// Yen's k-shortest loopless paths algorithm
	type candidate struct {
		path       []RouteEdge
		key        string
		travelTime int
	}
	seen := make(map[string]bool)
	shortestKey := pathKey(shortest)
	seen[shortestKey] = true

	accepted := []candidate{
		{path: shortest, key: shortestKey, travelTime: sumTravelTime(shortest)},
	}
	var pool []candidate

	candidateLimit := maxRoutes * 2

	for k := 1; k < candidateLimit; k++ {
		prevPath := accepted[k-1].path

		for i := 0; i < len(prevPath); i++ {
			spurNode := prevPath[i].FromTerminalID
			rootPath := prevPath[:i]
			rootKey := pathKey(rootPath)

			blockedEdges := make(map[string]bool)
			for _, a := range accepted {
				if len(a.path) > i && pathKey(a.path[:i]) == rootKey {
					blockedEdges[edgeKey(a.path[i])] = true
				}
			}

			blockedNodes := make(map[uuid.UUID]bool)
			for _, re := range rootPath {
				blockedNodes[re.FromTerminalID] = true
			}

			spurPath := findShortestPath(edges, spurNode, toID, blockedNodes, blockedEdges)
			if spurPath == nil {
				continue
			}

			totalPath := make([]RouteEdge, 0, len(rootPath)+len(spurPath))
			totalPath = append(totalPath, rootPath...)
			totalPath = append(totalPath, spurPath...)

			tk := pathKey(totalPath)
			if !seen[tk] {
				seen[tk] = true
				pool = append(pool, candidate{
					path:       totalPath,
					key:        tk,
					travelTime: sumTravelTime(totalPath),
				})
			}
		}

		if len(pool) == 0 {
			break
		}

		sort.Slice(pool, func(i, j int) bool {
			if pool[i].travelTime != pool[j].travelTime {
				return pool[i].travelTime < pool[j].travelTime
			}
			if len(pool[i].path) != len(pool[j].path) {
				return len(pool[i].path) < len(pool[j].path)
			}
			return pool[i].key < pool[j].key
		})

		accepted = append(accepted, pool[0])
		pool = pool[1:]
	}

	// Build AlternativeRoute for each accepted path, enrich with queue estimates
	type scoredRoute struct {
		route AlternativeRoute
		total int
	}
	scored := make([]scoredRoute, 0, len(accepted))

	for _, c := range accepted {
		segs := make([]RouteSegment, 0, len(c.path))
		totalTravel := 0
		totalWait := 0

		for _, e := range c.path {
			seg := RouteSegment{
				FromTerminalID:       e.FromTerminalID,
				ToTerminalID:         e.ToTerminalID,
				TravelTimeMinutes:    e.TravelTimeMinutes,
				EstimatedWaitMinutes: 0,
				QueueConfidence:      0,
				Geometry:             e.Geometry,
				DistanceMeters:       e.DistanceMeters,
			}
			totalTravel += e.TravelTimeMinutes

			if getQueueEstimate != nil {
				wait, conf, err := getQueueEstimate(e.FromTerminalID, e.ToTerminalID)
				if err == nil {
					seg.EstimatedWaitMinutes = wait
					seg.QueueConfidence = conf
					totalWait += wait
				}
			}
			segs = append(segs, seg)
		}

		route := AlternativeRoute{
			RouteID:                   c.key,
			TotalTravelTimeMinutes:    totalTravel,
			TotalEstimatedWaitMinutes: totalWait,
			TotalTimeMinutes:          totalTravel + totalWait,
			Segments:                  segs,
			HopCount:                  len(segs),
		}
		scored = append(scored, scoredRoute{route: route, total: route.TotalTimeMinutes})
	}

	// Sort by total time (travel + wait) ascending with deterministic tie-breakers
	sort.Slice(scored, func(i, j int) bool {
		if scored[i].total != scored[j].total {
			return scored[i].total < scored[j].total
		}
		if scored[i].route.HopCount != scored[j].route.HopCount {
			return scored[i].route.HopCount < scored[j].route.HopCount
		}
		return scored[i].route.RouteID < scored[j].route.RouteID
	})

	if len(scored) > maxRoutes {
		scored = scored[:maxRoutes]
	}

	result := make([]AlternativeRoute, len(scored))
	for i, s := range scored {
		result[i] = s.route
	}
	return result, nil
}
