import { serializeToken, serializeTokens, type FaToken } from "./token";

/** Serialize an ordered FA token list exactly. */
export function serializeFa(tokens: readonly FaToken[]): string {
  return serializeTokens(tokens);
}

/** Serialize one FA token exactly. */
export function serializeFaToken(token: FaToken): string {
  return serializeToken(token);
}
