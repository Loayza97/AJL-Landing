// Selector de primera hora (P3): calendario del mes con las horas del día
// elegido, separadas en mañana y tarde. Lo usan /reservar/ y /reservar/reubicar/.
// La disponibilidad la decide el servidor; aquí solo se pinta y se elige.
import { NOMBRE_MODALIDAD, nodoDonde } from './donde.js';
const hoyLima = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const sumarDias = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hora12 = (h) => { const [hh, mm = '00'] = String(h).split(':'); const n = parseInt(hh, 10); return `${n % 12 || 12}:${mm} ${n >= 12 ? 'p. m.' : 'a. m.'}`; };
// Fin de un bloque que empieza a las `h` («17:00») y dura `min` minutos, en «HH:MM».
const sumarMin = (h, min) => { const [hh, mm = '00'] = String(h).split(':'); const t = parseInt(hh, 10) * 60 + parseInt(mm, 10) + min; return `${Math.floor(t / 60) % 24}:${String(t % 60).padStart(2, '0')}`; };
// «5:00 p. m. – 7:00 p. m.»: cada hora sin cortes por dentro (en el celular el rango se parte solo en el guion).
const rango = (h, min) => [h, sumarMin(h, min)].map((x) => hora12(x).replace(/ /g, '\u00a0')).join(' – ');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDia = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const fmtMes = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const conMayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nombreDia = (f) => conMayuscula(fmtDia.format(new Date(`${f}T12:00:00Z`)).replace(',', ''));
const nombreMes = (mes) => conMayuscula(fmtMes.format(new Date(`${mes}-15T12:00:00Z`)).replace(' de ', ' '));
const DIAS_VENTANA = 42; // seis semanas, igual que HASTA_DIAS del servidor

// Celdas de un mes (AAAA-MM) con la semana empezando en lunes; null = hueco.
function celdasDelMes(mes) {
  const primero = `${mes}-01`;
  const lunesAntes = (new Date(`${primero}T12:00:00Z`).getUTCDay() + 6) % 7;
  const celdas = Array(lunesAntes).fill(null);
  for (let f = primero; f.slice(0, 7) === mes; f = sumarDias(f, 1)) celdas.push(f);
  return celdas;
}

