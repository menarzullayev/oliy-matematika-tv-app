/** The parts of an HTTP request that the auth guards read and write (typed instead of `any`). */
export interface AuthedRequest {
  headers: { authorization?: string };
  params: Record<string, string | undefined>;
  query: Record<string, unknown>;
  user?: unknown;
}
