package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/store"
)

func onboardingPlatformRequest(t *testing.T, server *Server, method, path, platformToken string, body any) (int, map[string]any) {
	t.Helper()
	var reader *strings.Reader
	if body == nil {
		reader = strings.NewReader("")
	} else {
		encoded, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request: %v", err)
		}
		reader = strings.NewReader(string(encoded))
	}
	request := httptest.NewRequest(method, path, reader)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if platformToken != "" {
		request.Header.Set("X-Vera-Platform-Token", platformToken)
	}
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	var decoded map[string]any
	if len(bytes.TrimSpace(recorder.Body.Bytes())) > 0 {
		if err := json.Unmarshal(recorder.Body.Bytes(), &decoded); err != nil {
			t.Fatalf("%s %s: decode response: %v (%s)", method, path, err, recorder.Body.String())
		}
	}
	if decoded == nil {
		decoded = map[string]any{}
	}
	return recorder.Code, decoded
}

func onboardingMintKey(t *testing.T, server *Server, platformToken, label string, ttlHours int) (int64, string) {
	t.Helper()
	body := map[string]any{"label": label}
	if ttlHours > 0 {
		body["ttlHours"] = ttlHours
	}
	code, minted := onboardingPlatformRequest(t, server, http.MethodPost,
		"/v1/platform/org-creation-keys", platformToken, body)
	if code != http.StatusCreated {
		t.Fatalf("mint organization creation key = %d (%v); want 201", code, minted)
	}
	id, _ := minted["id"].(float64)
	key, _ := minted["key"].(string)
	if id <= 0 || key == "" {
		t.Fatalf("minted key response = %v; want id and key", minted)
	}
	return int64(id), key
}

func onboardingCompanyPayload(key, name, email, password string) map[string]any {
	return map[string]any{
		"creationKey":      key,
		"companyName":      name,
		"address":          "Jl. Onboarding No. 1, Batam",
		"currency":         "IDR",
		"adminEmail":       email,
		"adminDisplayName": "Admin " + name,
		"password":         password,
	}
}

func onboardingListKey(t *testing.T, server *Server, platformToken string, id int64) map[string]any {
	t.Helper()
	code, listed := onboardingPlatformRequest(t, server, http.MethodGet,
		"/v1/platform/org-creation-keys", platformToken, nil)
	if code != http.StatusOK {
		t.Fatalf("list organization creation keys = %d (%v); want 200", code, listed)
	}
	for _, row := range mapList(t, listed, "keys") {
		if bodyInt64(row, "id") == id {
			return row
		}
	}
	t.Fatalf("organization creation key %d not found in %v", id, listed)
	return nil
}

