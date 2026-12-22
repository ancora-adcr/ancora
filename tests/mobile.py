# Local-only UI smoke test. The Supabase RPC is simulated, never use real credentials.
from playwright.sync_api import sync_playwright
import http.server,threading,os
server=http.server.ThreadingHTTPServer(("127.0.0.1",8174),http.server.SimpleHTTPRequestHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROME'),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1280,'height':800})
 page.set_default_timeout(3000)
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 if os.getenv('MODULES'):
  page.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(path=os.getenv('MODULES')+'/'+('@supabase/supabase-js/dist/umd/supabase.js' if 'supabase' in r.request.url else 'lucide/dist/umd/lucide.min.js')))
 page.goto('http://127.0.0.1:8174');page.wait_for_selector('#login')
 page.screenshot(path='/tmp/d.png')
 page.set_viewport_size({'width':390,'height':844});page.screenshot(path='/tmp/m.png')
 page.evaluate("""()=>{homeStats=()=>{};admin=true;model={items:[{kind:'person',name:'Caio Alves',id:'p',data:{teams:[]},state:'active'}],me:{data:{admin:true,person:'p'}}};rpc=async(op,row)=>{if(op==='load')return JSON.parse(JSON.stringify(model));if(op==='save')model.items.push({...row,state:'active',id:Math.random().toString()})};draw()}""")
 def click(t):page.get_by_text(t,exact=True).last.click()
 click('Ministérios');click('Adicionar');page.locator('[name=name]').fill('Mocidade');click('Salvar')
 click('Pessoas');click('Adicionar');page.locator('[name=name]').fill('Ghabriell Oliveira');click('Mocidade');click('Salvar')
 page.locator('#q').fill('Gabriel');page.wait_for_selector('#rows .row');page.screenshot(path='/tmp/people.png')
 click('Gestão');click('Funções');click('Adicionar');page.locator('[name=name]').fill('Tesoureiro');click('Editar pessoas');click('Salvar')
 click('Gestão');click('Contas');click('Adicionar');click('Adicionar função');page.screenshot(path='/tmp/a.png')
 assert not errors,errors
 print('OK')
