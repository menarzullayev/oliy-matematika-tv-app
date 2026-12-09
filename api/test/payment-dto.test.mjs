/**
 * Payment HTTP boundary: request bodies are narrowed at runtime. A wrong shape is refused with 400
 * (BadRequest); a valid body passes. Negative cases first: a missing or non-string field, a wrong status.
 */
import { test } from "vitest";
import assert from "node:assert";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  createRequestDto,
  reviewDto,
  settingsDto,
  parseDto,
} = require("../dist/payment/payment.dto.js");
const { BadRequestException } = require("@nestjs/common");

const refused = (schema, body) => {
  try {
    parseDto(schema, body);
    return false;
  } catch (e) {
    return e instanceof BadRequestException;
  }
};

test("review: status must be approved or rejected", () => {
  assert.equal(refused(reviewDto, { status: "pending" }), true);
  assert.equal(refused(reviewDto, {}), true);
  assert.equal(refused(reviewDto, { status: "approved" }), false);
});

test("createRequest: tier is required; base64 must be a string (not an array)", () => {
  assert.equal(refused(createRequestDto, {}), true);
  assert.equal(refused(createRequestDto, { tier: 5 }), true);
  assert.equal(refused(createRequestDto, { tier: "pro", base64: ["x"] }), true);
  assert.equal(refused(createRequestDto, { tier: "pro", base64: "aGk=" }), false);
});

test("settings: prices are numbers when given", () => {
  assert.equal(refused(settingsDto, { pricePro: "9000" }), true);
  assert.equal(refused(settingsDto, { pricePro: 9000 }), false);
});
