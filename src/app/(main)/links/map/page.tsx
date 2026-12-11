import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ConnectionTabs } from "@/components/graph/ConnectionTabs";
import { Constellation } from "@/components/graph/Constellation";
import linking from "@/components/linking/linking.module.css";
import type { ConstellationData } from "@/lib/graph";
import { requireOnboarded } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Constellation" };

async function MapBody({
  searchParams,
}: {
  searchParams: PageProps<"/links/map">["searchParams"];
}) {
  await requireOnboarded();
  const sp = await searchParams;
  const more = sp.more === "1";
  const supabase = await createClient();
  const [{ data, error }, branches, hostels] = await Promise.all([
    supabase.rpc("constellation", { p_limit: more ? 600 : 200 }),
    supabase.from("branches").select("code, name"),
    supabase.from("hostels").select("id, name"),
  ]);
  if (error) throw new Error("Could not load your constellation");
  const map = data as ConstellationData | null;
  const branchNames = Object.fromEntries(
    (branches.data ?? []).map((b) => [b.code as string, b.name as string]),
  );
  const hostelNames = Object.fromEntries(
    (hostels.data ?? []).map((h) => [h.id as string, h.name as string]),
  );

  return (
    <>
      <h1>Constellation</h1>
      <ConnectionTabs current="/links/map" />
      {!map || map.nodes.length <= 1 ? (
        <section className={linking.section}>
          <p>
            Your constellation appears once you have links. Open{" "}
            <Link href="/tag">My BITStag</Link> and scan someone&apos;s QR to
            start one.
          </p>
        </section>
      ) : (
        <>
          <p className={linking.lead}>
            You in the middle, your links around you, and their links further
            out. Tap a dot to see who it is.
          </p>
          <Constellation
            data={map}
            branchNames={branchNames}
            hostelNames={hostelNames}
          />
          {map.truncated && !more && (
            <p style={{ marginTop: "var(--space-4)" }}>
              Showing {map.nodes.length} of {map.total} people.{" "}
              <Link href="/links/map?more=1">Show more</Link>
            </p>
          )}
        </>
      )}
    </>
  );
}

export default function MapPage({ searchParams }: PageProps<"/links/map">) {
  return (
    <Suspense
      fallback={<p className="field-hint">Drawing your constellation…</p>}
    >
      <MapBody searchParams={searchParams} />
    </Suspense>
  );
}
