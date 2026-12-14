import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile as read} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {emptyPlan} from './server/model.mjs';

const executablePath=process.env.FLOW_TEST_BROWSER||['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe',chromium.executablePath()].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true});
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const bootstrap={plan:emptyPlan(),preferences:{},revision:1,periods:[],member:{userId:'test',name:'Test',role:'admin'},organization:'Test',version:'test'};
  let entries=Array.from({length:60},(_,i)=>({id:String(i),revision:60-i,action:'plan.change',actorName:'Test',createdAt:new Date().toISOString(),summary:['Test change'],canUndo:true})),calls=[];
  await page.addInitScript(value=>window.flowTeam={bootstrap:value,initialPlan:value.plan},bootstrap);
  await page.addInitScript(()=>{
    const platform=new URLSearchParams(location.search).get('os')||'Windows';
    Object.defineProperty(navigator,'userAgentData',{value:platform==='MacIntel'?undefined:{platform}});
    Object.defineProperty(navigator,'platform',{value:platform==='MacIntel'?platform:'Linux x86_64'});
  });
  await page.route('http://flow.test/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/audit')return route.fulfill({json:entries});
    if(path==='/api/bootstrap')return route.fulfill({json:bootstrap});
    if(path==='/api/plan/undo'){
      const {auditId}=route.request().postDataJSON();calls.push(auditId);
      const old=entries.find(e=>e.id===auditId),redo=old.canRedo;
      old.canUndo=false;old.canRedo=false;old.undone=true;
      entries.unshift({...old,id:'operation-'+calls.length,revision:60+calls.length,action:redo?'plan.redo':'plan.undo',canUndo:!!redo,canRedo:!redo,undone:false});
      return route.fulfill({json:{...bootstrap,revision:++bootstrap.revision,auditId:entries[0].id}});
    }
    try{const file=path==='/'?'index.html':path.slice(1);return route.fulfill({body:file==='index.html'?(await read('dist/'+file,'utf8')).replace('<script src="icons.js">','<script src="team-client.js"></script><script src="icons.js">'):await read('dist/'+file),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream'});}catch{return route.fulfill({status:404});}
  });
  await page.goto('http://flow.test/');
  await page.addStyleTag({path:'dist/team.css'});
  await page.evaluate(()=>flowTeam.init());
  await page.waitForFunction(()=>!document.querySelector('#team-undo').disabled);
  assert.equal(await page.locator('[data-action=print] kbd').textContent(),'Strg+P');
  assert.equal(await page.locator('[data-action=print]').getAttribute('aria-keyshortcuts'),'Control+P');
  assert.equal(await page.locator('#team-undo').getAttribute('data-tooltip'),'Rückgängig (Strg+Z)');
  assert.equal(await page.locator('#team-redo').getAttribute('data-tooltip'),'Wiederherstellen (Strg+Y / Strg+Umschalt+Z)');
  assert(await page.locator('#team-redo').isDisabled());
  await page.keyboard.press('Control+z');
  await page.waitForFunction(()=>!document.querySelector('#team-redo').disabled);
  await page.keyboard.press('Control+y');
  await page.waitForFunction(()=>!document.querySelector('#team-undo').disabled);
  assert.deepEqual(calls,['0','operation-1']);
  await page.evaluate(()=>{const input=document.createElement('input');input.id='test-input';document.body.append(input);input.focus();});
  await page.keyboard.type('Hello');await page.keyboard.press('Control+z');
  assert.equal(calls.length,2);
  await page.locator('#team-user-toggle').click();await page.locator('#team-history').click();
  await page.locator('.team-audit-entry').first().waitFor();
  assert.equal(await page.locator('.team-audit-entry').count(),10);
  const header=page.locator('#modal .modal-top'),before=await header.boundingBox();
  await page.locator('.team-dialog-body').evaluate(el=>el.scrollTop=500);
  assert.equal((await header.boundingBox()).y,before.y);
  assert(await page.locator('.team-dialog-body').evaluate(el=>el.scrollTop>0));
  await page.evaluate(()=>document.querySelector('#modal').close());
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:720});
    await page.locator('#settings-button').click();
    const settings=page.locator('#modal'),close=page.locator('#modal-close');
    const bounds=await settings.boundingBox(),closeBounds=await close.boundingBox();
    for(const tab of ['general','breaks','people','presets']){
      await page.locator('#settings-tab-'+tab).click();
      assert.deepEqual(await settings.boundingBox(),bounds);
      assert.deepEqual(await close.boundingBox(),closeBounds);
      if(tab==='people'||tab==='presets'){
        const add=page.locator(tab==='people'?'#new-person':'#new-preset');
        await add.click();
        assert.equal(await page.locator('dialog:modal').count(),2);
        assert(await page.locator('#settings-editor [name=name]').evaluate(el=>document.activeElement===el));
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('dialog:modal').count(),1);
        assert(await add.evaluate(el=>document.activeElement===el));
      }
    }
    await close.click();
  }
  for(const width of [1920,1366,1000,800]){
    await page.setViewportSize({width,height:900});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),`Layout at ${width}px`);
  }
  for(const [os,print,modifier,redo] of [['Linux','Strg+P','Control','Strg+Umschalt+Z / Strg+Y'],['MacIntel','⌘P','Meta','⇧⌘Z']]){
    await page.goto('http://flow.test/?os='+os);
    await page.evaluate(()=>flowTeam.init());
    await page.waitForFunction(()=>!document.querySelector('#team-undo').disabled);
    assert.equal(await page.locator('[data-action=print] kbd').textContent(),print);
    assert.equal(await page.locator('#team-redo').getAttribute('data-tooltip'),'Wiederherstellen ('+redo+')');
    const before=calls.length;
    await page.keyboard.press(modifier+'+z');
    await page.waitForFunction(()=>!document.querySelector('#team-redo').disabled);
    await page.keyboard.press(modifier+'+Shift+z');
    await page.waitForFunction(()=>!document.querySelector('#team-undo').disabled);
    assert.equal(calls.length,before+2);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: undo/redo, ten history entries, fixed history header, stable settings bounds and nested editor focus on desktop and mobile.');
}finally{await browser.close();}
