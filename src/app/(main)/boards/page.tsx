import type { Metadata } from "next";
import { Suspense } from "react";
import { BoardDirectory } from "@/components/boards/BoardDirectory";
import styles from "@/components/linking/linking.module.css";
import type { BoardSummary } from "@/lib/boards";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Boards" };

async function Boards() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_boards");
  if (error) {
    console.error("[boards] list_boards failed", error);
    return <p className="error-text">Couldn&apos;t load boards. Refresh to try again.</p>;
  }
  const boards = (data ?? []) as BoardSummary[];
  if (boards.length === 0) return <p className="field-hint">No boards yet. They appear here once the BITStag team adds them.</p>;
  return <BoardDirectory boards={boards} />;
}

export default function BoardsPage() {
  return (
    <>
      <h1>Boards</h1>
      <p className={styles.lead}>Follow clubs and departments for their announcements. Join with a code from a coordinator.</p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <Boards />
      </Suspense>
    </>
  );
}
