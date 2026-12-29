// ─── Página de guías · navegador ────────────────────────────────────────────
// Un dato por pantalla; cada paso se guarda en /api/guia al continuar. El
// origen y el código de visita salen de sessionStorage 'ajl_origen' (los pone
// el script del <head> del Layout). Si guardar falla dos veces, se ofrece
// WhatsApp: nadie se queda sin camino.

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

const g = new URLSearchParams(location.search).get('g') || '';
let pestana = null;
try { pestana = JSON.parse(sessionStorage.getItem('ajl_origen') || 'null'); } catch {}
if (!pestana || typeof pestana.v !== 'string') {
  pestana = { o: null, en: null, v: `g${Math.random().toString(36).slice(2, 14)}` };
  try { sessionStorage.setItem('ajl_origen', JSON.stringify(pestana)); } catch {}
}
const comun = { visita: pestana.v, g, o: pestana.o, oe: pestana.en };
const estado = { nombre: '', enlace: '', lista: false, respuestas: {} };

function mostrar(paso) {
  for (const s of $$('.rs-paso[data-paso]')) s.hidden = s.dataset.paso !== paso;
  const caja = $(`.rs-paso[data-paso="${paso}"]`);
  $('input:not([type=hidden]):not(.gu-trampa):not([type=checkbox])', caja)?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function ponerNombre(nombre) {
  estado.nombre = nombre;
  for (const el of $$('[data-nombre]')) el.textContent = nombre;
}

async function pedir(cuerpo, intentos = 2) {
  for (let i = 0; i < intentos; i++) {
    try {
      const r = await fetch('/api/guia', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ ...comun, ...cuerpo }) });
      const d = await r.json().catch(() => ({}));
      if (r.status >= 500 && !d.sinCupo && i + 1 < intentos) continue;
      return { status: r.status, ...d };
    } catch {
      if (i + 1 === intentos) return { status: 0 };
    }
  }
  return { status: 0 };
}
const avisar = (form, texto) => { $('.rs-error', form).textContent = texto || ''; };
const ocupado = (form, si) => { const b = $('button[type=submit]', form); if (b) b.disabled = si; };

// Resultado común de un paso: error de dato, volver a empezar, o falla → WhatsApp.
function resolver(form, r) {
  if (r.status === 200 && r.ok) return true;
  if (r.status === 400) { avisar(form, r.error); return false; }
  if (r.status === 404) { mostrar('no-disponible'); return false; }
  if (r.reiniciar) { mostrar('nombre'); return false; }
  mostrar('error');
  return false;
}

function alCompletar(r) {
  estado.enlace = r.enlace;
  estado.lista = Boolean(r.lista);
  if (r.nombre) ponerNombre(r.nombre);
  if (r.enlace) $('[data-enlace-guia]').href = r.enlace;
  try { window.gtag?.('event', 'generate_lead', { guia: g }); } catch {}
}

function enviarPaso(paso, extraer, siguiente) {
  const form = $(`form[data-paso="${paso}"]`);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    avisar(form, '');
    ocupado(form, true);
    const datos = extraer(form);
    const r = await pedir({ accion: 'paso', paso, trampa: $('.gu-trampa')?.value || '', ...datos });
    ocupado(form, false);
    if (resolver(form, r)) siguiente(r, datos);
  });
}

enviarPaso('nombre', (f) => ({ valor: $('input[name=nombre]', f).value }), (r, d) => {
  if (r.enlace || r.lista) { alCompletar(r); mostrar(pantallaFinal()); return; } // campo trampa
  ponerNombre(d.valor.trim().replace(/\s+/g, ' ').split(' ')[0]);
  mostrar('email');
});
enviarPaso('email', (f) => ({ valor: $('input[name=email]', f).value }), () => mostrar('whatsapp'));
enviarPaso('whatsapp', (f) => ({
  valor: $('input[name=whatsapp]', f).value, codigo: $('select[name=codigo]', f).value, novedades: $('input[name=novedades]', f).checked,
}), (r) => { alCompletar(r); mostrar('respuestas'); });

// Las dos preguntas: un toque cada una; con las dos (o con «Saltar») se pasa al final.
// Una lista (la clase) no tiene archivo: su final dice «estás en la lista».
const pantallaFinal = () => (estado.lista ? 'final-lista' : 'final');
async function cerrarRespuestas() {
  if (Object.keys(estado.respuestas).length) await pedir({ accion: 'paso', paso: 'respuestas', valor: estado.respuestas }, 1);
  mostrar(pantallaFinal());
}
for (const grupo of $$('[data-pregunta]')) {
  grupo.addEventListener('click', (e) => {
    const b = e.target.closest('[data-valor]');
    if (!b) return;
    for (const x of $$('[data-valor]', grupo)) x.setAttribute('aria-pressed', String(x === b));
    estado.respuestas[grupo.dataset.pregunta] = b.dataset.valor;
    if ($$('[data-pregunta]').every((x) => estado.respuestas[x.dataset.pregunta])) cerrarRespuestas();
  });
}
$('[data-saltar]').addEventListener('click', cerrarRespuestas);

// Aparato reconocido.
$('[data-abrir-reconocido]').addEventListener('click', async (e) => {
  const boton = e.currentTarget; // después del await, e.currentTarget ya es null
  boton.disabled = true;
  const r = await pedir({ accion: 'abrir' });
  boton.disabled = false;
  if (r.status === 200 && r.ok) { alCompletar(r); mostrar(pantallaFinal()); return; }
  if (r.reiniciar) { mostrar('nombre'); return; }
  mostrar(r.status === 404 ? 'no-disponible' : 'error');
});
$('[data-no-soy]').addEventListener('click', async () => {
  await pedir({ accion: 'salir' }, 1);
  ponerNombre('');
  mostrar('nombre');
});

// Pantalla final.
$('[data-enlace-guia]').addEventListener('click', () => { pedir({ accion: 'abierta' }, 1); });
// Solo se confirma si el servidor lo guardó con un WhatsApp; si no, se vuelven a pedir los datos.
$('[data-taller]')?.addEventListener('click', async (e) => {
  const boton = e.currentTarget;
  boton.disabled = true;
  const r = await pedir({ accion: 'taller' });
  if (r.status === 200 && r.ok) { $('[data-taller-ok]').hidden = false; return; }
  boton.disabled = false;
  if (r.reiniciar) { mostrar('nombre'); return; }
  mostrar('error');
});

// Arranque.
(async () => {
  try {
    const q = new URLSearchParams({ g, v: pestana.v, ...(pestana.o ? { o: pestana.o, oe: pestana.en || '' } : {}) });
    const r = await fetch(`/api/guia?${q}`);
    const d = await r.json();
    if (d.prueba && !document.documentElement.classList.contains('como-lead')) {
      const banda = $('#gu-prueba');
      banda.textContent = `Prueba · origen ${pestana.o || '(sin origen)'} · guía ${g || '(ninguna)'} · anotado`;
      banda.hidden = false;
    }
    if (!d.guia) { mostrar('no-disponible'); return; }
    for (const el of $$('[data-guia-titulo]')) el.textContent = d.guia.titulo;
    for (const el of $$('[data-guia-promesa]')) el.textContent = d.guia.promesa;
    if (d.guia.tipo === 'lista') {
      estado.lista = true;
      for (const el of $$('[data-texto-lista]')) el.textContent = el.dataset.textoLista;
    }
    if (d.reconocido) { ponerNombre(d.reconocido.nombre); mostrar('reconocido'); return; }
    mostrar('nombre');
  } catch {
    mostrar('error');
  }
})();
