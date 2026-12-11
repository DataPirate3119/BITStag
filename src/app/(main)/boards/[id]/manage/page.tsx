import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AnnouncementForm } from "@/components/boards/AnnouncementForm";
import { ManageTools } from "@/components/boards/ManageTools";
import list from "@/components/linking/linking.module.css";
import type { BoardManage, BoardPage } from "@/lib/boards";
import { isUuid } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Manage board" };

async function Manage({ params }: { params: PageProps<"/boards/[id]/manage">["params"] }) {
  const me = await requireOnboarded();
  const id = (await params).id.toLowerCase();
  if (!isUuid(id)) return <p>This board isn&apos;t available.</p>;
  const supabase = await createClient();
  const [{ data: pageData }, { data: manageData, error }] = await Promise.all([
    supabase.rpc("board_page", { p_board: id }),
    supabase.rpc("board_manage", { p_board: id }),
  ]);
  if (error) console.error("[boards] board_manage failed", error);
  const b = pageData as BoardPage | null;
  const m = manageData as BoardManage | null;
  if (!b || !m) {
    return (
      <p>
        Only this board&apos;s coordinators can manage it. <Link href={`/boards/${id}`}>Back to the board</Link>
      </p>
    );
  }
  return (
    <>
      <p>
        <Link href={`/boards/${b.id}`}>Back to {b.name}</Link>
      </p>
      <h1>Manage {b.short_name ?? b.name}</h1>
      <p className={list.lead}>You&apos;re {m.my_role === "founder" ? "the founder" : "a coordinator"} of this board.</p>

      <section className={list.section} aria-labelledby="m-post">
        <h2 id="m-post">New announcement</h2>
        <AnnouncementForm board={b.id} />
      </section>

      <ManageTools board={b.id} m={m} meId={me.id} shortName={b.short_name ?? ""} description={b.description ?? ""} />
    </>
  );
}

export default function ManagePage({ params }: PageProps<"/boards/[id]/manage">) {
  return (
    <Suspense fallback={<p className="field-hint">Loading…</p>}>
      <Manage params={params} />
    </Suspense>
  );
}
