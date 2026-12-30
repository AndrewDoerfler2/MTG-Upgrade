import type { FriendRequest, Relationship } from "../api/types";

/** Short label for a profile's relationship to the viewer. */
export function relationshipLabel(relationship: Relationship): string {
  switch (relationship) {
    case "self":
      return "This is you";
    case "friend":
      return "Friends";
    case "pending_outgoing":
      return "Friend request sent";
    case "pending_incoming":
      return "Wants to be friends";
    case "none":
      return "Not connected";
  }
}

/** Finds the pending request between the viewer and another user, in one direction if given. */
export function findRequestWith(
  requests: FriendRequest[],
  userId: string,
  direction?: FriendRequest["direction"]
): FriendRequest | undefined {
  return requests.find(
    (r) => r.user.id === userId && (direction === undefined || r.direction === direction)
  );
}

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,24}$/;

/** Returns an error message for an invalid username, or null when it is valid. */
export function usernameError(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "Enter a username.";
  if (!USERNAME_PATTERN.test(trimmed)) {
    return "Usernames are 3-24 characters: letters, numbers and underscores.";
  }
  return null;
}
