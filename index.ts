import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { fromZonedTime } from "npm:date-fns-tz@3.2.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") || "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") || "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "";

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" }
});

function reminderInstant(task: any, timezone: string): Date | null {
  if (!task.due_date || !task.due_time || task.reminder_minutes == null) return null;
  try {
    const localDue = `${task.due_date}T${String(task.due_time).slice(0, 8)}`;
    const dueUtc = fromZonedTime(localDue, timezone || "UTC");
    return new Date(dueUtc.getTime() - Number(task.reminder_minutes) * 60_000);
  } catch {
    return null;
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!CRON_SECRET || request.headers.get("Authorization") !== `Bearer ${CRON_SECRET}`) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (!SUPABASE_URL || !SERVICE_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    return json({ error: "Notification server secrets are incomplete." }, 500);
  }

  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const now = new Date();
    const catchUpWindowMs = 10 * 60_000;
    const { data: tasks, error: taskError } = await supabase
      .from("tasks")
      .select("id,user_id,title,due_date,due_time,reminder_minutes")
      .eq("is_done", false)
      .not("reminder_minutes", "is", null)
      .not("due_date", "is", null)
      .not("due_time", "is", null);
    if (taskError) throw taskError;

    const { data: subscriptions, error: subscriptionError } = await supabase
      .from("push_subscriptions")
      .select("id,user_id,subscription,timezone,enabled")
      .eq("enabled", true);
    if (subscriptionError) throw subscriptionError;

    let sent = 0;
    let skipped = 0;
    let failed = 0;
    for (const subscriptionRow of subscriptions || []) {
      const userTasks = (tasks || []).filter((task: any) => task.user_id === subscriptionRow.user_id);
      for (const task of userTasks) {
        const reminderAt = reminderInstant(task, subscriptionRow.timezone || "UTC");
        if (!reminderAt) { skipped++; continue; }
        const age = now.getTime() - reminderAt.getTime();
        if (age < 0 || age > catchUpWindowMs) { skipped++; continue; }

        const { data: deliveryId, error: claimError } = await supabase.rpc("claim_daydream_reminder", {
          p_subscription_id: subscriptionRow.id,
          p_task_id: String(task.id),
          p_reminder_at: reminderAt.toISOString()
        });
        if (claimError) throw claimError;
        if (!deliveryId) { skipped++; continue; }

        const minutes = Number(task.reminder_minutes);
        const label = minutes === 0 ? "It's time" : `Coming up in ${minutes} minutes`;
        const payload = {
          title: "Daydream reminder",
          body: `${label}: ${task.title || "Your task"}`,
          url: "./",
          taskId: String(task.id),
          tag: `task-${String(task.id)}`
        };

        try {
          await webpush.sendNotification(subscriptionRow.subscription, JSON.stringify(payload), {
            TTL: 600,
            urgency: "high"
          });
          await supabase.from("reminder_deliveries").update({
            status: "sent", sent_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString()
          }).eq("id", deliveryId);
          sent++;
        } catch (pushError: any) {
          const statusCode = Number(pushError?.statusCode || 0);
          if (statusCode === 404 || statusCode === 410) {
            await supabase.from("push_subscriptions").update({ enabled: false, updated_at: new Date().toISOString() }).eq("id", subscriptionRow.id);
          }
          await supabase.from("reminder_deliveries").update({
            status: "failed", last_error: String(pushError?.message || pushError).slice(0, 500), updated_at: new Date().toISOString()
          }).eq("id", deliveryId);
          failed++;
        }
      }
    }
    return json({ ok: true, checkedAt: now.toISOString(), sent, skipped, failed });
  } catch (error: any) {
    console.error("Daydream reminder sender:", error);
    return json({ error: error?.message || "Reminder processing failed." }, 500);
  }
});
