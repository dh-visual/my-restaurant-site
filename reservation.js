(() => {
  'use strict';
  const $=selector=>document.querySelector(selector),form=$('#reservation-form');
  const field=name=>form.elements.namedItem(name);
  const escape=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const storage={get(key){try{return JSON.parse(sessionStorage.getItem(key));}catch{return null;}},set(key,value){try{sessionStorage.setItem(key,JSON.stringify(value));}catch{}},remove(key){try{sessionStorage.removeItem(key);}catch{}}};
  let base=String(window.ORDERING_CONFIG?.apiBase || '').replace(/\/$/,'');
  try {const url=new URL(base);base=['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.origin+url.pathname.replace(/\/$/,''):'';}catch{base='';}
  if(['localhost','127.0.0.1','[::1]'].includes(location.hostname))base='';
  let config=null,step=1,selectedSlot='',sending=false,loading=false,tracking=false;
  let receipt=storage.get('m168-reservation-receipt');
  if(!receipt?.token || !/^[a-f0-9-]{36}$/.test(receipt?.reservation?.id || '') || !/^[a-f0-9]{64}$/.test(receipt.token))receipt=null;
  const dateLabel=stamp=>new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(stamp));
  function error(message=''){$('#reservation-error').textContent=message;}
  async function api(path,options={}){
    let response;
    try {response=await fetch(base+path,{...options,credentials:'omit',headers:{'Content-Type':'application/json',...options.headers},signal:AbortSignal.timeout(15000)});}
    catch {throw new Error('Connessione non disponibile. Riprova: la stessa richiesta non verrà duplicata.');}
    let data;try{data=await response.json();}catch{throw new Error('Servizio prenotazioni non disponibile. Riprova o chiama +39 3425751557.');}
    if(!response.ok){const err=new Error(data.error || 'Impossibile inviare la richiesta. Riprova.');err.status=response.status;throw err;}
    return data;
  }
  function guestsControl(){
    const max=config?.settings.maxGuests || 12,value=Number(field('guests').value);
    document.querySelector('[data-guests="-1"]').disabled=value<=1;
    document.querySelector('[data-guests="1"]').disabled=value>=max;
  }
  function renderTimes(){
    const slots=config?.slots.filter(slot=>slot.date===field('date').value) || [];
    if(!slots.some(slot=>slot.id===selectedSlot))selectedSlot='';
    $('#reservation-times').innerHTML=['lunch','dinner'].map(service=>{
      const choices=slots.filter(slot=>slot.service===service);if(!choices.length)return '';
      return `<p class="slot-service">${service==='lunch'?'Pranzo':'Cena'}</p><div class="slot-grid">${choices.map(slot=>`<label class="reservation-slot"><input type="radio" name="reservedAt" value="${escape(slot.id)}" ${slot.id===selectedSlot?'checked':''}><span>${escape(slot.time)}</span></label>`).join('')}</div>`;
    }).join('') || '<p class="reservation-hint">Nessun orario disponibile per questa data. Scegli un altro giorno o chiamaci.</p>';
    $('#reservation-next').disabled=!config?.settings.acceptingReservations || !slots.length;
  }
  async function loadConfig(){
    if(loading)return;loading=true;$('#reservation-next').disabled=true;$('#reservation-retry').hidden=true;
    try{
      const next=await api('/api/reservations/config');
      if(!Array.isArray(next.slots)||!next.settings)throw new Error('Servizio prenotazioni non disponibile.');
      config=next;field('guests').max=config.settings.maxGuests;
      if(Number(field('guests').value)>config.settings.maxGuests)field('guests').value=config.settings.maxGuests;
      $('#reservation-guest-hint').textContent=`Da 1 a ${config.settings.maxGuests} persone. Per gruppi più numerosi, chiama +39 3425751557.`;
      const dates=[...new Set(config.slots.map(slot=>slot.date))];
      field('date').disabled=!dates.length;
      if(dates.length){field('date').min=dates[0];field('date').max=dates.at(-1);if(!dates.includes(field('date').value))field('date').value=dates[0];}
      renderTimes();guestsControl();
      if(!config.settings.acceptingReservations)error('Le prenotazioni online sono momentaneamente sospese. Chiama +39 3425751557.');
      else if(!dates.length)error('Al momento non ci sono orari prenotabili. Chiama +39 3425751557.');
    }catch(err){config=null;field('date').disabled=true;$('#reservation-times').textContent='Orari non disponibili.';error(err.message);$('#reservation-retry').hidden=false;}
    finally{loading=false;}
  }
  function summary(){
    return `<dl><dt>Visita</dt><dd>${escape(dateLabel(selectedSlot))}</dd><dt>Persone</dt><dd>${escape(field('guests').value)}</dd><dt>Nome</dt><dd>${escape(field('firstName').value.trim())} ${escape(field('lastName').value.trim())}</dd><dt>Telefono</dt><dd>${escape(field('phone').value.trim())}</dd>${field('email').value?`<dt>Email</dt><dd>${escape(field('email').value.trim())}</dd>`:''}</dl>`;
  }
  function go(next){
    step=next;error();document.querySelectorAll('[data-step]').forEach(section=>section.hidden=Number(section.dataset.step)!==step);
    document.querySelectorAll('#reservation-progress li').forEach((item,index)=>{item.classList.toggle('done',index+1<step);if(index+1===step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');});
    $('#reservation-back').hidden=step===1;$('#reservation-next').hidden=step===3;$('#reservation-submit').hidden=step!==3;
    if(step===3)$('#reservation-summary').innerHTML=summary();
    if(step===1)renderTimes();else $('#reservation-next').disabled=false;
    $(`[data-step="${step}"] h2`).focus();
  }
  function validateCurrent(){
    if(step===1){
      if(!config?.settings.acceptingReservations){error('Le prenotazioni online non sono disponibili. Riprova o chiamaci.');return false;}
      for(const name of ['guests','date'])if(!field(name).reportValidity())return false;
      if(!Number.isInteger(Number(field('guests').value))){error('Inserisci un numero intero di persone.');return false;}
      if(!config.slots.some(slot=>slot.id===selectedSlot&&slot.date===field('date').value)){error('Scegli un orario di arrivo.');return false;}
    }
    if(step===2){
      for(const name of ['firstName','lastName','phone','email'])if(!field(name).reportValidity())return false;
      if(!field('firstName').value.trim()||!field('lastName').value.trim()){error('Inserisci nome e cognome.');return false;}
      const phone=field('phone').value.trim();
      if(!/^\+?[\d\s().-]+$/.test(phone)||phone.replace(/\D/g,'').length<6||phone.replace(/\D/g,'').length>15){error('Inserisci un numero di telefono valido, con prefisso internazionale.');field('phone').focus();return false;}
    }
    return true;
  }
  function showReceipt(){
    if(!receipt)return;form.hidden=true;$('#reservation-progress').hidden=true;$('#reservation-receipt').hidden=false;
    const r=receipt.reservation,labels={pending:'Da confermare',confirmed:'Confermata',completed:'Visita completata',cancelled:'Annullata',no_show:'Mancata presentazione'};
    const titles={pending:'Richiesta ricevuta.',confirmed:'Ti aspettiamo.',completed:'Grazie di essere stato con noi.',cancelled:'Prenotazione annullata.',no_show:'Visita non effettuata.'};
    const messages={pending:'Il ristorante ha ricevuto la tua richiesta. Il tavolo non è ancora confermato: attendi il contatto del personale oppure torna qui per controllare lo stato.',confirmed:'Il ristorante ha confermato la tua prenotazione. Per modifiche o ritardi, chiamaci e indica il riferimento.',completed:'La tua visita è stata segnata come completata dal ristorante.',cancelled:'La richiesta è stata annullata dal ristorante. Per informazioni o per scegliere un’altra data, chiamaci.',no_show:'Il ristorante ha segnato la mancata presentazione. Per informazioni, contattaci.'};
    $('#reservation-status').textContent=labels[r.status] || r.status;$('#reservation-status').className='status-pill '+r.status;
    $('#receipt-title').textContent=titles[r.status] || 'La tua prenotazione.';$('#receipt-message').textContent=messages[r.status] || '';
    $('#receipt-summary').innerHTML=`<dl><dt>Riferimento</dt><dd><strong>${escape(r.reference)}</strong></dd><dt>Visita</dt><dd>${escape(dateLabel(r.reservedAt))}</dd><dt>Persone</dt><dd>${escape(r.guests)}</dd></dl>`;
  }
  async function updateReceipt(){
    if(!receipt||tracking)return;tracking=true;$('#receipt-update').disabled=true;
    try{const data=await api(`/api/reservations/${receipt.reservation.id}`,{headers:{'X-Reservation-Token':receipt.token}});receipt.reservation=data.reservation;storage.set('m168-reservation-receipt',receipt);showReceipt();$('#receipt-refresh').textContent='Stato aggiornato alle '+new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit'}).format(new Date())+' · ora di Milano';}
    catch(err){$('#receipt-refresh').textContent='Non è stato possibile aggiornare lo stato. Riprova o chiama il ristorante.';}
    finally{tracking=false;$('#receipt-update').disabled=false;}
  }
  $('#reservation-next').addEventListener('click',()=>{if(validateCurrent())go(step+1);});
  $('#reservation-back').addEventListener('click',()=>go(step-1));
  $('#reservation-retry').addEventListener('click',()=>{error();loadConfig();});
  field('date').addEventListener('change',()=>{error();selectedSlot='';renderTimes();});
  field('guests').addEventListener('input',guestsControl);
  document.querySelectorAll('[data-guests]').forEach(button=>button.addEventListener('click',()=>{field('guests').value=Math.max(1,Math.min(config?.settings.maxGuests || 12,(Number(field('guests').value)||1)+Number(button.dataset.guests)));guestsControl();}));
  $('#reservation-times').addEventListener('change',event=>{if(event.target.name==='reservedAt'){selectedSlot=event.target.value;error();}});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(sending)return;
    if(step!==3){if(validateCurrent())go(step+1);return;}
    if(!field('consent').reportValidity())return;
    const payload={firstName:field('firstName').value.trim(),lastName:field('lastName').value.trim(),phone:field('phone').value.trim(),email:field('email').value.trim(),notes:field('notes').value.trim(),guests:Number(field('guests').value),reservedAt:selectedSlot,consent:field('consent').checked,website:field('website').value};
    sending=true;error();const buttons=[...form.querySelectorAll('button')].map(button=>[button,button.disabled]);buttons.forEach(([button])=>button.disabled=true);$('#reservation-submit').textContent='Invio in corso…';
    try{
      const signature=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload))))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
      let attempt=storage.get('m168-reservation-attempt');if(attempt?.signature!==signature)attempt={signature,key:crypto.randomUUID()};storage.set('m168-reservation-attempt',attempt);
      const data=await api('/api/reservations',{method:'POST',body:JSON.stringify({...payload,idempotencyKey:attempt.key})});
      receipt=data;storage.set('m168-reservation-receipt',receipt);storage.remove('m168-reservation-attempt');showReceipt();$('#receipt-title').focus();await updateReceipt();
    }catch(err){
      if(err.status===409){await loadConfig();go(1);}error(err.message);
    }finally{sending=false;buttons.forEach(([button,disabled])=>button.disabled=disabled);$('#reservation-submit').textContent='Invia richiesta';if(step===1)renderTimes();}
  });
  $('#receipt-update').addEventListener('click',updateReceipt);
  $('#reservation-new').addEventListener('click',async()=>{storage.remove('m168-reservation-receipt');receipt=null;$('#reservation-receipt').hidden=true;$('#receipt-refresh').textContent='';form.hidden=false;$('#reservation-progress').hidden=false;form.reset();selectedSlot='';await loadConfig();go(1);});
  $('#open-reservation-privacy').addEventListener('click',()=>$('#reservation-privacy').showModal());
  $('#close-reservation-privacy').addEventListener('click',()=>$('#reservation-privacy').close());
  setInterval(()=>{if(receipt&&!document.hidden)updateReceipt();},30000);
  if(receipt){showReceipt();updateReceipt();}else loadConfig();
})();
