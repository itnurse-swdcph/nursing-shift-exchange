import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
const hashCode = async (code: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return Array.from(new Uint8Array(digest)).map((v) => v.toString(16).padStart(2, "0")).join("");
};
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
};
const reply = async (replyToken: string, text: string, accessToken: string) => {
  await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
    body: JSON.stringify({ replyToken, messages: [{ type: "text", text }] }),
  });
};

const thaiDate = (v: string) => v ? v.split("-").reverse().join("/").replace(/\d{4}$/, y => String(Number(y) + 543)) : "-";
const periods: Record<string, string> = { morning: "เช้า", afternoon: "บ่าย", night: "ดึก" };
const fields = "id,status,request_type,shift_date,shift_period,requester_name,requester_staff_directory_id,requester_user_id,recipient_name";

async function pendingFor(admin: any, userId: string) {
  const { data: profile } = await admin.from("profiles").select("staff_directory_id").eq("user_id", userId).maybeSingle();
  const staffId = profile?.staff_directory_id;
  const items: Array<{ request: any; step: string | null }> = [];
  if (staffId == null) return items;
  const received = await admin.from("shift_change_requests").select(fields)
    .eq("recipient_staff_directory_id", staffId).eq("status", "waiting_recipient").order("shift_date").limit(100);
  if (received.error) throw received.error;
  for (const request of received.data || []) items.push({ request, step: null });
  const approvals = await admin.from("shift_change_approvals")
    .select("step_code,shift_change_requests!inner(" + fields + ")")
    .eq("decision", "pending").eq("approver_staff_directory_id", staffId)
    .in("shift_change_requests.status", ["waiting_unit_head", "waiting_group_head", "waiting_nursing_head"]).limit(1000);
  if (approvals.error) throw approvals.error;
  for (const row of approvals.data || []) {
    if (row.shift_change_requests.status === "waiting_" + row.step_code) items.push({ request: row.shift_change_requests, step: row.step_code });
  }
  if ([378, 411].includes(staffId)) {
    const refer = await admin.from("shift_change_requests").select(fields)
      .eq("request_type", "refer").eq("status", "waiting_refer_head").neq("requester_staff_directory_id", staffId).limit(200);
    if (refer.error) throw refer.error;
    for (const request of refer.data || []) items.push({ request, step: "refer_head" });
  }
  return items.sort((a, b) => String(a.request.shift_date).localeCompare(String(b.request.shift_date)));
}

// Replies are free of charge and do not use the monthly quota.
async function replyInbox(admin: any, replyToken: string, lineUserId: string, accessToken: string) {
  const { data: link } = await admin.from("line_user_links").select("user_id").eq("line_user_id", lineUserId).eq("is_active", true).maybeSingle();
  if (!link) return reply(replyToken, "บัญชี LINE นี้ยังไม่ได้เชื่อมกับระบบแลกเวร", accessToken);
  const items = await pendingFor(admin, link.user_id);
  if (!items.length) return reply(replyToken, "ตอนนี้ไม่มีงานรอคุณ ✅", accessToken);
  const bubbles = [];
  for (const { request, step } of items.slice(0, 10)) {
    const specs = step
      ? [["approval_approve", "อนุมัติ"], ["approval_reject", "ไม่อนุมัติ"]]
      : [["recipient_accept", "ตอบรับ"], ["recipient_reject", "ไม่ตอบรับ"]];
    const buttons = [];
    for (const [code, label] of specs) {
      const raw = crypto.randomUUID() + crypto.randomUUID();
      const { error } = await admin.rpc("line_create_action_token", {
        p_token_hash: await hashCode(raw), p_request_id: request.id, p_intended_user_id: link.user_id,
        p_action_code: code, p_expected_status: request.status, p_expected_step: step,
      });
      if (!error) buttons.push({ type: "button", style: buttons.length ? "secondary" : "primary", action: { type: "postback", label, data: "t=" + encodeURIComponent(raw) + "&r=" + request.id, displayText: label } });
    }
    const line = (text: string, bold = false) => ({ type: "text", text, wrap: true, size: "sm", weight: bold ? "bold" : "regular" });
    bubbles.push({
      type: "bubble",
      body: { type: "box", layout: "vertical", spacing: "sm", contents: [
        line(step ? "รออนุมัติ" : "รอคุณตอบรับ", true),
        line("วันที่ " + thaiDate(request.shift_date) + " เวร" + (periods[request.shift_period] || request.shift_period)),
        line("ผู้ขอ: " + request.requester_name), line("ผู้รับ: " + request.recipient_name),
      ] },
      ...(buttons.length ? { footer: { type: "box", layout: "vertical", spacing: "sm", contents: buttons } } : {}),
    });
  }
  const messages: any[] = [{ type: "flex", altText: "งานรอคุณ " + items.length + " รายการ", contents: { type: "carousel", contents: bubbles } }];
  if (items.length > 10) messages.unshift({ type: "text", text: "มีทั้งหมด " + items.length + " รายการ แสดง 10 รายการแรก ดำเนินการแล้วกด “งานรอฉัน” อีกครั้ง" });
  const res = await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
    body: JSON.stringify({ replyToken, messages }),
  });
  if (!res.ok) console.error("LINE inbox reply failed", res.status, await res.text());
}

