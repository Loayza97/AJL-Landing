// Pestaña «Disponibilidad»: lo que comparten el cajón del día (Tarea 12) y los
// editores de la semana (Tarea 13) para editar sin perder nada:
//   crearVistaPrevia(...)  pide `simular` 300 ms después del último cambio; una
//                          respuesta vieja nunca pinta sobre un borrador más nuevo
//   pintarVista(...)       la caja dorada (frases), los avisos ámbar y el error
//   pintarFuera(...)       la caja roja de citas fuera, con «Abrir cita», «WhatsApp»
//                          y «Pasar a video» (con su confirmación en línea)
//   franjaGuardado(...)    «Guardado. Ya está en la web.» con «Deshacer»
//   ultimoCambio(datos)    «Último cambio: Romi, hace 3 min» y el aviso pendiente
// Todo lo que viene del servidor se pinta con textContent.
import { validarCambio } from '../../server/reservas/cambios-disponibilidad.mjs';
import { lineaCita, enlaceWhatsapp, haceTexto } from '../../server/reservas/cajon-disponibilidad.mjs';
import { simular } from './panel-disp-api.js';
import { el } from './panel-disp-mes.js';

export const ESPERA_MS = 300;

export function boton(texto, clase, alTocar, atributos = {}) {
  const b = el('button', clase, texto);
  b.type = 'button';
  for (const [k, v] of Object.entries(atributos)) {
    if (v === false || v == null) continue;
    if (k === 'foco') b.dataset.foco = v; else b.setAttribute(k, v === true ? '' : v);
  }
  if (alTocar) b.addEventListener('click', alTocar);
  return b;
}

// La vista previa de un borrador. `pedir(cambios)` en cada cambio; `lista(cambios)` dice
// si la respuesta que se ve es la de esos cambios (sin eso, «Guardar» espera).
//   estado: 'vacio' | 'invalido' (falla la validación local) | 'cargando' | 'listo' | 'error'
export function crearVistaPrevia({ nutricionistas, alCambiar }) {
  const v = { estado: 'vacio', clave: null, frases: [], avisos: [], fuera: [], error: null, status: 0 };
  let seq = 0;
  let espera = null;
  let ultimos = [];

  function pedir(cambios, { forzar = false } = {}) {
    const clave = JSON.stringify(cambios);
    if (!forzar && clave === v.clave && v.estado !== 'error') return;
    clearTimeout(espera);
    seq += 1;
    ultimos = cambios;
    Object.assign(v, { clave, frases: [], avisos: [], fuera: [], error: null, status: 0 });
    if (!cambios.length) { v.estado = 'vacio'; alCambiar(); return; }
    const malo = cambios.map((c) => validarCambio(c, nutricionistas())).find(Boolean);
    if (malo) { v.estado = 'invalido'; v.error = malo; alCambiar(); return; }
    v.estado = 'cargando';
    alCambiar();
    const mio = seq;
    espera = setTimeout(async () => {
      const r = await simular(cambios);
      if (mio !== seq) return; // el borrador cambió mientras tanto: esta respuesta ya no vale
      if (r.ok) Object.assign(v, { estado: 'listo', frases: r.frases ?? [], avisos: r.avisos ?? [], fuera: r.fuera ?? [] });
      else Object.assign(v, { estado: 'error', error: r.status === 401 ? 'Vuelve a entrar para ver la vista previa.' : r.error, status: r.status });
      alCambiar();
    }, ESPERA_MS);
  }
  return {
    v,
    pedir,
    reintentar: () => pedir(ultimos, { forzar: true }),
    lista: (cambios) => v.estado === 'listo' && v.clave === JSON.stringify(cambios),
    reiniciar: () => { clearTimeout(espera); seq += 1; ultimos = []; Object.assign(v, { estado: 'vacio', clave: null, frases: [], avisos: [], fuera: [], error: null }); },
  };
}

// Llena `nodo` (una región aria-live que se conserva entre repintados) con la vista previa.
export function pintarVista(nodo, vista) {
  const { v } = vista;
  const hijos = [];
  if (v.estado === 'cargando') hijos.push(el('p', 'dp-vista dp-vista--espera', 'Calculando cómo queda…'));
  if (v.estado === 'listo') {
    for (const f of v.frases) hijos.push(el('p', 'dp-vista', f));
    if (!v.frases.length) hijos.push(el('p', 'dp-vista', 'Al guardar, nada cambia en la web.'));
    for (const a of v.avisos) hijos.push(el('p', 'dp-aviso', a));
  }
  if (v.estado === 'invalido') hijos.push(el('p', 'dp-alerta', v.error));
  if (v.estado === 'error') hijos.push(el('div', 'dp-alerta dp-alerta--fila', el('span', '', v.error), boton('Reintentar', 'dp-b2', () => vista.reintentar())));
  nodo.replaceChildren(...hijos);
}

