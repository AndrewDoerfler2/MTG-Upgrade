import type { NextFunction, Request, RequestHandler, Response, ErrorRequestHandler } from "express";
import { ApiError, httpErrors } from "./errors.js";
import { resolveSession, sessionCookieOptions, SESSION_COOKIE } from "./sessions.js";
import type { AppContext } from "./context.js";

/** Reads the session cookie for every request and sets req.viewerId when valid. */
export function attachSession(ctx: AppContext): RequestHandler {
  return (req, _res, next) => {
    const session = resolveSession(ctx.db, ctx.config.sessionSecret, req.headers.cookie);
    if (session) {
      req.viewerId = session.userId;
      req.sessionId = session.sessionId;
    }
    next();
  };
}

export const requireAuth: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.viewerId) {
    next(httpErrors.unauthenticated());
    return;
  }
  next();
};

export function setSessionCookie(res: Response, ctx: AppContext, signed: string): void {
  res.cookie(SESSION_COOKIE, signed, sessionCookieOptions(ctx.config));
}

export function clearSessionCookie(res: Response, ctx: AppContext): void {
  const { maxAge: _maxAge, ...options } = sessionCookieOptions(ctx.config);
  res.clearCookie(SESSION_COOKIE, options);
}

export function cors(allowedOrigin: string): RequestHandler {
  return (req, res, next) => {
    res.setHeader("Vary", "Origin");
    if (req.headers.origin === allowedOrigin) {
      res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

export function errorHandler(): ErrorRequestHandler {
  return (err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    const parserErr = err as { type?: string; status?: number } | undefined;
    if (parserErr && parserErr.type === "entity.too.large") {
      sendApiError(res, httpErrors.payloadTooLarge());
      return;
    }
    if (parserErr && parserErr.type === "entity.parse.failed") {
      sendApiError(res, httpErrors.invalidJson());
      return;
    }
    // Log server-side only. The client gets a generic message, never a stack.
    console.error(`[error] ${req.method} ${req.originalUrl}:`, err);
    res.status(500).json({ error: { code: "internal_error", message: "Something went wrong" } });
  };
}

function sendApiError(res: Response, err: ApiError): void {
  res.status(err.status).json({ error: { code: err.code, message: err.message } });
}
