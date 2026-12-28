-- Poker multiplayer: server-side game for the Jsenv poker page.
-- Everything that must be trusted lives here. The page never deals and never
-- sees another player's cards. Run this once in the Supabase SQL editor.
-- Re-runnable: it drops and recreates the poker objects only.

create table if not exists public.poker_profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 24),
  created_at   timestamptz not null default now()
);

create table if not exists public.poker_tables (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  name           text not null check (char_length(name) between 1 and 40),
  host_id        uuid not null references auth.users(id) on delete cascade,
  max_seats      int  not null default 6 check (max_seats between 2 and 9),
  small_blind    int  not null default 10 check (small_blind > 0),
  big_blind      int  not null default 20 check (big_blind > 0),
  starting_stack int  not null default 2000 check (starting_stack > 0),
  status         text not null default 'waiting' check (status in ('waiting','playing','closed')),
  created_at     timestamptz not null default now(),
  last_activity  timestamptz not null default now()
);

create table if not exists public.poker_seats (
  table_id  uuid not null references public.poker_tables(id) on delete cascade,
  seat      int  not null check (seat between 0 and 8),
  user_id   uuid references auth.users(id) on delete set null,
  is_bot     boolean not null default false,
  bot_level  text check (bot_level in ('easy','medium','hard','extreme')),
  bot_name   text,
  stack     int  not null default 0 check (stack >= 0),
  joined_at timestamptz not null default now(),
  away_since timestamptz,          -- set when their turn timed out; not dealt in until they are back
  primary key (table_id, seat)
);
alter table public.poker_seats add column if not exists away_since timestamptz;
create unique index if not exists poker_seats_one_per_user on public.poker_seats (table_id, user_id) where user_id is not null;

create table if not exists public.poker_hands (
  id          uuid primary key default gen_random_uuid(),
  table_id    uuid not null references public.poker_tables(id) on delete cascade,
  hand_no     int  not null,
  street      text not null default 'preflop' check (street in ('preflop','flop','turn','river','done')),
  button_seat int  not null,
  sb_seat     int,
  bb_seat     int,
  board       text[] not null default '{}',
  pot         int  not null default 0,
  current_bet int  not null default 0,
  min_raise   int  not null default 0,
  turn_seat   int,
  deck_pos    int  not null default 0,
  turn_since  timestamptz not null default now(),  -- when the current turn started
  results     jsonb,
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  unique (table_id, hand_no)
);

alter table public.poker_hands add column if not exists turn_since timestamptz not null default now();

create table if not exists public.poker_hand_seats (
  hand_id      uuid not null references public.poker_hands(id) on delete cascade,
  seat         int  not null,
  user_id      uuid not null,
  start_stack  int  not null,
  stack        int  not null,
  bet          int  not null default 0,
  contributed  int  not null default 0,
  folded       boolean not null default false,
  all_in       boolean not null default false,
  has_acted    boolean not null default false,
  raise_rights boolean not null default true,
  last_action  text,
  primary key (hand_id, seat)
);

-- The undealt deck. No policy at all: not readable by any client, only by the
-- SECURITY DEFINER functions below (which run as the table owner).
create table if not exists public.poker_deck (
  hand_id uuid not null references public.poker_hands(id) on delete cascade,
  pos     int  not null,
  card    text not null,
  primary key (hand_id, pos)
);

-- A player's own two cards. RLS: you can select your rows and nothing else.
create table if not exists public.poker_hole_cards (
  hand_id uuid not null references public.poker_hands(id) on delete cascade,
  seat    int  not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  cards   text[] not null check (array_length(cards,1) = 2),
  primary key (hand_id, seat)
);

create table if not exists public.poker_actions (
  id         bigserial primary key,
  hand_id    uuid not null references public.poker_hands(id) on delete cascade,
  seq        int  not null,
  seat       int,
  user_id    uuid,
  street     text not null,
  action     text not null,
  amount     int  not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists poker_actions_hand on public.poker_actions (hand_id, seq);
-- set when the turn clock made the move instead of the player
alter table public.poker_actions add column if not exists auto boolean not null default false;

-- The table's own text chat. It lives in the database, not on the broadcast channel,
-- so a refresh keeps the conversation and a message can never be forged: the channel
-- only carries a nudge to re-read this table.
create table if not exists public.poker_chat (
  id         bigserial primary key,
  table_id   uuid not null references public.poker_tables(id) on delete cascade,
  user_id    uuid not null,
  seat       int,
  body       text not null check (char_length(body) between 1 and 240),
  created_at timestamptz not null default now()
);
create index if not exists poker_chat_table on public.poker_chat (table_id, id desc);

-- A bot seat has no auth user, so the two tables that carry a hand's cards and
-- stacks must allow a null there. A null user_id can never match auth.uid(),
-- so a bot's cards stay invisible to every client by the same rule as a human's.
alter table public.poker_seats add column if not exists is_bot boolean not null default false;
alter table public.poker_seats add column if not exists bot_level text;
alter table public.poker_seats add column if not exists bot_name text;
alter table public.poker_seats add column if not exists seat_name text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'poker_seats_bot_level_check') then
    alter table public.poker_seats add constraint poker_seats_bot_level_check
      check (bot_level in ('easy','medium','hard','extreme'));
  end if;
end $$;
alter table public.poker_hand_seats alter column user_id drop not null;
alter table public.poker_hole_cards alter column user_id drop not null;

-- ---------------------------------------------------------------- helpers
create or replace function public.poker_is_seated(p_table uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.poker_seats s
                 where s.table_id = p_table and s.user_id = auth.uid());
$$;

