import webpush from "npm:web-push@3.6.7";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const appUrl = "https://itnurse-swdcph.github.io/nursing-shift-exchange/";
const flexMessage = (title: string, detail: string, accent = "#0F766E", actions: Array<{label:string; token:string}> = [], requestId = "") => ({
  type: "flex",
  altText: title + " — " + detail.replace(/\s+/g, " ").slice(0, 180),
  contents: {
    type: "bubble",
    size: "mega",
    header: {
      type: "box", layout: "vertical", backgroundColor: "#102A43",
      paddingAll: "18px", spacing: "sm",
      contents: [
        { type: "text", text: "NSO CONNECT | SWD", color: "#9FE3D5", weight: "bold", size: "xs" },
        { type: "text", text: title, color: "#FFFFFF", weight: "bold", size: "xl", wrap: true }
      ]
    },
    body: {
      type: "box", layout: "vertical", paddingAll: "18px", spacing: "md",
      contents: [
        { type: "text", text: detail, color: "#243B53", size: "sm", wrap: true },
        { type: "text", text: "ระบบแลกเวร กลุ่มการพยาบาล\\nโรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน", color: "#627D98", size: "xxs", wrap: true }
      ]
    },
    footer: {
      type: "box", layout: "vertical", paddingAll: "14px", spacing: "sm",
      contents: [
        ...actions.map((item, index) => ({
          type: "button", style: index === 0 ? "primary" : "secondary",
          color: index === 0 ? accent : "#B83232",
          action: { type: "postback", label: item.label, data: "t=" + encodeURIComponent(item.token) + "&r=" + requestId, displayText: item.label }
        })),
        { type: "button", style: "link", action: { type: "uri", label: "เปิดระบบแลกเวร", uri: appUrl } }
      ]
    },
    styles: { footer: { separator: true, separatorColor: "#D9E2EC" } }
  }
});

// Web Push is free and unlimited. Returns true when at least one device accepted it.
async function webPush(admin: any, userId: string, title: string, body: string, tag: string) {
  const publicKey = "BBogSNfGuuFUkgnRxNXA16N7tJ3rafK9A2HsTspmv7CAXoUcrFF1Asm2nJ3U4pXbzGdBXBYZhgxtw7_GhIzR2yM";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!privateKey) return false;
  const { data: subs } = await admin.from("web_push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", userId);
  let ok = false;
  for (const sub of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({ title, body, tag }), { TTL: 86400, urgency: "high", timeout: 10000,
          vapidDetails: { subject: appUrl, publicKey, privateKey } });
      ok = true;
    } catch (error: any) {
      if (error?.statusCode === 404 || error?.statusCode === 410) await admin.from("web_push_subscriptions").delete().eq("endpoint", sub.endpoint);
      else console.error("web push failed", error?.statusCode, String(error));
    }
  }
  return ok;
}

// Spreads the monthly quota across the month. Messages that need action get a higher ceiling.
async function hasQuota(accessToken: string, level: "recipient" | "digest" | "result") {
  try {
    const res = await fetch("https://api.line.me/v2/bot/message/quota/consumption", { headers: { Authorization: "Bearer " + accessToken } });
    if (!res.ok) return true;
    const used = Number((await res.json()).totalUsage || 0);
    const now = new Date(Date.now() + 7 * 3600_000);
    const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    const pace = 300 * now.getUTCDate() / days;
    // The recipient is always told while any quota is left.
    if (level === "recipient") return used < 300;
    return used < Math.min(300, level === "digest" ? pace + 30 : pace * 0.7);
  } catch { return true; }
}

