package terminals

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"testing"
	"time"

	"github.com/google/uuid"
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
