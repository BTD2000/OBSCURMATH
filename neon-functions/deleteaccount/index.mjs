const APP_ORIGIN = "https://btd2000.github.io";
const PROJECT_ID = "solitary-rice-85334335";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin === APP_ORIGIN ? origin : APP_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };
}
function json(body, status, origin) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) });
}
function decodePart(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}
let jwksCache;
let jwksFetchedAt = 0;
async function verifyManagedToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("invalid_token");
  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);
  if (header.alg !== "EdDSA" || !header.kid) throw new Error("invalid_token");
  const now = Math.floor(Date.now() / 1000);
  if (!payload.sub || !payload.exp || payload.exp <= now || (payload.nbf && payload.nbf > now)) throw new Error("invalid_token");
  if (payload.iss !== new URL(process.env.NEON_AUTH_BASE_URL).origin) throw new Error("invalid_token");
  if (!jwksCache || Date.now() - jwksFetchedAt > 300000) {
    const response = await fetch(process.env.NEON_AUTH_JWKS_URL, { cache: "no-store" });
    if (!response.ok) throw new Error("jwks_unavailable");
    jwksCache = await response.json();
    jwksFetchedAt = Date.now();
  }
  const jwk = jwksCache.keys?.find(key => key.kid === header.kid && key.kty === "OKP" && key.crv === "Ed25519");
  if (!jwk) throw new Error("unknown_signing_key");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "Ed25519" }, false, ["verify"]);
  const valid = await crypto.subtle.verify(
    { name: "Ed25519" }, key, Buffer.from(parts[2], "base64url"),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  if (!valid) throw new Error("invalid_token");
  return payload.sub;
}
export default {
  async fetch(request) {
    const origin = request.headers.get("origin") || "";
    if (request.method === "OPTIONS") {
      if (origin !== APP_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);
    if (origin !== APP_ORIGIN) return json({ error: "origin_not_allowed" }, 403, origin);

    // Fail closed before changing data unless the server-only Management API
    // key has been configured in this Function's secret environment.
    const apiKey = process.env.OBSCURMATH_NEON_API_KEY;
    const dataApiUrl = process.env.NEON_DATA_API_URL;
    const branchId = process.env.NEON_BRANCH_ID;
    if (!apiKey || !dataApiUrl || !branchId || !process.env.NEON_AUTH_JWKS_URL || !process.env.NEON_AUTH_BASE_URL) {
      return json({ error: "deletion_service_not_configured" }, 503, origin);
    }
    const authorization = request.headers.get("authorization") || "";
    if (!authorization.toLowerCase().startsWith("bearer ")) return json({ error: "unauthorized" }, 401, origin);

    let userId;
    try { userId = await verifyManagedToken(authorization.slice(7).trim()); }
    catch { return json({ error: "unauthorized" }, 401, origin); }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      return json({ error: "unauthorized" }, 401, origin);
    }

    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_request" }, 400, origin); }
    const username = typeof body?.username === "string" ? body.username : "";
    if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) return json({ error: "invalid_username" }, 400, origin);

    const rpcUrl = `${dataApiUrl.replace(/\/$/, "")}/rpc/prepare_my_account_deletion`;
    let transfer;
    try {
      const rpcResponse = await fetch(rpcUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${authorization.slice(7).trim()}`,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({ expected_username: username }),
        cache: "no-store"
      });
      const responseText = await rpcResponse.text();
      let result;
      try { result = responseText ? JSON.parse(responseText) : null; } catch { result = null; }
      if (!rpcResponse.ok) {
        const detail = typeof result?.message === "string" ? result.message : "";
        if (detail.includes("username_mismatch")) return json({ error: "username_mismatch" }, 400, origin);
        if (detail.includes("recent_password_confirmation_required")) return json({ error: "password_confirmation_expired" }, 401, origin);
        if (detail.includes("deleted_user_profile_missing")) return json({ error: "deleted_user_profile_missing" }, 503, origin);
        return json({ error: "account_data_transfer_failed" }, 502, origin);
      }
      transfer = result;
    } catch { return json({ error: "account_data_transfer_failed" }, 502, origin); }

    const deleteUrl = `https://console.neon.tech/api/v2/projects/${PROJECT_ID}/branches/${encodeURIComponent(branchId)}/auth/users/${encodeURIComponent(userId)}`;
    if (transfer?.prepared !== true) {
      return json({ error: "account_data_transfer_failed" }, 502, origin);
    }
    const removed = await removeAuthUser(deleteUrl, apiKey);
    if (!removed) return json({ error: "auth_user_delete_failed", dataTransferred: true }, 502, origin);

    return json({
      deleted: true,
      solutionsMoved: Number(transfer?.solutions_moved || 0),
      suggestionsMoved: Number(transfer?.suggestions_moved || 0)
    }, 200, origin);
  }
};
// Retry only the idempotent Auth request. Never repeat content transfer here.
export async function removeAuthUser(url, apiKey, request = fetch) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 250 * attempt));
    try {
      const response = await request(url, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(4000)
      });
      if (response.ok || response.status === 404) return true;
      if (response.status < 500 && ![408, 429].includes(response.status)) return false;
    } catch {
      // A timeout can occur after the remote service completed deletion.
    }
  }
  return false;
}