async function sendDigest(admin: any, accessToken: string) {
  const counts = new Map<number, { total: number; urgent: number }>();
  const day = (offset: number) => new Date(Date.now() + 7 * 3600_000 + offset * 86400_000).toISOString().slice(0, 10);
  const { data: rows, error } = await admin.from("shift_change_approvals")
    .select("step_code,approver_staff_directory_id,shift_change_requests!inner(status,requester_staff_directory_id,shift_date)")
    .eq("decision", "pending")
    .in("shift_change_requests.status", ["waiting_unit_head", "waiting_group_head", "waiting_refer_head", "waiting_nursing_head"])
    .limit(5000);
  if (error) return { error: error.message };
  for (const row of rows || []) {
    const request = row.shift_change_requests;
    if (request.status !== "waiting_" + row.step_code) continue;
    const staffIds = row.step_code === "refer_head"
      ? [378, 411].filter(id => id !== request.requester_staff_directory_id)
      : [row.approver_staff_directory_id];
    // Approval is due before the shift, or at most one day after it.
    const urgent = request.shift_date >= day(-1) && request.shift_date <= day(1) ? 1 : 0;
    for (const id of staffIds) {
      const item = counts.get(id) || { total: 0, urgent: 0 };
      counts.set(id, { total: item.total + 1, urgent: item.urgent + urgent });
    }
  }
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  let sent = 0;
  // Most urgent first, so they are served if the quota runs short.
  let pushed = 0;
  for (const [staffId, { total, urgent }] of [...counts].sort((a, b) => b[1].urgent - a[1].urgent || b[1].total - a[1].total)) {
    const { data: profile } = await admin.from("profiles").select("user_id").eq("staff_directory_id", staffId).maybeSingle();
    if (!profile) continue;
    const summary = "คุณมีคำขอแลกเวรรออนุมัติ " + total + " รายการ" + (urgent ? " (ใกล้ครบกำหนด " + urgent + " รายการ)" : "");
    if (await webPush(admin, profile.user_id, "งานรออนุมัติ", summary, "digest")) { pushed++; continue; }
    const { data: link } = await admin.from("line_user_links").select("line_user_id").eq("user_id", profile.user_id).eq("is_active", true).maybeSingle();
    if (!link) continue;
    // The log table needs a request_id, so the once-a-day guard uses LINE's retry key instead.
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(today + profile.user_id)));
    const hex = Array.from(hash.slice(0, 16)).map(v => v.toString(16).padStart(2, "0")).join("");
    const retryKey = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
    if (!(await hasQuota(accessToken, "digest"))) continue;
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken, "X-Line-Retry-Key": retryKey },
      body: JSON.stringify({ to: link.line_user_id, messages: [{ type: "text", text: summary + "\nกดเมนู หรือพิมพ์ “งานรอฉัน” เพื่อดูและอนุมัติ" }] }),
    });
    if (res.ok) sent++;
  }
  return { approvers: counts.size, sent, pushed };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const accessToken = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
  if (!url || !serviceKey || !accessToken) return json(503, { error: "LINE Messaging API ยังตั้งค่าไม่ครบ" });

  const digestSecret = Deno.env.get("DIGEST_SECRET");
  const internal = Boolean(digestSecret) && req.headers.get("x-digest-secret") === digestSecret;
  let body: any = {};
  try { body = await req.json(); } catch { return json(400, { error: "ข้อมูลไม่ถูกต้อง" }); }
  if (internal && !body.request_id) {
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    return json(200, await sendDigest(admin, accessToken));
  }

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!internal && !token) return json(401, { error: "กรุณาเข้าสู่ระบบ" });
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = internal ? { data: { user: null }, error: null } : await admin.auth.getUser(token);
  const actor = authData?.user;
  if (!internal && (authError || !actor)) return json(401, { error: "เซสชันหมดอายุ" });

  const action = String(body.action || "");
  if (action === "test_push" && actor) {
    const ok = await webPush(admin, actor.id, "ทดสอบการแจ้งเตือน", "เครื่องนี้พร้อมรับการแจ้งเตือนแล้ว", "test");
    return json(200, { sent: ok ? 1 : 0 });
  }
  if (action === "test_message" && actor) {
    const { data: lineLink, error: linkError } = await admin.from("line_user_links")
      .select("line_user_id").eq("user_id", actor.id).eq("is_active", true).maybeSingle();
    if (linkError) return json(500, { error: "ตรวจสอบการเชื่อมต่อ LINE ไม่สำเร็จ" });
    if (!lineLink?.line_user_id) return json(409, { error: "บัญชีนี้ยังไม่ได้เชื่อมต่อ LINE OA" });
    const message = "ทดสอบการแจ้งเตือนจากระบบแลกเวรสำเร็จแล้ว ✅\\nบัญชี: " + String(actor.user_metadata?.full_name || actor.email || "ผู้ใช้งาน") + "\\nหากได้รับข้อความนี้ แสดงว่าพร้อมรับการแจ้งเตือนจากระบบ";
    try {
      const response = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ to: lineLink.line_user_id, messages: [flexMessage("ทดสอบการแจ้งเตือน LINE สำเร็จ", message)] }),
      });
      const responseText = await response.text();
      if (!response.ok) return json(502, { error: "LINE API ส่งข้อความไม่สำเร็จ (" + response.status + ")", details: responseText });
      return json(200, { success: true, sent: 1 });
    } catch (error) {
      return json(502, { error: "เชื่อมต่อ LINE API ไม่สำเร็จ", details: String(error) });
    }
  }

  const requestId = String(body.request_id || "");
  if (!requestId || !["request_submitted", "workflow_updated"].includes(action)) return json(400, { error: "คำสั่งแจ้งเตือนไม่ถูกต้อง" });

  const { data: request, error: requestError } = await admin.from("shift_change_requests")
    .select("id,requester_user_id,requester_staff_directory_id,requester_name,requester_unit_name,recipient_user_id,recipient_staff_directory_id,recipient_name,request_type,shift_date,shift_period,replacement_required,replacement_date,replacement_period,requester_note,status")
    .eq("id", requestId).maybeSingle();
  if (requestError || !request) return json(404, { error: "ไม่พบคำขอแลกเวร" });

  const { data: actorProfile } = await admin.from("profiles")
    .select("staff_directory_id").eq("user_id", actor?.id ?? "00000000-0000-0000-0000-000000000000").maybeSingle();
  const isCentralAdmin = String(actor?.email || "").toLowerCase() === "11450@p4p.invalid";
  let isApprover = false;
  if (actorProfile?.staff_directory_id != null) {
    const { data: approval } = await admin.from("shift_change_approvals")
      .select("id").eq("request_id", requestId)
      .eq("approver_staff_directory_id", actorProfile.staff_directory_id).limit(1).maybeSingle();
    isApprover = Boolean(approval) || (request.request_type === "refer" && [378, 411].includes(actorProfile.staff_directory_id));
  }
  const isParticipant = actor?.id === request.requester_user_id || actor?.id === request.recipient_user_id;
  if (!internal && !isCentralAdmin && !isParticipant && !isApprover) return json(403, { error: "ไม่มีสิทธิ์ส่งการแจ้งเตือนสำหรับรายการนี้" });

  const targets: Array<{ userId: string; eventType: string; message: string }> = [];
  const flexTitles: Record<string, string> = {
    request_submitted: "มีคำขอแลกเวรใหม่",
    approval_unit_head: "มีคำขอรอหัวหน้างานอนุมัติ",
    approval_group_head: "มีคำขอรอหัวหน้ากลุ่มงานอนุมัติ",
    approval_nursing_head: "มีคำขอรอหัวหน้าพยาบาลอนุมัติ",
    approval_refer_head: "มีคำขอเวร Refer รอหัวหน้าทีมการพยาบาลส่งต่ออนุมัติ",
    final_approved_requester: "คำขอแลกเวรได้รับอนุมัติ",
    final_approved_recipient: "รายการแลกเวรได้รับอนุมัติ",
    request_cancelled: "คำขอแลกเวรถูกยกเลิก",
    request_rejected: "คำขอแลกเวรไม่ได้รับอนุมัติ"
  };
  const rawDate = String(request.shift_date || "");
  const dateParts = rawDate.split("-");
  const dateText = dateParts.length === 3
    ? dateParts[2] + "/" + dateParts[1] + "/" + String(Number(dateParts[0]) + 543)
    : rawDate;
  const shiftLabels: Record<string, string> = { morning: "เช้า", afternoon: "บ่าย", night: "ดึก" };
  const typeLabels: Record<string, string> = { unit: "เวรหน่วยงาน", refer: "เวร Refer", supervision: "เวรตรวจการ" };
  const shiftText = shiftLabels[String(request.shift_period)] || String(request.shift_period || "");
  const typeText = typeLabels[String(request.request_type)] || String(request.request_type || "");
  const summary = "วันที่ " + dateText + " เวร" + shiftText + " (" + typeText + ")";
  const thaiDate = (value: unknown) => {
    const raw = String(value || "");
    const parts = raw.split("-");
    return parts.length === 3 ? parts[2] + "/" + parts[1] + "/" + String(Number(parts[0]) + 543) : raw;
  };
  const replacementText = request.replacement_required
    ? "ทดแทนวันที่ " + thaiDate(request.replacement_date) + " เวร" + (shiftLabels[String(request.replacement_period)] || String(request.replacement_period || ""))
    : "ไม่ต้องทดแทนเวร";
  const detail = [
    "ผู้ขอแลกเวร: " + String(request.requester_name || "-"),
    "ผู้รับแลกเวร: " + String(request.recipient_name || "-"),
    "วันที่ขอแลก: " + thaiDate(request.shift_date),
    "เวรที่ขอแลก: เวร" + shiftText,
    "ประเภท: " + typeText,
    "เงื่อนไข: " + replacementText,
    request.requester_note ? "หมายเหตุ: " + String(request.requester_note) : ""
  ].filter(Boolean).join("\n");

  if (action === "request_submitted") {
    let recipientUserId = request.recipient_user_id as string | null;
    if (!recipientUserId) {
      const { data: recipientProfile } = await admin.from("profiles")
        .select("user_id").eq("staff_directory_id", request.recipient_staff_directory_id).maybeSingle();
      recipientUserId = recipientProfile?.user_id ?? null;
    }
    if (recipientUserId) {
      targets.push({
        userId: recipientUserId,
        eventType: "request_submitted",
        message: detail,
      });
    }
  } else {
    if (["waiting_unit_head", "waiting_group_head", "waiting_refer_head", "waiting_nursing_head"].includes(String(request.status))) {
      const { data: pendingApprovals } = await admin.from("shift_change_approvals")
        .select("step_code,approver_user_id,approver_staff_directory_id,approver_name")
        .eq("request_id", requestId).eq("decision", "pending");
      for (const approval of pendingApprovals || []) {
        if (approval.step_code === "refer_head" && request.request_type === "refer") {
          const { data: referLeaders } = await admin.from("profiles")
            .select("user_id,staff_directory_id").in("staff_directory_id", [378, 411]);
          for (const leader of referLeaders || []) {
            if (leader.staff_directory_id !== request.requester_staff_directory_id) {
              targets.push({
                userId: leader.user_id,
                eventType: "approval_refer_head",
                message: detail,
              });
            }
          }
          continue;
        }
        let approverUserId = approval.approver_user_id as string | null;
        if (!approverUserId) {
          const { data: approverProfile } = await admin.from("profiles")
            .select("user_id").eq("staff_directory_id", approval.approver_staff_directory_id).maybeSingle();
          approverUserId = approverProfile?.user_id ?? null;
        }
        if (approverUserId) {
          targets.push({
            userId: approverUserId,
            eventType: "approval_" + approval.step_code,
            message: detail,
          });
        }
      }
    } else if (request.status === "approved") {
      targets.push({
        userId: request.requester_user_id,
        eventType: "final_approved_requester",
        message: "คำขอแลกเวรของคุณได้รับอนุมัติครบทุกขั้นตอนแล้ว " + summary,
      });
      if (request.recipient_user_id) {
        targets.push({
          userId: request.recipient_user_id,
          eventType: "final_approved_recipient",
          message: "รายการแลกเวรกับ " + request.requester_name + " ได้รับอนุมัติครบทุกขั้นตอนแล้ว " + summary,
        });
      }
    } else if (request.status === "cancelled") {
      let recipientUserId = request.recipient_user_id as string | null;
      if (!recipientUserId) {
        const { data: recipientProfile } = await admin.from("profiles")
          .select("user_id").eq("staff_directory_id", request.recipient_staff_directory_id).maybeSingle();
        recipientUserId = recipientProfile?.user_id ?? null;
      }
      if (recipientUserId) targets.push({
        userId: recipientUserId,
        eventType: "request_cancelled",
        message: "คำขอแลกเวรจาก " + request.requester_name + " ถูกยกเลิกแล้ว " + summary,
      });
    } else if (request.status === "rejected") {
      targets.push({
        userId: request.requester_user_id,
        eventType: "request_rejected",
        message: "คำขอแลกเวรของคุณไม่ได้รับอนุมัติ " + summary,
      });
    }
  }

  let sent = 0;
  let skipped = 0;
  const pushTypes = ["request_submitted", "final_approved_requester", "request_rejected", "request_cancelled"];
  let pushed = 0;
  for (const target of targets) {
    const delivered = await webPush(admin, target.userId, flexTitles[target.eventType] || "แจ้งเตือนระบบแลกเวร", target.eventType.startsWith("approval_") || target.eventType === "request_submitted" ? "ผู้ขอ: " + request.requester_name + " " + summary : target.message, requestId + target.eventType);
    if (delivered) pushed++;
    // LINE quota: approvers use the digest and the menu; a delivered Web Push replaces result messages.
    if (!pushTypes.includes(target.eventType) || (delivered && target.eventType !== "request_submitted")) continue;
    const { data: lineLink } = await admin.from("line_user_links")
      .select("line_user_id").eq("user_id", target.userId).eq("is_active", true).maybeSingle();
    const eventKey = requestId + ":" + target.eventType + ":" + target.userId;
    const { data: previous } = await admin.from("line_notification_logs")
      .select("id,status").eq("event_key", eventKey).maybeSingle();
    if (previous?.status === "sent") { skipped++; continue; }

    if (!lineLink?.line_user_id) {
      if (previous?.id) {
        await admin.from("line_notification_logs").update({ status: "skipped", error_message: "ผู้รับยังไม่ได้เชื่อม LINE" }).eq("id", previous.id);
      } else {
        await admin.from("line_notification_logs").insert({
          event_key: eventKey, request_id: requestId, user_id: target.userId,
          event_type: target.eventType, status: "skipped", error_message: "ผู้รับยังไม่ได้เชื่อม LINE",
        });
      }
      skipped++;
      continue;
    }

    if (!(await hasQuota(accessToken, target.eventType === "request_submitted" ? "recipient" : "result"))) { skipped++; continue; }

    let logId = previous?.id;
    if (logId) {
      await admin.from("line_notification_logs").update({
        status: "pending", line_user_id: lineLink.line_user_id, error_message: null,
      }).eq("id", logId);
    } else {
      const { data: logRow, error: logError } = await admin.from("line_notification_logs").insert({
        event_key: eventKey, request_id: requestId, user_id: target.userId,
        line_user_id: lineLink.line_user_id, event_type: target.eventType, status: "pending",
      }).select("id").single();
      if (logError || !logRow) { skipped++; continue; }
      logId = logRow.id;
    }

    try {
      const actionButtons: Array<{label:string; token:string}> = [];
      const actionSpecs: Array<{actionCode:string; label:string; expectedStep:string|null}> =
        target.eventType === "request_submitted"
          ? [{actionCode:"recipient_accept",label:"ตอบรับ",expectedStep:null},{actionCode:"recipient_reject",label:"ไม่ตอบรับ",expectedStep:null}]
          : target.eventType.startsWith("approval_")
            ? [{actionCode:"approval_approve",label:"อนุมัติ",expectedStep:target.eventType.slice("approval_".length)},{actionCode:"approval_reject",label:"ไม่อนุมัติ",expectedStep:target.eventType.slice("approval_".length)}]
            : [];
      for (const spec of actionSpecs) {
        const rawToken = crypto.randomUUID() + crypto.randomUUID();
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
        const tokenHash = Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2,"0")).join("");
        const { error: tokenError } = await admin.rpc("line_create_action_token", {
          p_token_hash: tokenHash,
          p_request_id: requestId,
          p_intended_user_id: target.userId,
          p_action_code: spec.actionCode,
          p_expected_status: String(request.status),
          p_expected_step: spec.expectedStep,
        });
        if (!tokenError) actionButtons.push({label:spec.label,token:rawToken});
        else console.error("Could not create LINE action token", tokenError.message);
      }
      const lineResponse = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
        body: JSON.stringify({ to: lineLink.line_user_id, messages: [flexMessage(flexTitles[target.eventType] || "แจ้งเตือนระบบแลกเวร", target.message, target.eventType.includes("approved") ? "#0F766E" : target.eventType.includes("rejected") || target.eventType.includes("cancelled") ? "#B45309" : "#2563EB", actionButtons, requestId)] }),
      });
      const responseText = await lineResponse.text();
      if (!lineResponse.ok) {
        await admin.from("line_notification_logs").update({
          status: "failed", error_message: "LINE API " + lineResponse.status, response_body: { body: responseText },
        }).eq("id", logId);
      } else {
        await admin.from("line_notification_logs").update({
          status: "sent", sent_at: new Date().toISOString(), response_body: { body: responseText },
        }).eq("id", logId);
        sent++;
      }
    } catch (error) {
      await admin.from("line_notification_logs").update({
        status: "failed", error_message: String(error),
      }).eq("id", logId);
    }
  }

  return json(200, { success: true, sent, pushed, skipped, status: request.status });
});