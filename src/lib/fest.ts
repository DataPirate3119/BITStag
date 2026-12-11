/** Fest mode (Phase 15): shapes and the colour checks for the admin's theme. */

export type FestState =
  | { active: false }
  | {
      active: true;
      ends_at: string;
      tagline: string | null;
      badge_label: string;
      banner: string | null;
      primary: string | null;
      accent: string | null;
      here: boolean;
    };

export type FestConfig = {
  starts_at: string | null;
  ends_at: string | null;
  tagline: string | null;
  badge_label: string | null;
  banner: string | null;
  primary: string | null;
  accent: string | null;
  flag: boolean;
  active: boolean;
  badges: number;
};

export const HEX = /^#[0-9a-f]{6}$/;

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Light theme pairs a fest colour must meet (AA for normal text). */
const GROUND = "#f7efe3";
const WHITE = "#ffffff";

export function festColourProblem(name: string, hex: string | null): string | null {
  if (!hex) return null;
  const h = hex.toLowerCase();
  if (!HEX.test(h)) return `${name} must be a colour like #b8461f.`;
  if (contrast(h, WHITE) < 4.5 || contrast(h, GROUND) < 4.5) {
    return `${name} is too light to read against white and sand. Pick a darker shade.`;
  }
  return null;
}

/** CSS that swaps the light theme's primary and accent. Inputs must pass HEX. */
export function festCss(primary: string | null, accent: string | null): string {
  const lines: string[] = [];
  if (primary && HEX.test(primary)) lines.push(`--color-primary: ${primary};`, "--color-on-primary: #ffffff;");
  if (accent && HEX.test(accent)) lines.push(`--color-accent: ${accent};`, "--color-on-accent: #ffffff;");
  if (lines.length === 0) return "";
  return `@media (prefers-color-scheme: light) { :root { ${lines.join(" ")} } }`;
}
