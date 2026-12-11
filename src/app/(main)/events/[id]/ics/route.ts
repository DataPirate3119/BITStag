import { NextResponse } from "next/server";
import { eventIcs, type EventDetail } from "@/lib/boards";
import { isUuid } from "@/lib/linking";
import { createClient } from "@/lib/supabase/server";

/** Calendar file for one event, for whoever may see the event. */
export async function GET(request: Request, ctx: RouteContext<"/events/[id]/ics">) {
  const id = (await ctx.params).id.toLowerCase();
  if (!isUuid(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_event", { p_event: id });
  const e = data as EventDetail | null;
  if (!e) return new NextResponse("Not found", { status: 404 });
  const url = new URL(`/events/${e.id}`, request.url).toString();
  return new NextResponse(eventIcs(e, e.board.name, url), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="bitstag-event.ics"`,
      "cache-control": "private, no-store",
    },
  });
}
