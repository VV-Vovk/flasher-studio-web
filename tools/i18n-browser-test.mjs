import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve,extname } from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('public');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.css':'text/css','.wasm':'application/wasm'};
const server=createServer(async(req,res)=>{try{
 const path=resolve(root,'.'+(new URL(req.url,'http://localhost').pathname==='/'?'/index.html':new URL(req.url,'http://localhost').pathname==='/guide/'?'/guide/index.html':new URL(req.url,'http://localhost').pathname));
 if(!path.startsWith(root+'/'))throw Error('invalid path');
 res.setHeader('content-type',types[extname(path)]||'application/octet-stream');res.end(await readFile(path));
}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;try{
 browser=await chromium.launch({headless:true});
 // Fresh browser contexts: detect language without creating a stored preference.
 const startupOrigin='http://127.0.0.1:'+server.address().port;
 for(const [browserLocale,expected,label] of [['de-DE','de','Einstellungen'],['de-CH','de','Einstellungen'],['en-GB','en','Settings'],['ru-RU','ru','Настройки'],['fr-FR','en','Settings']]){
  const fresh=await browser.newContext({locale:browserLocale,viewport:{width:430,height:900},serviceWorkers:'block'});
  const p=await fresh.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(startupOrigin);
  await p.locator('#nav button[data-view=settings]').click();
  assert.equal(await p.locator('html').getAttribute('lang'),expected);
  assert.equal(await p.locator('#settings h1').textContent(),label);
  assert.equal(await p.locator('#fsLanguage').inputValue(),expected);
  assert.equal(await p.evaluate(()=>localStorage.getItem('flasher-studio.ui-language.v1')),null);
  const manual=expected==='ru'?'de':'ru';
  await p.locator('#fsLanguage').selectOption(manual);
  await p.reload();
  await p.locator('#nav button[data-view=settings]').click();
  assert.equal(await p.locator('html').getAttribute('lang'),manual);
  assert.equal(await p.locator('#fsLanguage').inputValue(),manual);
  assert.equal(await p.evaluate(()=>localStorage.getItem('flasher-studio.ui-language.v1')),manual);
  assert.deepEqual(errs,[]);
  await fresh.close();
 }

 // Responsive workspace: real app, all views, both themes, all three locales.
 for(const [width,height] of [[390,844],[980,900],[1366,768],[1920,1080]]){
  const desk=await browser.newPage({locale:'ru-RU',viewport:{width,height},serviceWorkers:'block'});
  const errors=[];desk.on('pageerror',e=>errors.push(e.message));
  await desk.goto(startupOrigin);
  await desk.waitForFunction(()=>document.querySelectorAll('#nav button').length===5&&!!document.getElementById('nativePanel75'));
  const wide=width>=900;
  const layout=()=>desk.evaluate(()=>{
   const root=document.querySelector('#device>.layout'),nav=document.querySelector('#nav');
   const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom};};
   return {columns:root.querySelectorAll(':scope>.desktop-col81').length,
    nav:rect(nav),connection:rect(document.getElementById('deviceTarget74').closest('.panel')),
    info:rect(document.getElementById('deviceInfo12')),saved:rect(document.getElementById('openMyDevices16')),
    flash:rect(document.getElementById('flashSource').closest('.panel')),
    extra:rect(document.getElementById('nativePanel75')),overflow:document.documentElement.scrollWidth>innerWidth};
  });
  const switchView=async name=>{await desk.locator('#nav button[data-view='+name+']').click();await desk.locator('#'+name).waitFor({state:'visible'});};
  await switchView('device');
  const g=await layout();
  assert.equal(g.columns,wide?2:0);
  assert.equal(g.overflow,false);
  if(wide){
   assert.ok(g.nav.y<150&&g.nav.w<250);
   assert.ok(Math.abs(g.connection.y-g.flash.y)<3,'Connection and flashing should start on the same row');
   assert.ok(g.flash.x>g.connection.x+g.connection.w);
   assert.ok(Math.abs(g.info.y-g.connection.b-14)<3,'No empty gap below connection');
   assert.ok(Math.abs(g.saved.y-g.info.b-14)<3,'Independent left column');
   assert.ok(Math.abs(g.extra.y-g.flash.b-14)<3,'Independent right column');
   await desk.locator('#infoFold17 > summary').click();
   const expanded=await layout();
   assert.ok(Math.abs(expanded.saved.y-expanded.info.b-14)<3);
   await desk.locator('#infoFold17 > summary').click();
  }else{
   assert.ok(g.nav.y>height-100&&g.nav.w>=width-1);
   assert.ok(g.saved.y<g.connection.y&&g.connection.y<g.info.y&&g.info.y<g.flash.y);
  }
  await switchView('build');
  assert.equal(await desk.locator('#build .desktop-col81').count(),wide?2:0);
  await switchView('library');
  await switchView('monitor');
  const monitorWidth=await desk.locator('#monText').evaluate(e=>e.getBoundingClientRect().width);
  assert.ok(monitorWidth>(wide?500:250));
  await switchView('settings');
  for(const locale of ['en','de','ru']){
   await desk.locator('#fsLanguage').selectOption(locale);
   await desk.locator('#theme button[data-theme=light]').click();
   await switchView('device');
   assert.equal((await layout()).overflow,false);
   await switchView('settings');
   await desk.locator('#theme button[data-theme=dark]').click();
  }
  if(wide){
   await switchView('device');
   await desk.setViewportSize({width:390,height:844});
   await desk.waitForFunction(()=>!document.querySelector('#device .desktop-col81'));
   const mobile=await layout();
   assert.ok(mobile.saved.y<mobile.connection.y&&mobile.connection.y<mobile.info.y&&mobile.info.y<mobile.flash.y);
   assert.equal(mobile.overflow,false);
   await desk.setViewportSize({width,height});
   await desk.waitForFunction(()=>document.querySelectorAll('#device>.layout>.desktop-col81').length===2);
   assert.equal((await layout()).overflow,false);
  }
  assert.deepEqual(errors,[]);
  await desk.close();
 }
 console.log('Responsive workspace: mobile / desktop, resizing, independent columns, RU/EN/DE and themes passed');

 const secondary=await browser.newContext({locale:'fr-FR',serviceWorkers:'block'});
 await secondary.addInitScript(()=>Object.defineProperty(navigator,'languages',{get:()=>['fr-FR','de-AT','en-GB']}));
 const secondaryPage=await secondary.newPage();await secondaryPage.goto(startupOrigin);
 assert.equal(await secondaryPage.locator('html').getAttribute('lang'),'de');
 await secondary.close();
 // ESP32 settings use the actual Arduino FQBN passed to the cloud build.
 const espContext=await browser.newContext({locale:'ru-RU',viewport:{width:430,height:900},serviceWorkers:'block'});
 const ep=await espContext.newPage(),espErrors=[];ep.on('pageerror',e=>espErrors.push(e.message));
 await ep.goto(startupOrigin);
 await ep.waitForFunction(()=>typeof universal!=='undefined'&&universal&&typeof support34!=='undefined'&&support34);
 const chooseEsp=async (mcu='ESP32-C3',model='ESP32-C3 Super Mini')=>ep.evaluate(({mcu,model})=>{
  fi=0;chip=mcu;board=model;custom='';targetState='manual';
  file=new File(['void setup(){} void loop(){}'],'test.ino');$('engineReal').value='arduino';$('fqbnReal').value='';
  renderFamily();go('build');liveControls();
 },{mcu,model});
 await chooseEsp();
 assert.ok(await ep.locator('#espSimple79').isVisible());
 assert.equal(await ep.evaluate(()=>realPlan().fqbn),'esp32:esp32:esp32c3');
 await ep.locator('#espFlash79 + button.picker17').click();
 await ep.locator('#selectItems17 button').filter({hasText:/^4 MB/}).click();
 await ep.locator('#espMemory79 + button.picker17').click();
 await ep.locator('#selectItems17 button').filter({hasText:'Максимальная'}).click();
 await ep.locator('#espCdc79 + button.picker17').click();
 await ep.locator('#selectItems17 button').filter({hasText:'Встроенный USB'}).click();
 const expected='esp32:esp32:esp32c3:PartitionScheme=huge_app,CDCOnBoot=cdc,FlashSize=4M';
 assert.equal(await ep.evaluate(()=>realPlan().fqbn),expected);
 await ep.locator('#espCdc79 + button.picker17').click();
 await ep.locator('#selectItems17 button').filter({hasText:'UART (TX/RX)'}).click();
 assert.equal(await ep.evaluate(()=>realPlan().fqbn),expected.replace('CDCOnBoot=cdc','CDCOnBoot=default'));
 await ep.locator('#espCdc79 + button.picker17').click();
 await ep.locator('#selectItems17 button').filter({hasText:'Встроенный USB'}).click();
 assert.match(await ep.locator('#espMemoryHint79').textContent(),/OTA/);
 assert.equal(await ep.evaluate(()=>espBuildFqbn79('ESP32',{flash:'4M',memory:'huge_app',cdc:true})),'esp32:esp32:esp32:PartitionScheme=huge_app,FlashSize=4M');
 assert.equal(await ep.evaluate(()=>espBuildFqbn79('ESP32-C3',{flash:'4M',memory:'default_8MB',cdc:false})),'esp32:esp32:esp32c3:FlashSize=4M');
 assert.equal(await ep.evaluate(()=>espBuildFqbn79('ESP32-S3',{flash:'32M',memory:'app3M_fat9M_16MB',cdc:true})),'esp32:esp32:esp32s3:PartitionScheme=app3M_fat9M_16MB,CDCOnBoot=cdc,FlashSize=32M');
 await ep.evaluate(()=>{$('fqbnReal').value='esp32:esp32:esp32c3:FlashSize=4M';liveControls();});
 assert.ok(await ep.locator('#espOverride79').isVisible());
 assert.ok(await ep.locator('#espCdc79').isDisabled());
 assert.equal(await ep.evaluate(()=>realPlan().fqbn),'esp32:esp32:esp32c3:FlashSize=4M');
 await ep.evaluate(()=>{$('fqbnReal').value='';$('engineReal').value='platformio';liveControls();});
 assert.ok(await ep.locator('#espSimple79').isHidden());
 assert.equal(await ep.evaluate(()=>realPlan().fqbn),'');
 await ep.evaluate(()=>{$('engineReal').value='arduino';liveControls();});
 assert.equal(await ep.evaluate(()=>realPlan().fqbn),expected);
 await ep.reload();await ep.waitForFunction(()=>typeof universal!=='undefined'&&universal&&typeof support34!=='undefined'&&support34);
 await chooseEsp();assert.equal(await ep.evaluate(()=>realPlan().fqbn),expected);
 await ep.locator('#espReset79').click();
 assert.equal(await ep.evaluate(()=>realPlan().fqbn),'esp32:esp32:esp32c3');
 // Pre-build project selection: existing projects hide the new name field.
 await ep.evaluate(()=>{
  lib=[{id:'p1-v1',projectId:'p1',name:'Workplace Monitor',version:'1.0.0',board:'ESP32-C3 Super Mini',chip:'ESP32-C3',family:'ESP32',createdAt:100}];
  $('nameWrap').hidden=false;file=new File(['void setup(){} void loop(){}'],'WorkplaceMonitor-v2.ino');$('project').value='WorkplaceMonitor-v2';liveControls();
 });
 assert.ok(await ep.locator('#compile').isDisabled());
 await ep.locator('#buildProject80 + button.picker17').click();
 await ep.locator('#selectItems17 button').filter({hasText:'Workplace Monitor'}).click();
 assert.ok(await ep.locator('#project').isHidden());
 assert.equal(await ep.locator('#buildVersion80').inputValue(),'1.0.1');
 await ep.locator('#buildVersion80').fill('2.0.0-rc.4');
 const prepared=await ep.evaluate(()=>{
  const oldClient=liveClient,oldConfirm=$('saveConfirm13').onclick;let result;
  liveClient=()=>({});$('saveConfirm13').onclick=()=>{result=[$('saveProjectPick13').value,$('saveName13').value,$('saveVersion13').value,saveDialog13.open];};
  try{$('compile').click();return result;}finally{liveClient=oldClient;$('saveConfirm13').onclick=oldConfirm;}
 });
 assert.deepEqual(prepared,['p1','Workplace Monitor','2.0.0-rc.4',false]);
 await ep.locator('#buildProject80 + button.picker17').click();
 await ep.locator('#selectItems17 button').filter({hasText:'Новый проект'}).click();
 assert.ok(await ep.locator('#project').isVisible());
 assert.equal(await ep.locator('#buildVersion80').inputValue(),'1.0.0');
 await ep.evaluate(()=>{hw={kind:'esp',chip:'esp32c3'};flashOptions80();});
 assert.ok(await ep.locator('#verify80').isEnabled());
 assert.equal(await ep.locator('#preserve80').isChecked(),true);
 await ep.evaluate(()=>{$('verify80').checked=false;$('verify80').dispatchEvent(new Event('change'));});
 assert.equal(await ep.locator('#flash').textContent(),'Записать прошивку');
 assert.ok(await ep.locator('#saveLocal66').isDisabled());
 await ep.evaluate(()=>{hw=null;flashOptions80();});
 assert.ok(await ep.locator('#verify80').isDisabled());
 assert.equal(await ep.locator('#verify80').isChecked(),true);
 assert.deepEqual(espErrors,[]);
 await espContext.close();
 const page=await browser.newPage({locale:'ru-RU',viewport:{width:430,height:900},serviceWorkers:'block'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('#nav button[data-view=settings]').click();
 assert.equal(await page.locator('#settings h1').textContent(),'Настройки');
 const selector=page.locator('#fsLanguage');
 for(const [lang,label] of [['en','Settings'],['de','Einstellungen'],['ru','Настройки']]){
  await selector.selectOption(lang);
  assert.equal(await page.locator('html').getAttribute('lang'),lang);
  assert.equal(await page.locator('#settings h1').textContent(),label);
  assert.equal(await page.locator('#setupGuideLink').getAttribute('href'),'/guide/');
  assert.equal(await page.locator('#setupGuideLink').textContent(),{ru:'Пошаговая инструкция · RU / EN / DE',en:'Step-by-step setup guide · RU / EN / DE',de:'Schritt-für-Schritt-Anleitung · RU / EN / DE'}[lang]);
 }
 // Check actual geometry, not only the presence of the link.
 for(const width of [320,360,430,1280]){
  await page.setViewportSize({width,height:900});
  for(const lang of ['ru','en','de']){
   await selector.selectOption(lang);
   await page.locator('#setupGuideLink').scrollIntoViewIfNeeded();
   const geometry=await page.evaluate(()=>{
    const link=document.getElementById('setupGuideLink'),status=document.getElementById('liveRepoStatus'),form=document.getElementById('githubCredentialForm'),help=link.parentElement.querySelector('.github-help59');
    const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
    return {link:rect(link),status:rect(status),form:rect(form),help:rect(help),display:getComputedStyle(link).display,decoration:getComputedStyle(link).textDecorationLine};
   });
   assert.ok(geometry.link.top>=geometry.status.bottom+8,'guide overlaps access status '+lang+' '+width);
   assert.ok(geometry.help.top>=geometry.link.bottom,'guide overlaps help '+lang+' '+width);
   assert.ok(Math.abs(geometry.link.width-geometry.form.width)<=2,'guide width '+lang+' '+width);
   assert.ok(geometry.link.height>=44);
   assert.equal(geometry.display,'flex');
   assert.equal(geometry.decoration,'none');
  }
 }
 await page.setViewportSize({width:430,height:900});
 await selector.selectOption('ru');
 await page.evaluate(()=>{const e=document.createElement('span');e.id='i18nUser';fsLocale.setText(e,'Проект');document.body.append(e);const select=document.createElement('select');select.id='i18nValue';select.append(fsLocale.option(fsLocale.mark('Подключить устройство'),'Подключить устройство'));document.body.append(select);});
 await selector.selectOption('de');
 assert.equal(await page.locator('#i18nUser').textContent(),'Проект');
 assert.equal(await page.locator('#i18nValue').inputValue(),'Подключить устройство');
 assert.equal(await page.locator('#i18nValue option').textContent(),'Gerät verbinden');
 const confirmation=page.waitForEvent('dialog').then(async d=>{const message=d.message();await d.dismiss();assert.match(message,/Flash/i);assert.doesNotMatch(message,/[А-Яа-яЁё]/);});
 await Promise.all([confirmation,page.evaluate(()=>fsLocale.confirm(fsLocale.mark('Вся пользовательская Flash будет стёрта.')))]);
 await page.reload();await page.locator('#nav button[data-view=settings]').click();
 assert.equal(await selector.inputValue(),'de');
 assert.equal(await page.locator('#settings h1').textContent(),'Einstellungen');
 await page.locator('#nav button[data-view=device]').click();
 assert.equal(await page.locator('html').getAttribute('lang'),'de');
 // Target picker must work directly from Device before and after the first selection.
 await page.waitForFunction(()=>typeof support34!=='undefined'&&support34!==null);
 await page.evaluate(()=>{const el=document.getElementById('fsLanguage');el.value='ru';el.dispatchEvent(new Event('change'));});
 // Empty connection state: one target selection action, no transport hint.
 for(const lang of ['ru','en','de']){
  await page.evaluate(lang=>{const el=document.getElementById('fsLanguage');el.value=lang;el.dispatchEvent(new Event('change'));renderDevice();},lang);
  assert.ok(await page.locator('#deviceTarget74').isVisible());
  assert.ok(await page.locator('#deviceTarget74').evaluate(e=>e.classList.contains('primary')));
  for(const id of ['connect','transport','transportDemo','devStatus','usbAdvanced75'])assert.ok(await page.locator('#'+id).isHidden(),id+' in empty state '+lang);
  assert.ok(await page.locator('#transport + button.picker17').isHidden(),'custom transport picker in empty state '+lang);
  assert.ok(await page.locator('label[for="transport"]').isHidden());
 }
 await page.evaluate(()=>{const el=document.getElementById('fsLanguage');el.value='ru';el.dispatchEvent(new Event('change'));});
 await page.locator('#deviceTarget74').click();
 assert.ok(await page.locator('#targetDialog').isVisible());
 await page.locator('#families [data-i="2"]').click();
 assert.ok(await page.locator('#confirmTarget').isDisabled());
 await page.waitForFunction(()=>{const body=document.querySelector('#targetDialog .dialog-body').getBoundingClientRect(),r=document.getElementById('chipLabel').getBoundingClientRect();return r.top>=body.top-2&&r.bottom<=body.bottom+2;});
 await page.locator('#chips [data-chip="ATmega328P"]').click();
 assert.ok(await page.locator('#confirmTarget').isDisabled());
 await page.waitForFunction(()=>{const body=document.querySelector('#targetDialog .dialog-body').getBoundingClientRect(),r=document.getElementById('boardLabel75').getBoundingClientRect();return r.top>=body.top-2&&r.bottom<=body.bottom+2;});
 await page.locator('#boardList [data-board="Arduino Uno R3"]').click();
 assert.ok(await page.locator('#confirmTarget').isEnabled());
 await page.locator('#confirmTarget').click();
 assert.equal(await page.locator('#deviceTargetLabel74').textContent(),'Изменить целевую плату');
 assert.match(await page.locator('#devBoard').textContent(),/Arduino Uno R3/);
 await page.locator('#deviceTarget74').click();
 await page.locator('#boardList [data-board="Arduino Nano"]').click();
 await page.locator('#closeTarget').click();
 await page.waitForFunction(()=>board==='Arduino Uno R3'&&!document.getElementById('targetDialog').open);
 await page.locator('#deviceTarget74').click();
 await page.locator('#boardList [data-board="Arduino Nano"]').click();
 await page.locator('#confirmTarget').click();
 assert.match(await page.locator('#devBoard').textContent(),/Arduino Nano/);
 assert.ok(await page.locator('#deviceTarget74').isEnabled());
 assert.ok(await page.locator('#connect').isVisible());
 assert.ok(await page.locator('#transport').isHidden(),'native select remains visually replaced');
 const transportPicker77=page.locator('#transport + button.picker17');
 assert.ok(await transportPicker77.isVisible(),'custom transport picker visible after target selection');
 assert.ok(await transportPicker77.isEnabled());
 assert.ok(await page.locator('label[for="transport"]').isVisible());
 await transportPicker77.click();
 assert.ok(await page.locator('#selectItems17').isVisible());
 await page.locator('#selectClose17').click();
 assert.ok(await page.locator('#devStatus').isVisible());
 assert.ok(!(await page.locator('#deviceTarget74').evaluate(e=>e.classList.contains('primary'))));
 assert.doesNotMatch(await page.locator('#transportDemo').textContent(),/STM32:|AVR: нужен/);
 // Compact connection controls and link layout, including narrow/mobile screens.
 for(const width of [320,360,430,1280]){
  await page.setViewportSize({width,height:900});
  const result=await page.evaluate(()=>{
   const usb=document.getElementById('usbAdvanced75'),connect=document.getElementById('connect'),info=document.getElementById('deviceInfo12'),layout=document.querySelector('#device>.layout');
   const native=document.getElementById('nativePanel75');native.open=true;
   const a=native.querySelector('a.btn'),r=a.getBoundingClientRect(),prev=a.previousElementSibling.getBoundingClientRect(),next=a.nextElementSibling.getBoundingClientRect();
   const geometry={nested:usb.parentElement===connect.parentElement,collapsed:!usb.open,gap:getComputedStyle(layout).rowGap,margin:getComputedStyle(connect.parentElement).marginBottom,infoMargin:getComputedStyle(info).marginBottom,infoTopMargin:getComputedStyle(info).marginTop,linkWidth:r.width,available:native.clientWidth,above:r.top-prev.bottom,below:next.top-r.bottom,decoration:getComputedStyle(a).textDecorationLine};
   native.open=false;return geometry;
  });
  assert.ok(result.nested&&result.collapsed);
  assert.equal(result.gap,'14px');assert.equal(result.margin,'0px');assert.equal(result.infoMargin,'0px');assert.equal(result.infoTopMargin,'0px');
  if(width<=430){
   for(const expanded of [false,true]){
    const gaps=await page.evaluate(expanded=>{
     const info=document.getElementById('deviceInfo12'),connection=document.getElementById('connect').parentElement,flash=document.getElementById('flash').closest('.panel'),fold=document.getElementById('infoFold17');
     fold.open=expanded;
     const a=connection.getBoundingClientRect(),b=info.getBoundingClientRect(),c=flash.getBoundingClientRect();
     return [b.top-a.bottom,c.top-b.bottom];
    },expanded);
    for(const gap of gaps)assert.ok(Math.abs(gap-14)<1,'actual mobile panel gap '+gap+' at '+width+' expanded='+expanded);
   }
   await page.evaluate(()=>document.getElementById('infoFold17').open=false);
  }
  assert.ok(result.above>=0&&result.below>=0,'native download overlaps adjacent text at '+width);
  assert.ok(result.linkWidth<=result.available);assert.equal(result.decoration,'none');
 }
 await page.setViewportSize({width:430,height:900});
 // Returning to the empty state must hide the same custom control again.
 await page.evaluate(()=>{clearProject();go('device');renderDevice();});
 assert.ok(await transportPicker77.isHidden());
 assert.ok(await page.locator('#connect').isHidden());
 assert.ok(await page.locator('#deviceTarget74').isVisible());
 // Exercise actual browser IndexedDB, not only the metadata helper.
 await page.waitForFunction(()=>typeof live!=='undefined'&&live!==null);
 const stored=await page.evaluate(async()=>{
  const api=await import('/real-build.js');
  const input={filename:'local-test.HEX',bytes:new TextEncoder().encode(':00000001FF'),target:{board:'STM32F103C8T6',chip:'F1',family:'STM32'},session:{kind:'stm',route:'swd',pr:{flash:65536}},verified:true};
  const first=await api.saveLocalFirmware(input),second=await api.saveLocalFirmware({...input,filename:'duplicate.hex'});
  return {id:first.id,secondId:second.id,filename:api.firmwareFilename(second),count:(await api.list()).filter(x=>x.localFile).length};
 });
 assert.equal(stored.id,stored.secondId);assert.equal(stored.filename,'local-test.HEX');assert.equal(stored.count,1);
 await page.reload();await page.waitForFunction(()=>typeof live!=='undefined'&&live!==null&&lib.some(x=>x.localFile));
 assert.equal(await page.evaluate(async id=>{const api=await import('/real-build.js');return new TextDecoder().decode(await api.binary(id));},stored.id),':00000001FF');
 await page.locator('#nav button[data-view=library]').click();
 assert.ok(await page.getByText('local-test',{exact:true}).count());
 // Simulate a confirmed session in the test page only, without USB writes.
 await page.waitForFunction(()=>typeof extra!=='undefined'&&extra!==null);
 await page.evaluate(()=>{
  fi=5;chip='F1';board='STM32F103C8T6';custom='';targetState='manual';methodSelected='ST-LINK · SWD';renderFamily();
  methodSelected='ST-LINK · SWD';
  hw={kind:'stm',route:'swd',pr:{flash:65536},desc:'STM32F103C8T6 · ST-LINK/V2',key:targetKey12(target12())+'|'+methodSelected,io:{close:async()=>{}}};
  go('device');logHW(fsLocale.errorMessage('DFU: нет дескриптора внутренней Flash'));renderDevice();
 });
 for(const [lang,action,status,diagnostic] of [['en','Disconnect device','Connected','internal Flash descriptor missing'],['de','Gerät trennen','Verbunden','Deskriptor des internen Flash fehlt'],['ru','Отключить устройство','Подключено','нет дескриптора внутренней Flash']]){
  await page.evaluate(lang=>{const el=document.getElementById('fsLanguage');el.value=lang;el.dispatchEvent(new Event('change'));renderDevice();},lang);
  assert.equal(await page.locator('#connect').textContent(),action);
  assert.ok(await page.locator('#deviceTarget74').isDisabled());
  assert.ok((await page.locator('#devStatus').textContent()).startsWith(status));
  assert.ok((await page.locator('#flashLog').textContent()).includes(diagnostic));
 }
 await page.evaluate(()=>{hw=null;renderDevice();});
 assert.equal(await page.locator('#connect').textContent(),'Подключить устройство');
 assert.ok(await page.locator('#deviceTarget74').isEnabled());
 await page.evaluate(async()=>{await choose(new File(['void setup(){} void loop(){}'],'Blink.ino'));});
 assert.equal(await page.locator('#detFramework').textContent(),'Arduino');
 assert.equal(await page.locator('#detSystem').textContent(),'Arduino CLI');
 assert.match(await page.locator('#configRows').textContent(),/Выбрать микроконтроллер/);
 // Mock a real STK500 session with expired bootloader; no physical USB involved.
 await page.evaluate(()=>{
  fi=2;chip='ATmega328P';board='Arduino Nano';custom='';targetState='manual';methodSelected='USB-UART';renderFamily();methodSelected='USB-UART';
  const pr=driver.avrProfile(board);const io={buffer:[],closed:false,error:null,port:{async setSignals(v){window.testAvrSignals.push(v.dataTerminalReady);}},async send(a){this.buffer.push(0x14,...(a[0]===0x75?[0x1e,0x95,0x0f]:a[0]===0x41?[a[1]===0x81?8:3]:[]),0x10);},async read(n){return Uint8Array.from(this.buffer.splice(0,n));},async close(){this.closed=true;}};
  window.testAvrSignals=[];
  hw={kind:'avr',io,avr:new driver.Stk500(io),pr,desc:'ATmega328P · 1e950f',key:targetKey12(target12())+'|'+methodSelected};
  go('device');renderDevice();
 });
 assert.equal(await page.locator('#infoSummary17').textContent(),'ATmega328P · 1e950f');
 await page.locator('#infoFold17').evaluate(el=>el.open=true);
 await page.locator('#readDevice12').click();
 await page.waitForFunction(()=>!hwBusy);
 assert.deepEqual(await page.evaluate(()=>window.testAvrSignals),[false,true,false]);
 assert.equal(await page.locator('#infoSummary17').textContent(),'ATmega328P · 1e950f');
 assert.ok(await page.evaluate(()=>!!hw));
 assert.ok((await page.locator('#deviceDetails12').textContent()).includes('8.3'));
 assert.ok((await page.locator('#deviceDetails12').textContent()).includes('32 KiB'));
 // Exercise the real manual-device picker, naming and persistent records.
 await page.evaluate(()=>chooseManualAvr73(hw));
 await page.locator('#manualAvrNew73').click();
 await page.locator('#deviceNameInput13').fill('Nano A');
 await page.locator('#saveDeviceName13').click();
 const first=await page.evaluate(()=>({record:hw.recordId,hardware:hw.id,count:devices12.filter(d=>d.manual).length}));
 assert.ok(first.record.startsWith('manual-avr-'));assert.equal(first.hardware,undefined);assert.equal(first.count,1);
 await page.evaluate(()=>{delete hw.recordId;active12=linkTarget12='';renderDevice();chooseManualAvr73(hw);});
 await page.locator('#manualAvrNew73').click();
 await page.locator('#deviceNameInput13').fill('Nano B');
 await page.locator('#saveDeviceName13').click();
 const second=await page.evaluate(()=>hw.recordId);
 assert.notEqual(first.record,second);
 await page.evaluate(()=>{delete hw.recordId;active12=linkTarget12='';renderDevice();chooseManualAvr73(hw);});
 await page.locator('#manualAvrChoices73 button').filter({hasText:'Nano A'}).click();
 assert.equal(await page.evaluate(()=>hw.recordId),first.record);
 assert.equal(await page.evaluate(()=>hw.id),undefined);
 assert.ok((await page.locator('#infoSummary17').textContent()).includes('Nano A'));
 await page.evaluate(()=>{delete hw.recordId;active12=linkTarget12='';renderDevice();chooseManualAvr73(hw);});
 await page.locator('#manualAvrSkip73').click();
 assert.equal(await page.evaluate(()=>hw.recordId),undefined);
 await page.evaluate(()=>{hw=null;renderDevice();});
 await page.reload();
 await page.waitForFunction(()=>typeof driver!=='undefined'&&driver!==null);
 assert.deepEqual(await page.evaluate(()=>devices12.filter(d=>d.manual).map(d=>d.name).sort()),['Nano A','Nano B']);
 assert.deepEqual(await page.evaluate(()=>devices12.filter(d=>d.manual).map(d=>d.id).sort()),[first.record,second].sort());
 assert.deepEqual(errors,[]);
 console.log('RU/EN/DE browser localization smoke passed');
 const origin='http://127.0.0.1:'+server.address().port;
 for(const viewport of [{width:430,height:900},{width:1280,height:800}]){
  const guide=await browser.newPage({viewport,acceptDownloads:true,serviceWorkers:'block'});
  const guideErrors=[];guide.on('pageerror',e=>guideErrors.push(e.message));
  await guide.goto(origin+'/guide/');
  assert.equal(await guide.locator('[data-lang]').count(),3);
  for(const lang of ['ru','en','de']){
   await guide.locator('[data-lang='+lang+']').click();
   assert.equal(await guide.locator('html').getAttribute('lang'),lang);
   assert.equal(await guide.locator('#steps button').count(),9);
   for(let i=0;i<9;i++){
    await guide.locator('#steps button').nth(i).click();
    assert.equal(await guide.locator('.slide h2').count(),1);
    assert.ok((await guide.locator('.slide h2').textContent()).length>0);
    assert.equal(await guide.locator('#progress').getAttribute('aria-valuenow'),String(i+1));
    assert.ok(await guide.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow '+lang+' '+i);
   }
   await guide.locator('#steps button').nth(3).click();
   const zipButton=guide.locator('[data-download$=".zip"]');
   const [zipDownload]=await Promise.all([guide.waitForEvent('download'),zipButton.click()]);
   const zipBytes=await readFile(await zipDownload.path());
   assert.equal(zipBytes.subarray(0,4).toString('hex'),'504b0304');
   await guide.locator('#steps button').nth(7).click();
   await guide.locator('#username').fill('test-user');
   assert.equal(await guide.locator('#repo').textContent(),'test-user/flasher-studio-builder');
   await guide.locator('#steps button').nth(8).click();
   const [testDownload]=await Promise.all([guide.waitForEvent('download'),guide.locator('[data-download="test.ino"]').click()]);
   assert.match(await readFile(await testDownload.path(),'utf8'),/void setup/);
   await guide.locator('#language').click();
  }
  const [htmlDownload]=await Promise.all([guide.waitForEvent('download'),guide.locator('#saveGuide').click()]);
  const htmlText=await readFile(await htmlDownload.path(),'utf8');
  assert.match(htmlText,/data-lang="de"/);assert.match(htmlText,/const payload=/);
  assert.deepEqual(guideErrors,[]);
  await guide.close();
 }
 // Verify the real service-worker path after the app has installed it.
 const offline=await browser.newContext({serviceWorkers:'allow'});
 const op=await offline.newPage();
 await op.goto(origin);
 await op.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});
 await op.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await op.goto(origin+'/guide/');
 await op.locator('[data-lang=de]').click();
 await offline.setOffline(true);
 await op.reload();
 await op.locator('[data-lang=de]').click();
 assert.equal(await op.locator('.slide h2').textContent(),'Was du brauchst');
 await offline.close();
 console.log('Setup guide: RU/EN/DE, mobile/desktop, local downloads and offline navigation passed');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
