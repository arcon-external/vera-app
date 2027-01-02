package store

import (
	"context"
	"fmt"
	"strings"
)

type ManagedClient struct {
	Name           string
	PrimaryAddress string
	ID             int64
	QuotationCount int64
	Code           int16
}

type CustomerRef struct {
	Name    string
	Address string
}

func (s *Store) ListClients(ctx context.Context) ([]ManagedClient, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT c.id, c.customer_code, c.legal_name,
		       COALESCE((SELECT address FROM %s.customer_addresses
		                 WHERE customer_id = c.id AND org_id = $1 AND is_primary = TRUE LIMIT 1), ''),
		       (SELECT COUNT(*) FROM %s.quotations q WHERE q.customer_id = c.id AND q.org_id = $1)
		FROM %s.customers c
		WHERE c.org_id = $1
		ORDER BY c.customer_code`, schema, schema, schema), org.ID)
	if err != nil {
		return nil, fmt.Errorf("list clients: %w", err)
	}
	defer rows.Close()

	clients := make([]ManagedClient, 0)
	for rows.Next() {
		var client ManagedClient
		if err := rows.Scan(&client.ID, &client.Code, &client.Name,
			&client.PrimaryAddress, &client.QuotationCount); err != nil {
			return nil, fmt.Errorf("scan client: %w", err)
		}
		clients = append(clients, client)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate clients: %w", err)
	}
	return clients, nil
}

func (s *Store) GetClientByID(ctx context.Context, id int64) (ManagedClient, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return ManagedClient{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return ManagedClient{}, err
	}
	schema := s.configSchema()
	var client ManagedClient
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT c.id, c.customer_code, c.legal_name,
		       COALESCE((SELECT address FROM %s.customer_addresses
		                 WHERE customer_id = c.id AND org_id = $2 AND is_primary = TRUE LIMIT 1), ''),
		       (SELECT COUNT(*) FROM %s.quotations q WHERE q.customer_id = c.id AND q.org_id = $2)
		FROM %s.customers c
		WHERE c.id = $1 AND c.org_id = $2`, schema, schema, schema),
		id, org.ID).Scan(&client.ID, &client.Code, &client.Name,
		&client.PrimaryAddress, &client.QuotationCount)
	if err != nil {
		return ManagedClient{}, fmt.Errorf("client %d not found", id)
	}
	return client, nil
}

