/* js/ui/ai-help.js: the "AI help" bar that sits on every form section. Upload a file or describe it in a few
   words, and AI updates that section. Collapsed to one line until opened, so it never gets in the way.
   aiHelp(id, {title, hint, accept}) → html;  bindAiHelp(root, id, async ({text, files}) => message) */
import { esc } from "../lib/util.js";
import { icon } from "./icons.js";
import { toast } from "./overlay.js";

export function aiHelp(id, { title = "Let AI fill this", hint = "Describe it in your words, or upload a file.", accept = ".pdf,.docx,.pptx,.txt,.jpg,.jpeg,.png", placeholder = "For example: we'd like a smaller option with just the ride codes" } = {}) {
  return `<details class="ai-help" data-aihelp="${id}">
    <summary>${icon("sparkle", 14)}<span>${esc(title)}</span><span class="muted xs hide-sm">${esc(hint)}</span></summary>
    <div class="ai-help-body">
      <textarea class="textarea" rows="2" data-aih-text placeholder="${esc(placeholder)}"></textarea>
      <div class="row between wrap gap-8">
        <label class="btn btn-ghost btn-sm">${icon("upload", 14)}<span data-aih-fname>Add a file</span><input type="file" class="sr-only" data-aih-file accept="${esc(accept)}" multiple></label>
        <button type="button" class="btn btn-ai btn-sm" data-aih-go>${icon("sparkle", 14)}Update with AI</button>
      </div>
    </div>
  </details>`;
}

export function bindAiHelp(root, id, apply) {
  const box = root.querySelector(`[data-aihelp="${id}"]`);
  if (!box) return;
  const fileIn = box.querySelector("[data-aih-file]");
  fileIn.addEventListener("change", () => { const n = fileIn.files.length; box.querySelector("[data-aih-fname]").textContent = n ? (n === 1 ? fileIn.files[0].name : `${n} files`) : "Add a file"; });
  box.querySelector("[data-aih-go]").addEventListener("click", async (e) => {
    const text = box.querySelector("[data-aih-text]").value.trim(), files = [...fileIn.files];
    if (!text && !files.length) { toast("Describe it in a few words, or add a file."); box.querySelector("[data-aih-text]").focus(); return; }
    const b = e.currentTarget; b.disabled = true; b.innerHTML = `<span class="spinner ai"></span>Updating…`;
    try { const msg = await apply({ text, files }); if (msg) toast(msg); box.open = false; }
    catch (ex) { toast(ex.userMessage || "AI couldn't do that right now. Try again, or fill it in yourself."); }
    finally { if (b.isConnected) { b.disabled = false; b.innerHTML = `${icon("sparkle", 14)}Update with AI`; } }
  });
}
