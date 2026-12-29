// Panel /panel/guias/: armador de enlaces, resultados por video, personas,
// enlaces vistos y guías. Todo texto de la base va por textContent.
import { montarLogin } from './panel-login.js';
import { etiqueta, armarEnlace } from '../data/enlace-video.js';

const $ = (s) => document.querySelector(s);
const enviar = (ruta, cuerpo) => fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
  .catch(() => new Response(null, { status: 599 }));
const errorDe = async (r, porDefecto) => (await r.json().catch(() => ({}))).error ?? porDefecto;
const td = (texto, clase) => { const c = document.createElement('td'); c.textContent = texto ?? ''; if (clase) c.className = clase; return c; };
const fila = (...celdas) => { const tr = document.createElement('tr'); tr.append(...celdas); return tr; };
const vacio = (cols, texto) => fila(Object.assign(td(texto), { colSpan: cols }));
const soles = (c) => (c ? `S/ ${(c / 100).toLocaleString('es-PE', { maximumFractionDigits: 0 })}` : '');
const hora = (iso) => (iso ? new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' }) : '');
const hoyLima = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
let admin = false;

function mostrar(vista) {
  $('#login').hidden = vista !== 'login';
  $('#app').hidden = vista !== 'app';
  $('#salir').hidden = vista === 'login';
  if (vista !== 'app') $('#quien').textContent = '';
}

// ── Guías ──
let guias = [];
async function cargarGuias() {
  const r = await fetch('/api/equipo/guias', { cache: 'no-store' }).catch(() => null);
  if (r?.status === 401) { mostrar('login'); return false; }
  mostrar('app');
  const d = r?.ok ? await r.json().catch(() => null) : null;
  if (!d) { $('#g-msg').textContent = 'No pudimos cargar las guías. Revisa tu conexión y recarga la página.'; return true; }
  admin = d.admin;
  $('#quien').textContent = `Entraste como ${d.email}`;
  guias = d.guias;
  $('#a-guia').replaceChildren(...guias.filter((g) => g.activa).map((g) => Object.assign(document.createElement('option'), { value: g.id, textContent: `${g.titulo} (${g.id})` })));
  $('#guias').replaceChildren(...(guias.length ? guias.map((g) => {
    const editar = document.createElement('button');
    editar.type = 'button'; editar.className = 'gp-enlace'; editar.textContent = 'Editar';
    editar.addEventListener('click', () => {
      $('#g-id').value = g.id; $('#g-titulo').value = g.titulo; $('#g-promesa').value = g.promesa; $('#g-enlace').value = g.enlace;
      $('#g-lista').checked = g.tipo === 'lista'; ajustarLista();
      $('#g-activa').checked = g.activa; $('#g-id').focus();
    });
    const acc = td(); acc.append(editar);
    return fila(td(g.id), td(g.titulo), td(g.tipo === 'lista' ? 'Lista de interesados' : g.enlace), td(g.activa ? 'Activa' : 'Apagada'), acc);
  }) : [vacio(5, 'Todavía no hay guías. Crea la primera aquí arriba.')]));
  armar();
  return true;
}
// Una lista de interesados (la clase) no lleva archivo.
function ajustarLista() {
  const lista = $('#g-lista').checked;
  $('#g-enlace').disabled = lista;
  $('#g-enlace').required = !lista;
}
$('#g-lista').addEventListener('change', ajustarLista);
$('#guia').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#g-btn').disabled = true;
  const r = await enviar('/api/equipo/guias', { id: $('#g-id').value, titulo: $('#g-titulo').value, promesa: $('#g-promesa').value,
    tipo: $('#g-lista').checked ? 'lista' : 'archivo', enlace: $('#g-enlace').value, activa: $('#g-activa').checked });
  $('#g-btn').disabled = false;
  if (r.status === 401) return mostrar('login');
  if (!r.ok) { $('#g-msg').textContent = await errorDe(r, 'No se pudo guardar. Intenta de nuevo.'); return; }
  $('#g-msg').textContent = `Guía «${$('#g-id').value}» guardada.`;
  $('#guia').reset(); $('#g-activa').checked = true;
  cargarGuias();
});

// ── Armador de enlaces ──
function armar() {
  const tipo = $('#a-tipo').value;
  for (const el of document.querySelectorAll('[data-si]')) el.hidden = el.dataset.si !== tipo;
  const o = etiqueta({ canal: $('#a-canal').value, pieza: $('#a-pieza').value, palabra: $('#a-palabra').value, dia: $('#a-dia').value });
  const destino = { tipo, guia: $('#a-guia').value, ruta: tipo === 'reservar' ? $('#a-reserva').value : $('#a-pagina').value };
  const url = o ? armarEnlace(destino, o) : null;
  $('#a-res').hidden = !url;
  $('#a-msg').textContent = url ? '' : (tipo === 'guia' && !guias.some((g) => g.activa) ? 'Primero crea una guía (abajo, en «Guías»).'
    : 'Completa la palabra del video y el día para ver el enlace.');
  if (!url) return;
  $('#a-url').textContent = url;
  $('#a-etq').textContent = o;
  $('#a-probar').href = `${url}${url.includes('?') ? '&' : '?'}equipo=1`;
}
$('#armar').addEventListener('input', armar);
$('#armar').addEventListener('submit', (e) => e.preventDefault());
const copiar = async (texto, boton) => {
  try { await navigator.clipboard.writeText(texto); const antes = boton.textContent; boton.textContent = 'Copiado'; setTimeout(() => { boton.textContent = antes; }, 1500); }
  catch { $('#a-msg').textContent = 'No se pudo copiar: selecciona el texto y cópialo a mano.'; }
};
$('#a-copiar').addEventListener('click', (e) => copiar($('#a-url').textContent, e.currentTarget));
$('#a-copiar-etq').addEventListener('click', (e) => copiar($('#a-etq').textContent, e.currentTarget));