-- Who runs the table. The creator owns it; if the owner's seat is gone, or the
-- owner has been timed out and marked away while somebody else is present, the
-- longest-seated present player takes it. A table with players is never ownerless.
create or replace function public.poker_ensure_owner(p_table_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_host uuid; v_new uuid;
begin
  select host_id into v_host from public.poker_tables where id = p_table_id;
  if v_host is null and not exists (select 1 from public.poker_tables where id = p_table_id) then
    return null;
  end if;
  if exists (select 1 from public.poker_seats
              where table_id = p_table_id and user_id = v_host and away_since is null) then
    return v_host;
  end if;

  select host_id into v_host from public.poker_tables where id = p_table_id for update;
  if exists (select 1 from public.poker_seats
              where table_id = p_table_id and user_id = v_host and away_since is null) then
    return v_host;
  end if;

  select user_id into v_new from public.poker_seats
   where table_id = p_table_id and user_id is not null and away_since is null
   order by joined_at, seat limit 1;
  if v_new is null then
    select user_id into v_new from public.poker_seats
     where table_id = p_table_id and user_id is not null
     order by joined_at, seat limit 1;
  end if;
  if v_new is null then return null; end if;
  if v_new <> v_host then
    update public.poker_tables set host_id = v_new, last_activity = now() where id = p_table_id;
  end if;
  return v_new;
end $$;

create or replace function public.poker_rank_of(p_card text) returns int
language sql immutable as $$
  select case left(p_card, 1)
    when '2' then 0 when '3' then 1 when '4' then 2 when '5' then 3 when '6' then 4 when '7' then 5
    when '8' then 6 when '9' then 7 when 'T' then 8 when 'J' then 9 when 'Q' then 10 when 'K' then 11
    when 'A' then 12 else 0 end;
$$;

create or replace function public.poker_score(p_cat int, p_tie int[]) returns int
language sql immutable as $$
  select p_cat * 759375
       + coalesce(p_tie[1],0) * 50625 + coalesce(p_tie[2],0) * 3375
       + coalesce(p_tie[3],0) * 225   + coalesce(p_tie[4],0) * 15
       + coalesce(p_tie[5],0);
$$;

create or replace function public.poker_straight_high(p_mask int) returns int
language plpgsql immutable as $$
declare hi int; m int; wheel int;
begin
  for hi in reverse 12..4 loop
    m := ((1 << (hi + 1)) - 1) # ((1 << (hi - 4)) - 1);
    if (p_mask & m) = m then return hi; end if;
  end loop;
  wheel := (1 << 12) | (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3);
  if (p_mask & wheel) = wheel then return 3; end if;
  return -1;
end $$;

-- Score 5 to 7 cards; higher is better. Same category order as the game's
-- engine, but this one ranks a full house above a flush (7 cards can hold both).
create or replace function public.poker_eval7(p_cards text[]) returns int
language plpgsql immutable as $$
declare
  rc int[] := array_fill(0, array[13]);
  sc int[] := array_fill(0, array[4]);
  mask int := 0;
  fmask int := 0;
  fr int[] := '{}';
  flush_suit int := -1;
  i int; r int; su int; st int; t int;
  quads int := -1;
  trips int[] := '{}';
  pairs int[] := '{}';
  kick int[] := '{}';
begin
  for i in 1 .. array_length(p_cards, 1) loop
    r  := position(substr(p_cards[i], 1, 1) in '23456789TJQKA') - 1;
    su := position(substr(p_cards[i], 2, 1) in 'shdc') - 1;
    if r < 0 or su < 0 then raise exception 'bad card %', p_cards[i]; end if;
    rc[r + 1] := rc[r + 1] + 1;
    sc[su + 1] := sc[su + 1] + 1;
    mask := mask | (1 << r);
  end loop;

  for i in 1 .. 4 loop
    if sc[i] >= 5 then flush_suit := i - 1; end if;
  end loop;

  if flush_suit >= 0 then
    for i in 1 .. array_length(p_cards, 1) loop
      su := position(substr(p_cards[i], 2, 1) in 'shdc') - 1;
      if su = flush_suit then
        r := position(substr(p_cards[i], 1, 1) in '23456789TJQKA') - 1;
        fmask := fmask | (1 << r);
        fr := fr || r;
      end if;
    end loop;
    st := public.poker_straight_high(fmask);
    if st >= 0 then return public.poker_score(8, array[st]); end if;
  end if;

  for r in reverse 12 .. 0 loop
    t := rc[r + 1];
    if t = 4 then quads := r;
    elsif t = 3 then trips := trips || r;
    elsif t = 2 then pairs := pairs || r;
    end if;
  end loop;

  if quads >= 0 then
    select max(g.x) into i from generate_series(0, 12) as g(x)
      where g.x <> quads and rc[g.x + 1] > 0;
    return public.poker_score(7, array[quads, i]);
  end if;
  if array_length(trips, 1) >= 2 then
    return public.poker_score(6, array[trips[1], trips[2]]);
  end if;
  if array_length(trips, 1) = 1 and array_length(pairs, 1) >= 1 then
    return public.poker_score(6, array[trips[1], pairs[1]]);
  end if;

  if flush_suit >= 0 then
    select array_agg(g.x order by g.x desc) into fr from unnest(fr) as g(x);
    return public.poker_score(5, fr[1:5]);
  end if;

  st := public.poker_straight_high(mask);
  if st >= 0 then return public.poker_score(4, array[st]); end if;

  if array_length(trips, 1) = 1 then
    select array_agg(g.x order by g.x desc) into kick from generate_series(0, 12) as g(x)
      where g.x <> trips[1] and rc[g.x + 1] > 0;
    return public.poker_score(3, array[trips[1], kick[1], kick[2]]);
  end if;
  if array_length(pairs, 1) >= 2 then
    select array_agg(g.x order by g.x desc) into kick from generate_series(0, 12) as g(x)
      where g.x <> pairs[1] and g.x <> pairs[2] and rc[g.x + 1] > 0;
    return public.poker_score(2, array[pairs[1], pairs[2], kick[1]]);
  end if;
  if array_length(pairs, 1) = 1 then
    select array_agg(g.x order by g.x desc) into kick from generate_series(0, 12) as g(x)
      where g.x <> pairs[1] and rc[g.x + 1] > 0;
    return public.poker_score(1, array[pairs[1], kick[1], kick[2], kick[3]]);
  end if;
  select array_agg(g.x order by g.x desc) into kick from generate_series(0, 12) as g(x)
    where rc[g.x + 1] > 0;
  return public.poker_score(0, kick[1:5]);
end $$;

-- The five cards that actually make a hand. Same evaluator, so the cards it
-- returns and the score it reports can never disagree.
create or replace function public.poker_best_five(p_cards text[]) returns jsonb
language plpgsql immutable as $$
declare
  n int := coalesce(array_length(p_cards, 1), 0);
  i int; j int; k int; l int; m int;
  best int := -1; best_cards text[] := null; c text[]; sc int;
begin
  if n = 0 then return jsonb_build_object('score', null, 'five', '[]'::jsonb); end if;
  if n < 5 then
    return jsonb_build_object('score', public.poker_eval7(p_cards), 'five', to_jsonb(p_cards));
  end if;
  for i in 1 .. n - 4 loop
    for j in i + 1 .. n - 3 loop
      for k in j + 1 .. n - 2 loop
        for l in k + 1 .. n - 1 loop
          for m in l + 1 .. n loop
            c := array[p_cards[i], p_cards[j], p_cards[k], p_cards[l], p_cards[m]];
            sc := public.poker_eval7(c);
            if sc > best then best := sc; best_cards := c; end if;
          end loop;
        end loop;
      end loop;
    end loop;
  end loop;
  return jsonb_build_object('score', best, 'five', to_jsonb(best_cards));
end $$;

-- Realtime: an UPDATE row carries only the primary key unless the table says
-- otherwise, and a subscription filtered on table_id cannot match that, so the
-- hand's own updates (pot, whose turn, the street) never reached the page.
alter table public.poker_tables     replica identity full;
alter table public.poker_hands      replica identity full;
alter table public.poker_seats      replica identity full;
alter table public.poker_chat       replica identity full;
alter table public.poker_hand_seats replica identity full;
alter table public.poker_actions    replica identity full;

-- ---------------------------------------------------------------- RLS
alter table public.poker_profiles    enable row level security;
alter table public.poker_tables      enable row level security;
alter table public.poker_seats       enable row level security;
alter table public.poker_hands       enable row level security;
alter table public.poker_hand_seats  enable row level security;
alter table public.poker_deck        enable row level security;
alter table public.poker_hole_cards  enable row level security;
alter table public.poker_actions     enable row level security;
alter table public.poker_chat        enable row level security;

drop policy if exists poker_profiles_read on public.poker_profiles;
create policy poker_profiles_read on public.poker_profiles for select to authenticated using (true);
drop policy if exists poker_profiles_self on public.poker_profiles;
create policy poker_profiles_self on public.poker_profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists poker_tables_read on public.poker_tables;
create policy poker_tables_read on public.poker_tables for select to authenticated using (true);

drop policy if exists poker_seats_read on public.poker_seats;
create policy poker_seats_read on public.poker_seats for select to authenticated
  using (user_id = auth.uid() or public.poker_is_seated(table_id));

drop policy if exists poker_hands_read on public.poker_hands;
create policy poker_hands_read on public.poker_hands for select to authenticated
  using (public.poker_is_seated(table_id));

drop policy if exists poker_hand_seats_read on public.poker_hand_seats;
create policy poker_hand_seats_read on public.poker_hand_seats for select to authenticated
  using (exists (select 1 from public.poker_hands h
                 where h.id = hand_id and public.poker_is_seated(h.table_id)));

-- The point of the whole design: you see your own cards, never anyone else's.
drop policy if exists poker_hole_cards_own on public.poker_hole_cards;
create policy poker_hole_cards_own on public.poker_hole_cards for select to authenticated
  using (user_id = auth.uid());

drop policy if exists poker_chat_read on public.poker_chat;
create policy poker_chat_read on public.poker_chat for select to authenticated
  using (public.poker_is_seated(table_id));
-- no insert, update or delete policy: poker_say() is the only way in.

drop policy if exists poker_actions_read on public.poker_actions;
create policy poker_actions_read on public.poker_actions for select to authenticated
  using (exists (select 1 from public.poker_hands h
                 where h.id = hand_id and public.poker_is_seated(h.table_id)));

-- poker_deck gets no policy on purpose: nothing can select from it but the
-- SECURITY DEFINER functions below.

-- Supabase grants new tables to anon/authenticated by default. Strip that first:
-- without this a player could update their own seat row and set their stack.
do $$ begin
  execute 'revoke all on public.poker_profiles, public.poker_tables, public.poker_seats,
           public.poker_hands, public.poker_hand_seats, public.poker_deck,
           public.poker_hole_cards, public.poker_actions, public.poker_chat from authenticated';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.poker_profiles, public.poker_tables, public.poker_seats,
             public.poker_hands, public.poker_hand_seats, public.poker_deck,
             public.poker_hole_cards, public.poker_actions, public.poker_chat from anon';
  end if;
  execute 'revoke all on sequence public.poker_actions_id_seq from authenticated';
  execute 'revoke all on sequence public.poker_chat_id_seq from authenticated';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on sequence public.poker_actions_id_seq from anon';
    execute 'revoke all on sequence public.poker_chat_id_seq from anon';
  end if;
end $$;
grant select on public.poker_profiles, public.poker_tables, public.poker_seats,
                public.poker_hands, public.poker_hand_seats, public.poker_hole_cards,
                public.poker_actions, public.poker_chat to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.poker_tables; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.poker_seats; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.poker_hands; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.poker_hand_seats; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.poker_actions; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.poker_chat; exception when duplicate_object then null; end;
  end if;
end $$;

-- ---------------------------------------------------------------- lobby
create or replace function public.poker_set_name(p_name text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_name text := btrim(p_name); v_tag text;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  -- every guest who does not type a name still needs a name of his own, or the
  -- table shows two "ضيف" and nobody can tell who won
  if v_name = '' or v_name = 'ضيف' or v_name = 'لاعب' then
    v_tag := upper(right(replace(v_uid::text, '-', ''), 4));
    v_name := 'ضيف ' || v_tag;
    if exists (select 1 from public.poker_profiles p
                where p.display_name = v_name and p.user_id <> v_uid) then
      v_name := 'ضيف ' || upper(right(replace(v_uid::text, '-', ''), 6));
    end if;
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 24 then
    raise exception 'name must be 1 to 24 characters';
  end if;
  insert into public.poker_profiles(user_id, display_name) values (v_uid, v_name)
    on conflict (user_id) do update set display_name = excluded.display_name;
  return v_name;
end $$;

create or replace function public.poker_new_code() returns text
language plpgsql volatile as $$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text := ''; i int;
begin
  for i in 1..6 loop
    c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return c;
end $$;

create or replace function public.poker_create_table(
  p_name text, p_max_seats int default 6, p_small_blind int default 10,
  p_big_blind int default 20, p_starting_stack int default 2000)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid; v_code text; v_try int := 0;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.poker_profiles where user_id = v_uid) then
    raise exception 'pick a name first';
  end if;
  loop
    v_try := v_try + 1;
    v_code := public.poker_new_code();
    exit when not exists (select 1 from public.poker_tables where code = v_code);
    if v_try > 20 then raise exception 'could not make a code'; end if;
  end loop;
  insert into public.poker_tables(code, name, host_id, max_seats, small_blind, big_blind, starting_stack)
    values (v_code, btrim(p_name), v_uid, p_max_seats, p_small_blind, p_big_blind, p_starting_stack)
    returning id into v_id;
  insert into public.poker_seats(table_id, seat, user_id, stack)
    values (v_id, 0, v_uid, p_starting_stack);
  return jsonb_build_object('table_id', v_id, 'code', v_code, 'seat', 0);
end $$;

create or replace function public.poker_join(p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_t public.poker_tables;
  v_seat int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into v_t from public.poker_tables where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'no table with that code'; end if;
  if v_t.status = 'closed' then raise exception 'that table is closed'; end if;

  select seat into v_seat from public.poker_seats where table_id = v_t.id and user_id = v_uid;
  if found then
    return jsonb_build_object('table_id', v_t.id, 'code', v_t.code, 'seat', v_seat);
  end if;

  select s into v_seat from generate_series(0, v_t.max_seats - 1) s
    where not exists (select 1 from public.poker_seats p where p.table_id = v_t.id and p.seat = s)
    order by s limit 1;
  if v_seat is null then raise exception 'table is full'; end if;

  insert into public.poker_seats(table_id, seat, user_id, stack)
    values (v_t.id, v_seat, v_uid, v_t.starting_stack);
  update public.poker_tables set last_activity = now() where id = v_t.id;
  perform public.poker_ensure_owner(v_t.id);
  return jsonb_build_object('table_id', v_t.id, 'code', v_t.code, 'seat', v_seat);
end $$;

create or replace function public.poker_leave(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_seat int;
  v_hand uuid; v_hs int; v_turn int; v_live int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  -- leaving mid-hand takes you out of the hand first, so the others are never stuck
  -- waiting on a seat that is gone
  select h.id, hs.seat, h.turn_seat into v_hand, v_hs, v_turn
    from public.poker_hands h join public.poker_hand_seats hs on hs.hand_id = h.id
   where h.table_id = p_table_id and h.finished_at is null and hs.user_id = v_uid
     and not hs.folded and not hs.all_in
   limit 1;
  if v_hand is not null then
    if v_turn = v_hs then
      perform public.poker_act(p_table_id, 'fold', null);
    else
      update public.poker_hand_seats set folded = true, last_action = 'fold'
       where hand_id = v_hand and seat = v_hs;
      select count(*) into v_live from public.poker_hand_seats where hand_id = v_hand and not folded;
      if v_live = 1 then perform public.poker_finish_by_fold(v_hand); end if;
    end if;
  end if;
  delete from public.poker_seats where table_id = p_table_id and user_id = v_uid returning seat into v_seat;
  update public.poker_tables set last_activity = now() where id = p_table_id;
  perform public.poker_ensure_owner(p_table_id);
  return jsonb_build_object('left', v_seat is not null);
end $$;

-- ---------------------------------------------------------------- dealing
create or replace function public.poker_shuffled_deck() returns text[]
language sql volatile as $$
  select array_agg(c order by gen_random_uuid())
  from (select r || s as c
        from unnest(array['2','3','4','5','6','7','8','9','T','J','Q','K','A']) as a(r),
             unnest(array['s','h','d','c']) as b(s)) x;
$$;

create or replace function public.poker_deal_street(p_hand_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_h public.poker_hands;
  v_next text;
  v_count int;
  v_cards text[];
begin
  select * into v_h from public.poker_hands where id = p_hand_id for update;
  if v_h.street = 'preflop' then v_next := 'flop'; v_count := 3;
  elsif v_h.street = 'flop' then v_next := 'turn'; v_count := 1;
  elsif v_h.street = 'turn' then v_next := 'river'; v_count := 1;
  else raise exception 'no more streets after %', v_h.street;
  end if;
  select array_agg(card order by pos) into v_cards from public.poker_deck
    where hand_id = p_hand_id and pos >= v_h.deck_pos and pos < v_h.deck_pos + v_count;
  if v_cards is null then raise exception 'deck ran out'; end if;
  update public.poker_hands
     set street = v_next, board = board || v_cards, deck_pos = deck_pos + v_count
   where id = p_hand_id;
  return v_next;
end $$;

create or replace function public.poker_finish_by_fold(p_hand_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_h public.poker_hands; v_winner int; v_pot int;
begin
  select * into v_h from public.poker_hands where id = p_hand_id for update;
  if v_h.finished_at is not null then return; end if;
  select seat into v_winner from public.poker_hand_seats
    where hand_id = p_hand_id and not folded order by seat limit 1;
  v_pot := v_h.pot;
  update public.poker_hand_seats set stack = stack + v_pot where hand_id = p_hand_id and seat = v_winner;
  update public.poker_hands
     set street = 'done', turn_seat = null, pot = 0, finished_at = now(),
         results = jsonb_build_object('by_fold', true, 'board', to_jsonb(board),
           'pots', jsonb_build_array(jsonb_build_object('amount', v_pot, 'winners', to_jsonb(array[v_winner]))),
           'winners', jsonb_build_array(jsonb_build_object('seat', v_winner, 'amount', v_pot)),
           'hands', '[]'::jsonb, 'scores', '{}'::jsonb)
   where id = p_hand_id;
  update public.poker_seats s set stack = hs.stack
    from public.poker_hand_seats hs
   where hs.hand_id = p_hand_id and s.table_id = v_h.table_id and s.seat = hs.seat;
  update public.poker_tables set status = 'waiting', last_activity = now() where id = v_h.table_id;
end $$;

create or replace function public.poker_showdown(p_hand_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_h public.poker_hands;
  v_seats int[]; v_n int; v_i int; v_s int;
  v_scores jsonb := '{}'::jsonb;
  v_pots jsonb := '[]'::jsonb;
  v_winners_all jsonb := '[]'::jsonb;
  v_hands jsonb := '[]'::jsonb;
  v_lvl int; v_prev int := 0; v_pending int := 0;
  v_amount int; v_eligible int[]; v_winners int[]; v_best int;
  v_share int; v_odd int; v_amt int;
  v_c int; v_f boolean; v_part int;
begin
  select * into v_h from public.poker_hands where id = p_hand_id for update;
  if v_h.finished_at is not null then return; end if;
  select array_agg(seat order by seat) into v_seats from public.poker_hand_seats where hand_id = p_hand_id;
  v_n := array_length(v_seats, 1);

  select coalesce(jsonb_object_agg(hs.seat::text, public.poker_eval7(hc.cards || v_h.board)), '{}'::jsonb)
    into v_scores
    from public.poker_hand_seats hs
    join public.poker_hole_cards hc on hc.hand_id = hs.hand_id and hc.seat = hs.seat
   where hs.hand_id = p_hand_id and not hs.folded;

  for v_lvl in select distinct contributed from public.poker_hand_seats
                where hand_id = p_hand_id and contributed > 0 order by 1 loop
    v_amount := 0; v_eligible := '{}';
    for v_i in 1 .. v_n loop
      select contributed, folded into v_c, v_f from public.poker_hand_seats
        where hand_id = p_hand_id and seat = v_seats[v_i];
      v_part := least(v_c, v_lvl) - least(v_c, v_prev);
      if v_part > 0 then v_amount := v_amount + v_part; end if;
      if not v_f and v_c >= v_lvl then v_eligible := v_eligible || v_seats[v_i]; end if;
    end loop;
    if array_length(v_eligible, 1) is null then
      v_pending := v_pending + v_amount; v_prev := v_lvl; continue;
    end if;
    v_best := -1;
    foreach v_s in array v_eligible loop
      if (v_scores ->> v_s::text)::int > v_best then v_best := (v_scores ->> v_s::text)::int; end if;
    end loop;
    select array_agg(s order by ((s - v_h.button_seat + 9) % 9)) into v_winners
      from unnest(v_eligible) s where (v_scores ->> s::text)::int = v_best;
    v_share := (v_amount + v_pending) / array_length(v_winners, 1);
    v_odd := (v_amount + v_pending) - v_share * array_length(v_winners, 1);
    for v_i in 1 .. array_length(v_winners, 1) loop
      v_amt := v_share + case when v_i <= v_odd then 1 else 0 end;
      update public.poker_hand_seats set stack = stack + v_amt
        where hand_id = p_hand_id and seat = v_winners[v_i];
      v_winners_all := v_winners_all || jsonb_build_object('seat', v_winners[v_i], 'amount', v_amt);
    end loop;
    v_pots := v_pots || jsonb_build_object('amount', v_amount + v_pending, 'level', v_lvl,
                                           'winners', to_jsonb(v_winners));
    v_pending := 0; v_prev := v_lvl;
  end loop;

  -- chips put in by a player who folded at a level nobody live reached: the
  -- players left split it rather than it disappearing.
  if v_pending > 0 then
    select array_agg(seat order by ((seat - v_h.button_seat + 9) % 9)) into v_winners
      from public.poker_hand_seats where hand_id = p_hand_id and not folded;
    v_share := v_pending / array_length(v_winners, 1);
    v_odd := v_pending - v_share * array_length(v_winners, 1);
    for v_i in 1 .. array_length(v_winners, 1) loop
      v_amt := v_share + case when v_i <= v_odd then 1 else 0 end;
      update public.poker_hand_seats set stack = stack + v_amt
        where hand_id = p_hand_id and seat = v_winners[v_i];
      v_winners_all := v_winners_all || jsonb_build_object('seat', v_winners[v_i], 'amount', v_amt);
    end loop;
    v_pots := v_pots || jsonb_build_object('amount', v_pending, 'level', 0, 'winners', to_jsonb(v_winners));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('seat', hs.seat, 'cards', hc.cards,
                                               'score', (v_scores ->> hs.seat::text)::int,
                                               'best_five', (public.poker_best_five(hc.cards || v_h.board)) -> 'five')
                               order by hs.seat), '[]'::jsonb)
    into v_hands
    from public.poker_hand_seats hs
    join public.poker_hole_cards hc on hc.hand_id = hs.hand_id and hc.seat = hs.seat
   where hs.hand_id = p_hand_id and not hs.folded;

  update public.poker_hands
     set street = 'done', turn_seat = null, pot = 0, finished_at = now(),
         results = jsonb_build_object('by_fold', false, 'board', to_jsonb(v_h.board),
           'pots', v_pots, 'winners', v_winners_all, 'hands', v_hands, 'scores', v_scores)
   where id = p_hand_id;
  update public.poker_seats s set stack = hs.stack
    from public.poker_hand_seats hs
   where hs.hand_id = p_hand_id and s.table_id = v_h.table_id and s.seat = hs.seat;
  update public.poker_tables set status = 'waiting', last_activity = now() where id = v_h.table_id;
end $$;

-- Everyone still in is all-in: no more betting is possible, so the rest of the
-- board comes out at once and it goes to showdown.
create or replace function public.poker_runout(p_hand_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_street text;
begin
  loop
    select street into v_street from public.poker_hands where id = p_hand_id;
    exit when v_street in ('river', 'done');
    perform public.poker_deal_street(p_hand_id);
  end loop;
  perform public.poker_showdown(p_hand_id);
end $$;

create or replace function public.poker_start_hand(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_t public.poker_tables;
  v_hand_id uuid; v_hand_no int; v_prev int;
  v_seats int[]; v_n int; v_i int; v_bi int; v_btn int; v_sb int; v_bb int; v_s int;
  v_deck text[]; v_pot int; v_bet int; v_turn int; v_actors int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into v_t from public.poker_tables where id = p_table_id for update;
  if not found then raise exception 'no such table'; end if;
  if not public.poker_is_seated(p_table_id) then raise exception 'not seated at this table'; end if;
  if public.poker_ensure_owner(p_table_id) is distinct from v_uid then
    raise exception 'only the table owner starts a hand';
  end if;
  if exists (select 1 from public.poker_hands where table_id = p_table_id and finished_at is null) then
    raise exception 'a hand is already running';
  end if;

  select coalesce(array_agg(seat order by seat), '{}') into v_seats
    from public.poker_seats where table_id = p_table_id and (user_id is not null or is_bot) and stack > 0
      and away_since is null;
  v_n := coalesce(array_length(v_seats, 1), 0);
  if v_n < 2 then raise exception 'need at least two players with chips'; end if;

  select button_seat into v_prev from public.poker_hands
    where table_id = p_table_id order by hand_no desc limit 1;

  v_btn := null;
  if v_prev is null then
    v_btn := v_seats[v_n];
  else
    foreach v_s in array v_seats loop
      if v_s > v_prev then v_btn := v_s; exit; end if;
    end loop;
    if v_btn is null then v_btn := v_seats[1]; end if;
  end if;
  v_bi := array_position(v_seats, v_btn);

  if v_n = 2 then
    v_sb := v_btn;
    v_bb := v_seats[(v_bi % v_n) + 1];
  else
    v_sb := v_seats[(v_bi % v_n) + 1];
    v_bb := v_seats[(array_position(v_seats, v_sb) % v_n) + 1];
  end if;

  select coalesce(max(hand_no), 0) + 1 into v_hand_no from public.poker_hands where table_id = p_table_id;

  insert into public.poker_hands(table_id, hand_no, street, button_seat, sb_seat, bb_seat, min_raise)
    values (p_table_id, v_hand_no, 'preflop', v_btn, v_sb, v_bb, v_t.big_blind)
    returning id into v_hand_id;

  v_deck := public.poker_shuffled_deck();
  insert into public.poker_deck(hand_id, pos, card)
    select v_hand_id, d.ord - 1, d.card from unnest(v_deck) with ordinality as d(card, ord);

  insert into public.poker_hand_seats(hand_id, seat, user_id, start_stack, stack)
    select v_hand_id, s.seat, s.user_id, s.stack, s.stack
      from public.poker_seats s where s.table_id = p_table_id and s.seat = any(v_seats);

  for v_i in 1 .. v_n loop
    v_s := v_seats[((v_bi - 1 + v_i) % v_n) + 1];
    insert into public.poker_hole_cards(hand_id, seat, user_id, cards)
      select v_hand_id, hs.seat, hs.user_id, array[v_deck[v_i], v_deck[v_n + v_i]]
        from public.poker_hand_seats hs where hs.hand_id = v_hand_id and hs.seat = v_s;
  end loop;

  update public.poker_hand_seats
     set stack = stack - least(v_t.small_blind, stack),
         bet = least(v_t.small_blind, stack),
         contributed = least(v_t.small_blind, stack),
         all_in = (stack - least(v_t.small_blind, stack) = 0),
         last_action = 'sb'
   where hand_id = v_hand_id and seat = v_sb;
  update public.poker_hand_seats
     set stack = stack - least(v_t.big_blind, stack),
         bet = least(v_t.big_blind, stack),
         contributed = least(v_t.big_blind, stack),
         all_in = (stack - least(v_t.big_blind, stack) = 0),
         last_action = 'bb'
   where hand_id = v_hand_id and seat = v_bb;

  select coalesce(sum(contributed), 0) into v_pot from public.poker_hand_seats where hand_id = v_hand_id;
  select greatest(coalesce(max(bet), 0), v_t.big_blind) into v_bet
    from public.poker_hand_seats where hand_id = v_hand_id;

  v_turn := null;
  for v_i in 1 .. v_n loop
    v_s := v_seats[((array_position(v_seats, v_bb) - 1 + v_i) % v_n) + 1];
    if exists (select 1 from public.poker_hand_seats hs
               where hs.hand_id = v_hand_id and hs.seat = v_s
                 and not hs.folded and not hs.all_in and hs.stack > 0) then
      v_turn := v_s; exit;
    end if;
  end loop;

  update public.poker_hands
     set pot = v_pot, current_bet = v_bet, turn_seat = v_turn, deck_pos = 2 * v_n
   where id = v_hand_id;
  update public.poker_tables set status = 'playing', last_activity = now() where id = p_table_id;

  select count(*) into v_actors from public.poker_hand_seats
    where hand_id = v_hand_id and not folded and not all_in and stack > 0;
  if v_actors < 2 then
    perform public.poker_runout(v_hand_id);
    return jsonb_build_object('hand_id', v_hand_id, 'hand_no', v_hand_no, 'finished', true);
  end if;
  perform public.poker_run_bots(p_table_id);
  select turn_seat into v_turn from public.poker_hands where id = v_hand_id;
  return jsonb_build_object('hand_id', v_hand_id, 'hand_no', v_hand_no, 'turn_seat', v_turn);
end $$;

create or replace function public.poker_apply_action(p_table_id uuid, p_seat int, p_action text, p_amount int default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_h public.poker_hands;
  v_hs public.poker_hand_seats;
  v_o public.poker_hand_seats;
  v_seats int[]; v_n int; v_i int; v_s int;
  v_action text := lower(btrim(p_action));
  v_to_call int; v_max_to int; v_target int; v_paid int; v_raise_size int;
  v_live int; v_next int; v_actors int;
  v_bet int; v_street text; v_btn int; v_bb int; v_seq int;
begin
  select * into v_h from public.poker_hands
    where table_id = p_table_id and finished_at is null for update;
  if not found then raise exception 'no hand is running'; end if;
  select * into v_hs from public.poker_hand_seats where hand_id = v_h.id and seat = p_seat;
  if not found then raise exception 'that seat is not in this hand'; end if;
  if v_h.turn_seat is distinct from v_hs.seat then raise exception 'not that seat''s turn'; end if;
  if v_hs.folded or v_hs.all_in then raise exception 'that seat cannot act'; end if;

  v_to_call := greatest(0, v_h.current_bet - v_hs.bet);
  v_max_to := v_hs.bet + v_hs.stack;
  select coalesce(max(seq), 0) + 1 into v_seq from public.poker_actions where hand_id = v_h.id;

  if v_action = 'fold' then
    update public.poker_hand_seats
       set folded = true, has_acted = true, raise_rights = false, last_action = 'fold'
     where hand_id = v_h.id and seat = v_hs.seat;
    insert into public.poker_actions(hand_id, seq, seat, user_id, street, action)
      values (v_h.id, v_seq, v_hs.seat, v_hs.user_id, v_h.street, 'fold');

  elsif v_action = 'check' then
    if v_to_call > 0 then raise exception 'cannot check facing a bet'; end if;
    update public.poker_hand_seats
       set has_acted = true, raise_rights = false, last_action = 'check'
     where hand_id = v_h.id and seat = v_hs.seat;
    insert into public.poker_actions(hand_id, seq, seat, user_id, street, action)
      values (v_h.id, v_seq, v_hs.seat, v_hs.user_id, v_h.street, 'check');

  elsif v_action = 'call' then
    v_paid := least(v_to_call, v_hs.stack);
    update public.poker_hand_seats
       set stack = stack - v_paid, bet = bet + v_paid, contributed = contributed + v_paid,
           all_in = (stack - v_paid = 0),
           last_action = case when stack - v_paid = 0 then 'allin' else 'call' end,
           has_acted = true, raise_rights = false
     where hand_id = v_h.id and seat = v_hs.seat;
    update public.poker_hands set pot = pot + v_paid where id = v_h.id;
    insert into public.poker_actions(hand_id, seq, seat, user_id, street, action, amount)
      values (v_h.id, v_seq, v_hs.seat, v_hs.user_id, v_h.street, 'call', v_paid);

  elsif v_action in ('raise', 'bet', 'allin') then
    if v_action = 'allin' then
      v_target := v_max_to;
    else
      if p_amount is null then raise exception 'a raise needs an amount'; end if;
      v_target := round(p_amount)::int;
    end if;
    if v_target > v_max_to then v_target := v_max_to; end if;
    if v_target <= v_h.current_bet and v_target < v_max_to then
      raise exception 'raise must beat the current bet';
    end if;
    if v_target < v_h.current_bet + v_h.min_raise and v_target < v_max_to then
      raise exception 'raise below the minimum';
    end if;
    if not v_hs.raise_rights and v_target < v_max_to then
      raise exception 'raising is closed to you this round';
    end if;
    v_paid := v_target - v_hs.bet;
    v_raise_size := v_target - v_h.current_bet;
    update public.poker_hand_seats
       set stack = stack - v_paid, bet = v_target, contributed = contributed + v_paid,
           all_in = (stack - v_paid = 0),
           last_action = case when stack - v_paid = 0 then 'allin'
                              when v_h.board <> '{}' then 'bet' else 'raise' end,
           has_acted = true, raise_rights = false
     where hand_id = v_h.id and seat = v_hs.seat;
    if v_raise_size >= v_h.min_raise then
      update public.poker_hands set min_raise = v_raise_size where id = v_h.id;
      update public.poker_hand_seats set raise_rights = true where hand_id = v_h.id;
    end if;
    update public.poker_hands
       set current_bet = greatest(current_bet, v_target), pot = pot + v_paid
     where id = v_h.id;
    insert into public.poker_actions(hand_id, seq, seat, user_id, street, action, amount)
      values (v_h.id, v_seq, v_hs.seat, v_hs.user_id, v_h.street, v_action, v_paid);

  else
    raise exception 'unknown action %', p_action;
  end if;

  select count(*) into v_live from public.poker_hand_seats where hand_id = v_h.id and not folded;
  if v_live = 1 then
    perform public.poker_finish_by_fold(v_h.id);
    perform public.poker_run_bots(p_table_id);
    return jsonb_build_object('hand_id', v_h.id, 'finished', true);
  end if;

  select array_agg(seat order by seat) into v_seats from public.poker_hand_seats where hand_id = v_h.id;
  v_n := array_length(v_seats, 1);
  select current_bet into v_bet from public.poker_hands where id = v_h.id;

  v_next := null;
  for v_i in 1 .. v_n loop
    v_s := v_seats[((array_position(v_seats, v_hs.seat) - 1 + v_i) % v_n) + 1];
    select * into v_o from public.poker_hand_seats where hand_id = v_h.id and seat = v_s;
    if not v_o.folded and not v_o.all_in and v_o.stack > 0
       and (not v_o.has_acted or v_o.bet < v_bet) then
      v_next := v_s; exit;
    end if;
  end loop;

  if v_next is not null then
    update public.poker_hands set turn_seat = v_next, turn_since = now() where id = v_h.id;
    return jsonb_build_object('hand_id', v_h.id, 'turn_seat', v_next);
  end if;

  update public.poker_hand_seats
     set bet = 0, has_acted = false, raise_rights = true, last_action = null
   where hand_id = v_h.id;
  select big_blind into v_bb from public.poker_tables where id = p_table_id;
  update public.poker_hands set current_bet = 0, min_raise = v_bb where id = v_h.id;

  select street into v_street from public.poker_hands where id = v_h.id;
  if v_street = 'river' then
    perform public.poker_showdown(v_h.id);
    return jsonb_build_object('hand_id', v_h.id, 'finished', true);
  end if;

  perform public.poker_deal_street(v_h.id);
  select street, button_seat into v_street, v_btn from public.poker_hands where id = v_h.id;

  v_next := null;
  for v_i in 1 .. v_n loop
    v_s := v_seats[((array_position(v_seats, v_btn) - 1 + v_i) % v_n) + 1];
    select * into v_o from public.poker_hand_seats where hand_id = v_h.id and seat = v_s;
    if not v_o.folded and not v_o.all_in and v_o.stack > 0 then v_next := v_s; exit; end if;
  end loop;
  update public.poker_hands set turn_seat = v_next, turn_since = now() where id = v_h.id;

  select count(*) into v_actors from public.poker_hand_seats
    where hand_id = v_h.id and not folded and not all_in and stack > 0;
  if v_actors < 2 then
    perform public.poker_runout(v_h.id);
    perform public.poker_run_bots(p_table_id);
    return jsonb_build_object('hand_id', v_h.id, 'finished', true);
  end if;
  perform public.poker_run_bots(p_table_id);
  return jsonb_build_object('hand_id', v_h.id, 'turn_seat', v_next, 'street', v_street);
end $$;

-- Bots act on the database's own clock, not a browser's: after any action (and at
-- the start of a hand) the turn is handed on until it reaches a human. The flag in
-- the session stops the chain from re-entering itself, because a bot move goes
-- through poker_apply_action exactly like a human's.
create or replace function public.poker_run_bots(p_table_id uuid) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_i int := 0; v_h public.poker_hands; v_bot int;
begin
  if coalesce(current_setting('poker.bot_chain', true), '') = '1' then return 0; end if;
  perform set_config('poker.bot_chain', '1', true);
  loop
    v_i := v_i + 1;
    exit when v_i > 40;
    select * into v_h from public.poker_hands where table_id = p_table_id and finished_at is null;
    exit when not found;
    exit when v_h.turn_seat is null;
    select seat into v_bot from public.poker_seats
     where table_id = p_table_id and seat = v_h.turn_seat and is_bot;
    exit when v_bot is null;
    begin
      perform public.poker_bot_act(p_table_id);
    exception when others then exit;
    end;
  end loop;
  perform set_config('poker.bot_chain', '', true);
  return v_i - 1;
end $$;

-- One place applies an action, so a human move and a bot move cannot drift apart.
-- poker_apply_action itself is internal: it trusts the seat it is given, and the two
-- callers below are the ones that decide whose seat may act.
create or replace function public.poker_act(p_table_id uuid, p_action text, p_amount int default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_seat int;
  v_h public.poker_hands;
  v_hs public.poker_hand_seats;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select seat into v_seat from public.poker_seats
   where table_id = p_table_id and user_id = v_uid and not is_bot;
  if v_seat is null then raise exception 'not seated at this table'; end if;
  select * into v_h from public.poker_hands
    where table_id = p_table_id and finished_at is null;
  if not found then raise exception 'no hand is running'; end if;
  select * into v_hs from public.poker_hand_seats where hand_id = v_h.id and seat = v_seat;
  if not found then raise exception 'you are not in this hand'; end if;
  if v_h.turn_seat is distinct from v_seat then raise exception 'not your turn'; end if;
  if v_hs.folded or v_hs.all_in then raise exception 'you cannot act'; end if;
  return public.poker_apply_action(p_table_id, v_seat, p_action, p_amount);
end $$;


create or replace function public.poker_state(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_t public.poker_tables;
  v_h public.poker_hands;
  v_my_seat int;
  v_seats jsonb; v_players jsonb; v_actions jsonb; v_cards text[]; v_chat jsonb;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into v_t from public.poker_tables where id = p_table_id;
  if not found then raise exception 'no such table'; end if;
  if not public.poker_is_seated(p_table_id) then raise exception 'not seated at this table'; end if;
  perform public.poker_ensure_owner(p_table_id);
  select * into v_t from public.poker_tables where id = p_table_id;
  select seat into v_my_seat from public.poker_seats where table_id = p_table_id and user_id = v_uid;

  select coalesce(jsonb_agg(jsonb_build_object('seat', s.seat, 'user_id', s.user_id,
            'name', coalesce(s.seat_name, p.display_name, s.bot_name, 'player'), 'stack', s.stack,
            'is_bot', s.is_bot, 'away', s.away_since is not null) order by s.seat), '[]'::jsonb)
    into v_seats
    from public.poker_seats s left join public.poker_profiles p on p.user_id = s.user_id
   where s.table_id = p_table_id;

  select * into v_h from public.poker_hands where table_id = p_table_id order by hand_no desc limit 1;

  if v_h.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object('seat', hs.seat, 'user_id', hs.user_id,
             'name', coalesce(bs.seat_name, p.display_name, bs.bot_name, 'player'), 'stack', hs.stack, 'bet', hs.bet,
             'folded', hs.folded, 'all_in', hs.all_in, 'has_acted', hs.has_acted,
             'last_action', hs.last_action) order by hs.seat), '[]'::jsonb)
      into v_players
      from public.poker_hand_seats hs
      left join public.poker_profiles p on p.user_id = hs.user_id
      left join public.poker_seats bs on bs.table_id = v_h.table_id and bs.seat = hs.seat
     where hs.hand_id = v_h.id;
    select coalesce(jsonb_agg(jsonb_build_object('seq', a.seq, 'seat', a.seat, 'action', a.action,
             'amount', a.amount, 'street', a.street, 'auto', a.auto) order by a.seq), '[]'::jsonb)
      into v_actions from public.poker_actions a where a.hand_id = v_h.id;
    select cards into v_cards from public.poker_hole_cards where hand_id = v_h.id and user_id = v_uid;
  end if;

  /* the last 40 lines of the table's chat, oldest first */
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'seat', c.seat, 'user_id', c.user_id,
           'name', coalesce(p.display_name, 'لاعب'), 'body', c.body, 'at', c.created_at) order by c.id), '[]'::jsonb)
    into v_chat
    from (select * from public.poker_chat where table_id = p_table_id order by id desc limit 40) c
    left join public.poker_profiles p on p.user_id = c.user_id;

  return jsonb_build_object(
    'table', jsonb_build_object('id', v_t.id, 'code', v_t.code, 'name', v_t.name,
      'max_seats', v_t.max_seats, 'small_blind', v_t.small_blind, 'big_blind', v_t.big_blind,
      'starting_stack', v_t.starting_stack, 'status', v_t.status, 'host_id', v_t.host_id,
      'owner_id', v_t.host_id,
      'owner_name', coalesce((select p.display_name from public.poker_profiles p
                               where p.user_id = v_t.host_id), 'player')),
    'seats', v_seats,
    'chat', coalesce(v_chat, '[]'::jsonb),
    'you', jsonb_build_object('seat', v_my_seat, 'cards', to_jsonb(coalesce(v_cards, '{}'::text[])),
      'stack', coalesce((select s.stack from public.poker_seats s
                          where s.table_id = p_table_id and s.user_id = v_uid), 0),
      'is_owner', v_t.host_id = v_uid,
      'can_rebuy', coalesce((select s.stack from public.poker_seats s
                              where s.table_id = p_table_id and s.user_id = v_uid), 0) = 0
                   and not exists (select 1 from public.poker_hands h
                                     join public.poker_hand_seats hs on hs.hand_id = h.id
                                    where h.table_id = p_table_id and h.finished_at is null
                                      and hs.user_id = v_uid and not hs.folded and not hs.all_in)),
    'hand', case when v_h.id is null then null else jsonb_build_object(
      'id', v_h.id, 'hand_no', v_h.hand_no, 'street', v_h.street, 'board', to_jsonb(v_h.board),
      'pot', v_h.pot, 'current_bet', v_h.current_bet, 'min_raise', v_h.min_raise,
      'turn_seat', v_h.turn_seat, 'turn_since', v_h.turn_since, 'button_seat', v_h.button_seat, 'sb_seat', v_h.sb_seat,
      'bb_seat', v_h.bb_seat, 'finished', v_h.finished_at is not null,
      'results', v_h.results, 'players', v_players, 'actions', v_actions) end
  );
end $$;

-- ---------------------------------------------------------------- grants
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'poker\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f.sig);
    end if;
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- The owner can take a player off the table. It uses the same path as leaving:
-- fold them through the normal fold first if they are still live in the hand.
create or replace function public.poker_kick(p_table_id uuid, p_seat int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_target uuid;
  v_bot boolean;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  v_owner := public.poker_ensure_owner(p_table_id);
  if v_owner is distinct from v_uid then raise exception 'only the table owner can do that'; end if;
  select user_id, is_bot into v_target, v_bot from public.poker_seats
   where table_id = p_table_id and seat = p_seat;
  if not found then raise exception 'that seat is empty'; end if;
  if v_bot then return public.poker_drop_seat(p_table_id, p_seat); end if;
  if v_target is null then raise exception 'that seat is empty'; end if;
  if v_target = v_uid then raise exception 'you cannot remove yourself'; end if;
  perform set_config('request.jwt.claim.sub', v_target::text, true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_target::text, 'role', 'authenticated')::text, true);
  perform public.poker_leave(p_table_id);
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);
  perform public.poker_ensure_owner(p_table_id);
  return jsonb_build_object('removed', p_seat);
end $$;

-- Owner only: everyone still seated starts again on the table's starting stack,
-- and a fresh hand is dealt. Refused while a hand is running, so no chips can move
-- in the middle of one.
create or replace function public.poker_new_game(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_t public.poker_tables;
  v_owner uuid;
  v_seats int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  v_owner := public.poker_ensure_owner(p_table_id);
  if v_owner is distinct from v_uid then raise exception 'only the table owner can do that'; end if;
  select * into v_t from public.poker_tables where id = p_table_id for update;
  if not found then raise exception 'no such table'; end if;
  if exists (select 1 from public.poker_hands where table_id = p_table_id and finished_at is null) then
    raise exception 'a hand is running, finish it first';
  end if;
  update public.poker_seats set stack = v_t.starting_stack, away_since = null
   where table_id = p_table_id and user_id is not null;
  select count(*) into v_seats from public.poker_seats
   where table_id = p_table_id and user_id is not null;
  update public.poker_tables set last_activity = now() where id = p_table_id;
  if v_seats < 2 then
    return jsonb_build_object('reset', true, 'started', false, 'seats', v_seats);
  end if;
  return public.poker_start_hand(p_table_id) || jsonb_build_object('reset', true, 'started', true);
end $$;

-- A player whose chips are gone can take a fresh stack between hands.
create or replace function public.poker_rebuy(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_t public.poker_tables;
  v_seat int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into v_t from public.poker_tables where id = p_table_id for update;
  if not found then raise exception 'no such table'; end if;
  select seat into v_seat from public.poker_seats where table_id = p_table_id and user_id = v_uid;
  if v_seat is null then raise exception 'not seated at this table'; end if;
  -- a folded or all-in player can take the fresh stack straight away; it lands them
  -- in the next hand, and it cannot touch the hand that is running
  if exists (select 1 from public.poker_hands h join public.poker_hand_seats hs on hs.hand_id = h.id
             where h.table_id = p_table_id and h.finished_at is null and hs.user_id = v_uid
               and not hs.folded and not hs.all_in) then
    raise exception 'you are still in the hand';
  end if;
  update public.poker_seats set stack = v_t.starting_stack
   where table_id = p_table_id and user_id = v_uid;
  return jsonb_build_object('stack', v_t.starting_stack);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'poker\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f.sig);
    end if;
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- A player who closes the browser must not freeze the table. Any seated player's
-- page may call this, but the server holds the clock: it only folds a player whose
-- turn has been silent for 75 seconds, and the fold goes through poker_act exactly
-- as a real fold would, so the pot and the turn order stay correct.
create or replace function public.poker_timeout(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_h public.poker_hands;
  v_hs public.poker_hand_seats;
  v_wait int; v_act text; v_last text; v_bot boolean := false; v_via text := 'brain';
  v_seq0 bigint; v_live int; v_next int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if not public.poker_is_seated(p_table_id) then raise exception 'not seated at this table'; end if;
  select * into v_h from public.poker_hands
    where table_id = p_table_id and finished_at is null for update;
  if not found then return jsonb_build_object('folded', false); end if;
  if v_h.turn_seat is null then return jsonb_build_object('folded', false); end if;
  v_wait := extract(epoch from (now() - v_h.turn_since))::int;
  if v_wait < 75 then return jsonb_build_object('folded', false, 'wait', v_wait); end if;
  select * into v_hs from public.poker_hand_seats where hand_id = v_h.id and seat = v_h.turn_seat;
  if not found then return jsonb_build_object('folded', false); end if;

  /* The clock running out must not cost a player chips he was never asked for: with
     nothing to call it checks, and only a bet or a raise in front of him is folded. */
  v_act := case when greatest(0, v_h.current_bet - v_hs.bet) > 0 then 'fold' else 'check' end;

  /* A bot seat has no user id, so acting as it (below) would raise "not seated" and
     leave the table frozen on a turn nobody can take. Run the brain instead, and if
     it does not move - it can decline - apply the clock's own check or fold to that
     seat through the same apply function a human move uses. */
  if v_hs.user_id is null then
    /* the log's high-water mark before the brain runs: a row past it is a move the
       brain actually made, where the newest row on its own may be an older action */
    select coalesce(max(seq), 0) into v_seq0 from public.poker_actions where hand_id = v_h.id;
    begin
      perform public.poker_bot_act(p_table_id);
      v_bot := true;
    exception when others then v_bot := false;
    end;
    select a.action into v_last from public.poker_actions a
     where a.hand_id = v_h.id and a.seq = (select max(seq) from public.poker_actions where hand_id = v_h.id);
    if not v_bot or not exists (select 1 from public.poker_actions a
                                 where a.hand_id = v_h.id and a.seat = v_hs.seat and a.seq > v_seq0) then
      if v_hs.all_in or v_hs.folded or v_hs.stack <= 0 then
        /* There is nothing left for this seat to decide, so the clock must move on
           rather than sit on it: hand it to the next live seat, or end the hand when
           that seat is the last one standing. */
        select count(*) into v_live from public.poker_hand_seats
          where hand_id = v_h.id and not folded and not all_in and stack > 0;
        if v_live <= 1 then
          perform public.poker_finish_by_fold(v_h.id);
          v_via := 'finished';
        else
          select s.seat into v_next from public.poker_hand_seats s
            where s.hand_id = v_h.id and s.seat <> v_hs.seat
              and not s.folded and not s.all_in and s.stack > 0
            order by s.seat limit 1;
          update public.poker_hands set turn_seat = v_next, turn_since = now() where id = v_h.id;
          perform public.poker_run_bots(p_table_id);
          v_via := 'advanced';
        end if;
      else
        begin
          perform public.poker_apply_action(p_table_id, v_hs.seat, v_act, null);
          select a.action into v_last from public.poker_actions a
           where a.hand_id = v_h.id and a.seq = (select max(seq) from public.poker_actions where hand_id = v_h.id);
          v_via := 'clock';
        exception when others then
          /* the seat can act but the move did not land: drop it so the humans behind
             it are never stuck waiting on a bot that cannot play */
          begin
            perform public.poker_drop_seat(p_table_id, v_hs.seat);
            v_via := 'dropped';
          exception when others then v_via := 'stuck';
          end;
        end;
      end if;
    end if;
    /* only a row written by this call is the clock's own move: never relabel an
       older action as automatic */
    if exists (select 1 from public.poker_actions a
                where a.hand_id = v_h.id and a.seq > v_seq0) then
      update public.poker_actions set auto = true
       where hand_id = v_h.id and seq = (select max(seq) from public.poker_actions where hand_id = v_h.id);
    end if;
    return jsonb_build_object('folded', coalesce(v_last, '') = 'fold',
                              'action', case when v_via in ('finished', 'advanced', 'dropped', 'stuck')
                                             then v_via else v_last end,
                              'seat', v_hs.seat, 'waited', v_wait, 'bot', true, 'via', v_via);
  end if;

  /* A timeout costs the hand and nothing else. Marking the seat away here used to
     take the player out of every following hand - their page was still open, but the
     table stopped dealing to them and looked broken. The seat, the chips and the next
     hand all stay; only the hand on the clock is lost. */
  perform public.poker_ensure_owner(p_table_id);

  perform set_config('request.jwt.claim.sub', v_hs.user_id::text, true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_hs.user_id::text, 'role', 'authenticated')::text, true);
  perform public.poker_act(p_table_id, v_act, null);
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);
  update public.poker_actions set auto = true
   where hand_id = v_h.id
     and seq = (select max(seq) from public.poker_actions where hand_id = v_h.id);

  return jsonb_build_object('folded', v_act = 'fold', 'action', v_act,
                            'seat', v_hs.seat, 'waited', v_wait);
end $$;

-- Back at the table: clear the away mark so they are dealt in again.
create or replace function public.poker_sit_in(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_stack int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  update public.poker_seats set away_since = null
   where table_id = p_table_id and user_id = v_uid and away_since is not null;
  -- opening the table with no chips is the same as buying back in: you are here, so you get a stack
  update public.poker_seats s set stack = t.starting_stack
    from public.poker_tables t
   where t.id = p_table_id and s.table_id = p_table_id and s.user_id = v_uid and s.stack = 0
     and not exists (select 1 from public.poker_hands h
                       join public.poker_hand_seats hs on hs.hand_id = h.id
                      where h.table_id = p_table_id and h.finished_at is null
                        and hs.user_id = v_uid and not hs.folded and not hs.all_in);
  perform public.poker_ensure_owner(p_table_id);
  select stack into v_stack from public.poker_seats where table_id = p_table_id and user_id = v_uid;
  return jsonb_build_object('ok', true, 'stack', v_stack);
end $$;

-- grants for the functions defined after the first grants block
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'poker\_%' loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f.sig);
    end if;
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------- bots and the table's owner controls
-- Dropping a seat is one path for a kick and for removing a bot: fold it out of the
-- running hand through the same apply function a human uses, then free the seat.
create or replace function public.poker_drop_seat(p_table_id uuid, p_seat int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hand uuid; v_hs int; v_turn int; v_live int;
begin
  select h.id, hs.seat, h.turn_seat into v_hand, v_hs, v_turn
    from public.poker_hands h join public.poker_hand_seats hs on hs.hand_id = h.id
   where h.table_id = p_table_id and h.finished_at is null and hs.seat = p_seat
     and not hs.folded and not hs.all_in
   limit 1;
  if v_hand is not null then
    if v_turn = v_hs then
      perform public.poker_apply_action(p_table_id, v_hs, 'fold', null);
    else
      update public.poker_hand_seats set folded = true, last_action = 'fold'
       where hand_id = v_hand and seat = v_hs;
      select count(*) into v_live from public.poker_hand_seats where hand_id = v_hand and not folded;
      if v_live = 1 then perform public.poker_finish_by_fold(v_hand); end if;
    end if;
  end if;
  delete from public.poker_seats where table_id = p_table_id and seat = p_seat;
  perform public.poker_ensure_owner(p_table_id);
  return jsonb_build_object('removed', p_seat);
end $$;

create or replace function public.poker_add_bot(p_table_id uuid, p_level text default 'medium') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_t public.poker_tables;
  v_seat int; v_n int; v_name text;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  v_owner := public.poker_ensure_owner(p_table_id);
  if v_owner is distinct from v_uid then raise exception 'only the table owner can do that'; end if;
  if p_level not in ('easy','medium','hard','extreme') then raise exception 'unknown bot level'; end if;
  select * into v_t from public.poker_tables where id = p_table_id;
  if not found then raise exception 'no such table'; end if;
  select s into v_seat from generate_series(0, v_t.max_seats - 1) s
    where not exists (select 1 from public.poker_seats p where p.table_id = p_table_id and p.seat = s)
    order by s limit 1;
  if v_seat is null then raise exception 'table is full'; end if;
  select count(*) + 1 into v_n from public.poker_seats where table_id = p_table_id and is_bot;
  v_name := 'بوت ' || v_n;
  insert into public.poker_seats(table_id, seat, user_id, stack, is_bot, bot_level, bot_name)
    values (p_table_id, v_seat, null, v_t.starting_stack, true, p_level, v_name);
  update public.poker_tables set last_activity = now() where id = p_table_id;
  return jsonb_build_object('seat', v_seat, 'name', v_name, 'level', p_level);
end $$;

create or replace function public.poker_remove_bot(p_table_id uuid, p_seat int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_owner uuid;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  v_owner := public.poker_ensure_owner(p_table_id);
  if v_owner is distinct from v_uid then raise exception 'only the table owner can do that'; end if;
  if not exists (select 1 from public.poker_seats where table_id = p_table_id and seat = p_seat and is_bot) then
    raise exception 'that seat is not a bot';
  end if;
  return public.poker_drop_seat(p_table_id, p_seat);
end $$;

-- The bot's move. It runs in the database so a bot's cards never reach a browser:
-- the decision is made from the hand the bot actually holds, and the action goes
-- through the same poker_apply_action a human's move uses. Any seated player's page
-- may ask for it; it only ever moves the bot whose turn it is.
create or replace function public.poker_bot_act(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_h public.poker_hands;
  v_hs public.poker_hand_seats;
  v_bot public.poker_seats;
  v_cards text[]; v_board text[];
  v_bb int; v_to_call int; v_pot int; v_level text;
  v_strength numeric; v_odds numeric; v_agg numeric; v_fold numeric;
  v_action text; v_amount int; v_cat int; v_hi int; v_lo int;
  v_r numeric := random();
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.poker_seats
                  where table_id = p_table_id and user_id = v_uid and not is_bot) then
    raise exception 'not seated at this table';
  end if;
  select * into v_h from public.poker_hands
    where table_id = p_table_id and finished_at is null for update;
  if not found then return jsonb_build_object('acted', false, 'why', 'no hand'); end if;
  if v_h.turn_seat is null then return jsonb_build_object('acted', false, 'why', 'no turn'); end if;
  select * into v_bot from public.poker_seats
    where table_id = p_table_id and seat = v_h.turn_seat and is_bot;
  if not found then return jsonb_build_object('acted', false, 'why', 'not a bot turn'); end if;
  select * into v_hs from public.poker_hand_seats where hand_id = v_h.id and seat = v_bot.seat;
  if v_hs.folded or v_hs.all_in then return jsonb_build_object('acted', false, 'why', 'bot cannot act'); end if;
  select cards into v_cards from public.poker_hole_cards where hand_id = v_h.id and seat = v_bot.seat;
  select big_blind into v_bb from public.poker_tables where id = p_table_id;
  v_board := coalesce(v_h.board, '{}');
  v_to_call := greatest(0, v_h.current_bet - v_hs.bet);
  v_pot := v_h.pot;
  v_level := coalesce(v_bot.bot_level, 'medium');

  /* the four levels use the same shape as the single-player modes: how wide it opens,
     how often it puts money in, and how much of a price it needs to continue */
  v_agg  := case v_level when 'easy' then 0.22 when 'medium' then 0.45 when 'hard' then 0.70 else 0.88 end;
  v_fold := case v_level when 'easy' then 0.46 when 'medium' then 0.36 when 'hard' then 0.28 else 0.22 end;

  if array_length(v_board, 1) is null then
    /* pre-flop: high card, pair, suited, connected - a small Chen-style score */
    v_hi := greatest(public.poker_rank_of(v_cards[1]), public.poker_rank_of(v_cards[2]));
    v_lo := least(public.poker_rank_of(v_cards[1]), public.poker_rank_of(v_cards[2]));
    v_strength := (case v_hi when 12 then 10 when 11 then 8 when 10 then 7 when 9 then 6 else v_hi / 2.0 end)
                + (case when v_hi = v_lo then greatest(5, v_hi) else 0 end)
                + (case when right(v_cards[1], 1) = right(v_cards[2], 1) then 2 else 0 end)
                - (case when v_hi <> v_lo and (v_hi - v_lo) > 4 then (v_hi - v_lo - 4) else 0 end);
    v_strength := greatest(0, least(1, v_strength / 20.0));
  else
    /* after the flop the bot judges the hand it actually holds, not a guess */
    v_cat := floor(public.poker_eval7(v_cards || v_board) / 759375.0);
    v_strength := least(1, v_cat / 8.0 + 0.06);
  end if;

  if v_to_call = 0 then
    if v_strength > 0.58 and v_r < v_agg then
      v_amount := greatest(v_h.current_bet + v_h.min_raise, (v_pot * 0.6)::int);
      v_action := 'bet';
    else
      return public.poker_apply_action(p_table_id, v_bot.seat, 'check', null);
    end if;
  else
    v_odds := v_to_call::numeric / greatest(1, v_pot + v_to_call);
    if v_strength >= v_odds + 0.12 and v_r < v_agg * 0.8 then
      v_amount := greatest(v_h.current_bet + v_h.min_raise, v_h.current_bet + (v_pot * 0.5)::int);
      v_action := 'raise';
    /* A bot folded its small blind to a half bet and ended the hand before the human
       had a turn. Pot odds are the guard: it continues whenever the price is covered
       by its own strength, and it never folds for a bet the size of the big blind. */
    elsif v_strength >= v_fold or v_strength >= v_odds or v_to_call <= v_bb then
      return public.poker_apply_action(p_table_id, v_bot.seat, 'call', null);
    else
      return public.poker_apply_action(p_table_id, v_bot.seat, 'fold', null);
    end if;
  end if;

  v_amount := least(v_amount, v_hs.bet + v_hs.stack);
  if v_amount <= v_h.current_bet then
    return public.poker_apply_action(p_table_id, v_bot.seat, 'call', null);
  end if;
  return public.poker_apply_action(p_table_id, v_bot.seat, v_action, v_amount);
end $$;

-- The owner can take the whole table down. Everyone seated loses the table with it,
-- and their page finds out on the next read ("no such table").
create or replace function public.poker_delete_table(p_table_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_owner uuid;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  v_owner := public.poker_ensure_owner(p_table_id);
  if v_owner is distinct from v_uid then raise exception 'only the table owner can do that'; end if;
  delete from public.poker_tables where id = p_table_id;
  return jsonb_build_object('deleted', true);
end $$;

-- ---------------------------------------------------------------- renaming
-- A name belongs to the seat, not to the account: the owner can rename any seat
-- (a bot's included) and a player can rename the seat he is sitting in. Nobody can
-- rename a seat they are not sitting in, and nobody but the owner can rename another.
create or replace function public.poker_rename_seat(p_table_id uuid, p_seat int, p_name text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_owner uuid;
  v_mine int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if not public.poker_is_seated(p_table_id) then raise exception 'not seated at this table'; end if;
  if v_name = '' then raise exception 'اكتب اسم.'; end if;
  if char_length(v_name) > 24 then v_name := left(v_name, 24); end if;
  select seat into v_mine from public.poker_seats
   where table_id = p_table_id and user_id = v_uid and not is_bot;
  v_owner := public.poker_ensure_owner(p_table_id);
  if v_owner is distinct from v_uid and v_mine is distinct from p_seat then
    raise exception 'only the table owner can rename another seat';
  end if;
  if not exists (select 1 from public.poker_seats where table_id = p_table_id and seat = p_seat) then
    raise exception 'that seat is empty';
  end if;
  update public.poker_seats set seat_name = v_name where table_id = p_table_id and seat = p_seat;
  return jsonb_build_object('seat', p_seat, 'name', v_name);
end $$;

create or replace function public.poker_rename_table(p_table_id uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if public.poker_ensure_owner(p_table_id) is distinct from v_uid then
    raise exception 'only the table owner can rename the table';
  end if;
  if v_name = '' then raise exception 'اكتب اسم.'; end if;
  if char_length(v_name) > 40 then v_name := left(v_name, 40); end if;
  update public.poker_tables set name = v_name, last_activity = now() where id = p_table_id;
  return jsonb_build_object('id', p_table_id, 'name', v_name);
end $$;

-- ---------------------------------------------------------------- table chat
-- Only someone seated at this table can post, and the name on the message comes
-- from the database, not from the client, so nobody can post as someone else.
create or replace function public.poker_say(p_table_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
  v_seat int; v_name text; v_id bigint; v_recent int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if not public.poker_is_seated(p_table_id) then raise exception 'not seated at this table'; end if;
  select seat into v_seat from public.poker_seats
   where table_id = p_table_id and user_id = v_uid and not is_bot;
  if v_body = '' then raise exception 'اكتب حاجة الأول.'; end if;
  if char_length(v_body) > 240 then v_body := left(v_body, 240); end if;
  select count(*) into v_recent from public.poker_chat
   where table_id = p_table_id and user_id = v_uid and created_at > now() - interval '1 minute';
  if v_recent >= 12 then raise exception 'هدّي شوية، كتير أوي في دقيقة.'; end if;
  select coalesce(display_name, 'لاعب') into v_name from public.poker_profiles where user_id = v_uid;
  insert into public.poker_chat(table_id, user_id, seat, body)
    values (p_table_id, v_uid, v_seat, v_body) returning id into v_id;
  return jsonb_build_object('id', v_id, 'seat', v_seat,
                            'name', coalesce(v_name, 'لاعب'), 'body', v_body);
end $$;

-- Voice rides on Realtime broadcast. A private channel's access is decided here, so a
-- leaked table code does not let a stranger listen in: the policy asks the same
-- question the game asks - is this user seated at that table.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'realtime')
     and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'realtime' and p.proname = 'topic') then
    execute 'drop policy if exists poker_voice_seated on realtime.messages';
    execute $p$create policy poker_voice_seated on realtime.messages for select to authenticated
      using (realtime.topic() like 'poker-voice:%'
             and public.poker_is_seated((split_part(realtime.topic(), ':', 2))::uuid))$p$;
    execute 'drop policy if exists poker_voice_send on realtime.messages';
    execute $p$create policy poker_voice_send on realtime.messages for insert to authenticated
      with check (realtime.topic() like 'poker-voice:%'
                  and public.poker_is_seated((split_part(realtime.topic(), ':', 2))::uuid))$p$;
  end if;
exception when others then
  raise notice 'realtime policy skipped: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------- closing the internals
-- The client only ever needs the table-facing functions. Everything below is called
-- from inside those functions, where the definer's rights apply, so a signed-in player
-- must not be able to call them: poker_showdown(hand_id) would let anyone at the table
-- end a live hand and pay the pot, poker_deal_street() would deal streets on demand.
-- poker_is_seated stays executable on purpose: the row-level security policies call it,
-- and a policy runs with the rights of the player asking, so revoking it breaks the
-- reads it is meant to protect.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public'
              and p.proname in ('poker_score', 'poker_straight_high', 'poker_eval7', 'poker_rank_of',
                                'poker_apply_action', 'poker_run_bots', 'poker_drop_seat',
                                'poker_best_five', 'poker_new_code', 'poker_shuffled_deck',
                                'poker_deal_street', 'poker_finish_by_fold', 'poker_showdown',
                                'poker_runout', 'poker_ensure_owner')
  loop
    execute format('revoke all on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', r.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', r.sig);
    end if;
  end loop;
end $$;
