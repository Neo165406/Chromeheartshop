// js/cart.js
// Shared cart logic for FASHIONISTA — localStorage-backed so it persists
// across index.html and shop.html without a backend. Import the pieces
// you need; renderCartDrawer()/updateCartBadge() expect the drawer
// markup (#cartItems, #cartTotal, #cartCheckoutBtn, #cartBadge) to
// already be on the page.

// Every page that uses the cart also gets the shared site footer (js/footer.js).
import './footer.js';
import { trackMetaEvent } from './meta-pixel.js';
// ...and the working menu-drawer product search (js/search.js). Loaded dynamically so a
// problem in search can never break the cart or the rest of the page.
import('./search.js').catch((e)=>console.error('Search failed to load:', e));

// Layout safety net, shared by every page that loads the cart.
// Cause of the "menu cut off on the right" bug: scroll-reveal elements start shifted
// 46px sideways (.reveal.from-right), which made the page wider than the phone screen;
// the slide-in menu is pinned to the page's right edge, so it slid in partly off-screen.
// Clipping sideways overflow fixes it for good (overflow-x:clip keeps the sticky header working).
(function injectLayoutFix(){
  try{
    if(document.getElementById('layout-fix')) return;
    const st = document.createElement('style');
    st.id = 'layout-fix';
    st.textContent = `
      @supports (overflow-x:clip){
        html{overflow-x:hidden;}
        body{overflow-x:clip;}
      }
      section,footer{overflow-x:clip;}
      nav.drawer{max-width:100vw;height:100vh;height:100dvh;overscroll-behavior:contain;}
      .tiles{grid-template-columns:repeat(3,minmax(0,1fr));}
      .tile{min-width:0;}
    `;
    document.head.appendChild(st);
  }catch(e){ console.error('Layout fix failed:', e); }
})();

const CART_KEY = 'argentum_cart';
const WA_NUMBER = '8801759406602';

// A cart line is identified by product id + size (so M and L of the same
// product are separate lines). Older cart entries without a key fall back to id.
export function itemKey(c){ return c.key || c.id; }

export function getCart(){
  try{
    const raw = JSON.parse(localStorage.getItem(CART_KEY));
    if(!Array.isArray(raw)) return [];
    // Ignore broken/leftover entries so they can never inflate the badge count
    return raw.filter(c=>c && c.id && Number.isFinite(Number(c.qty)) && Number(c.qty) > 0);
  }
  catch(e){ return []; }
}
function saveCart(cart){
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartBadge();
}
export function addToCart(item, shouldTrackMeta = true, eventQuantity = 1){
  const cart = getCart();
  const key = item.size ? `${item.id}__${item.size}` : item.id;
  const existing = cart.find(c=>itemKey(c)===key);
  if(existing){ existing.qty += 1; }
  else { cart.push({...item, key, qty:1}); }
  saveCart(cart);
  renderCartDrawer();
  if(shouldTrackMeta) trackMetaEvent('AddToCart', {
    content_ids: [String(item.id)],
    content_type: 'product',
    contents: [{ id: String(item.id), quantity: Math.max(1, Number(eventQuantity) || 1), item_price: Math.max(0, Number(item.price) || 0) }],
    value: Math.max(0, Number(item.price) || 0) * Math.max(1, Number(eventQuantity) || 1),
    currency: 'BDT'
  });
}
export function removeFromCart(key){
  saveCart(getCart().filter(c=>itemKey(c)!==key));
  renderCartDrawer();
}
export function updateQty(key, qty){
  const cart = getCart();
  const item = cart.find(c=>itemKey(c)===key);
  if(item){ item.qty = Math.max(1, qty); }
  saveCart(cart);
  renderCartDrawer();
}
export function cartTotal(){
  return getCart().reduce((sum,c)=>sum + c.price*c.qty, 0);
}
export function cartCount(){
  return getCart().reduce((sum,c)=>sum + Number(c.qty), 0);
}
export function updateCartBadge(){
  const badge = document.getElementById('cartBadge');
  if(!badge) return;
  const count = cartCount();
  badge.textContent = count;
  badge.style.display = count>0 ? 'flex' : 'none';
}

