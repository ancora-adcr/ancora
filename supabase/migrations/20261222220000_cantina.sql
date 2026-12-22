create table foundation.shifts(
 id uuid primary key, team uuid not null references foundation.items, starts timestamptz not null,
 crew text, float_amount bigint not null check(float_amount between 0 and 999999999),
 closed timestamptz, snapshot jsonb
);
create unique index one_shift on foundation.shifts(team) where closed is null;
create table foundation.food(
 id uuid primary key, shift uuid not null references foundation.shifts,
 name text not null check(length(trim(name)) between 1 and 65), price int not null check(price between 1 and 9999999),
 qty int not null check(qty between 0 and 99999), paused boolean default false,
 rev int default 1, photo text, lost int default 0, gifts int default 0, unique(shift,name)
);
create table foundation.tickets(
 id uuid primary key, shift uuid not null references foundation.shifts,
 num bigint generated always as identity, rev int default 1, paper int check(paper>0), unique(shift,paper),
 buyer text, recipients text, payer uuid references foundation.items, lines jsonb not null,
 total bigint not null, stage text not null, ready boolean default false, method text,
 bill uuid references foundation.ledger, payment uuid references foundation.ledger
);
create table foundation.kitchen_log(
 id uuid primary key, shift uuid not null references foundation.shifts, actor uuid not null,
 event text not null, payload jsonb not null, stamp text, created timestamptz default clock_timestamp()
);
create index kitchen_audit on foundation.kitchen_log(shift,created);
create table public.canteen_ticks(team uuid primary key, rev bigint not null default 0);
alter table foundation.shifts enable row level security;
alter table foundation.food enable row level security;
alter table foundation.tickets enable row level security;
alter table foundation.kitchen_log enable row level security;
alter table public.canteen_ticks enable row level security;
revoke all on public.canteen_ticks from public,anon,authenticated;
grant select on public.canteen_ticks to authenticated;

create function foundation.canteen_actor(t uuid) returns foundation.items language sql stable security definer set search_path='' as $$
 select a from foundation.items a join auth.users u on lower(u.email)=a.name
 join auth.sessions s on s.user_id=u.id and s.id::text=auth.jwt()->>'session_id'
 join foundation.items p on p.id::text=a.data->>'person' and p.kind='person' and p.state='active'
 join foundation.items m on m.id=t and m.kind='team' and m.state='active'
 where u.id=auth.uid() and u.email_confirmed_at is not null and lower(auth.jwt()->>'email')=a.name
 and a.kind='account' and a.state='active'
 and not exists(select from foundation.devices d where d.sid=s.id and d.revoked)
 and (a.data->>'admin'='true' or foundation.team_rights(a.data,t::text) && array['counter','kitchen','shift'])
