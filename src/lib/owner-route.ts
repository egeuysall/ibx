import "server-only";
import { NextRequest } from "next/server";
import { getRouteAuth, getRouteAuthOwnerKey, getRouteAuthUsername, unauthorizedJson, validateApiKeyPermission, validateCsrfForSessionAuth } from "./auth-server";

/** The signed-in browser or API key, or the response that refuses it. */
export async function authorizeOwner(request: NextRequest) {
  const auth = await getRouteAuth(request);
  if (!auth) return { response: unauthorizedJson() };
  const denied = validateCsrfForSessionAuth(request, auth) ?? validateApiKeyPermission(request, auth);
  if (denied) return { response: denied };
  return { ownerKey: getRouteAuthOwnerKey(auth), username: () => getRouteAuthUsername(auth) };
}
