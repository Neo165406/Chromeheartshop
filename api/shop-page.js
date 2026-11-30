// api/shop-page.js — Server-renders shop.html so the grid arrives with
// real product cards already visible instead of a blank page that only
// filled in once client-side JS finished fetching every product from
// Firestore. Also bakes in the right per-category SEO tags server-side.
//
// The static template lives at templates/shop.html (not at the public
// path) so this function is what actually serves the shop URLs. Reached via
// the rewrites in vercel.json: /shop, /clothing, /accessories and /glasses (the
// last three pass ?category=), plus /bracelets, /rings, /bandanas and
// /chrome-heart-chains (?scope=). Reads Firestore's
// public REST API directly (same public web key already used client-side —
// firestore.rules already allows public read on /products, same access level
// the storefront pages themselves have).
//
// Sub-category landing pages (/bracelets, /rings, /bandanas, /chrome-heart-chains)
// reuse the shop template and add their own title, description, H1, intro,
// supporting copy, internal links and JSON-LD (see SCOPE_PAGES below).

const fs = require('fs');
const path = require('path');
const { productPath } = require('./_urls');

const FIREBASE_API_KEY = 'AIzaSyC_Fgdc_JlFlrPwByNQIa3e-MMGmoRXRWE'; // public web key (same as js/firebase-config.js)
const PROJECT_ID = 'argentum-3709f';
const SITE = 'https://fashion1sta.com';

// Search-engine crawlers. If the product data genuinely can't be fetched for a
// sub-category landing page, they get a 503 (try again later) instead of a
// thin 200 page — same policy as api/home-page.js.
const CRAWLER_UA = /googlebot|google-inspectiontool|googleother|adsbot-google|bingbot|duckduckbot|yandexbot|baiduspider/i;

// ---------- Firestore REST "fields" -> plain JS value ----------
function fsValue(v){
  if(v == null) return null;
  if('stringValue' in v) return v.stringValue;
  if('integerValue' in v) return Number(v.integerValue);
  if('doubleValue' in v) return Number(v.doubleValue);
  if('booleanValue' in v) return v.booleanValue;
  if('arrayValue' in v) return (v.arrayValue.values || []).map(fsValue);
  if('mapValue' in v) return fsFields(v.mapValue.fields || {});
  return null;
}
function fsFields(fields){
  const out = {};
  for(const k in fields) out[k] = fsValue(fields[k]);
  return out;
}

