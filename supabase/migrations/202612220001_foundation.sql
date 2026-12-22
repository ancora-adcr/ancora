create schema foundation;
revoke all on schema foundation from public,anon,authenticated;
create table foundation.items(
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('person','team','role','bond','account')),
 name text not null check(length(trim(name)) between 1 and 120),
 data jsonb not null default '{}', state text not null default 'active' check(state in ('active','archived','trash')),
 rev int not null default 1, changed timestamptz default now()
);
create unique index unique_label on foundation.items(kind,lower(name)) where kind <> 'person';
create table foundation.history(
 seq bigint generated always as identity primary key, happened timestamptz default now(), actor uuid, action text, item uuid, previous jsonb, current_value jsonb
);
create table foundation.devices(
 sid uuid primary key, account uuid references foundation.items, device text, started timestamptz default now(), seen timestamptz default now(), revoked boolean default false
);
alter table foundation.items enable row level security;
alter table foundation.history enable row level security;
alter table foundation.devices enable row level security;

create function foundation.team_rights(a jsonb, t text) returns text[] language sql stable set search_path='' as $$
 select coalesce(array_agg(distinct v) filter(where not coalesce(g->'deny' ? v,false)),array[]::text[])
 from jsonb_array_elements(a->'assignments') g
 join foundation.items m on m.id::text=g->>'team' and m.kind='team' and m.state='active'
 join foundation.items f on f.id::text=g->>'role' and f.kind='role' and f.state='active'
 cross join lateral jsonb_array_elements_text((f.data->'rights') || coalesce(g->'allow','[]')) v
 where g->>'team'=t and (nullif(g->>'until','') is null or (g->>'until')::date >= (now() at time zone 'America/Fortaleza')::date)
$$;

