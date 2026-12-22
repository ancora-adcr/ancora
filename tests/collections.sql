begin;
do $$
declare child uuid:=gen_random_uuid(); camp uuid:=gen_random_uuid(); reg uuid:=gen_random_uuid(); lines jsonb; u uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); m text:=u::text||'@example.invalid'; p uuid; a uuid; t uuid; r jsonb; req jsonb; second_id uuid:=gen_random_uuid(); proof_id uuid:=gen_random_uuid(); bill uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,email_confirmed_at) values(u,m,now());
 insert into auth.sessions(id,user_id) values(s,u);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'email',m,'session_id',s)::text,true);
 begin perform public.ancora(); raise exception 'unregistered allowed'; exception when others then if sqlerrm <> 'Acesso não autorizado' then raise; end if; end;
 insert into foundation.items(kind,name,data) values('person','Test','{"teams":[]}') returning id into p;

 insert into foundation.items(kind,name,data) values('account',m,jsonb_build_object('person',p,'admin',true,'assignments','[]'::jsonb)) returning id into a;
 t:=(public.ancora('save','{"kind":"team","name":"Collections test","data":{}}')->>'id')::uuid;
 update foundation.items set data=jsonb_build_object('teams',jsonb_build_array(t)) where id=p;
 insert into foundation.items(id,kind,name,data) values(child,'person','Student',jsonb_build_object('teams',jsonb_build_array(t)));
 req:=jsonb_build_object('request',gen_random_uuid(),'member',child,'payer',p,'rev',0,'plan',(select jsonb_agg(jsonb_build_object('due',make_date(2026,mo,10),'amount',700)) from generate_series(1,12)mo));
 perform public.cobrancas(t,'months',req);
 perform public.cobrancas(t,'months',req);
 r:=public.cobrancas(t);
 assert jsonb_array_length(r->'months')=12 and (select sum(remaining) from foundation.balances where team=t)=8400;
 perform public.cobrancas(t,'months',jsonb_build_object('request',gen_random_uuid(),'member',p,'rev',r->'rev','plan','[{"due":"2026-12-10","amount":700}]'::jsonb));
 assert (select count(*) from foundation.installments where member=p)=1;
 for i in 1..2 loop
 camp:=gen_random_uuid();reg:=gen_random_uuid();
 perform public.cobrancas(t,'plan',jsonb_build_object('request',camp,'rev',public.cobrancas(t)->'rev','name','Shirt '||i,'cost',3000,'supplier','Test','plan',case i when 1 then '[{"due":"2026-07-07","amount":1500},{"due":"2026-08-07","amount":1500},{"due":"2026-09-27","amount":2500}]'::jsonb else '[{"due":"2026-01-31","amount":1300},{"due":"2026-02-28","amount":1300},{"due":"2026-03-20","amount":1300},{"due":"2026-04-12","amount":1600}]'::jsonb end));
 perform public.cobrancas(t,'enroll',jsonb_build_object('request',reg,'rev',public.cobrancas(t)->'rev','id',camp,'member',child,'payer',p,'qty',1,'size','M'));
 assert (select sum(remaining) from foundation.balances b join foundation.installments x on x.bill=b.id where x.slot like reg::text||'/%')=5500;
 perform public.cobrancas(t,'delivery',jsonb_build_object('request',gen_random_uuid(),'rev',public.cobrancas(t)->'rev','id',reg,'delivery','delivered'));
 end loop;
 perform public.cantina(t,'open',jsonb_build_object('request',second_id,'starts',now(),'float',0));
 perform public.cantina(t,'product',jsonb_build_object('request',proof_id,'shift',second_id,'name','Lunch','price',700,'qty',2));
 perform public.cantina(t,'sale',jsonb_build_object('request',pay,'shift',second_id,'payer',p,'method','fiado','lines',jsonb_build_array(jsonb_build_object('id',proof_id,'price',700,'qty',2))));
 select o.bill into bill from foundation.tickets o where id=pay;

 select jsonb_agg(jsonb_build_object('id',b.id,'amount',b.remaining)) into lines from foundation.balances b join foundation.ledger l on b.id=l.id where b.team=t and (b.id=bill or l.details->>'due' in ('2026-01-10','2026-02-10','2026-07-07'));
 assert jsonb_array_length(lines)=4;
 perform foundation.till(t,'pay',jsonb_build_object('type','in','cash',4300,'lines',lines,'person',p));
 assert public.cantina(t)#>>'{report,cash}'='1400' and public.cantina(t)#>>'{report,due}'='0';
 assert public.caixa(t)->>'cash'='4300' and (select count(*) from foundation.ledger l where team=t and l.op='pay')=1;
 assert (select sum(remaining) from foundation.balances where team=t and kind='in')=17200;
 perform public.cobrancas(t,'contact',jsonb_build_object('member',p,'request',gen_random_uuid(),'rev',public.cobrancas(t)->'rev','note','Test','promise','2027-01-01'));
 r:=public.cobrancas(t);
 assert jsonb_array_length(r->'contacts')=1 and jsonb_array_length(r->'orders')=2;
 perform public.cobrancas(t,'months',jsonb_build_object('request',gen_random_uuid(),'member',p,'rev',r->'rev','plan','[{"due":"2026-12-10"}]'::jsonb,'mode','exempt','note','Test'));
 assert (select status from foundation.installments where member=p)='exempt';
 update foundation.items set data=data||'{"admin":false}' where id=a;
 begin perform public.cobrancas(t);raise exception 'access allowed';exception when others then if sqlerrm<>'Sem permissão neste caixa' then raise;end if;end;
 insert into foundation.items(kind,name,data) values('role',gen_random_uuid()::text,'{"rights":["finance","collect","view","dues","post"]}') returning id into second_id;
 update foundation.items set data=data||jsonb_build_object('assignments',jsonb_build_array(jsonb_build_object('role',second_id,'team',t))) where id=a;
 r:=public.cobrancas(t);
 begin perform public.cobrancas(t,'months',jsonb_build_object('request',gen_random_uuid(),'member',child,'rev',r->'rev','plan','[{"due":"2026-03-10"}]'::jsonb,'mode','exempt','note','Test'));raise exception 'waiver allowed';exception when others then if sqlerrm<>'Sem permissão' then raise;end if;end;
end $$;
rollback;