func TestOrgCreationKeyPlatformEndpoints(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, _, _ := adminTestSetup(t, "vera_api_platform_org_creation_keys")
	server.SetPlatformOperatorToken("platform-secret")

	for _, tc := range []struct {
		name   string
		method string
		path   string
		token  string
		body   any
	}{
		{name: "missing mint token", method: http.MethodPost, path: "/v1/platform/org-creation-keys", body: map[string]any{"label": "x"}},
		{name: "wrong mint token", method: http.MethodPost, path: "/v1/platform/org-creation-keys", token: "wrong", body: map[string]any{"label": "x"}},
		{name: "missing list token", method: http.MethodGet, path: "/v1/platform/org-creation-keys"},
		{name: "wrong list token", method: http.MethodGet, path: "/v1/platform/org-creation-keys", token: "wrong"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			code, _ := onboardingPlatformRequest(t, server, tc.method, tc.path, tc.token, tc.body)
			if code != http.StatusForbidden {
				t.Errorf("status = %d; want 403", code)
			}
		})
	}

	code, minted := onboardingPlatformRequest(t, server, http.MethodPost,
		"/v1/platform/org-creation-keys", "platform-secret", map[string]any{"label": "  Pilot  ", "ttlHours": 24})
	if code != http.StatusCreated {
		t.Fatalf("mint key = %d (%v); want 201", code, minted)
	}
	mintedID := bodyInt64(minted, "id")
	key := bodyString(minted, "key")
	if mintedID <= 0 || !strings.HasPrefix(key, "vck_") || len(key) != len("vck_")+64 {
		t.Fatalf("minted key = %v; want id and vck_ key", minted)
	}
	if bodyString(minted, "keyPrefix") != key[:12] || bodyString(minted, "label") != "Pilot" {
		t.Errorf("minted key identity = %v; want prefix %q and trimmed label Pilot", minted, key[:12])
	}
	createdAt, err := time.Parse(time.RFC3339, bodyString(minted, "createdAt"))
	if err != nil {
		t.Fatalf("createdAt = %q; want RFC3339: %v", minted["createdAt"], err)
	}
	expiresAt, err := time.Parse(time.RFC3339, bodyString(minted, "expiresAt"))
	if err != nil {
		t.Fatalf("expiresAt = %q; want RFC3339: %v", minted["expiresAt"], err)
	}
	if lifetime := expiresAt.Sub(createdAt); lifetime < 24*time.Hour-time.Minute || lifetime > 24*time.Hour+time.Minute {
		t.Errorf("minted key lifetime = %s; want about 24h", lifetime)
	}
	for _, leaked := range []string{"keyHash", "key_hash"} {
		if _, present := minted[leaked]; present {
			t.Errorf("minted response leaked %q: %v", leaked, minted)
		}
	}

	code, defaulted := onboardingPlatformRequest(t, server, http.MethodPost,
		"/v1/platform/org-creation-keys", "platform-secret", map[string]any{})
	if code != http.StatusCreated {
		t.Fatalf("mint default key = %d (%v); want 201", code, defaulted)
	}
	defaultID := bodyInt64(defaulted, "id")
	if defaultID <= mintedID {
		t.Errorf("default key id = %d; want greater than %d", defaultID, mintedID)
	}
	defaultCreated, _ := time.Parse(time.RFC3339, bodyString(defaulted, "createdAt"))
	defaultExpires, _ := time.Parse(time.RFC3339, bodyString(defaulted, "expiresAt"))
	if lifetime := defaultExpires.Sub(defaultCreated); lifetime < 168*time.Hour-time.Minute || lifetime > 168*time.Hour+time.Minute {
		t.Errorf("default key lifetime = %s; want about 168h", lifetime)
	}
	if bodyString(defaulted, "label") != "" {
		t.Errorf("default key label = %q; want empty", bodyString(defaulted, "label"))
	}

	for _, ttl := range []int{-1, 0, 2161} {
		code, body := onboardingPlatformRequest(t, server, http.MethodPost,
			"/v1/platform/org-creation-keys", "platform-secret", map[string]any{"ttlHours": ttl})
		if code != http.StatusUnprocessableEntity {
			t.Errorf("mint with ttlHours %d = %d (%v); want 422", ttl, code, body)
		}
	}

	code, listed := onboardingPlatformRequest(t, server, http.MethodGet,
		"/v1/platform/org-creation-keys", "platform-secret", nil)
	if code != http.StatusOK {
		t.Fatalf("list keys = %d (%v); want 200", code, listed)
	}
	keys := mapList(t, listed, "keys")
	if len(keys) != 2 {
		t.Fatalf("listed keys = %d; want 2", len(keys))
	}
	if bodyInt64(keys[0], "id") != defaultID || bodyInt64(keys[1], "id") != mintedID {
		t.Errorf("listed key order = %v; want descending ids", keys)
	}
	if bodyString(keys[1], "status") != "active" || bodyString(keys[1], "keyPrefix") != key[:12] {
		t.Errorf("listed active key = %v; want active with prefix %q", keys[1], key[:12])
	}
	for _, row := range keys {
		for _, leaked := range []string{"key", "keyHash", "key_hash"} {
			if _, present := row[leaked]; present {
				t.Errorf("listed key leaked %q: %v", leaked, row)
			}
		}
		if row["redeemedAt"] != nil || row["revokedAt"] != nil {
			t.Errorf("active key %v has redemption or revocation timestamps", row)
		}
	}

	for _, bad := range []string{"abc", "0", "-4"} {
		code, _ := onboardingPlatformRequest(t, server, http.MethodPost,
			"/v1/platform/org-creation-keys/"+bad+"/revoke", "platform-secret", nil)
		if code != http.StatusBadRequest {
			t.Errorf("revoke bad id %q = %d; want 400", bad, code)
		}
	}
	if code, _ := onboardingPlatformRequest(t, server, http.MethodPost,
		"/v1/platform/org-creation-keys/999999/revoke", "platform-secret", nil); code != http.StatusNotFound {
		t.Errorf("revoke missing key = %d; want 404", code)
	}
	revokePath := "/v1/platform/org-creation-keys/" + strconv.FormatInt(mintedID, 10) + "/revoke"
	code, revoked := onboardingPlatformRequest(t, server, http.MethodPost, revokePath, "platform-secret", nil)
	if code != http.StatusOK || bodyString(revoked, "status") != "ok" {
		t.Fatalf("revoke key = %d (%v); want 200 ok", code, revoked)
	}
	row := onboardingListKey(t, server, "platform-secret", mintedID)
	if bodyString(row, "status") != "revoked" || row["revokedAt"] == nil {
		t.Errorf("revoked key row = %v; want revoked status and timestamp", row)
	}
	if code, _ := onboardingPlatformRequest(t, server, http.MethodPost, revokePath, "platform-secret", nil); code != http.StatusOK {
		t.Errorf("revoke already revoked key = %d; want 200", code)
	}
}

