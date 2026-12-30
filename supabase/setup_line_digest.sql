-- สรุปงานรออนุมัติให้ผู้อนุมัติ จันทร์-ศุกร์ 08:00 น. (01:00 UTC)
-- แทนค่า <ANON_KEY> และ <DIGEST_SECRET> ก่อนรันใน SQL Editor (ห้าม commit ค่าจริง)
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('shift-exchange-line-digest', '0 1 * * 1-5', $$
  select net.http_post(
    url := 'https://bzxshjpxjbliliipvctm.supabase.co/functions/v1/shift-exchange-line-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <ANON_KEY>',
      'x-digest-secret', '<DIGEST_SECRET>'),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);
