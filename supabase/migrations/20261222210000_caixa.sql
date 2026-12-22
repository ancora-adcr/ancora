-- All amounts are integer centavos. Only the RPC may write this ledger.
create table foundation.ledger (
 id uuid primary key, team uuid not null references foundation.items, actor uuid not null references foundation.items,
 seq bigint generated always as identity unique, at_time timestamptz not null default clock_timestamp(),
 op text not null, details jsonb not null, fingerprint text not null
);
create index ledger_scope on foundation.ledger(team,seq);
create table foundation.receipts(id uuid primary key references foundation.ledger, image text not null);
alter table foundation.ledger enable row level security;
alter table foundation.receipts enable row level security;

create view foundation.book as
select l.*, coalesce((select x.op from foundation.ledger x where x.team=l.team and x.details->>'target'=l.id::text
 and x.op in ('reverse','proof','verify','dispute') order by x.seq desc limit 1),l.details->>'status','ok') status,
 (l.details->>'cash')::bigint cash, (l.details->>'pix')::bigint pix
from foundation.ledger l;
create index ledger_links on foundation.ledger(team,(details->>'target'),seq);

create view foundation.balances as
select b.team,b.id,b.details->>'type' kind,b.details->>'person' person,
 (b.details->>'amount')::bigint-coalesce((select sum((line->>'amount')::bigint)
 from foundation.book p cross join lateral jsonb_array_elements(p.details->'lines') line
 where p.team=b.team and p.op='pay' and p.status <> 'reverse' and line->>'id'=b.id::text),0) remaining,
 coalesce((select sum((line->>'amount')::bigint) from foundation.book p
 cross join lateral jsonb_array_elements(p.details->'lines') line
 where p.team=b.team and p.op='pay' and p.status='waiting' and line->>'id'=b.id::text),0) held
from foundation.book b where b.op='bill' and b.status<>'reverse';

