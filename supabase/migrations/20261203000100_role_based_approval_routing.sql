-- Correct shift-exchange approval routing by requester organizational role.
-- General staff: unit head, or group head when the unit has no unit head; then nursing head.
-- Unit heads: group head, then nursing head.
-- Group heads: nursing head only.
do $migration$
declare
  v_definition text;
  v_unit_old text := $unit_old$
    and (replace(trim(coalesce(h.org_role,'')),' ','')='หัวหน้างาน' or h.source_row in (2,6,21,148,165))
$unit_old$;
  v_unit_new text := $unit_new$
    and replace(trim(coalesce(h.org_role,'')),' ','')='หัวหน้างาน'
$unit_new$;
  v_old text := $old$
  -- General staff use only two approval stages: unit head and nursing head.
  -- Keep the group_head record skipped for legacy workflow compatibility.
  if replace(trim(coalesce(v_requester.org_role,'')),' ','') not in ('หัวหน้างาน','หัวหน้ากลุ่มงาน')
     and v_requester.source_row<>v_final_id then
    v_group_id:=v_final_id;
    v_group_skipped:=true;
    v_final_skipped:=false;
    if v_unit_id is null or v_unit_id=v_final_id then
      v_unit_skipped:=true;
    end if;
  end if;
$old$;
  v_new text := $new$
  -- Route by the requester's organizational role.
  -- General staff: unit head, or group head when no unit head exists; then nursing head.
  -- Unit heads: group head, then nursing head.
  -- Group heads: nursing head only.
  if replace(trim(coalesce(v_requester.org_role,'')),' ','')='หัวหน้างาน' then
    if v_unit_id is not null then
      v_group_id:=v_final_id;
      v_group_skipped:=true;
      v_final_skipped:=false;
      if v_unit_id=v_final_id then
        v_unit_skipped:=true;
      end if;
    else
      v_unit_skipped:=true;
      if v_group_id is null then
        v_group_id:=v_final_id;
      end if;
      v_group_skipped:=false;
      if v_group_id=v_final_id then
        v_final_skipped:=true;
      end if;
    end if;
  elsif replace(trim(coalesce(v_requester.org_role,'')),' ','')='หัวหน้ากลุ่มงาน' then
    v_unit_skipped:=true;
    v_group_id:=v_final_id;
    v_group_skipped:=true;
    v_final_skipped:=false;
  else
    if v_unit_id is null then
      v_unit_id:=coalesce(v_group_id,v_final_id);
    end if;
    v_unit_skipped:=(v_unit_id=v_final_id);
    v_group_id:=v_final_id;
    v_group_skipped:=true;
    v_final_skipped:=false;
  end if;
$new$;
begin
  v_definition := pg_get_functiondef(
    'shift_exchange_private.create_shift_change_request(integer,text,date,text,text,date,boolean,date,text,text)'::regprocedure
  );
  if position(v_unit_old in v_definition)=0 then
    raise exception 'Expected unit-head matching clause was not found; refusing to alter workflow';
  end if;
  v_definition := replace(v_definition,v_unit_old,v_unit_new);
  if position(v_old in v_definition)=0 then
    raise exception 'Expected approval-routing block was not found; refusing to alter workflow';
  end if;
  v_definition := replace(v_definition,v_old,v_new);
  execute v_definition;
end;
$migration$;