async function listCollection(name){
  const docs = [];
  let pageToken = '';
  do{
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/${name}?pageSize=300&key=${FIREBASE_API_KEY}`
      + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const r = await fetch(url);
    if(!r.ok) throw new Error(`Firestore list(${name}) failed: ${r.status}`);
    const j = await r.json();
    (j.documents || []).forEach(doc => {
      docs.push({ id: doc.name.split('/').pop(), ...fsFields(doc.fields || {}) });
    });
    pageToken = j.nextPageToken || '';
  } while(pageToken);
  return docs;
}

function esc(s){
  return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Replaces the content="" or href="" value of a tag identified by id="ID",
// regardless of attribute order or exactly what the old value was — more
// robust than matching full tag text, which breaks the moment anyone edits
// the template's existing copy.
function setAttrById(html, id, attr, value){
  const re = new RegExp(`(<[^>]*\\bid="${id}"[^>]*\\s${attr}=")[^"]*(")`);
  return html.replace(re, (m, p1, p2) => p1 + value.replace(/\$/g, '$$$$') + p2);
}
function setTextById(html, id, tag, text){
  const re = new RegExp(`(<${tag}[^>]*\\bid="${id}"[^>]*>)[^<]*(</${tag}>)`);
  return html.replace(re, (m, p1, p2) => p1 + text.replace(/\$/g, '$$$$') + p2);
}

// Title / description / social tags / canonical, written server-side.
function applySeoHead(html, seo, url){
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(seo.title)}</title>`);
  html = setAttrById(html, 'metaDesc', 'content', esc(seo.desc));
  html = setAttrById(html, 'ogTitle', 'content', esc(seo.title));
  html = setAttrById(html, 'ogDescription', 'content', esc(seo.desc));
  html = setAttrById(html, 'ogUrl', 'content', esc(url));
  html = setAttrById(html, 'twitterTitle', 'content', esc(seo.title));
  html = setAttrById(html, 'twitterDescription', 'content', esc(seo.desc));
  html = setAttrById(html, 'canonicalLink', 'href', esc(url));
  return html;
}

function glassesSVG(){return `<svg viewBox="0 0 100 46" fill="none"><circle cx="26" cy="23" r="19" stroke="url(#sg1)" stroke-width="2.5"/><circle cx="74" cy="23" r="19" stroke="url(#sg1)" stroke-width="2.5"/><line x1="45" y1="23" x2="55" y2="23" stroke="url(#sg1)" stroke-width="2.5"/><line x1="7" y1="16" x2="0" y2="11" stroke="url(#sg1)" stroke-width="2.5" stroke-linecap="round"/><line x1="93" y1="16" x2="100" y2="11" stroke="url(#sg1)" stroke-width="2.5" stroke-linecap="round"/><defs><linearGradient id="sg1" x1="0" y1="0" x2="100" y2="46"><stop offset="0%" stop-color="#6b6f76"/><stop offset="55%" stop-color="#f2f4f7"/><stop offset="100%" stop-color="#b8bcc4"/></linearGradient></defs></svg>`;}
function crossSVG(){return `<svg viewBox="0 0 60 60" fill="none"><path d="M30 6 L30 54 M12 24 L48 24" stroke="url(#sg3)" stroke-width="4" stroke-linecap="round"/><defs><linearGradient id="sg3" x1="0" y1="0" x2="60" y2="60"><stop offset="0%" stop-color="#6b6f76"/><stop offset="55%" stop-color="#f2f4f7"/><stop offset="100%" stop-color="#b8bcc4"/></linearGradient></defs></svg>`;}
function chainSVG(){return `<svg viewBox="0 0 90 50" fill="none"><ellipse cx="22" cy="25" rx="14" ry="9" stroke="url(#sg4)" stroke-width="2.2"/><ellipse cx="46" cy="25" rx="14" ry="9" stroke="url(#sg4)" stroke-width="2.2"/><ellipse cx="70" cy="25" rx="14" ry="9" stroke="url(#sg4)" stroke-width="2.2"/><defs><linearGradient id="sg4" x1="0" y1="0" x2="90" y2="50"><stop offset="0%" stop-color="#6b6f76"/><stop offset="55%" stop-color="#f2f4f7"/><stop offset="100%" stop-color="#b8bcc4"/></linearGradient></defs></svg>`;}
function iconFor(type){
  if(type==="glasses") return glassesSVG();
  if(type==="chain") return chainSVG();
  return crossSVG();
}

function cardMarkup(p, i, eager){
  const outOfStock = p.stock === 0;
  const imgAttrs = eager
    ? (i === 0 ? ' fetchpriority="high"' : '')
    : ' loading="lazy" decoding="async"';
  // Serve product-card images from the store's own domain so crawlers don't depend on third-party image-host access.
  const cardImage = p.imageUrl ? `/product-image/${encodeURIComponent(p.id)}.jpg` : '';
  const media = cardImage
    ? `<img src="${esc(cardImage)}" alt="${esc(p.name)} ${esc(p.category || 'product')} product photo | FASHIONISTA"${imgAttrs} style="width:100%;height:100%;object-fit:contain;${outOfStock?'opacity:0.4;':''}">`
    : iconFor(p.iconType);
  const dir = i % 2 === 0 ? 'from-left' : 'from-right';
  const delay = (i % 4) * 0.08;
  const discount = p.was ? Math.round((1 - p.price/p.was) * 100) : 0;
  const soldText = p.sold ? `${p.sold >= 1000 ? (p.sold/1000).toFixed(1).replace('.0','')+'k' : p.sold} sold` : '';
  const actionsHtml = outOfStock
    ? `<button class="order" disabled style="opacity:0.5;cursor:not-allowed;flex:1;">Out of Stock</button>`
    : `<button class="order add-cart-btn" data-id="${esc(p.id)}" data-name="${esc(p.name)}" data-price="${p.price}" data-image="${esc(p.imageUrl||'')}">Add to Cart</button>
       <button class="order buy-now-btn" data-id="${esc(p.id)}" data-name="${esc(p.name)}" data-price="${p.price}" data-image="${esc(p.imageUrl||'')}">Buy Now</button>`;
  return `
    <div class="card reveal ${dir}" style="transition-delay:${delay}s">
      <a href="${esc(productPath(p))}" class="card-link">
        <div class="frame">
          ${discount>0 && !outOfStock ? `<span class="discount-badge">-${discount}%</span>` : ''}
          ${outOfStock ? `<span class="discount-badge" style="background:var(--text-dim);">Out of Stock</span>` : ''}
          <button class="fav-btn" data-id="${esc(p.id)}" data-name="${esc(p.name)}" data-price="${p.price}" data-image="${esc(p.imageUrl||'')}" aria-label="Save"></button>
          ${media}
        </div>
        <h3>${esc(p.name)}</h3>
      </a>
      <div class="price"><span class="now">BDT ${p.price}</span>${p.was?`<span class="was">BDT ${p.was}</span>`:''}</div>
      ${soldText ? `<p class="sold-text">${esc(soldText)}</p>` : ''}
      <div class="card-actions">
        ${actionsHtml}
      </div>
    </div>`;
}

const CATEGORY_SEO = {
  "New In": { title: "Fashionista BD New Arrivals | Y2K Accessories", desc: "Discover new Y2K accessories and streetwear at FASHIONISTA in Bangladesh. Browse current products and prices, with cash on delivery nationwide.", h1: "New Y2K Accessories and Streetwear", intro: "Discover recently added glasses, accessories and streetwear at FASHIONISTA. Compare current product photos, BDT prices and stock status before choosing a style.", faq: ["What is new at FASHIONISTA?", "How do I check product prices?", "Can I pay cash on delivery?"] },
  "Glasses": { title: "Glasses in Bangladesh | Styles & Prices | FASHIONISTA", desc: "Browse glasses in Bangladesh at FASHIONISTA. Compare available frame photos, visible designs and current BDT prices, with cash on delivery nationwide.", h1: "Glasses in Bangladesh", intro: "Browse the glasses currently listed at FASHIONISTA. Compare each listing’s current BDT price, product photos, visible frame shape and colour, and stock status before ordering. Use the product page for exact design details; do not assume lens type or fit from appearance.", faq: ["Where can I buy glasses in Bangladesh?", "How can I compare available glasses styles and prices?", "How do I check whether a glasses style is in stock?"] },
  "Accessories": { title: "Men’s Y2K Accessories in Bangladesh | FASHIONISTA", desc: "Shop men’s Y2K accessories in Bangladesh at FASHIONISTA: bracelets, chain necklaces and bandanas. See BDT prices and cash on delivery nationwide.", h1: "Men’s Chain Necklaces and Y2K Accessories", intro: "Browse chain necklaces, bracelets and bandanas for men’s Y2K and streetwear outfits. Compare product photos, current BDT prices and stock before ordering.", faq: ["What is the chain necklace price in Bangladesh?", "Can I find Chrome Heart-style chains?", "Can I pay cash on delivery?"] },
  "Clothing": { title: "Raglan T-Shirts & Streetwear Clothing in Bangladesh | FASHIONISTA", desc: "Browse raglan T-shirts, long sleeve shirts and casual streetwear at FASHIONISTA Bangladesh. Check product photos, available sizes and current BDT prices, with cash on delivery nationwide.", h1: "Raglan T-Shirts, Long Sleeve Shirts and Streetwear", intro: "Browse raglan T-shirts, raglan sleeve T-shirts, full sleeve T-shirts and casual streetwear at FASHIONISTA. Compare the raglan T-shirt price in Bangladesh, product photos, available sizes and current BDT prices on each listing. Check the stated sleeve design and size information before ordering.", faq: ["Where can I buy raglan T-shirts in Bangladesh?", "What is the raglan T-shirt price in Bangladesh?", "How can I check long sleeve T-shirt sizes?"] }
};

const CATEGORY_HEADINGS = {
  "New In": "New Arrivals in Bangladesh",
  "Glasses": "Glasses in Bangladesh",
  "Accessories": "Men’s Chain Necklaces and Y2K Accessories",
  "Clothing": "T-Shirts, Raglan Shirts and Streetwear in Bangladesh"
};
const CATEGORY_SUBHEADINGS = {
  "New In": "Recently added glasses, accessories and streetwear",
  "Glasses": "Compare available frame styles, photos and current BDT prices",
  "Accessories": "Explore bracelets, bandanas and chain necklaces for Y2K and streetwear looks",
  "Clothing": "Compare T-shirts and raglan long sleeve styles with current BDT prices"
};

// Clean public path for each category. Categories not listed here (New In)
// keep using the ?category= query on /shop.
const CATEGORY_PATHS = {
  "Glasses": "/glasses",
  "Clothing": "/clothing",
  "Accessories": "/accessories"
};

function categoryPath(name){
  return Object.prototype.hasOwnProperty.call(CATEGORY_PATHS, name)
    ? CATEGORY_PATHS[name]
    : `/shop?category=${encodeURIComponent(name)}`;
}

function seoForCategory(name){
  return Object.prototype.hasOwnProperty.call(CATEGORY_SEO, name) ? CATEGORY_SEO[name] : null;
}

// =====================================================================
// Sub-category landing pages: /bracelets, /rings, /bandanas and /chrome-heart-chains
// =====================================================================
// A product belongs to a landing page when its Firestore `subcategory` field
// matches one of `aliases` (case-insensitive, trimmed) — the same field the
// shop's filter drawer uses. Nothing here is guessed from product names.
//
// Copy rules: no claims about materials, authenticity, sizing, reviews or
// delivery times beyond what the site already states (see shipping.html and
// return-policy.html). The "highlights" blocks are generated from the real
// product names/descriptions and only appear when at least one product
// actually mentions the term. Third-party brand names are not used in body
// copy; the one exception is the /chrome-heart-chains page, whose title and H1
// use the name by the store owner's choice (it makes no claim that the
// products are official or authentic).
const SCOPE_PAGES = {
  bracelets: {
    path: '/bracelets',
    label: 'Bracelets',
    aliases: ['bracelets', 'bracelet'],
    title: 'Bracelet for Men in Bangladesh | Price in BD | FASHIONISTA',
    desc: 'Shop bracelets for men in Bangladesh at FASHIONISTA. Compare designs, product details and current bracelet prices in BDT, with cash on delivery nationwide.',
    h1: 'Bracelet for Men in Bangladesh',
    sub: 'Compare men’s bracelet styles and current prices in Bangladesh',
    intro: [
      'Looking for a bracelet for men in Bangladesh? Browse men’s bracelets at FASHIONISTA and compare product photos, current BDT prices and stock status. Check each listing for its stated design, colour and material details before ordering.',
      'Use the product listings to compare bracelet price in BD, including any silver, gold-tone or stainless-steel descriptions that are explicitly provided for an item. Pay cash on delivery anywhere in Bangladesh.'
    ],
    highlights: [
      { heading: 'Silver cross bracelets', text: 'These listings mention both silver and a cross design in their name or description:', test: s => /cross/i.test(s) && /silver/i.test(s) },
      { heading: 'Cross bracelets', text: 'These listings mention a cross design in their name or description:', test: s => /cross/i.test(s) && !/silver/i.test(s) },
      { heading: 'Gothic bracelets', text: 'These listings describe themselves as gothic:', test: s => /goth/i.test(s) }
    ],
    sections: [
      { h: 'Men’s bracelet price in Bangladesh', p: [
        'The bracelet price in BD depends on the individual design and the details shown on its product page. Compare bracelet designs for men by checking each listing’s photos, current BDT price, stock and stated finish. If you are searching bracelet BD or bracelet price in Bangladesh, use the live listing for the exact amount. Silver, gold-tone and stainless-steel searches apply only where that finish or material is explicitly stated; do not infer it from appearance.'
      ]},
      { h: 'How to choose a bracelet for men', p: [
        'Compare the product photos, design, colour and any available material or fit information. Whether you search for a bracelet for men, bracelet for man or a specific silver or gold-tone style, check the individual product description before ordering. Message us through the <a href="/contact">contact page</a> if you need clarification.'
      ]},
      { h: 'Chrome Heart-style bracelets', p: [
        'Explore the <a href="/product/chrome-heart-bracelet">Chrome Heart-style bracelet</a> and <a href="/product/chrome-heart-bracelet-2">another bracelet design</a> in our catalogue. Compare the product photos, exact motifs, current BDT prices and stock status; the listings describe fashion-inspired styles and do not claim official brand affiliation.'
      ]},
      { h: 'Styling a men’s bracelet', p: [
        'Wear a bracelet on its own for a clean everyday look, or pair it with a watch or another bracelet for a layered streetwear outfit. Choose a design that works with your usual clothing and check its product details before ordering. Chain necklaces from the wider <a href="/accessories">accessories range</a> are an easy match.'
      ]},
      { h: 'Ordering bracelets in Bangladesh', p: [
        'We deliver across Bangladesh and every order is cash on delivery, so you pay the courier when the parcel arrives. Delivery charges depend on whether you are inside or outside Dhaka; the <a href="/shipping">shipping info page</a> lists the current charges and timelines. After checkout we confirm your order on WhatsApp. If an item arrives damaged or incorrect, our <a href="/return-policy">return and exchange policy</a> explains what to do.'
      ]}
    ],
    related: [
      { href: '/bandanas', text: 'Bandanas' },
      { href: '/chrome-heart-chains', text: 'Chrome Heart Chains' },
      { href: '/glasses', text: 'Glasses' },
      { href: '/accessories', text: 'All accessories' },
      { href: '/shop', text: 'Shop everything' }
    ]
  },
  rings: {
    path: '/rings',
    label: 'Rings',
    aliases: ['rings', 'ring'],
    title: 'Rings for Men in Bangladesh | Ring Price & Designs | FASHIONISTA',
    desc: 'Explore ring designs and current ring prices in Bangladesh at FASHIONISTA. Check available styles, product details and stock before ordering.',
    h1: 'Rings for Men in Bangladesh',
    sub: 'Explore available ring styles, designs and current prices in Bangladesh',
    intro: [
      'Looking for rings for men in Bangladesh? Browse the ring styles currently listed at FASHIONISTA and compare product photos, design details, current BDT prices and stock before ordering. Availability may change, so use the live listings for current options.',
      'Searches such as rings price in Bangladesh, rings BD, silver rings for men and rings for women or boys describe different shopping intents; check each product listing for its actual design, finish and intended fit rather than assuming a material or audience.'
    ],
    highlights: [
      { heading: 'Silver rings', text: 'These listings mention silver in their name or description:', test: s => /silver/i.test(s) },
      { heading: 'Gothic rings', text: 'These listings mention gothic or gothic-inspired styling:', test: s => /goth/i.test(s) }
    ],
    sections: [
      { h: 'How to choose a ring', p: [
        'Review each product photo and description for the design, finish and any available sizing information. Ring sizes and fit can vary, so check the product details and contact us through the <a href="/contact">contact page</a> if you need clarification before ordering.'
      ]},
      { h: 'Styling fashion rings', p: [
        'A single ring adds a small detail to a minimal outfit, while stacking rings can create a stronger streetwear or gothic look. Silver-tone rings can pair with bracelets, chain necklaces and dark everyday basics.'
      ]},
      { h: 'Ordering rings in Bangladesh', p: [
        'Place your order online and pay the courier in cash when the parcel arrives. Delivery charges depend on whether you are inside or outside Dhaka; see the <a href="/shipping">shipping information</a> for current details. Our <a href="/return-policy">return and exchange policy</a> explains what to do if an item arrives damaged or incorrect.'
      ]}
    ],
    related: [
      { href: '/bracelets', text: 'Bracelets' },
      { href: '/bandanas', text: 'Bandanas' },
      { href: '/chrome-heart-chains', text: 'Chrome Heart Chains' },
      { href: '/glasses', text: 'Glasses' },
      { href: '/accessories', text: 'All accessories' },
      { href: '/shop', text: 'Shop everything' }
    ]
  },
  bandanas: {
    path: '/bandanas',
    label: 'Bandanas',
    aliases: ['bandana', 'bandanas'],
    title: 'Bandana Price in Bangladesh | Red, Green & Pink | FASHIONISTA',
    desc: 'Shop red, green and pink bandanas in Bangladesh at FASHIONISTA. Compare current BDT prices, prints and stock, with cash on delivery nationwide.',
    h1: 'Shop Bandanas in Bangladesh',
    sub: 'Compare red, green and pink bandanas with current BDT prices',
    intro: [
      'Browse red, green and pink bandanas at FASHIONISTA in Bangladesh. Compare product photos, current BDT prices and stock status before ordering. If you are looking for a bandana for men in BD, compare the available colours and prints in the live listings.',
      'Compare bandana prices in Bangladesh using the live BDT prices and stock shown on each product page. Check the red bandana price, green bandana price and pink bandana price before choosing a colour. Style your bandana as a headband, neck scarf or bag accessory, then order with cash on delivery across Bangladesh.'
    ],
    highlights: [
      { heading: 'Printed bandanas', text: 'These listings mention a print, paisley or pattern in their name or description:', test: s => /print|paisley|pattern/i.test(s) },
      { heading: 'Gothic bandanas', text: 'These listings describe themselves as gothic:', test: s => /goth/i.test(s) },
      { heading: 'Streetwear bandanas', text: 'These listings mention streetwear in their name or description:', test: s => /street/i.test(s) }
    ],
    sections: [
      { h: 'Bandana for men in BD', p: [
        'A bandana can be styled as a headband, neck scarf, wrist accent or bag accessory. Men shopping for a bandana in Bangladesh can compare the red, green and pink options shown in this collection. Check each product photo for the exact colour and print rather than assuming every style has the same pattern.'
      ]},
      { h: 'Ways to wear a bandana', p: [
        'Folded into a band and tied at the back, it works as a headband. Knotted loosely at the front, it becomes a neck scarf. You can also tie it at your waist, hook it onto a belt loop or jeans, or knot it around a wrist or bag strap for a small pop of colour.'
      ]},
      { h: 'Bandana price in Bangladesh', p: [
        'Looking for bandana prices in Bangladesh? FASHIONISTA lists red, green and pink styles with the current BDT price and stock shown on each product page. Compare the <a href=\\"/product/red-bandana\\">red bandana</a>, <a href=\\"/product/green-bandana\\">green bandana</a> and <a href=\\"/product/pink-bandana\\">pink bandana</a> listings to choose the colour that suits your outfit. Prices and availability can change, so use the live product listings for the latest details.'
      ]},
      { h: 'Choosing and styling a bandana', p: [
        'Compare the product photos and descriptions to check each colour and pattern. Fold a bandana as a headband, wear it as a neck scarf, or tie it to a bag strap for a streetwear accent. Darker graphic designs suit gothic outfits, while brighter colours add contrast to an all-black look.'
      ]},
      { h: 'Ordering bandanas in Bangladesh', p: [
        'Place your order and pay the courier in cash when the parcel reaches you. Delivery charges are different inside and outside Dhaka, and the <a href="/shipping">shipping info page</a> has the current charges and timelines. We confirm each order with you on WhatsApp after checkout. Our <a href="/return-policy">return and exchange policy</a> covers damaged or incorrect items.'
      ]}
    ],
    related: [
      { href: '/bracelets', text: 'Bracelets' },
      { href: '/chrome-heart-chains', text: 'Chrome Heart Chains' },
      { href: '/glasses', text: 'Glasses' },
      { href: '/accessories', text: 'All accessories' },
      { href: '/shop', text: 'Shop everything' }
    ]
  },
  chains: {
    path: '/chrome-heart-chains',
    label: 'Chrome Heart Chains',
    aliases: ['chain', 'chains'],
    title: 'Y2K Chain Necklace for Men in Bangladesh | FASHIONISTA',
    desc: 'Shop Y2K chain necklaces for men in Bangladesh at FASHIONISTA. Compare available styles and BDT prices, with cash on delivery nationwide.',
    h1: 'Y2K Chain Necklaces for Men in Bangladesh',
    sub: 'Explore men’s Y2K chain necklaces and compare current BDT prices',
    intro: [
      'Looking for a Y2K chain necklace for men? Browse the chain necklaces currently listed at FASHIONISTA in Bangladesh. Compare each available design, product photos, current BDT price and stock status before ordering.',
      'Order from anywhere in Bangladesh and pay cash on delivery.'
    ],
    highlights: [
      { heading: 'Silver chains', text: 'These listings mention silver in their name or description:', test: s => /silver/i.test(s) },
      { heading: 'Cross chains', text: 'These listings mention a cross design in their name or description:', test: s => /cross/i.test(s) },
      { heading: 'Gothic chains', text: 'These listings describe themselves as gothic:', test: s => /goth/i.test(s) }
    ],
    sections: [
      { h: 'How to choose a chain', p: [
        'Open any listing to see its photos, price and description. Length, thickness and finish differ from piece to piece, so check those details on the product page before you order, and message us on WhatsApp through the <a href="/contact">contact page</a> if you need help deciding.'
      ]},
      { h: 'Styling a chain', p: [
        'A chain looks sharpest over a plain black or white tee, a hoodie or an open shirt. Wear one on its own for a clean look, or layer two lengths for a stronger streetwear or gothic feel. <a href="/bracelets">Bracelets</a> and <a href="/glasses">glasses</a> are an easy match.'
      ]},
      { h: 'Ordering chains in Bangladesh', p: [
        'We deliver across Bangladesh and every order is cash on delivery, so you pay the courier when the parcel arrives. Delivery charges depend on whether you are inside or outside Dhaka; the <a href="/shipping">shipping info page</a> lists the current charges and timelines. If an item arrives damaged or incorrect, our <a href="/return-policy">return and exchange policy</a> explains what to do.'
      ]}
    ],
    related: [
      { href: '/bracelets', text: 'Bracelets' },
      { href: '/bandanas', text: 'Bandanas' },
      { href: '/glasses', text: 'Glasses' },
      { href: '/accessories', text: 'All accessories' },
      { href: '/shop', text: 'Shop everything' }
    ]
  }
};

function getScopeConfig(req){
  const key = String((req.query && req.query.scope) || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(SCOPE_PAGES, key) ? SCOPE_PAGES[key] : null;
}

function inScope(p, cfg){
  return cfg.aliases.indexOf(String(p.subcategory || '').trim().toLowerCase()) !== -1;
}

const LANDING_CSS = `<style>
  .crumbs{font-size:12px;color:var(--text-dim);margin-bottom:12px;}
  .crumbs a{color:var(--silver-bright);text-decoration:underline;text-underline-offset:2px;}
  .cat-intro{max-width:760px;margin:0 auto 22px;font-size:13.5px;color:var(--text-dim);line-height:1.7;}
  .cat-intro p{margin-bottom:10px;}
  .cat-copy{padding:6px 22px 40px;max-width:760px;}
  .cat-copy h2{font-family:'Fraunces',serif;font-weight:500;font-size:19px;margin:26px 0 12px;padding-bottom:12px;border-bottom:1px solid var(--line);}
  .cat-copy h2:first-child{margin-top:0;}
  .cat-copy p,.cat-copy li{font-size:13.5px;color:var(--text-dim);line-height:1.7;margin-bottom:10px;}
  .cat-copy ul{padding-left:20px;margin-bottom:10px;}
  .cat-copy a{color:var(--silver-bright);text-decoration:underline;text-underline-offset:2px;}
  .cat-links{padding:0 22px 32px;font-size:13px;color:var(--text-dim);}
  .cat-links a{color:var(--silver-bright);text-decoration:underline;text-underline-offset:2px;margin-right:14px;}
</style>`;

function productLink(p){
  const out = p.stock === 0 ? ' (out of stock)' : '';
  const price = Number.isFinite(Number(p.price)) ? ` — BDT ${esc(p.price)}` : '';
  return `<li><a href="${esc(productPath(p))}">${esc(p.name)}</a>${price}${out}</li>`;
}

// "Silver cross bracelets" / "Printed bandanas" ... blocks, built only from
// products whose own name or description contains the term.
function highlightsMarkup(cfg, items){
  const used = new Set();
  const blocks = [];
  cfg.highlights.forEach(h => {
    const hits = items
      .filter(p => !used.has(h.heading + p.id) && h.test(`${p.name || ''} ${p.description || ''}`))
      .slice(0, 6);
    if(!hits.length) return;
    blocks.push(`<h2>${esc(h.heading)}</h2><p>${esc(h.text)}</p><ul>${hits.map(productLink).join('')}</ul>`);
  });
  return blocks.join('\n  ');
}

// Only link to category pages with at least one in-stock product. Empty
// landing pages remain noindex and are not promoted until inventory is added.
function hasInventoryForPath(href, inventory){
  const products = Array.isArray(inventory) ? inventory : [];
  const rules = {
    '/glasses': p => p.category === 'Glasses',
    '/clothing': p => p.category === 'Clothing',
    '/accessories': p => p.category === 'Accessories',
    '/bracelets': p => ['bracelet', 'bracelets'].includes(String(p.subcategory || '').trim().toLowerCase()),
    '/bandanas': p => ['bandana', 'bandanas'].includes(String(p.subcategory || '').trim().toLowerCase()),
    '/chrome-heart-chains': p => ['chain', 'chains'].includes(String(p.subcategory || '').trim().toLowerCase()),
    '/shop': () => products.length > 0
  };
  return Boolean(rules[href] && products.some(rules[href]));
}

function relatedMarkup(cfg, inventory){
  const links = cfg.related.filter(l => hasInventoryForPath(l.href, inventory));
  if(!links.length) return '';
  return '<h2>More from FASHIONISTA</h2><ul>' + links.map(l => '<li><a href="' + esc(l.href) + '">' + esc(l.text) + '</a></li>').join('') + '</ul>';
}

function introMarkup(cfg, count){
  const countLine = count > 0
    ? `${count} ${count === 1 ? 'style is' : 'styles are'} listed right now.`
    : 'New styles are being added soon, so check back shortly.';
  return `<div class="cat-intro">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/accessories">Accessories</a> / <span>${esc(cfg.label)}</span></nav>
    <p>${esc(cfg.intro[0])} ${esc(countLine)}</p>
    <p>${esc(cfg.intro[1])}</p>
  </div>`;
}

function scopeFaqMarkup(cfg, items){
  const prices = items.map(p => Number(p.price)).filter(n => Number.isFinite(n) && n > 0);
  const range = prices.length ? 'Current listed prices range from BDT ' + Math.min(...prices) + ' to BDT ' + Math.max(...prices) + '.' : 'Open a product listing to see its current price and availability.';
  const q = cfg.path === '/bracelets' ? 'What is the bracelet price in Bangladesh?' : cfg.path === '/bandanas' ? 'Which bandana colours are available?' : 'What is the chain necklace price in Bangladesh?';
  const faqs = [[q, range + ' Check each listing for exact product details.'], ['Can I pay cash on delivery?', 'Yes. FASHIONISTA offers cash on delivery across Bangladesh, including Dhaka.'], ['How can I check product details?', 'Open a product page to view photos, current price and stock status.']];
  const html = faqs.map(([q,a]) => '<h3>' + q + '</h3><p>' + a + '</p>').join('\n');
  const schema = { '@context':'https://schema.org', '@type':'FAQPage', mainEntity:faqs.map(([q,a]) => ({ '@type':'Question', name:q, acceptedAnswer:{ '@type':'Answer', text:a } })) };
  return '<h2>Frequently asked questions</h2>' + html + '<script type="application/ld+json" id="scopeFaqLd">' + JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>';
}

function supportingCopyMarkup(cfg, items, inventory){
  const sections = cfg.sections.map(s => `<h2>${esc(s.h)}</h2>${s.p.map(t => `<p>${t}</p>`).join('')}`).join('\n  ');
  const highlights = highlightsMarkup(cfg, items);
  return `<section class="cat-copy" aria-label="${esc(cfg.label)} buying guide">
  ${highlights ? highlights + '\n  ' : ''}${sections}
  ${scopeFaqMarkup(cfg, items)}\n  ${relatedMarkup(cfg, inventory)}
</section>`;
}

function landingJsonLd(cfg, items){
  const url = SITE + cfg.path;
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": `${SITE}/` },
      { "@type": "ListItem", "position": 2, "name": "Accessories", "item": `${SITE}/accessories` },
      { "@type": "ListItem", "position": 3, "name": cfg.label, "item": url }
    ]
  };
  const listItems = [];
  for(const p of items){
    if(!p || !p.name) continue;
    const entry = {
      "@type": "ListItem",
      "position": listItems.length + 1,
      "url": `${SITE}${productPath(p)}`,
      "name": p.name
    };
    const sourceImages = [p.imageUrl, ...(Array.isArray(p.images) ? p.images : [])]
      .filter(value => typeof value === 'string' && /^https?:\/\//i.test(value));
    const uniqueImages = [...new Set(sourceImages)];
    if(uniqueImages.length){
      entry.image = uniqueImages.slice(0, 6).map((_, imageIndex) =>
        `${SITE}/product-image/${encodeURIComponent(p.id)}.jpg${imageIndex ? `?n=${imageIndex}` : ''}`
      );
    }
    listItems.push(entry);
    if(listItems.length >= 30) break;
  }
  const tags = [`<script type="application/ld+json" id="breadcrumbLd">${JSON.stringify(crumbs).replace(/</g,'\\u003c')}</script>`];
  if(listItems.length){
    const list = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      "name": cfg.h1,
      "url": url,
      "numberOfItems": listItems.length,
      "itemListElement": listItems
    };
    tags.push(`<script type="application/ld+json" id="itemListLd">${JSON.stringify(list).replace(/</g,'\\u003c')}</script>`);
  }
  return tags.join('\n');
}

// The shop template's client script re-renders the grid and the heading after
// load, using only ?category= from the URL. On a landing page that would reset
// the heading to "Shop All" and show every product, so a handful of exact
// one-line anchors in that script are patched (only for landing pages — the
// template file itself, and every other shop URL, are untouched). If the
// template is ever edited so an anchor no longer matches, the patch is skipped
// with a console error and the SSR HTML is still correct; only the client-side
// re-render would fall back to the generic behaviour.
const CLIENT_PATCHES = [
  [
    "document.getElementById('pageTitle').textContent = activeCategory || 'Shop All';",
    "document.getElementById('pageTitle').textContent = window.__SHOP_SCOPE__ ? window.__SHOP_SCOPE__.title : (activeCategory || 'Shop All');"
  ],
  [
    "document.getElementById('pageSub').textContent = activeCategory",
    "document.getElementById('pageSub').textContent = window.__SHOP_SCOPE__ ? window.__SHOP_SCOPE__.sub : activeCategory"
  ],
  [
    "baseFiltered = filtered;",
    "if(window.__SHOP_SCOPE__){ filtered = window.__shopScopeFilter(all); }\n  baseFiltered = filtered;"
  ],
  [
    "document.getElementById('pageTitle').textContent = 'Shop All';",
    "document.getElementById('pageTitle').textContent = window.__SHOP_SCOPE__ ? window.__SHOP_SCOPE__.title : 'Accessories Shop BD';"
  ],
  [
    "document.getElementById('pageSub').textContent = 'Every FASHIONISTA piece in one place';",
    "document.getElementById('pageSub').textContent = window.__SHOP_SCOPE__ ? window.__SHOP_SCOPE__.sub : 'Every FASHIONISTA piece in one place';"
  ]
];

// Category pages (/shop, /clothing, /accessories, /glasses, ?category=New In)
// now live at clean URLs, so the client script can no longer read the category
// from location.search alone. The server publishes it as window.__SHOP_CATEGORY__
// (see categoryScript) and these anchors are patched to use it, plus the
// clean-URL helpers for the drawer, the filter bar and the client-side canonical.
// Same skip-if-missing behaviour as CLIENT_PATCHES above.
const CATEGORY_CLIENT_PATCHES = [
  [
    "const activeCategory = params.get('category');",
    "const activeCategory = window.__SHOP_CATEGORY__ !== undefined ? window.__SHOP_CATEGORY__ : params.get('category');"
  ],
  [
    "document.getElementById('pageTitle').textContent = activeCategory || 'Shop All';",
    "document.getElementById('pageTitle').textContent = activeCategory ? window.__categoryHeading(activeCategory) : 'Shop All';"
  ],
  [
    "document.getElementById('pageSub').textContent = activeCategory\n    ? `Everything in ${activeCategory}`\n    : 'Every FASHIONISTA piece in one place';",
    "document.getElementById('pageSub').textContent = window.__categorySubheading(activeCategory);"
  ],
  [
    "return name === 'Glasses' ? '/glasses' : `shop.html?category=${encodeURIComponent(name)}`;",
    "return window.__categoryPath(name);"
  ],
  [
    ": `https://fashion1sta.com/shop.html?category=${encodeURIComponent(cat)}`;",
    ": window.__categoryCanonical(cat);"
  ],
  [
    "window.location.href = c ? categoryUrl(c) : 'shop.html';",
    "window.location.href = c ? categoryUrl(c) : '/shop';"
  ]
];

