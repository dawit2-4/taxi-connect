package queue

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type recordedSQL struct {
	op    string
	query string
	args  []driver.NamedValue
}

type stubDriverConnector struct {
	recorded     *[]recordedSQL
	cooldownRows [][]driver.Value
	insertID     uuid.UUID
	txCommitted  *bool
	txRolledBack *bool
}

func (c *stubDriverConnector) Connect(context.Context) (driver.Conn, error) {
	return &stubDriverConn{c: c}, nil
}
func (c *stubDriverConnector) Driver() driver.Driver { return nil }

type stubDriverConn struct{ c *stubDriverConnector }
type stubDriverTx struct{ c *stubDriverConnector }

func (t *stubDriverTx) Commit() error {
	*t.c.txCommitted = true
	return nil
}
func (t *stubDriverTx) Rollback() error {
	*t.c.txRolledBack = true
	return nil
}

func (cn *stubDriverConn) Prepare(string) (driver.Stmt, error) {
	return nil, errors.New("not implemented")
}
func (cn *stubDriverConn) Close() error              { return nil }
func (cn *stubDriverConn) Begin() (driver.Tx, error) { return cn.BeginTx(context.Background(), driver.TxOptions{}) }
func (cn *stubDriverConn) BeginTx(context.Context, driver.TxOptions) (driver.Tx, error) {
	*cn.c.recorded = append(*cn.c.recorded, recordedSQL{op: "BEGIN"})
	return &stubDriverTx{c: cn.c}, nil
}
func (cn *stubDriverConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	*cn.c.recorded = append(*cn.c.recorded, recordedSQL{op: "EXEC", query: query, args: args})
	return driver.RowsAffected(1), nil
}
func (cn *stubDriverConn) QueryContext(_ context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	*cn.c.recorded = append(*cn.c.recorded, recordedSQL{op: "QUERY", query: query, args: args})
	if strings.Contains(query, "INSERT INTO queue_reports") {
		return &stubDriverRows{
			columns: []string{"id"},
			data:    [][]driver.Value{{cn.c.insertID.String()}},
		}, nil
	}
	return &stubDriverRows{
		columns: []string{"reported_at"},
		data:    cn.c.cooldownRows,
	}, nil
}

type stubDriverRows struct {
	columns []string
	data    [][]driver.Value
	idx     int
}

func (r *stubDriverRows) Columns() []string { return r.columns }
func (r *stubDriverRows) Close() error      { return nil }
func (r *stubDriverRows) Next(dest []driver.Value) error {
	if r.idx >= len(r.data) {
		return io.EOF
	}
	copy(dest, r.data[r.idx])
	r.idx++
	return nil
}

func TestPostgresQueueRepository_StoreReportWithCooldown_AcquiresLockAndCommits(t *testing.T) {
	var recorded []recordedSQL
	committed := false
	rolledBack := false
	insertedID := uuid.New()

	db := sql.OpenDB(&stubDriverConnector{
		recorded:     &recorded,
		cooldownRows: nil,
		insertID:     insertedID,
		txCommitted:  &committed,
		txRolledBack: &rolledBack,
	})
	defer db.Close()

	repo := NewPostgresQueueRepository(db)
	userID := uuid.New()
	fromID := uuid.New()
	toID := uuid.New()
	crowd := CrowdLevelBusy
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)

	id, err := repo.StoreReportWithCooldown(context.Background(), QueueReport{
		FromTerminalID: fromID,
		ToTerminalID:   toID,
		UserID:         &userID,
		CrowdLevel:     &crowd,
		ReportedAt:     now,
	}, ReportCooldown)
	require.NoError(t, err)
	assert.Equal(t, insertedID, id)
	assert.True(t, committed)

	require.Len(t, recorded, 4)
	assert.Equal(t, "BEGIN", recorded[0].op)
	assert.Contains(t, recorded[1].query, "pg_advisory_xact_lock")
	assert.Equal(t, userID.String()+":"+fromID.String()+":"+toID.String(), recorded[1].args[0].Value)
	assert.Contains(t, recorded[2].query, "FROM queue_reports")
	assert.Contains(t, recorded[3].query, "INSERT INTO queue_reports")
}

