begin;
do $$
declare u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); m text:=u::text||'@example.invalid'; p uuid; a uuid; t uuid; r jsonb; req jsonb; second_id uuid:=gen_random_uuid(); proof_id uuid:=gen_random_uuid(); bill uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,email_confirmed_at) values(u,m,now());
 insert into auth.sessions(id,user_id) values(s,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'email',m,'session_id',s)::text,true);
 begin perform public.ancora(); raise exception 'unregistered allowed'; exception when others then if sqlerrm <> 'Acesso não autorizado' then raise; end if; end;
 insert into foundation.items(kind,name,data) values('person','Test','{"teams":[]}') returning id into p;

 insert into foundation.items(kind,name,data) values('account',m,jsonb_build_object('person',p,'admin',true,'assignments','[]'::jsonb)) returning id into a;
 t:=(public.ancora('save','{"kind":"team","name":"Finance test","data":{}}')->>'id')::uuid;
 r:=public.caixa(t);
 perform public.caixa(t,'move',jsonb_build_object('request',gen_random_uuid(),'rev',0,'type','initial','amount',3000,'note','Abertura'));
 perform public.caixa(t,'bill',jsonb_build_object('request',bill,'rev',public.caixa(t)->'rev','type','in','amount',1400,'supplier','Test','note','Cantina'));
 req:=jsonb_build_object('request',pay,'rev',public.caixa(t)->'rev','type','in','pix',1000,'lines',jsonb_build_array(jsonb_build_object('id',bill,'amount',1000)));
 perform public.caixa(t,'pay',req);
 perform public.caixa(t,'pay',req);
 assert public.caixa(t)->>'pix'='0';
 begin perform public.caixa(t,'pay',req||jsonb_build_object('request',gen_random_uuid())); raise exception 'stale allowed'; exception when others then if sqlerrm not like 'Caixa alterado%' then raise; end if; end;
 perform public.caixa(t,'proof',jsonb_build_object('request',proof_id,'rev',public.caixa(t)->'rev','target',pay,'image','data:image/png;base64,QQ=='));
 assert public.caixa(t)->>'pix'='1000';
 perform public.caixa(t,'verify',jsonb_build_object('request',gen_random_uuid(),'rev',public.caixa(t)->'rev','target',pay));
 assert public.caixa(t)->>'pix'='1000';
 assert (select remaining=400 from foundation.balances where id=bill);
 perform public.caixa(t,'reverse',jsonb_build_object('request',gen_random_uuid(),'rev',public.caixa(t)->'rev','target',pay,'note','Test'));
 assert public.caixa(t)->>'pix'='0';
 assert (select remaining=1400 from foundation.balances where id=bill);
 for i in 1..2 loop
 bill:=gen_random_uuid();
 req:=jsonb_build_object('request',bill,'rev',public.caixa(t)->'rev','type',case i when 1 then 'in' else 'out' end,'amount',case i when 1 then 7000 else 1000 end,'supplier','Test','note','Test');
 perform public.caixa(t,'bill',req);
 perform public.caixa(t,'pay',jsonb_build_object('request',gen_random_uuid(),'rev',public.caixa(t)->'rev','type',req->>'type','cash',req->'amount','lines',jsonb_build_array(jsonb_build_object('id',bill,'amount',req->'amount'))));
 end loop;
 perform public.caixa(t,'close',jsonb_build_object('request',gen_random_uuid(),'rev',public.caixa(t)->'rev','counted',8800));
 r:=public.caixa(t);
 assert r->>'cash'='9000' and r#>>'{rows,0,details,difference}'='-200' and r->>'locked'='true';
 perform public.caixa(t,'reopen',jsonb_build_object('request',gen_random_uuid(),'rev',r->'rev','note','Test'));

 assert public.caixa(t,'receipt',jsonb_build_object('target',proof_id))#>>'{}'='data:image/png;base64,QQ==';
 perform public.caixa(t,'bill',jsonb_build_object('request',second_id,'rev',public.caixa(t)->'rev','type','in','supplier','Test','amount',600,'note','Test 2'));
 select id into bill from foundation.balances where team=t and remaining=1400;
 req:=jsonb_build_object('request',gen_random_uuid(),'rev',public.caixa(t)->'rev','type','in','cash',1200,'given',2000,'pix',800,'image','data:image/png;base64,QQ==','lines',jsonb_build_array(jsonb_build_object('id',bill,'amount',1400),jsonb_build_object('id',second_id,'amount',600)));
 perform public.caixa(t,'pay',req);
 r:=public.caixa(t);
 assert r->>'cash'='10200' and r->>'pix'='800' and r#>>'{rows,0,details,change}'='800';
 assert (select sum(remaining)=0 from foundation.balances where team=t);
 update foundation.items set data=data||'{"admin":false}' where id=a;

 begin perform public.caixa(t); raise exception 'unauthorized read'; exception when others then if sqlerrm <> 'Sem permissão neste caixa' then raise; end if; end;

 insert into foundation.items(kind,name,data) values('role',gen_random_uuid()::text,'{"rights":["finance"]}') returning id into second_id;
 update foundation.items set data=data||jsonb_build_object('assignments',jsonb_build_array(jsonb_build_object('role',second_id,'team',t))) where id=a;
 perform public.caixa(t);
 begin perform public.caixa(t,'receipt',jsonb_build_object('target',proof_id)); raise exception 'receipt leaked'; exception when others then if sqlerrm <> 'Sem permissão neste caixa' then raise; end if; end;
 begin perform public.caixa(t,'close','{}'); raise exception 'close allowed'; exception when others then if sqlerrm <> 'Sem permissão neste caixa' then raise; end if; end;
end $$;
rollback;