function applyClientPatches(html, patches){
  patches.forEach(([from, to]) => {
    if(html.indexOf(from) === -1){
      console.error('shop-page: client patch anchor not found, skipped:', from);
      return;
    }
    html = html.replace(from, () => to);
  });
  return html;
}

function patchClientForScope(html){
  return applyClientPatches(html, CLIENT_PATCHES);
}

// Classic script placed before the module script. Publishes the current
// category and the clean-URL helpers the template's client code calls.
function categoryScript(category){
  const data = category || null;
  return `<script>window.__SHOP_CATEGORY__=${JSON.stringify(data).replace(/</g,'\\u003c')};`
    + `window.__CATEGORY_PATHS__=${JSON.stringify(CATEGORY_PATHS).replace(/</g,'\\u003c')};`
    + `window.__categoryPath=function(n){var m=window.__CATEGORY_PATHS__;return Object.prototype.hasOwnProperty.call(m,n)?m[n]:'/shop?category='+encodeURIComponent(n);};`
    + `window.__CATEGORY_HEADINGS__=${JSON.stringify(CATEGORY_HEADINGS).replace(/</g,'\\u003c')};`
    + `window.__CATEGORY_SUBHEADINGS__=${JSON.stringify(CATEGORY_SUBHEADINGS).replace(/</g,'\\u003c')};`
    + `window.__categoryHeading=function(n){return window.__CATEGORY_HEADINGS__[n]||n||'Shop All';};`
    + `window.__categorySubheading=function(n){return window.__CATEGORY_SUBHEADINGS__[n]||(n?'Browse current '+n.toLowerCase()+' listings at FASHIONISTA':'Every FASHIONISTA piece in one place');};`
    + `window.__categoryCanonical=function(n){return ${JSON.stringify(SITE)}+window.__categoryPath(n);};</script>\n`;
}

