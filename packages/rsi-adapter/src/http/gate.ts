/** Match hashed Bearer credentials against every stored token. Routes enforce scopes. */
import { createHash, timingSafeEqual } from "node:crypto";

export interface StoredControlToken {
  tokenHash: string;
  scopes: readonly string[];
}

export function hashControlToken(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function controlCredential(token: string, scopes: readonly string[]): StoredControlToken {
  return { tokenHash: hashControlToken(token), scopes };
}

export function extractBearerSecret(header: string | undefined): string | null {
  return bearer(header);
}

export function matchStoredToken(
  presentedHash: string,
  tokens: readonly StoredControlToken[],
): StoredControlToken | undefined {
  let matched: StoredControlToken | undefined;
  for (const token of tokens) {
    if (hashesEqual(presentedHash, token.tokenHash)) matched = token;
  }
  return matched;
}

function bearer(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (match === null) return null;
  return match[1] === "" ? null : match[1]!;
}

function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
