/* js/lib/pending.js: hands the AI's result from "Add an event" to "Check your event" (and the policy draft
   to the listing editor). Kept in sessionStorage so a refresh doesn't lose it; nothing is saved until the user clicks Save. */
const K = "roksponsor.pending.";
export const setPending = (kind, value) => sessionStorage.setItem(K + kind, JSON.stringify(value));
export const getPending = (kind) => { try { return JSON.parse(sessionStorage.getItem(K + kind) || "null"); } catch { return null; } };
export const clearPending = (kind) => sessionStorage.removeItem(K + kind);
/* a file chosen at sign-up, handed to the first screen in memory (File objects can't go in sessionStorage) */
let handoff = null;
export const handFile = (file) => { handoff = file; };
export const takeFile = () => { const f = handoff; handoff = null; return f; };
