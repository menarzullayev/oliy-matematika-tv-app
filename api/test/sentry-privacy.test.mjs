/**
 * What the API sends to Sentry (api/src/sentry.ts; the composition root, outside the layer rule), with a real init and a fake transport that
 * keeps each envelope in memory. Secrets and personal data are built at run time. For each failure: exactly one
 * event, the error type and a frame that names the throwing function, and none of the private values.
 */
import { afterAll, describe, test } from "vitest";
import assert from "node:assert";
import { Prisma } from "@prisma/client";
import { initSentry } from "../src/sentry.ts";

const PHONE = ["+99890", "1234567"].join("");
const NAME = ["Dilnoza", "Karimova"].join(" ");
const TOKEN = ["123456789", "AAbbCCddEEffGGhhIIjjKKllMMnnOOppQQ"].join(":");
const RECEIPT = ["receipt", "ZZ9981"].join("-");

const envelopes = [];
const transport = () => ({
  send: async (envelope) => {
    envelopes.push(envelope);
    return { statusCode: 200 };
  },
  flush: async () => true,
});
assert.strictEqual(
  initSentry(
    { SENTRY_DSN: "https://publickey@o1.ingest.sentry.io/1", NODE_ENV: "test" },
    transport,
  ),
  true,
);
const { captureException, getClient } = await import("@sentry/node");

async function sendOne(err) {
  const before = envelopes.length;
  captureException(err);
  await getClient()?.flush(2000);
  return envelopes.slice(before);
}

/** A Prisma validation error as Prisma prints it: the whole call, with the arguments. */
function throwPrismaValidation() {
  return new Prisma.PrismaClientValidationError(
    `Invalid \`prisma.user.create()\` invocation: data: { name: "${NAME}", phone: "${PHONE}", receipt: "${RECEIPT}" }`,
    { clientVersion: "7.10.1" },
  );
}

function throwWithToken() {
  return new Error(`getMe failed at https://api.telegram.org/bot${TOKEN}/getMe for ${PHONE}`);
}

function throwWithCause() {
  return new Error(`outer for ${NAME}`, { cause: new Error(`inner for ${PHONE}`) });
}

const forbidden = [
  NAME,
  "Dilnoza",
  "Karimova",
  PHONE,
  RECEIPT,
  TOKEN,
  "AAbbCCdd",
  "api.telegram.org",
  "getMe",
  "invocation",
];

describe("API Sentry: one event, type and frames, no private values", () => {
  test("a Prisma validation error: one event, the error type, a frame of the throwing function", async () => {
    const sent = await sendOne(throwPrismaValidation());
    assert.strictEqual(sent.length, 1, "exactly one event");
    const wire = JSON.stringify(sent);
    assert.match(wire, /"type":"PrismaClientValidationError"/);
    assert.match(wire, /"function":"throwPrismaValidation"/);
    for (const secret of forbidden) assert.ok(!wire.includes(secret), secret);
  });

  test("a token in a URL inside the message: no token, no URL, one event", async () => {
    const sent = await sendOne(throwWithToken());
    assert.strictEqual(sent.length, 1);
    const wire = JSON.stringify(sent);
    assert.match(wire, /"function":"throwWithToken"/);
    for (const secret of forbidden) assert.ok(!wire.includes(secret), secret);
  });

  test("an error with a cause: one event that covers both values (linked errors), no private values", async () => {
    const sent = await sendOne(throwWithCause());
    assert.strictEqual(sent.length, 1, "linked errors are part of the same event");
    const wire = JSON.stringify(sent);
    assert.match(wire, /"function":"throwWithCause"/);
    assert.match(wire, /"type":"Error"/);
    for (const secret of forbidden) assert.ok(!wire.includes(secret), secret);
  });
});

afterAll(() => {
  envelopes.length = 0;
});