// Head and client setup for the main shop page (/shop, /clothing, /accessories,
// /shop?category=New In). Runs before the product fetch so the canonical and
// client hooks are correct even when the fetch fails.
function prepareMainPage(html, category){
  const seo = category ? seoForCategory(category) : null;
  const pagePath = seo ? categoryPath(category) : '/shop';
  if(seo){
    html = applySeoHead(html, seo, SITE + pagePath);
  }else{
    html = setAttrById(html, 'canonicalLink', 'href', esc(SITE + pagePath));
    html = setAttrById(html, 'ogUrl', 'content', esc(SITE + pagePath));
  }
  html = applyClientPatches(html, CATEGORY_CLIENT_PATCHES);
  html = html.replace('<script type="module">', () => categoryScript(category) + '<script type="module">');
  return html;
}

function applyInventoryCategoryDescription(html, category, inventory){
  const rows = (Array.isArray(inventory) ? inventory : []).filter(p => p.category === category && (category !== 'Accessories' || ['chain','chains'].includes(String(p.subcategory || '').trim().toLowerCase())));
  const prices = rows.map(p => Number(p.price)).filter(n => Number.isFinite(n) && n > 0);
  if(!prices.length) return html;
  const from = ' from ৳' + Math.min(...prices);
  const copy = category === 'Glasses' ? 'Glasses in Bangladesh at FASHIONISTA' + from + '. Compare available frame designs, photos and stock. Cash on delivery in Dhaka and nationwide.' : category === 'Accessories' ? 'Accessories shop BD at FASHIONISTA' + from + '. Explore chain necklaces, bracelets and Y2K accessories. Cash on delivery nationwide. Compare photos and designs.' : category === 'Clothing' ? 'Streetwear clothing BD at FASHIONISTA' + from + '. Explore Y2K T-shirts and casual styles. Cash on delivery in Dhaka and nationwide. Check sizes first.' : 'New Y2K accessories at FASHIONISTA' + from + '. Browse current products in Bangladesh with cash on delivery nationwide. Explore the latest additions.';
  const desc = copy.length <= 160 ? copy : copy.slice(0,157).replace(/\s+\S*$/, '') + '...';
  return applySeoHead(html, { title: CATEGORY_SEO[category].title, desc: desc }, SITE + categoryPath(category));
}

