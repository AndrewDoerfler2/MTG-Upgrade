import { z } from "zod";
import { httpErrors } from "./errors.js";

export const USERNAME_RE = /^[A-Za-z0-9_]{3,24}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const USERNAME_MESSAGE = "Username must be 3-24 characters using only letters, numbers, and underscores";

export const usernameSchema = z.string().regex(USERNAME_RE, USERNAME_MESSAGE);
const displayNameSchema = z.string().trim().min(1, "Display name cannot be empty").max(40, "Display name must be 40 characters or fewer");
const uuidSchema = z.string().regex(UUID_RE, "Must be a card id (UUID)");

export const devLoginSchema = z.object({ username: usernameSchema });

export const patchMeSchema = z.object({
  displayName: displayNameSchema.optional(),
  bio: z.string().max(280, "Bio must be 280 characters or fewer").optional(),
  username: usernameSchema.optional(),
});

export const usernameBodySchema = z.object({ username: usernameSchema });

export const createTableSchema = z.object({
  name: z.string().trim().min(1, "Table name cannot be empty").max(60),
  maxSeats: z.number().int("maxSeats must be a whole number").min(2).max(8),
});

export const setLifeSchema = z.object({
  life: z.number().int("Life must be a whole number").min(-999).max(999),
});

export const wsMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("set_life"), life: z.number().int().min(-999).max(999) }),
]);

const deckCardSchema = z.object({
  name: z.string().trim().min(1, "Card name cannot be empty").max(200),
  scryfallId: uuidSchema.nullish(),
  quantity: z.number().int().min(1).max(999),
  section: z.enum(["mainboard", "sideboard", "commander", "maybeboard"]),
});

export const deckBodySchema = z.object({
  name: z.string().trim().min(1, "Deck name cannot be empty").max(80),
  format: z.string().trim().min(1).max(32).transform((s) => s.toLowerCase()),
  visibility: z.enum(["public", "friends", "private"]),
  description: z.string().max(2000).optional().default(""),
  cards: z
    .array(deckCardSchema)
    .max(500, "A deck can have at most 500 entries")
    .refine((cards) => cards.reduce((sum, c) => sum + c.quantity, 0) <= 1000, {
      message: "A deck can have at most 1000 cards in total",
    }),
});

export const cardSearchQuerySchema = z.object({
  q: z.string().trim().max(120).default(""),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const scryfallIdSchema = uuidSchema;

/** Parses a value with a zod schema or throws a 422 ApiError with the first issue. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue && issue.path.length > 0 ? issue.path.join(".") : "body";
    throw httpErrors.validation(issue ? `${field}: ${issue.message}` : "Invalid request");
  }
  return result.data;
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}
