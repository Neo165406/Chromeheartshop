// js/meta-pixel.js — safe Meta Pixel event helper for FASHIONISTA.
export function trackMetaEvent(name, params = {}, eventId){
  try{
    if(typeof window.fbq !== 'function') return false;
    if(eventId) window.fbq('track', name, params, { eventID: String(eventId) });
    else window.fbq('track', name, params);
    return true;
  }catch(error){
    console.warn('Meta Pixel event failed:', name, error);
    return false;
  }
}
export function productContents(items){
  return (Array.isArray(items) ? items : []).filter(item => item && item.id).map(item => ({
    id: String(item.id),
    quantity: Math.max(1, Number(item.qty) || 1),
    item_price: Math.max(0, Number(item.price) || 0)
  }));
}