func TestCreateCompanyHappyPath(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, _ := testQuotationServer(t, "vera_api_create_company_happy")
	server.SetPlatformOperatorToken("platform-secret")
	keyID, creationKey := onboardingMintKey(t, server, "platform-secret", "Happy Path", 48)

	logo := []byte("\x89PNG\r\n\x1a\nhappy-logo")
	encodedLogo := base64.StdEncoding.EncodeToString(logo)
	payload := onboardingCompanyPayload(creationKey, "PT Onboarding Happy", "Admin@Onboarding.test", "onboarding-password")
	payload["address"] = "Jl. Happy No. 7, Batam"
	payload["currency"] = "USD"
	payload["logoBase64"] = encodedLogo
	payload["logoMime"] = "image/png"

	code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload)
	if code != http.StatusCreated {
		t.Fatalf("create company = %d (%v); want 201", code, body)
	}
	token := bodyString(body, "token")
	if token == "" {
		t.Fatalf("create company response = %v; want a session token", body)
	}
	user, _ := body["user"].(map[string]any)
	if bodyInt64(user, "id") <= 0 || bodyString(user, "email") != "admin@onboarding.test" ||
		bodyString(user, "displayName") != "Admin PT Onboarding Happy" ||
		bodyString(user, "role") != "admin" || user["isActive"] != true ||
		user["mustChangePassword"] != false {
		t.Errorf("created admin = %v; want active admin with normalized email and no forced password change", user)
	}
	organization, _ := body["organization"].(map[string]any)
	orgID := bodyString(organization, "id")
	if orgID == "" || bodyString(organization, "name") != "PT Onboarding Happy" {
		t.Fatalf("created organization = %v; want id and name", organization)
	}

	code, me := doJSON(t, server, http.MethodGet, "/v1/auth/me", token, nil)
	if code != http.StatusOK || bodyString(me, "email") != "admin@onboarding.test" ||
		bodyString(me, "role") != "admin" {
		t.Errorf("new session me = %d (%v); want created admin", code, me)
	}
	code, company := doJSON(t, server, http.MethodGet, "/v1/company", token, nil)
	if code != http.StatusOK || bodyString(company, "legalName") != "PT Onboarding Happy" ||
		bodyString(company, "address") != "Jl. Happy No. 7, Batam" || bodyString(company, "currency") != "USD" {
		t.Errorf("new company identity = %d (%v); want created profile", code, company)
	}
	code, units := doJSON(t, server, http.MethodGet, "/v1/company/units", token, nil)
	if code != http.StatusOK || len(mapList(t, units, "units")) != 14 {
		t.Errorf("new company units = %d (%v); want 14 seeded units", code, units)
	}
	code, logoBody := doJSON(t, server, http.MethodGet, "/v1/admin/company/logo", token, nil)
	if code != http.StatusOK || bodyString(logoBody, "logoBase64") != encodedLogo ||
		bodyString(logoBody, "logoMime") != "image/png" || logoBody["builtIn"] != false {
		t.Errorf("new company logo = %d (%v); want uploaded artwork", code, logoBody)
	}

	row := onboardingListKey(t, server, "platform-secret", keyID)
	if bodyString(row, "status") != "redeemed" || bodyString(row, "redeemedOrgId") != orgID ||
		bodyString(row, "redeemedOrgName") != "PT Onboarding Happy" || row["redeemedAt"] == nil {
		t.Errorf("redeemed key row = %v; want redeemed by %s", row, orgID)
	}
	count, err := server.database.AuditCount(store.ContextWithOrg(context.Background(), orgID), "organization.create")
	if err != nil || count != 1 {
		t.Errorf("organization.create audit count = %d, %v; want 1, nil", count, err)
	}
	loginToken := doLogin(t, server, "admin@onboarding.test", "onboarding-password")
	if loginToken == "" {
		t.Fatal("created admin cannot sign in with the chosen password")
	}
}

