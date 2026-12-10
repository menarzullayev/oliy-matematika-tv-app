/**
 * A refresh token is signed with the same secret as an access token; it is told apart by `typ: "refresh"`.
 * Routes that take an access token refuse a refresh token.
 */
export function isRefreshPayload(payload: object): boolean {
  return (payload as { typ?: unknown }).typ === "refresh";
}
