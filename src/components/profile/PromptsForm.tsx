"use client";

import { useActionState } from "react";
import { savePrompts, type FormState } from "@/app/(main)/profile/actions";
import styles from "./profile.module.css";

const PLACEHOLDERS = ["Ask me about: the best mess food day", "Ask me about: surviving compre week", "Ask me about: my PS station"];

export function PromptsForm({ prompts }: { prompts: { position: number; body: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(savePrompts, {});
  const byPos = new Map(prompts.map((p) => [p.position, p.body]));
  return (
    <form action={action} className={styles.row}>
      {[1, 2, 3].map((n) => (
        <div key={n} className={styles.row}>
          <label htmlFor={`prompt${n}`} className="visually-hidden">Prompt {n}</label>
          <input
            id={`prompt${n}`}
            name={`prompt${n}`}
            className="input"
            maxLength={80}
            defaultValue={byPos.get(n) ?? ""}
            placeholder={PLACEHOLDERS[n - 1]}
          />
          {state.fieldErrors?.[`prompt${n}`] && <p className="error-text">{state.fieldErrors[`prompt${n}`]}</p>}
        </div>
      ))}
      <div className={styles.inline} style={{ alignItems: "center" }}>
        <button type="submit" className="btn btn-quiet btn-small" disabled={pending}>
          {pending ? "Saving…" : "Save prompts"}
        </button>
        {state.ok && !pending && <span className={styles.saved} role="status">Prompts saved</span>}
        {state.error && <span className="error-text" role="alert">{state.error}</span>}
      </div>
    </form>
  );
}
