"use client";

import { useActionState } from "react";
import { updateBasics, type FormState } from "@/app/(main)/profile/actions";
import type { VisibilityMap } from "@/lib/profile-fields";
import type { MyProfile } from "@/lib/session";
import { VisibilityToggle } from "./VisibilityToggle";
import styles from "./profile.module.css";

type Props = {
  profile: MyProfile;
  visibility: VisibilityMap;
  branches: { code: string; name: string }[];
  hostels: { id: string; name: string }[];
};

function Row({ id, label, hint, error, vis, children }: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  vis?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.row}>
      <div className={styles.rowHead}>
        <label htmlFor={id} className="field-label">{label}</label>
        {vis}
      </div>
      {children}
      {hint && <p className="field-hint">{hint}</p>}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}

export function BasicsForm({ profile, visibility, branches, hostels }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateBasics, {});
  const fe = state.fieldErrors ?? {};
  const v = (field: keyof VisibilityMap, label: string) => (
    <VisibilityToggle field={field} value={visibility[field]} label={label} />
  );

  return (
    <form action={action} className={styles.section} id="about">
      <div className={styles.sectionHead}>
        <h2>About you</h2>
      </div>

      <Row id="display_name" label="Name" error={fe.display_name} vis={v("name", "name")}>
        <input id="display_name" name="display_name" className="input" defaultValue={profile.display_name} maxLength={80} required />
      </Row>

      <Row id="student_id" label="Student ID" hint="Set at sign-up. Email support if it's wrong." vis={v("student_id", "Student ID")}>
        <input id="student_id" className="input" value={profile.student_id ?? ""} readOnly aria-readonly="true" />
      </Row>

      <Row id="branch_code" label="Branch" error={fe.branch_code} vis={v("branch", "branch")}>
        <select id="branch_code" name="branch_code" className="select" defaultValue={profile.branch_code ?? ""}>
          {branches.map((b) => (
            <option key={b.code} value={b.code}>{b.name} ({b.code})</option>
          ))}
        </select>
      </Row>

      <div className={styles.grid2}>
        <Row id="hostel_id" label="Bhawan" error={fe.hostel_id} vis={v("hostel", "bhawan")}>
          <select id="hostel_id" name="hostel_id" className="select" defaultValue={profile.hostel_id ?? ""}>
            <option value="">Not set</option>
            {hostels.map((h) => (
              <option key={h.id} value={h.id}>{h.name}</option>
            ))}
          </select>
        </Row>
        <Row id="room_number" label="Room" error={fe.room_number} vis={v("room_number", "room number")}>
          <input id="room_number" name="room_number" className="input" defaultValue={profile.room_number ?? ""} maxLength={10} inputMode="numeric" />
        </Row>
      </div>

      <div className={styles.grid2}>
        <Row id="cgpa" label="CGPA" error={fe.cgpa} vis={v("cgpa", "CGPA")}>
          <input id="cgpa" name="cgpa" className="input" defaultValue={profile.cgpa ?? ""} inputMode="decimal" placeholder="Optional" />
        </Row>
        <Row id="birthday" label="Birthday" hint="Others only ever see the day and month." error={fe.birthday} vis={v("birthday", "birthday")}>
          <input id="birthday" name="birthday" type="date" className="input" defaultValue={profile.birthday ?? ""} />
        </Row>
      </div>

      <Row id="hometown" label="Hometown" error={fe.hometown} vis={v("hometown", "hometown")}>
        <input id="hometown" name="hometown" className="input" defaultValue={profile.hometown ?? ""} maxLength={80} />
      </Row>

      <div className={styles.inline} style={{ alignItems: "center" }}>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </button>
        {state.ok && !pending && <span className={styles.saved} role="status">Changes saved</span>}
        {state.error && <span className="error-text" role="alert">{state.error}</span>}
      </div>
    </form>
  );
}
