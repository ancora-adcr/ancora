-- Enrollment is explicit. No month is inferred from a person's membership.
create table foundation.campaigns (
 id uuid primary key, team uuid not null references foundation.items, name text not null,
 plan jsonb not null, model text, supplier text, unit_cost bigint not null, photo text,
 unique(team,name)
);
create table foundation.enrollments (
 id uuid primary key, campaign uuid not null references foundation.campaigns,
 member uuid not null references foundation.items, payer uuid not null references foundation.items,
 size text, qty int not null check(qty between 1 and 999), delivery text default 'ordered',
 supplier_bill uuid references foundation.ledger, unique(campaign,member)
);
create table foundation.installments (
 team uuid not null references foundation.items, member uuid not null references foundation.items,
 payer uuid not null references foundation.items, slot text not null, bill uuid unique references foundation.ledger,
 status text not null, primary key(team,member,slot)
);
create table foundation.collection_log (
 seq bigint generated always as identity primary key, id uuid unique not null,
 team uuid not null references foundation.items, actor uuid not null references foundation.items,
 happened timestamptz not null default now(), event text not null, data jsonb not null, stamp text not null
);
create index collection_team on foundation.collection_log(team,seq);
alter table foundation.campaigns enable row level security;
alter table foundation.enrollments enable row level security;
alter table foundation.installments enable row level security;
alter table foundation.collection_log enable row level security;