// Same "You Might Also Like" handling the shop page has always had.
function injectSimilar(html, similar, cardFn){
  if(similar.length){
    return html
      .replace('<div class="grid" id="similarGrid"></div>', () => `<div class="grid" id="similarGrid">${similar.map((p,i)=>cardFn(p,i,false)).join('')}</div>`);
  }
  return html.replace('<section class="collection" id="similarSection">', '<section class="collection" id="similarSection" style="display:none;">');
}

// Classic script placed before the module script: tells the client which
// products make up this landing page (ids from the server, in display order;
// or, when the server could not load products, the sub-category aliases so the
// client can filter after its own fetch).
function scopeScript(cfg, ids){
  const data = { title: cfg.h1, sub: cfg.sub, ids: ids || null, aliases: cfg.aliases };
  return `<script>window.__SHOP_SCOPE__=${JSON.stringify(data).replace(/</g,'\\u003c')};`
    + `window.__shopScopeFilter=function(all){var s=window.__SHOP_SCOPE__;`
    + `if(s.ids){var m={};all.forEach(function(p){m[p.id]=p;});return s.ids.map(function(id){return m[id];}).filter(Boolean);}`
    + `return all.filter(function(p){return s.aliases.indexOf(String(p.subcategory||'').trim().toLowerCase())!==-1;});};</script>\n`;
}

