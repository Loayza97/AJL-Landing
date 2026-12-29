// ─── Página del checklist del demo local (27-dic-2026) ─────────────────────────
// Mismo formato que propuestas-diseno/v3/entregable/mezcla/PROBAR.html: la lista a un lado y el celular al otro.
// Por fila: código, de dónde parte, qué tocar (nombre exacto del botón), qué debería verse, «Llevarme ahí», Bien / Mal
// y nota. Arriba: contador, «Solo pendientes», «Solo lo que cambió» y «Copiar mis notas». Las notas se guardan en este navegador.
// 28-dic-2026: las filas con `cambio` (vistas.mjs) guardan su marca con otra llave (llave + '@28dic'), así su «Bien» o
// «Mal» de antes no cuenta y salen sin marcar, con qué cambió al lado. Las demás conservan su marca.
// window.__probar.correr(llave) hace la fila entera (preparar, pasos y comprobar): lo usa scripts/demo-recorrer.mjs.
import { FILAS, GRUPOS, APARTE, RETIRADOS, llave } from './vistas.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// JSON dentro de <script>: sin «</script>» posible.
const enScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

export function paginaProbar(personas) {
  const enlaces = Object.fromEntries(personas.filter((p) => p.enlace).map((p) => [p.id, p.enlace]));
  const filas = FILAS.map((f) => ({ ...f, llave: llave(f) }));
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex, nofollow">
<title>Probar el funnel · demo local</title>
<style>
  * { box-sizing: border-box; } body { margin: 0; font: 16px/1.45 system-ui, -apple-system, sans-serif; color: #202a4d; background: #f4f1e8; }
  button, select { font: inherit; color: inherit; } button, a.b { min-height: 44px; padding: 0 14px; border: 1.5px solid #202a4d; border-radius: 999px; background: #fff; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
  button.p { background: #202a4d; color: #fff; } h1 { font-size: 1.25rem; margin: 0 0 4px; } h2 { font-size: 1.05rem; margin: 22px 0 8px; }
  .cab { position: sticky; top: 0; z-index: 3; background: #f4f1e8; padding: 12px 0 10px; border-bottom: 1px solid #cfc8b6; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .cab p { margin: 0; flex: 1 1 100%; } main { max-width: 1240px; margin: 0 auto; padding: 0 16px 40px; }
  .f { background: #fff; border: 1px solid #ded7c4; border-radius: 14px; padding: 12px 14px; margin: 0 0 10px; } .f.act { border: 2px solid #202a4d; }
  .f.bien { background: #f0f7ee; } .f.mal { background: #fdf0ec; } .f p { margin: 4px 0; } .cod { font-weight: 700; margin-right: 8px; } .t { font-weight: 700; }
  .cond, .q { color: #5a5f73; font-size: .9375rem; } .f ol { margin: 6px 0; padding-left: 20px; } .ac { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .ac button[aria-pressed="true"] { background: #202a4d; color: #fff; }
  textarea { width: 100%; min-height: 44px; margin-top: 8px; padding: 8px 10px; border: 1px solid #cfc8b6; border-radius: 10px; font: inherit; }
  .marco { position: fixed; inset: 0; z-index: 10; display: none; flex-direction: column; background: #f4f1e8; } .marco.ab { display: flex; }
  .barra { display: flex; gap: 8px; align-items: center; padding: 8px; } .barra .que { flex: 1; font-size: .875rem; line-height: 1.3; max-height: 3.9em; overflow: auto; }
  .barra button { min-height: 40px; padding: 0 10px; font-size: .875rem; }
  iframe { flex: 1; width: 100%; border: 0; background: #fcfbf6; } iframe.carga { visibility: hidden; }
  #avisonotas { margin: 2px 0 0; font-size: .875rem; color: #2e6b3a; } #avisonotas.malo { color: #a12a2a; font-weight: 600; }
  .otras { margin: 6px 0; padding: 6px 10px; border-left: 3px solid #a12a2a; background: #fbeaea; font-size: .9375rem; }
  .f.pend { border-left: 6px solid #d99a00; } .f.pend .cod::after { content: 'Por revisar'; margin-left: 8px; padding: 1px 8px; border-radius: 999px; background: #fdecc0; color: #6b4a00; font-size: .75rem; font-weight: 700; vertical-align: 2px; }
  .previa { margin: 6px 0; padding: 6px 10px; border-left: 3px solid #5a5f73; background: #f1f1f4; font-size: .9375rem; }
  .camb { margin: 6px 0; padding: 6px 10px; border-left: 3px solid #b8860b; background: #fbf5e6; font-size: .9375rem; }
  .aparte .f { padding: 8px 12px; } .aparte .f p { margin: 2px 0; } .nota { color: #5a5f73; font-size: .875rem; }
  @media (min-width: 900px) {
    main { display: grid; grid-template-columns: 440px minmax(0, 1fr); gap: 28px; }
    .marco { position: sticky; inset: auto; top: 0; align-self: start; display: flex; height: 100vh; background: none; }
    iframe { flex: none; width: 390px; margin: 0 auto; border: 10px solid #111827; border-radius: 34px; box-sizing: content-box; height: min(844px, calc(100vh - 90px)); }
    body.compu iframe { width: min(1280px, calc(100vw - 560px)); border-radius: 12px; border-width: 6px; }
    .barra .cerrar { display: none; } .lista { min-width: 0; }
  }
</style>
</head>
<body>
<main>
  <section class="lista">
    <div class="cab"><h1>Probar el funnel · demo local</h1><p id="cuenta" role="status"></p><p id="avisonotas" role="status"></p>
      <button id="solo" aria-pressed="false">Solo pendientes</button><button id="cambio" aria-pressed="false">Solo lo que cambió</button><button id="copiar">Copiar mis notas</button>
      <button id="vista" aria-pressed="false">Ver en computadora</button>
      <a class="b" href="/api/demo/correos" target="_blank">Bandeja de correos</a><button id="reiniciar">Reiniciar los datos</button></div>
    <p class="nota">Todo es de mentira: base local, correos simulados (no sale ninguno) y calendario simulado. «Llevarme ahí» deja los datos como la fila los necesita: puede deshacer lo que hiciste en otra fila.</p>
    <div id="filas"></div>
    <h2>No son pantallas: entradas, decisiones y tareas automáticas</h2><div class="aparte" id="aparte"></div>
    <h2>Retirados (sus códigos no se reutilizan)</h2><div class="aparte" id="retirados"></div>
  </section>
  <section class="marco" aria-label="Celular">
    <div class="barra"><button class="cerrar">Lista</button><div class="que" aria-live="polite">Toca «Llevarme ahí» en una fila.</div><button class="recargar">Recargar</button></div>
    <iframe title="Funnel" src="about:blank"></iframe>
  </section>
</main>
<script>
const FILAS = ${enScript(filas)};
// Marca de cada fila: las que se rehicieron tras la ronda del 28-dic vuelven a quedar por revisar (llave@28dic2), con la nota anterior a la vista.
FILAS.forEach((f) => { f.previa = f.rehecho ? f.llave + '@28dic' : ''; f.marca = f.rehecho ? f.llave + '@28dic2' : f.cambio ? f.llave + '@28dic' : f.llave; });
const GRUPOS = ${enScript(GRUPOS)};
const APARTE = ${enScript(APARTE)};
const RETIRADOS = ${enScript(RETIRADOS)};
const ENLACES = ${enScript(enlaces)};
(function () {
  const $ = (s) => document.querySelector(s), marco = $('.marco'), fr = $('iframe'), K = 'ajl-demo-probar-v1';
  let notas = {}; try { notas = JSON.parse(localStorage.getItem(K) || '{}'); } catch { /* sin almacenamiento */ }
  const guardaLocal = () => { try { localStorage.setItem(K, JSON.stringify(notas)); } catch { /* sin almacenamiento */ } };
  // 28-dic-2026: las notas se guardan también en la Mac (/api/demo/notas), las mismas desde localhost, la IP o el celular.
  const api = (cuerpo) => fetch('/api/demo/notas', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo) }).then((x) => x.json());
  const avisa = (t, mal) => { const a = $('#avisonotas'); a.textContent = t; a.classList.toggle('malo', !!mal); };
  const pendientes = new Set();
  let tSubir = null;
  const subir = () => { clearTimeout(tSubir); tSubir = setTimeout(async () => {
    const ms = [...pendientes]; pendientes.clear();
    try { for (const m of ms) { const r = await api({ accion: 'guardar', marca: m, nota: notas[m] || {} }); if (!r.ok) throw 0; } avisa('Notas guardadas en la Mac.'); }
    catch { ms.forEach((m) => pendientes.add(m)); avisa('No pude guardar en la Mac; quedan en este navegador. Reintento al próximo cambio.', true); }
  }, 400); };
  const guarda = (marca) => { guardaLocal(); if (marca) { pendientes.add(marca); subir(); } };
  async function sincroniza() {
    try {
      const r = await api({ accion: 'combinar', notas });
      if (!r.ok) throw 0;
      notas = r.notas || {}; guardaLocal(); pinta();
      const n = Object.values(notas).filter((x) => x && (x.v || x.n)).length;
      avisa(r.conflictos?.length ? 'Ojo: ' + r.conflictos.length + ' vistas tienen dos notas distintas; están las dos en su fila.' : n + ' notas guardadas en la Mac.', !!r.conflictos?.length);
    } catch { avisa('No pude leer las notas de la Mac; ves solo las de este navegador.', true); }
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const texto = (a) => ({ toca: () => 'Toca «' + a[1] + '»', elige: () => 'Marca «' + a[1] + '»', escribe: () => 'Escribe «' + a[2].replace('{correo}', 'un correo nuevo').replace('{wsp}', 'un número nuevo') + '» en ' + a[3],
    marca: () => 'Marca ' + a[2], primero: () => 'Toca ' + a[2], atras: () => 'Toca «atrás» del navegador' }[a[0]] || (() => a.join(' ')))();
  let grupo = '', html = '';
  FILAS.forEach((r, i) => {
    if (r.grupo !== grupo) { grupo = r.grupo; html += '<h2 data-g="' + grupo + '">' + esc(GRUPOS[grupo]) + '</h2>'; }
    const antes = (r.antes || []).length ? ' · «Llevarme ahí» ya hizo: ' + r.antes.map(texto).join(', ') : '';
    html += '<article class="f" data-i="' + i + '" data-g="' + r.grupo + '"><p><span class="cod">' + r.cod + '</span><span class="t">' + esc(r.nom) + '</span></p>'
      + '<p class="cond">' + esc(r.cond + antes) + '</p>'
      + '<ol>' + (r.pasos.length ? r.pasos.map((p) => '<li>' + esc(texto(p)) + '</li>').join('') : '<li>No toques nada: mira.</li>') + '</ol>'
      + '<p><b>Deberías ver:</b> ' + esc(r.ve) + '</p>'
      + (r.cambio ? '<p class="camb"><b>Cambió (28-dic).</b> ' + esc(r.cambio) + '</p>' : '')
      + (r.rehecho ? '<p class="previa" data-previa></p>' : '')
      + '<div class="ac"><button class="p ir">Llevarme ahí</button><button data-v="bien" aria-pressed="false">Bien</button><button data-v="mal" aria-pressed="false">Mal</button></div>'
      + '<p class="otras" hidden></p>'
      + '<textarea rows="1" aria-label="Nota de ' + r.cod + '" placeholder="Nota"></textarea></article>';
  });
  $('#filas').innerHTML = html;
  const lista = (l) => l.map(([c, n, m]) => '<article class="f"><p><span class="cod">' + c + '</span><span class="t">' + esc(n) + '</span></p><p class="cond">' + esc(m) + '</p></article>').join('');
  $('#aparte').innerHTML = lista(APARTE); $('#retirados').innerHTML = lista(RETIRADOS);
  const filas = [...document.querySelectorAll('#filas .f')];
  function pinta() {
    let ok = 0, mal = 0; const solo = $('#solo').getAttribute('aria-pressed') === 'true', camb = $('#cambio').getAttribute('aria-pressed') === 'true';
    filas.forEach((f) => { const r = FILAS[f.dataset.i], n = notas[r.marca] || {}; if (n.v === 'bien') ok++; if (n.v === 'mal') mal++;
      f.classList.toggle('bien', n.v === 'bien'); f.classList.toggle('mal', n.v === 'mal'); f.querySelectorAll('[data-v]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === n.v)));
      f.hidden = (solo && !!n.v) || (camb && !r.cambio); const t = f.querySelector('textarea'); if (t !== document.activeElement) t.value = n.n || '';
      f.classList.toggle('pend', !!r.cambio && !n.v);
      const pv = f.querySelector('[data-previa]'); if (pv) { const a = notas[r.previa] || {}; pv.innerHTML = '<b>Corregido después de tu revisión.</b> ' + esc(r.rehecho) + (a.v || a.n ? '<br><b>Tu nota anterior' + (a.v ? ' (' + a.v + ')' : '') + ':</b> ' + esc(a.n || '') : ''); }
      const o = f.querySelector('.otras'); o.hidden = !(n.otras || []).length; o.innerHTML = (n.otras || []).map((x) => '<b>Otra nota de otro navegador:</b> ' + esc((x.v || '') + (x.n ? ' · ' + x.n : ''))).join('<br>'); });
    document.querySelectorAll('#filas h2').forEach((h) => { h.hidden = !filas.some((f) => f.dataset.g === h.dataset.g && !f.hidden); });
    const nc = FILAS.filter((r) => r.cambio).length, okc = FILAS.filter((r) => r.cambio && (notas[r.marca] || {}).v).length;
    $('#cuenta').textContent = 'Revisadas ' + (ok + mal) + ' de ' + FILAS.length + ' · pendientes ' + (FILAS.length - ok - mal) + ' · con problema ' + mal + ' · cambiaron ' + nc + ' (revisadas ' + okc + ')';
  }

  // ── Mover el celular ──
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  // El WhatsApp también es nuevo en cada corrida: con uno repetido saldría el aviso «ya pediste tu plan».
  const numeroDe = (u) => '9' + String([...u].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100000000, 7)).padStart(8, '0');
  const poner = (s, unico) => s.replace(/\\{(\\w+)\\}/g, (m, k) => (k === 'correo' ? unico : k === 'wsp' ? numeroDe(unico) : ENLACES[k] || m));
  const doc = () => { try { return fr.contentDocument; } catch { return null; } };
  const visible = (e) => { if (!e) return false; const s = getComputedStyle(e); return e.getClientRects().length > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const limpio = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  function busca(a) {
    const d = doc(); if (!d || !d.body) return null;
    if (a[0] === 'escribe' || a[0] === 'marca') { const e = d.querySelector(a[1]); return visible(e) ? e : null; }
    if (a[0] === 'primero') return [...d.querySelectorAll(a[1])].find((e) => visible(e) && !e.disabled) || null;
    const todos = [...d.querySelectorAll('button, a, label, summary, [role="button"]')].filter(visible);
    return todos.find((e) => limpio(e.innerText) === a[1]) || todos.find((e) => limpio(e.innerText).startsWith(a[1])) || null;
  }
  async function hace(a, unico) {
    if (a[0] === 'atras') { fr.contentWindow.history.back(); await espera(900); return; }
    let e = null;
    for (let t = 0; t < 60 && !(e = busca(a)); t++) await espera(150);
    if (!e) throw new Error('No encontré: ' + texto(a));
    if (a[0] === 'escribe') { e.focus(); e.value = poner(a[2], unico); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (a[0] === 'marca') { if (!e.checked) e.click(); }
    else e.click();
    await espera(a[0] === 'escribe' || a[0] === 'marca' ? 60 : 450);
  }
  function llego(r) {
    const d = doc(); if (!d || !d.body) return false;
    const l = r.llega;
    if (l.url) return fr.contentWindow.location.href.includes(l.url);
    if (l.sel) return [...d.querySelectorAll(l.sel)].some(visible);
    if (l.texto) return limpio(d.body.innerText).includes(l.texto);
    return false;
  }
  const carga = (u) => new Promise((r) => { const l = () => { fr.removeEventListener('load', l); r(); }; fr.addEventListener('load', l); fr.src = u; });
  async function preparar(r, unico) {
    if (r.prep) {
      const res = await fetch('/api/demo/preparar', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(r.prep) }).then((x) => x.json()).catch(() => ({}));
      if (!res.ok) throw new Error('No pude preparar los datos de la fila');
    }
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('ajl')) sessionStorage.removeItem(k);
    for (const k of ['ajl-pidio-2dias', 'ajl_plan2_memoria']) localStorage.removeItem(k);
    localStorage.setItem('ajl-como-lead', '1');
    for (const [k, v] of Object.entries(r.guarda?.session || {})) sessionStorage.setItem(k, poner(JSON.stringify(v), unico));
    for (const [k, v] of Object.entries(r.guarda?.local || {})) localStorage.setItem(k, v);
    await carga('about:blank');
    await carga(poner(r.url, unico));
    for (const a of r.antes || []) await hace(a, unico);
  }
  let turno = 0;
  async function ir(r) {
    const mio = ++turno; marco.classList.add('ab'); fr.classList.add('carga'); $('.que').textContent = 'Preparando…';
    const unico = 'rosa-' + Date.now().toString(36) + '@demo.test';
    try { await preparar(r, unico); } catch (e) { if (mio === turno) $('.que').textContent = e.message; }
    if (mio !== turno) return;
    fr.classList.remove('carga');
    $('.que').innerHTML = '<b>' + r.cod + '</b> ' + (r.pasos.length ? r.pasos.map((p) => esc(texto(p))).join(' → ') : 'Mira: ' + esc(r.ve));
  }
  // Para el script que recorre todo: la fila completa y si llegó.
  window.__probar = {
    llaves: FILAS.map((f) => f.llave),
    async correr(k) {
      const r = FILAS.find((f) => f.llave === k);
      const unico = 'rosa-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '@demo.test';
      try {
        await preparar(r, unico);
        for (const a of r.pasos) await hace(a, unico);
        for (let t = 0; t < 60; t++) { if (llego(r)) return { ok: true }; await espera(150); }
        return { ok: false, error: 'No llegó: ' + JSON.stringify(r.llega), url: fr.contentWindow.location.href };
      } catch (e) { return { ok: false, error: e.message, url: fr.contentWindow?.location?.href }; }
    },
  };

  $('#filas').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const f = b.closest('.f'), r = FILAS[f.dataset.i];
    if (b.classList.contains('ir')) { filas.forEach((x) => x.classList.toggle('act', x === f)); ir(r); return; }
    const n = notas[r.marca] || (notas[r.marca] = {}); n.v = n.v === b.dataset.v ? '' : b.dataset.v; guarda(r.marca); pinta();
  });
  $('#filas').addEventListener('input', (e) => { const f = e.target.closest('.f'), c = FILAS[f.dataset.i].marca; (notas[c] || (notas[c] = {})).n = e.target.value; guarda(c); });
  $('#cambio').addEventListener('click', (e) => { e.target.setAttribute('aria-pressed', String(e.target.getAttribute('aria-pressed') !== 'true')); e.target.classList.toggle('p'); pinta(); });
  $('#solo').addEventListener('click', (e) => { e.target.setAttribute('aria-pressed', String(e.target.getAttribute('aria-pressed') !== 'true')); e.target.classList.toggle('p'); pinta(); });
  $('#vista').addEventListener('click', (e) => { const c = document.body.classList.toggle('compu'); e.target.setAttribute('aria-pressed', String(c)); e.target.textContent = c ? 'Ver en celular' : 'Ver en computadora'; });
  $('#reiniciar').addEventListener('click', async (e) => {
    const b = e.target;
    if (!b.dataset.seguro) { b.dataset.seguro = '1'; b.textContent = '¿Seguro? Toca otra vez'; setTimeout(() => { delete b.dataset.seguro; b.textContent = 'Reiniciar los datos'; }, 4000); return; }
    b.disabled = true; b.textContent = 'Reiniciando…';
    await fetch('/api/demo/reiniciar', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' }).catch(() => {});
    b.disabled = false; delete b.dataset.seguro; b.textContent = 'Reiniciar los datos';
  });
  $('#copiar').addEventListener('click', async (e) => {
    const t = FILAS.filter((r) => notas[r.marca] && (notas[r.marca].v || notas[r.marca].n)).map((r) => r.cod + (r.sub ? ' (' + r.sub + ')' : '') + ' ' + r.nom + ': ' + (notas[r.marca].v || 'nota') + (notas[r.marca].n ? ' · ' + notas[r.marca].n : '')).join('\\n') || 'Sin notas todavía.';
    const listo = () => { e.target.textContent = 'Copiado'; setTimeout(() => { e.target.textContent = 'Copiar mis notas'; }, 1500); };
    try { await navigator.clipboard.writeText(t); listo(); } catch { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); listo(); }
  });
  $('.cerrar').addEventListener('click', () => marco.classList.remove('ab'));
  $('.recargar').addEventListener('click', () => fr.contentWindow.location.reload());
  if (new URLSearchParams(location.search).has('cambio')) { const b = $('#cambio'); b.setAttribute('aria-pressed', 'true'); b.classList.add('p'); }
  pinta();
  sincroniza();
})();
</script>
</body>
</html>`;
}
