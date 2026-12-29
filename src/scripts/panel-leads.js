// Panel /panel/leads/: una tarjeta por persona; al tocarla, su detalle. Todo texto de la base va por textContent.
import { montarLogin } from './panel-login.js';

const $ = (s) => document.querySelector(s);
const PASOS = { empezo: 'Empezó', plan: 'Recibió plan', presupuesto: 'Respondió presupuesto', agendo: 'Agendó', clase: 'Lista de clase' };
const hora = (iso) => (iso ? new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' }) : '');
const nodo = (tag, clase, texto) => Object.assign(document.createElement(tag), { className: clase || '', textContent: texto ?? '' });
let leads = [];

function mostrar(vista) {
  $('#login').hidden = vista !== 'login';
  $('#app').hidden = vista !== 'app';
  $('#salir').hidden = vista !== 'app';
  if (vista !== 'app') $('#quien').textContent = '';
}

function tarjeta(l) {
  const d = document.createElement('details');
  d.className = 'ld-lead';
  const s = document.createElement('summary');
  const arriba = nodo('div', 'ld-arriba');
  const chips = nodo('span');
  if (l.prueba) chips.append(nodo('span', 'ld-chip ld-chip--prueba', 'Prueba'), ' ');
  if (l.menor) chips.append(nodo('span', 'ld-chip ld-chip--prueba', 'Menor de 18'), ' ');
  chips.append(nodo('span', 'ld-chip', PASOS[l.paso]));
  arriba.append(nodo('span', '', l.nombre || 'Sin nombre'), chips);
  s.append(arriba,
    nodo('span', 'ld-chico', [hora(l.creado), l.video || 'sin video'].join(' · ')),
    nodo('span', 'ld-chico', [l.whatsapp, l.correo].filter(Boolean).join(' · ') || 'Sin contacto todavía'));
  const det = nodo('div', 'ld-detalle');
  const dl = document.createElement('dl');
  const x = l.detalle;
  const datos = [
    ['Reto', l.reto], ['Presupuesto', l.presupuesto], ['Videollamada', hora(l.videollamada)],
    ['Lista de clase', l.listaClase ? 'Sí' : 'No'], ['Novedades', l.novedades ? 'Aceptó' : 'No aceptó'],
    ['Peso', x.peso && `${x.peso} kg`], ['Talla', x.talla && `${x.talla} cm`], ['Edad', x.edad], ['Sexo', x.sexo], ['Su día', x.actividad],
    ['Nivel', x.nivel && `${x.nivel} kcal`], ['Abrió su plan (sin robots)', x.vistas !== undefined ? `${x.vistas} veces` : null],
    ['Ya intentó', x.intento], ['Cómo le fue', x.comoLeFue], ['Cuándo empezar', x.urgencia],
    ['ID de ManyChat (vino en el enlace)', l.manychat],
    ['Aceptó', x.permiso && `${x.permiso} (${hora(x.permisoEn)})`],
  ];
  for (const [t, v] of datos) if (v !== null && v !== undefined && v !== '') dl.append(nodo('dt', '', t), nodo('dd', '', String(v)));
  det.append(dl);
  if (l.whatsapp && !l.menor) {
    const a = nodo('a', 'ld-wsp', 'Escribir por WhatsApp');
    a.href = `https://wa.me/${l.whatsapp.replace(/\D/g, '')}`;
    a.target = '_blank'; a.rel = 'noopener noreferrer';
    det.append(a);
  }
  d.append(s, det);
  return d;
}

// Visitas → empezaron → recibieron plan, por día y video.
function pintarResumen(filas) {
  const cuerpo = $('#resumen-filas');
  cuerpo.replaceChildren(...filas.map((f) => {
    const tr = document.createElement('tr');
    const [, m, d] = f.dia.split('-');
    tr.append(nodo('td', '', `${d}/${m}`), nodo('td', 'ld-video', f.origen || 'sin etiqueta'),
      ...[f.visitas, f.empezaron, f.planes].map((n) => nodo('td', 'ld-n', String(n))));
    return tr;
  }));
  const suma = (k) => filas.reduce((s, f) => s + f[k], 0);
  $('#resumen-total').textContent = `30 días: ${suma('visitas')} visitas · ${suma('empezaron')} empezaron · ${suma('planes')} recibieron plan`;
}

// Por página, cuántos llegan a cada paso; y qué correo trae visitas. Los dos cuentan desde que se empezó a medir (`desde`).
function pintarFunnel(f) {
  const sinDatos = 'Se empieza a contar con la primera visita desde un correo o el primer toque a un botón';
  const desde = f && `Desde el ${new Date(f.desde).toLocaleDateString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric' })}`;
  $('#funnel-total').textContent = desde ? `${desde} · por página, cuántos llegan a cada paso` : sinDatos;
  $('#correos-total').textContent = desde ? `${desde} · ${f.correos.reduce((s, c) => s + c.visitas, 0)} visitas` : sinDatos;
  const fila = (...celdas) => { const tr = document.createElement('tr'); tr.append(...celdas); return tr; };
  $('#funnel-filas').replaceChildren(...(f?.pasos ?? []).flatMap(({ pagina, pasos }) => {
    const titulo = nodo('th', '', pagina);
    titulo.colSpan = 3;
    const cab = fila(titulo);
    cab.className = 'ld-grupo';
    return [cab, ...pasos.map((p, i) => {
      const antes = pasos[i - 1]?.n;
      // Más que el paso anterior no es un avance: volvieron otro día (su plan se cuenta solo la primera vez que lo abren).
      return fila(nodo('td', '', p.paso), nodo('td', 'ld-n', String(p.n)),
        nodo('td', 'ld-n', i && antes && p.n <= antes ? `${Math.round((p.n / antes) * 100)} %` : ''));
    })];
  }));
  $('#correos-filas').replaceChildren(...(f?.correos ?? []).map((c) => fila(nodo('td', '', c.nombre),
    nodo('td', 'ld-n', c.enviados == null ? 'sin dato' : String(c.enviados)), nodo('td', 'ld-n', String(c.visitas)))));
}

// Pasadas cuyo contacto es de otra ficha: no se unen solas.
function pintarRevisar(casos) {
  $('#revisar').hidden = !casos.length;
  $('#revisar-total').textContent = `${casos.length} por revisar`;
  $('#revisar-lista').replaceChildren(...casos.map((c) => {
    const li = document.createElement('li');
    li.append(nodo('strong', '', c.nombre || 'Sin nombre'),
      ` escribió el ${c.tipo === 'correo' ? 'correo' : 'WhatsApp'} ${c.contacto}, que es de la ficha de ${c.otraFicha || 'sin nombre'} (${hora(c.creado)})`);
    return li;
  }));
}

function pintar() {
  const p = $('#paso').value;
  const ver = leads.filter((l) => !p || l.paso === p);
  $('#cuenta').textContent = `${ver.length} de ${leads.length} personas`;
  $('#lista').replaceChildren(...ver.map(tarjeta));
}

async function cargar() {
  $('#msg').textContent = 'Cargando…';
  const r = await fetch('/api/equipo/leads', { cache: 'no-store' }).catch(() => null);
  if (r?.status === 401) { $('#msg').textContent = ''; return mostrar('login'); }
  const d = r?.ok ? await r.json().catch(() => null) : null;
  if (!d) { $('#msg').textContent = 'No pudimos cargar los leads. Recarga la página.'; return; }
  $('#msg').textContent = '';
  mostrar('app');
  $('#quien').textContent = `Entraste como ${d.email}`;
  leads = d.leads;
  pintarResumen(d.resumen || []);
  pintarFunnel(d.funnel);
  pintarRevisar(d.revisar || []);
  pintar();
}

$('#paso').addEventListener('change', pintar);
montarLogin({ onEntrar: cargar });
cargar();
