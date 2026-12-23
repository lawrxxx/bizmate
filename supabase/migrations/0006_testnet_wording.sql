-- Wording only. The notes customers see on a job now say plainly that payments
-- are test USDC on Stellar testnet. Each function is recreated from its current
-- definition with only the sentences changed, so rules and permissions stay as
-- they were. Notes already written are left alone.
do $$
declare
  swaps text[][] := array[
    ['Payment received and held safely. Work has started.', 'Testnet payment confirmed and held in escrow. Work has started.'],
    ['Your money has been returned.', 'Your test USDC has been returned.'],
    ['A decision was made and part of your money has been returned.', 'A decision was made and part of your test USDC has been returned.'],
    ['The review time ran out without an answer, so someone on our team will make a decision. Your money stays on hold until then.',
     'The review time ran out without an answer, so someone on the project team will decide. The test USDC stays in escrow until then.'],
    ['You reported a problem. Work is paused and your money stays on hold while we look into it.',
     'You reported a problem. Work is paused and the test USDC stays in escrow until it is decided.'],
    ['We hit a problem on one step. Our team has been told and will sort it out.', 'One step ran into a problem and has been flagged for the project team.']
  ];
  f record; def text; i int; hits int[] := array_fill(0, array[array_length(swaps, 1)]);
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           join pg_language l on l.oid = p.prolang where n.nspname = 'public' and l.lanname = 'plpgsql' loop
    def := pg_get_functiondef(f.oid);
    for i in 1..array_length(swaps, 1) loop
      if position(swaps[i][1] in def) > 0 then def := replace(def, swaps[i][1], swaps[i][2]); hits[i] := hits[i] + 1; end if;
    end loop;
    if def <> pg_get_functiondef(f.oid) then execute def; end if;
  end loop;
  if 0 = any(hits) then raise exception 'A sentence to change was not found: %', hits; end if;
end $$;
