"use client";

import { useState } from "react";
import { ReportForm } from "@/components/safety/ReportForm";
import { linkDomain, type PinnedLink } from "@/lib/boards";
import styles from "./boards.module.css";

/** A board's pinned links. They open outside the app, and each can be reported. */
export function PinnedLinks({ links, boardName }: { links: PinnedLink[]; boardName: string }) {
  const [reporting, setReporting] = useState<string | null>(null);
  return (
    <ul className={styles.pins}>
      {links.map((l) => (
        <li key={l.id} className={styles.pin}>
          <div>
            <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">
              {l.title}
            </a>
            <div className={styles.pinDomain}>{linkDomain(l.url)}</div>
            {reporting === l.id && <ReportForm kind="pinned_link" target={l.id} name={boardName} onClose={() => setReporting(null)} />}
          </div>
          {reporting !== l.id && (
            <button type="button" className="btn btn-quiet btn-small" onClick={() => setReporting(l.id)} aria-label={`Report ${l.title}`}>
              Report
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
