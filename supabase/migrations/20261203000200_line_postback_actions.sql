-- Secure, single-use LINE Postback actions for recipient responses and approvals.
create table if not exists shift_exchange_private.line_action_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  request_id uuid not null references public.shift_change_requests(id) on delete cascade,
  intended_user_id uuid not null,
  action_code text not null check (action_code in ('recipient_accept','recipient_reject','approval_approve','approval_reject')),
  expected_status text not null,
  expected_step text,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists line_action_tokens_request_idx
  on shift_exchange_private.line_action_tokens(request_id, intended_user_id);
alter table shift_exchange_private.line_action_tokens enable row level security;
revoke all on table shift_exchange_private.line_action_tokens from public, anon, authenticated;

-- Only the service-role webhook/notification function may mint opaque action tokens.
create or replace function public.line_create_action_token(
  p_token_hash text, p_request_id uuid, p_intended_user_id uuid,
  p_action_code text, p_expected_status text, p_expected_step text default null
) returns boolean
language plpgsql security definer
set search_path = pg_catalog, public, shift_exchange_private
as $$
declare v_role text := current_setting('request.jwt.claim.role', true);
begin
  if v_role <> 'service_role' then raise exception 'forbidden'; end if;
  if p_action_code not in ('recipient_accept','recipient_reject','approval_approve','approval_reject') then
    raise exception 'invalid action';
  end if;
  insert into shift_exchange_private.line_action_tokens
    (token_hash,request_id,intended_user_id,action_code,expected_status,expected_step,expires_at)
  values (p_token_hash,p_request_id,p_intended_user_id,p_action_code,p_expected_status,p_expected_step,now()+interval '48 hours');
  return true;
end;
$$;

-- The webhook supplies the LINE user ID; this function binds it to the linked
-- application account, validates the pending workflow stage, and atomically acts.
create or replace function public.line_consume_action(
  p_token_hash text, p_line_user_id text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, auth, shift_exchange_private
as $$
declare
  v_token shift_exchange_private.line_action_tokens%rowtype;
  v_uid uuid;
  v_staff integer;
  v_request public.shift_change_requests%rowtype;
  v_decision text;
  v_result jsonb;
begin
  if current_setting('request.jwt.claim.role', true) <> 'service_role' then
    raise exception 'forbidden';
  end if;
  select l.user_id into v_uid from public.line_user_links l
  where l.line_user_id=p_line_user_id and l.is_active=true;
  if v_uid is null then raise exception 'บัญชี LINE นี้ยังไม่ได้เชื่อมกับผู้ใช้งาน'; end if;

  select * into v_token from shift_exchange_private.line_action_tokens
  where token_hash=p_token_hash for update;
  if not found then raise exception 'ไม่พบปุ่มดำเนินการ หรือปุ่มไม่ถูกต้อง'; end if;
  if v_token.consumed_at is not null then raise exception 'ปุ่มนี้ถูกใช้งานไปแล้ว'; end if;
  if v_token.expires_at <= now() then raise exception 'ปุ่มนี้หมดอายุแล้ว กรุณาเปิดระบบแลกเวร'; end if;
  if v_token.intended_user_id <> v_uid then raise exception 'บัญชี LINE นี้ไม่มีสิทธิ์ดำเนินการ'; end if;

  select * into v_request from public.shift_change_requests
  where id=v_token.request_id for update;
  if not found then raise exception 'ไม่พบคำขอแลกเวร'; end if;
  if v_request.status <> v_token.expected_status then
    raise exception 'สถานะคำขอเปลี่ยนแปลงแล้ว กรุณาตรวจสอบในระบบ';
  end if;
  select staff_directory_id into v_staff from public.profiles where user_id=v_uid;

  if v_token.action_code in ('recipient_accept','recipient_reject') then
    if v_request.status <> 'waiting_recipient'
       or v_request.recipient_staff_directory_id is distinct from v_staff then
      raise exception 'บัญชีนี้ไม่ใช่ผู้รับคำขอ หรือคำขอไม่ได้รอการตอบรับแล้ว';
    end if;
    v_decision := case v_token.action_code when 'recipient_accept' then 'accepted' else 'rejected' end;
    update shift_exchange_private.line_action_tokens set consumed_at=now() where id=v_token.id;
    perform set_config('request.jwt.claim.sub',v_uid::text,true);
    v_result := shift_exchange_private.respond_to_shift_change_request(v_request.id,v_decision,null);
  else
    if v_token.expected_step is distinct from
      (case v_request.status when 'waiting_unit_head' then 'unit_head'
       when 'waiting_group_head' then 'group_head' when 'waiting_refer_head' then 'refer_head'
       when 'waiting_nursing_head' then 'nursing_head' else null end) then
      raise exception 'ขั้นตอนอนุมัติเปลี่ยนแปลงแล้ว กรุณาตรวจสอบในระบบ';
    end if;
    if v_token.expected_step='refer_head' then
      if v_request.request_type<>'refer' or v_staff not in (378,411)
         or v_staff=v_request.requester_staff_directory_id then
        raise exception 'บัญชีนี้ไม่มีสิทธิ์อนุมัติคำขอ Refer';
      end if;
    elsif not exists (
      select 1 from public.shift_change_approvals a
      where a.request_id=v_request.id and a.step_code=v_token.expected_step
        and a.decision='pending' and a.approver_staff_directory_id=v_staff
    ) then
      raise exception 'บัญชีนี้ไม่ใช่ผู้อนุมัติในขั้นตอนปัจจุบัน';
    end if;
    v_decision := case v_token.action_code when 'approval_approve' then 'approved' else 'rejected' end;
    update shift_exchange_private.line_action_tokens set consumed_at=now() where id=v_token.id;
    perform set_config('request.jwt.claim.sub',v_uid::text,true);
    v_result := shift_exchange_private.decide_shift_change_approval(v_request.id,v_decision,null);
  end if;
  perform set_config('request.jwt.claim.sub','',true);
  return jsonb_build_object('success',true,'action',v_token.action_code,'result',v_result);
exception when others then
  perform set_config('request.jwt.claim.sub','',true);
  raise;
end;
$$;

revoke all on function public.line_create_action_token(text,uuid,uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.line_consume_action(text,text) from public, anon, authenticated;
grant execute on function public.line_create_action_token(text,uuid,uuid,text,text,text) to service_role;
grant execute on function public.line_consume_action(text,text) to service_role;
