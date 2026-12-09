import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { map, Observable } from "rxjs";

/** Barcha javoblarni { status_code, data, message } konvertiga o'raydi */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = ctx.switchToHttp().getResponse<{ statusCode?: number }>();
    return next
      .handle()
      .pipe(map((data: unknown) => ({ status_code: res.statusCode ?? 200, data, message: "OK" })));
  }
}
