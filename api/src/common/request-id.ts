import { randomUUID } from "node:crypto";

// Request id for the logs: a valid incoming X-Request-Id is kept (so a caller can follow its request),
// anything else gets a new UUID. It is set on the request (req.id) and returned in the response header.
const VALID = /^[A-Za-z0-9-]{8,64}$/;

interface IdRequest {
  headers: Record<string, string | string[] | undefined>;
  id?: string;
}
interface IdResponse {
  setHeader(name: string, value: string): void;
}

export function requestId(req: IdRequest, res: IdResponse, next: () => void): void {
  const incoming = req.headers["x-request-id"];
  const id = typeof incoming === "string" && VALID.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.setHeader("X-Request-Id", id);
  next();
}
