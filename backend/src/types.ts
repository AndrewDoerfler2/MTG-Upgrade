declare global {
  namespace Express {
    interface Request {
      /** Set by session middleware when a valid mtg_session cookie is present. */
      viewerId?: string;
      sessionId?: string;
    }
  }
}

export {};
