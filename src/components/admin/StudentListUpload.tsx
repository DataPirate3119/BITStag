"use client";

import { useActionState } from "react";
import {
  importStudentList,
  type ImportSummary,
} from "@/app/(main)/admin/admin-actions";
import styles from "@/components/linking/linking.module.css";

export function StudentListUpload() {
  const [state, action, pending] = useActionState<
    ImportSummary | null,
    FormData
  >(importStudentList, null);
  return (
    <form action={action} className={styles.form}>
      <label>
        Student list (CSV with student_id, name and email columns)
        <input type="file" name="file" accept=".csv,text/csv" required />
      </label>
      <button className="btn btn-primary" type="submit" disabled={pending}>
        {pending ? "Uploading…" : "Upload student list"}
      </button>
      <div aria-live="polite">
        {state?.ok === false && <p className={styles.danger}>{state.error}</p>}
        {state?.ok && (
          <p className={styles.status}>
            Saved {state.saved} of {state.received} rows ({state.skipped}{" "}
            skipped as invalid or duplicate). {state.onList} students are on the
            list now. {state.autoVerified} waiting people were verified
            automatically; {state.stillOpen} still need you.
          </p>
        )}
      </div>
    </form>
  );
}
