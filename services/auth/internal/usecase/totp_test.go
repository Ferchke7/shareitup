package usecase

import (
	"strings"
	"testing"
	"time"
)

func TestTOTPGenerateAndVerify(t *testing.T) {
	secret, err := GenerateTOTPSecret()
	if err != nil || len(secret) < 16 {
		t.Fatalf("GenerateTOTPSecret failed: secret=%q err=%v", secret, err)
	}
	uri := BuildOTPAuthURI("ferdavs21@gmail.com", secret)
	if !strings.HasPrefix(uri, "otpauth://totp/ShareItUp") || !strings.Contains(uri, "secret="+secret) {
		t.Fatalf("unexpected otpauth uri: %s", uri)
	}

	now := time.Unix(1700000000, 0)
	code, err := GenerateTOTPCode(secret, now)
	if err != nil || len(code) != 6 {
		t.Fatalf("GenerateTOTPCode failed: %q err=%v", code, err)
	}
	if !VerifyTOTP(secret, code, now) {
		t.Fatalf("expected valid code to verify at exact time")
	}
	if !VerifyTOTP(secret, code, now.Add(29*time.Second)) {
		t.Fatalf("expected code to verify within +/- 1 window")
	}
	if VerifyTOTP(secret, "000000", now) && code != "000000" {
		t.Fatalf("expected bogus code to fail")
	}
}

func TestRecoveryCodes(t *testing.T) {
	plain, hashes, err := GenerateRecoveryCodes(8)
	if err != nil || len(plain) != 8 || len(hashes) != 8 {
		t.Fatalf("unexpected recovery codes: %v %v", len(plain), err)
	}
	if HashRecoveryCode(plain[0]) != hashes[0] {
		t.Fatalf("hash mismatch for %s", plain[0])
	}
	if HashRecoveryCode(strings.ToLower(strings.ReplaceAll(plain[0], "-", ""))) != hashes[0] {
		t.Fatalf("normalized recovery code should match hash")
	}
}
