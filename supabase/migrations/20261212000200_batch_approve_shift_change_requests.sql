create or replace function public.approve_shift_change_requests(p_request_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, shift_exchange_private
as $function$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
  v_target_staff integer;
  v_ids uuid[];
  v_request_id uuid;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;

  select array_agg(distinct u.request_id order by u.request_id)
    into v_ids
  from unnest(coalesce(p_request_ids, array[]::uuid[])) as u(request_id)
  where u.request_id is not null;

  v_count := coalesce(cardinality(v_ids), 0);
  if v_count < 1 then raise exception 'กรุณาเลือกรายการที่ต้องการอนุมัติ'; end if;
  if v_count > 100 then raise exception 'อนุมัติพร้อมกันได้ไม่เกิน 100 รายการต่อครั้ง'; end if;

  select target_user_id, target_staff_directory_id
    into v_target, v_target_staff
  from shift_exchange_private.impersonation_sessions
  where admin_user_id = v_uid;

  if shift_exchange_private.is_central_admin(v_uid) then
    if v_target is null then
      raise exception 'กรุณาเลือกบุคลากรที่ต้องการทดสอบแทนก่อน';
    end if;
    perform set_config('request.jwt.claim.sub', v_target::text, true);
  end if;

  for v_request_id in
    select unnest(v_ids) order by 1
  loop
    v_result := shift_exchange_private.decide_shift_change_approval(v_request_id, 'approved', null);
    v_results := v_results || jsonb_build_array(v_result);

    if shift_exchange_private.is_central_admin(v_uid) then
      insert into shift_exchange_private.impersonation_audit(
        admin_user_id, target_user_id, target_staff_directory_id,
        action, request_id, decision, details
      ) values (
        v_uid, v_target, v_target_staff,
        'decide_approval', v_request_id, 'approved',
        jsonb_build_object('batch', true)
      );
    end if;
  end loop;

  if shift_exchange_private.is_central_admin(v_uid) then
    perform set_config('request.jwt.claim.sub', v_uid::text, true);
  end if;

  return jsonb_build_object('approved_count', v_count, 'results', v_results);
end;
$function$;

revoke all on function public.approve_shift_change_requests(uuid[]) from public;
revoke all on function public.approve_shift_change_requests(uuid[]) from anon;
grant execute on function public.approve_shift_change_requests(uuid[]) to authenticated;
