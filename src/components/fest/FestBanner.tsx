import { festCss, type FestState } from "@/lib/fest";
import { createClient } from "@/lib/supabase/server";
import { FestHere } from "./FestHere";
import styles from "./fest.module.css";

/**
 * While a fest is on: the admin's colours for the light theme, and a strip
 * with the tagline, banner line and the "I'm here" switch. Nothing otherwise.
 */
export async function FestBanner() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fest_state");
  if (error || !data) return null;
  const f = data as FestState;
  if (!f.active) return null;
  const css = festCss(f.primary, f.accent);
  return (
    <>
      {/* Colours are checked as #rrggbb in the database and again in festCss. */}
      {css && <style>{css}</style>}
      <section className={styles.strip} aria-label="Fest">
        <span className={styles.bunting} aria-hidden="true" />
        <div className={styles.text}>
          {f.tagline && <p className={styles.tagline}>{f.tagline}</p>}
          {f.banner && <p className={styles.banner}>{f.banner}</p>}
        </div>
        <FestHere here={f.here} label={f.badge_label} />
      </section>
    </>
  );
}
