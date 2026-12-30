package terminals

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"testing"
	"time"

	terminaldomain "taxi-connect/backend/internal/terminals"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type recordedQuery struct {
	query string
	args  []driver.NamedValue
}

type stubConnector struct {
	recorded *[]recordedQuery
	rows     *stubRows
	// err, when set, is returned from QueryContext instead of rows.
	err error
}

func (c *stubConnector) Connect(context.Context) (driver.Conn, error) {
	return &stubConn{connector: c}, nil
}
func (c *stubConnector) Driver() driver.Driver { return nil }

type stubConn struct{ connector *stubConnector }

func (c *stubConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not implemented") }
func (c *stubConn) Close() error                        { return nil }
func (c *stubConn) Begin() (driver.Tx, error)           { return nil, errors.New("not implemented") }
func (c *stubConn) QueryContext(_ context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	*c.connector.recorded = append(*c.connector.recorded, recordedQuery{query: query, args: args})
	if c.connector.err != nil {
		return nil, c.connector.err
	}
	return c.connector.rows, nil
}

type stubRows struct {
	columns []string
	data    [][]driver.Value
	idx     int
}

func (r *stubRows) Columns() []string { return r.columns }
func (r *stubRows) Close() error      { return nil }
func (r *stubRows) Next(dest []driver.Value) error {
	if r.idx >= len(r.data) {
		return io.EOF
	}
	copy(dest, r.data[r.idx])
	r.idx++
	return nil
}

func TestPostgresTerminalRepository_FindNearby_UsesPostGISAndOrdersByDistance(t *testing.T) {
	termID := uuid.New()
	now := time.Now().UTC()
	var recorded []recordedQuery

	db := sql.OpenDB(&stubConnector{
		recorded: &recorded,
		rows: &stubRows{
			columns: []string{"id", "name", "location", "created_at", "updated_at"},
			data: [][]driver.Value{
				{termID.String(), "Megenagna", "POINT(38.7878 9.0375)", now, now},
			},
		},
	})
	defer db.Close()

	repo := NewPostgresTerminalRepository(db)
	got, err := repo.FindNearby(context.Background(), 9.03, 38.74, 2000)
	require.NoError(t, err)
	require.Len(t, got, 1)
	assert.Equal(t, "Megenagna", got[0].Name)
	require.Len(t, recorded, 1)
	assert.Contains(t, recorded[0].query, "ST_DWithin")
	assert.Contains(t, recorded[0].query, "ORDER BY ST_Distance")
	// PostGIS ST_MakePoint expects (longitude, latitude)
	assert.Equal(t, 38.74, recorded[0].args[0].Value)
	assert.Equal(t, 9.03, recorded[0].args[1].Value)
	assert.Equal(t, 2000.0, recorded[0].args[2].Value)
}

func TestPostgresTerminalRepository_EdgeExists(t *testing.T) {
	fromID := uuid.New()
	toID := uuid.New()
	var recorded []recordedQuery

	db := sql.OpenDB(&stubConnector{
		recorded: &recorded,
		rows: &stubRows{
			columns: []string{"exists"},
			data:    [][]driver.Value{{true}},
		},
	})
	defer db.Close()

	repo := NewPostgresTerminalRepository(db)
	exists, err := repo.EdgeExists(context.Background(), fromID, toID)
	require.NoError(t, err)
	assert.True(t, exists)
	require.Len(t, recorded, 1)
	assert.Contains(t, recorded[0].query, "FROM route_edges")
	assert.Equal(t, fromID.String(), recorded[0].args[0].Value)
	assert.Equal(t, toID.String(), recorded[0].args[1].Value)
}

// TestPostgresTerminalRepository_ErrorsAreTerminalsPackageSentinels is the
// regression test for the duplicate-sentinel bug: the repository used to
// define its own copies of the terminals package's sentinel errors, so
// errors.Is checks in the service layer never matched the errors the real
// Postgres repository returned and real 404/409s became 500s. These
// assertions fail against the old code (same message, different identity)
// and pass only when the repository returns the terminals package's
// sentinels. The stub driver stands in for Postgres: empty rows produce
// sql.ErrNoRows, and a *pgconn.PgError with code 23505 stands in for a
// unique-violation from the database.
func TestPostgresTerminalRepository_ErrorsAreTerminalsPackageSentinels(t *testing.T) {
	terminalColumns := []string{"id", "name", "location", "created_at", "updated_at"}

	t.Run("GetByID on a missing terminal returns the terminals sentinel", func(t *testing.T) {
		var recorded []recordedQuery
		db := sql.OpenDB(&stubConnector{
			recorded: &recorded,
			rows: &stubRows{
				columns: terminalColumns,
				data:    [][]driver.Value{},
			},
		})
		defer db.Close()

		repo := NewPostgresTerminalRepository(db)
		_, err := repo.GetByID(context.Background(), uuid.New())
		require.Error(t, err)
		assert.ErrorIs(t, err, terminaldomain.ErrTerminalNotFound)
	})

	t.Run("GetByName on a missing terminal returns the terminals sentinel", func(t *testing.T) {
		var recorded []recordedQuery
		db := sql.OpenDB(&stubConnector{
			recorded: &recorded,
			rows: &stubRows{
				columns: terminalColumns,
				data:    [][]driver.Value{},
			},
		})
		defer db.Close()

		repo := NewPostgresTerminalRepository(db)
		_, err := repo.GetByName(context.Background(), "Bole")
		require.Error(t, err)
		assert.ErrorIs(t, err, terminaldomain.ErrTerminalNotFound)
	})

	t.Run("Create with a duplicate name returns the terminals sentinel", func(t *testing.T) {
		var recorded []recordedQuery
		db := sql.OpenDB(&stubConnector{
			recorded: &recorded,
			err: &pgconn.PgError{
				Code:    "23505",
				Message: `duplicate key value violates unique constraint "terminals_name_key"`,
			},
		})
		defer db.Close()

		repo := NewPostgresTerminalRepository(db)
		_, err := repo.Create(context.Background(), terminaldomain.Terminal{
			Name:     "Bole",
			Location: "POINT(38.8000 8.9667)",
		})
		require.Error(t, err)
		assert.ErrorIs(t, err, terminaldomain.ErrDuplicateTerminalName)
	})

	t.Run("Create with an empty name returns the terminals sentinel", func(t *testing.T) {
		var recorded []recordedQuery
		db := sql.OpenDB(&stubConnector{recorded: &recorded})
		defer db.Close()

		repo := NewPostgresTerminalRepository(db)
		_, err := repo.Create(context.Background(), terminaldomain.Terminal{
			Name:     "",
			Location: "POINT(38.8000 8.9667)",
		})
		require.Error(t, err)
		assert.ErrorIs(t, err, terminaldomain.ErrEmptyName)
	})

	t.Run("FindNearby with a non-positive radius returns the terminals sentinel", func(t *testing.T) {
		var recorded []recordedQuery
		db := sql.OpenDB(&stubConnector{recorded: &recorded})
		defer db.Close()

		repo := NewPostgresTerminalRepository(db)
		_, err := repo.FindNearby(context.Background(), 9.03, 38.74, 0)
		require.Error(t, err)
		assert.ErrorIs(t, err, terminaldomain.ErrInvalidRadius)
	})
}

// Task 6: GetRouteEdges must parse ST_AsGeoJSON LineString output into
// [lng, lat] pairs, map NULL geometry/distance to nil (unseeded edge), and
// fail loudly on malformed geometry instead of silently dropping it.
func TestPostgresTerminalRepository_GetRouteEdges_GeometryAndDistance(t *testing.T) {
	edgeColumns := []string{
		"id", "from_terminal_id", "to_terminal_id", "travel_time_minutes",
		"st_asgeojson", "distance_meters", "created_at", "updated_at",
	}
	fromID := uuid.New()
	toID := uuid.New()
	now := time.Now().UTC()

	t.Run("parses GeoJSON coordinates and distance", func(t *testing.T) {
		var recorded []recordedQuery
		db := sql.OpenDB(&stubConnector{
			recorded: &recorded,
			rows: &stubRows{
				columns: edgeColumns,
				data: [][]driver.Value{
					{
						uuid.New().String(), fromID.String(), toID.String(), int64(54),
						`{"type":"LineString","coordinates":[[38.802705,9.019752],[38.780000,9.015000],[38.745300,9.010100]]}`,
						int64(19478), now, now,
					},
				},
			},
		})
		defer db.Close()

		repo := NewPostgresTerminalRepository(db)
		edges, err := repo.GetRouteEdges(context.Background())
		require.NoError(t, err)
		require.Len(t, edges, 1)
		assert.Equal(t, 54, edges[0].TravelTimeMinutes)
		assert.Equal(t, [][]float64{
			{38.802705, 9.019752},
			{38.78, 9.015},
			{38.7453, 9.0101},
		}, edges[0].Geometry)
		require.NotNil(t, edges[0].DistanceMeters)
		assert.Equal(t, 19478, *edges[0].DistanceMeters)
		require.Len(t, recorded, 1)
		assert.Contains(t, recorded[0].query, "ST_AsGeoJSON(geometry)")
		assert.Contains(t, recorded[0].query, "distance_meters")
	})

	t.Run("NULL geometry and distance map to nil", func(t *testing.T) {
		var recorded []recordedQuery
		db := sql.OpenDB(&stubConnector{
			recorded: &recorded,
			rows: &stubRows{
				columns: edgeColumns,
				data: [][]driver.Value{
					{
						uuid.New().String(), fromID.String(), toID.String(), int64(10),
						nil, nil, now, now,
					},
				},
			},
		})
		defer db.Close()

		repo := NewPostgresTerminalRepository(db)
		edges, err := repo.GetRouteEdges(context.Background())
		require.NoError(t, err)
		require.Len(t, edges, 1)
		assert.Nil(t, edges[0].Geometry)
		assert.Nil(t, edges[0].DistanceMeters)
	})

	t.Run("malformed geometry is an error, not silently dropped", func(t *testing.T) {
		for _, bad := range []string{
			`not json`,
			`{"type":"Point","coordinates":[38.8,9.02]}`,
			`{"type":"LineString","coordinates":[[38.8,9.02]]}`,
			`{"type":"LineString","coordinates":[[38.8],[38.7,9.01]]}`,
		} {
			var recorded []recordedQuery
			db := sql.OpenDB(&stubConnector{
				recorded: &recorded,
				rows: &stubRows{
					columns: edgeColumns,
					data: [][]driver.Value{
						{
							uuid.New().String(), fromID.String(), toID.String(), int64(10),
							bad, nil, now, now,
						},
					},
				},
			})

			repo := NewPostgresTerminalRepository(db)
			_, err := repo.GetRouteEdges(context.Background())
			assert.Error(t, err, "geometry %q should error", bad)
			db.Close()
		}
	})
}