// La caja roja. `lista`: entradas de `fuera` (simular, guardar o el GET del mes).
// `o`: { titulo, ayuda, confirmando, pasando, mensajes, alAbrir(f), alPedirVideo(f), alConfirmarVideo(f), alCancelarVideo() }.
//   confirmando: reservaId cuya confirmación de «Pasar a video» está abierta; pasando(reservaId): si su envío
//   está en vuelo (el botón queda deshabilitado: un doble clic no manda dos avisos al paciente).
//   mensajes: { [reservaId]: texto } (errores de «Abrir cita» o «Pasar a video»).
export function pintarFuera(nodo, lista, o) {
  if (!lista.length) { nodo.replaceChildren(); nodo.hidden = true; return; }
  nodo.hidden = false;
  const filas = lista.map((f) => {
    const fila = el('div', 'dp-fuera-f', el('p', '', lineaCita(f)));
    const wa = enlaceWhatsapp(f.whatsapp);
    const acciones = el('div', 'dp-fuera-acc',
      boton('Abrir cita', 'dp-b2', () => o.alAbrir(f), { foco: `abrir-${f.reservaId}` }));
    if (wa) {
      const a = el('a', 'dp-b2', 'WhatsApp');
      Object.assign(a, { href: wa, target: '_blank', rel: 'noopener' });
      a.setAttribute('aria-label', `WhatsApp de ${f.paciente || 'la cita'} (${f.hora})`);
      acciones.append(a);
    }
    if (f.pasarAVideo) acciones.append(boton('Pasar a video', 'dp-b2', () => o.alPedirVideo(f), { foco: `video-${f.reservaId}`, 'aria-expanded': String(o.confirmando === f.reservaId) }));
    fila.append(acciones);
    if (o.confirmando === f.reservaId) {
      const conf = el('div', 'dp-conf', el('p', 't', `¿Pasar a video la cita de las ${f.hora}?`),
        el('p', '', 'Se hace ahora, aunque no guardes el día. Se cambia su evento de Google Calendar (con link de Meet), Google le avisa al paciente, le llega un correo con su cita virtual y al equipo le llega un aviso.'),
        el('div', 'dp-conf-acc',
          boton(o.pasando?.(f.reservaId) ? 'Pasando a video…' : 'Pasar a video y avisarle', 'dp-b1', () => o.alConfirmarVideo(f),
            { foco: `video-si-${f.reservaId}`, disabled: Boolean(o.pasando?.(f.reservaId)) }),
          boton('Cancelar', 'dp-b2', () => o.alCancelarVideo(), { disabled: Boolean(o.pasando?.(f.reservaId)) })));
      conf.setAttribute('role', 'group');
      fila.append(conf);
    }
    const msj = o.mensajes?.[f.reservaId];
    if (msj) { const p = el('p', 'dp-fuera-msj', msj); p.setAttribute('role', 'alert'); fila.append(p); }
    return fila;
  });
  nodo.replaceChildren(el('p', 'dp-fuera-t', o.titulo), ...(o.ayuda ? [el('p', 'dp-fuera-ayuda', o.ayuda)] : []), ...filas);
}

export const tituloFuera = (n, texto = 'queda fuera de su nuevo horario', plural = 'quedan fuera de su nuevo horario') =>
  (n === 1 ? `1 cita ${texto}` : `${n} citas ${plural}`);

export function franjaGuardado({ texto = 'Guardado. Ya está en la web.', alDeshacer, deshaciendo = false }) {
  const f = el('div', 'dp-ok', el('span', '', texto));
  f.setAttribute('role', 'status');
  if (alDeshacer) f.append(boton(deshaciendo ? 'Deshaciendo…' : 'Deshacer', 'dp-b2', alDeshacer, { disabled: deshaciendo, foco: 'deshacer' }));
  return f;
}

// «Último cambio: Romi, hace 3 min» y, si quedó algo sin escribir en Google, el aviso pendiente.
export function ultimoCambio(datos, ahora = new Date()) {
  const partes = [];
  const u = datos?.ultimoCambio;
  if (u?.en) partes.push(el('p', 'dp-mut', `Último cambio: ${u.nombre || String(u.por || '').split('@')[0]}, ${haceTexto(u.en, ahora)}`));
  if (datos?.avisosPendientes) partes.push(el('p', 'dp-pend', 'Aviso en el calendario pendiente.'));
  return partes.length ? el('div', 'dp-ultimo', ...partes) : null;
}
