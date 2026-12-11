import type { Metadata } from "next";
import { Suspense } from "react";
import { QrScanner } from "@/components/linking/QrScanner";
import { requireOnboarded } from "@/lib/session";

export const metadata: Metadata = { title: "Scan" };

async function Scan() {
  await requireOnboarded();
  return (
    <>
      <h1>Scan a QR</h1>
      <QrScanner />
    </>
  );
}

export default function ScanPage() {
  return (
    <Suspense fallback={<p className="field-hint">Starting…</p>}>
      <Scan />
    </Suspense>
  );
}