func TestCreateCompanyOnboardingLogoBucketMIME(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	const bucket = "vera-onboarding-logo-bucket"
	t.Setenv("VERA_ORG_BUCKET", bucket)
	keyPEM := testServiceAccountKeyPEM(t)
	tokenServer, _ := testTokenServer(t, "onboarding-token")
	credentialsPath := writeTestServiceAccount(t, keyPEM, tokenServer.URL, "onboarding@vera.test")
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", credentialsPath)

	var mu sync.Mutex
	var uploadedName string
	var uploadedMIME string
	var chunkMIME string
	var uploadedBody []byte
	storageServer := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Header.Get("Authorization") != "Bearer onboarding-token" {
			writer.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch {
		case request.Method == http.MethodPost && request.URL.Path == "/upload/storage/v1/b/"+bucket+"/o":
			if request.URL.Query().Get("uploadType") != "resumable" {
				t.Errorf("uploadType = %q; want resumable", request.URL.Query().Get("uploadType"))
			}
			mu.Lock()
			uploadedName = request.URL.Query().Get("name")
			uploadedMIME = request.Header.Get("X-Upload-Content-Type")
			mu.Unlock()
			writer.Header().Set("Location", "/session/logo")
			writer.WriteHeader(http.StatusOK)
		case request.Method == http.MethodPut && request.URL.Path == "/session/logo":
			body, err := io.ReadAll(request.Body)
			if err != nil {
				t.Errorf("read uploaded logo: %v", err)
			}
			mu.Lock()
			chunkMIME = request.Header.Get("Content-Type")
			uploadedBody = body
			mu.Unlock()
			writer.WriteHeader(http.StatusOK)
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.String())
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	defer storageServer.Close()
	previousBaseURL := gcsDefaultBaseURL
	gcsDefaultBaseURL = storageServer.URL
	t.Cleanup(func() { gcsDefaultBaseURL = previousBaseURL })

	server, _ := testQuotationServer(t, "vera_api_create_company_logo_gcs")
	server.SetPlatformOperatorToken("platform-secret")
	_, creationKey := onboardingMintKey(t, server, "platform-secret", "Logo GCS", 24)

	logo := []byte("\x89PNG\r\n\x1a\nlogo-gcs")
	payload := onboardingCompanyPayload(creationKey, "PT Logo GCS", "logo-gcs@onboarding.test", "onboarding-password")
	payload["logoBase64"] = base64.StdEncoding.EncodeToString(logo)
	payload["logoMime"] = "image/png"
	code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload)
	if code != http.StatusCreated {
		t.Fatalf("create company = %d (%v); want 201", code, body)
	}
	organization, _ := body["organization"].(map[string]any)
	orgID := bodyString(organization, "id")
	wantName, err := OrgObjectKey(orgID, "logo")
	if err != nil {
		t.Fatalf("org logo key: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if uploadedName != wantName {
		t.Errorf("uploaded object = %q; want %q", uploadedName, wantName)
	}
	if uploadedMIME != "image/png" {
		t.Errorf("upload control content type = %q; want image/png", uploadedMIME)
	}
	if chunkMIME != "image/png" {
		t.Errorf("upload chunk content type = %q; want image/png", chunkMIME)
	}
	if !bytes.Equal(uploadedBody, logo) {
		t.Errorf("uploaded body = %q; want %q", uploadedBody, logo)
	}
}

func TestCreateCompanyValidationPreservesKey(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, _, _ := adminTestSetup(t, "vera_api_create_company_validation")
	server.SetPlatformOperatorToken("platform-secret")
	server.redeemLimiter = newIPRateLimiter(50, time.Minute)
	keyID, creationKey := onboardingMintKey(t, server, "platform-secret", "Validation", 48)

	base := onboardingCompanyPayload(creationKey, "PT Onboarding Valid", "valid@onboarding.test", "onboarding-password")
	largeLogo := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{1}, 512*1024+1))
	cases := []struct {
		name   string
		mutate func(map[string]any)
	}{
		{name: "invalid email", mutate: func(m map[string]any) { m["adminEmail"] = "not-an-email" }},
		{name: "short password", mutate: func(m map[string]any) { m["password"] = "short" }},
		{name: "missing display name", mutate: func(m map[string]any) { m["adminDisplayName"] = "   " }},
		{name: "blank company name", mutate: func(m map[string]any) { m["companyName"] = "   " }},
		{name: "long company name", mutate: func(m map[string]any) { m["companyName"] = strings.Repeat("a", 161) }},
		{name: "invalid currency", mutate: func(m map[string]any) { m["currency"] = "ZZZ" }},
		{name: "bad base64 logo", mutate: func(m map[string]any) {
			m["logoBase64"] = "!!!"
			m["logoMime"] = "image/png"
		}},
		{name: "bad logo mime", mutate: func(m map[string]any) {
			m["logoBase64"] = base64.StdEncoding.EncodeToString([]byte("logo"))
			m["logoMime"] = "application/pdf"
		}},
		{name: "oversized logo", mutate: func(m map[string]any) {
			m["logoBase64"] = largeLogo
			m["logoMime"] = "image/png"
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			payload := map[string]any{}
			for k, v := range base {
				payload[k] = v
			}
			tc.mutate(payload)
			code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload)
			if code != http.StatusUnprocessableEntity {
				t.Errorf("create company = %d (%v); want 422", code, body)
			}
		})
	}
	row := onboardingListKey(t, server, "platform-secret", keyID)
	if bodyString(row, "status") != "active" || row["redeemedAt"] != nil {
		t.Errorf("key after validation failures = %v; want active and unconsumed", row)
	}
	code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", base)
	if code != http.StatusCreated {
		t.Fatalf("create company after failed validations = %d (%v); want 201", code, body)
	}
}

