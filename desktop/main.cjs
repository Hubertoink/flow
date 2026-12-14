const {app,BrowserWindow,Menu,protocol,net,dialog,ipcMain,session}=require('electron');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {pathToFileURL}=require('node:url');

app.setName('Flow!');
app.setPath('userData',path.join(app.getPath('appData'),'Flow!'));
protocol.registerSchemesAsPrivileged([{scheme:'flow',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);

let mainWindow=null,updater=null,updateState={status:'idle'};
const teamWindows=new Map();

function parseTeamOrigin(input){
  if(typeof input!=='string'||input.length>300)return null;
  const address=input.trim();
  if(!/^(?:https?:\/\/)?[^\s/?#@\\]+\/?$/i.test(address))return null;
  const url=URL.parse(address.includes('://')?address:'https://'+address);
  if(!url||!url.hostname)return null;
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.protocol!=='https:'&&!(local&&url.protocol==='http:'))return null;
  return url.origin;
}
function teamPartition(origin){
  return 'persist:flow-team-'+createHash('sha256').update(origin).digest('hex');
}
ipcMain.handle('flow-open-team',async(event,address)=>{
  if(!mainWindow||event.sender!==mainWindow.webContents||event.senderFrame!==mainWindow.webContents.mainFrame)throw new Error('Unbekannter Absender');
  const origin=parseTeamOrigin(address);
  if(!origin)return {error:'Gib die HTTPS-Adresse deines Teams ohne Unterpfad oder Einladungslink ein.'};
  const existing=teamWindows.get(origin);
  if(existing){
    if(existing.isMinimized())existing.restore();
    existing.focus();
    return {origin};
  }
  // Each installation gets separate cookies and no preload or local Flow protocol.
  const teamSession=session.fromPartition(teamPartition(origin));
  teamSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  try{
    const response=await teamSession.fetch(origin+'/api/status',{
      credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000),
    });
    if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))return {error:'Unter dieser Adresse wurde kein Flow!-Team gefunden.'};
    const status=await response.json();
    if(status.ready!==true)return {error:status.ready===false?'Dieses Team ist noch nicht eingerichtet.':'Prüfe die Adresse deiner Flow!-Installation.'};
  }catch{return {error:'Team nicht erreichbar. Prüfe die Adresse und deine Internetverbindung.'};}
  if(event.sender.isDestroyed()||event.senderFrame!==event.sender.mainFrame)return;
  const win=new BrowserWindow({
    width:1400,height:940,minWidth:850,minHeight:650,show:false,
    title:'Flow! · '+origin,autoHideMenuBar:true,backgroundColor:'#10151f',
    webPreferences:{session:teamSession,contextIsolation:true,nodeIntegration:false,sandbox:true},
  });
  teamWindows.set(origin,win);
  win.once('closed',()=>teamWindows.delete(origin));
  win.on('page-title-updated',event=>event.preventDefault());
  const contents=win.webContents;
  const stayOnTeam=(event,url)=>{
    if(!url.startsWith(origin+'/'))event.preventDefault();
  };
  contents.on('will-navigate',stayOnTeam);
  contents.on('will-redirect',stayOnTeam);
  contents.setWindowOpenHandler(()=>({action:'deny'}));
  contents.on('will-attach-webview',event=>event.preventDefault());
  contents.on('before-input-event',(event,key)=>{
    if(key.type==='keyDown'&&key.alt&&key.key==='ArrowLeft'&&contents.navigationHistory.canGoBack()){
      event.preventDefault();
      contents.navigationHistory.goBack();
    }
  });
  try{
    await win.loadURL(origin+'/');
    win.show();
    return {origin};
  }catch{
    if(!win.isDestroyed())win.destroy();
    return {error:'Die Anmeldung konnte nicht geladen werden.'};
  }
});
function updateSupport(){
  if(!app.isPackaged)return {supported:false,reason:'Updates sind nur in der installierten App verfügbar.'};
  if(process.platform==='linux'&&!process.env.APPIMAGE)return {supported:false,reason:'Diese Installation wird über den Paketmanager aktualisiert (z. B. yay -Syu).'};
  if(!['win32','linux'].includes(process.platform))return {supported:false,reason:'Updates sind auf diesem System nicht verfügbar.'};
  return {supported:true};
}
function sendUpdate(patch){
  updateState={...updateState,...patch};
  if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('flow-update-status',updateState);
}
function getUpdater(){
  if(updater)return updater;
  ({autoUpdater:updater}=require('electron-updater'));
  updater.autoDownload=false;
  updater.autoInstallOnAppQuit=true;
  updater.on('checking-for-update',()=>sendUpdate({status:'checking',error:null}));
  updater.on('update-available',info=>sendUpdate({status:'available',latest:info.version,error:null}));
  updater.on('update-not-available',info=>sendUpdate({status:'current',latest:info.version,error:null}));
  updater.on('download-progress',progress=>sendUpdate({status:'downloading',percent:Math.round(progress.percent)}));
  updater.on('update-downloaded',info=>sendUpdate({status:'downloaded',latest:info.version,percent:100}));
  updater.on('error',error=>{console.error('Flow! Update fehlgeschlagen:',error);sendUpdate({status:'error',error:error.message});});
  return updater;
}
ipcMain.handle('flow-update',async(event,action)=>{
  if(!mainWindow||event.sender!==mainWindow.webContents)throw new Error('Unbekannter Absender');
  const support=updateSupport(),info=()=>({version:require('../package.json').version,...support,...updateState});
  if(action==='info')return info();
  if(!support.supported)throw new Error(support.reason);
  if(action==='check'){
    if(['checking','downloading'].includes(updateState.status))return info();
    sendUpdate({status:'checking',error:null});
    try{await getUpdater().checkForUpdates();}catch(error){sendUpdate({status:'error',error:error.message});}
    return info();
  }
  if(action==='download'){
    if(updateState.status!=='available')throw new Error('Kein Update zum Herunterladen verfügbar.');
    sendUpdate({status:'downloading',percent:0});
    getUpdater().downloadUpdate().catch(error=>sendUpdate({status:'error',error:error.message}));
    return info();
  }
  if(action==='install'){
    if(updateState.status!=='downloaded')throw new Error('Das Update ist noch nicht heruntergeladen.');
    setImmediate(()=>getUpdater().quitAndInstall(false,true));
    return info();
  }
  throw new Error('Unbekannte Update-Aktion: '+action);
});

