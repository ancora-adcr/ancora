create or replace view foundation.ticket_amounts as
with lines as (
 select p.id,p.status,abs(p.cash) cash,abs(p.pix) pix,(line->>'id')::uuid bill,(line->>'amount')::bigint amount,
 sum((line->>'amount')::bigint) over(partition by p.id order by idx) running
 from foundation.book p cross join lateral jsonb_array_elements(p.details->'lines') with ordinality j(line,idx)
 join foundation.ledger bill_entry on bill_entry.id=(line->>'id')::uuid and bill_entry.details->>'type'='in'
 where p.op='pay' and p.status not in ('reverse','waiting')
), parts as (
 select *,greatest(0,least(amount,cash-running+amount)) physical,
 greatest(0,least(amount,cash+pix-running+amount)-greatest(0,least(amount,cash-running+amount))) via_pix from lines
)
select o.id,coalesce(sum(physical),0) cash,coalesce(sum(via_pix),0) digital,
 coalesce(b.remaining+b.held,0) pending, coalesce(b.held,0) held,
 o.bill is not null and b.id is null as reversed,coalesce(sum(amount-physical-via_pix),0) credit_used
 from foundation.tickets o left join foundation.balances b on b.id=o.bill
 left join parts on parts.bill=o.bill group by o.id,b.id,b.remaining,b.held;

create or replace function foundation.shift_report(z uuid) returns jsonb language sql set search_path='' as $$
 select jsonb_build_object('cash',coalesce(sum(a.cash),0),'pix',coalesce(sum(a.digital),0),
 'credit',coalesce(sum(a.credit_used),0),'due',coalesce(sum(a.pending-a.held),0),'waiting',coalesce(sum(a.held),0),
 'review',count(*) filter(where a.reversed or coalesce(o.buyer,'')='' or o.stage='reserved'
 or exists(select from jsonb_array_elements(o.lines) l where l->>'qty'<>l->>'sent')),
 'stock',(select jsonb_agg(to_jsonb(f)-'photo') from foundation.food f where f.shift=z))
 from foundation.tickets o join foundation.ticket_amounts a on a.id=o.id
 where o.shift=z and o.stage<>'cancelled'
$$;
