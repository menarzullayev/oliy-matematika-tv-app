// MP-098 — Oddiy konkurentlik load-test.
// Throwaway API instansiga (spare port) N ta bir vaqtli so'rov yuboradi,
// p50/p95/p99 latency + throughput (req/s) ni yozadi. PROD (:8010) TEGILMAYDI.
//
// Ishlatish:
//   node scripts/loadtest.mjs <baseUrl> <path> <concurrency> <total> [bearer]
// Masalan:
//   node scripts/loadtest.mjs http://127.0.0.1:8770 /health 50 200

const [
  ,
  ,
  baseUrl = "http://127.0.0.1:8770",
  path = "/health",
  concStr = "50",
  totalStr = "200",
  bearer = "",
] = process.argv;
const concurrency = Number(concStr);
const total = Number(totalStr);
const url = baseUrl + path;
const headers = bearer ? { authorization: `Bearer ${bearer}` } : {};

async function one() {
  const t0 = performance.now();
  let status = 0;
  try {
    const res = await fetch(url, { headers });
    status = res.status;
    await res.text();
  } catch {
    status = -1;
  }
  return { ms: performance.now() - t0, status };
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  const latencies = [];
  const statuses = {};
  let done = 0;
  const wall0 = performance.now();

  async function worker() {
    while (done < total) {
      done++;
      const r = await one();
      latencies.push(r.ms);
      statuses[r.status] = (statuses[r.status] ?? 0) + 1;
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const wallMs = performance.now() - wall0;

  latencies.sort((a, b) => a - b);
  const sum = latencies.reduce((s, v) => s + v, 0);
  const result = {
    target: url,
    concurrency,
    total,
    wall_seconds: +(wallMs / 1000).toFixed(3),
    throughput_rps: +((total / wallMs) * 1000).toFixed(1),
    latency_ms: {
      min: +latencies[0].toFixed(2),
      mean: +(sum / latencies.length).toFixed(2),
      p50: +pct(latencies, 50).toFixed(2),
      p95: +pct(latencies, 95).toFixed(2),
      p99: +pct(latencies, 99).toFixed(2),
      max: +latencies[latencies.length - 1].toFixed(2),
    },
    statuses,
  };
  console.log(JSON.stringify(result, null, 2));
}

main();