function createWindow(){
  const window=new BrowserWindow({
    width:1440,height:960,minWidth:850,minHeight:650,title:'Flow!',
    autoHideMenuBar:true,
    titleBarStyle:'hidden',titleBarOverlay:{color:'#00000000',symbolColor:'#eceff6',height:40},
    backgroundColor:'#10151f',icon:path.join(__dirname,'..','dist','assets',process.platform==='win32'?'Flow__Logo.ico':'Flow!_Logo.png'),
    webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,preload:path.join(__dirname,'preload.cjs')},
  });
  const updateTheme=(event,theme)=>{
    if(event.sender!==window.webContents)return;
    const colors={dark:'#eceff6',light:'#202a3a',catppuccin:'#cdd6f4'};
    if(!Object.hasOwn(colors,theme)){console.error('Flow! Unbekanntes Fensterdesign:',theme);return;}
    window.setTitleBarOverlay({symbolColor:colors[theme]});
    window.setBackgroundColor({dark:'#10151f',light:'#eef1f7',catppuccin:'#1e1e2e'}[theme]);
  };
  ipcMain.on('flow-theme',updateTheme);
  window.once('closed',()=>ipcMain.removeListener('flow-theme',updateTheme));
  mainWindow=window;
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',(event,url)=>{if(url!=='flow://app/index.html'&&url!=='flow://app/start.html'&&url!=='flow://app/')event.preventDefault();});
  window.webContents.on('will-attach-webview',event=>event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  window.webContents.session.on('will-download',(_event,item)=>{
    item.setSaveDialogOptions({title:'Flow! Export speichern',defaultPath:path.join(app.getPath('downloads'),path.basename(item.getFilename()))});
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'Datei',submenu:[{label:'Drucken',accelerator:'CommandOrControl+P',click:(_item,focused)=>focused?.webContents.print()}, {type:'separator'},{role:'quit',label:'Beenden'}]},
    {label:'Bearbeiten',submenu:[{role:'undo',label:'Rückgängig'},{role:'redo',label:'Wiederholen'},{type:'separator'},{role:'cut',label:'Ausschneiden'},{role:'copy',label:'Kopieren'},{role:'paste',label:'Einfügen'},{role:'selectAll',label:'Alles auswählen'}]},
    {label:'Ansicht',submenu:[{role:'reload',label:'Neu laden'},{role:'togglefullscreen',label:'Vollbild'}]},
  ]));
  window.loadURL('flow://app/start.html').catch(error=>{console.error('Flow! konnte nicht starten:',error);dialog.showErrorBox('Flow! Start fehlgeschlagen',error.message);app.exit(1);});
  return window;
}

const ready=app.whenReady().then(()=>{
  const root=path.resolve(__dirname,'..','dist');
  protocol.handle('flow',request=>{
    const url=new URL(request.url);
    if(url.hostname!=='app'||!['GET','HEAD'].includes(request.method))return new Response('Forbidden',{status:403});
    let pathname;
    try{pathname=decodeURIComponent(url.pathname);}catch{return new Response('Invalid URL',{status:400});}
    const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname)),relative=path.relative(root,file);
    if(relative.startsWith('..')||path.isAbsolute(relative))return new Response('Forbidden',{status:403});
    return net.fetch(pathToFileURL(file).href).catch(error=>{console.error('Flow! Ressource nicht verfügbar:',error);return new Response('Not found',{status:404});});
  });
  return createWindow();
});
app.on('window-all-closed',()=>app.quit());
module.exports={ready,teamPartition,parseTeamOrigin};
