package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
)

var orgIDPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func normalizeOrgID(orgID string) (string, error) {
	if !orgIDPattern.MatchString(orgID) {
		return "", fmt.Errorf("invalid organization id %q", orgID)
	}
	return strings.ToLower(orgID), nil
}

func validateOrgRelPath(relPath string) error {
	if relPath == "" {
		return fmt.Errorf("object path is required")
	}
	if strings.HasPrefix(relPath, "/") {
		return fmt.Errorf("object path must be relative")
	}
	if strings.Contains(relPath, "\\") {
		return fmt.Errorf("object path must not contain backslashes")
	}
	for i := 0; i < len(relPath); i++ {
		if relPath[i] < 0x20 || relPath[i] == 0x7f {
			return fmt.Errorf("object path must not contain control characters")
		}
	}
	segments := strings.Split(relPath, "/")
	for _, segment := range segments {
		if segment == "" || segment == "." || segment == ".." {
			return fmt.Errorf("object path contains invalid segment %q", segment)
		}
	}
	if strings.EqualFold(segments[0], "orgs") {
		return fmt.Errorf("object path must not start with reserved segment %q", segments[0])
	}
	return nil
}

func OrgObjectKey(orgID, relPath string) (string, error) {
	prefix, err := OrgObjectPrefix(orgID)
	if err != nil {
		return "", err
	}
	if err := validateOrgRelPath(relPath); err != nil {
		return "", err
	}
	return prefix + relPath, nil
}

func OrgObjectPrefix(orgID string) (string, error) {
	normalized, err := normalizeOrgID(orgID)
	if err != nil {
		return "", err
	}
	return "orgs/" + normalized + "/", nil
}

func OrgObjectCandidates(orgID, relPath string, legacyUnprefixed bool) ([]string, error) {
	primary, err := OrgObjectKey(orgID, relPath)
	if err != nil {
		return nil, err
	}
	if legacyUnprefixed {
		return []string{primary, relPath}, nil
	}
	return []string{primary}, nil
}

type orgObjectStore interface {
	DeletePrefix(ctx context.Context, prefix string) error
}

func validateOrgObjectPrefix(prefix string) error {
	if !strings.HasPrefix(prefix, "orgs/") || !strings.HasSuffix(prefix, "/") {
		return fmt.Errorf("organization object prefix must be orgs/<organization-id>/")
	}
	remaining := strings.TrimSuffix(strings.TrimPrefix(prefix, "orgs/"), "/")
	if strings.Contains(remaining, "/") {
		return fmt.Errorf("organization object prefix must name exactly one organization")
	}
	if _, err := normalizeOrgID(remaining); err != nil {
		return fmt.Errorf("organization object prefix has invalid organization id")
	}
	return nil
}

type gcsOrgObjectStore struct {
	server *Server
	bucket string
}

func (g *gcsOrgObjectStore) DeletePrefix(ctx context.Context, prefix string) error {
	if err := validateOrgObjectPrefix(prefix); err != nil {
		return err
	}
	if g == nil || g.server == nil {
		return fmt.Errorf("delete organization objects: storage server is not configured")
	}
	if g.bucket == "" {
		return fmt.Errorf("delete organization objects: bucket is not configured")
	}
	client, err := g.server.gcsClient(ctx, g.bucket)
	if err != nil {
		return err
	}
	return client.deletePrefix(ctx, prefix)
}

func (c *gcsClient) listPrefix(ctx context.Context, prefix string) ([]string, error) {
	base := strings.TrimRight(c.baseURL, "/") + "/storage/v1/b/" + url.PathEscape(c.bucket) + "/o?"
	pageToken := ""
	var names []string
	seenTokens := make(map[string]bool)
	pages := 0
	for {
		pages++
		if pages > gcsListMaxPages {
			return nil, fmt.Errorf("list organization objects: exceeded %d pages", gcsListMaxPages)
		}
		params := url.Values{}
		params.Set("prefix", prefix)
		params.Set("fields", "items(name),nextPageToken")
		if pageToken != "" {
			params.Set("pageToken", pageToken)
		}
		endpoint := base + params.Encode()
		response, err := c.doWithClient(ctx, c.httpClient, true, func() (*http.Request, error) {
			return http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		})
		if err != nil {
			return nil, fmt.Errorf("list organization objects: %w", err)
		}
		if response.StatusCode != http.StatusOK {
			return nil, responseError(response, "list organization objects")
		}
		data, readErr := io.ReadAll(io.LimitReader(response.Body, gcsListMaxBytes+1))
		response.Body.Close()
		if readErr != nil {
			return nil, fmt.Errorf("list organization objects: %w", readErr)
		}
		if len(data) > gcsListMaxBytes {
			return nil, fmt.Errorf("list organization objects: response exceeds %d bytes", gcsListMaxBytes)
		}
		var listing struct {
			Items []struct {
				Name string `json:"name"`
			} `json:"items"`
			NextPageToken string `json:"nextPageToken"`
		}
		if err := json.Unmarshal(data, &listing); err != nil {
			return nil, fmt.Errorf("list organization objects: %w", err)
		}
		for _, item := range listing.Items {
			if !strings.HasPrefix(item.Name, prefix) {
				continue
			}
			names = append(names, item.Name)
		}
		if listing.NextPageToken == "" {
			return names, nil
		}
		if seenTokens[listing.NextPageToken] {
			return nil, fmt.Errorf("list organization objects: repeated page token %q", listing.NextPageToken)
		}
		seenTokens[listing.NextPageToken] = true
		pageToken = listing.NextPageToken
	}
}

func (c *gcsClient) deleteObject(ctx context.Context, name string) error {
	endpoint := strings.TrimRight(c.baseURL, "/") + "/storage/v1/b/" +
		url.PathEscape(c.bucket) + "/o/" + url.PathEscape(name)
	response, err := c.doWithClient(ctx, c.httpClient, true, func() (*http.Request, error) {
		return http.NewRequestWithContext(ctx, http.MethodDelete, endpoint, nil)
	})
	if err != nil {
		return fmt.Errorf("delete organization object: %w", err)
	}
	if response.StatusCode != http.StatusNoContent && response.StatusCode != http.StatusOK {
		return responseError(response, "delete organization object")
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4<<10))
	response.Body.Close()
	return nil
}

func (c *gcsClient) deletePrefix(ctx context.Context, prefix string) error {
	if err := validateOrgObjectPrefix(prefix); err != nil {
		return err
	}
	names, err := c.listPrefix(ctx, prefix)
	if err != nil {
		return err
	}
	for _, name := range names {
		if !strings.HasPrefix(name, prefix) {
			continue
		}
		if err := c.deleteObject(ctx, name); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) resolveOrgObjectStore() orgObjectStore {
	if s.orgObjects != nil {
		return s.orgObjects
	}
	if bucket := os.Getenv("VERA_ORG_BUCKET"); bucket != "" {
		return &gcsOrgObjectStore{server: s, bucket: bucket}
	}
	return nil
}

func (s *Server) deleteOrgObjects(ctx context.Context, orgID string) error {
	prefix, err := OrgObjectPrefix(orgID)
	if err != nil {
		return err
	}
	store := s.resolveOrgObjectStore()
	if store == nil {
		return nil
	}
	return store.DeletePrefix(ctx, prefix)
}
