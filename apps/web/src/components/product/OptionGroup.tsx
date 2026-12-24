"use client";

import { useId } from "react";
import type { Product } from "@sc/shared";
import { formatPkr } from "@/lib/format";
import type { Selection } from "./selection";

type Group = Product["groups"][number];

const extra = (paisa: number) => (paisa > 0 ? `+ ${formatPkr(paisa)}` : "Free");

/**
 * One add-on group. A single choice is a radio set, several choices are
 * checkboxes, and a stepper — Single, Double — is a row of radios that reads
 * as one control. All three are real form controls, so the keyboard and screen
 * readers get the behaviour they expect without any help from us.
 */
export function OptionGroup({
  group,
  chosen,
  selection,
  waiting,
  onPick,
}: {
  group: Group;
  chosen: string | undefined;
  selection: Selection;
  waiting: boolean;
  onPick: (optionId: string) => void;
}) {
  const name = useId();
  const errorId = `${name}-missing`;
  const multi = group.type === "MULTI";
  const stepper = group.type === "STEPPER";

  return (
    <fieldset className="mt-8" aria-describedby={waiting ? errorId : undefined}>
      <legend className="eyebrow text-bark">
        {group.name}
        {group.required ? <span className="text-mocha"> · required</span> : multi ? <span className="text-ink/65"> · up to {group.max}</span> : null}
      </legend>

      <div className={`mt-3 flex flex-wrap gap-2 ${stepper ? "rounded-full p-1 ring-1 ring-ink/10" : ""}`}>
        {group.options.map((option) => {
          const picked = multi ? selection.includes(option.id) : chosen === option.id;
          return (
            <label
              key={option.id}
              className={`flex cursor-pointer items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold transition-colors duration-300 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-caramel ${
                option.isAvailable ? "" : "cursor-not-allowed opacity-45"
              } ${picked ? "bg-ink text-crema" : "text-ink/75 ring-1 ring-ink/15 hover:text-ink hover:ring-ink/40"}`}
            >
              <input
                type={multi ? "checkbox" : "radio"}
                name={multi ? `${name}-${option.id}` : name}
                value={option.id}
                checked={picked}
                disabled={!option.isAvailable}
                onChange={() => onPick(option.id)}
                className="sr-only"
              />
              <span>{option.name}</span>
              <span className={picked ? "text-crema/75" : "text-ink/65"}>
                {option.isAvailable ? extra(option.pricePaisa) : "Unavailable"}
              </span>
            </label>
          );
        })}
      </div>

      {waiting && (
        <p id={errorId} className="mt-2 text-sm font-semibold text-mocha">
          Pick {group.min > 1 ? `at least ${group.min}` : "one"} to carry on.
        </p>
      )}
    </fieldset>
  );
}
