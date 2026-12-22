/* js/api/index.js: the one data API every screen imports.
   Live: when /api/config answers (Vercel forwards /api to the FastAPI backend), everything runs on the backend (http.js).
   Demo: otherwise (e.g. `node dev.mjs` with no backend) it runs in this browser on localStorage (local.js), as before.
   Both modules export the same functions with the same return shapes; screens never know which one is running. */
import { AI, TELEGRAM, DEMO } from "../config.js";

let cfg = null;
try {
  const r = await fetch("/api/config", { cache: "no-store" });
  if (r.ok && /json/.test(r.headers.get("content-type") || "")) cfg = await r.json();
} catch { cfg = null; }

export const mode = cfg && (cfg.devAuth || (cfg.supabaseUrl && cfg.supabaseAnonKey)) ? "live" : "demo";
if (mode === "live") {
  AI.serviceUrl = "/api";                             // the backend: LangGraph + LangChain, every model call through its gateway
  AI.useVercelFallback = true;                        // short drafts can use /api/v1/ai/chat if a structured call fails
  AI.mockDelayMs = 0;
  if (cfg.telegramBotUsername) TELEGRAM.botUsername = cfg.telegramBotUsername;
  DEMO.banner = !!cfg.demoBanner;
  document.documentElement.classList.add("live");
}
const impl = mode === "live" ? await import("./http.js") : await import("./local.js");
if (mode === "live") {
  try { await impl.init(cfg); }
  catch (e) { console.error("[api] couldn't start", e); document.getElementById("app").innerHTML = '<div class="state" role="alert"><b>RokSponsor can\'t reach its server right now.</b><span class="muted">Check your connection and reload the page.</span></div>'; throw e; }
}

export const onChange = (...a) => impl.onChange(...a);
export const authToken = (...a) => impl.authToken(...a);
export const getSession = (...a) => impl.getSession(...a);
export const signIn = (...a) => impl.signIn(...a);
export const signInDemo = (...a) => impl.signInDemo(...a);
export const signUp = (...a) => impl.signUp(...a);
export const signOut = (...a) => impl.signOut(...a);
export const resetDemo = (...a) => impl.resetDemo(...a);
export const listDemoAccounts = (...a) => impl.listDemoAccounts(...a);
export const getOrg = (...a) => impl.getOrg(...a);
export const updateMyProfile = (...a) => impl.updateMyProfile(...a);
export const updateMyOrg = (...a) => impl.updateMyOrg(...a);
export const createTelegramLink = (...a) => impl.createTelegramLink(...a);
export const demoSimulateBot = (...a) => impl.demoSimulateBot(...a);
export const cancelDesk = (...a) => impl.cancelDesk(...a);
export const listMyEvents = (...a) => impl.listMyEvents(...a);
export const getEvent = (...a) => impl.getEvent(...a);
export const saveEvent = (...a) => impl.saveEvent(...a);
export const listOpenEvents = (...a) => impl.listOpenEvents(...a);
export const listPublishedListings = (...a) => impl.listPublishedListings(...a);
export const getListing = (...a) => impl.getListing(...a);
export const getMyListing = (...a) => impl.getMyListing(...a);
export const saveMyListing = (...a) => impl.saveMyListing(...a);
export const listMyRequests = (...a) => impl.listMyRequests(...a);
export const getRequest = (...a) => impl.getRequest(...a);
export const findRequestFor = (...a) => impl.findRequestFor(...a);
export const getWallet = (...a) => impl.getWallet(...a);
export const buyPack = (...a) => impl.buyPack(...a);
export const getBilling = (...a) => impl.getBilling(...a);
export const schedulePlan = (...a) => impl.schedulePlan(...a);
export const getBudget = (...a) => impl.getBudget(...a);
export const setBudget = (...a) => impl.setBudget(...a);
export const getRequestDraft = (...a) => impl.getRequestDraft(...a);
export const saveRequestDraft = (...a) => impl.saveRequestDraft(...a);
export const listMyDrafts = (...a) => impl.listMyDrafts(...a);
export const deleteDraft = (...a) => impl.deleteDraft(...a);
export const sendRequest = (...a) => impl.sendRequest(...a);
export const markOpened = (...a) => impl.markOpened(...a);
export const startTalk = (...a) => impl.startTalk(...a);
export const markAgreed = (...a) => impl.markAgreed(...a);
export const undoAgreed = (...a) => impl.undoAgreed(...a);
export const sendReport = (...a) => impl.sendReport(...a);
export const declineRequest = (...a) => impl.declineRequest(...a);
export const withdrawRequest = (...a) => impl.withdrawRequest(...a);
export const inviteOrganizer = (...a) => impl.inviteOrganizer(...a);
export const listMyInvites = (...a) => impl.listMyInvites(...a);
export const listNotifications = (...a) => impl.listNotifications(...a);
export const markNotificationsRead = (...a) => impl.markNotificationsRead(...a);
export const resetPassword = (...a) => impl.resetPassword(...a);
export const uploadFile = (...a) => (impl.uploadFile ? impl.uploadFile(...a) : null);
export const listSuggestions = (...a) => impl.listSuggestions(...a);
export const setSuggestionStatus = (...a) => impl.setSuggestionStatus(...a);
export const listApprovals = (...a) => impl.listApprovals(...a);
export const approveFollowUp = (...a) => impl.approveFollowUp(...a);
export const dismissFollowUp = (...a) => impl.dismissFollowUp(...a);
