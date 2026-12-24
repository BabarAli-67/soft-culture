import type { ComponentProps } from "react";

const INPUT =
  "w-full rounded-2xl bg-milk px-4 py-3 text-base text-ink ring-1 ring-ink/20 placeholder:text-ink/60 focus:outline-2 focus:outline-offset-2 focus:outline-bark aria-invalid:ring-2 aria-invalid:ring-[#9b2c1a]";

type FieldProps = { id: string; label: string; hint?: string; error?: string } & (
  | ({ multiline?: false } & Omit<ComponentProps<"input">, "id">)
  | ({ multiline: true } & Omit<ComponentProps<"textarea">, "id">)
);

/** A labelled input whose hint and error are read out along with it. */
export function Field({ id, label, hint, error, multiline, ...props }: FieldProps) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const shared = { id, "aria-invalid": Boolean(error), "aria-describedby": described, className: INPUT };
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-bold">
        {label}
      </label>
      {multiline ? (
        <textarea {...(props as ComponentProps<"textarea">)} {...shared} rows={3} />
      ) : (
        <input {...(props as ComponentProps<"input">)} {...shared} />
      )}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-ink/70">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm font-semibold text-[#9b2c1a]">
          {error}
        </p>
      )}
    </div>
  );
}
