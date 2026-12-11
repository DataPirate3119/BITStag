import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { boardJoinCode } from "@/app/(main)/share-actions";
import { CardMaker } from "@/components/share/CardMaker";
import { boardMonogram, type BoardManage, type BoardPage } from "@/lib/boards";
import { isUuid } from "@/lib/linking";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Share board card" };

async function Maker({ params }: { params: PageProps<"/boards/[id]/card">["params"] }) {
  await requireOnboarded();
  const id = (await params).id.toLowerCase();
  if (!isUuid(id)) return <p>This board isn&apos;t available.</p>;
  const supabase = await createClient();
  const [{ data: pageData }, { data: manageData }] = await Promise.all([
    supabase.rpc("board_page", { p_board: id }),
    supabase.rpc("board_manage", { p_board: id }),
  ]);
  const b = pageData as BoardPage | null;
  const m = manageData as BoardManage | null;
  if (!b || !m || b.status !== "active") {
    return (
      <p>
        Only coordinators of an active board can make its card. <Link href={`/boards/${id}`}>Back to the board</Link>
      </p>
    );
  }
  return (
    <>
      <p>
        <Link href={`/boards/${b.id}/manage`}>Back to managing {b.short_name ?? b.name}</Link>
      </p>
      <h1>Share {b.short_name ?? b.name}</h1>
      <p className="field-hint">
        A card for posters and group chats. Scanning the QR opens the board on BITStag. The join code goes on the card only if you choose.
      </p>
      <CardMaker
        base={{
          kind: "board",
          name: b.name,
          type: b.type === "department" ? "Student department" : "Club",
          monogram: boardMonogram(b.name, b.short_name),
          blurb: b.description,
        }}
        path={`/boards/${b.id}`}
        codeHash="j"
        getCode={m.join_enabled ? boardJoinCode.bind(null, b.id) : null}
        codeLabel="Put the join code on the card"
        codeWarning="Anyone who has this image can join the board until a coordinator changes the join code. Change it on the manage page if the card spreads further than you meant."
        filename="bitstag-board-card.png"
      />
      {!m.join_enabled && <p className="field-hint">Joining with a code is turned off, so the card can&apos;t carry one.</p>}
    </>
  );
}

export default function BoardCardPage(props: PageProps<"/boards/[id]/card">) {
  return (
    <Suspense fallback={<p className="field-hint">Drawing the card…</p>}>
      <Maker params={props.params} />
    </Suspense>
  );
}
