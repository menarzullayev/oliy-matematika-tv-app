// A real Nest app with the real AllExceptionsFilter and the requestId middleware, and routes that fail in the
// ways the log test needs. Decorators are applied by hand so the test files stay .mjs.
import "reflect-metadata";
import {
  BadRequestException,
  Controller,
  Get,
  Injectable,
  Module,
  UseGuards,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AllExceptionsFilter } from "../../src/common/exception.filter.ts";
import { requestId } from "../../src/common/request-id.ts";

export const USER_ID = "user-42";

// Sets req.user the way JwtGuard does.
class FakeJwtGuard {
  canActivate(ctx) {
    ctx.switchToHttp().getRequest().user = { sub: USER_ID };
    return true;
  }
}
Injectable()(FakeJwtGuard);

class FixtureController {
  fail() {
    throw new Error("boom: internal detail");
  }
  badRequest() {
    throw new BadRequestException("bad request text");
  }
}
{
  const failDesc = Object.getOwnPropertyDescriptor(FixtureController.prototype, "fail");
  Get("fail")(FixtureController.prototype, "fail", failDesc);
  UseGuards(FakeJwtGuard)(FixtureController.prototype, "fail", failDesc);
  Object.defineProperty(FixtureController.prototype, "fail", failDesc);
  const badDesc = Object.getOwnPropertyDescriptor(FixtureController.prototype, "badRequest");
  Get("bad-request")(FixtureController.prototype, "badRequest", badDesc);
  Object.defineProperty(FixtureController.prototype, "badRequest", badDesc);
}
Controller("fixture")(FixtureController);

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- the Nest decorator is applied below, by hand
class FixtureModule {}
Module({ controllers: [FixtureController] })(FixtureModule);

/** Starts the app on a free port; returns its base URL and a close function. */
export async function startFailingApp({ report } = {}) {
  const app = await NestFactory.create(FixtureModule, { logger: false });
  app.use(requestId);
  app.useGlobalFilters(new AllExceptionsFilter(report));
  await app.listen(0, "127.0.0.1");
  return { base: await app.getUrl(), close: () => app.close() };
}
