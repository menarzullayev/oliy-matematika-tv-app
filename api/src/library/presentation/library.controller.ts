import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtGuard } from "../../auth/presentation/jwt.guard";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { LibraryService } from "../application/library.service";

@UseGuards(JwtGuard)
@Controller("library")
export class LibraryController {
  constructor(private readonly svc: LibraryService) {}

  @Get("problems")
  search(@Query("q") q?: string, @Query("topic") topic?: string, @Query("page") page?: string) {
    return this.svc.search(q, topic, Number(page) || 1);
  }

  @Post("problems")
  suggest(@Req() req: { user: { sub: string } }, @Body() b: unknown) {
    return this.svc.suggest(req.user.sub, b);
  }
}

@UseGuards(JwtGuard, RolesGuard)
@Roles("admin", "superadmin")
@Controller("admin/library")
export class LibraryAdminController {
  constructor(private readonly svc: LibraryService) {}

  @Get("problems")
  list(@Query("status") status?: string) {
    return this.svc.adminList(status);
  }

  @Patch("problems/:id")
  review(@Req() req: { user: { sub: string } }, @Param("id") id: string, @Body() b: unknown) {
    return this.svc.review(req.user.sub, id, b);
  }
}
