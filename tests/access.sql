begin;
do $$
declare u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); m text:=u::text||'@example.invalid'; p uuid; a uuid; t jsonb; r jsonb;
begin
 insert into auth.users(id,email,email_confirmed_at) values(u,m,now());
 insert into auth.sessions(id,user_id) values(s,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'email',m,'session_id',s)::text,true);
 begin perform public.ancora(); raise exception 'unregistered allowed'; exception when others then if sqlerrm <> 'Acesso não autorizado' then raise; end if; end;
 insert into foundation.items(kind,name,data) values('person','Test','{"teams":[]}') returning id into p;
 update foundation.items set state='archived' where kind='account';
 insert into foundation.items(kind,name,data) values('account',m,jsonb_build_object('person',p,'admin',true,'assignments','[]'::jsonb)) returning id into a;
 perform public.ancora('hello','{}');
 begin perform public.ancora('state',jsonb_build_object('id',a,'rev',1,'state','trash')); raise exception 'removed admin'; exception when others then if sqlerrm <> 'Mantenha um administrador ativo' then raise; end if; end;
 t:=public.ancora('save','{"kind":"team","name":"Test Team","data":{}}');
 r:=public.ancora('save','{"kind":"role","name":"Test Role","data":{"rights":["view","create"]}}');
 insert into foundation.items(kind,name,data) values('account',gen_random_uuid()::text||'@example.invalid',jsonb_build_object('person',p,'admin',true,'assignments','[]'::jsonb));
 update foundation.items set data=jsonb_build_object('person',p,'admin',false,'assignments',jsonb_build_array(jsonb_build_object('team',t->>'id','role',r->>'id'))) where id=a;
 perform public.ancora('save',jsonb_build_object('kind','person','name','Test 2','data',jsonb_build_object('teams',jsonb_build_array(t->>'id'))));
 perform public.ancora();
 begin perform public.ancora('save','{"kind":"person","name":"Test 3","data":{"teams":["unrelated"]}}'); raise exception 'out of scope'; exception when others then if sqlerrm <> 'Sem permissão neste ministério' then raise; end if; end;
 update foundation.devices set revoked=true where sid=s;
 begin perform public.ancora(); raise exception 'revoked'; exception when others then if sqlerrm <> 'Sessão encerrada' then raise; end if; end;
end $$;
rollback;
