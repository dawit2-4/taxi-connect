package user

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

type recordedQuery struct {
	query string
	args  []driver.NamedValue
}

type stubConnector struct {
	queryHandler func(query string, args []driver.NamedValue) (driver.Rows, error)
	execHandler  func(query string, args []driver.NamedValue) (driver.Result, error)
	recorded     *[]recordedQuery
}

func (c *stubConnector) Connect(context.Context) (driver.Conn, error) {
	return &stubConn{connector: c}, nil
}

func (c *stubConnector) Driver() driver.Driver { return nil }

type stubConn struct {
	connector *stubConnector
}

func (c *stubConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not implemented") }
func (c *stubConn) Close() error                        { return nil }
func (c *stubConn) Begin() (driver.Tx, error)           { return nil, errors.New("not implemented") }

func (c *stubConn) QueryContext(_ context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	if c.connector.recorded != nil {
		*c.connector.recorded = append(*c.connector.recorded, recordedQuery{query: query, args: args})
	}
	if c.connector.queryHandler == nil {
		return nil, errors.New("unexpected query")
	}
	return c.connector.queryHandler(query, args)
}

func (c *stubConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	if c.connector.recorded != nil {
		*c.connector.recorded = append(*c.connector.recorded, recordedQuery{query: query, args: args})
	}
	if c.connector.execHandler == nil {
		return nil, errors.New("unexpected exec")
	}
	return c.connector.execHandler(query, args)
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

func userColumnsFromSelect(query string) []string {
	upper := strings.ToUpper(query)
	selIdx := strings.Index(upper, "SELECT ")
	fromIdx := strings.Index(upper, " FROM ")
	if selIdx == -1 || fromIdx == -1 || fromIdx <= selIdx+7 {
		return nil
	}
	raw := query[selIdx+7 : fromIdx]
	parts := strings.Split(raw, ",")
	cols := make([]string, 0, len(parts))
	for _, p := range parts {
		cols = append(cols, strings.TrimSpace(p))
	}
	return cols
}

func TestPostgresUserRepository_GetUserByID_SelectsAllColumnsAndCreatedAt(t *testing.T) {
	userID := uuid.New()
	createdAt := time.Date(2026, 11, 1, 8, 30, 0, 0, time.UTC)
	var recorded []recordedQuery

	db := sql.OpenDB(&stubConnector{
		recorded: &recorded,
		queryHandler: func(query string, args []driver.NamedValue) (driver.Rows, error) {
			cols := userColumnsFromSelect(query)
			require.Len(t, cols, 10, "GetUserByID SELECT must return all 10 columns matching Scan")
			require.Contains(t, cols, "created_at")
			require.Contains(t, cols, "role")
			require.Contains(t, cols, "avatar")
			return &stubRows{
				columns: cols,
				data: [][]driver.Value{
					{userID.String(), "alice@example.com", "hashed-pw", createdAt, true, 0.85, int64(4), 0.92, "user", "redat"},
				},
			}, nil
		},
	})
	defer db.Close()

	repo := NewPostgresUserRepository(db)
	got, err := repo.GetUserByID(context.Background(), userID)
	require.NoError(t, err)
	require.NotNil(t, got)
	assert.Equal(t, userID, got.ID)
	assert.Equal(t, "alice@example.com", got.Email)
	assert.Equal(t, "hashed-pw", got.Password)
	assert.True(t, got.CreatedAt.Equal(createdAt))
	assert.True(t, got.IsActive)
	assert.Equal(t, 0.85, got.ReputationScore)
	assert.Equal(t, 4, got.ReportCount)
	assert.Equal(t, 0.92, got.AccuracyRate)
	assert.Equal(t, "user", got.Role)
	assert.Equal(t, "redat", got.Avatar)
	require.Len(t, recorded, 1)
}

func TestPostgresUserRepository_GetUserByID_NullableAccuracyRateAndNotFound(t *testing.T) {
	userID := uuid.New()
	createdAt := time.Date(2026, 11, 2, 10, 0, 0, 0, time.UTC)

	db := sql.OpenDB(&stubConnector{
		queryHandler: func(query string, args []driver.NamedValue) (driver.Rows, error) {
			cols := userColumnsFromSelect(query)
			if len(args) == 1 && args[0].Value == userID.String() {
				return &stubRows{
					columns: cols,
					data: [][]driver.Value{
						{userID.String(), "nullable@example.com", "hashed-pw", createdAt, true, 0.0, int64(0), nil, "admin", "default"},
					},
				}, nil
			}
			return &stubRows{columns: cols}, nil
		},
	})
	defer db.Close()

	repo := NewPostgresUserRepository(db)

	got, err := repo.GetUserByID(context.Background(), userID)
	require.NoError(t, err)
	assert.Equal(t, 0.0, got.AccuracyRate)
	assert.True(t, got.CreatedAt.Equal(createdAt))
	assert.Equal(t, "admin", got.Role)
	assert.Equal(t, "default", got.Avatar)

	_, err = repo.GetUserByID(context.Background(), uuid.New())
	assert.ErrorIs(t, err, ErrUserNotFound)
}

func TestPostgresUserRepository_GetUserByEmail_SelectsAllColumnsAndCreatedAt(t *testing.T) {
	userID := uuid.New()
	createdAt := time.Date(2026, 11, 3, 12, 15, 0, 0, time.UTC)

	db := sql.OpenDB(&stubConnector{
		queryHandler: func(query string, args []driver.NamedValue) (driver.Rows, error) {
			cols := userColumnsFromSelect(query)
			require.Len(t, cols, 10, "GetUserByEmail SELECT must return all 10 columns matching Scan")
			require.Contains(t, cols, "created_at")
			require.Contains(t, cols, "role")
			if len(args) == 1 && args[0].Value == "bob@example.com" {
				return &stubRows{
					columns: cols,
					data: [][]driver.Value{
						{userID.String(), "bob@example.com", "hashed-pw", createdAt, false, 0.5, int64(2), nil, "user", "minibus"},
					},
				}, nil
			}
			return &stubRows{columns: cols}, nil
		},
	})
	defer db.Close()

	repo := NewPostgresUserRepository(db)
	got, err := repo.GetUserByEmail(context.Background(), "bob@example.com")
	require.NoError(t, err)
	assert.Equal(t, userID, got.ID)
	assert.Equal(t, "bob@example.com", got.Email)
	assert.True(t, got.CreatedAt.Equal(createdAt))
	assert.False(t, got.IsActive)
	assert.Equal(t, 0.0, got.AccuracyRate)
	assert.Equal(t, "user", got.Role)
	assert.Equal(t, "minibus", got.Avatar)

	_, err = repo.GetUserByEmail(context.Background(), "missing@example.com")
	assert.ErrorIs(t, err, ErrUserNotFound)
}

func TestPostgresUserRepository_UpdateUser_AssignsAllFieldsIncludingAccuracyRate(t *testing.T) {
	userID := uuid.New()
	createdAt := time.Date(2026, 11, 4, 9, 0, 0, 0, time.UTC)
	var recorded []recordedQuery
	var rowsAffected int64 = 1

	db := sql.OpenDB(&stubConnector{
		recorded: &recorded,
		execHandler: func(query string, args []driver.NamedValue) (driver.Result, error) {
			assert.Contains(t, query, "email = $2")
			assert.Contains(t, query, "password = $3")
			assert.Contains(t, query, "created_at = $4")
			assert.Contains(t, query, "is_active = $5")
			assert.Contains(t, query, "reputation_score = $6")
			assert.Contains(t, query, "report_count = $7")
			assert.Contains(t, query, "accuracy_rate = $8")
			assert.Contains(t, query, "role = $9")
			assert.Contains(t, query, "avatar = $10")
			assert.Contains(t, query, "WHERE id = $1")
			require.Len(t, args, 10)
			return driver.RowsAffected(rowsAffected), nil
		},
	})
	defer db.Close()

	repo := NewPostgresUserRepository(db)
	u := User{
		ID:              userID,
		Email:           "updated@example.com",
		Password:        "new-hash",
		Role:            "admin",
		CreatedAt:       createdAt,
		IsActive:        true,
		ReputationScore: 0.9,
		ReportCount:     10,
		AccuracyRate:    0.88,
		Avatar:          "sunrise",
	}

	err := repo.UpdateUser(context.Background(), u)
	require.NoError(t, err)
	require.Len(t, recorded, 1)
	assert.Equal(t, userID.String(), recorded[0].args[0].Value)
	assert.Equal(t, "updated@example.com", recorded[0].args[1].Value)
	assert.Equal(t, 0.88, recorded[0].args[7].Value)
	assert.Equal(t, "admin", recorded[0].args[8].Value)
	assert.Equal(t, "sunrise", recorded[0].args[9].Value)

	rowsAffected = 0
	err = repo.UpdateUser(context.Background(), u)
	assert.ErrorIs(t, err, ErrUserNotFound)
}

func TestPostgresUserRepository_CreateUser_InsertsRoleAndAvatar(t *testing.T) {
	createdAt := time.Date(2026, 11, 5, 11, 0, 0, 0, time.UTC)
	newID := uuid.New()
	var recorded []recordedQuery

	db := sql.OpenDB(&stubConnector{
		recorded: &recorded,
		queryHandler: func(query string, args []driver.NamedValue) (driver.Rows, error) {
			assert.Contains(t, query, "INSERT INTO users")
			assert.Contains(t, query, "role")
			assert.Contains(t, query, "avatar")
			require.Len(t, args, 9)
			assert.Equal(t, "admin", args[7].Value)
			assert.Equal(t, "city", args[8].Value)
			return &stubRows{
				columns: []string{"id"},
				data:    [][]driver.Value{{newID.String()}},
			}, nil
		},
	})
	defer db.Close()

	repo := NewPostgresUserRepository(db)
	id, err := repo.CreateUser(context.Background(), User{
		Email:           "admin@example.com",
		Password:        "hashed-pw",
		Role:            "admin",
		CreatedAt:       createdAt,
		IsActive:        true,
		ReputationScore: 0.0,
		ReportCount:     0,
		AccuracyRate:    0.0,
		Avatar:          "city",
	})
	require.NoError(t, err)
	assert.Equal(t, newID, id)
	require.Len(t, recorded, 1)
}

func TestPostgresUserRepository_CreateUser_EmptyAvatarDefaults(t *testing.T) {
	var recorded []recordedQuery
	db := sql.OpenDB(&stubConnector{
		recorded: &recorded,
		queryHandler: func(query string, args []driver.NamedValue) (driver.Rows, error) {
			require.Len(t, args, 9)
			assert.Equal(t, DefaultAvatar, args[8].Value)
			return &stubRows{
				columns: []string{"id"},
				data:    [][]driver.Value{{uuid.New().String()}},
			}, nil
		},
	})
	defer db.Close()

	repo := NewPostgresUserRepository(db)
	_, err := repo.CreateUser(context.Background(), User{
		Email:    "noavatar@example.com",
		Password: "hashed-pw",
		Role:     "user",
		IsActive: true,
	})
	require.NoError(t, err)
	require.Len(t, recorded, 1)
}

func TestPostgresUserRepository_UpdateAvatar(t *testing.T) {
	userID := uuid.New()
	var recorded []recordedQuery
	var rowsAffected int64 = 1

	db := sql.OpenDB(&stubConnector{
		recorded: &recorded,
		execHandler: func(query string, args []driver.NamedValue) (driver.Result, error) {
			assert.Contains(t, query, "UPDATE users SET avatar = $2 WHERE id = $1")
			require.Len(t, args, 2)
			return driver.RowsAffected(rowsAffected), nil
		},
	})
	defer db.Close()

	repo := NewPostgresUserRepository(db)
	require.NoError(t, repo.UpdateAvatar(context.Background(), userID, "bolt"))
	require.Len(t, recorded, 1)
	assert.Equal(t, userID.String(), recorded[0].args[0].Value)
	assert.Equal(t, "bolt", recorded[0].args[1].Value)

	rowsAffected = 0
	err := repo.UpdateAvatar(context.Background(), userID, "bolt")
	assert.ErrorIs(t, err, ErrUserNotFound)
}
