-- 푸시 알림 구독 저장 (기기마다 1줄)
create table if not exists public.push_subs (
  endpoint text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  sub jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "push own" on public.push_subs;
create policy "push own" on public.push_subs for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(household_id));
grant select, insert, update, delete on public.push_subs to authenticated;

-- 서버 전용 설정(알림 서명 키). 정책이 없으므로 앱 사용자는 읽을 수 없고, 서버(service key)만 읽습니다.
create table if not exists public.app_secrets (
  name text primary key,
  value text not null
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
