-- 경영평가 실적 점검 대시보드 · Supabase 공유 DB 구성 (프로젝트: dccoboard, 서울 리전)
-- 이미 적용되어 있습니다. 새 프로젝트에 다시 만들 때 SQL Editor에 붙여 넣어 실행하세요.

create table public.performance_rows (
  id text primary key check (char_length(id) between 1 and 64),
  sort_order double precision not null,
  indicator text not null check (char_length(indicator) <= 200),        -- 지표
  points numeric,                                                        -- 배점
  eval_item text check (char_length(eval_item) <= 2000),                -- 평가항목
  detail text check (char_length(detail) <= 5000),                      -- 세부평가내용
  check_item text check (char_length(check_item) <= 5000),              -- 점검항목
  owner_dept text check (char_length(owner_dept) <= 200),               -- 담당부서
  writer_dept text check (char_length(writer_dept) <= 200),             -- 작성부서
  status text check (char_length(status) <= 50),                        -- 추진여부
  progress numeric check (progress is null or progress between -1000 and 1000), -- 추진현황(%)
  done_date text check (char_length(done_date) <= 200),                 -- 완료일
  action_text text check (char_length(action_text) <= 10000),           -- 추진사항
  updated_by text check (char_length(updated_by) <= 100),               -- 입력자(선택)
  updated_at timestamptz not null default now()
);
create index performance_rows_sort_order_idx on public.performance_rows (sort_order);

create table public.app_meta (key text primary key, value text not null);   -- 마지막 변경 시각
insert into public.app_meta (key, value) values ('updated_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));

-- 변경기록 (공개 API에 노출되지 않음 · 삭제·잘못된 수정 복구용)
create schema if not exists private;
create table private.performance_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  action text not null, row_id text, editor text, old_row jsonb, new_row jsonb
);

create or replace function private.log_performance_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ts text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if tg_op = 'UPDATE' or tg_op = 'INSERT' then new.updated_at := now(); end if;
  insert into private.performance_log (action, row_id, editor, old_row, new_row)
  values (tg_op, coalesce(new.id, old.id),
          case when tg_op = 'DELETE' then old.updated_by else new.updated_by end,
          case when tg_op = 'INSERT' then null else to_jsonb(old) end,
          case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  insert into public.app_meta (key, value) values ('updated_at', ts)
  on conflict (key) do update set value = excluded.value;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function private.log_performance_change() from public, anon, authenticated;
create trigger performance_rows_log before insert or update or delete on public.performance_rows
for each row execute function private.log_performance_change();

-- 누구나 실적을 보고 추가·수정·삭제 가능 (테이블 통째 삭제 TRUNCATE 는 불가), 변경 시각은 보기만
alter table public.performance_rows enable row level security;
alter table public.app_meta enable row level security;
alter table private.performance_log enable row level security;
revoke all on public.performance_rows from anon, authenticated;
grant select, insert, update, delete on public.performance_rows to anon, authenticated;
revoke all on public.app_meta from anon, authenticated;
grant select on public.app_meta to anon, authenticated;
revoke all on private.performance_log from anon, authenticated;
create policy "anyone can read rows" on public.performance_rows for select to anon, authenticated using (true);
create policy "anyone can add rows" on public.performance_rows for insert to anon, authenticated with check (true);
create policy "anyone can edit rows" on public.performance_rows for update to anon, authenticated using (true) with check (true);
create policy "anyone can delete rows" on public.performance_rows for delete to anon, authenticated using (true);
create policy "anyone can read meta" on public.app_meta for select to anon, authenticated using (true);

-- [복구 예시] 최근 변경기록 보기:
--   select at, action, row_id, editor, old_row->>'action_text' as 이전, new_row->>'action_text' as 이후
--   from private.performance_log order by id desc limit 50;
