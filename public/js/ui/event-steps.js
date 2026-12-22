/* js/ui/event-steps.js: the step bar for adding an event, like the deployed version's form tabs.
   Start (upload, describe or fill yourself) → Event → Audience → Needs and offers. Steps already filled get a tick;
   steps with something missing show how many. On an existing event the Start step is left out. */
import { esc } from "../lib/util.js";
import { icon } from "./icons.js";

export const EVENT_STEPS = ["Start", "Event", "Audience", "Needs and offers"];

/* states[i]: { done, missing } ; current: index ; withStart: show the Start step */
export function eventStepper(current, states = [], { withStart = true } = {}) {
  const steps = EVENT_STEPS.map((t, i) => ({ t, i })).filter((s) => withStart || s.i > 0);
  return `<nav class="ev-steps" aria-label="Steps">${steps.map(({ t, i }) => {
    const st = states[i] || {};
    const cls = i === current ? "now" : st.done ? "done" : st.missing ? "todo" : "";
    const locked = withStart && current === 0 && i > 0 && !st.done && !st.missing;
    const num = withStart ? i + 1 : i;
    return `<button type="button" class="ev-step ${cls}" data-goto-step="${i}" ${i === current ? 'aria-current="step"' : ""} ${locked ? "disabled" : ""}>
      <span class="n">${st.done && i !== current ? icon("check", 14) : num}</span>
      <span class="stack gap-2"><span class="t">${esc(t)}</span>${st.missing && i !== current ? `<span class="xs miss">${st.missing} to add</span>` : ""}</span>
    </button>`;
  }).join("")}</nav>`;
}
