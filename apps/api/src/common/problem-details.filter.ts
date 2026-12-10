import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";

/** Renders every error as RFC 7807 application/problem+json with a stable `code`. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly log = new Logger("Errors");

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw = exception instanceof HttpException ? exception.getResponse() : undefined;
    const body = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

    if (status >= 500) this.log.error(exception instanceof Error ? exception.stack : String(exception));

    const title = HttpStatus[status]?.replace(/_/g, " ").toLowerCase() ?? "error";
    const detail =
      status >= 500 && !(exception instanceof HttpException)
        ? "Internal server error"
        : (Array.isArray(body.message) ? body.message.join("; ") : (body.message as string | undefined)) ??
          (typeof raw === "string" ? raw : title);

    res
      .status(status)
      .type("application/problem+json")
      .json({
        type: "about:blank",
        title,
        status,
        detail,
        code: (body.code as string | undefined) ?? defaultCode(status),
        ...(body.errors ? { errors: body.errors } : {}),
      });
  }
}

function defaultCode(status: number): string {
  return (
    { 400: "BAD_REQUEST", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "CONFLICT" } as Record<number, string>
  )[status] ?? (status >= 500 ? "INTERNAL_ERROR" : "ERROR");
}