create function public.cobrancas(t uuid,op text default 'read',body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a foundation.items; rights text[]; boss boolean; perm text; rev_ bigint; cash_ jsonb;
 rid uuid:=(body->>'request')::uuid; member_ uuid:=(body->>'member')::uuid;
 payer_ uuid:=coalesce(nullif(body->>'payer','')::uuid,member_); person uuid;
 target uuid:=(body->>'id')::uuid; name_ text:=trim(body->>'name'); reason text:=trim(body->>'note');
 plan_ jsonb:=body->'plan'; line jsonb; prev date; dt date; slot_ text; amt bigint;
 bill_ uuid; campaign_ foundation.campaigns; old_ foundation.installments; num int:=0;
 qty_ int:=(body->>'qty')::int; mode_ text:=case when op='months' then coalesce(body->>'mode','charge') else 'charge' end; style_ text;
begin
 if op<>'read' then perform pg_advisory_xact_lock(593771); end if;
 -- Reuse the same session, ministry and finance authorization as the ledger.
 cash_:=public.caixa(t,'read',jsonb_build_object('rev',body->>'cashRev'));
 select ac.* into strict a from foundation.items ac where ac.kind='account' and ac.state='active' and ac.name=lower(auth.jwt()->>'email');
 boss:=a.data->>'admin'='true'; rights:=foundation.team_rights(a.data,t::text);
 if not coalesce(boss or 'collect'=any(rights),false) then raise exception 'Sem acesso a cobranças';end if;
 select coalesce(max(seq),0) into rev_ from foundation.collection_log where team=t;
 if op='read' then
 if (body->>'rev')::bigint=rev_ and cash_ ? 'same' then return '{"same":true}';end if;
 if cash_ ? 'same' then cash_:=public.caixa(t);end if;
 return jsonb_build_object('rev',rev_,'cash',cash_,
 'months',(select coalesce(jsonb_agg(i),'[]') from foundation.installments i where team=t),
 'campaigns',(select coalesce(jsonb_agg(c order by name),'[]') from foundation.campaigns c where team=t),
 'orders',(select coalesce(jsonb_agg(e),'[]') from foundation.enrollments e join foundation.campaigns c on e.campaign=c.id where c.team=t),
 'contacts',(select coalesce(jsonb_agg(jsonb_build_object('at',happened,'by',actor,'info',data) order by seq desc),'[]') from foundation.collection_log where team=t and event='contact'));
 end if;
 perm:=case op when 'contact' then 'collect' when 'delivery' then 'campaign' when 'plan' then 'campaign' when 'enroll' then 'campaign'
 when 'months' then case when mode_='exempt' then 'waive' else 'dues' end end;
 if perm is null or rid is null or not coalesce(boss or perm=any(rights),false) then raise exception 'Sem permissão';end if;
 if exists(select from foundation.collection_log where id=rid and actor=a.id and team=t and event=op and stamp=md5(body::text)) then return to_jsonb(rid);end if;
 if rev_ is distinct from (body->>'rev')::bigint then raise exception 'Dados alterados. Feche e confira novamente.';end if;
 if length(body::text)>95000 then raise exception 'Registro muito grande';end if;
 if op in ('enroll','months','contact') then
 foreach person in array array[member_,payer_] loop
 if not exists(select from foundation.items where kind='person' and state='active' and id=person and data->'teams' ? t::text) then raise exception 'Confira a pessoa e o ministério';end if;
 end loop;
 end if;
 if op='contact' then
 if coalesce(reason,'')='' or length(reason)>500 then raise exception 'Registre o contato';end if;
 perform nullif(body->>'promise','')::date,nullif(body->>'follow','')::date;
 elsif op='plan' then
 if coalesce(length(name_),0) not between 1 and 80 or not coalesce((body->>'cost')::bigint between 0 and 99999999,false) or
 (body->>'photo' is not null and body->>'photo' !~ '^data:image/webp;base64,[A-Za-z0-9+/]+=*$') then raise exception 'Confira a campanha';end if;
 if jsonb_typeof(plan_) is distinct from 'array' or jsonb_array_length(plan_) not between 1 and 24 then raise exception 'Confira as parcelas';end if;
 for line in select * from jsonb_array_elements(plan_) loop
 dt:=(line->>'due')::date;
 if dt is null or dt<=prev or not coalesce((line->>'amount')::bigint between 1 and 99999999,false) then raise exception 'Use datas em ordem e valores positivos';end if;
 prev:=dt;
 end loop;
 insert into foundation.campaigns values(rid,t,name_,plan_,left(body->>'model',90),left(body->>'supplier',120),(body->>'cost')::bigint,body->>'photo');
 elsif op='delivery' then
 update foundation.enrollments e set delivery=body->>'delivery'
 from foundation.campaigns c where e.campaign=c.id and c.team=t and e.id=target and body->>'delivery' in ('ordered','ready','delivered');
 if not found then raise exception 'Confira a encomenda';end if;
 else
 if op='enroll' then
 select * into campaign_ from foundation.campaigns where id=target and team=t;
 if not found or not coalesce(qty_ between 1 and 999,false) then raise exception 'Confira a campanha e a quantidade';end if;
 plan_:=campaign_.plan;
 if campaign_.unit_cost>0 then
 bill_:=foundation.till(t,'bill',jsonb_build_object('type','out','amount',qty_*campaign_.unit_cost,'supplier',campaign_.supplier,'note',campaign_.name||' · Fornecedor','category','Fornecedor','reference',rid));
 end if;
 insert into foundation.enrollments(id,campaign,member,payer,size,qty,supplier_bill) values(rid,target,member_,payer_,left(body->>'size',30),qty_,bill_);
 else
 if mode_ not in ('charge','exempt','outside','change') or jsonb_typeof(plan_) is distinct from 'array' or jsonb_array_length(plan_) not between 1 and 12 then raise exception 'Selecione os meses';end if;
 if mode_<>'charge' and coalesce(reason,'')='' then raise exception 'Informe o motivo';end if;
 end if;
 for line in select * from jsonb_array_elements(plan_) loop
 num:=num+1; bill_:=null;
 dt:=(line->>'due')::date;
 if dt is null or extract(year from dt) not between 1900 and 2200 then raise exception 'Confira o vencimento';end if;
 slot_:=case when op='months' then to_char(dt,'YYYY-MM') else rid::text||'/'||num end;
 select * into old_ from foundation.installments where team=t and member=member_ and slot=slot_;
 if found then
 if mode_='charge' and old_.status='charge' and exists(select from foundation.balances where id=old_.bill) then raise exception 'Já existe cobrança para %',slot_;end if;
 if old_.status='exempt' and not (boss or 'waive'=any(rights)) then raise exception 'Sem permissão para alterar isenção';end if;
 if exists(select from foundation.balances where id=old_.bill) then
 perform foundation.till(t,'reverse',jsonb_build_object('target',old_.bill,'note',reason));
 end if;
 end if;
 if mode_ in ('charge','change') then
 amt:=(line->>'amount')::bigint*case when op='enroll' then qty_ else 1 end;
 style_:=case when op='months' then 'Mensalidade' else campaign_.name end;
 bill_:=foundation.till(t,'bill',jsonb_build_object('type','in','person',payer_,'amount',amt,'due',dt,'category',style_,
 'reference',slot_,'note',case when op='months' then 'Mensalidade · '||to_char(dt,'MM/YYYY') else campaign_.name||' · '||num||'/'||jsonb_array_length(plan_) end));
 end if;
 insert into foundation.installments values(t,member_,payer_,slot_,bill_,case when mode_='change' then 'charge' else mode_ end)
 on conflict(team,member,slot) do update set bill=excluded.bill,payer=excluded.payer,status=excluded.status;
 end loop;
 end if;
 insert into foundation.collection_log(id,team,actor,event,data,stamp) values(rid,t,a.id,op,body-'photo',md5(body::text));
 return to_jsonb(rid);
exception when unique_violation then raise exception 'Cadastro já registrado';
 when datetime_field_overflow or invalid_datetime_format then raise exception 'Confira as datas informadas';
end $$;
revoke all on function public.cobrancas(uuid,text,jsonb) from public,anon;
grant execute on function public.cobrancas(uuid,text,jsonb) to authenticated;