// ── Resultados ──
async function cargarResultados() {
  const q = new URLSearchParams({ desde: $('#p-desde').value, hasta: $('#p-hasta').value });
  $('#csv').href = `/api/equipo/origen?${q}&csv=1`;
  $('#r-msg').textContent = 'Cargando…';
  const r = await fetch(`/api/equipo/origen?${q}`, { cache: 'no-store' }).catch(() => null);
  if (r?.status === 401) return mostrar('login');
  const d = r?.ok ? await r.json().catch(() => null) : null;
  if (!d) { $('#r-msg').textContent = 'No pudimos cargar los resultados. Recarga la página.'; return; }
  $('#r-msg').textContent = '';
  $('#p-desde').value = d.periodo.desde; $('#p-hasta').value = d.periodo.hasta;
  const s = d.resumen;
  $('#resumen').replaceChildren(...[
    [s.personas_con_datos, 'personas dejaron sus datos'], [s.personas_con_origen, 'de ellas vinieron con etiqueta de video'],
    [s.compras, 'compras en la web'], [s.compras_con_origen, 'con un video atribuido'],
  ].map(([n, t]) => { const c = document.createElement('div'); c.className = 'gp-cifra'; const b = document.createElement('b'); b.textContent = n; const sp = document.createElement('span'); sp.textContent = t; c.append(b, sp); return c; }));
  $('#filas').replaceChildren(...(d.filas.length ? d.filas.map((f) => fila(td(f.origen), td(f.visitas, 'n'), td(f.empezaron, 'n'), td(f.dejaron_datos, 'n'),
    td(f.pidieron_taller, 'n'), td(f.tocaron_whatsapp, 'n'), td(f.compras, 'n'), td(soles(f.monto_centimos), 'n'), td(f.compras_primer_video, 'n'),
    td(f.agendaron_con_link, 'n'), td(f.tambien_paso_por.join(', ')))) : [vacio(11, 'Sin visitas con etiqueta en este periodo.')]));

  document.querySelector('[data-admin]').hidden = !admin;
  $('#personas').replaceChildren(...(d.personas.length ? d.personas.map((p) => {
    const celdas = [td(p.nombre), td(p.whatsapp), td(p.correo), td(p.primer_video), td(p.ultimo_video),
      td(p.pasadas.map((x) => `${x.origen || 'sin video'} · ${x.guia}`).join('\n')), td(p.acepta_novedades ? 'Sí' : 'No')];
    celdas[5].style.whiteSpace = 'pre-line';
    if (admin) {
      const acc = td();
      for (const [accion, texto, pregunta] of [
        ['quitar_novedades', 'Quitar de novedades', '¿Quitar a esta persona de novedades y promociones?'],
        ['borrar_datos', 'Borrar datos', '¿Borrar nombre, correo, WhatsApp y respuestas de esta persona? No se puede deshacer.'],
      ]) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'gp-enlace'; b.textContent = texto; b.style.display = 'block';
        b.addEventListener('click', async () => {
          if (!confirm(pregunta)) return;
          b.disabled = true;
          const res = await enviar('/api/equipo/origen', { accion, whatsapp: p.whatsapp, correo: p.correo });
          if (!res.ok) { b.disabled = false; $('#r-msg').textContent = await errorDe(res, 'No se pudo. Recarga la página.'); return; }
          cargarResultados();
        });
        acc.append(b);
      }
      celdas.push(acc);
    }
    return fila(...celdas);
  }) : [vacio(admin ? 8 : 7, 'Nadie dejó sus datos en este periodo.')]));

  $('#vistos').replaceChildren(...(d.enlaces.vistos.length ? d.enlaces.vistos.map((v) => fila(td(v.origen), td(hora(v.primera)), td(hora(v.ultima)),
    td(v.hoy, 'n'), td(v.ultima_prueba ? `prueba · ${hora(v.ultima_prueba)}` : ''))) : [vacio(5, 'Ningún enlace con etiqueta recibió visitas todavía.')]));
  $('#rotos-caja').hidden = !d.enlaces.rotos.length;
  $('#rotos').replaceChildren(...d.enlaces.rotos.map((x) => fila(td(x.guia_id), td(x.origen), td(x.veces, 'n'), td(hora(x.ultima)))));
}
$('#periodo').addEventListener('submit', (e) => { e.preventDefault(); cargarResultados(); });

async function cargar() {
  if (!$('#a-dia').value) $('#a-dia').value = hoyLima();
  if (await cargarGuias()) cargarResultados();
}

montarLogin({ onEntrar: cargar });
cargar();
