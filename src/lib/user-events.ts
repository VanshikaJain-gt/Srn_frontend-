import type { User } from "@/services/auth.service";

/**
 * Same-tab notification that the signed-in user's profile changed (name, photo),
 * so shared UI such as the dashboard sidebar refreshes without a reload.
 */
const USER_UPDATED = "srn:user-updated";

export function notifyUserUpdated(user: User) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<User>(USER_UPDATED, { detail: user }));
}

export function onUserUpdated(listener: (user: User) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<User>).detail);
  window.addEventListener(USER_UPDATED, handler);
  return () => window.removeEventListener(USER_UPDATED, handler);
}
