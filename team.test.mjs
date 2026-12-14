import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID,createHmac} from 'node:crypto';
import {createPool,migrate} from './server/database.mjs';
import {createAuth,migrateAuth,authOptions} from './server/auth.mjs';
import {createMail} from './server/mail.mjs';
import {createApp} from './server/app.mjs';
import {emptyPlan,entitySchemas,mondayKey} from './server/model.mjs';
import {defaultPermissions} from './server/policy.mjs';
import {runBrowserTests} from './team.browser.mjs';
import {testBackup} from './scripts/test-backup.mjs';
import packageInfo from './package.json' with {type:'json'};

if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL für die Testdatenbank-Verbindung fehlt.');
const control=createPool(process.env.DATABASE_URL),databaseName='flow_test_'+randomUUID().replaceAll('-','');
await control.query('CREATE DATABASE "'+databaseName+'"');
const url=new URL(process.env.DATABASE_URL);url.pathname='/'+databaseName;
const pool=createPool(url.href),server=http.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const config={url:'http://127.0.0.1:'+server.address().port,port:server.address().port,host:'127.0.0.1',proxy:0,production:false,authSecret:'test-auth-secret-'+randomUUID()+randomUUID(),setupToken:'test-setup-'+randomUUID(),localMail:true,smtpHost:'',smtpPort:587,mailFrom:'Flow <flow@localhost>'};
const mail=createMail(pool,config);let auth;
let checks=0;
function client(){const cookies=new Map();return {async call(route,body,method=body?'POST':'GET',expected=200){const response=await fetch(config.url+route,{method,headers:{Origin:config.url,...(body?{'Content-Type':'application/json'}:{}),Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')},body:body?JSON.stringify(body):undefined,redirect:'manual'});for(const cookie of response.headers.getSetCookie()){const pair=cookie.split(';')[0],index=pair.indexOf('=');cookies.set(pair.slice(0,index),pair.slice(index+1));}const value=response.headers.get('content-type')?.includes('application/json')?await response.json():await response.text();if(Array.isArray(expected)){assert(expected.includes(response.status),route+': '+JSON.stringify(value));value.testStatus=response.status;}else assert.equal(response.status,expected,route+': '+JSON.stringify(value));checks++;return value;},cookies};}
const admin=client(),marcClient=client(),password='Test-Passwort-2026!';
let snapshot;
async function update(c,changes,expected=200){const s=await c.call('/api/bootstrap');const result=await c.call('/api/plan/commands',{expectedRevision:s.revision,changes},'POST',expected);if(expected===200)snapshot=result;return result;}
const change=(collection,before,after)=>({collection,id:(after||before).id,before,after});
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),week=mondayKey(day);
const dayAt=offset=>{const d=new Date(week+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);};
const person=(id,name)=>entitySchemas.people.parse({id,name,color:'#8cbea7'});
const shift=(id,person,date=dayAt(0))=>entitySchemas.shifts.parse({id,person,date,start:10,length:8,y:32,segments:[]});
try{
  await migrateAuth(authOptions(pool,config,mail));await migrate(pool);auth=createAuth(pool,config,mail);server.on('request',createApp({pool,auth,mail,config}));
  for(const entry of ['/','/index.html','/team.html']){
    const response=await fetch(config.url+entry),html=await response.text();
    assert.equal(response.headers.get('cache-control'),'no-store');
    const assets=[...html.matchAll(/(?:src|href)="([^"]+\.(?:css|js)[^"]*)"/g)].map(match=>new URL(match[1],config.url));
    assert(assets.length>=6);for(const asset of assets)assert.equal(asset.searchParams.get('v'),packageInfo.version);
  }
  for(const asset of ['/team-client.js','/team.css','/team-entry.js?v='+packageInfo.version]){
    const response=await fetch(config.url+asset);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-cache');
  }
  await admin.call('/api/status');await admin.call('/api/bootstrap',undefined,'GET',401);
  await admin.call('/api/auth/sign-up/email',{email:'outsider@example.org',name:'No',password},'POST',404);
  await admin.call('/api/setup',{token:'wrong',organization:'Testteam',name:'Admin Test',email:'admin@example.org',password},'POST',403);
  await admin.call('/api/setup',{token:config.setupToken,organization:'Testteam',name:'Admin Test',email:'admin@example.org',password},'POST',201);
  await admin.call('/api/setup',{token:config.setupToken,organization:'Other',name:'Other',email:'other@example.org',password},'POST',409);
  await admin.call('/api/auth/sign-in/email',{email:'admin@example.org',password});snapshot=await admin.call('/api/bootstrap');
  assert.equal(snapshot.version,packageInfo.version,'The displayed version must identify the running release');
  const adminMember=snapshot.member;
  await admin.call('/api/team/'+adminMember.userId,{personId:adminMember.personId,role:'member',active:true,permissions:defaultPermissions()},'PATCH',409);
  const marc=person('marc-test','Marc'),bufdi=person('bufdi-test','Bufdi'),lee=person('lee-test','Lee');
  await update(admin,[change('people',null,marc),change('people',null,bufdi),change('people',null,lee)]);
  const inv=await admin.call('/api/invitations',{email:'marc@example.org',name:'Marc',personId:marc.id,role:'member',permissions:defaultPermissions()},'POST',201),token=new URL(inv.url).hash.slice('#invite='.length);
  await marcClient.call('/api/invitations/inspect',{token});await marcClient.call('/api/invitations/accept',{token,password},'POST',201);await marcClient.call('/api/invitations/accept',{token,password},'POST',410);
  await marcClient.call('/api/auth/sign-in/email',{email:'marc@example.org',password});let marcSnapshot=await marcClient.call('/api/bootstrap');
  await marcClient.call('/api/team',undefined,'GET',403);
  {
  // Private to-dos, including scheduled blocks on claimed work, are owner-only even for admins.
  const todos='/api/todos',marcId=marcSnapshot.member.userId,adminId=(await admin.call(todos)).userId;
  const taskCommand=(c,action,t,extra={},expected=200)=>c.call(todos,{
    as:c===admin?adminId:marcId,action,...(t?{id:t.id,version:t.version}:{}),...extra
  },'POST',expected);
  await client().call(todos,undefined,'GET',401);
  const own=(await taskCommand(marcClient,'create',null,{name:'Privat',shared:false,due:day})).items[0];
  assert.deepEqual((await admin.call(todos)).items,[]);
  await taskCommand(admin,'claim',own,{},404);
  await taskCommand(admin,'edit',own,{name:'Nein',due:''},404);
  const shared=(await taskCommand(admin,'create',null,{name:'Konzeption',shared:true,due:dayAt(4)})).items[0];
  await taskCommand(marcClient,'claim',shared,{as:adminId},403);
  const race=await Promise.all([admin,marcClient].map(c=>taskCommand(c,'claim',shared,{},[200,409])));
  assert.deepEqual(race.map(r=>r.testStatus).sort(),[200,409]);
  if(race[0].testStatus===200){
    const free=await taskCommand(admin,'release',race[0].items[0]);
    await taskCommand(marcClient,'claim',free.items[0]);
  }
  const claimed=(await marcClient.call(todos)).items[0];
  const blocks=[{id:randomUUID(),date:dayAt(0),start:600,len:60},{id:randomUUID(),date:dayAt(2),start:null,len:30}];
  await taskCommand(admin,'plan',claimed,{blocks},403);
  await taskCommand(admin,'delete',claimed,{},403);
  await taskCommand(marcClient,'plan',claimed,{blocks:[...blocks,...blocks]},400);
  const scheduled=(await taskCommand(marcClient,'plan',claimed,{blocks})).items[0];
  assert.deepEqual(scheduled.blocks,blocks);assert.equal(scheduled.done,false);
  const visible=(await admin.call(todos)).items[0];
  assert.equal(visible.owner,marc.id);assert.equal(visible.mine,false);assert.deepEqual(visible.blocks,[]);
  await taskCommand(marcClient,'finish',claimed,{done:true},409);
  const finished=(await taskCommand(marcClient,'finish',scheduled,{done:true})).items[0];
  assert.equal((await admin.call(todos)).items[0].done,true);
  const reopened=(await taskCommand(marcClient,'finish',finished,{done:false})).items[0];
  const unclaimed=(await taskCommand(marcClient,'release',reopened)).items[0];
  assert.equal(unclaimed.owner,null);assert.deepEqual(unclaimed.blocks,[]);
  await taskCommand(admin,'delete',unclaimed);
  assert.equal((await marcClient.call('/api/bootstrap')).revision,marcSnapshot.revision);
  }
  const revoked=await admin.call('/api/invitations',{email:'lee@example.org',name:'Lee',personId:lee.id,role:'member',permissions:defaultPermissions()},'POST',201);await admin.call('/api/invitations/'+revoked.id,{},'DELETE');await marcClient.call('/api/invitations/inspect',{token:new URL(revoked.url).hash.slice('#invite='.length)},'POST',410);
  const marcShift=shift('marc-shift',marc.id),bufdiShift=shift('bufdi-shift',bufdi.id);
  await update(marcClient,[change('shifts',null,marcShift)]);await update(marcClient,[change('shifts',null,bufdiShift)],403);
  const rights=defaultPermissions();rights.delegates=[{personId:bufdi.id,create:true,update:true,delete:true,tasks:true,until:dayAt(20)}];
  await admin.call('/api/team/'+marcSnapshot.member.userId,{personId:marc.id,role:'member',active:true,permissions:rights},'PATCH');
  await update(marcClient,[change('shifts',null,bufdiShift)]);
  const activity=entitySchemas.activities.parse({id:'marc-activity',date:marcShift.date,type:'flex',label:'Eigene Aufgabe',color:'#8cbea7',start:10,end:12,explicit:false});
  let current=(await marcClient.call('/api/bootstrap')).plan.shifts.find(s=>s.id===marcShift.id),assigned={...current,segments:[{id:'marc-assignment',activityId:activity.id,type:'flex',label:activity.label,color:activity.color,offset:0,duration:2,locked:false}]};
  await update(marcClient,[change('activities',null,activity),change('shifts',current,assigned)]);
  await update(marcClient,[change('activities',null,{...activity,id:'global-task',explicit:true,label:'Teamaufgabe'})],403);
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/shifts/'+marcShift.id+'/lock',{expectedRevision:snapshot.revision,lock:'times'},'PUT');
  current=(await marcClient.call('/api/bootstrap')).plan.shifts.find(s=>s.id===marcShift.id);
  await update(marcClient,[change('shifts',current,{...current,start:11})],403);
  await update(marcClient,[change('shifts',current,{...current,segments:current.segments.map(t=>({...t,offset:1}))})]);
  current=(await marcClient.call('/api/bootstrap')).plan.shifts.find(s=>s.id===marcShift.id);
  await update(marcClient,[change('shifts',current,{...current,length:9})],403);
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/shifts/'+marcShift.id+'/assignments/marc-assignment/lock',{expectedRevision:snapshot.revision,locked:true},'PUT');
  current=(await marcClient.call('/api/bootstrap')).plan.shifts.find(s=>s.id===marcShift.id);
  await update(marcClient,[change('shifts',current,{...current,segments:current.segments.map(t=>({...t,offset:2}))})],403);
  await update(admin,[change('shifts',current,{...current,lock:'open'})],403);
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/shifts/'+marcShift.id+'/assignments/marc-assignment/lock',{expectedRevision:snapshot.revision,locked:false},'PUT');
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/shifts/'+marcShift.id+'/lock',{expectedRevision:snapshot.revision,lock:'all'},'PUT');
  current=(await marcClient.call('/api/bootstrap')).plan.shifts.find(s=>s.id===marcShift.id);
  await update(marcClient,[change('shifts',current,{...current,segments:[]})],403);
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/shifts/'+marcShift.id+'/lock',{expectedRevision:snapshot.revision,lock:'open'},'PUT');
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/periods/'+week,{expectedRevision:snapshot.revision,published:true,timesLocked:true},'PUT');
  await update(marcClient,[change('shifts',null,shift('empty-day-shift',marc.id,dayAt(1)))],403);
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/periods/'+week,{expectedRevision:snapshot.revision,published:true,timesLocked:false},'PUT');
  const restricted={...rights,viewScope:'self',viewDrafts:false};await admin.call('/api/team/'+marcSnapshot.member.userId,{personId:marc.id,role:'member',active:true,permissions:restricted},'PATCH');
  const visible=await marcClient.call('/api/bootstrap');assert(visible.plan.people.every(p=>p.id===marc.id));assert(visible.plan.shifts.every(s=>s.person===marc.id));checks+=2;
  await update(marcClient,[change('shifts',null,shift('unpublished-shift',marc.id,dayAt(7)))],403);
  await admin.call('/api/team/'+marcSnapshot.member.userId,{personId:marc.id,role:'member',active:true,permissions:rights},'PATCH');
  const concurrent=await admin.call('/api/bootstrap');const racing=await Promise.all([admin.call('/api/plan/commands',{expectedRevision:concurrent.revision,changes:[change('shifts',null,shift('racing-1',lee.id,dayAt(1)))]},'POST',[200,409]),admin.call('/api/plan/commands',{expectedRevision:concurrent.revision,changes:[change('shifts',null,shift('racing-2',lee.id,dayAt(2)))]},'POST',[200,409])]);assert.deepEqual(racing.map(r=>r.testStatus).sort(),[200,409]);checks++;
  current=(await marcClient.call('/api/bootstrap')).plan.shifts.find(s=>s.id===marcShift.id);
  const ownChange=await update(marcClient,[change('shifts',current,{...current,length:7})]);
  await update(admin,[change('shifts',null,shift('later-independent',lee.id,dayAt(3)))]);
  snapshot=await marcClient.call('/api/bootstrap');
  const undone=await marcClient.call('/api/plan/undo',{auditId:ownChange.auditId,expectedRevision:snapshot.revision});
  const redone=await marcClient.call('/api/plan/undo',{auditId:undone.auditId,expectedRevision:undone.revision});
  assert.deepEqual(redone.plan.shifts, snapshot.plan.shifts);checks++;
  await marcClient.call('/api/plan/undo',{auditId:undone.auditId,expectedRevision:redone.revision},'POST',409);
  await marcClient.call('/api/plan/undo',{auditId:redone.auditId,expectedRevision:redone.revision});
  snapshot=await admin.call('/api/bootstrap');assert(snapshot.plan.shifts.some(s=>s.id==='later-independent'));assert.equal(snapshot.plan.shifts.find(s=>s.id===marcShift.id).length,8);checks+=2;
  const cannotUndo=await update(marcClient,[change('shifts',snapshot.plan.shifts.find(s=>s.id===marcShift.id),{...snapshot.plan.shifts.find(s=>s.id===marcShift.id),length:7})]);
  current=(await admin.call('/api/bootstrap')).plan.shifts.find(s=>s.id===marcShift.id);await update(admin,[change('shifts',current,{...current,length:6})]);snapshot=await marcClient.call('/api/bootstrap');await marcClient.call('/api/plan/undo',{auditId:cannotUndo.auditId,expectedRevision:snapshot.revision},'POST',409);
  await marcClient.call('/api/preferences',{theme:'light',saturday:true},'PUT');snapshot=await admin.call('/api/bootstrap');assert.equal(snapshot.preferences.theme,undefined);checks++;
  const globalBefore=(await admin.call('/api/bootstrap')).plan.activities.find(a=>a.id===activity.id);await update(marcClient,[change('activities',globalBefore,{...globalBefore,label:'Fremde Änderung'})],403);
  // A rejected batch must not persist its otherwise allowed first record.
  await update(marcClient,[change('shifts',null,shift('atomic-allowed',marc.id,dayAt(4))),change('people',lee,{...lee,name:'Unauthorized'})],403);assert(!(await admin.call('/api/bootstrap')).plan.shifts.some(s=>s.id==='atomic-allowed'));checks++;
  const precise={...shift('minute-precision',marc.id,dayAt(21)),start:10+10/60,length:8+20/60};await update(marcClient,[change('shifts',null,precise)]);assert.equal(snapshot.plan.shifts.find(s=>s.id===precise.id).length,precise.length);checks++;
  const originalSettings=(await admin.call('/api/bootstrap')).plan.settings;
  const fixedSettings={...originalSettings,defaultShiftLock:'times'};
  const settingsChange=(before,after)=>({collection:'settings',id:'settings',before,after});
  await update(marcClient,[settingsChange(originalSettings,fixedSettings)],403);
  await update(admin,[settingsChange(originalSettings,fixedSettings)]);
  const defaultShift=shift('default-fixed',marc.id,dayAt(35));
  await update(marcClient,[change('shifts',null,defaultShift)]);
  current=snapshot.plan.shifts.find(s=>s.id===defaultShift.id);assert.equal(current.lock,'times');checks++;
  await update(marcClient,[change('shifts',current,{...current,start:11})],403);
  await update(marcClient,[change('shifts',current,null)],403);
  const defaultActivity={...activity,id:'default-activity',date:defaultShift.date};
  await update(marcClient,[change('activities',null,defaultActivity),change('shifts',current,{...current,segments:[{...assigned.segments[0],id:'default-assignment',activityId:defaultActivity.id}]})]);
  await update(admin,[settingsChange(fixedSettings,originalSettings)]);
  assert.equal(snapshot.plan.shifts.find(s=>s.id===defaultShift.id).lock,'times');checks++;
  await update(marcClient,[change('shifts',null,shift('default-open',marc.id,dayAt(36)))]);
  assert.equal(snapshot.plan.shifts.find(s=>s.id==='default-open').lock,'open');checks++;
  await runBrowserTests({url:config.url,email:'admin@example.org',password});
  const enabled=await admin.call('/api/auth/two-factor/enable',{password});const secret=new URL(enabled.totpURI).searchParams.get('secret');
  let bits=0,value=0;const bytes=[];for(const char of secret.replaceAll('=','')){value=value*32+'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char);bits+=5;while(bits>=8){bits-=8;bytes.push(Math.floor(value/2**bits)&255);}value&=(1<<bits)-1;}
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const digest=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=digest.at(-1)&15;const code=((digest.readUInt32BE(offset)&0x7fffffff)%1000000).toString().padStart(6,'0');
  await admin.call('/api/auth/two-factor/verify-totp',{code,trustDevice:false});assert.equal((await admin.call('/api/bootstrap')).member.twoFactorEnabled,true);checks++;
  const twofactor=client();const login=await twofactor.call('/api/auth/sign-in/email',{email:'admin@example.org',password});assert.equal(login.twoFactorRedirect,true);await twofactor.call('/api/bootstrap',undefined,'GET',401);await twofactor.call('/api/auth/two-factor/verify-backup-code',{code:enabled.backupCodes[0],trustDevice:false});await twofactor.call('/api/bootstrap');
  await twofactor.call('/api/auth/two-factor/disable',{password});
  await marcClient.call('/api/auth/request-password-reset',{email:'marc@example.org',redirectTo:config.url+'/?reset=1'});const outbox=await admin.call('/api/local-mail');const resetMail=outbox.find(m=>m.subject.includes('Passwort'));assert(resetMail);const resetURL=resetMail.text.match(/https?:\/\/\S+/)[0];const resetToken=resetURL.split('/reset-password/')[1].split('?')[0];
  const resetClient=client();await resetClient.call('/api/auth/reset-password',{token:resetToken,newPassword:'Neues-Testpasswort-2026!'});await marcClient.call('/api/bootstrap',undefined,'GET',401);
  const memberNew=client();await memberNew.call('/api/auth/sign-in/email',{email:'marc@example.org',password:'Neues-Testpasswort-2026!'});
  await admin.call('/api/team/'+marcSnapshot.member.userId,{personId:marc.id,role:'member',active:false,permissions:rights},'PATCH');await memberNew.call('/api/bootstrap',undefined,'GET',401);
  // This independent group starts a new login-rate window in the isolated test database.
  await pool.query('DELETE FROM "rateLimit"');
  // Destructive admin operations: access controls, linked profiles, stale revisions and cleanup.
  await admin.call('/api/team/'+adminMember.userId,{},'DELETE',409);
  const disposable=person('delete-profile','Zu löschen'),unaffected=person('keep-profile','Bleibt');
  await update(admin,[change('people',null,disposable),change('people',null,unaffected)]);
  const disposableInvite=await admin.call('/api/invitations',{email:'delete@example.org',name:'Zu löschen',personId:disposable.id,role:'admin',permissions:defaultPermissions()},'POST',201);
  const deleting=client();await deleting.call('/api/invitations/accept',{token:new URL(disposableInvite.url).hash.slice(8),password},'POST',201);
  await deleting.call('/api/auth/sign-in/email',{email:'delete@example.org',password});const deleteMember=(await deleting.call('/api/bootstrap')).member;
  await deleting.call('/api/todos',{action:'create',as:deleteMember.userId,name:'Konto privat',due:'',shared:false});
  const orphan=(await deleting.call('/api/todos',{action:'create',as:deleteMember.userId,name:'Offen nach Löschung',due:'',shared:true})).items[0];
  await deleting.call('/api/todos',{action:'claim',as:deleteMember.userId,id:orphan.id,version:orphan.version});
  await deleting.call('/api/team/'+deleteMember.userId,{},'DELETE',409);
  const delegated={...rights,delegates:[...rights.delegates,{personId:disposable.id,create:true,update:true,delete:true,tasks:true,until:''}]};
  await admin.call('/api/team/'+marcSnapshot.member.userId,{personId:marc.id,role:'member',active:true,permissions:delegated},'PATCH');
  const restrictedClient=client();await restrictedClient.call('/api/auth/sign-in/email',{email:'marc@example.org',password:'Neues-Testpasswort-2026!'});
  await restrictedClient.call('/api/team/'+deleteMember.userId,{},'DELETE',403);
  await restrictedClient.call('/api/people/'+disposable.id,{expectedRevision:0},'DELETE',403);
  const createdInvite=await deleting.call('/api/invitations',{email:'pending-delete@example.org',name:'Offene Einladung',personId:null,role:'member',permissions:delegated},'POST',201);
  const disposableShift=shift('delete-shift',disposable.id),keptShift=shift('keep-shift',unaffected.id);
  const project=entitySchemas.projects.parse({id:'delete-project',name:'Projekt',start:dayAt(0),end:dayAt(6),color:'#8cbea7',phases:[{id:'phase-delete',name:'Phase',start:dayAt(0),end:dayAt(6),people:[disposable.id,unaffected.id]}]});
  await update(admin,[change('shifts',null,disposableShift),change('shifts',null,keptShift),change('projects',null,project)]);
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/shifts/'+disposableShift.id+'/lock',{expectedRevision:snapshot.revision,lock:'all'},'PUT');
  await admin.call('/api/people/'+disposable.id,{expectedRevision:snapshot.revision},'DELETE',409);
  snapshot=await admin.call('/api/bootstrap');const deleted=await admin.call('/api/people/'+disposable.id,{expectedRevision:snapshot.revision},'DELETE');
  assert(!deleted.plan.people.some(p=>p.id===disposable.id));assert(!deleted.plan.shifts.some(s=>s.id===disposableShift.id));assert(deleted.plan.shifts.some(s=>s.id===keptShift.id));assert.deepEqual(deleted.plan.projects.find(p=>p.id===project.id).phases[0].people,[unaffected.id]);
  assert.equal((await deleting.call('/api/bootstrap')).member.personId,null);
  const teamAfterDelete=await admin.call('/api/team');assert(!teamAfterDelete.members.find(m=>m.userId===marcSnapshot.member.userId).permissions.delegates.some(d=>d.personId===disposable.id));assert(!teamAfterDelete.invitations.find(i=>i.id===createdInvite.id).permissions.delegates.some(d=>d.personId===disposable.id));
  // Relink to an existing profile: deleting an account must keep that person's plan.
  await admin.call('/api/team/'+deleteMember.userId,{personId:unaffected.id,role:'admin',active:true,permissions:defaultPermissions()},'PATCH');
  snapshot=await deleting.call('/api/bootstrap');await deleting.call('/api/periods/'+week,{expectedRevision:snapshot.revision,published:true,timesLocked:false},'PUT');
  await deleting.call('/api/auth/two-factor/enable',{password});
  await deleting.call('/api/auth/request-password-reset',{email:'delete@example.org',redirectTo:config.url+'/?reset=1'});
  await deleting.call('/api/preferences',{theme:'light'},'PUT');
  await admin.call('/api/team/'+deleteMember.userId,{},'DELETE');
  await deleting.call('/api/bootstrap',undefined,'GET',401);
  await admin.call('/api/team/'+deleteMember.userId,{},'DELETE',404);
  snapshot=await admin.call('/api/bootstrap');assert(snapshot.plan.people.some(p=>p.id===unaffected.id));assert(snapshot.plan.shifts.some(s=>s.id===keptShift.id));
  for(const table of ['session','account','twoFactor'])assert.equal((await pool.query('SELECT 1 FROM "'+table+'" WHERE "userId"=$1',[deleteMember.userId])).rowCount,0);
  assert.equal((await pool.query('SELECT 1 FROM verification WHERE value=$1',[deleteMember.userId])).rowCount,0);
  assert.equal((await pool.query('SELECT 1 FROM flow_preferences WHERE user_id=$1',[deleteMember.userId])).rowCount,0);
  await client().call('/api/invitations/inspect',{token:new URL(createdInvite.url).hash.slice(8)},'POST',410);
  await admin.call('/api/team/'+adminMember.userId,{},'DELETE',409);
  const pendingPerson=person('pending-profile','Offenes Profil');await update(admin,[change('people',null,pendingPerson)]);
  const pendingInvitation=await admin.call('/api/invitations',{email:'pending-profile@example.org',name:'Offenes Profil',personId:pendingPerson.id,role:'member',permissions:defaultPermissions()},'POST',201);
  snapshot=await admin.call('/api/bootstrap');await admin.call('/api/people/'+pendingPerson.id,{expectedRevision:snapshot.revision},'DELETE');
  await client().call('/api/invitations/accept',{token:new URL(pendingInvitation.url).hash.slice(8),password},'POST',410);
  assert.equal((await admin.call('/api/todos')).items.find(t=>t.id===orphan.id).owner,null);
  assert.equal((await pool.query("SELECT 1 FROM flow_todos WHERE title='Konto privat'")).rowCount,0);
  const recentAudit=await admin.call('/api/audit');
  const storedAudit=await pool.query('SELECT id FROM flow_audit ORDER BY created_at DESC,id DESC');
  assert.equal(storedAudit.rowCount,10);
  assert.deepEqual(recentAudit.map(e=>e.id),storedAudit.rows.map(e=>e.id));
  assert.equal(recentAudit[0].action,'person.delete');
  // Simulate an existing installation with older entries before its next start.
  await pool.query("INSERT INTO flow_audit(id,actor_name,action,created_at) SELECT 'legacy-'||n,'System','plan.change','2000-01-01'::date FROM generate_series(1,12) n");
  await migrate(pool);
  assert.deepEqual((await pool.query('SELECT id FROM flow_audit ORDER BY created_at DESC,id DESC')).rows,storedAudit.rows);
  await testBackup(url.href);
  console.log('PASS: '+checks+' API-Prüfungen für Einrichtung, Anmeldung, Einladungen, Delegation, Sperren, Sichtbarkeit, atomare Änderungen, Konflikte, Rückgängig, 2FA, Passwortreset und Kontosperre.');
}finally{
  await new Promise(resolve=>server.close(resolve));await pool.end();await control.query('DROP DATABASE "'+databaseName+'"');await control.end();
}
