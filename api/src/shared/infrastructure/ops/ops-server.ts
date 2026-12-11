import { createServer, type Server, type ServerResponse } from "node:http";

// 0008.22: /health, /ready and /metrics for a long-running process, on 127.0.0.1 and its own port,
// never on the public API port. No labels from user data (no user_id, chat_id) in metrics.
export interface OpsOptions {
  port: number;
  /** true when the process can serve traffic (for example the database answers). */
  ready: () => Promise<boolean>;
  version: string;
}

const JSON_TYPE = "application/json";

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

/** Starts the ops server; binds 127.0.0.1 only. Resolves once listening. */
export function startOpsServer({ port, ready, version }: OpsOptions): Promise<Server> {
  const started = Date.now();
  const isReady = () => ready().catch(() => false);
  const server = createServer((req, res) => {
    if (req.method !== "GET") return send(res, 405, JSON_TYPE, '{"status":"method_not_allowed"}');
    const path = (req.url ?? "/").split("?")[0];
    if (path === "/health") return send(res, 200, JSON_TYPE, '{"status":"ok"}');
    if (path === "/ready") {
      void isReady().then((ok) =>
        send(
          res,
          ok ? 200 : 503,
          JSON_TYPE,
          JSON.stringify({ status: ok ? "ready" : "not_ready" }),
        ),
      );
      return;
    }
    if (path === "/metrics") {
      void isReady().then((ok) => {
        const lines = [
          `oliy_build_info{version="${version}"} 1`,
          `oliy_process_uptime_seconds ${(Date.now() - started) / 1000}`,
          `oliy_ready ${ok ? 1 : 0}`,
        ];
        send(res, 200, "text/plain; version=0.0.4", lines.join("\n") + "\n");
      });
      return;
    }
    send(res, 404, JSON_TYPE, '{"status":"not_found"}');
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