function applyScopePriceDescription(html, cfg, items){
  const prices = items.map(p => Number(p.price)).filter(n => Number.isFinite(n) && n > 0);
  if(!prices.length) return html;
  const from = ' from ৳' + Math.min(...prices);
  const copy = cfg.path === '/bracelets' ? 'Bracelet price in Bangladesh' + from + ' at FASHIONISTA. Explore men’s bracelet styles, photos and stock. Cash on delivery nationwide.' : cfg.path === '/bandanas' ? 'Bandana price in Bangladesh' + from + ' at FASHIONISTA. Compare red, green and pink styles, photos and stock. Cash on delivery nationwide.' : 'Chain necklace for men BD' + from + ' at FASHIONISTA. Browse Chrome Heart chains and Y2K necklaces. Cash on delivery nationwide. Check product photos.';
  const desc = copy.length <= 160 ? copy : copy.slice(0,157).replace(/\s+\S*$/, '') + '...';
  return applySeoHead(html, { title: cfg.title, desc: desc }, SITE + cfg.path);
}

async function serveLandingPage(req, res, html, cfg){
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const url = SITE + cfg.path;

  html = applySeoHead(html, { title: cfg.title, desc: cfg.desc }, url);
  html = setTextById(html, 'pageTitle', 'h1', esc(cfg.h1));
  html = setTextById(html, 'pageSub', 'p', esc(cfg.sub));
  html = patchClientForScope(html);
  html = applyClientPatches(html, CATEGORY_CLIENT_PATCHES);
  html = html.replace('<script type="module">', () => categoryScript(null) + '<script type="module">');

  let products;
  try{
    products = (await listCollection('products')).filter(p => p.stock !== 0); // hide out-of-stock
  }catch(e){
    console.error('SSR landing page products fetch failed:', e);
    res.setHeader('Cache-Control', 'no-store');
    if(cfg.path === '/rings'){
      res.setHeader('Retry-After', '120');
      res.status(503).send('Collection temporarily unavailable. Please try again shortly.');
      return;
    }
    const ua = String((req && req.headers && req.headers['user-agent']) || '');
    if(CRAWLER_UA.test(ua)){
      res.setHeader('Retry-After', '120');
      res.status(503).send('Service temporarily unavailable. Please try again shortly.');
      return;
    }
    // Everyone else: correct head/heading from the config, and the client
    // fetches and filters the products itself (see scopeScript).
    html = html.replace('<script type="module">', () => scopeScript(cfg, null) + '<script type="module">');
    html = html.replace('</head>', () => LANDING_CSS + '\n</head>');
    res.status(200).send(html);
    return;
  }

  // In-stock first, then out-of-stock; otherwise the stored order.
  const items = products
    .filter(p => inScope(p, cfg))
    .map((p, idx) => ({ p, idx }))
    .sort((a, b) => ((a.p.stock === 0) - (b.p.stock === 0)) || (a.idx - b.idx))
    .map(x => x.p);

  const emptyRingPage = cfg.path === '/rings' && !items.length;
  const pageCfg = emptyRingPage ? {
    ...cfg,
    label: 'Collection',
    title: 'Collection unavailable | FASHIONISTA',
    desc: 'No products are currently listed in this collection. Browse available accessories at FASHIONISTA.',
    h1: 'Collection currently unavailable',
    sub: 'Browse available accessories at FASHIONISTA'
  } : cfg;
  if(emptyRingPage){
    html = applySeoHead(html, { title: pageCfg.title, desc: pageCfg.desc }, url);
    html = setTextById(html, 'pageTitle', 'h1', esc(pageCfg.h1));
    html = setTextById(html, 'pageSub', 'p', esc(pageCfg.sub));
    res.setHeader('X-Robots-Tag', 'noindex, follow');
  }

  const similar = emptyRingPage ? [] : products.filter(p => !inScope(p, cfg)).sort(() => Math.random() - 0.5).slice(0, 4);
  if(!emptyRingPage) html = applyScopePriceDescription(html, cfg, items);

  const head = [LANDING_CSS];
  if(!emptyRingPage) head.push(landingJsonLd(pageCfg, items));
  // Empty collections are not indexable; /rings also returns a truthful 404 until stock exists.
  if(!items.length) head.push('<meta name="robots" content="noindex, follow">');
  html = html.replace('</head>', () => head.join('\n') + '\n</head>');

  const gridInner = items.map((p, i) => cardMarkup(p, i, i < 2)).join('');
  html = html.replace('<div class="grid" id="shopGrid"></div>', () => `<div class="grid" id="shopGrid">${gridInner}</div>`);
  // Put useful category copy before the filter controls in the document order,
  // so search engines are less likely to build snippets from filter UI labels.
  const introHtml = emptyRingPage
    ? '<div class="cat-intro"><nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/accessories">Accessories</a></nav><p>No ring products are currently listed. Browse <a href="/accessories">available accessories</a> or <a href="/shop">all products</a>.</p></div>'
    : introMarkup(pageCfg, items.length);
  html = html.replace('<div class="cats" id="catFilters"></div>', () => introHtml + '<div class="cats" id="catFilters"></div>');
  if(!items.length){
    const emptyMessage = emptyRingPage
      ? '<p class="empty-state" id="emptyState">No products are currently listed in this collection. Browse <a href="/accessories">available accessories</a>.</p>'
      : '<p class="empty-state" id="emptyState">No products in this category yet — check back soon.</p>';
    html = html.replace(
      '<p class="empty-state" id="emptyState" style="display:none;">No products in this category yet — check back soon.</p>',
      () => emptyMessage
    );
  }

  if(!emptyRingPage){
    html = html.replace('<section class="collection" id="similarSection">', () => supportingCopyMarkup(pageCfg, items, products) + '\n<section class="collection" id="similarSection">');
    html = injectSimilar(html, similar, cardMarkup);
  }

  html = html.replace('<script type="module">', () => scopeScript(pageCfg, items.map(p => p.id)) + '<script type="module">');
  const ssrDataScript = `<script type="application/json" id="__SSR_DATA__">${JSON.stringify({ products, similar }).replace(/</g,'\\u003c')}</script>\n`;
  html = html.replace('<script type="module">', () => ssrDataScript + '<script type="module">');

  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=600');
  res.status(emptyRingPage ? 404 : 200).send(html);
}

