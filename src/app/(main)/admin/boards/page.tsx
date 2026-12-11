import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminBoards } from "@/components/boards/AdminBoards";
import styles from "@/components/linking/linking.module.css";
import type { AdminBoard } from "@/lib/boards";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Boards" };

async function List() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_board_list");
  if (error) {
    console.error("[admin] admin_board_list failed", error);
    return <p className="error-text">Couldn&apos;t load boards. Refresh to try again.</p>;
  }
  if (data === null) return <p className="field-hint">Only admins can manage boards.</p>;
  return <AdminBoards boards={data as AdminBoard[]} />;
}

export default function AdminBoardsPage() {
  return (
    <>
      <h1>Boards</h1>
      <p className={styles.lead}>
        Each club and department claims its board with a secret key. Issue a key, send it privately to the club&apos;s
        coordinators, and they claim the board from its page. The first to claim becomes its founder.
      </p>
      <Suspense fallback={<p className="field-hint">Loading…</p>}>
        <List />
      </Suspense>
    </>
  );
}
