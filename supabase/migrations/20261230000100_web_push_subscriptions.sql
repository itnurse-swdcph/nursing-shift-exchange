create table if not exists public.web_push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  updated_at timestamptz not null default now()
);
alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from anon, authenticated;
grant all on public.web_push_subscriptions to service_role;

create or replace function public.save_web_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public, pg_catalog as $$
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  insert into web_push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now();
end $$;
create or replace function public.delete_web_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public, pg_catalog as $$
  delete from web_push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;
revoke all on function public.save_web_push_subscription(text,text,text), public.delete_web_push_subscription(text) from public, anon;
grant execute on function public.save_web_push_subscription(text,text,text), public.delete_web_push_subscription(text) to authenticated;