// ---------- SEO: category intro text ----------
// Real, server-rendered copy for each category page, so the pages are not
// "thin" (just a product grid) when a crawler reads them. Sits between the
// product grid and "You Might Also Like". /glasses is served by this
// function too (vercel.json rewrite), so this is the only copy to edit.
const CATEGORY_CONTENT = {
  "New In": {
    h2: "New arrivals at FASHIONISTA",
    paras: [
      "Browse newly added and featured pieces from FASHIONISTA, including eyewear, accessories and streetwear. Product cards show current prices in BDT and indicate when an item is out of stock.",
      "Looking for something specific? Browse our <a href=\"/glasses\">glasses</a>, <a href=\"/accessories\">accessories</a> or <a href=\"/clothing\">clothing</a>."
    ]
  },
  "Glasses": {
    h2: "Glasses in Bangladesh",
    paras: [
      "Browse the glasses currently listed at FASHIONISTA in Bangladesh. Compare each product’s photos, visible frame shape and colour, current BDT price and stock status before choosing a style.",
      "Open a product page for the exact design and details. Do not assume lens type or fit from appearance; use the listing’s photos and description to compare the available styles. Complete the look with current <a href=\"/accessories\">accessories</a> from FASHIONISTA."
    ]
  },
  "Accessories": {
    h2: "Men’s bracelets, chain necklaces and streetwear accessories in Bangladesh",
    paras: [
      "Explore men’s bracelets, chain necklaces and bandanas for gothic, Y2K and streetwear outfits at FASHIONISTA. Each product listing shows photos, the current BDT price and stock status, so you can compare styles before ordering.",
      "Browse our dedicated <a href=\"/bracelets\">bracelet collection</a>, <a href=\"/chrome-heart-chains\">chains</a> and <a href=\"/bandanas\">bandanas</a>, or explore <a href=\"/glasses\">glasses</a> and <a href=\"/clothing\">streetwear clothing</a>. Open any listing for product photos, current price and availability."
    ]
  },
  "Clothing": {
    h2: "T-shirts and streetwear clothing in Bangladesh",
    paras: [
      "Shop T-shirts and streetwear clothing in Bangladesh at FASHIONISTA. Product pages show available sizes, current BDT prices and stock status, so check each listing before placing an order.",
      "Check the size details on the product page and contact us if you need help before ordering. Complete the outfit with <a href=\"/glasses\">glasses</a>, <a href=\"/bracelets\">bracelets</a> or other <a href=\"/accessories\">accessories</a>."
    ]
  }
};

const CATEGORY_FAQ = [
  ["Can I pay cash on delivery?", "Yes. We offer cash on delivery nationwide across Bangladesh, so there is nothing to pay online. See our <a href=\"/shipping\">shipping info</a> for delivery charges and timelines."],
  ["What if an item is damaged or the wrong size?", "Inspect your parcel in front of the delivery person and report any damaged, incorrect or wrong-size item on the spot, or within 7 days of delivery. Details are in our <a href=\"/return-policy\">return and exchange policy</a>."],
  ["How do I ask a question before ordering?", "Message us on WhatsApp or visit our <a href=\"/contact\">contact page</a>. We usually reply within a few hours."]
];

function categoryFaqMarkup(category, inventory){
  const rows = (Array.isArray(inventory) ? inventory : []).filter(p => p.category === category && (category !== 'Accessories' || ['chain','chains'].includes(String(p.subcategory || '').trim().toLowerCase())));
  const prices = rows.map(p => Number(p.price)).filter(n => Number.isFinite(n) && n > 0);
  const range = prices.length ? 'Current listed prices range from BDT ' + Math.min(...prices) + ' to BDT ' + Math.max(...prices) + '.' : 'Open a product listing to see its current price and availability.';
  const mainQ = CATEGORY_SEO[category] && CATEGORY_SEO[category].faq ? CATEGORY_SEO[category].faq[0] : 'What is the current price in Bangladesh?';
  const faqs = [[mainQ, range + ' Check each product page for exact details.'], ['Can I pay cash on delivery?', 'Yes. FASHIONISTA offers cash on delivery across Bangladesh, including Dhaka.'], ['How do I check product details?', 'Open a product page to view its photos, current price, stock status and any listed size information.']];
  const visible = faqs.map(([q,a]) => '<h3>' + q + '</h3><p>' + a + '</p>').join('\n');
  const schema = { '@context':'https://schema.org', '@type':'FAQPage', mainEntity:faqs.map(([q,a]) => ({ '@type':'Question', name:q, acceptedAnswer:{ '@type':'Answer', text:a } })) };
  return visible + '<script type="application/ld+json" id="categoryFaqLd">' + JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>';
}

const SEO_INFO_CSS = `<style>
  .seo-info{padding:6px 22px 40px;max-width:760px;}
  .seo-info h2{font-family:'Fraunces',serif;font-weight:500;font-size:19px;margin-bottom:14px;padding-bottom:13px;border-bottom:1px solid var(--line);}
  .seo-info h3{font-size:14px;font-weight:600;color:var(--silver-bright);margin:18px 0 6px;}
  .seo-info p{font-size:13.5px;color:var(--text-dim);line-height:1.7;margin-bottom:10px;}
  .seo-info a{color:var(--silver-bright);text-decoration:underline;text-underline-offset:2px;}
</style>`;