func (s *Store) GetCustomerByCode(ctx context.Context, code int) (CustomerRef, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CustomerRef{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return CustomerRef{}, err
	}
	var ref CustomerRef
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT c.legal_name,
		       COALESCE((SELECT address FROM %s.customer_addresses
		                 WHERE customer_id = c.id AND org_id = $2 AND is_primary = TRUE LIMIT 1), '')
		FROM %s.customers c
		WHERE c.customer_code = $1 AND c.org_id = $2`, s.configSchema(), s.configSchema()),
		code, org.ID).Scan(&ref.Name, &ref.Address)
	if err != nil {
		return CustomerRef{}, fmt.Errorf("customer code %d not found", code)
	}
	return ref, nil
}

func checkClientFields(code int, name, address string) error {
	if code < 0 || code > 99 {
		return fmt.Errorf("invalid client code %d: want 0-99", code)
	}
	if strings.TrimSpace(name) == "" {
		return fmt.Errorf("client name is required")
	}
	if strings.TrimSpace(address) == "" {
		return fmt.Errorf("client address is required")
	}
	return nil
}

func (s *Store) CreateClient(ctx context.Context, code int, name, address string) (ManagedClient, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return ManagedClient{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return ManagedClient{}, err
	}
	if err := checkClientFields(code, name, address); err != nil {
		return ManagedClient{}, err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return ManagedClient{}, fmt.Errorf("begin create client: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	schema := s.configSchema()

	if code == 0 {
		var max int
		if err := tx.QueryRow(ctx, fmt.Sprintf(
			`SELECT COALESCE(MAX(customer_code), 0) FROM %s.customers WHERE org_id = $1`, schema), org.ID).Scan(&max); err != nil {
			return ManagedClient{}, fmt.Errorf("allocate client code: %w", err)
		}
		code = max + 1
		if code > 99 {
			return ManagedClient{}, fmt.Errorf("client codes exhausted")
		}
	}
	var exists bool
	if err := tx.QueryRow(ctx, fmt.Sprintf(
		`SELECT EXISTS (SELECT 1 FROM %s.customers WHERE customer_code = $1 AND org_id = $2)`, schema),
		code, org.ID).Scan(&exists); err != nil {
		return ManagedClient{}, fmt.Errorf("check client code: %w", err)
	}
	if exists {
		return ManagedClient{}, fmt.Errorf("client code %d is already in use", code)
	}
	if err := tx.QueryRow(ctx, fmt.Sprintf(
		`SELECT EXISTS (SELECT 1 FROM %s.customers WHERE LOWER(legal_name) = LOWER($1) AND org_id = $2)`, schema),
		strings.TrimSpace(name), org.ID).Scan(&exists); err != nil {
		return ManagedClient{}, fmt.Errorf("check client name: %w", err)
	}
	if exists {
		return ManagedClient{}, fmt.Errorf("client name %q is already in use", strings.TrimSpace(name))
	}

	var client ManagedClient
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.customers (org_id, customer_code, legal_name)
		VALUES ($1, $2, $3)
		RETURNING id, customer_code, legal_name`, schema),
		org.ID, code, strings.TrimSpace(name)).Scan(&client.ID, &client.Code, &client.Name)
	if err != nil {
		return ManagedClient{}, fmt.Errorf("insert client: %w", err)
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.customer_addresses (org_id, customer_id, address, is_primary)
		VALUES ($1, $2, $3, TRUE)`, schema),
		org.ID, client.ID, strings.TrimSpace(address)); err != nil {
		return ManagedClient{}, fmt.Errorf("insert client address: %w", err)
	}
	client.PrimaryAddress = strings.TrimSpace(address)
	if err := tx.Commit(ctx); err != nil {
		return ManagedClient{}, fmt.Errorf("commit create client: %w", err)
	}
	return client, nil
}

func (s *Store) UpdateClient(ctx context.Context, id int64, name, address string) (ManagedClient, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return ManagedClient{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return ManagedClient{}, err
	}
	if err := checkClientFields(1, name, address); err != nil {
		return ManagedClient{}, err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return ManagedClient{}, fmt.Errorf("begin update client: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	schema := s.configSchema()

	var client ManagedClient
	err = tx.QueryRow(ctx, fmt.Sprintf(
		`SELECT id, customer_code FROM %s.customers WHERE id = $1 AND org_id = $2`, schema),
		id, org.ID).Scan(&client.ID, &client.Code)
	if err != nil {
		return ManagedClient{}, fmt.Errorf("client %d not found", id)
	}
	var clash bool
	if err := tx.QueryRow(ctx, fmt.Sprintf(
		`SELECT EXISTS (SELECT 1 FROM %s.customers WHERE LOWER(legal_name) = LOWER($1) AND id <> $2 AND org_id = $3)`, schema),
		strings.TrimSpace(name), id, org.ID).Scan(&clash); err != nil {
		return ManagedClient{}, fmt.Errorf("check client name: %w", err)
	}
	if clash {
		return ManagedClient{}, fmt.Errorf("client name %q is already in use", strings.TrimSpace(name))
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(
		`UPDATE %s.customers SET legal_name = $2, updated_at = NOW() WHERE id = $1 AND org_id = $3`, schema),
		id, strings.TrimSpace(name), org.ID); err != nil {
		return ManagedClient{}, fmt.Errorf("update client: %w", err)
	}
	command, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.customer_addresses SET address = $2
		WHERE customer_id = $1 AND org_id = $3 AND is_primary = TRUE`, schema),
		id, strings.TrimSpace(address), org.ID)
	if err != nil {
		return ManagedClient{}, fmt.Errorf("update client address: %w", err)
	}
	if command.RowsAffected() == 0 {
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.customer_addresses (org_id, customer_id, address, is_primary)
			VALUES ($1, $2, $3, TRUE)`, schema),
			org.ID, id, strings.TrimSpace(address)); err != nil {
			return ManagedClient{}, fmt.Errorf("insert client address: %w", err)
		}
	}
	client.Name = strings.TrimSpace(name)
	client.PrimaryAddress = strings.TrimSpace(address)
	if err := tx.Commit(ctx); err != nil {
		return ManagedClient{}, fmt.Errorf("commit update client: %w", err)
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT COUNT(*) FROM %s.quotations WHERE customer_id = $1 AND org_id = $2`, schema),
		id, org.ID).Scan(&client.QuotationCount); err != nil {
		return ManagedClient{}, fmt.Errorf("count client quotations: %w", err)
	}
	return client, nil
}

func (s *Store) DeleteClient(ctx context.Context, id int64) (string, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return "", err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return "", err
	}
	schema := s.configSchema()
	var name string
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT legal_name FROM %s.customers WHERE id = $1 AND org_id = $2`, schema),
		id, org.ID).Scan(&name); err != nil {
		return "", fmt.Errorf("client %d not found", id)
	}
	var count int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT COUNT(*) FROM %s.quotations WHERE customer_id = $1 AND org_id = $2`, schema),
		id, org.ID).Scan(&count); err != nil {
		return "", fmt.Errorf("count client quotations: %w", err)
	}
	if count > 0 {
		return "", fmt.Errorf("cannot delete client %q: %d quotations reference it", name, count)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.customers WHERE id = $1 AND org_id = $2`, schema), id, org.ID); err != nil {
		return "", fmt.Errorf("delete client: %w", err)
	}
	return name, nil
}
