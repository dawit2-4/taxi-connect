package queue

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
)

// postgresQueueRepository implements QueueRepository using PostgreSQL.
type postgresQueueRepository struct {
	db *sql.DB
}

var (
	ErrUnexpectedNoRows = errors.New("unexpected no rows returned")
	ErrDuplicateReport  = errors.New("this report already exists")
)

// NewPostgresQueueRepository creates a new PostgreSQL queue repository.
func NewPostgresQueueRepository(db *sql.DB) QueueRepository {
	return &postgresQueueRepository{db: db}
}

// StoreReportWithCooldown atomically enforces the per-user directed-corridor cooldown
// inside a transaction protected by a transaction-scoped PostgreSQL advisory lock,
// preventing concurrent requests from bypassing the cooldown window.
func (r *postgresQueueRepository) StoreReportWithCooldown(
	ctx context.Context,
	report QueueReport,
	cooldown time.Duration,
) (uuid.UUID, error) {
	if report.UserID == nil || *report.UserID == uuid.Nil {
		return uuid.Nil, ErrUnauthenticated
	}

	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return uuid.Nil, fmt.Errorf("failed to start queue report transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	lockKey := fmt.Sprintf("%s:%s:%s", report.UserID.String(), report.FromTerminalID.String(), report.ToTerminalID.String())
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, lockKey); err != nil {
		return uuid.Nil, fmt.Errorf("failed to acquire queue report lock: %w", err)
	}

	if cooldown > 0 {
		cutoff := report.ReportedAt.Add(-cooldown)
		var latestAt time.Time
		err := tx.QueryRowContext(
			ctx,
			`SELECT reported_at
			 FROM queue_reports
			 WHERE user_id = $1
			   AND from_terminal_id = $2
			   AND to_terminal_id = $3
			   AND reported_at > $4
			 ORDER BY reported_at DESC
			 LIMIT 1`,
			*report.UserID,
			report.FromTerminalID,
			report.ToTerminalID,
			cutoff,
		).Scan(&latestAt)

		if err == nil {
			remaining := latestAt.Add(cooldown).Sub(report.ReportedAt)
			retryAfter := int(math.Ceil(remaining.Seconds()))
			if retryAfter < 1 {
				retryAfter = 1
			}
			return uuid.Nil, &CooldownError{RetryAfterSeconds: retryAfter}
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return uuid.Nil, fmt.Errorf("failed to check report cooldown: %w", err)
		}
	}

	var id uuid.UUID
	err = tx.QueryRowContext(
		ctx,
		`INSERT INTO queue_reports (
			from_terminal_id,
			to_terminal_id,
			user_id,
			crowd_level,
			reported_wait_minutes,
			reported_queue_length,
			reporter_notes,
			reported_at
		) VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, ''), $8)
		RETURNING id`,
		report.FromTerminalID,
		report.ToTerminalID,
		report.UserID,
		report.CrowdLevel,
		report.ReportedWaitMinutes,
		report.ReportedQueueLength,
		report.ReporterNotes,
		report.ReportedAt,
	).Scan(&id)
	if err != nil {
		switch {
		case errors.Is(err, sql.ErrNoRows):
			return uuid.Nil, fmt.Errorf("failed to store queue report: %w", ErrUnexpectedNoRows)
		default:
			return uuid.Nil, fmt.Errorf("failed to store queue report: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return uuid.Nil, fmt.Errorf("failed to commit queue report: %w", err)
	}

	return id, nil
}

// GetRecentReportsSince returns raw observations for a specific route
// that occurred after the given cutoff time.
func (r *postgresQueueRepository) GetRecentReportsSince(ctx context.Context, fromID, toID uuid.UUID, cutoff time.Time) ([]QueueReport, error) {
	rows, err := r.db.QueryContext(ctx,
		`SELECT id, from_terminal_id, to_terminal_id, user_id, crowd_level, reported_wait_minutes, reported_queue_length, reporter_notes, reported_at
		 FROM queue_reports
		 WHERE from_terminal_id = $1 AND to_terminal_id = $2 AND reported_at >= $3
		 ORDER BY reported_at DESC`,
		fromID, toID, cutoff,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to get recent queue reports: %w", err)
	}
	defer rows.Close()

	var reports []QueueReport
	for rows.Next() {
		var report QueueReport
		var crowdLevel sql.NullString
		var notes sql.NullString
		if err := rows.Scan(
			&report.ID,
			&report.FromTerminalID,
			&report.ToTerminalID,
			&report.UserID,
			&crowdLevel,
			&report.ReportedWaitMinutes,
			&report.ReportedQueueLength,
			&notes,
			&report.ReportedAt,
		); err != nil {
			return nil, fmt.Errorf("failed to scan queue report: %w", err)
		}
		if crowdLevel.Valid {
			val := crowdLevel.String
			report.CrowdLevel = &val
		}
		if notes.Valid {
			report.ReporterNotes = notes.String
		}
		reports = append(reports, report)
	}

	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("error iterating queue reports: %w", err)
	}

	return reports, nil
}

// Helper function to check for PostgreSQL unique violation errors (SQLSTATE 23505)
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// Helper function to check for PostgreSQL input errors (SQLSTATE 22023 or 22007)
func isInvalidInput(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && (pgErr.Code == "22023" || pgErr.Code == "22007")
}
