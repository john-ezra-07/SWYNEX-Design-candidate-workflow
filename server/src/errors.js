/**
 * Domain error classes and centralized Express error-handling middleware.
 */

export class AppError extends Error {
  constructor(statusCode, code, message, details = {}) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
    };
  }
}

export function notFoundHandler(req, _res, next) {
  next(
    new AppError(404, "ENDPOINT_NOT_FOUND", `Route '${req.method} ${req.originalUrl}' was not found.`)
  );
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json(err.toJSON());
  }

  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      error: {
        code: "INVALID_JSON",
        message: "Request body must be valid JSON.",
        details: {},
      },
    });
  }

  console.error("[Unhandled Server Error]", err);
  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected server error occurred.",
      details: {},
    },
  });
}
