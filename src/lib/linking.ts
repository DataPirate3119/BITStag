/** Shared, client-safe helpers for codes, QR links and how-we-met notes. */

export const HOW_WE_MET_TAGS = [
  { id: "class", label: "Class" },
  { id: "mess", label: "Mess" },
  { id: "library", label: "Library" },
  { id: "sac", label: "SAC" },
  { id: "club", label: "Club" },
  { id: "fest", label: "Fest" },
  { id: "hostel", label: "Bhawan" },
  { id: "other", label: "Somewhere else" },
] as const;
export type HowWeMetTag = (typeof HOW_WE_MET_TAGS)[number]["id"];

export function tagLabel(tag: string | null | undefined) {
  return HOW_WE_MET_TAGS.find((t) => t.id === tag)?.label ?? null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID.test(v);

/** Keep digits only; a code is exactly 6 of them. */
export function cleanCode(raw: string) {
  return raw.replace(/\D/g, "").slice(0, 6);
}

/**
 * QR contents. The code goes in the URL fragment (after #), which browsers
 * never send to the server, so it stays out of request logs.
 */
export function personQrPath(userId: string, code: string) {
  return `/link/${userId}#c=${code}`;
}
export function wingQrPath(wingId: string, code: string) {
  return `/wing/join/${wingId}#c=${code}`;
}

/**
 * Read a scanned QR. Only our own two link shapes are accepted, and only the
 * path is kept, so a scanned code can never send someone to another site.
 */
export function parseScannedQr(text: string): { path: string } | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const m = url.pathname.match(/^\/(link|wing\/join)\/([0-9a-f-]{36})\/?$/i);
  if (!m || !isUuid(m[2])) return null;
  const code = new URLSearchParams(url.hash.slice(1)).get("c") ?? "";
  if (!/^\d{6}$/.test(code)) return null;
  return { path: `/${m[1].toLowerCase()}/${m[2].toLowerCase()}#c=${code}` };
}

/** Read the code from the current page's fragment (#c=123456). */
export function codeFromHash(hash: string) {
  const c = new URLSearchParams(hash.replace(/^#/, "")).get("c") ?? "";
  return /^\d{6}$/.test(c) ? c : "";
}

export const REDEEM_ERRORS: Record<string, string> = {
  invalid: "That code didn't work. Check it with them and try again.",
  too_many: "Too many tries for now. Try again tomorrow.",
  unavailable: "You can't link with this person.",
  self: "That's your own code.",
  not_allowed: "Finish setting up your profile first.",
};

export const WING_ERRORS: Record<string, string> = {
  invalid: "That Wingtag didn't work. Check it with a wingie and try again.",
  too_many: "Too many tries for now. Try again tomorrow.",
  unavailable: "This wing isn't available any more.",
  no_hostel: "Add your bhawan to your profile first.",
  wrong_hostel: "This wing is in another bhawan. You can only join wings in your own bhawan.",
  exists: "A wing with that name already exists in your bhawan. Join it instead.",
  bad_name: "Give the wing a name of up to 40 characters.",
  name_not_allowed: "Please pick a friendlier name.",
  not_allowed: "Finish setting up your profile first.",
};
