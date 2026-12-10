/** Port of the access and refresh token signer (JWT). The adapter in infrastructure wraps the JWT library. */
export const AUTH_TOKENS = Symbol("AUTH_TOKENS");

export interface AuthTokens {
  sign(payload: Record<string, unknown>, options: { expiresIn: number }): string;
  verify<T extends object>(token: string): T;
}
