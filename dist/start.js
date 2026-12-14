(()=>{
  const byId=id=>document.getElementById(id);
  const addressKey='flow-team-origin';
  const address=byId('team-address'),remember=byId('remember-team');
  const error=byId('connection-error'),status=byId('connection-status');
  const saved=()=>localStorage.getItem(addressKey);
  document.querySelectorAll('[data-icon]').forEach(node=>node.outerHTML=lucideIcons[node.dataset.icon]);
  function showForm(editing){
    const origin=saved();
    error.textContent=status.textContent='';
    byId('choose-mode').hidden=editing;
    byId('connect-team').hidden=!editing;
    byId('team-host').textContent=origin||'Mit einer Teamadresse verbinden';
    byId('edit-team').hidden=byId('forget-team').hidden=!origin;
    address.value=origin||'';
    remember.checked=true;
    if(editing){address.focus();address.select();}
  }
  async function connect(url,save){
    const controls=document.querySelectorAll('.start-card button,.start-card input');
    controls.forEach(control=>control.disabled=true);
    error.textContent='';
    status.textContent='Verbindung wird hergestellt …';
    try{
      const result=await window.flowDesktop.openTeam(url);
      if(result.error){error.textContent=result.error;return;}
      if(save)localStorage.setItem(addressKey,result.origin);
      else localStorage.removeItem(addressKey);
      showForm(false);
    }catch{
      error.textContent='Verbindung fehlgeschlagen. Prüfe die Adresse und deine Internetverbindung.';
    }finally{
      status.textContent='';
      controls.forEach(control=>control.disabled=false);
    }
  }
  byId('start-local').onclick=()=>location.replace('index.html');
  byId('start-team').onclick=()=>saved()?connect(saved(),true):showForm(true);
  byId('edit-team').onclick=()=>showForm(true);
  byId('forget-team').onclick=()=>{
    localStorage.removeItem(addressKey);
    showForm(false);
    byId('start-team').focus();
  };
  byId('team-back').onclick=()=>{showForm(false);byId('start-team').focus();};
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!byId('connect-team').hidden)byId('team-back').click();
  });
  byId('team-address-form').onsubmit=event=>{
    event.preventDefault();
    connect(address.value,remember.checked);
  };
  showForm(false);
  startFlux();
})();