// bloqueMin (Plan Parejas): cada hora es el inicio de un bloque de esos minutos y se muestra como
// rango («5:00 p. m. – 7:00 p. m.»). Sin él, la hora sola, como siempre.
// onMarcar (/reservar/, Alejandro, 22-dic-2026: al tocar la hora «de frente me está lanzando a la otra página»):
// tocar una hora solo la marca y avisa con onMarcar(elección); otra la cambia, y cambiar de día, modalidad o
// nutricionista la desmarca (onMarcar(null)). Quien llama aparta la hora con su propio «Continuar».
// Sin onMarcar, tocar la hora la elige al momento con onElegir, como siempre (agenda y reubicar).
export function montarSelector(raiz, { producto, duracion, onElegir, onMarcar = null, urlHoras, modalidades = ['presencial', 'video'], onError, nutricionista = '', bloqueMin = null }) {
  // Desde hoy: se puede reservar el mismo día (Alejandro, 2026-11-12; antes desde mañana).
  const inicio = hoyLima();
  const limite = sumarDias(inicio, DIAS_VENTANA);
  // Todos los meses entre hoy y el límite (seis semanas pueden tocar tres meses).
  const meses = [];
  for (let f = inicio; f <= limite; f = sumarDias(f, 1)) if (!meses.includes(f.slice(0, 7))) meses.push(f.slice(0, 7));
  const estado = { modalidad: modalidades[0], nutricionista, mes: meses[0], fecha: null, datos: null, producto, duracion, bloqueMin, marcada: null };
  const desmarcar = () => { if (estado.marcada) { estado.marcada = null; onMarcar?.(null); } };
  raiz.innerHTML = `
    <div class="sel-filtros">
      <div class="sel-modalidad" role="group" aria-label="Modalidad"${modalidades.length < 2 ? ' hidden' : ''}>
        ${modalidades.map((m) => `<button type="button" data-modalidad="${m}">${NOMBRE_MODALIDAD[m]}</button>`).join('')}
      </div>
      <div class="sel-donde"></div>
      <p class="sel-etq">Elige a tu nutricionista</p>
      <p class="sel-toca">👆 Toca una foto para conocer a cada nutricionista</p>
      <div class="sel-nutris"></div>
      <div class="sel-perfil" aria-live="polite"></div>
    </div>
    <div class="sel-cuerpo">
      <div class="sel-cal">
        <div class="sel-cal-cab"><button type="button" class="sel-prev" aria-label="Mes anterior">‹</button><b class="sel-mes"></b><button type="button" class="sel-next" aria-label="Mes siguiente">›</button></div>
        <div class="sel-grilla" role="grid"></div>
      </div>
      <div class="sel-dia" aria-live="polite"></div>
    </div>`;
  const $ = (s) => raiz.querySelector(s);
  const porFecha = () => new Map((estado.datos?.dias ?? []).map((d) => [d.fecha, d.horas]));
  // Cada carga lleva un número: si la persona cambia de filtro antes de que llegue
  // la respuesta anterior, esa respuesta vieja se descarta y no pisa a la nueva.
  let ultimaCarga = 0;

  async function cargar() {
    const carga = ++ultimaCarga;
    desmarcar();
    $('.sel-dia').innerHTML = '<p class="sel-msg">Buscando horarios…</p>';
    const p = new URLSearchParams({ desde: inicio, dias: String(DIAS_VENTANA + 1), modalidad: estado.modalidad });
    if (estado.producto) { p.set('producto', estado.producto); p.set('duracion', String(estado.duracion)); }
    if (estado.nutricionista) p.set('nutricionista', estado.nutricionista);
    let r = null;
    try {
      r = await fetch(urlHoras ? urlHoras(p) : `/api/reservas/horas?${p}`);
      if (!r.ok) throw new Error(String(r.status));
      const datos = await r.json();
      if (carga !== ultimaCarga) return;
      if (!Array.isArray(datos?.dias) || !Array.isArray(datos?.nutricionistas)) throw new Error('respuesta incompleta');
      estado.datos = datos;
    } catch {
      if (carga !== ultimaCarga) return;
      // Quien monta el selector puede encargarse de un status (p. ej. 410 de un link vencido).
      if (r && !r.ok && onError?.(r.status)) return;
      $('.sel-dia').innerHTML = '<p class="sel-msg">No pudimos cargar los horarios. Intenta de nuevo en un momento.</p>';
      return;
    }
    const horas = porFecha();
    if (!horas.get(estado.fecha)?.length) estado.fecha = estado.datos.dias.find((d) => d.horas.length)?.fecha ?? null;
    if (estado.fecha) estado.mes = estado.fecha.slice(0, 7);
    pintar();
  }

  function botonHora(h, equipo) {
    const n = equipo[h.nutricionista_id];
    const marcada = estado.marcada?.inicio === h.inicio && estado.marcada?.nutricionista === h.nutricionista_id;
    return `<button type="button" class="sel-hora"${onMarcar ? ` aria-pressed="${marcada}"` : ''} data-inicio="${esc(h.inicio)}" data-nutri="${esc(h.nutricionista_id)}" data-nombre="${esc(n?.nombre ?? '')}">`
      + `<b>${estado.bloqueMin ? rango(h.hora, estado.bloqueMin) : hora12(h.hora)}</b><span>${n?.foto ? `<img src="${esc(n.foto)}" alt="">` : ''}${esc(n?.nombre ?? '')}</span></button>`;
  }

  function pintar() {
    raiz.querySelectorAll('[data-modalidad]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modalidad === estado.modalidad)));
    $('.sel-donde').replaceChildren(nodoDonde(estado.modalidad, null, { corto: true }));
    // Sin datos todavía (cargando, o la carga falló) el calendario igual se puede
    // mover de mes; antes eso rompía la página con «e.datos.nutricionistas» (Clarity, nov-2026).
    const nutris = estado.datos?.nutricionistas ?? [];
    const equipo = Object.fromEntries(nutris.map((n) => [n.id, n]));
    // Burbujas con la cara de cada una: al tocar, solo sus horas y una franja de una línea.
    // Alejandro, 22-dic-2026: en el celular la tarjeta del perfil «llena toda la pantalla» y había
    // que bajar para marcar la fecha. Eligió la opción B: franja «Horas de…» y el perfil completo
    // en una hoja que sube desde abajo; y sin «Ver perfil» bajo cada foto («ya no sería necesario»).
    $('.sel-nutris').classList.toggle('sel-nutris--elegida', Boolean(estado.nutricionista));
    $('.sel-nutris').innerHTML = nutris.map((n) => `<button type="button" data-filtro="${esc(n.id)}" aria-pressed="${estado.nutricionista === n.id}" aria-label="Ver las horas de ${esc(n.nombre)}">`
      + `${n.foto ? `<img src="${esc(n.foto)}" alt="">` : ''}<b>${esc(n.nombre)}</b></button>`).join('');
    const elegida = equipo[estado.nutricionista];
    estado.elegida = elegida;
    $('.sel-perfil').innerHTML = elegida
      ? `<div class="sel-franja">${elegida.foto ? `<img src="${esc(elegida.foto)}" alt="">` : ''}<div><b>Horas de ${esc(elegida.nombre)}</b>${elegida.tema ? `<small>${esc(elegida.tema)}</small>` : ''}</div>`
        + `${elegida.perfil ? '<button type="button" class="sel-ver-perfil" aria-haspopup="dialog">Ver perfil</button>' : ''}</div>`
      : '';

    const horas = porFecha();
    const primerDia = (estado.datos?.dias ?? []).find((d) => d.horas.length);

    // Calendario del mes.
    $('.sel-mes').textContent = nombreMes(estado.mes);
    $('.sel-prev').disabled = estado.mes === meses[0];
    $('.sel-next').disabled = estado.mes === meses[meses.length - 1];
    const cab = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => `<span class="sel-sem">${d}</span>`).join('');
    $('.sel-grilla').innerHTML = cab + celdasDelMes(estado.mes).map((f) => {
      if (!f) return '<span></span>';
      const n = Number(f.slice(8));
      if (!horas.get(f)?.length) return `<span class="sel-d sel-d--off">${n}</span>`;
      return `<button type="button" class="sel-d" data-fecha="${f}" aria-pressed="${f === estado.fecha}" aria-label="${esc(nombreDia(f))}">${n}</button>`;
    }).join('');

    // Mientras no hay datos, el mensaje de abajo («Buscando horarios…» o el de error) se queda.
    if (!estado.datos) return;

    // Horas del día elegido, en mañana y tarde.
    const delDia = horas.get(estado.fecha) ?? [];
    if (!delDia.length) {
      $('.sel-dia').innerHTML = `<p class="sel-msg">${primerDia ? 'Elige un día marcado en el calendario.' : 'No hay horas libres en las próximas seis semanas con estos filtros. Prueba otra modalidad o quita el filtro de nutricionista.'}</p>`;
      return;
    }
    const grupo = (titulo, lista) => (lista.length ? `<p class="sel-etq">${titulo}</p><div class="sel-horas${estado.bloqueMin ? ' sel-horas--bloque' : ''}">${lista.map((h) => botonHora(h, equipo)).join('')}</div>` : '');
    $('.sel-dia').innerHTML = `<b class="sel-dia-t">${esc(nombreDia(estado.fecha))}</b>`
      + grupo('Mañana', delDia.filter((h) => parseInt(h.hora, 10) < 12)) + grupo('Tarde', delDia.filter((h) => parseInt(h.hora, 10) >= 12));
  }

  // Mientras se aparta (o reubica) una hora, los demás toques en horas se ignoran:
  // un doble toque mandaba dos pedidos y retenía dos horas (auditoría 23-nov-2026).
  let eligiendo = false;

  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.classList.contains('sel-ver-perfil')) { abrirPerfil(estado.elegida, b); return; }
    if (b.classList.contains('sel-hora') && onMarcar) {
      estado.marcada = { inicio: b.dataset.inicio, nutricionista: b.dataset.nutri, modalidad: estado.modalidad, nutricionistaNombre: b.dataset.nombre };
      raiz.querySelectorAll('.sel-hora').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      onMarcar({ ...estado.marcada });
    } else if (b.classList.contains('sel-hora')) {
      if (eligiendo) return;
      eligiendo = true;
      new Promise((ok) => ok(onElegir({ inicio: b.dataset.inicio, nutricionista: b.dataset.nutri, modalidad: estado.modalidad, nutricionistaNombre: b.dataset.nombre })))
        .catch((err) => console.error(err))
        .finally(() => { eligiendo = false; });
    } else if (b.dataset.modalidad) {
      estado.modalidad = b.dataset.modalidad; cargar();
    } else if (b.dataset.filtro) {
      // Tocar a la persona ya elegida quita el filtro y vuelve a mostrar a todas.
      estado.nutricionista = estado.nutricionista === b.dataset.filtro ? '' : b.dataset.filtro; cargar();
    } else if (b.dataset.fecha) {
      if (b.dataset.fecha !== estado.fecha) desmarcar();
      estado.fecha = b.dataset.fecha; pintar();
    } else if (b.classList.contains('sel-prev')) {
      estado.mes = meses[Math.max(0, meses.indexOf(estado.mes) - 1)]; pintar();
    } else if (b.classList.contains('sel-next')) {
      estado.mes = meses[Math.min(meses.length - 1, meses.indexOf(estado.mes) + 1)]; pintar();
    }
  });

  // El perfil completo, en una hoja que sube desde abajo (22-dic-2026). Se cierra con la ×,
  // con «Ver horas de…», tocando afuera, con Esc o arrastrándola hacia abajo; el foco vuelve a «Ver perfil».
  function abrirPerfil(n, origen) {
    if (!n?.perfil || document.querySelector('.sel-hoja')) return;
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const velo = document.createElement('div');
    velo.className = 'sel-velo';
    const hoja = document.createElement('div');
    hoja.className = 'sel-hoja';
    hoja.setAttribute('role', 'dialog');
    hoja.setAttribute('aria-modal', 'true');
    hoja.setAttribute('aria-label', `Perfil de ${n.nombre}`);
    hoja.innerHTML = '<div class="sel-hoja-asa" aria-hidden="true"></div><button type="button" class="sel-hoja-cerrar" aria-label="Cerrar">×</button>'
      + `<div class="sel-hoja-cab">${n.foto ? `<img src="${esc(n.foto)}" alt="">` : ''}<div><h3>${esc(n.nombre)}</h3>${n.tema ? `<small>${esc(n.tema)}</small>` : ''}</div></div>`
      + `<p>${esc(n.perfil)}</p><button type="button" class="rs-btn sel-hoja-listo">Ver horas de ${esc(n.nombre)}</button>`
      + '<button type="button" class="sel-hoja-todas">Ver horas de todo el equipo</button>';
    document.body.append(velo, hoja);
    requestAnimationFrame(() => requestAnimationFrame(() => { velo.classList.add('is-on'); hoja.classList.add('is-on'); }));
    hoja.querySelector('.sel-hoja-cerrar').focus({ preventScroll: true });
    const alTeclado = (e) => {
      if (e.key === 'Escape') cerrar();
      if (e.key === 'Tab') {
        const f = [...hoja.querySelectorAll('button')];
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', alTeclado);
    function cerrar(despues) {
      document.removeEventListener('keydown', alTeclado);
      velo.classList.remove('is-on'); hoja.classList.remove('is-on');
      setTimeout(() => { velo.remove(); hoja.remove(); }, quieto ? 0 : 280);
      if (despues) despues(); else if (origen?.isConnected) origen.focus({ preventScroll: true });
    }
    velo.addEventListener('click', () => cerrar());
    hoja.querySelector('.sel-hoja-cerrar').addEventListener('click', () => cerrar());
    hoja.querySelector('.sel-hoja-listo').addEventListener('click', () => cerrar());
    hoja.querySelector('.sel-hoja-todas').addEventListener('click', () => cerrar(() => { estado.nutricionista = ''; cargar(); }));
    let y0 = null;
    hoja.addEventListener('touchstart', (e) => { y0 = hoja.scrollTop > 0 ? null : e.touches[0].clientY; }, { passive: true });
    hoja.addEventListener('touchmove', (e) => { if (y0 == null) return; const d = e.touches[0].clientY - y0; if (d > 0) hoja.style.transform = `translateY(${d}px)`; }, { passive: true });
    hoja.addEventListener('touchend', (e) => {
      if (y0 == null) return;
      const d = e.changedTouches[0].clientY - y0;
      hoja.style.transform = ''; y0 = null;
      if (d > 90) cerrar();
    });
  }

  cargar();
  // recargar(cambios): vuelve a pedir las horas; con { producto, duracion, bloqueMin }, para otro producto
  // (en /reservar/ el mismo selector sirve a un plan individual y al Plan Parejas).
  return {
    recargar(cambios = {}) {
      for (const k of ['producto', 'duracion', 'bloqueMin']) if (k in cambios) estado[k] = cambios[k];
      return cargar();
    },
  };
}
