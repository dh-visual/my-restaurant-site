(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const money = value => new Intl.NumberFormat('it-IT', { style:'currency', currency:'EUR' }).format(value / 100);
  const time = value => new Intl.DateTimeFormat('it-IT', { timeZone:'Europe/Rome', weekday:'long', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }).format(new Date(value));
  const smsMode = window.ORDERING_CONFIG?.orderChannel !== 'server';
  const liveRequired = window.ORDERING_CONFIG?.requireLiveMenu === true;
  const contact = window.MilanoContact;
  const storage = { get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }, set(key,value) { try { localStorage.setItem(key,JSON.stringify(value)); } catch { /* Private browsing can disable storage. */ } } };
  let base = String(window.ORDERING_CONFIG?.apiBase || '').replace(/\/$/,'');
  if (base) { try { const url = new URL(base); if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw 0; base = url.origin + url.pathname.replace(/\/$/,''); } catch { base = ''; } }
  if (['localhost','127.0.0.1','[::1]'].includes(location.hostname)) base = '';
  let menu = { ...(window.MILANO_MENU || { categories:[], items:[] }), settings:{ acceptingOrders:false }, slots:[] };
  let online = false, category = menu.categories[0]?.id || '', shown = 24, search = '', submitting = false, trackingBusy = false, catalogueVisible = false;
  let cart = storage.get('m168-cart', []);
  if (!Array.isArray(cart)) cart = [];
  cart = cart.filter(line => typeof line?.id === 'string' && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 20).slice(0,60);
  cart = cart.filter((line,i) => cart.findIndex(other => other.id === line.id) === i);
  let lastOrder = storage.get('m168-last-order', null);
  let pending = storage.get('m168-pending', null);
  let toastTimer, menuLoadPromise, checkedAt = 0, reviewUntil = 0;
  const bag = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 11h16l2 17H6zM12 12V8a4 4 0 0 1 8 0v4"/></svg>';
  const valid = dish => dish?.available && Number.isSafeInteger(dish.priceCents) && dish.priceCents > 0;
  const canOrder = () => smsMode ? (!liveRequired || (online && menu.settings.acceptingMessages !== false)) : (online && menu.settings.acceptingOrders);
  const photoUrl = value => {
    if (!/^\/uploads\/[a-f0-9-]{36}\.(?:jpg|png)$/.test(value || '')) return '';
    return base ? base + value : new URL(value.slice(1),new URL('.',location.href)).href;
  };
  const pdfUrl = page => `${encodeURIComponent(menu.source || 'menu168.pdf')}#page=${Number(page)}`;
  const lines = () => cart.map(line => ({ ...line, dish: menu.items.find(item => item.id === line.id) }));
  const total = () => lines().reduce((sum,line) => sum + (valid(line.dish) ? line.dish.priceCents * line.quantity : 0), 0);
  const ready = () => canOrder() && cart.length > 0 && lines().every(line => valid(line.dish)) && cart.reduce((n,l) => n+l.quantity,0) <= 100;
  function toast(message) { clearTimeout(toastTimer); $('#order-toast').textContent = message; $('#order-toast').classList.add('visible'); toastTimer = setTimeout(() => $('#order-toast').classList.remove('visible'),3500); }
  async function api(path, options = {}) {
    let response;
    try { response = await fetch(`${base}${path}`, { ...options, credentials:'omit', headers:{ 'Content-Type':'application/json', ...options.headers }, signal:AbortSignal.timeout(12000) }); }
    catch { throw new Error('Connessione non disponibile. Riprova con gli stessi dati: l’ordine non verrà duplicato.'); }
    let data; try { data = await response.json(); } catch { throw new Error('Servizio ordini non disponibile. Riprova tra poco.'); }
    if (!response.ok) { const error = new Error(data.error || 'Richiesta non riuscita.'); error.status = response.status; throw error; }
    return data;
  }
  function renderNotice() {
    const notice = $('#connection-notice'); notice.classList.toggle('live', canOrder());
    if (smsMode) {
      if (liveRequired && !online) notice.innerHTML = 'Disponibilità dei piatti non verificata. Il carrello è temporaneamente sospeso. <button type="button" data-action="reconnect">Riprova</button> oppure chiama +39 3425751557.';
      else if (liveRequired && !canOrder()) notice.textContent = 'Gli ordini via messaggio sono momentaneamente sospesi. Per informazioni chiama +39 3425751557.';
      else notice.textContent = 'Scegli i tuoi piatti e invia il riepilogo via SMS o WhatsApp. Il ristorante confermerà l’ordine e l’orario di ritiro.';
      return;
    }
    if (!online) notice.innerHTML = 'Puoi consultare il menu. Gli ordini online sono temporaneamente non disponibili. <button type="button" data-action="reconnect">Riprova</button>';
    else if (!menu.settings.acceptingOrders) notice.textContent = 'Stiamo preparando il nostro servizio asporto online. Puoi già esplorare il menu. Per informazioni: +39 3425751557.';
    else if (menu.items.some(item => item.priceCents === null)) notice.textContent = 'Ordina i piatti con prezzo disponibile. Stiamo aggiornando il listino asporto delle altre specialità.';
    else notice.textContent = 'Ordina online e ritira da noi. Pagamento in ristorante, dopo la conferma dell’ordine.';
  }
  function renderCategories() {
    const scrollLeft = $('#category-list').scrollLeft;
    if (!menu.categories.some(cat => cat.id === category)) category = menu.categories[0]?.id || '';
    $('#category-list').innerHTML = menu.categories.map(cat => `<button type="button" class="category-button ${category === cat.id ? 'active' : ''}" data-category="${escape(cat.id)}" aria-pressed="${category === cat.id}">${escape(cat.name)}<span>${menu.items.filter(item => item.category === cat.id).length}</span></button>`).join('');
    $('#category-list').scrollLeft = scrollLeft;
  }
  function renderDishes() {
    const term = search.trim().toLocaleLowerCase('it');
    const items = menu.items.filter(item => item.category === category && (!$('#only-orderable').checked || valid(item)) && (!term || `${item.code} ${item.name} ${item.description}`.toLocaleLowerCase('it').includes(term)));
    $('#dish-list').innerHTML = items.slice(0,shown).map(item => {
      const count = cart.find(line => line.id === item.id)?.quantity || 0;
      const label = !item.available ? 'Esaurito' : item.priceCents === null ? 'In arrivo' : !canOrder() ? 'Non attivo' : count ? `Aggiungi · ${count}` : '+ Aggiungi';
      const photo = photoUrl(item.imageUrl);
      return `<article class="dish-card ${photo ? 'has-photo' : ''}" data-dish="${escape(item.id)}">${photo ? `<img class="dish-photo" src="${escape(photo)}" alt="${escape(item.name)}" width="108" height="108" loading="lazy" decoding="async">` : ''}<div class="dish-copy"><span class="dish-code">N. ${escape(item.code)}</span><h4>${escape(item.name)}</h4>${item.description ? `<p>${escape(item.description)}</p>` : ''}${item.sourcePage ? `<a class="dish-source" href="${pdfUrl(item.sourcePage)}" target="_blank" rel="noopener" aria-label="Ingredienti di ${escape(item.name)} nel PDF">Ingredienti nel PDF</a>` : ''}</div><div class="dish-action">${item.priceCents === null ? '<span class="dish-unpriced">Prezzo asporto<br>in aggiornamento</span>' : `<span class="dish-price">${money(item.priceCents)}</span>`}<button type="button" class="add-dish" data-add="${escape(item.id)}" aria-label="Aggiungi ${escape(item.name)}" ${!canOrder() || !valid(item) || count >= 20 ? 'disabled' : ''}>${label}</button></div></article>`;
    }).join('') || '<p class="empty-results">Nessun piatto trovato. Prova un’altra ricerca o categoria.</p>';
    if (items.length > shown) $('#dish-list').insertAdjacentHTML('beforeend', `<div class="dish-pagination"><button type="button" data-action="more">Mostra altri piatti (${items.length-shown})</button></div>`);
  }
  function renderCart() {
    const text = ready() ? contact.orderText(lines().map(line => ({ ...line.dish, quantity:line.quantity }))) : '';
    const controls = smsMode
      ? ready() ? `<div class="cart-message-links"><a class="order-button" data-send-sms href="${escape(contact.smsLink(text))}">Ordina via SMS</a><a class="order-button secondary" data-send-whatsapp href="${escape(contact.whatsappLink(text))}" target="_blank" rel="noopener noreferrer">Ordina su WhatsApp</a><button type="button" class="order-text-button" data-action="copy-order">Copia il riepilogo</button></div><p class="cart-footnote">Si apre l’app con il testo pronto.<br>Conferma l’invio e attendi la risposta del ristorante.</p>`
        : '<button type="button" class="order-button full-width" disabled>Ordina via SMS</button>'
      : `<button class="order-button full-width" type="button" data-action="checkout" ${ready() ? '' : 'disabled'}>Scegli il ritiro</button>`;
    const content = `<h2 class="cart-heading">Il tuo ordine</h2><p class="cart-mode">${bag} RITIRO IN RISTORANTE</p>${cart.length ? lines().map(line => `<div class="cart-line"><div class="cart-line-heading"><strong>${escape(line.dish?.name || 'Piatto non disponibile')}</strong><span>${valid(line.dish) ? money(line.dish.priceCents * line.quantity) : '—'}</span></div>${!valid(line.dish) ? '<p class="cart-line-warning">Non più disponibile. Rimuovi per continuare.</p>' : ''}<div class="cart-line-bottom"><div class="quantity-control"><button type="button" data-quantity="${escape(line.id)}" data-delta="-1" aria-label="Diminuisci ${escape(line.dish?.name)}">−</button><span>${line.quantity}</span><button type="button" data-quantity="${escape(line.id)}" data-delta="1" aria-label="Aumenta ${escape(line.dish?.name)}" ${line.quantity >= 20 || !valid(line.dish) ? 'disabled' : ''}>+</button></div><button type="button" class="remove-line" data-remove="${escape(line.id)}">Rimuovi</button></div></div>`).join('') : `<div class="cart-empty">${bag}<p>Qualcosa di buono<br>sta per arrivare.</p><span>Scegli i tuoi piatti preferiti<br>e aggiungili qui.</span></div>`}<div class="cart-total"><span>Totale</span><strong>${money(total())}</strong></div>${controls}<p class="cart-footnote">Pagamento al ritiro<br>Viale Edoardo Jenner, 29 · Milano</p>`;
    document.querySelectorAll('[data-cart-view]').forEach(element => element.innerHTML = content);
    $('#mobile-cart-count').textContent = cart.reduce((sum,line) => sum + line.quantity,0);
    $('#mobile-cart-total').textContent = money(total());
    $('#mobile-cart-button').hidden = !cart.length && !catalogueVisible;
    const inquiry = 'Buongiorno, vorrei informazioni per un ordine o una prenotazione da Milano 168.';
    document.querySelectorAll('[data-whatsapp-order]').forEach(link => link.href = contact.whatsappLink(text || inquiry));
  }
  async function copyOrder() {
    if (liveRequired) await loadMenu({notify:true});
    if (!ready()) return;
    const text = contact.orderText(lines().map(line => ({ ...line.dish, quantity:line.quantity })));
    try { await navigator.clipboard.writeText(text); toast('Riepilogo copiato. Incollalo nel messaggio al ristorante.'); }
    catch { $('#message-text').value = text; if (!$('#message-dialog').open) $('#message-dialog').showModal(); $('#message-text').focus(); $('#message-text').select(); toast('Tieni premuto sul testo per copiarlo.'); }
  }
  function saveCart() { storage.set('m168-cart',cart); renderCart(); renderDishes(); }
  async function loadMenu({ notify = false } = {}) {
    if (menuLoadPromise) return menuLoadPromise;
    menuLoadPromise = updateMenu(notify).finally(() => { menuLoadPromise = null; });
    return menuLoadPromise;
  }
  async function updateMenu(notify) {
    const oldPrices = new Map(menu.items.map(item => [item.id,item.priceCents]));
    try {
      if (location.protocol === 'file:' && !base) throw new Error('Static browsing');
      const next = await api('/api/menu');
      if (!Array.isArray(next.items) || !Array.isArray(next.categories) || !next.settings) throw new Error('Menu non valido.');
      menu = next; online = true; checkedAt = Date.now(); reviewUntil = 0;
      const changed = cart.some(line => oldPrices.has(line.id) && oldPrices.get(line.id) !== menu.items.find(item => item.id === line.id)?.priceCents);
      if (notify && changed) toast('Il menu è stato aggiornato. Controlla prezzi e disponibilità.');
    } catch { online = false; }
    renderNotice(); renderCategories(); renderDishes(); renderCart();
    if ($('#message-review-dialog')?.open && !ready()) { $('#message-review-dialog').close(); toast('Un piatto non è disponibile o il servizio è sospeso. Controlla il carrello.'); }
    return online;
  }
  async function reviewMessage(channel) {
    const snapshot = JSON.stringify(lines().map(line => [line.id,line.quantity,line.dish?.name,line.dish?.priceCents]));
    if (liveRequired) await loadMenu({notify:true});
    if (!ready()) return toast('Controlla la disponibilità dei piatti nel carrello.');
    if (!liveRequired) {
      const text = contact.orderText(lines().map(line => ({...line.dish,quantity:line.quantity})));
      if (channel === 'whatsapp') window.open(contact.whatsappLink(text),'_blank','noopener');
      else location.href = contact.smsLink(text);
      return;
    }
    const text = contact.orderText(lines().map(line => ({...line.dish,quantity:line.quantity})));
    $('#message-review-summary').innerHTML = overview(lines().map(line => ({...line.dish,quantity:line.quantity})),total());
    $('#message-review-info').textContent = snapshot === JSON.stringify(lines().map(line => [line.id,line.quantity,line.dish?.name,line.dish?.priceCents])) ? 'Disponibilità verificata. Invia la richiesta e attendi la conferma del ristorante.' : 'Il menu è cambiato: controlla il riepilogo aggiornato prima di inviare.';
    $('#review-send-sms').href = contact.smsLink(text); $('#review-send-whatsapp').href = contact.whatsappLink(text);
    reviewUntil = checkedAt + 15000;
    if (!$('#message-review-dialog').open) $('#message-review-dialog').showModal();
  }
  function overview(items, value) { return `<div class="checkout-overview">${items.map(line => `<p><span>${line.quantity} × ${escape(line.name)}</span><span>${money(line.priceCents*line.quantity)}</span></p>`).join('')}<p class="checkout-total"><span>Totale al ritiro</span><span>${money(value)}</span></p></div>`; }
  function refreshCheckout() {
    const select = $('#checkout-form select'); const chosen = select.value;
    select.innerHTML = '<option value="">Seleziona un orario</option>' + menu.slots.map(slot => `<option value="${escape(slot.id)}">${escape(slot.label)}</option>`).join('');
    if (menu.slots.some(slot => slot.id === chosen)) select.value = chosen;
    $('#checkout-summary').innerHTML = overview(lines().map(line => ({ ...line.dish, quantity:line.quantity })),total());
  }
  async function checkout() {
    await loadMenu({ notify:true }); if (!ready()) return toast('Controlla la disponibilità dei piatti nel carrello.');
    $('#cart-dialog').close(); refreshCheckout(); $('#checkout-error').textContent = ''; $('#checkout-dialog').showModal();
  }
  const statusMessages = {
    pending:'Abbiamo ricevuto la tua richiesta. Attendi la conferma del ristorante prima di recarti al ritiro.',
    accepted:'Il ristorante ha confermato il tuo ordine. Ti aspettiamo all’orario scelto.',
    preparing:'La cucina sta preparando il tuo ordine con cura.', ready:'Il tuo ordine è pronto. Ti aspettiamo in ristorante!',
    completed:'Grazie di aver scelto Milano 168. Buon appetito!', cancelled:'Il ristorante ha annullato questo ordine. Per informazioni, chiama +39 3425751557.',
  };
  function renderOrder(order) {
    const index = ['pending','accepted','preparing','ready','completed'].indexOf(order.status);
    $('#order-status-content').innerHTML = `<p class="status-reference">${escape(order.reference)}</p><span class="status-pill ${escape(order.status)}">${escape(order.statusLabel)}</span><div class="status-steps" aria-hidden="true">${Array.from({ length:5 },(_,i) => `<span class="${i <= index ? 'done' : ''}"></span>`).join('')}</div><p class="status-copy">${escape(statusMessages[order.status] || '')}</p><p class="status-location"><strong>Ritiro: ${escape(time(order.pickupAt))}</strong><br>${escape(menu.settings.pickupInstructions || 'Viale Edoardo Jenner, 29 · Milano. Pagamento al ritiro.')}</p>${overview(order.items,order.totalCents)}`;
  }
  async function track() {
    if (!lastOrder || trackingBusy) return;
    trackingBusy = true; $('#tracking-error').textContent = ''; $('#refresh-order').disabled = true;
    try { const data = await api(`/api/orders/${encodeURIComponent(lastOrder.id)}`,{ headers:{ 'X-Order-Token':lastOrder.token } }); renderOrder(data.order); }
    catch (error) { $('#tracking-error').textContent = 'Non è possibile aggiornare lo stato. '+error.message; }
    finally { trackingBusy = false; $('#refresh-order').disabled = false; }
  }
  async function showOrder() { $('#status-dialog').showModal(); await track(); }
  $('#checkout-form').addEventListener('submit',async event => {
    event.preventDefault(); if (submitting) return;
    if (!ready()) { $('#checkout-error').textContent = 'Controlla il carrello: servizio non disponibile o piatti da rimuovere.'; return; }
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const payload = { customerName:fields.customerName.trim(), phone:fields.phone.trim(), pickupAt:fields.pickupAt, notes:fields.notes.trim(),
      items:lines().map(line => ({ id:line.id, quantity:line.quantity, priceCents:line.dish.priceCents })) };
    const fingerprint = JSON.stringify(payload);
    if (pending?.fingerprint !== fingerprint) pending = { fingerprint, key:crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}` };
    storage.set('m168-pending',pending); payload.idempotencyKey = pending.key;
    submitting = true; $('#submit-order').disabled = true; $('#submit-order').textContent = 'Invio in corso…'; $('#checkout-error').textContent = '';
    try {
      const data = await api('/api/orders',{ method:'POST', body:JSON.stringify(payload) });
      lastOrder = { id:data.order.id, token:data.token }; storage.set('m168-last-order',lastOrder);
      pending = null; storage.set('m168-pending',null); cart = []; saveCart();
      $('#show-last-order').hidden = false; $('#checkout-dialog').close(); $('#checkout-form').reset();
      renderOrder(data.order); $('#status-dialog').showModal();
    } catch (error) {
      if (error.status === 409) { await loadMenu({ notify:true }); refreshCheckout(); }
      $('#checkout-error').textContent = error.message || 'Invio non riuscito. Riprova con gli stessi dati: il tuo ordine non verrà duplicato.';
    } finally { submitting = false; $('#submit-order').disabled = false; $('#submit-order').textContent = 'Invia ordine'; }
  });
  document.addEventListener('click',event => {
    const reviewLink = event.target.closest('#review-send-sms, #review-send-whatsapp');
    if (reviewLink && liveRequired && (!ready() || Date.now() > reviewUntil)) { event.preventDefault(); reviewMessage(reviewLink.id === 'review-send-whatsapp' ? 'whatsapp' : 'sms'); return; }
    const messageLink = event.target.closest('[data-send-sms], [data-send-whatsapp]');
    if (messageLink && liveRequired) { event.preventDefault(); reviewMessage(messageLink.hasAttribute('data-send-whatsapp') ? 'whatsapp' : 'sms'); return; }
    const button = event.target.closest('button'); if (!button || button.disabled) return;
    if (button.hasAttribute('data-close')) { if (submitting) return toast('Attendi il completamento dell’invio.'); button.closest('dialog').close(); }
    if (button.dataset.category) { category = button.dataset.category; shown = 24; document.querySelectorAll('[data-category]').forEach(item => { item.classList.toggle('active',item.dataset.category === category); item.setAttribute('aria-pressed',String(item.dataset.category === category)); }); renderDishes(); }
    if (button.dataset.add) {
      const dish = menu.items.find(item => item.id === button.dataset.add); if (!canOrder() || !valid(dish)) return;
      const existing = cart.find(line => line.id === dish.id);
      if (cart.reduce((n,l) => n+l.quantity,0) >= 100) return toast('Per ordini più grandi contatta il ristorante.');
      if (existing) { if (existing.quantity >= 20) return; existing.quantity++; } else { if (cart.length >= 60) return toast('Massimo 60 piatti diversi per ordine.'); cart.push({ id:dish.id,quantity:1 }); }
      saveCart(); toast(`${dish.name} aggiunto`);
    }
    if (button.dataset.quantity) { const line = cart.find(line => line.id === button.dataset.quantity); if (line) { if (Number(button.dataset.delta) > 0 && cart.reduce((n,l) => n+l.quantity,0) >= 100) return toast('Per ordini più grandi contatta il ristorante.'); line.quantity = Math.min(20,line.quantity+Number(button.dataset.delta)); cart = cart.filter(line => line.quantity > 0); saveCart(); } }
    if (button.dataset.remove) { cart = cart.filter(line => line.id !== button.dataset.remove); saveCart(); }
    if (button.dataset.action === 'more') { shown += 24; renderDishes(); }
    if (button.dataset.action === 'checkout') checkout();
    if (button.dataset.action === 'reconnect') loadMenu({ notify:true });
    if (button.dataset.action === 'copy-order') copyOrder();
  });
  $('#dish-search').addEventListener('input',event => { search = event.target.value; shown = 24; renderDishes(); });
  $('#only-orderable').addEventListener('change',() => { shown = 24; renderDishes(); });
  $('#mobile-cart-button').addEventListener('click',() => $('#cart-dialog').showModal());
  $('#show-last-order').hidden = smsMode || !lastOrder;
  $('#show-last-order').addEventListener('click',showOrder); $('#refresh-order').addEventListener('click',track);
  $('#checkout-dialog').addEventListener('cancel',event => { if (submitting) event.preventDefault(); });
  document.addEventListener('visibilitychange',() => { if (!document.hidden && !submitting) { loadMenu({ notify:true }); if (!smsMode && $('#status-dialog').open) track(); } });
  if (!smsMode) setInterval(() => { if (!document.hidden && $('#status-dialog').open) track(); },30000);
  if (liveRequired) setInterval(() => { if (!document.hidden && !submitting) loadMenu({notify:true}); },30000);
  if ('IntersectionObserver' in window) new IntersectionObserver(entries => { catalogueVisible = entries[0].isIntersecting; $('#mobile-cart-button').hidden = !cart.length && !catalogueVisible; }).observe($('#ordina'));
  else { catalogueVisible = true; }
  renderCategories(); renderDishes(); renderCart(); loadMenu();
})();