func TestCreateCompanyRejectsBadKeysAndDuplicateEmail(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, database, _ := adminTestSetup(t, "vera_api_create_company_keys")
	server.SetPlatformOperatorToken("platform-secret")
	const platformToken = "platform-secret"

	unknownKey := "vck_" + strings.Repeat("0", 64)
	payload := onboardingCompanyPayload(unknownKey, "PT Unknown Key", "unknown@onboarding.test", "onboarding-password")
	if code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload); code != http.StatusUnauthorized {
		t.Errorf("unknown key = %d (%v); want 401", code, body)
	}

	expiredID, expiredKey := onboardingMintKey(t, server, platformToken, "Expired", 24)
	pool, err := pgxpool.New(context.Background(), database.DSN())
	if err != nil {
		t.Fatalf("connect to expire key: %v", err)
	}
	defer pool.Close()
	if _, err := pool.Exec(context.Background(),
		`UPDATE `+testSchemaIdent()+`.org_creation_keys SET expires_at = NOW() - INTERVAL '1 hour' WHERE id = $1`,
		expiredID); err != nil {
		t.Fatalf("expire creation key: %v", err)
	}
	payload = onboardingCompanyPayload(expiredKey, "PT Expired Key", "expired@onboarding.test", "onboarding-password")
	if code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload); code != http.StatusUnauthorized {
		t.Errorf("expired key = %d (%v); want 401", code, body)
	}

	revokedID, revokedKey := onboardingMintKey(t, server, platformToken, "Revoked", 24)
	revokePath := "/v1/platform/org-creation-keys/" + strconv.FormatInt(revokedID, 10) + "/revoke"
	if code, body := onboardingPlatformRequest(t, server, http.MethodPost, revokePath, platformToken, nil); code != http.StatusOK {
		t.Fatalf("revoke key = %d (%v); want 200", code, body)
	}
	payload = onboardingCompanyPayload(revokedKey, "PT Revoked Key", "revoked@onboarding.test", "onboarding-password")
	if code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload); code != http.StatusUnauthorized {
		t.Errorf("revoked key = %d (%v); want 401", code, body)
	}

	usedID, usedKey := onboardingMintKey(t, server, platformToken, "Used", 24)
	payload = onboardingCompanyPayload(usedKey, "PT Used Key", "used@onboarding.test", "onboarding-password")
	if code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload); code != http.StatusCreated {
		t.Fatalf("first use of key = %d (%v); want 201", code, body)
	}
	payload = onboardingCompanyPayload(usedKey, "PT Used Key Again", "used-again@onboarding.test", "onboarding-password")
	if code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload); code != http.StatusConflict {
		t.Errorf("reused key = %d (%v); want 409", code, body)
	}
	usedRevokePath := "/v1/platform/org-creation-keys/" + strconv.FormatInt(usedID, 10) + "/revoke"
	if code, body := onboardingPlatformRequest(t, server, http.MethodPost, usedRevokePath, platformToken, nil); code != http.StatusConflict {
		t.Errorf("revoke redeemed key = %d (%v); want 409", code, body)
	}

	duplicateID, duplicateKey := onboardingMintKey(t, server, platformToken, "Duplicate Email", 24)
	payload = onboardingCompanyPayload(duplicateKey, "PT Duplicate Email", "api-admin@example.com", "onboarding-password")
	if code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload); code != http.StatusConflict {
		t.Errorf("duplicate email = %d (%v); want 409", code, body)
	}
	row := onboardingListKey(t, server, platformToken, duplicateID)
	if bodyString(row, "status") != "active" || row["redeemedAt"] != nil {
		t.Fatalf("key after duplicate email = %v; want active and unconsumed", row)
	}
	payload = onboardingCompanyPayload(duplicateKey, "PT Duplicate Retry", "duplicate-retry@onboarding.test", "onboarding-password")
	if code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload); code != http.StatusCreated {
		t.Fatalf("retry after duplicate email = %d (%v); want 201", code, body)
	}
}

