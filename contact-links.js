// Shared, side-effect-free message builders. Creating a link does not send anything.
(() => {
  const phone = '+393425751557';
  const money = cents => new Intl.NumberFormat('it-IT', { style:'currency', currency:'EUR' }).format(cents / 100);
  function orderText(items) {
    const total = items.reduce((sum,item) => sum + item.priceCents * item.quantity,0);
    return [
      'Milano 168 - Richiesta asporto', '',
      ...items.map(item => `${item.quantity} x N.${item.code} ${item.name} - ${money(item.priceCents * item.quantity)}`),
      '', `Totale: ${money(total)}`, 'Orario di ritiro: da concordare.',
      'Pagamento al ritiro.', 'Attendo la conferma del ristorante, grazie.',
    ].join('\n');
  }
  function smsLink(text, device = globalThis.navigator || {}) {
    const ios = /iPad|iPhone|iPod/.test(device.userAgent || '') || (device.platform === 'MacIntel' && device.maxTouchPoints > 1);
    return `sms:${phone}${ios ? '&' : '?'}body=${encodeURIComponent(text)}`;
  }
  function whatsappLink(text) { return `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(text)}`; }
  globalThis.MilanoContact = Object.freeze({ phone, orderText, smsLink, whatsappLink });
})();