create function public.caixa(t uuid, op text default 'read', body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a foundation.items; rights text[]; boss boolean; session_key uuid:=(auth.jwt()->>'session_id')::uuid;
 ver bigint; locked boolean; rid uuid:=(body->>'request')::uuid; target uuid:=(body->>'target')::uuid;
 prev foundation.book; doc foundation.balances; data_ jsonb; image text:=body->>'image';
 cash bigint:=0; pix bigint:=0; total bigint:=0; amount bigint; counted bigint;
 expected bigint; digital bigint; k text:=body->>'type'; note text:=trim(body->>'note');
 line jsonb; status_ text:='ok'; permission text; person text:=nullif(body->>'person','');
 fingerprint_ text:=md5(body::text); sign_ int; today_ date:=(now() at time zone 'America/Fortaleza')::date;
begin
 if op not in ('read','receipt') then perform pg_advisory_xact_lock(593771); end if;
 select ac.* into a from foundation.items ac join auth.users u on lower(u.email)=ac.name
 join auth.sessions s on s.user_id=u.id and s.id=session_key
 join foundation.items p on p.id::text=ac.data->>'person' and p.kind='person' and p.state='active'
 where u.id=auth.uid() and u.email_confirmed_at is not null and lower(u.email)=lower(auth.jwt()->>'email')
 and ac.kind='account' and ac.state='active' and not exists(select from foundation.devices where foundation.devices.sid= session_key and revoked);
 if a.id is null or not exists(select from foundation.items where id=t and kind='team' and state='active') then raise exception 'Acesso não autorizado'; end if;
 boss:=coalesce((a.data->>'admin')::boolean,false);
 rights:=foundation.team_rights(a.data,t::text);
 permission:=case op when 'read' then 'finance' when 'receipt' then 'attach' when 'proof' then 'attach'
 when 'verify' then 'verify' when 'dispute' then 'verify' when 'reverse' then 'reverse'
 when 'close' then 'close' when 'reopen' then 'reopen' when 'next' then 'close'
 when 'bill' then case when k='credit' then 'credit' else 'post' end
 when 'pay' then 'post' when 'move' then 'post' when 'category' then 'post' end;
 if permission is null or not (boss or ('finance'=any(rights) and permission=any(rights))) then raise exception 'Sem permissão neste caixa'; end if;
 if op='receipt' then
 return (select to_jsonb(r.image) from foundation.receipts r join foundation.ledger l using(id) where l.team=t and r.id=target);
 end if;
 if op='read' and (body->>'rev')::bigint=(select coalesce(max(seq),0) from foundation.ledger where team=t) then return jsonb_build_object('same',true); end if;
 select coalesce(max(seq),0),coalesce((array_agg(l.op order by seq desc) filter(where l.op in ('close','reopen','next')))[1]='close',false),
 coalesce(sum(l.cash) filter(where status<>'reverse'),0),coalesce(sum(l.pix) filter(where status not in ('reverse','waiting')),0)
 into ver,locked,expected,digital from foundation.book l where team=t;
 if op='read' then
 if (body->>'rev')::bigint=ver then return jsonb_build_object('same',true); end if;
 return jsonb_build_object('rev',ver,'locked',locked,'cash',expected,'pix',digital,
 'rows',(select coalesce(jsonb_agg((to_jsonb(b)-'fingerprint'-'team')||jsonb_build_object('remaining',d.remaining+d.held,'held',d.held) order by b.seq desc),'[]')
 from foundation.book b left join foundation.balances d on d.id=b.id where b.team=t));
 end if;
 if rid is null then raise exception 'Falta identificação'; end if;
 if exists(select from foundation.ledger l where id=rid and team=t and actor=a.id and l.op=caixa.op and fingerprint=fingerprint_) then return to_jsonb(rid); end if;
 if ver is distinct from (body->>'rev')::bigint then raise exception 'Caixa alterado. Feche e confira os valores.'; end if;
 if locked is distinct from (op in ('reopen','next')) then raise exception 'Confira o fechamento'; end if;
 if length(body::text)>1800000 or length(body::text)-coalesce(length(image),0)>24000 or length(note)>240 then raise exception 'Registro muito grande'; end if;
 if op in ('reverse','reopen','dispute','bill','move','category') and coalesce(note,'')='' then raise exception 'Preencha a descrição'; end if;
 data_:=jsonb_build_object('note',note);
 if op in ('bill','move','pay') then
 if person is not null and not exists(select from foundation.items where id::text=person and state='active' and kind='person' and data->'teams' ? t::text) then raise exception 'Confira a pessoa'; end if;
 data_:=data_||jsonb_build_object('type',k,'person',person,'reference',body->>'reference','supplier',body->>'supplier','category',body->>'category','origin',coalesce((body->>'origin')::date,today_));
 end if;
 if op='category' then
 if exists(select from foundation.ledger l where team=t and l.op='category' and lower(details->>'note')=lower(note)) then raise exception 'Categoria existente'; end if;
 elsif op in ('bill','move') then
 amount:=(body->>'amount')::bigint;
 if not coalesce(amount between 1 and 99999999999,false) then raise exception 'Confira o valor'; end if;
 data_:=data_||jsonb_build_object('amount',amount);
 if op='bill' then
 if k is null or k not in ('in','out','credit','reserve','goods') or (k in ('in','credit') and person is null and coalesce(trim(body->>'supplier'),'')='') or (k='credit' and person is null) then raise exception 'Confira o responsável'; end if;
 data_:=data_||jsonb_build_object('due',nullif(body->>'due','')::date);
 if k='credit' then
 if body->>'method'='cash' then cash:=amount; elsif body->>'method'='pix' then pix:=amount; else raise exception 'Confira a forma'; end if;
 end if;
 else
 case k when 'initial' then cash:=amount; when 'bank' then pix:=amount;
 when 'deposit' then cash:=-amount; pix:=amount;
 when 'withdraw' then cash:=amount; pix:=-amount;
 else raise exception 'Movimento inválido'; end case;
 if k in ('initial','bank') and exists(select from foundation.book b where team=t and b.op='move' and details->>'type'=k and status<>'reverse') then raise exception 'Saldo inicial já registrado'; end if;
 end if;
 elsif op='pay' then
 if jsonb_typeof(body->'lines') is distinct from 'array' or jsonb_array_length(body->'lines') not between 1 and 100 or exists(select from jsonb_array_elements(body->'lines') j group by j->>'id' having count(*)>1) then raise exception 'Selecione as contas'; end if;
 for line in select * from jsonb_array_elements(body->'lines') loop
 select * into doc from foundation.balances where team=t and id::text=line->>'id';
 amount:=(line->>'amount')::bigint;
 if not found or not coalesce(amount between 1 and doc.remaining,false) or doc.kind not in ('in','out','credit') then raise exception 'Confira o saldo de cada conta'; end if;
 if doc.kind='credit' then
 if not (boss or 'credit'=any(rights)) then raise exception 'Crédito sem autorização'; end if;
 if k<>'in' or person is null or person<>doc.person then raise exception 'Confira o crédito'; end if;
 total:=total-amount;
 else
 if doc.kind<>k then raise exception 'Separe entradas e saídas'; end if;
 total:=total+amount;
 end if;
 end loop;
 cash:=coalesce((body->>'cash')::bigint,0); pix:=coalesce((body->>'pix')::bigint,0);
 if k is null or k not in ('in','out') or cash<0 or pix<0 or total<>cash+pix or coalesce((body->>'given')::bigint,cash)<cash then raise exception 'Confira a divisão do valor'; end if;
 sign_:=case k when 'out' then -1 else 1 end;
 if pix>0 and image is null then
 if cash>0 or total=0 or exists(select from jsonb_array_elements(body->'lines') j join foundation.balances b on b.id::text=j->>'id' where b.kind='credit') then raise exception 'Anexe o comprovante para dividir'; end if;
 status_:='waiting';
 end if;
 data_:=data_||jsonb_build_object('lines',body->'lines','change',coalesce((body->>'given')::bigint,cash)-cash);
 cash:=cash*sign_; pix:=pix*sign_;
 elsif op in ('proof','verify','dispute','reverse') then
 select * into prev from foundation.book where team=t and id=target;
 if not found or prev.op not in ('bill','move','pay') or prev.status='reverse' then raise exception 'Lançamento indisponível'; end if;
 if op='reverse' then
 if prev.op='bill' and exists(select from foundation.balances where id=target and remaining<>(prev.details->>'amount')::bigint) then raise exception 'Estorne o pagamento primeiro'; end if;
 elsif prev.pix=0 or (op='proof' and (prev.status<>'waiting' or image is null)) or (op='verify' and prev.status='verify') or (op='dispute' and prev.status in ('waiting','dispute')) then raise exception 'Confira a situação do Pix'; end if;
 data_:=data_||jsonb_build_object('target',target,'was',prev.status);
 elsif op='close' then
 counted:=(body->>'counted')::bigint;
 if counted is null or counted<0 then raise exception 'Confira o dinheiro contado'; end if;
 data_:=data_||jsonb_build_object('expected',expected,'counted',counted,'difference',counted-expected,'digital',digital);
 end if;
 if image is not null then
 if not (boss or 'attach'=any(rights)) or op not in ('pay','proof','bill','move') or image !~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$' then raise exception 'Confira o comprovante e a permissão'; end if;
 data_:=data_||'{"file":true}';
 if pix<>0 then status_:='proof'; end if;
 elsif op='bill' and pix<>0 then raise exception 'Anexe o comprovante'; end if;
 insert into foundation.ledger(id,team,actor,op,details,fingerprint) values(rid,t,a.id,op,data_||jsonb_build_object('cash',cash,'pix',pix,'status',status_),fingerprint_);
 if image is not null then insert into foundation.receipts values(rid,image); end if;
 insert into foundation.history(actor,action,item) values(a.id,'Caixa · '||op,t);
 return to_jsonb(rid);
end $$;
revoke all on function public.caixa(uuid,text,jsonb) from public,anon;
grant execute on function public.caixa(uuid,text,jsonb) to authenticated;