export function renderCartDrawer(){
  const list = document.getElementById('cartItems');
  const totalEl = document.getElementById('cartTotal');
  const checkoutBtn = document.getElementById('cartCheckoutBtn');
  if(!list) return;
  const cart = getCart();
  if(cart.length===0){
    list.innerHTML = '<p style="color:var(--text-dim);font-size:12.5px;padding:24px 0;text-align:center;">Your cart is empty.</p>';
    if(totalEl) totalEl.textContent = 'BDT 0';
    if(checkoutBtn){ checkoutBtn.style.pointerEvents='none'; checkoutBtn.style.opacity=0.4; }
    return;
  }
  list.innerHTML = cart.map(c=>`
    <div class="cart-item" data-id="${itemKey(c)}">
      <div class="ci-media">${c.imageUrl?`<img src="${c.imageUrl}">`:''}</div>
      <div class="ci-info">
        <h4>${c.name}</h4>
        <p>BDT ${c.price}${c.size?` · Size ${c.size}`:''}</p>
        <div class="ci-qty">
          <button class="qty-btn" data-action="dec">−</button>
          <span>${c.qty}</span>
          <button class="qty-btn" data-action="inc">+</button>
        </div>
      </div>
      <button class="ci-remove" data-action="remove" aria-label="Remove">✕</button>
    </div>`).join('');
  if(totalEl) totalEl.textContent = `BDT ${cartTotal()}`;
  if(checkoutBtn){ checkoutBtn.style.pointerEvents='auto'; checkoutBtn.style.opacity=1; }

  list.querySelectorAll('.cart-item').forEach(el=>{
    const id = el.dataset.id;
    const item = cart.find(c=>itemKey(c)===id);
    el.querySelector('[data-action="inc"]').addEventListener('click', ()=>updateQty(id, item.qty+1));
    el.querySelector('[data-action="dec"]').addEventListener('click', ()=>{
      if(item.qty<=1) removeFromCart(id); else updateQty(id, item.qty-1);
    });
    el.querySelector('[data-action="remove"]').addEventListener('click', ()=>removeFromCart(id));
  });
}

export function clearCart(){
  saveCart([]);
  renderCartDrawer();
}

export function checkoutWhatsApp(){
  const cart = getCart();
  if(cart.length===0) return;
  const lines = cart.map(c=>`• ${c.name}${c.size?` (Size ${c.size})`:''} x${c.qty} — BDT ${c.price*c.qty}`).join('\n');
  const msg = `Hi! I'd like to order:\n${lines}\n\nTotal: BDT ${cartTotal()}`;
  window.open(`https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(msg)}`, '_blank');
}

// Instant single-item order, bypassing the cart — used by "Buy Now".
export function buyNowWhatsApp(item, qty=1){
  const msg = `Hi! I'd like to buy:\n• ${item.name}${item.size?` (Size ${item.size})`:''} x${qty} — BDT ${item.price*qty}\n\nTotal: BDT ${item.price*qty}`;
  window.open(`https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(msg)}`, '_blank');
}

export function showToast(msg){
  let t = document.getElementById('toast');
  if(!t){
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(()=>t.classList.remove('show'), 1800);
}

// Wires up "Add to Cart" and "Buy Now" buttons inside a container via
// event delegation, so it works even for cards rendered after Firestore
// data loads.
export function wireAddToCart(containerId){
  const el = document.getElementById(containerId);
  if(!el) return;
  el.addEventListener('click', (e)=>{
    const addBtn = e.target.closest('.add-cart-btn');
    if(addBtn){
      addToCart({
        id: addBtn.dataset.id,
        name: addBtn.dataset.name,
        price: Number(addBtn.dataset.price),
        imageUrl: addBtn.dataset.image || null
      });
      showToast(`Added "${addBtn.dataset.name}" to cart`);
      return;
    }
    const buyBtn = e.target.closest('.buy-now-btn');
    if(buyBtn){
      addToCart({
        id: buyBtn.dataset.id,
        name: buyBtn.dataset.name,
        price: Number(buyBtn.dataset.price),
        imageUrl: buyBtn.dataset.image || null
      });
      // Buy Now goes straight to checkout — no need to open the cart
      // drawer and make the shopper click a second "Checkout" button.
      window.location.href = 'checkout.html';
    }
  });
}

// Keep the badge + drawer in sync with the real cart. Without this, a page
// restored from the browser's back/forward cache (e.g. pressing Back from
// checkout after removing items) or another open tab keeps showing the old count.
function syncCartUI(){
  updateCartBadge();
  renderCartDrawer();
}
window.addEventListener('pageshow', syncCartUI);
window.addEventListener('storage', (e)=>{ if(e.key === CART_KEY || e.key === null) syncCartUI(); });
document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) syncCartUI(); });

updateCartBadge();
