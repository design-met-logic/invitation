// Supabase Edge Function "rsvp-email": emails everyone on the replies list
// (rsvp_admins, with email alerts on) when a guest sends an RSVP.
// Called by the database right after each new reply (see update-replies-page-and-emails.sql).
//
// Secrets to add in Supabase > Edge Functions > Secrets:
//   GMAIL_USER          the Gmail address that sends the alerts
//   GMAIL_APP_PASSWORD  a Google "app password" for that address (16 letters)
// Function setting: turn OFF "Verify JWT" (the database calls it without a key).
// That is safe: it only acts on a reply under 10 minutes old that hasn't been
// emailed yet, so a stranger calling it can't send anything new.
import nodemailer from "npm:nodemailer@6.9.16";
import { createClient } from "npm:@supabase/supabase-js@2";

const SITE = "https://design-met-logic.github.io/invitation/rsvps/";

function serviceKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys.default) return keys.default;
    const first = Object.values(keys)[0];
    if (typeof first === "string") return first;
  } catch (_) { /* fall back to the legacy key */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

// Guests' text goes into the email only as plain text: control characters removed
// (so nothing can break the subject line) and HTML escaped.
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").slice(0, max);
// Same person = same full name, ignoring capitals, spaces and punctuation (same rule
// as the replies page). Only their latest reply counts.
const nameKey = (n: unknown) => String(n ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const when = (d: string) => new Date(d).toLocaleString("en-US", {
  timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const answerOf = (r: { attending: boolean; guest_count: number }) =>
  r.attending ? `attending, ${r.guest_count === 1 ? "1 person" : `${r.guest_count} people`}` : "not attending";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const { id } = await req.json().catch(() => ({}));
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return new Response("no id", { status: 400 });

  const user = Deno.env.get("GMAIL_USER"), pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!user || !pass) return new Response("GMAIL_USER / GMAIL_APP_PASSWORD secrets missing", { status: 500 });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false } });

  // Claim the reply: only one email per RSVP, and only for fresh replies.
  const tenMinAgo = new Date(Date.now() - 10 * 60e3).toISOString();
  const { data: r, error } = await db.from("rsvps")
    .update({ emailed_at: new Date().toISOString() })
    .eq("id", id).is("emailed_at", null).gt("created_at", tenMinAgo)
    .select("id, full_name, attending, guest_count, message, region, override_attending, created_at").maybeSingle();
  if (error) { console.error(error); return new Response("error", { status: 500 }); }
  if (!r) return new Response("nothing to send", { status: 200 });

  // Earlier replies under the same name (not ones marked as a different person).
  const { data: older } = await db.from("rsvps")
    .select("full_name, attending, guest_count, override_attending, created_at")
    .lt("created_at", r.created_at).eq("separate", false).order("created_at", { ascending: false });
  const earlier = (older ?? []).filter((o) => nameKey(o.full_name) === nameKey(r.full_name));
  const prev = earlier[0];
  // A correction the couple made on an earlier reply carries over while the guest still says "attending".
  const carried = r.override_attending == null && r.attending
    ? earlier.find((o) => o.override_attending != null)?.override_attending ?? null : null;
  const eff = r.override_attending ?? carried;

  const { data: people } = await db.from("rsvp_admins").select("email").eq("notify", true);
  const to = (people ?? []).map((p) => p.email);
  if (!to.length) return new Response("no one to email", { status: 200 });

  r.full_name = clean(r.full_name, 120).replace(/\n/g, " ").trim();
  r.message = r.message ? clean(r.message, 2000) : null;
  const party = r.guest_count === 1 ? "1 person" : `${r.guest_count} people`;
  // India rule: an acceptance from India counts as declined (the couple can change it on the page).
  const auto = r.attending && eff == null && r.region === "India";
  const counts = eff ?? (r.attending && !auto);
  const verdict = counts ? `accepted, ${party}` : auto ? "declined automatically (India)" : "declined";
  const subject = `RSVP${prev ? " (updated)" : ""}: ${r.full_name} ${verdict}`;
  const replaces = prev
    ? `This replaces their earlier reply from ${when(prev.created_at)} (${answerOf(prev)}). Only the latest one counts.` : "";
  const answer = r.attending ? `Accepted, ${party} (including ${r.full_name})` : "Declined";
  const lines = [
    `${r.full_name} has RSVP'd.`,
    replaces,
    carried != null ? `Counted as: ${carried ? "Attending" : "Not attending"}, keeping the change you made to their earlier reply.` : "",
    `Their answer: ${answer}`,
    auto ? "Counted as: Declined, automatically, because the reply came from India. You can change this on the replies page." : "",
    `From: ${r.region ?? "Other"}`,
    r.message ? `\nMessage:\n${r.message}` : "No message.",
    `\nAll replies: ${SITE}`,
  ].filter(Boolean);
  const html = `<div style="font-family:Georgia,serif;font-size:16px;color:#2a2421;line-height:1.5">
    <p><b>${esc(r.full_name)}</b> has RSVP'd.</p>
    ${replaces ? `<p style="color:#8a6d45"><i>${esc(replaces)}</i></p>` : ""}
    ${carried != null ? `<p>Counted as: <b>${carried ? "Attending" : "Not attending"}</b>, keeping the change you made to their earlier reply.</p>` : ""}
    <p>Their answer: <b style="color:${r.attending ? "#4f6b3e" : "#9b4a3c"}">${esc(answer)}</b></p>
    ${auto ? `<p style="color:#9b4a3c">Counted as: <b>Declined</b>, automatically, because the reply came from India. You can change this on the replies page.</p>` : ""}
    <p>From: ${esc(r.region ?? "Other")}</p>
    ${r.message ? `<p>Message:</p><blockquote style="margin:0 0 1em;padding:8px 14px;border-left:3px solid #a3855a;background:#fbf3ea">${esc(r.message).replace(/\n/g, "<br>")}</blockquote>` : "<p><i>No message.</i></p>"}
    <p><a href="${SITE}" style="color:#8a6d45">See all replies</a></p></div>`;

  try {
    const mail = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await mail.sendMail({ from: `"Wedding RSVPs" <${user}>`, to, subject, text: lines.join("\n"), html });
  } catch (e) {
    await db.from("rsvps").update({ emailed_at: null }).eq("id", id);   // allow a retry
    console.error(e);
    return new Response("email failed", { status: 502 });
  }
  return new Response("sent to " + to.length, { status: 200 });
});
