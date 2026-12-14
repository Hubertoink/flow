import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {existsSync} from 'node:fs';

export async function runBrowserTests({url,email,password}){
  const executablePath=process.env.FLOW_TEST_BROWSER||['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome',chromium.executablePath()].find(existsSync);
  if(!executablePath)throw new Error('FLOW_TEST_BROWSER muss auf Chromium, Chrome oder Edge zeigen.');
  const browser=await chromium.launch({executablePath,headless:true});
  let activePage,observedErrors=[];
  try{
    const context=await browser.newContext(),page=await context.newPage(),errors=[],assetRequests=[];
    activePage=page;observedErrors=errors;
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{const asset=new URL(request.url());if(/\.(css|js)$/.test(asset.pathname))assetRequests.push(asset);});
    await page.goto(url+'/api/status');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto(url);await page.locator('#forgot-password').waitFor();
    if(await page.locator('.flux-canvas').count()){
      const toggle=page.locator('.flux-toggle');
      assert.equal(await toggle.getAttribute('aria-label'),'Animation abspielen');
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-label'),'Animation pausieren');
      await toggle.click();
    }else assert(await page.locator('body.flux-still').count(),'Login needs a fallback without WebGL');
    await page.getByLabel('E-Mail',{exact:true}).fill(email);await page.getByLabel('Passwort',{exact:true}).fill(password);await page.getByRole('button',{name:'Anmelden',exact:true}).click();
    await page.locator('#team-user-toggle').waitFor();await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
    assert.equal(await page.locator('.flux-canvas,.flux-toggle,.flux-still,.entry-page').count(),0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.equal(await page.locator('#team-version').textContent(),await page.evaluate(()=>'v'+flowTeam.bootstrap.version));
    assert.equal(await page.locator('#team-status svg').count(),1);
    await page.click('#td-trigger');
    await page.click('[data-tab="team"]');
    const quick=page.locator('#td-quick'),due=page.locator('#td-due');
    const quickHeight=(await quick.boundingBox()).height;
    await page.fill('#td-title','Bus organisieren');
    const picker=page.locator('#flow-date-picker');
    const [today,tomorrow]=await page.evaluate(()=>[todayKey(),dateKey(addDays(parseDate(todayKey()),1))]);
    const weekLabel=await page.textContent('#date-range');
    await page.click('#td-deadline');
    assert.equal(await picker.locator('[data-day]').count(),42);
    await picker.locator('[data-view]').click();
    assert.equal(await picker.locator('[data-month]').count(),12);
    await page.keyboard.press('Escape');
    await picker.locator('[aria-current="date"]').click();
    assert.equal((await quick.boundingBox()).height,quickHeight);
    assert.equal(await due.inputValue(),today);
    await page.click('[data-tab="mine"]');
    assert.equal(await due.inputValue(),'');
    await page.click('[data-tab="team"]');
    assert.equal(await due.inputValue(),today);
    await page.click('#td-none');
    assert.equal(await due.inputValue(),'');
    assert.equal(await page.inputValue('#td-title'),'Bus organisieren');
    await page.click('#td-deadline');
    await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    assert.equal(await due.inputValue(),tomorrow);
    assert.equal(await page.textContent('#date-range'),weekLabel);
    await page.press('#td-title','Enter');
    const todo=page.locator('.td-row').filter({hasText:'Bus organisieren'});
    await todo.locator('.td-due').waitFor();
    assert.equal(await due.inputValue(),'');
    await todo.locator('.td-name').dragTo(page.locator('.token.td-self'));
    await todo.locator('.td-owner').waitFor();
    await page.click('[data-tab="mine"]');
    await todo.locator('.td-origin').waitFor();
    await todo.locator('.td-name').dragTo(page.locator('.day-cell').first(),{targetPosition:{x:40,y:20}});
    await page.locator('.td-pin').filter({hasText:'Bus organisieren'}).waitFor();
    await page.reload();await page.locator('#team-user-toggle').waitFor();
    await page.locator('.td-pin').filter({hasText:'Bus organisieren'}).waitFor();
    const mini=page.locator('.day-column').first().locator('.td-mini');
    assert(await mini.isHidden());
    await page.locator('.day-head').nth(1).click();
    await mini.waitFor();
    assert.equal(await mini.textContent(),'1');
    assert.match(await mini.getAttribute('data-tooltip'),/Bus organisieren/);
    await mini.click();
    await page.locator('.expanded .td-pin').filter({hasText:'Bus organisieren'}).waitFor();
    await page.locator('.expanded .day-head').click();
    await page.click('#td-trigger');await todo.locator('.td-name').click();
    assert.equal(await page.inputValue('#td-edit-due'),tomorrow);
    await page.click('#td-edit-due');await page.goBack();
    await picker.waitFor({state:'hidden'});assert(await page.locator('#td-detail').isVisible());
    page.once('dialog',dialog=>dialog.accept());await page.click('#td-release');
    await mini.waitFor({state:'detached'});
    await todo.waitFor({state:'hidden'});await page.click('[data-tab="team"]');await todo.locator('.td-name').click();
    page.once('dialog',dialog=>dialog.accept());await page.click('#td-delete');await todo.waitFor({state:'hidden'});
    await page.click('#td-close');
    const releaseVersion=await page.evaluate(()=>flowTeam.bootstrap.version);
    assert(assetRequests.length>=10);for(const asset of assetRequests)assert.equal(asset.searchParams.get('v'),releaseVersion,'Every stylesheet and script must bypass legacy cached URLs');
    for(const width of [1920,1366,1000,800]){
      await page.setViewportSize({width,height:900});
      await page.waitForFunction(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&document.documentElement.scrollHeight<=document.documentElement.clientHeight);
    }
    await page.setViewportSize({width:1366,height:768});await page.screenshot({path:'.flow-local/footer-version.png',fullPage:true});
    await page.setViewportSize({width:1280,height:720});
    // Let the resize event that dismisses tooltips finish before keyboard focus.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.locator('#team-status').focus();await page.waitForFunction(()=>!document.querySelector('#flow-tooltip').hidden&&document.querySelector('#flow-tooltip').textContent==='Gespeichert');
    await page.locator('#settings-button').click();await page.locator('#settings-tab-breaks').click();await page.locator('#break-form .primary-button').click();
    await page.waitForFunction(()=>document.querySelector('#toast')?.matches(':popover-open'));
    assert(await page.locator('#modal #toast').isVisible());
    assert(await page.evaluate(()=>{const el=document.querySelector('#toast'),r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
    await page.screenshot({path:'.flow-local/toast-over-dialog.png',fullPage:true});
    await page.locator('#modal-close').click();await page.waitForFunction(()=>document.querySelector('#toast').parentElement===document.body&&document.querySelector('#toast').matches(':popover-open'));
    await page.locator('#settings-button').click();await page.waitForFunction(()=>document.querySelector('#toast').parentElement===document.querySelector('#modal'));await page.locator('#modal-close').click();
    await page.locator('#next').click();
    await page.locator('.token').filter({hasText:'Admin Test'}).click();await page.locator('.day-cell').first().press('Enter');
    await page.waitForFunction(()=>data.shifts.some(s=>s.person===window.flowTeam.bootstrap.member.personId)&&!document.body.classList.contains('team-saving'));
    const ownShift=await page.evaluate(()=>data.shifts.find(s=>s.person===window.flowTeam.bootstrap.member.personId).id);
    const publication=page.locator('#team-week-state');
    assert.equal(await publication.textContent(),'Entwurf');assert(await publication.isEnabled());
    const weekLock=page.locator('#team-week-lock-toggle'),shiftLockBefore=await page.evaluate(id=>getShift(id).lock,ownShift);
    assert.equal(await weekLock.getAttribute('aria-pressed'),'false');
    await weekLock.click();await page.waitForFunction(()=>document.querySelector('#team-week-lock-toggle').getAttribute('aria-pressed')==='true'&&!document.body.classList.contains('team-saving'));
    assert.equal(await publication.textContent(),'Entwurf');
    assert(await page.locator(`[data-shift="${ownShift}"]`).evaluate(el=>el.classList.contains('team-readonly')));
    assert.equal(await page.evaluate(id=>getShift(id).lock,ownShift),shiftLockBefore);
    await page.screenshot({path:'.flow-local/footer-week-lock.png',fullPage:true});
    const lockBefore=await page.evaluate(()=>flowTeam.bootstrap.periods.find(p=>p.week===dateKey(week))?.timesLocked||false);
    await publication.click();await page.waitForFunction(()=>document.querySelector('#team-week-state').textContent==='Veröffentlicht'&&!document.body.classList.contains('team-saving'));
    assert.equal(await publication.getAttribute('aria-pressed'),'true');
    assert.equal(await page.evaluate(()=>flowTeam.bootstrap.periods.find(p=>p.week===dateKey(week))?.timesLocked||false),lockBefore);
    await publication.click();await page.waitForFunction(()=>document.querySelector('#team-week-state').textContent==='Entwurf'&&!document.body.classList.contains('team-saving'));
    await weekLock.click();await page.waitForFunction(()=>document.querySelector('#team-week-lock-toggle').getAttribute('aria-pressed')==='false'&&!document.body.classList.contains('team-saving'));
    assert.equal(await publication.textContent(),'Entwurf');
    assert.equal(await page.evaluate(id=>getShift(id).lock,ownShift),shiftLockBefore);
    const lockBounds=await weekLock.boundingBox(),publicationBounds=await publication.boundingBox();
    assert(lockBounds.x+lockBounds.width<=publicationBounds.x,'Weekly lock stays left of publication');
    await page.locator('.day-head').first().click();
    await page.waitForFunction(()=>!document.querySelector('#timeline').getAnimations().length);
    let releaseSave;
    const saveGate=new Promise(resolve=>releaseSave=resolve);
    const delaySave=async route=>{const response=await route.fetch();await saveGate;await route.fulfill({response});};
    await page.route('**/api/plan/commands',delaySave);
    try{
      const shift=page.locator(`[data-shift="${ownShift}"]`),rect=await shift.boundingBox();
      const start=await page.evaluate(id=>getShift(id).start,ownShift);
      await page.mouse.move(rect.x+rect.width/2,rect.y+22);await page.mouse.down();
      await page.mouse.move(rect.x+rect.width/2+50,rect.y+22,{steps:8});await page.mouse.up();
      await page.waitForFunction(()=>document.body.classList.contains('team-saving'));
      assert.equal(await page.locator('#team-status').getAttribute('data-tooltip'),'Wird gespeichert …');
      assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).opacity),'1','Saving must not fade the canvas');
      assert.notEqual(await page.evaluate(id=>getShift(id).start,ownShift),start);
      const node=await shift.elementHandle();
      releaseSave();await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
      assert.equal(await page.locator('#team-status').getAttribute('data-tooltip'),'Gespeichert');
      assert(await node.evaluate(el=>el.isConnected),'Save acknowledgement must preserve the rendered shift');
    }finally{releaseSave();await page.unroute('**/api/plan/commands',delaySave);}
    const lockButton=()=>page.locator(`[data-shift="${ownShift}"] .team-shift-lock`),lockMenu=page.locator('#team-shift-lock-menu');
    await lockButton().click();assert.equal(await lockMenu.locator('[aria-checked=true]').count(),1);assert.equal(await lockMenu.locator('[data-lock=open]').getAttribute('aria-checked'),'true');
    assert(!await page.locator('#modal').isVisible());assert.equal(await lockMenu.locator('select').count(),0);
    const anchorRect=await lockButton().boundingBox(),menuRect=await lockMenu.boundingBox();assert(Math.abs(menuRect.y-anchorRect.y-anchorRect.height-6)<1,'Menu sits directly below the lock icon');
    await page.screenshot({path:'.flow-local/shift-lock-menu.png',fullPage:true});
    await page.keyboard.press('Escape');assert.equal(await lockMenu.count(),0);assert(await lockButton().evaluate(el=>el===document.activeElement));
    await lockButton().click();await lockButton().click();assert.equal(await lockMenu.count(),0,'Clicking the icon again closes the menu');
    await lockButton().click();await page.locator('.footer-label').click();assert.equal(await lockMenu.count(),0);
    await lockButton().click();await lockMenu.locator('[data-lock=times]').click();
    await page.waitForFunction(id=>data.shifts.find(s=>s.id===id)?.lock==='times'&&!document.body.classList.contains('team-saving'),ownShift);
    await lockButton().click();assert.equal(await lockMenu.locator('[aria-checked=true]').count(),1);assert.equal(await lockMenu.locator('[data-lock=times]').getAttribute('aria-checked'),'true');
    await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.dataset.lock),'all');await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>document.activeElement.dataset.lock),'open');await page.keyboard.press('Escape');
    await page.locator(`[data-shift="${ownShift}"] .shift-edit`).click();await page.locator('[data-type=flex]').click();await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));await page.locator('#task-label').fill('Browser-Aufgabe');await page.locator('#task-label').press('Tab');
    await page.waitForFunction(()=>data.shifts.some(s=>s.segments.some(t=>t.label==='Browser-Aufgabe'))&&!document.body.classList.contains('team-saving'));
    await page.locator('#toolkit-form .primary-button').click();await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
    await page.locator(`[data-shift="${ownShift}"] .segment`).dblclick();
    assert.equal(await page.locator('#task-label').inputValue(),'Browser-Aufgabe');
    for(const size of [{width:1000,height:520},{width:1280,height:720}]){
      await page.setViewportSize(size);
      await page.waitForFunction(()=>{const r=document.querySelector('#detail').getBoundingClientRect();return r.left>=11&&r.top>=11&&r.right<=innerWidth-11&&r.bottom<=innerHeight-11;});
      await page.locator('#detail').evaluate(el=>el.scrollTop=el.scrollHeight);
      assert(await page.locator('#toolkit-form .primary-button').isVisible());
      await page.locator('#detail').evaluate(el=>el.scrollTop=0);
    }
    const oldColor=await page.locator('#task-color').inputValue();
    await page.locator('.random-color').click();
    await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
    assert.notEqual(await page.locator('#task-color').inputValue(),oldColor);
    assert(await page.locator('#detail').isVisible());
    // A native color picker emits intermediate input values before its final change.
    const beforePicker=await page.locator('#task-color').inputValue();
    let pickerSaves=0;
    const countPickerSave=request=>{if(new URL(request.url()).pathname==='/api/plan/commands')pickerSaves++;};
    page.on('request',countPickerSave);
    for(const value of ['#112233','#4488aa','#cc7744']){
      await page.locator('#task-color').evaluate((input,value)=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));},value);
      assert.equal(await page.evaluate(id=>getShift(id).segments[0].color,ownShift),beforePicker);
    }
    assert.equal(pickerSaves,0,'Intermediate native picker values must not start saves');
    assert.equal(await page.locator('label[for=task-color]').evaluate(label=>label.control.id),'task-color');
    await page.locator('#task-color').dispatchEvent('change');
    await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
    assert.equal(pickerSaves,1);page.off('request',countPickerSave);
    assert.equal(await page.locator('#task-color').inputValue(),'#cc7744');
    assert.equal(await page.evaluate(id=>getShift(id).segments[0].color,ownShift),'#cc7744');
    assert.equal(await page.evaluate(async id=>(await (await fetch('/api/bootstrap')).json()).plan.shifts.find(s=>s.id===id).segments[0].color,ownShift),'#cc7744');
    await page.locator('[data-color="#85b9e2"]').click();await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
    assert.equal(await page.locator('#task-color').inputValue(),'#85b9e2');
    assert.equal(await page.evaluate(id=>getShift(id).segments[0].color,ownShift),'#85b9e2');
    let finishColor;
    const colorGate=new Promise(resolve=>finishColor=resolve);
    const delayColor=async route=>{const response=await route.fetch();await colorGate;await route.fulfill({response});};
    await page.route('**/api/plan/commands',delayColor);
    try{
      await page.locator('.random-color').click();await page.waitForFunction(()=>document.body.classList.contains('team-saving'));
      const dice=await page.locator('.random-color').boundingBox();
      await page.mouse.click(dice.x+dice.width/2,dice.y+dice.height/2);
      assert(await page.locator('#detail').isVisible(),'Clicks during a color save must not dismiss the editor');
      finishColor();await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
      assert(await page.locator('#detail').isVisible());
    }finally{finishColor();await page.unroute('**/api/plan/commands',delayColor);}
    const draftEnd=await page.locator('#tool-end').inputValue();
    await page.locator('#tool-end').fill('19:15');
    for(const locked of [true,false]){
      await page.locator('#team-pin-assignment').setChecked(locked);await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
      assert(await page.locator('#detail').isVisible(),'Changing task commitment keeps its editor open');
      assert.equal(await page.locator('#tool-end').inputValue(),'19:15','Unsubmitted time edits survive lock changes');
      assert.equal(await page.locator('#tool-end').isDisabled(),locked);
      assert.equal(await page.locator('#team-pin-assignment').isChecked(),locked);
    }
    await page.locator('#tool-end').fill(draftEnd);
    const changedPlan=async route=>{const response=await route.fetch(),next=await response.json();next.revision++;await route.fulfill({response,json:next});};
    await page.route('**/api/bootstrap',changedPlan);
    await page.locator('#team-plan-update').waitFor();
    assert(!await page.locator('#team-error-banner').isVisible());
    for(const theme of ['dark','light','catppuccin']){
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
      const notice=await page.locator('#team-plan-update').boundingBox(),lock=await weekLock.boundingBox();assert(notice.x+notice.width<=lock.x);
      await page.screenshot({path:`.flow-local/team-update-${theme}.png`,fullPage:true});
    }
    await page.evaluate(()=>applyTheme());await page.unroute('**/api/bootstrap',changedPlan);
    await page.locator('#team-plan-reload').click();await page.waitForFunction(()=>document.querySelector('#team-plan-update').hidden);
    await page.locator(`[data-shift="${ownShift}"] .segment`).dblclick();
    const startText=await page.locator('#tool-start').inputValue(),parts=startText.split(':').map(Number),endMinutes=parts[0]*60+parts[1]+15;
    await page.locator('#tool-end').fill(String(Math.floor(endMinutes/60)).padStart(2,'0')+':'+String(endMinutes%60).padStart(2,'0'));
    await page.locator('#toolkit-form .primary-button').click();
    await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));
    await page.waitForFunction(()=>[...document.querySelectorAll('.activity-outside:not([hidden])')].some(el=>el.textContent.includes('Browser-Aufgabe')));
    await page.screenshot({path:'.flow-local/task-outside-label.png',fullPage:true});
    await page.locator(`[data-shift="${ownShift}"] .shift-edit`).click();
    await page.waitForFunction(id=>!document.querySelector(`[data-shift="${id}"]`).classList.contains('editing'),ownShift);
    await page.locator(`[data-shift="${ownShift}"]`).evaluate(async el=>{await Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));});
    const taskRect=await page.locator(`[data-shift="${ownShift}"] .segment`).boundingBox();
    await page.mouse.click(taskRect.x+taskRect.width/2,taskRect.y+taskRect.height/2,{button:'right'});
    assert.equal(await page.locator('#task-label').inputValue(),'Browser-Aufgabe');

    await page.getByRole('button',{name:'Aufgabe löschen',exact:true}).click();
    await page.waitForFunction(id=>getShift(id)?.segments.length===0&&!document.body.classList.contains('team-saving'),ownShift);
    assert(await page.locator(`[data-shift="${ownShift}"]`).isVisible(),'Deleting a task must retain its shift');
    await page.locator('#toast button').click();
    await page.waitForFunction(id=>getShift(id)?.segments.some(t=>t.label==='Browser-Aufgabe')&&!document.body.classList.contains('team-saving'),ownShift);
    assert(await page.locator(`[data-shift="${ownShift}"] .team-lock-label`).isVisible());
    await checkLockIndicator(page,ownShift);
    await page.locator('#team-user-toggle').click();await page.locator('#team-history').click();await page.locator('.team-audit-entry').first().waitFor();
    await page.screenshot({path:'.flow-local/audit-compact.png',fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert(await page.locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth),'History must fit a narrow viewport');
    await page.screenshot({path:'.flow-local/audit-compact-mobile.png',fullPage:true});
    await page.setViewportSize({width:1280,height:720});await page.locator('#modal-close').click();
    await page.locator('#more').click();await page.locator('[data-action=image]').click();const pngDownload=page.waitForEvent('download');await page.locator('#start-export').click();const png=await pngDownload;assert(png.suggestedFilename().endsWith('.png'));await page.locator('#export-form').waitFor({state:'hidden'});
    const weekBeforeReload=await page.evaluate(()=>dateKey(week));
    await page.reload();await page.locator('#team-user-toggle').waitFor();
    assert.equal(await page.evaluate(()=>dateKey(week)),weekBeforeReload,'Reload keeps the selected week');
    await page.locator('#team-user-toggle').click();await page.locator('#team-management').click();await page.getByRole('button',{name:'Rechte & Konto'}).first().waitFor();
    const fixedDefault=page.locator('#team-default-lock-form input[name=fixed]');
    await fixedDefault.check();await page.locator('#team-default-lock-form button').click();
    await page.waitForFunction(()=>flowTeam.bootstrap.plan.settings.defaultShiftLock==='times'&&!document.body.classList.contains('team-saving'));
    await fixedDefault.uncheck();await page.locator('#team-default-lock-form button').click();
    await page.waitForFunction(()=>flowTeam.bootstrap.plan.settings.defaultShiftLock==='open'&&!document.body.classList.contains('team-saving'));
    await page.getByRole('button',{name:'Rechte & Konto'}).first().click();
    const choice=page.locator('input[name=viewDrafts]');assert((await choice.boundingBox()).width<=20);await page.screenshot({path:'.flow-local/rights-layout.png',fullPage:true});
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:640});
      const header=page.locator('#modal .modal-top'),save=page.locator('#team-member-form [type=submit]');
      if(width===390){
        const row=page.locator('[data-rights-person]:visible').nth(1);
        await row.scrollIntoViewIfNeeded();
        assert(await row.getByText('Aufgaben',{exact:true}).isVisible());
        await page.screenshot({path:'.flow-local/rights-mobile.png'});
      }
      const before=await header.boundingBox(),beforeSave=await save.boundingBox();
      const bounds=await page.locator('#team-member-form .team-dialog-body').evaluate(el=>{
        el.scrollTop=el.scrollHeight;
        return {offset:el.scrollTop,overflow:el.scrollWidth-el.clientWidth};
      });
      assert(bounds.offset>0);assert.equal(bounds.overflow,0);
      assert.deepEqual(await header.boundingBox(),before);assert.deepEqual(await save.boundingBox(),beforeSave);
      await page.screenshot({path:'.flow-local/rights-scrolled-'+width+'.png'});
    }
    await page.setViewportSize({width:1280,height:720});
    await page.goBack();await page.locator('#team-invite').waitFor();
    await page.locator('#team-invite').click();await page.locator('#team-invite-back').click();
    await page.goBack();await page.locator('#modal').waitFor({state:'hidden'});
    await page.locator('#settings-button').click();await page.locator('#settings-tab-people').click();
    await page.locator('[data-edit-person]').first().click();
    const name=page.locator('#person-form [name=name]');await name.fill('Ungespeichert');
    await page.locator('#delete-person').click();await page.goBack();
    assert.equal(await name.inputValue(),'Ungespeichert');
    await page.goBack();await page.locator('#settings-editor').waitFor({state:'hidden'});
    assert(await page.locator('#settings-panel-people').isVisible());
    await page.goBack();await page.locator('#modal').waitFor({state:'hidden'});
    await page.locator('#team-user-toggle').click();await page.locator('#team-account').click();
    assert.equal(await page.locator('#modal input[type=password]').count(),0);
    await page.screenshot({path:'.flow-local/account-overview.png',fullPage:true});
    await page.locator('#team-revoke-own').click();
    await page.locator('#account-back').click();
    await page.locator('#account-twofactor').click();
    await page.locator('#team-twofactor-form').waitFor();
    await page.goBack();
    await page.locator('#account-password').click();
    const lastPassword=await page.locator('#team-password-form input[name=repeat]').boundingBox(),savePassword=await page.locator('#team-password-form button[type=submit]').boundingBox();assert(savePassword.y-lastPassword.y-lastPassword.height>=16);await page.screenshot({path:'.flow-local/account-layout.png',fullPage:true});
    const passwordForm=page.locator('#team-password-form');
    await passwordForm.locator('[name=currentPassword]').fill('Testwert1234');
    await passwordForm.locator('[name=newPassword]').fill('Testwert5678');
    await passwordForm.locator('[name=repeat]').fill('Testwert9876');
    await passwordForm.locator('[type=submit]').click();
    assert.match(await page.locator('#team-dialog-error').textContent(),/stimmen nicht überein/);
    await page.goBack();
    await page.locator('#account-password').click();
    assert.equal(await passwordForm.locator('[name=currentPassword]').inputValue(),'');
    await page.locator('#modal-close').click();
    await page.locator('#team-user-toggle').click();await page.locator('#team-management').click();
    await page.locator('#team-invite').click();await page.locator('#team-invitation-form input[name=name]').fill('Browser User');await page.locator('#team-invitation-form input[name=email]').fill('browser@example.org');await page.getByRole('button',{name:'Einladung erstellen'}).click();
    await page.locator('#new-invitation-link').waitFor();const link=await page.locator('#new-invitation-link').inputValue();
    await page.locator('#invitation-done').click();
    await page.locator('#modal').getByText('browser@example.org',{exact:true}).waitFor();
    const invitedContext=await browser.newContext(),invited=await invitedContext.newPage();invited.on('pageerror',error=>errors.push(error.message));await invited.goto(link);await invited.getByLabel('Dein Passwort',{exact:true}).fill('Browser-Passwort-2026!');await invited.getByLabel('Passwort wiederholen').fill('Browser-Passwort-2026!');await invited.getByRole('button',{name:'Einladung annehmen'}).click();await invited.locator('#team-user-toggle').waitFor();await invited.locator('#team-user-toggle').click();assert(!await invited.locator('#team-management').isVisible());
    assert(await invited.locator('#team-week-lock-toggle').isDisabled());
    await invited.locator('#team-account').click();await invited.locator('#team-logout').click();await invited.getByRole('button',{name:'Anmelden',exact:true}).waitFor();
    assert.deepEqual(errors,[],'Browserfehler: '+errors.join('; '));
    await page.locator('#modal-close').click();await page.locator('#team-user-toggle').click();await page.screenshot({path:'.flow-local/team-preview.png',fullPage:true});
    await page.setViewportSize({width:390,height:844});assert(await page.locator('#team-user-toggle').isVisible());assert(await page.locator('#team-account').isVisible());
    await page.setViewportSize({width:1280,height:720});await page.locator('#team-user-toggle').click();
    const exportedPlan=await page.evaluate(()=>JSON.stringify(planTransfer()));await page.locator('#more').click();await page.locator('[data-action=import]').click();await page.locator('#team-import-form input[type=file]').setInputFiles({name:'Flow-Testplan.json',mimeType:'application/json',buffer:Buffer.from(exportedPlan)});await page.waitForFunction(()=>document.querySelector('#team-import-preview')?.textContent.includes('Mitarbeitende'));await page.locator('#team-import-form input[name=confirmed]').check();await page.locator('#team-import-form [type=submit]').click();await page.locator('#team-import-form').waitFor({state:'hidden'});
    const marcContext=await browser.newContext(),marcPage=await marcContext.newPage();marcPage.on('pageerror',error=>errors.push(error.message));await marcPage.goto(url);await marcPage.getByLabel('E-Mail',{exact:true}).fill('marc@example.org');await marcPage.getByLabel('Passwort',{exact:true}).fill(password);await marcPage.getByRole('button',{name:'Anmelden',exact:true}).click();await marcPage.locator('#team-user-toggle').waitFor();await marcPage.waitForFunction(()=>!document.body.classList.contains('team-saving'));
    await marcPage.locator('#week-number').click();await marcPage.locator('#next').click();await marcPage.locator('#copy-badge').click();await marcPage.locator('.day-cell').first().click({position:{x:30,y:120}});await marcPage.waitForFunction(()=>data.shifts.filter(s=>s.date>=dateKey(week)&&s.date<=dateKey(addDays(week,6))).some(s=>s.person==='marc-test')&&!document.body.classList.contains('team-saving'));
    const copied=await marcPage.evaluate(()=>data.shifts.filter(s=>s.date>=dateKey(week)&&s.date<=dateKey(addDays(week,6))));assert(copied.some(s=>s.person==='bufdi-test'));assert(!copied.some(s=>s.person==='lee-test'));assert(copied.filter(s=>s.person==='marc-test'||s.person==='bufdi-test').every(s=>s.lock==='open'));
    assert.deepEqual(errors,[]);
    // Personal employee selection is persistent, keyboard accessible and fits mobile.
    await page.reload();await page.locator('#team-user-toggle').waitFor();
    const beforeFilter=await page.evaluate(()=>JSON.stringify(data));
    await page.locator('#people-filter-button').click();await page.locator('#people-filter-none').click();
    await page.locator('#people-filter input[value="marc-test"]').check();
    assert(await page.locator('.token').count()===1);assert.equal(await page.locator('.token').getAttribute('data-person'),'marc-test');
    assert.equal(await page.evaluate(()=>JSON.stringify(data)),beforeFilter);
    for(const width of [1366,390]){
      await page.setViewportSize({width,height:844});await page.screenshot({path:'.flow-local/people-filter-'+width+'.png',fullPage:true});
      const nav=await page.locator('.week-nav').boundingBox(),actions=await page.locator('.header-actions').boundingBox();if(width===390)assert(nav.y>=actions.y+actions.height,'Mobile navigation must not overlap the filter or Today');
      const rect=await page.locator('#people-filter').boundingBox();assert(rect.x>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=844);
    }
    await page.keyboard.press('Escape');assert(await page.locator('#people-filter').isHidden());assert(await page.locator('#people-filter-button').evaluate(el=>el===document.activeElement));
    await page.reload();await page.locator('#team-user-toggle').waitFor();assert.equal(await page.locator('.token').count(),1);
    await page.locator('#people-filter-button').click();await page.locator('#people-filter-all').click();await page.keyboard.press('Escape');await page.setViewportSize({width:1280,height:720});
    // Both destructive dialogs require an explicit confirmation.
    await page.locator('#settings-button').click();await page.locator('#settings-tab-people').click();await page.locator('#new-person').click();await page.locator('#person-form input[name=name]').fill('Löschtest');await page.locator('#person-form .primary-button').click();
    await page.waitForFunction(()=>!document.body.classList.contains('team-saving'));await page.locator('[data-edit-person]').filter({hasText:'Löschtest'}).click();await page.locator('#delete-person').click();
    await page.screenshot({path:'.flow-local/delete-person.png',fullPage:true});await page.locator('#cancel-delete-person').click();await page.locator('#delete-person').click();await page.locator('#confirm-delete-person').click();
    await page.waitForFunction(()=>!data.people.some(p=>p.name==='Löschtest')&&!document.body.classList.contains('team-saving'));await page.locator('#modal-close').click();
    await page.locator('#team-user-toggle').click();await page.locator('#team-management').click();await page.locator('tr').filter({hasText:'browser@example.org'}).getByRole('button',{name:'Rechte & Konto'}).click();await page.locator('#member-delete').click();
    await page.screenshot({path:'.flow-local/delete-account.png',fullPage:true});await page.goBack();await page.locator('#member-delete').click();await page.locator('#cancel-member-delete').click();await page.locator('#member-delete').click();await page.locator('#confirm-member-delete').click();
    await page.locator('#team-invite').waitFor();assert.equal(await page.evaluate(async()=>(await (await fetch('/api/team')).json()).members.some(m=>m.email==='browser@example.org')),false);
    await page.locator('[data-edit-member]').first().click();
    await page.locator('#modal-close').click();
    await page.waitForFunction(()=>!history.state?.flowDialogDepth);
    await page.goBack();
    assert.equal(page.url(),url+'/api/status','Closing nested dialogs leaves no extra Back steps');
    assert.deepEqual(errors,[]);
    console.log('PASS: Browser-Anmeldung, Schichterstellung, Zeitsperre mit freier Aufgabenplanung, Speicherung/Neuladen, Einladung, Mitarbeiterzugang, Abmeldung und schmale Ansicht.');
  }catch(error){console.error(error);if(activePage){console.error('Browserdiagnose:',JSON.stringify({errors:observedErrors,state:await activePage.evaluate(()=>({banner:document.querySelector('#team-error-banner')?.textContent,status:document.querySelector('#team-status')?.textContent,saving:document.body.className,shifts:typeof data==='undefined'?[]:data.shifts.map(s=>({id:s.id,lock:s.lock}))})).catch(()=>({}))}));await activePage.screenshot({path:'.flow-local/browser-failure.png',fullPage:true}).catch(()=>{});}throw error;}finally{await browser.close();}
}

