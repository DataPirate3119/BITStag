"use client";

import { useOptimistic, useState, useTransition } from "react";
import { setLinksHidden, setReceiveIntros, setRotateOnLink } from "@/app/(main)/link-actions";
import styles from "./linking.module.css";

const ACTIONS = { rotateOnLink: setRotateOnLink, linksHidden: setLinksHidden, receiveIntros: setReceiveIntros };

/** A checkbox setting that saves as soon as it changes. */
export function SettingSwitch({
  setting,
  value,
  title,
  description,
}: {
  setting: keyof typeof ACTIONS;
  value: boolean;
  title: string;
  description: string;
}) {
  const [on, setOn] = useOptimistic(value);
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const id = `setting-${setting}`;
  return (
    <div className={styles.setting}>
      <input
        id={id}
        type="checkbox"
        checked={on}
        onChange={(e) => {
          const next = e.target.checked;
          setError(null);
          start(async () => {
            setOn(next);
            const r = await ACTIONS[setting](next);
            if (!r.ok) setError(r.error);
          });
        }}
      />
      <label htmlFor={id}>
        <strong>{title}</strong>
        <small>{description}</small>
        {error && (
          <small className="error-text" role="alert">
            {error}
          </small>
        )}
      </label>
    </div>
  );
}
