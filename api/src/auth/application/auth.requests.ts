import { LoginRequest, RefreshRequest } from "@malakapro/shared";

/** Request bodies of the auth routes, validated with the shared schemas (a failure is a ZodError, as before). */
export function parseLoginRequest(body: unknown): LoginRequest {
  return LoginRequest.parse(body);
}

export function parseRefreshRequest(body: unknown): RefreshRequest {
  return RefreshRequest.parse(body);
}