async function checkLockIndicator(page,id){
  const original=await page.evaluate(id=>({shift:structuredClone(getShift(id)),editing,theme:data.settings.theme}),id);
  try{
    for(const theme of ['dark','light','catppuccin'])for(const expanded of [false,true])for(const offset of [null,0,0.25,4]){
      await page.evaluate(({id,theme,expanded,offset,original})=>{
        const s=getShift(id);s.lock='times';s.segments=offset===null?[]:[{...original.shift.segments[0],offset,duration:s.length-offset}];
        data.settings.theme=theme;applyTheme();editing=expanded?id:null;renderTimeline();
      },{id,theme,expanded,offset,original});
      const shift=page.locator(`[data-shift="${id}"]`),badge=shift.locator('.team-lock-label');
      // A compact week column must retain the indicator inside its own shift.
      await shift.evaluate(el=>el.style.width='125px');
      const bounds=await shift.boundingBox(),lock=await badge.boundingBox(),name=await shift.locator('.shift-meta').boundingBox();
      assert(lock.x>=bounds.x&&lock.y>=name.y+name.height&&lock.x+lock.width<=bounds.x+bounds.width&&lock.y+lock.height<=bounds.y+bounds.height,'Lock stays inside the shift below its name');
      if(offset!==null&&!expanded){const caption=await shift.locator('.task-caption').boundingBox();assert(caption.x>=lock.x+lock.width+4,'Task captions leave space for the lock');}
      assert.equal(await badge.getAttribute('aria-label'),'Zeiten fixiert');assert.equal((await badge.textContent()).trim(),'');
      const badgeStyle=await badge.evaluate(el=>({color:getComputedStyle(el).color,muted:getComputedStyle(el).getPropertyValue('--muted').trim(),background:getComputedStyle(el).backgroundColor}));
      assert.notEqual(badgeStyle.background,'rgb(255, 240, 241)','Lock uses theme colors instead of a bright warning badge');
      await badge.hover();await page.waitForFunction(()=>!document.querySelector('#flow-tooltip').hidden&&document.querySelector('#flow-tooltip').textContent==='Zeiten fixiert');
      if(theme==='dark'&&!expanded&&offset===0)await page.screenshot({path:'.flow-local/shift-lock-indicator.png',fullPage:true});
    }
    await page.evaluate(id=>{getShift(id).lock='all';renderTimeline();},id);
    assert.equal(await page.locator(`[data-shift="${id}"] .team-lock-label`).getAttribute('aria-label'),'Vollständig fixiert');
    await page.evaluate(id=>{getShift(id).lock='open';renderTimeline();},id);
    assert.equal(await page.locator(`[data-shift="${id}"] .team-lock-label`).count(),0);
  }finally{
    await page.evaluate(({id,original})=>{Object.assign(getShift(id),original.shift);editing=original.editing;data.settings.theme=original.theme;applyTheme();renderTimeline();},{id,original});
  }
}