$$;
create function foundation.can_watch(t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select (foundation.canteen_actor(t)).id is not null
$$;
revoke all on function foundation.canteen_actor(uuid) from public,anon,authenticated;
revoke all on function foundation.can_watch(uuid) from public,anon;
grant execute on function foundation.can_watch(uuid) to authenticated;
create policy team_tick on public.canteen_ticks for select to authenticated using (foundation.can_watch(team));
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
 alter publication supabase_realtime add table public.canteen_ticks;
 end if;
end $$;

-- A payment can contain bills from several shifts. Attribute each line once, in order.
create view foundation.ticket_amounts as
with lines as (
 select p.id,p.status,abs(p.cash) cash,(line->>'id')::uuid bill,(line->>'amount')::bigint amount,
 sum((line->>'amount')::bigint) over(partition by p.id order by idx) running
 from foundation.book p cross join lateral jsonb_array_elements(p.details->'lines') with ordinality j(line,idx)
 where p.op='pay' and p.status not in ('reverse','waiting')
), parts as (
 select *,greatest(0,least(amount,cash-running+amount)) physical from lines
)
select o.id,coalesce(sum(physical),0) cash,coalesce(sum(amount-physical),0) digital,
 coalesce(b.remaining+b.held,0) pending, coalesce(b.held,0) held,
 o.bill is not null and b.id is null as reversed
 from foundation.tickets o left join foundation.balances b on b.id=o.bill
 left join parts on parts.bill=o.bill group by o.id,b.id,b.remaining,b.held;

create function foundation.shift_report(z uuid) returns jsonb language sql set search_path='' as $$
 select jsonb_build_object('cash',coalesce(sum(a.cash),0),'pix',coalesce(sum(a.digital),0),
 'due',coalesce(sum(a.pending-a.held),0),'waiting',coalesce(sum(a.held),0),
 'review',count(*) filter(where a.reversed or coalesce(o.buyer,'')='' or o.stage='reserved'
 or exists(select from jsonb_array_elements(o.lines) l where l->>'qty'<>l->>'sent')),
 'stock',(select jsonb_agg(to_jsonb(f)-'photo') from foundation.food f where f.shift=z))
 from foundation.tickets o join foundation.ticket_amounts a on a.id=o.id
 where o.shift=z and o.stage<>'cancelled'
$$;
create function foundation.till(t uuid, action_ text, payload jsonb) returns uuid language sql set search_path='' as $$
 select (public.caixa(t,action_,payload||jsonb_build_object('request',gen_random_uuid(),'rev',
 (select coalesce(max(seq),0) from foundation.ledger where team=t)))#>>'{}')::uuid
$$;
revoke all on function foundation.till(uuid,text,jsonb),foundation.shift_report(uuid) from public,anon,authenticated;

create function public.cantina(t uuid,op text default 'read',body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a foundation.items; rights text[]; boss boolean; allow_money boolean; perm text;
 z foundation.shifts; f foundation.food; o foundation.tickets;
 rid uuid:=(body->>'request')::uuid; target uuid:=(body->>'id')::uuid; ed uuid:=(body->>'shift')::uuid;
 v bigint; n int; i int; q int; amt bigint:=0; arr jsonb:='[]'; l jsonb; what text:=body->>'method';
 payer_ uuid:=nullif(body->>'payer','')::uuid; note text:=trim(body->>'buyer'); report jsonb;
 result_id uuid:=rid; stamp_ text:=md5(body::text); photo_ text:=body->>'photo';
begin
 if op<>'read' then perform pg_advisory_xact_lock(593771); end if;
 a:=foundation.canteen_actor(t);
 if a.id is null then raise exception 'Sem acesso à cantina'; end if;
 boss:=a.data->>'admin'='true';rights:=foundation.team_rights(a.data,t::text);
 allow_money:=boss or 'finance'=any(rights);
 select coalesce(max(rev),0) into v from public.canteen_ticks where team=t;
 select * into z from foundation.shifts where team=t and (ed is null or id=ed) order by closed nulls first,starts desc limit 1;
 if op='read' then
 if (body->>'rev')::bigint=v and ed=z.id then return jsonb_build_object('same',true); end if;
 return jsonb_build_object('rev',v,'current',case when allow_money then to_jsonb(z) else to_jsonb(z)-'snapshot'-'float_amount' end,
 'shifts',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'starts',starts,'closed',closed) order by closed nulls first,starts desc),'[]') from foundation.shifts where team=t),
 'menu',(select coalesce(jsonb_agg(to_jsonb(m) order by name),'[]') from foundation.food m where m.shift=z.id),
 'orders',(select coalesce(jsonb_agg(case when allow_money then to_jsonb(b)||to_jsonb(h) else to_jsonb(b)-'bill'-'payment'-'payer'-'method' end order by b.num desc),'[]')
 from foundation.tickets b join foundation.ticket_amounts h on h.id=b.id where b.shift=z.id),
 'report',case when allow_money and z.id is not null then foundation.shift_report(z.id) end);
 end if;
 perm:=case when op in ('open','close') then 'shift'
 when op in ('product','add','count','loss','gift','pause','ready','deliver') then 'kitchen'
 when op in ('reserve','sale','cancel','identify','fiado') then 'counter' end;
 if perm is null or not coalesce(boss or perm=any(rights),false) or (op in ('sale','close','fiado') and not allow_money) then raise exception 'Sem permissão para esta ação'; end if;
 if rid is null or length(body::text)>200000 then raise exception 'Dados inválidos'; end if;
 if exists(select from foundation.kitchen_log g join foundation.shifts s on s.id=g.shift where g.id=rid and g.actor=a.id and s.team=t and g.stamp=stamp_ and g.event=op) then return to_jsonb(rid); end if;
 if op='open' then
 if z.id is not null and z.closed is null then raise exception 'Já existe uma cantina aberta'; end if;
 insert into foundation.shifts(id,team,starts,crew,float_amount) values(rid,t,(body->>'starts')::timestamptz,left(body->>'crew',150),(body->>'float')::bigint) returning * into z;
 if ed is not null then
 insert into foundation.food(id,shift,name,price,qty,photo) select gen_random_uuid(),rid,m.name,m.price,0,m.photo from foundation.food m join foundation.shifts s on m.shift=s.id where s.team=t and s.id=ed;
 end if;
 else
 if z.id is null or ed is null or (z.closed is not null and op<>'identify') then raise exception 'Confira a edição da cantina'; end if;
 if op='product' then
 if photo_ is not null and (length(photo_)>65000 or photo_ !~ '^data:image/webp;base64,[A-Za-z0-9+/]+=*$') then raise exception 'Confira a foto'; end if;
 if target is null then
 insert into foundation.food(id,shift,name,price,qty,photo) values(rid,ed,trim(body->>'name'),(body->>'price')::int,(body->>'qty')::int,photo_);
 else
 update foundation.food set name=trim(body->>'name'),price=(body->>'price')::int,photo=coalesce(photo_,photo),rev=rev+1 where shift=ed and id=target and rev=(body->>'rev')::int;
 if not found then raise exception 'Produto alterado. Confira novamente.'; end if;
 end if;
 elsif op in ('add','count','loss','gift','pause') then
 select * into f from foundation.food where shift=ed and id=target;
 n:=(body->>'qty')::int;
 if not found or (op<>'add' and f.rev is distinct from (body->>'rev')::int) then raise exception 'Estoque alterado. Confira novamente.'; end if;
 if op<>'pause' and not coalesce(n between (case when op='count' then 0 else 1 end) and 99999,false) then raise exception 'Quantidade inválida'; end if;
 update foundation.food set qty=case op when 'add' then qty+n when 'count' then n when 'pause' then qty else qty-n end,
 lost=lost+case when op='loss' then n else 0 end,gifts=gifts+case when op='gift' then n else 0 end,
 paused=case when op='pause' then not paused else paused end,rev=rev+1 where id=target;
 elsif op='close' then
 if v is distinct from (body->>'rev')::bigint then raise exception 'Cantina alterada. Confira novamente.'; end if;
 if exists(select from foundation.tickets b where b.shift=ed and (stage='reserved' or (stage='sold' and exists(select from jsonb_array_elements(b.lines) m where m->>'qty'<>m->>'sent')))) then raise exception 'Resolva as reservas e entregas'; end if;
 if not coalesce((body->>'counted')::bigint>=0 and (body->>'cost')::bigint>=0 and (body->>'donation')::bigint>=0,false) then raise exception 'Confira os totais';end if;
 report:=foundation.shift_report(ed);
 update foundation.shifts set closed=clock_timestamp(),snapshot=report||jsonb_build_object('counted',(body->>'counted')::bigint,'cost',(body->>'cost')::bigint,'donation',(body->>'donation')::bigint,'difference',(body->>'counted')::bigint-z.float_amount-(report->>'cash')::bigint,'note',body->>'note') where id=ed;
 else
 if payer_ is not null and not exists(select from foundation.items where id=payer_ and kind='person' and state='active' and data->'teams' ? t::text) then raise exception 'Confira o responsável';end if;
 if target is null and op in ('reserve','sale') then
 if jsonb_typeof(body->'lines') is distinct from 'array' or jsonb_array_length(body->'lines') not between 1 and 80 or exists(select from jsonb_array_elements(body->'lines') j group by j->>'id' having count(*)>1) then raise exception 'Confira os produtos';end if;
 for l in select * from jsonb_array_elements(body->'lines') loop
 n:=(l->>'qty')::int;
 select * into f from foundation.food where id=(l->>'id')::uuid and shift=ed;
 if not found or f.paused or not coalesce(n between 1 and f.qty,false) then raise exception 'Quantidade indisponível. Confira o cardápio.'; end if;
 if f.price is distinct from (l->>'price')::int then raise exception 'Preço alterado. Confira o cardápio.';end if;
 update foundation.food set qty=qty-n,rev=rev+1 where id=f.id;
 amt:=amt+n::bigint*f.price;
 arr:=arr||jsonb_build_object('id',f.id,'name',f.name,'price',f.price,'to',left(l->>'to',100),'qty',n,'sent',0);
 end loop;
 insert into foundation.tickets(id,shift,buyer,recipients,payer,lines,total,stage,paper)
 values(rid,ed,left(note,120),left(body->>'recipients',240),payer_,arr,amt,'reserved',nullif(body->>'paper','')::int) returning * into o;
 else
 select * into o from foundation.tickets where id=target and shift=ed;
 if not found or o.rev is distinct from (body->>'rev')::int or o.stage='cancelled' then raise exception 'Pedido alterado. Confira novamente.';end if;
 end if;
 if op='reserve' and target is null then null;
 elsif op='sale' then
 payer_:=coalesce(payer_,o.payer);
 if o.stage<>'reserved' or what is null or what not in ('cash','pix','fiado') or (what='fiado' and payer_ is null) then raise exception 'Confira o pedido e o responsável pelo fiado';end if;
 o.bill:=foundation.till(t,'bill',jsonb_build_object('type','in','category','Cantina','note','Cantina · Pedido '||o.num,'person',payer_,'supplier',coalesce(nullif(note,''),nullif(o.buyer,''),'Avulso '||o.num),'amount',o.total,'reference',ed));
 if what<>'fiado' then
 o.payment:=foundation.till(t,'pay',jsonb_build_object('type','in','cash',case when what='cash' then o.total else 0 end,'pix',case when what='pix' then o.total else 0 end,'lines',jsonb_build_array(jsonb_build_object('id',o.bill,'amount',o.total)),'person',payer_,'reference',ed));
 end if;
 update foundation.tickets set stage='sold',method=what,payer=payer_,buyer=coalesce(nullif(note,''),buyer),recipients=coalesce(body->>'recipients',recipients),bill=o.bill,payment=o.payment,rev=rev+1 where id=o.id;
 elsif op='fiado' then
 if o.method is distinct from 'pix' or payer_ is null or not exists(select from foundation.book where id=o.payment and status='waiting') then raise exception 'Confira o Pix e o responsável'; end if;
 perform foundation.till(t,'reverse',jsonb_build_object('target',o.payment,'note','Pix trocado por fiado'));
 perform foundation.till(t,'reverse',jsonb_build_object('target',o.bill,'note','Responsável pelo fiado'));
 o.bill:=foundation.till(t,'bill',jsonb_build_object('type','in','category','Cantina','note','Cantina · Pedido '||o.num,'person',payer_,'amount',o.total,'reference',ed));
 update foundation.tickets set method='fiado',payer=payer_,bill=o.bill,payment=null,rev=rev+1 where id=o.id;
 elsif op='identify' then
 if coalesce(note,'')='' then raise exception 'Informe o nome';end if;
 update foundation.tickets set buyer=left(note,120),recipients=left(body->>'recipients',240),rev=rev+1 where id=o.id;
 elsif op='cancel' then
 if exists(select from jsonb_array_elements(o.lines) j where (j->>'sent')::int>0) then raise exception 'Há itens entregues';end if;
 if o.payment is not null and exists(select from foundation.book where id=o.payment and status<>'reverse') then perform foundation.till(t,'reverse',jsonb_build_object('target',o.payment,'note','Cancelamento na cantina'));end if;
 if o.bill is not null and exists(select from foundation.balances where id=o.bill) then perform foundation.till(t,'reverse',jsonb_build_object('target',o.bill,'note','Cancelamento na cantina'));end if;
 for l in select * from jsonb_array_elements(o.lines) loop
 update foundation.food set qty=qty+(l->>'qty')::int,rev=rev+1 where id=(l->>'id')::uuid;
 end loop;
 update foundation.tickets set stage='cancelled',rev=rev+1 where id=o.id;
 elsif op='ready' then
 update foundation.tickets set ready=true,rev=rev+1 where id=o.id;
 elsif op='deliver' then
 if o.stage<>'sold' then raise exception 'Confirme a venda';end if;
 q:=0;
 for l in select * from jsonb_array_elements(o.lines) loop
 n:=coalesce((body->'send'->>(l->>'id'))::int,0);
 if n<0 or n+(l->>'sent')::int>(l->>'qty')::int then raise exception 'Confira a entrega';end if;
 q:=q+n;arr:=arr||(l||jsonb_build_object('sent',n+(l->>'sent')::int));
 end loop;
 if q=0 then raise exception 'Informe a quantidade entregue';end if;
 update foundation.tickets set lines=arr,rev=rev+1 where id=o.id;
 else raise exception 'Ação inválida';
 end if;
 end if;
 end if;
 insert into foundation.kitchen_log(id,shift,actor,event,payload,stamp) values(rid,z.id,a.id,op,body-'photo',stamp_);
 insert into public.canteen_ticks(team,rev) values(t,1) on conflict(team) do update set rev=public.canteen_ticks.rev+1;
 return to_jsonb(result_id);
exception when check_violation then raise exception 'Confira a quantidade e os valores';
 when unique_violation then raise exception 'Ficha repetida ou registro já existente';
end $$;
revoke all on function public.cantina(uuid,text,jsonb) from public,anon;
grant execute on function public.cantina(uuid,text,jsonb) to authenticated;

create function foundation.refresh_shift() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.canteen_ticks set rev=rev+1 where team=new.team;
 return new;
end $$;
revoke all on function foundation.refresh_shift() from public,anon,authenticated;
create trigger on_ledger_change after insert on foundation.ledger for each row execute function foundation.refresh_shift();
