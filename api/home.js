// api/home.js — wraps api/home-page.js and makes the hero image (the LCP
// element) load fast: a real <img> instead of a CSS background, resized by
// Vercel Image Optimization. To undo, point the "/" rewrites in vercel.json
// back to /api/home-page.

const homePage = require('./home-page');

// Must match "images.sizes" in vercel.json.
const WIDTHS = [640, 828, 1200, 1920];
const SLIDE_RE = /<div class="slide-bg" style="background-image:url\('([^']*)'\);"><\/div>/g;
const HERO_CSS = '<style>img.slide-bg{width:100%;height:100%;max-width:none;object-fit:cover;object-position:center;animation:none;}</style>\n';

function heroImg(src, index){
  const priority = index === 0 ? 'high' : 'low';
  // Only imgbb photos are allowed in vercel.json; anything else stays as is.
  if(!src.startsWith('https://i.ibb.co/')){
    return `<img class="slide-bg" src="${src}" alt="" fetchpriority="${priority}">`;
  }
  const url = encodeURIComponent(src.replace(/&amp;/g, '&'));
  const at = w => `/_vercel/image?url=${url}&amp;w=${w}&amp;q=75`;
  const srcset = WIDTHS.map(w => `${at(w)} ${w}w`).join(', ');
  // If optimization fails (e.g. plan limit reached), show the original photo.
  return `<img class="slide-bg" src="${at(828)}" srcset="${srcset}" sizes="100vw" alt="" fetchpriority="${priority}" data-orig="${src}" onerror="this.onerror=null;this.removeAttribute('srcset');this.src=this.dataset.orig;">`;
}

function optimizeHero(html){
  if(!html.match(SLIDE_RE)) return html;

  // Product photos must not compete with the hero for bandwidth.
  html = html.split(' fetchpriority="high"').join('');

  let index = 0;
  html = html.replace(SLIDE_RE, (match, src) => heroImg(src, index++));

  // Preload the first slide in the document head. The hero is the homepage
  // LCP candidate; discovering it only after the large inline stylesheet
  // delays its request on mobile. Match the rendered src/srcset exactly.
  const firstHero = html.match(/<img class="slide-bg" src="([^"]+)"(?: srcset="([^"]+)")?(?: sizes="([^"]+)")?[^>]*fetchpriority="high"[^>]*>/);
  if(firstHero){
    const href = firstHero[1];
    const srcset = firstHero[2];
    const sizes = firstHero[3] || '100vw';
    const preload = '<link rel="preload" as="image" href="' + href + '"' +
      (srcset ? ' imagesrcset="' + srcset + '" imagesizes="' + sizes + '"' : '') +
      ' fetchpriority="high">\n';
    html = html.replace('</head>', preload + '</head>');
  }

  // Keep the server-rendered slides: without this the client script rebuilds
  // them with CSS backgrounds and downloads the full-size originals again.
  return html
    .replace("slidesEl.innerHTML = '';", () => "const ssrHero = slidesEl.children.length === heroSlides.length;\n  if(!ssrHero) slidesEl.innerHTML = '';")
    .replace("dotsEl.innerHTML = '';", () => "if(!ssrHero) dotsEl.innerHTML = '';")
    .replace('heroSlides.forEach((s,i)=>{', () => 'if(!ssrHero) heroSlides.forEach((s,i)=>{')
    .replace('</head>', () => HERO_CSS + '</head>');
}

// Homepage product cards: load a 640px WebP instead of the full-size upload.
// Covers both the server-rendered cards and the client script that redraws them.
function optimizeProducts(html){
  const fallback = "this.onerror=null;this.src=this.dataset.orig;";
  html = html
    .replace(/<img src="(https:\/\/i\.ibb\.co\/[^"]+)"( alt="[^"]*\| FASHIONISTA")/g, (match, src, alt) => {
      const url = encodeURIComponent(src.replace(/&amp;/g, '&'));
      return `<img src="/_vercel/image?url=${url}&amp;w=480&amp;q=70" data-orig="${src}" onerror="${fallback}"${alt}`;
    })
    .replace('<img src="${p.imageUrl}" alt="${p.name}', () =>
      '<img src="${p.imageUrl.startsWith(\'https://i.ibb.co/\') ? \'/_vercel/image?url=\' + encodeURIComponent(p.imageUrl) + \'&w=480&q=70\' : p.imageUrl}" data-orig="${p.imageUrl}" onerror="' + fallback + '" alt="${p.name}');

  // Optimize all remaining direct homepage imgbb images (collage, reels and
  // product cards with non-standard alt text) that bypassed the old matcher.
  return html.replace(/<img\b([^>]*?)\bsrc="(https:\/\/i\.ibb\.co\/[^"]+)"([^>]*)>/gi,
    (match, before, original, after) => {
      const url = encodeURIComponent(original.replace(/&amp;/g, '&'));
      return `<img${before}src="/_vercel/image?url=${url}&amp;w=480&amp;q=70" data-orig="${original}" onerror="${fallback}"${after}>`;
    });
}

module.exports = async function handler(req, res){
  const send = res.send.bind(res);
  res.send = body => send(typeof body === 'string' ? optimizeProducts(optimizeHero(body)) : body);
  return homePage(req, res);
};