create function public.ancora(op text default 'load', body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a foundation.items; oldrow foundation.items; saved foundation.items;
 sid_ uuid := (auth.jwt()->>'session_id')::uuid;
 admin_ boolean; mail text; k text; d jsonb; nm text; st text; scope text;
 target uuid := (body->>'id')::uuid; readable text[]; manageable text[]; allowed text[]; g jsonb;
begin
 if op <> 'load' then perform pg_advisory_xact_lock(593771); end if;
 select lower(u.email) into mail from auth.users u join auth.sessions s on s.user_id=u.id
 where u.id=auth.uid() and s.id=sid_ and u.email_confirmed_at is not null
 and lower(u.email)=lower(auth.jwt()->>'email');
 select * into a from foundation.items ac where kind='account' and name=mail and state='active'
 and exists(select from foundation.items p where p.id::text=ac.data->>'person' and p.kind='person' and p.state='active');
 if a.id is null then raise exception 'Acesso não autorizado'; end if;
 if exists(select from foundation.devices where sid=sid_ and revoked) then raise exception 'Sessão encerrada'; end if;
 admin_:=coalesce((a.data->>'admin')::boolean,false);
 if op='hello' then
 insert into foundation.devices(sid,account,device) values(sid_,a.id,left(body->>'device',110)) on conflict do nothing;
 if found then insert into foundation.history(actor,action,item) values(a.id,'login',a.id); end if;
 end if;
 update foundation.devices set seen=now() where sid=sid_ and seen < now()-interval '1 minute';
 select coalesce(array_agg(id::text) filter(where 'view'=any(r)), '{}'), coalesce(array_agg(id::text) filter(where 'manage'=any(r)), '{}')
 into readable,manageable from (select id,foundation.team_rights(a.data,id::text) r from foundation.items where kind='team' and state='active') s;
 if op in ('load','hello') then
 return jsonb_build_object('me',a,'sid',sid_,
 'rights',(select jsonb_object_agg(id,foundation.team_rights(a.data,id::text)) from foundation.items where kind='team' and state='active'),
 'items',(select coalesce(jsonb_agg(to_jsonb(i) order by name),'[]') from foundation.items i where admin_ or
 (state='active' and case kind when 'person' then (data->'teams' ?| readable or id::text=a.data->>'person') and (data->'teams' <@ to_jsonb(readable) or id::text=a.data->>'person')
 when 'team' then id::text=any(readable) when 'bond' then true when 'role' then cardinality(manageable)>0 else false end)),
 'sessions',case when admin_ then (select jsonb_agg(x) from (select * from foundation.devices order by seen desc limit 100) x) end,
 'events',case when admin_ then (select jsonb_agg(x) from (select h.seq,h.happened,h.action,i.name,actor.name as email from foundation.history h left join foundation.items i on i.id=h.item left join foundation.items actor on actor.id=h.actor order by seq desc limit 150) x) end);
 end if;
 if op='revoke' and admin_ then
 update foundation.devices set revoked=true where sid=target returning account into target;
 insert into foundation.history(actor,action,item) values(a.id,'revoke',target); return '{}';
 end if;
 if op not in ('save','state') then raise exception 'Ação indisponível'; end if;
 if target is not null then
 select * into oldrow from foundation.items where id=target for update;
 if not found or oldrow.rev is distinct from (body->>'rev')::int then raise exception 'Registro alterado. Atualize e tente de novo.'; end if;
 end if;
 k:=coalesce(oldrow.kind,body->>'kind'); d:=body->'data'; nm:=trim(body->>'name'); st:=coalesce(oldrow.state,'active');
 if op='state' then
 if target is null or not admin_ then raise exception 'Sem permissão'; end if;
 d:=oldrow.data; nm:=oldrow.name; st:=body->>'state';
 end if;
 if jsonb_typeof(d) is distinct from 'object' or length(d::text)>90000 then raise exception 'Dados inválidos'; end if;
 if not admin_ then
 if k='person' then
 if st<>'active' or jsonb_typeof(d->'teams') is distinct from 'array' or jsonb_array_length(d->'teams')=0 then raise exception 'Ministério obrigatório'; end if;
 for scope in select jsonb_array_elements_text((d->'teams')||coalesce(oldrow.data->'teams','[]')) loop
 allowed:=foundation.team_rights(a.data,scope);
 if not ('view'=any(allowed) and (case when target is null then 'create' else 'edit' end)=any(allowed)) then raise exception 'Sem permissão neste ministério'; end if;
 end loop;
 elsif k='account' and target is null and cardinality(manageable)>0 then
 if jsonb_typeof(d->'assignments') is distinct from 'array' or d->>'admin' is distinct from 'false' or jsonb_array_length(d->'assignments')<>1 then raise exception 'Sem permissão'; end if;
 g:=d->'assignments'->0; scope:=g->>'team';
 if not coalesce(scope=any(manageable) and scope=any(readable) and exists(select from foundation.items p where p.kind='person' and p.id::text=d->>'person' and p.data->'teams' ? scope and p.data->'teams' <@ to_jsonb(readable))
 and foundation.team_rights(d,scope)<@foundation.team_rights(a.data,scope) and exists(select from foundation.items f where f.kind='role' and f.state='active' and f.id::text=g->>'role' and f.data->'rights' <@ to_jsonb(foundation.team_rights(a.data,scope))) and coalesce(g->'allow','[]')='[]',false) then raise exception 'Delegação indisponível'; end if;
 else raise exception 'Sem permissão'; end if;
 end if;
 if k='account' then
 nm:=lower(nm);
 if nm !~ '^[^ @]+@[^ @]+[.][^ @]+$' or (target is not null and nm<>oldrow.name) then raise exception 'Confira o e-mail'; end if;
 if st='active' and not exists(select from foundation.items where kind='person' and state='active' and id::text=d->>'person') then raise exception 'Selecione uma pessoa ativa'; end if;
 if jsonb_typeof(d->'assignments') is distinct from 'array' or jsonb_typeof(d->'admin') is distinct from 'boolean' then raise exception 'Confira as funções'; end if;
 if exists(select from jsonb_array_elements(d->'assignments') v group by v->>'team',v->>'role' having count(*)>1) then raise exception 'Função repetida no ministério'; end if;
 if st<>'active' then update foundation.devices set revoked=true where account=target; end if;
 end if;
 if k='person' and st<>'active' and exists(select from foundation.items where kind='account' and state='active' and data->>'person'=target::text) then raise exception 'Suspenda as contas vinculadas primeiro'; end if;
 if k='role' and jsonb_typeof(d->'rights') is distinct from 'array' then raise exception 'Confira as permissões'; end if;
 if target is null then insert into foundation.items(kind,name,data) values(k,nm,d) returning * into saved;
 else update foundation.items set data=d,name=nm,state=st,rev=rev+1,changed=now() where id=target returning * into saved; end if;
 if not exists(select from foundation.items where kind='account' and state='active' and data->>'admin'='true') then raise exception 'Mantenha um administrador ativo'; end if;
 insert into foundation.history(actor,action,item,previous,current_value) values(a.id,case when op='state' then st when target is null then 'create' else 'edit' end,saved.id,to_jsonb(oldrow),to_jsonb(saved));
 return to_jsonb(saved);
exception when unique_violation then raise exception 'Já existe um cadastro com esse nome ou e-mail. Confira também os arquivados.';
end $$;
revoke all on function public.ancora(text,jsonb) from public,anon;
grant execute on function public.ancora(text,jsonb) to authenticated;
