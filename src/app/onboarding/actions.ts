"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { STUDENT_ID_REGEX, normaliseStudentId } from "@/lib/identity";

export type OnboardingState = {
  error?: string;
  fieldErrors?: Partial<Record<"name" | "studentId" | "branch" | "consent", string>>;
  values?: { name: string; studentId: string; branch: string };
};

const schema = z.object({
  name: z.string().trim().min(1, "Add your name.").max(80, "Keep it under 80 characters."),
  studentId: z
    .string()
    .transform(normaliseStudentId)
    .refine((v) => STUDENT_ID_REGEX.test(v), "Use the format on your ID card, like 2026A7PS0123P."),
  branch: z.string().regex(/^[A-D][0-9A-Z]$/, "Pick your branch."),
  consent: z.literal("on", { message: "You need to agree to the privacy notice to continue." }),
});

const SERVER_ERRORS: Record<string, OnboardingState> = {
  consent_required: { fieldErrors: { consent: "You need to agree to the privacy notice to continue." } },
  name_invalid: { fieldErrors: { name: "Add your name." } },
  student_id_invalid: { fieldErrors: { studentId: "Use the format on your ID card, like 2026A7PS0123P." } },
  branch_invalid: { fieldErrors: { branch: "Pick your branch." } },
  student_id_taken: {
    fieldErrors: {
      studentId:
        "This Student ID is already registered to another account. We've flagged it for the admin; if it's yours, email support and we'll sort it out.",
    },
  },
};

export async function completeOnboarding(_prev: OnboardingState, form: FormData): Promise<OnboardingState> {
  const raw = {
    name: String(form.get("name") ?? ""),
    studentId: String(form.get("studentId") ?? ""),
    branch: String(form.get("branch") ?? ""),
    consent: form.get("consent") ?? undefined,
  };
  const values = { name: raw.name, studentId: raw.studentId, branch: raw.branch };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: OnboardingState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof NonNullable<OnboardingState["fieldErrors"]>;
      fieldErrors[key] ??= issue.message;
    }
    return { fieldErrors, values };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("complete_onboarding", {
    p_display_name: parsed.data.name,
    p_student_id: parsed.data.studentId,
    p_branch_code: parsed.data.branch,
    p_accept_privacy: true,
  });
  if (error) return { error: "Could not save. Check your connection and try again.", values };

  const result = data as { ok: boolean; error?: string };
  if (!result.ok) {
    if (result.error === "already_onboarded") redirect("/");
    if (result.error === "not_signed_in" || result.error === "no_profile") redirect("/login");
    return { ...(SERVER_ERRORS[result.error ?? ""] ?? { error: "Could not save. Try again." }), values };
  }
  redirect("/");
}
