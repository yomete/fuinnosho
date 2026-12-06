import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isAllowedRedirectUri,
  issueTokens,
  pkceS256,
  redirectUriMatches,
  sign,
  verify,
  verifyMcpCredential,
} from "./oauth";

describe("MCP OAuth helpers", () => {
  beforeEach(() => {
    vi.stubEnv("MCP_API_TOKEN", "test-token");
    vi.stubEnv("MCP_OAUTH_SECRET", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("round-trips a signed payload and rejects tampering", () => {
    const token = sign("code", { a: 1 });
    expect(verify("code", token)).toEqual({ a: 1 });
    expect(verify("access", token)).toBeNull();
    const [p, body, sig] = token.split(".");
    expect(verify("code", `${p}.${body}x.${sig}`)).toBeNull();
  });

  it("rejects expired payloads", () => {
    const token = sign("code", { exp: Math.floor(Date.now() / 1000) - 1 });
    expect(verify("code", token)).toBeNull();
  });

  it("revokes tokens when MCP_API_TOKEN changes", () => {
    const { access_token } = issueTokens("client");
    expect(verifyMcpCredential(access_token)).not.toBeNull();
    vi.stubEnv("MCP_API_TOKEN", "rotated");
    expect(verifyMcpCredential(access_token)).toBeNull();
  });

  it("accepts the raw API token and OAuth access tokens only", () => {
    expect(verifyMcpCredential("test-token")?.clientId).toBe("mcp-api-token");
    expect(verifyMcpCredential("wrong")).toBeNull();
    expect(verifyMcpCredential(undefined)).toBeNull();
    const { refresh_token } = issueTokens("client");
    expect(verifyMcpCredential(refresh_token)).toBeNull();
  });

  it("refuses everything when MCP_API_TOKEN is unset", () => {
    vi.stubEnv("MCP_API_TOKEN", "");
    expect(verifyMcpCredential("")).toBeNull();
    expect(verifyMcpCredential("anything")).toBeNull();
  });

  it("matches loopback redirect URIs on any port", () => {
    const reg = ["http://localhost/callback", "https://claude.ai/api/mcp/auth_callback"];
    expect(redirectUriMatches(reg, "http://localhost:3118/callback")).toBe(true);
    expect(redirectUriMatches(reg, "https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(redirectUriMatches(reg, "https://evil.example/cb")).toBe(false);
    expect(redirectUriMatches(reg, "http://localhost:3118/other")).toBe(false);
  });

  it("only allows https or loopback redirect URIs", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:9999/cb")).toBe(true);
    expect(isAllowedRedirectUri("http://example.com/cb")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
  });

  it("computes the S256 PKCE challenge as unpadded base64url", () => {
    // sha256("abc") = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
    expect(pkceS256("abc")).toBe("ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
  });
});
