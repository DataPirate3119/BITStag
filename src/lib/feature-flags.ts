/** Feature flag keys, mirroring public.feature_flags. Flip them in the admin area, not in code. */
export const FEATURE_FLAGS = [
  "suggestions",
  "intro_requests",
  "wanted",
  "checkin_status",
  "boards",
  "board_events",
  "board_chat",
  "fest_mode",
] as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
export type FlagMap = Record<FeatureFlag, boolean>;

/** Turns rows from public.feature_flags into a map; unknown or missing flags are off. */
export function toFlagMap(rows: { key: string; enabled: boolean }[]): FlagMap {
  const map = Object.fromEntries(FEATURE_FLAGS.map((f) => [f, false])) as FlagMap;
  for (const row of rows) {
    if ((FEATURE_FLAGS as readonly string[]).includes(row.key)) map[row.key as FeatureFlag] = row.enabled;
  }
  return map;
}
