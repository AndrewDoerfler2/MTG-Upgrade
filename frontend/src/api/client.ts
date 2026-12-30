// The single typed client for the backend API. Every network call the frontend makes goes
// through this module, so a contract mismatch shows up here first.
import type {
  CardDetail,
  CardSearchResult,
  Deck,
  DeckInput,
  FriendRequest,
  FriendsResponse,
  IdentifyResponse,
  TableState,
  User,
  UserProfile,
  UserSummary
} from "./types";

export const API_BASE = "/api";

export type ApiErrorBody = {
  error?: { code?: string; message?: string };
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** Registered once by the auth provider. Called on any 401 unless the request opts out. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  /** Used by the session check so a logged-out visitor on /login is not redirected in a loop. */
  skipAuthRedirect?: boolean;
};

/** Reads the error envelope `{ error: { code, message } }`, falling back to the HTTP status. */
export async function parseApiError(response: Response): Promise<ApiError> {
  let body: ApiErrorBody | null = null;
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    body = null;
  }
  const code = body?.error?.code ?? defaultCodeForStatus(response.status);
  const message =
    body?.error?.message ?? (response.statusText || `Request failed (${response.status})`);
  return new ApiError(response.status, code, message);
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case 401:
      return "unauthenticated";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 422:
      return "validation_failed";
    case 429:
      return "rate_limited";
    case 501:
      return "not_implemented";
    default:
      return "unknown";
  }
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    // Let the browser set the multipart boundary; do not set Content-Type here.
    body = options.form;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body,
    credentials: "include",
    signal: options.signal
  });

  if (response.status === 401 && !options.skipAuthRedirect) {
    unauthorizedHandler?.();
  }
  if (!response.ok) {
    throw await parseApiError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

const enc = encodeURIComponent;

export const api = {
  auth: {
    discordLoginUrl: (): string => `${API_BASE}/auth/discord/login`,
    devLogin: (username: string) =>
      request<User>("/auth/dev-login", { method: "POST", json: { username } }),
    logout: () => request<void>("/auth/logout", { method: "POST" }),
    /** Starts Discord linking. The endpoint answers with a redirect, so we submit a real form. */
    startDiscordLink(): void {
      const form = document.createElement("form");
      form.method = "POST";
      form.action = `${API_BASE}/me/discord/link`;
      document.body.appendChild(form);
      form.submit();
    }
  },

  me: {
    get: (options: { skipAuthRedirect?: boolean; signal?: AbortSignal } = {}) =>
      request<User>("/me", options),
    update: (patch: { displayName?: string; bio?: string; username?: string }) =>
      request<User>("/me", { method: "PATCH", json: patch }),
    unlinkDiscord: () => request<void>("/me/discord", { method: "DELETE" })
  },

  users: {
    get: (username: string, signal?: AbortSignal) =>
      request<UserProfile>(`/users/${enc(username)}`, { signal }),
    search: (q: string, signal?: AbortSignal) =>
      request<UserSummary[]>(`/users/search?q=${enc(q)}`, { signal })
  },

  decks: {
    create: (input: DeckInput) => request<Deck>("/decks", { method: "POST", json: input }),
    get: (id: string, signal?: AbortSignal) => request<Deck>(`/decks/${enc(id)}`, { signal }),
    update: (id: string, input: DeckInput) =>
      request<Deck>(`/decks/${enc(id)}`, { method: "PUT", json: input }),
    remove: (id: string) => request<void>(`/decks/${enc(id)}`, { method: "DELETE" })
  },

  friends: {
    list: (signal?: AbortSignal) => request<FriendsResponse>("/friends", { signal }),
    sendRequest: (username: string) =>
      request<FriendRequest>("/friends/requests", { method: "POST", json: { username } }),
    accept: (requestId: string) =>
      request<UserSummary>(`/friends/requests/${enc(requestId)}/accept`, { method: "POST" }),
    /** Cancel (sender) or decline (recipient). */
    deleteRequest: (requestId: string) =>
      request<void>(`/friends/requests/${enc(requestId)}`, { method: "DELETE" }),
    unfriend: (userId: string) => request<void>(`/friends/${enc(userId)}`, { method: "DELETE" })
  },

  blocks: {
    list: (signal?: AbortSignal) => request<UserSummary[]>("/blocks", { signal }),
    block: (username: string) =>
      request<void>("/blocks", { method: "POST", json: { username } }),
    unblock: (userId: string) => request<void>(`/blocks/${enc(userId)}`, { method: "DELETE" })
  },

  cards: {
    search: (q: string, limit: number, signal?: AbortSignal) =>
      request<CardSearchResult[]>(`/cards/search?q=${enc(q)}&limit=${limit}`, { signal }),
    get: (scryfallId: string, signal?: AbortSignal) =>
      request<CardDetail>(`/cards/${enc(scryfallId)}`, { signal }),
    identify: (image: Blob, filename = "frame.jpg") => {
      const form = new FormData();
      form.append("image", image, filename);
      return request<IdentifyResponse>("/cards/identify", { method: "POST", form });
    }
  },

  tables: {
    create: (name: string, maxSeats: number) =>
      request<TableState>("/tables", { method: "POST", json: { name, maxSeats } }),
    get: (id: string, signal?: AbortSignal) => request<TableState>(`/tables/${enc(id)}`, { signal }),
    /** The response body is not part of the contract, so callers re-fetch state afterwards. */
    join: (id: string) => request<unknown>(`/tables/${enc(id)}/join`, { method: "POST" }),
    invite: (id: string, username: string) =>
      request<unknown>(`/tables/${enc(id)}/invite`, { method: "POST", json: { username } }),
    leave: (id: string) => request<void>(`/tables/${enc(id)}/leave`, { method: "POST" })
  }
};

/** Builds the absolute WebSocket URL for a table, using the page origin so the Vite proxy applies. */
export function tableSocketUrl(id: string, loc: Location = window.location): string {
  const protocol = loc.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${loc.host}${API_BASE}/tables/${enc(id)}/ws`;
}
