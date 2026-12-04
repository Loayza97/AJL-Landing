// Panel /panel/, «Link de pareja» (Plan Parejas): desde la fila de la persona 1 de una compra se crea un solo link
// para los dos. El servidor guarda dos filas y devuelve solo la URL de la 1. Todo el texto de la base va con textContent.
import { cargarLinks, mostrarLogin } from './panel-links.js';
import { TIPOS_LINK } from '../../server/agenda/tipos.mjs';
import { productoDeTipo, citasDePlan, etiquetaPlan } from '../../server/agenda/opciones.mjs';
import { planDeLinkPareja, chipPareja } from '../../server/suscripciones/vista-parejas.mjs';

const $ = (s) => document.querySelector(s);
let actual = null; // { id, plan, whatsapp }

const llenar = (sel, lista, vacio, elegido = '') => {
  sel.replaceChildren(new Option(vacio, ''), ...lista.map((o) => new Option(o.etiqueta, o.id)));
  sel.value = lista.some((o) => o.id === elegido) ? elegido : '';
};
const revisar = () => { $('#pp-crear').disabled = !$('#pp-tipo').value || !$('#pp-cita').value; };
const mensaje = (t = '') => { $('#pp-msg').textContent = t; $('#pp-msg').hidden = !t; };

export function abrirLinkPareja(f) {
  const plan = planDeLinkPareja(f);
  if (!plan) return;
  actual = { id: f.id, plan, whatsapp: f.whatsapp };
  $('#pp-paciente').textContent = `${[f.nombres, f.apellido_paterno].filter(Boolean).join(' ')} · ${chipPareja(f.pareja)} · ${etiquetaPlan(plan) ?? plan}`;
  const tipos = Object.entries(TIPOS_LINK).filter(([id]) => productoDeTipo(id, plan)).map(([id, t]) => ({ id, etiqueta: `${t.nombre} · ${t.etiqueta}` }));
  llenar($('#pp-tipo'), tipos, 'Elige el tipo de cita', f.duracion_min === 30 ? 'c30v' : 's60');
  llenar($('#pp-cita'), citasDePlan(plan), 'Elige qué cita es');
  mensaje();
  $('#pp-form').hidden = false; $('#pp-creado').hidden = true; $('#pp-copiar').textContent = 'Copiar';
  revisar();
  $('#pp-dialogo').showModal();
}

async function crear(e) {
  e.preventDefault();
  if (!actual) return;
  $('#pp-crear').disabled = true;
  const cuerpo = { tipo: $('#pp-tipo').value, plan: actual.plan, cita: $('#pp-cita').value, pareja_de: actual.id };
  const r = await fetch('/api/equipo/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }).catch(() => null);
  if (r?.status === 401) { $('#pp-dialogo').close(); mostrarLogin(); return; }
  const d = await r?.json().catch(() => null);
  if (!d?.ok) { revisar(); mensaje(d?.error || 'No se pudo crear el link. Intenta de nuevo.'); return; }
  mensaje();
  $('#pp-url').value = d.url;
  const numero = actual.whatsapp ? actual.whatsapp.replace(/\D/g, '') : '';
  $('#pp-wa').href = `https://wa.me/${numero}?text=${encodeURIComponent(`Agenda las citas de los dos en AJL Nutrición aquí (sirve una sola vez): ${d.url}`)}`;
  $('#pp-form').hidden = true; $('#pp-creado').hidden = false;
  cargarLinks();
}

$('#pp-form').addEventListener('submit', crear);
$('#pp-tipo').addEventListener('change', revisar);
$('#pp-cita').addEventListener('change', revisar);
for (const id of ['#pp-cerrar', '#pp-listo']) $(id).addEventListener('click', () => $('#pp-dialogo').close());
$('#pp-copiar').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#pp-url').value); $('#pp-copiar').textContent = 'Copiado'; }
  catch { $('#pp-url').select(); }
});
