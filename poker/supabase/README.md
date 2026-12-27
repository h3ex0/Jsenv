# Poker multiplayer - how it works and how to turn it on

The poker page is static on GitHub Pages, so nothing on it can be trusted.
Everything that decides a hand lives in Postgres:

- `poker_start_hand()` shuffles a 52-card deck inside the database, deals two cards
  to each seat and posts the blinds.
- `poker_act()` validates the action against the current bet and minimum raise,
  moves the chips, deals the flop/turn/river, runs the side pots and the showdown,
  and awards the pot.
- Each call is one transaction with the hand row locked (`for update`), so two
  players acting at the same moment cannot corrupt a hand.
- `poker_state()` is the only thing the page reads. It returns the public table
  (seats, stacks, pot, board, whose turn, action log) plus the caller's own two
  cards and nobody else's.

The cards are protected by row-level security, not by the page:

| table | who can read it |
|---|---|
| `poker_hole_cards` | only rows where `user_id = auth.uid()` |
| `poker_deck` (undealt deck) | nobody - no policy at all; only the functions read it |
| `poker_hands`, `poker_hand_seats`, `poker_actions` | players seated at that table |
| `poker_tables`, `poker_seats`, `poker_profiles` | signed-in users (names, stacks, codes) |

A player opening the browser console, copying the anon key, or calling the REST API
directly gets their own two cards and nothing else. The anon key is public by design;
the service key is never used by this design and must never be put in the page or the repo.

## Turning it on (about five minutes)

1. Project. In the Supabase dashboard, pick the organisation and create a project
   (or use an existing one). Region: closest to Egypt, `eu-central-1` or `me-central-1`.
2. Schema. Open SQL Editor, paste all of `supabase/schema.sql`, run it.
   It only creates `poker_*` objects; it does not touch anything else in the project.
   Re-running it is safe.
3. Auth. Authentication -> Providers -> Email must be on, and "Confirm email" must be
   OFF. The page signs people in with email + password, which sends no mail at all;
   a magic link is the second option for whoever prefers it.

   TRADE-OFF, stated on purpose: with "Confirm email" off, an address is not proven -
   anyone holding the table link can make an account with any email they like. For a
   friends' poker game that is the right trade. For anything with money in it, it is
   not: turn confirmation back on and use a real SMTP provider first.

   The magic-link path is limited by Supabase itself to 2 emails per hour per project
   on the built-in mailer, which is why it is the second option and not the first.
   Then Authentication -> URL Configuration:
   - Site URL: `https://h3ex0.github.io/Jsenv/poker/mp.html`
   - Redirect URLs: add `https://h3ex0.github.io/Jsenv/poker/mp.html`
   Without the redirect entry the emailed link lands on the site root and the page
   never gets its session.
4. Keys. Project Settings -> API: copy `Project URL` and the `anon public` key into
   `js/supabase-config.js`. Nothing else goes in that file.
5. Realtime. The schema adds the poker tables to the `supabase_realtime` publication
   when it exists. If realtime is off the page still works: it re-reads the table
   every 3 seconds.
6. Deploy. Commit `mp.html`, `js/mp.js`, `js/supabase-config.js`, `supabase/` and the
   one new menu line in `index.html`, push, open
   `https://h3ex0.github.io/Jsenv/poker/mp.html`.

## Playing

- One player opens the page and either signs in with an email or presses
  "العب كضيف · من غير حساب". A guest picks a name and is straight in: no email, no mail,
  nothing to confirm. The guest identity lives in that browser's storage - the same
  browser keeps the same seat after a reload, another browser or a cleared cache is a
  new guest and a new seat.
- Anyone seated, guest included, can press "اعمل طاولة جديدة" and gets a code.
- "دعوة" shares a link with the table code: `.../mp.html?code=ABC123`.
- The others open the link, sign in (or come in as a guest), and land on the seat.
- The table owner presses "ابدأ إيد" once two players have chips.
- If your chips are gone, the table shows "اشتري من جديد" with the table's starting
  stack on it; one tap puts you back in the next hand. Opening the table again with no
  chips does the same thing without the tap.

## Who runs the table

The player who created the table owns it. Only the owner starts a hand; everyone else
sees "صاحب الطاولة X هو اللي بيبدأ الإيد". Ownership is not a fixed label:

- the owner leaves the table, or is timed out and marked away while somebody else is
  present, and the longest-seated present player becomes the owner, with no prompt;
- a guest can own a table exactly like an account holder;
- the table is never left ownerless while it has players, and `poker_state()` heals a
  missing owner on every read, so a table cannot be frozen by an owner who vanished.

Leaving mid-hand is allowed: your seat is folded first (through the same code path as a
real fold) and the hand carries on for the others.

The owner also gets two controls, both refused for everyone else by the database, not
just hidden on the page:

- **اطلع لاعب** - a small x on every other seat. `poker_kick()` folds them through the
  normal fold if they are still in the hand, frees the seat and hands the table on if
  needed. You cannot kick yourself, and the kicked player's page tells them they are
  off the table instead of going blank.
- **جيم جديد من أول شيبس** - `poker_new_game()` puts every seated player back on the
  table's starting stack and deals a fresh hand. It is refused while a hand is running,
  so no chips can move in the middle of one; the button is hidden until the hand ends.

## The hand log

Tapping the coach line opens "سجل الإيد": every action in order, who did it and for how
much, grouped by street, read straight from `poker_actions` - the same rows the server
writes, so the log cannot disagree with the hand. A raise reads as the level it took the
bet to ("رايز لـ 40"); everything else reads as the chips that player put in. The log
stays readable after the hand ends, with a closing line naming the winner and the amount,
and a "ليه كسب؟" button that opens the best-five explanation.

## A player who walks away

The clock is the server's, not the page's. When a turn has been silent for 75 seconds,
any seated player's page may call `poker_timeout()`, which folds that player through the
same code path as a real fold - the pot and the turn order stay correct - and marks them
`away` so they are not dealt into the next hand. Their page clears the mark with
`poker_sit_in()` the moment it loads the table again. So one closed tab costs one hand,
not the table. The page shows the wait on screen from 15 seconds ("X is not answering,
folds in Ns"), so nobody sits in front of a silent freeze.

## What this version deliberately does not have

Chat, tournaments, blind ladders and spectator mode.
