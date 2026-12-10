/**
 * Client-side mirrors of the identity rules. The database is the authority
 * (private.email_domain_allowed, private.check_student_id, app_settings); these
 * only give instant feedback in forms.
 */
export const ALLOWED_EMAIL_DOMAINS = ["pilani.bits-pilani.ac.in"] as const;

/** Default Student ID format; the live value is app_settings.student_id_regex. */
export const STUDENT_ID_REGEX = /^20\d{2}[A-D][0-9A-Z][0-9A-Z]{2}\d{4}P$/;

export function isAllowedEmail(email: string, domains: readonly string[] = ALLOWED_EMAIL_DOMAINS): boolean {
  const match = /^[^@\s]+@([^@\s]+)$/.exec(email.trim());
  if (!match) return false;
  return domains.some((d) => d.toLowerCase() === match[1].toLowerCase());
}

export function normaliseStudentId(input: string): string {
  return input.trim().toUpperCase();
}

export function isValidStudentId(input: string, regex: RegExp = STUDENT_ID_REGEX): boolean {
  return regex.test(normaliseStudentId(input));
}

/** Branch code inside a Student ID: "A7" in 2026A7PS0123P, "B4" (then "A7") in 2026B4A70123P. */
export function branchCodesFromStudentId(input: string): string[] {
  const id = normaliseStudentId(input);
  if (!isValidStudentId(id)) return [];
  const first = id.slice(4, 6);
  const second = id.slice(6, 8);
  return second === "PS" ? [first] : [first, second];
}
