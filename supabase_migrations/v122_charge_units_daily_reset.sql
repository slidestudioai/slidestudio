-- v122: public.charge_units writes the 24-hour free pages renewal to usage_ledger (kind «daily_reset»).
-- Safe to run more than once (create or replace). Changes no data and no table; only this one function.
-- Run it whole in Supabase -> SQL Editor -> New query -> Run.

create or replace function public.charge_units(
  p_user_id     text,
  p_units       int,
  p_reason      text,
  p_daily_units int,
  p_max_debt    int,
  p_tokens      bigint default 0,
  p_searches    int    default 0,
  p_details     jsonb  default '{}'::jsonb,
  p_charge_id   text   default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r          public.user_usage%rowtype;
  v_now      timestamptz := now();
  v_free     int;
  v_paid     int;
  v_last     timestamptz;
  v_susp     boolean;
  v_total0   int;
  v_take     int  := 0;
  v_tf       int;
  v_reason   text := coalesce(nullif(p_reason, ''), 'chat');
  v_spent    bigint;
  v_gain     int  := 0;    -- v122: units the 24h free renewal added (written to the ledger as «daily_reset»)
begin
  if p_user_id is null or p_units < 0 or p_daily_units < 0 or p_max_debt < 0 then
    raise exception 'bad arguments';
  end if;

  -- the row lock comes FIRST: a parallel retry with the same p_charge_id waits here, then sees the committed ledger row
  select * into r from public.user_usage where user_id = p_user_id for update;
  if not found then
    raise exception 'user_not_found';
  end if;

  if p_charge_id is not null and exists (select 1 from public.usage_ledger where charge_id = p_charge_id) then
    return jsonb_build_object('duplicate', true, 'charged', 0, 'reason', 'duplicate',
                              'free_credits', r.free_credits, 'paid_credits', r.paid_credits,
                              'last_reset_time', r.last_reset_time);
  end if;

  v_free := coalesce(r.free_credits, 0);
  v_paid := coalesce(r.paid_credits, 0);
  v_last := r.last_reset_time;

  -- 1) 24h free reset (same rules as backend/monitoring.py apply_24h_reset)
  -- v76: paid balance > 0 -> PAID mode: the daily free limit does not work at all (leftover free is not used)
  v_susp := v_paid > 0;
  if v_susp then
    v_free := 0;
    if v_last is null or v_now - v_last < interval '24 hours' then
      v_last := v_now - interval '24 hours';           -- when paid reaches 0 the free limit is back at once
    end if;
  elsif v_last is null or v_now - v_last >= interval '24 hours' then
    v_free := p_daily_units;
    v_last := v_now;
    if v_paid < 0 then                                   -- debt is repaid from the new free pool once (not every day)
      v_free := greatest(0, p_daily_units + v_paid);
      v_paid := least(0, p_daily_units + v_paid);
    end if;
    -- v122: the renewal is a balance change too -> it gets its own ledger row (before the charge row)
    v_gain := (v_free + v_paid) - (coalesce(r.free_credits, 0) + coalesce(r.paid_credits, 0));
    if v_gain > 0 then
      insert into public.usage_ledger (user_id, kind, amount, free_after, paid_after, searches, details)
      values (p_user_id, 'daily_reset', v_gain, v_free, v_paid, 0,
              jsonb_build_object('free_before', coalesce(r.free_credits, 0), 'free_after', v_free,
                                 'last_reset_before', coalesce(r.last_reset_time::text, ''), 'source', 'charge_units'));
    end if;
  else
    v_free := least(v_free, p_daily_units);
  end if;

  -- 2) charge (same rules as monitoring.charge_for_ai_turn). p_units = 0 -> only tokens are counted.
  if p_units > 0 then
    if not v_susp and v_free >= p_daily_units then
      v_last := v_now;                                   -- the 24h window starts with the first spend
    end if;
    v_total0 := greatest(0, v_free + v_paid);
    v_take   := greatest(0, least(p_units, v_free + v_paid + p_max_debt));
    if v_take > 0 then
      v_tf   := least(greatest(0, v_free), v_take);
      v_free := v_free - v_tf;
      v_paid := v_paid - (v_take - v_tf);                -- may go below 0 = debt (bounded by p_max_debt)
      if v_take > v_total0 then
        v_reason := v_reason || '+debt';
      end if;
    else
      v_reason := 'no_credits';
    end if;
    if v_susp and v_paid <= 0 then
      v_last := v_now - interval '24 hours';             -- paid balance used up -> free limit comes back at once
    end if;
  else
    v_reason := 'tokens_only';
  end if;

  update public.user_usage
     set free_credits    = v_free,
         paid_credits    = v_paid,
         slide_credits   = v_free + v_paid,
         last_reset_time = v_last,
         total_tokens    = coalesce(total_tokens, 0) + greatest(0, coalesce(p_tokens, 0)),
         daily_tokens    = coalesce(daily_tokens, 0) + greatest(0, coalesce(p_tokens, 0)),
         last_active     = v_now
   where user_id = p_user_id;

  if v_take > 0 then
    insert into public.usage_ledger (user_id, kind, amount, free_after, paid_after, searches, details, charge_id)
    values (p_user_id, v_reason, -v_take, v_free, v_paid, greatest(0, coalesce(p_searches, 0)),
            coalesce(p_details, '{}'::jsonb), p_charge_id);
  end if;

  select coalesce(sum(-amount), 0) into v_spent
    from public.usage_ledger
   where user_id = p_user_id and amount < 0 and created_at >= v_last;

  return jsonb_build_object('duplicate', false, 'charged', v_take, 'reason', v_reason,
                            'free_credits', v_free, 'paid_credits', v_paid,
                            'last_reset_time', v_last, 'spent_units', v_spent);
end;
$$;

revoke all on function public.charge_units(text, int, text, int, int, bigint, int, jsonb, text) from public, anon, authenticated;
grant execute on function public.charge_units(text, int, text, int, int, bigint, int, jsonb, text) to service_role;