func TestPostgresQueueRepository_StoreReportWithCooldown_RollsBackWhenCooldownActive(t *testing.T) {
	var recorded []recordedSQL
	committed := false
	rolledBack := false
	now := time.Date(2026, 12, 3, 12, 2, 0, 0, time.UTC)
	prevTime := now.Add(-2 * time.Minute)

	db := sql.OpenDB(&stubDriverConnector{
		recorded:     &recorded,
		cooldownRows: [][]driver.Value{{prevTime}},
		insertID:     uuid.New(),
		txCommitted:  &committed,
		txRolledBack: &rolledBack,
	})
	defer db.Close()

	repo := NewPostgresQueueRepository(db)
	userID := uuid.New()
	crowd := CrowdLevelLow

	_, err := repo.StoreReportWithCooldown(context.Background(), QueueReport{
		FromTerminalID: uuid.New(),
		ToTerminalID:   uuid.New(),
		UserID:         &userID,
		CrowdLevel:     &crowd,
		ReportedAt:     now,
	}, ReportCooldown)

	var cooldownErr *CooldownError
	require.ErrorAs(t, err, &cooldownErr)
	assert.Equal(t, 180, cooldownErr.RetryAfterSeconds)
	assert.False(t, committed)
	assert.True(t, rolledBack)
	require.Len(t, recorded, 3)
}

func TestPostgresQueueRepository_StoreReportWithCooldown_FiveMinuteBoundaryParams(t *testing.T) {
	now := time.Date(2026, 12, 3, 12, 5, 0, 0, time.UTC)

	t.Run("inside window by 1s triggers rollback with RetryAfterSeconds=1", func(t *testing.T) {
		var recorded []recordedSQL
		committed := false
		rolledBack := false
		prevInsideWindow := now.Add(-ReportCooldown + time.Second)

		db := sql.OpenDB(&stubDriverConnector{
			recorded:     &recorded,
			cooldownRows: [][]driver.Value{{prevInsideWindow}},
			insertID:     uuid.New(),
			txCommitted:  &committed,
			txRolledBack: &rolledBack,
		})
		defer db.Close()

		repo := NewPostgresQueueRepository(db)
		userID := uuid.New()
		crowd := CrowdLevelLow

		_, err := repo.StoreReportWithCooldown(context.Background(), QueueReport{
			FromTerminalID: uuid.New(),
			ToTerminalID:   uuid.New(),
			UserID:         &userID,
			CrowdLevel:     &crowd,
			ReportedAt:     now,
		}, ReportCooldown)

		var cooldownErr *CooldownError
		require.ErrorAs(t, err, &cooldownErr)
		assert.Equal(t, 1, cooldownErr.RetryAfterSeconds)
		assert.False(t, committed)
		assert.True(t, rolledBack)
		assert.Contains(t, recorded[2].query, "reported_at > $4")
		assert.Equal(t, now.Add(-ReportCooldown), recorded[2].args[3].Value)
	})

	t.Run("strict > cutoff allows report at exactly 5m00s when query returns no rows", func(t *testing.T) {
		var recorded []recordedSQL
		committed := false
		rolledBack := false
		insertedID := uuid.New()

		db := sql.OpenDB(&stubDriverConnector{
			recorded:     &recorded,
			cooldownRows: nil,
			insertID:     insertedID,
			txCommitted:  &committed,
			txRolledBack: &rolledBack,
		})
		defer db.Close()

		repo := NewPostgresQueueRepository(db)
		userID := uuid.New()
		crowd := CrowdLevelModerate

		id, err := repo.StoreReportWithCooldown(context.Background(), QueueReport{
			FromTerminalID: uuid.New(),
			ToTerminalID:   uuid.New(),
			UserID:         &userID,
			CrowdLevel:     &crowd,
			ReportedAt:     now,
		}, ReportCooldown)

		require.NoError(t, err)
		assert.Equal(t, insertedID, id)
		assert.True(t, committed)
		assert.Contains(t, recorded[2].query, "reported_at > $4")
		assert.Equal(t, now.Add(-ReportCooldown), recorded[2].args[3].Value)
	})
}
