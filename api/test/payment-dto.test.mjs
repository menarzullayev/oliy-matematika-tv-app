/**
 * Payment HTTP boundary: request bodies are narrowed at runtime. A wrong shape is refused with 400
 * (BadRequest); a valid body passes. Optional fields accept null (absent), as the clients and services
 * already expect. Negative cases first; the planCode-only checkout request is a positive case.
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
} = require("../dist/payment/presentation/payment.dto.js");
const { BadRequestException } = require("@nestjs/common");

const refused = (schema, body) => {
  try {
    parseDto(schema, body);
    return false;
  } catch (e) {
    return e instanceof BadRequestException;
  }
};

test("review: status must be approved or rejected; note may be null", () => {
  assert.equal(refused(reviewDto, { status: "pending" }), true);
  assert.equal(refused(reviewDto, {}), true);
  assert.equal(refused(reviewDto, { status: "approved" }), false);
  assert.equal(refused(reviewDto, { status: "approved", note: null }), false);
  assert.equal(parseDto(reviewDto, { status: "rejected", note: null }).note, undefined);
});

test("createRequest: tier or planCode is required (both absent or null -> 400)", () => {
  assert.equal(refused(createRequestDto, {}), true);
  assert.equal(refused(createRequestDto, { tier: null, planCode: null }), true);
  assert.equal(refused(createRequestDto, { tier: "" }), true);
  assert.equal(refused(createRequestDto, { tier: 5 }), true);
  assert.equal(refused(createRequestDto, { tier: "pro", base64: ["x"] }), true);
});

test("createRequest: planCode alone (no tier) is accepted; null optionals are absent", () => {
  assert.equal(refused(createRequestDto, { planCode: "pro-1m" }), false);
  assert.equal(refused(createRequestDto, { tier: "pro", base64: "aGk=", promoCode: null }), false);
  assert.equal(parseDto(createRequestDto, { planCode: "pro-1m", tier: null }).tier, "");
});

test("settings: prices are numbers when given; null is absent", () => {
  assert.equal(refused(settingsDto, { pricePro: "9000" }), true);
  assert.equal(refused(settingsDto, { pricePro: 9000 }), false);
  assert.equal(refused(settingsDto, { cardNumber: null, pricePro: null }), false);
});