function categoryContentMarkup(category, inventory){
  const c = CATEGORY_CONTENT[category];
  if(!c) return '';
  // Static category copy must not promote an empty sub-category. The product
  // inventory is the source of truth, matching the checks used by landing-page
  // related links and the shop's browse-by-type navigation.
  const inventoryAwareParas = c.paras.map(paragraph => paragraph.replace(
    /<a href="(\/[^"]+)">([^<]+)<\/a>/g,
    (anchor, href) => hasInventoryForPath(href, inventory) ? anchor : ''
  ));
  return `
<section class="seo-info" aria-labelledby="seoInfoHead">
  <h2 id="seoInfoHead" class="display">${c.h2}</h2>
${inventoryAwareParas.map(p => `  <p>${p}</p>`).join('\n')}
${categoryFaqMarkup(category, inventory)}
</section>
`;
}

// Crawlable links from the main shop, Accessories and Glasses pages to the landing pages.
const BROWSE_ITEMS = [['/bracelets', 'Bracelets'], ['/bandanas', 'Bandanas'], ['/chrome-heart-chains', 'Chrome Heart Chains'], ['/glasses', 'Glasses']];
function browseLinks(excludePath, inventory){
  const links = BROWSE_ITEMS.filter(([href]) => href !== excludePath && hasInventoryForPath(href, inventory))
    .map(([href, text]) => `<a href="${href}">${text}</a>`).join('');
  return `<nav class="cat-links" aria-label="Browse by type">Browse by type: ${links}</nav>`;
}

// JSON-LD for the four real category pages: breadcrumb + product list (same
// shape as landingJsonLd, minus the Accessories crumb).
function categoryJsonLd(category, items){
  const url = SITE + categoryPath(category);
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Home", "item": `${SITE}/` },
      { "@type": "ListItem", "position": 2, "name": category, "item": url }
    ]
  };
  const listItems = [];
  for(const p of items){
    if(!p || !p.name) continue;
    const entry = { "@type": "ListItem", "position": listItems.length + 1, "url": `${SITE}${productPath(p)}`, "name": p.name };
    const sourceImages = [p.imageUrl, ...(Array.isArray(p.images) ? p.images : [])]
      .filter(value => typeof value === 'string' && /^https?:\/\//i.test(value));
    const uniqueImages = [...new Set(sourceImages)];
    if(uniqueImages.length){
      entry.image = uniqueImages.slice(0, 6).map((_, imageIndex) =>
        `${SITE}/product-image/${encodeURIComponent(p.id)}.jpg${imageIndex ? `?n=${imageIndex}` : ''}`
      );
    }
    listItems.push(entry);
    if(listItems.length >= 30) break;
  }
  const tags = [`<script type="application/ld+json" id="breadcrumbLd">${JSON.stringify(crumbs).replace(/</g,'\\u003c')}</script>`];
  if(listItems.length){
    const list = { "@context": "https://schema.org", "@type": "ItemList", "name": category, "url": url, "numberOfItems": listItems.length, "itemListElement": listItems };
    tags.push(`<script type="application/ld+json" id="itemListLd">${JSON.stringify(list).replace(/</g,'\\u003c')}</script>`);
  }
  return tags.join('\n');
}

module.exports = async function handler(req, res){
  let category = String((req.query && req.query.category) || '');
  if(category === 'New') category = 'New In';   // old links used ?category=New
  const templatePath = path.join(__dirname, '..', 'templates', 'shop.html');

  let html;
  try{
    html = fs.readFileSync(templatePath, 'utf8');
  }catch(e){
    console.error('shop.html template missing:', e);
    res.status(500).send('Template not found');
    return;
  }

  // The repo's og-image.png is base64 text, not a real PNG; /og.png serves a real one.
  html = html.split(`${SITE}/og-image.png`).join(`${SITE}/og.png?v=3`);

  const scopeCfg = getScopeConfig(req);
  if(scopeCfg){
    await serveLandingPage(req, res, html, scopeCfg);
    return;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  html = prepareMainPage(html, category);

  let products;
  try{
    products = (await listCollection('products')).filter(p => p.stock !== 0); // hide out-of-stock
  }catch(e){
    // Fail soft: client-side JS does its own fetch (with its own retry
    // logic) exactly as before this page had SSR. Never block the page.
    console.error('SSR shop products fetch failed, serving template with client-side fetch:', e);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(html);
    return;
  }

  if(category) html = applyInventoryCategoryDescription(html, category, products);

  let filtered;
  if(category === 'New In'){
    const featured = products.filter(p=>p.featured);
    filtered = featured.length ? featured : products.slice(0, 8);
  }else if(category){
    filtered = products.filter(p=>p.category === category);
  }else{
    filtered = products;
  }

  const pool = category ? products.filter(p=>p.category !== category) : products;
  const similar = [...pool].sort(()=>Math.random()-0.5).slice(0, 4);

  // Page title/subtitle
  const titleText = category ? ((CATEGORY_SEO[category] && CATEGORY_SEO[category].h1) || CATEGORY_HEADINGS[category] || category) : 'Shop All';
  const subText = CATEGORY_SUBHEADINGS[category] || (category ? `Browse current ${category.toLowerCase()} listings at FASHIONISTA` : 'Every FASHIONISTA piece in one place');
  html = setTextById(html, 'pageTitle', 'h1', esc(titleText));
  html = setTextById(html, 'pageSub', 'p', esc(subText));

  // Main grid
  const gridInner = filtered.length
    ? filtered.map((p,i)=>cardMarkup(p,i,i<2)).join('')
    : '';
  html = html.replace('<div class="grid" id="shopGrid"></div>', () => `<div class="grid" id="shopGrid">${gridInner}</div>`);
  if(!filtered.length){
    html = html.replace(
      '<p class="empty-state" id="emptyState" style="display:none;">No products in this category yet — check back soon.</p>',
      () => '<p class="empty-state" id="emptyState">No products in this category yet — check back soon.</p>'
    );
  }

  // Crawlable links to /bracelets, /bandanas, /chrome-heart-chains and
  // /glasses from the main shop page, the Accessories page and the Glasses page.
  if(!category || category === 'Accessories' || category === 'Glasses'){
    html = html.replace('</head>', () => LANDING_CSS + '\n</head>');
    html = html.replace('<section class="collection" id="similarSection">', () => browseLinks(category === 'Glasses' ? '/glasses' : null, products) + '\n<section class="collection" id="similarSection">');
  }

  // Structured data for the real category pages; an empty category (or an
  // unknown ?category=) would be a thin page, so keep it out of the index.
  if(category){
    const head = [];
    if(filtered.length && seoForCategory(category)) head.push(categoryJsonLd(category, filtered));
    if(!filtered.length) head.push('<meta name="robots" content="noindex, follow">');
    if(head.length) html = html.replace('</head>', () => head.join('\n') + '\n</head>');
  }

  // Category intro text + FAQ (the four real categories only)
  const contentHtml = categoryContentMarkup(category, products);
  if(contentHtml){
    html = html.replace('</head>', () => SEO_INFO_CSS + '\n</head>');
    html = html.replace('<section class="collection" id="similarSection">', () => contentHtml + '<section class="collection" id="similarSection">');
  }

  // "You Might Also Like"
  html = injectSimilar(html, similar, cardMarkup);

  const ssrDataScript = `<script type="application/json" id="__SSR_DATA__">${JSON.stringify({ products, similar }).replace(/</g,'\\u003c')}</script>\n`;
  html = html.replace('<script type="module">', () => ssrDataScript + '<script type="module">');

  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=600');
  res.status(200).send(html);
};

// Exposed only so the landing-page helpers can be tested locally; Vercel ignores it.
module.exports.__content = { categoryContentMarkup, SEO_INFO_CSS, CATEGORY_CONTENT };
module.exports.__landing = { SCOPE_PAGES, inScope, highlightsMarkup, supportingCopyMarkup, introMarkup, landingJsonLd, patchClientForScope, scopeScript };