// A button press in LINE must still tell the requester the final result.
async function pushResult(admin: any, requestId: string, accessToken: string) {
  const { data: request } = await admin.from("shift_change_requests").select(fields).eq("id", requestId).maybeSingle();
  if (!request || !["approved", "rejected"].includes(request.status)) return;
  const eventType = request.status === "approved" ? "final_approved_requester" : "request_rejected";
  const eventKey = requestId + ":" + eventType + ":" + request.requester_user_id;
  const { data: previous } = await admin.from("line_notification_logs").select("id").eq("event_key", eventKey).maybeSingle();
  if (previous) return;
  const { data: link } = await admin.from("line_user_links").select("line_user_id").eq("user_id", request.requester_user_id).eq("is_active", true).maybeSingle();
  if (!link) return;
  const usage = await fetch("https://api.line.me/v2/bot/message/quota/consumption", { headers: { Authorization: "Bearer " + accessToken } });
  const now = new Date(Date.now() + 7 * 3600_000);
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  if (usage.ok && Number((await usage.json()).totalUsage) >= 210 * now.getUTCDate() / days) return;
  const text = "คำขอแลกเวรวันที่ " + thaiDate(request.shift_date) + " เวร" + (periods[request.shift_period] || request.shift_period) + (request.status === "approved" ? " ได้รับอนุมัติแล้ว" : " ไม่ได้รับอนุมัติ");
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
    body: JSON.stringify({ to: link.line_user_id, messages: [{ type: "text", text }] }),
  });
  await admin.from("line_notification_logs").insert({ event_key: eventKey, request_id: requestId, user_id: request.requester_user_id,
    line_user_id: link.line_user_id, event_type: eventType, status: res.ok ? "sent" : "failed", sent_at: res.ok ? new Date().toISOString() : null });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const channelSecret = Deno.env.get("LINE_CHANNEL_SECRET");
  const accessToken = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN") || "";
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!channelSecret || !url || !serviceKey) return json(500, { error: "LINE webhook is not configured" });

  const rawBody = await req.text();
  const signature = req.headers.get("x-line-signature") || "";
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(channelSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(signed)));
  if (!safeEqual(signature, expected)) return json(401, { error: "Invalid signature" });

  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return json(400, { error: "Invalid JSON" }); }
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  for (const event of (payload.events || [])) {
    const lineUserId = event?.source?.userId;
    if (!lineUserId) continue;

    if (event.type === "unfollow") {
      await admin.from("line_user_links").update({ is_active: false }).eq("line_user_id", lineUserId);
      continue;
    }

    if (event.type === "postback") {
      const data = new URLSearchParams(String(event.postback?.data || ""));
      const actionToken = data.get("t") || "";
      if (!actionToken) {
        if (event.replyToken && accessToken) {
          try { await reply(event.replyToken, "ไม่พบข้อมูลปุ่ม กรุณาเปิดระบบแลกเวรเพื่อตรวจสอบ", accessToken); } catch (error) { console.error("LINE postback reply failed", error); }
        }
        continue;
      }
      const tokenHash = await hashCode(actionToken);
      const { data: actionResult, error: actionError } = await admin.rpc("line_consume_action", {
        p_token_hash: tokenHash,
        p_line_user_id: lineUserId,
      });
      let actionText = "ดำเนินการเรียบร้อยแล้ว ระบบบันทึกผลและปรับปรุงสถานะคำขอให้แล้ว";
      if (actionError) {
        const raw = String(actionError.message || "");
        actionText = raw.includes("ถูกใช้งานไปแล้ว") ? "ปุ่มนี้ถูกใช้งานไปแล้ว กรุณาตรวจสอบสถานะในระบบ"
          : raw.includes("หมดอายุ") ? "ปุ่มนี้หมดอายุแล้ว กรุณาเปิดระบบแลกเวรเพื่อตรวจสอบ"
          : raw.includes("ไม่มีสิทธิ์") || raw.includes("ไม่ใช่ผู้") ? "บัญชี LINE นี้ไม่มีสิทธิ์ดำเนินการกับคำขอนี้"
          : raw.includes("สถานะ") || raw.includes("ขั้นตอน") ? "คำขอมีการเปลี่ยนแปลงแล้ว กรุณาตรวจสอบสถานะล่าสุดในระบบ"
          : "ไม่สามารถดำเนินการได้ กรุณาเปิดระบบแลกเวรเพื่อตรวจสอบ";
        console.error("LINE action failed", raw);
      } else if (actionResult?.action === "recipient_accept") {
        actionText = "ตอบรับการแลกเวรเรียบร้อยแล้ว ระบบส่งคำขอเข้าสู่ขั้นตอนอนุมัติ";
      } else if (actionResult?.action === "recipient_reject") {
        actionText = "บันทึกการไม่ตอบรับคำขอเรียบร้อยแล้ว";
      } else if (actionResult?.action === "approval_approve") {
        actionText = "อนุมัติคำขอเรียบร้อยแล้ว ระบบดำเนินการตามลำดับผู้อนุมัติถัดไป";
      } else if (actionResult?.action === "approval_reject") {
        actionText = "บันทึกผลไม่อนุมัติคำขอเรียบร้อยแล้ว";
      }
      const actedId = data.get("r");
      if (!actionError && actedId && accessToken) {
        try { await pushResult(admin, actedId, accessToken); } catch (error) { console.error("LINE result push failed", error); }
      }
      if (event.replyToken && accessToken) {
        try { await reply(event.replyToken, actionText, accessToken); } catch (error) { console.error("LINE postback reply failed", error); }
      }
      continue;
    }

    if (event.type !== "message" || event.message?.type !== "text") continue;
    const text = String(event.message.text || "").trim();
    if (text === "งานรอฉัน" && event.replyToken && accessToken) {
      try { await replyInbox(admin, event.replyToken, lineUserId, accessToken); } catch (error) {
        console.error("LINE inbox failed", error);
        await reply(event.replyToken, "โหลดรายการไม่สำเร็จ กรุณาเปิดระบบแลกเวร", accessToken);
      }
      continue;
    }
    const match = text.match(/^(?:LINK|เชื่อม)\s+(\d{8})$/i);
    if (!match) continue;

    const codeHash = await hashCode(match[1]);
    const now = new Date().toISOString();
    const { data: pending, error: pendingError } = await admin.from("line_link_codes")
      .select("id,user_id,expires_at")
      .eq("code_hash", codeHash).is("consumed_at", null).gt("expires_at", now).maybeSingle();

    let responseText = "ไม่พบรหัสเชื่อมบัญชี หรือรหัสหมดอายุแล้ว กรุณากลับไปสร้างรหัสใหม่ในระบบแลกเวร";
    if (!pendingError && pending) {
      const { data: lineOwner } = await admin.from("line_user_links")
        .select("user_id").eq("line_user_id", lineUserId).eq("is_active", true).maybeSingle();
      const { data: accountLink } = await admin.from("line_user_links")
        .select("line_user_id,is_active").eq("user_id", pending.user_id).maybeSingle();

      if (lineOwner && lineOwner.user_id !== pending.user_id) {
        responseText = "LINE บัญชีนี้เชื่อมกับบัญชีระบบอื่นอยู่แล้ว กรุณาติดต่อผู้ดูแลระบบ";
      } else if (accountLink?.is_active && accountLink.line_user_id !== lineUserId) {
        responseText = "บัญชีระบบนี้เชื่อมกับ LINE บัญชีอื่นอยู่แล้ว กรุณายกเลิกการเชื่อมบัญชีเดิมก่อน";
      } else {
        const { error: saveError } = await admin.from("line_user_links").upsert({
          user_id: pending.user_id,
          line_user_id: lineUserId,
          is_active: true,
          linked_at: now,
          friend_verified_at: now,
          updated_at: now,
        }, { onConflict: "user_id" });
        if (!saveError) {
          await admin.from("line_link_codes").update({ consumed_at: now }).eq("id", pending.id);
          responseText = "เชื่อมบัญชีกับระบบแลกเวรสำเร็จแล้ว กลับไปยังหน้าเว็บ ระบบจะเปิดให้ใช้งานโดยอัตโนมัติ";
        } else {
          responseText = "ไม่สามารถเชื่อมบัญชีได้ กรุณาลองใหม่หรือติดต่อผู้ดูแลระบบ";
        }
      }
    }

    if (event.replyToken && accessToken) {
      try { await reply(event.replyToken, responseText, accessToken); } catch (error) {
        console.error("LINE reply failed", error);
      }
    }
  }

  return json(200, { success: true });
});