func TestCreateCompanyRateLimited(t *testing.T) {
	server := NewServer(nil, nil, nil)
	for i := 0; i < redeemAttemptsPerMinute; i++ {
		server.redeemLimiter.allow("203.0.113.9")
	}
	request := httptest.NewRequest(http.MethodPost, "/v1/auth/create-company", nil)
	request.Header.Set("X-Forwarded-For", "203.0.113.9")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusTooManyRequests {
		t.Fatalf("exhausted create-company IP = %d; want 429", recorder.Code)
	}
}

func TestCreatedCompaniesAreFullyIsolated(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, _ := testQuotationServer(t, "vera_api_created_companies_isolation")
	server.SetPlatformOperatorToken("platform-secret")
	const platformToken = "platform-secret"

	createCompany := func(name, email, password string) (token, orgID string, adminID int64) {
		keyID, key := onboardingMintKey(t, server, platformToken, name, 24)
		_ = keyID
		payload := onboardingCompanyPayload(key, name, email, password)
		code, body := doJSON(t, server, http.MethodPost, "/v1/auth/create-company", "", payload)
		if code != http.StatusCreated {
			t.Fatalf("create %s = %d (%v); want 201", name, code, body)
		}
		organization, _ := body["organization"].(map[string]any)
		user, _ := body["user"].(map[string]any)
		return bodyString(body, "token"), bodyString(organization, "id"), bodyInt64(user, "id")
	}
	tokenA, orgA, adminAID := createCompany("PT Alpha Onboard", "alpha-admin@onboard.test", "alpha-admin-password")
	tokenB, orgB, adminBID := createCompany("PT Beta Onboard", "beta-admin@onboard.test", "beta-admin-password")
	if orgA == orgB {
		t.Fatal("independently created companies share an organization id")
	}
	if code, profileA := doJSON(t, server, http.MethodGet, "/v1/company", tokenA, nil); code != http.StatusOK ||
		bodyString(profileA, "legalName") != "PT Alpha Onboard" {
		t.Fatalf("alpha company = %d (%v)", code, profileA)
	}
	if code, profileB := doJSON(t, server, http.MethodGet, "/v1/company", tokenB, nil); code != http.StatusOK ||
		bodyString(profileB, "legalName") != "PT Beta Onboard" {
		t.Fatalf("beta company = %d (%v)", code, profileB)
	}

	code, clientA := doJSON(t, server, http.MethodPost, "/v1/admin/clients", tokenA, map[string]any{
		"code": 1, "name": "Alpha Customer", "address": "Alpha Street",
	})
	if code != http.StatusCreated {
		t.Fatalf("alpha client = %d (%v); want 201", code, clientA)
	}
	clientAID := bodyInt64(clientA, "id")
	code, clientB := doJSON(t, server, http.MethodPost, "/v1/admin/clients", tokenB, map[string]any{
		"code": 1, "name": "Beta Customer", "address": "Beta Street",
	})
	if code != http.StatusCreated {
		t.Fatalf("beta client = %d (%v); want 201", code, clientB)
	}
	clientBID := bodyInt64(clientB, "id")
	code, clientsA := doJSON(t, server, http.MethodGet, "/v1/clients", tokenA, nil)
	if code != http.StatusOK || len(mapList(t, clientsA, "clients")) != 1 ||
		bodyString(mapList(t, clientsA, "clients")[0], "name") != "Alpha Customer" {
		t.Errorf("alpha clients = %d (%v); want only Alpha Customer", code, clientsA)
	}
	code, clientsB := doJSON(t, server, http.MethodGet, "/v1/clients", tokenB, nil)
	if code != http.StatusOK || len(mapList(t, clientsB, "clients")) != 1 ||
		bodyString(mapList(t, clientsB, "clients")[0], "name") != "Beta Customer" {
		t.Errorf("beta clients = %d (%v); want only Beta Customer", code, clientsB)
	}
	if code, _ := doJSON(t, server, http.MethodPatch, "/v1/admin/clients/"+strconv.FormatInt(clientAID, 10),
		tokenB, map[string]any{"name": "Hijacked", "address": "Nowhere"}); code != http.StatusNotFound {
		t.Errorf("beta update alpha client = %d; want 404", code)
	}
	if code, _ := doJSON(t, server, http.MethodDelete, "/v1/admin/clients/"+strconv.FormatInt(clientAID, 10),
		tokenB, nil); code != http.StatusNotFound {
		t.Errorf("beta delete alpha client = %d; want 404", code)
	}
	_ = clientBID

	quoteInput := func(customerCode int, subject string) map[string]any {
		input := quotationInput()
		input["CustomerID"] = customerCode
		input["Subject"] = subject
		input["Items"] = []map[string]any{{
			"Description": "Onboarding item", "Qty": 1, "UoM": "Lot", "UnitPrice": 100000,
			"MarginEnabled": true, "MarginPercent": 20,
		}}
		return input
	}
	code, quoteA := doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenA,
		quoteInput(1, "Alpha quote"))
	if code != http.StatusCreated {
		t.Fatalf("alpha quotation = %d (%v); want 201", code, quoteA)
	}
	code, quoteB := doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenB,
		quoteInput(1, "Beta quote"))
	if code != http.StatusCreated {
		t.Fatalf("beta quotation = %d (%v); want 201", code, quoteB)
	}
	quoteAID := bodyInt64(quoteA, "id")
	quoteBID := bodyInt64(quoteB, "id")
	if quoteAID == quoteBID || bodyString(quoteA, "shortId") == bodyString(quoteB, "shortId") {
		t.Errorf("quotation identities = %v / %v; want distinct ids and short ids", quoteA, quoteB)
	}
	if bodyString(quoteA, "quoteNumber") == "" || bodyString(quoteA, "quoteNumber") != bodyString(quoteB, "quoteNumber") {
		t.Errorf("quote numbers = %q / %q; want independent equal sequences",
			bodyString(quoteA, "quoteNumber"), bodyString(quoteB, "quoteNumber"))
	}
	if code, _ := doJSON(t, server, http.MethodGet,
		"/v1/quotations/"+strconv.FormatInt(quoteAID, 10), tokenB, nil); code != http.StatusNotFound {
		t.Errorf("beta read alpha quotation = %d; want 404", code)
	}
	code, listA := doJSON(t, server, http.MethodGet, "/v1/quotations", tokenA, nil)
	if code != http.StatusOK || len(mapList(t, listA, "quotations")) != 1 ||
		bodyInt64(mapList(t, listA, "quotations")[0], "id") != quoteAID {
		t.Errorf("alpha quotations = %d (%v); want only %d", code, listA, quoteAID)
	}
	code, listB := doJSON(t, server, http.MethodGet, "/v1/quotations", tokenB, nil)
	if code != http.StatusOK || len(mapList(t, listB, "quotations")) != 1 ||
		bodyInt64(mapList(t, listB, "quotations")[0], "id") != quoteBID {
		t.Errorf("beta quotations = %d (%v); want only %d", code, listB, quoteBID)
	}

	code, staffA := doJSON(t, server, http.MethodPost, "/v1/admin/users", tokenA, map[string]any{
		"email": "alpha-staff@onboard.test", "displayName": "Alpha Staff", "role": "staff",
	})
	if code != http.StatusCreated {
		t.Fatalf("alpha staff = %d (%v); want 201", code, staffA)
	}
	staffAID := bodyInt64(staffA, "id")
	code, staffB := doJSON(t, server, http.MethodPost, "/v1/admin/users", tokenB, map[string]any{
		"email": "beta-staff@onboard.test", "displayName": "Beta Staff", "role": "staff",
	})
	if code != http.StatusCreated {
		t.Fatalf("beta staff = %d (%v); want 201", code, staffB)
	}
	staffBID := bodyInt64(staffB, "id")
	code, usersA := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/admin/users", "")
	if code != http.StatusOK || len(mapList(t, usersA, "users")) != 2 {
		t.Errorf("alpha users = %d (%v); want alpha admin and staff only", code, usersA)
	}
	for _, row := range mapList(t, usersA, "users") {
		if email := bodyString(row, "email"); email == "beta-admin@onboard.test" || email == "beta-staff@onboard.test" {
			t.Errorf("alpha user list leaked beta user %v", row)
		}
	}
	code, usersB := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/admin/users", "")
	if code != http.StatusOK || len(mapList(t, usersB, "users")) != 2 {
		t.Errorf("beta users = %d (%v); want beta admin and staff only", code, usersB)
	}
	for _, row := range mapList(t, usersB, "users") {
		if email := bodyString(row, "email"); email == "alpha-admin@onboard.test" || email == "alpha-staff@onboard.test" {
			t.Errorf("beta user list leaked alpha user %v", row)
		}
	}
	if code, _ := doJSON(t, server, http.MethodPatch,
		"/v1/admin/users/"+strconv.FormatInt(adminAID, 10)+"/role", tokenB,
		map[string]any{"role": "staff"}); code != http.StatusNotFound {
		t.Errorf("beta demote alpha admin = %d; want 404", code)
	}
	if code, _ := doJSON(t, server, http.MethodPost,
		"/v1/admin/users/"+strconv.FormatInt(staffAID, 10)+"/reset", tokenB, nil); code != http.StatusNotFound {
		t.Errorf("beta reset alpha staff = %d; want 404", code)
	}
	if code, _ := doJSON(t, server, http.MethodPatch,
		"/v1/admin/users/"+strconv.FormatInt(adminBID, 10)+"/active", tokenB,
		map[string]any{"active": false}); code != http.StatusConflict {
		t.Errorf("beta deactivate last admin = %d; want 409", code)
	}

	code, resetA := doJSON(t, server, http.MethodPost,
		"/v1/admin/users/"+strconv.FormatInt(staffAID, 10)+"/reset", tokenA, nil)
	if code != http.StatusOK {
		t.Fatalf("alpha reset staff = %d (%v); want 200", code, resetA)
	}
	inviteA := bodyString(resetA, "token")
	code, resetB := doJSON(t, server, http.MethodPost,
		"/v1/admin/users/"+strconv.FormatInt(staffBID, 10)+"/reset", tokenB, nil)
	if code != http.StatusOK {
		t.Fatalf("beta reset staff = %d (%v); want 200", code, resetB)
	}
	inviteB := bodyString(resetB, "token")
	if inviteA == "" || inviteB == "" || inviteA == inviteB {
		t.Fatalf("invite tokens = %q / %q; want two distinct tokens", inviteA, inviteB)
	}
	code, redeemedA := doJSON(t, server, http.MethodPost, "/v1/auth/redeem", "", map[string]any{
		"token": inviteA, "newPassword": "alpha-staff-password",
	})
	if code != http.StatusOK || bodyString(redeemedA, "email") != "alpha-staff@onboard.test" {
		t.Fatalf("redeem alpha invite = %d (%v); want alpha staff", code, redeemedA)
	}
	if code, _ := doJSON(t, server, http.MethodPost, "/v1/auth/redeem", "", map[string]any{
		"token": inviteA, "newPassword": "alpha-staff-password-2",
	}); code != http.StatusUnauthorized {
		t.Errorf("second alpha redeem = %d; want 401", code)
	}
	alphaStaffToken := doLogin(t, server, "alpha-staff@onboard.test", "alpha-staff-password")
	code, alphaStaffCompany := doJSON(t, server, http.MethodGet, "/v1/company", alphaStaffToken, nil)
	if code != http.StatusOK || bodyString(alphaStaffCompany, "legalName") != "PT Alpha Onboard" {
		t.Errorf("alpha staff company = %d (%v); want alpha company", code, alphaStaffCompany)
	}
	code, redeemedB := doJSON(t, server, http.MethodPost, "/v1/auth/redeem", "", map[string]any{
		"token": inviteB, "newPassword": "beta-staff-password",
	})
	if code != http.StatusOK || bodyString(redeemedB, "email") != "beta-staff@onboard.test" {
		t.Fatalf("redeem beta invite = %d (%v); want beta staff", code, redeemedB)
	}
	betaStaffToken := doLogin(t, server, "beta-staff@onboard.test", "beta-staff-password")
	code, betaStaffCompany := doJSON(t, server, http.MethodGet, "/v1/company", betaStaffToken, nil)
	if code != http.StatusOK || bodyString(betaStaffCompany, "legalName") != "PT Beta Onboard" {
		t.Errorf("beta staff company = %d (%v); want beta company", code, betaStaffCompany)
	}
	code, betaUsersAfter := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/admin/users", "")
	if code != http.StatusOK || len(mapList(t, betaUsersAfter, "users")) != 2 {
		t.Errorf("beta users after alpha invite = %d (%v); want unchanged beta users", code, betaUsersAfter)
	}
}
