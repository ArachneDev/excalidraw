// Cloudflare Access check: every request except /healthz and /mcp must carry a valid
// Access token for this app (header Cf-Access-Jwt-Assertion or cookie CF_Authorization).
// A second lock behind the Access app itself, in front of the paid Claude runs.
import { createRemoteJWKSet, jwtVerify } from "jose";

export function makeAccessCheck({ teamDomain, aud, jwks: keySet }) {
  const team = teamDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const issuer = `https://${team}`;
  const jwks = keySet || createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`)); // keySet: tests only
  return async function check(req) {
    const token = req.headers["cf-access-jwt-assertion"] || readCookie(req.headers.cookie, "CF_Authorization");
    if (!token) return { ok: false, reason: "no Access token" };
    try {
      const { payload } = await jwtVerify(token, jwks, { issuer, audience: aud });
      return { ok: true, email: payload.email };
    } catch (err) {
      return { ok: false, reason: `Access token rejected: ${err.code || err.message}` };
    }
  };
}

export function readCookie(header, name) {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}
