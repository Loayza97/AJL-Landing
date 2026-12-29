// «Generar link de reserva» del panel (spec 2026-11-10): plan, duración y forma de pago con selectores.
// «Un solo pago» y «Mensual automático» dan el link de siempre (/reservar/?plan=…&meses=…[&forma=mensual]) con
// el dominio de donde se abre el panel; generarlo no crea nada en Mercado Pago. «Mensual, ya tiene cita»
// (2026-11-11, antes el módulo «Cobrar con suscripción») crea un link de un solo uso a nombre del paciente
// (/suscribirse/?l=…, vence en 7 días) que cobra mes a mes sin agendar: para quien ya tiene su cita.
// Con Culqi encendido se elige con qué se cobra (29-dic-2026): ese link lleva además un código (&k=…) que da el
// servidor. Mercado Pago viene marcado siempre; Culqi, por ahora, solo en un pago.
import { conCodigo, consejoPago } from '../data/links-reserva.js';

const caja = document.getElementById('gen-link');
if (caja) {
  const $ = (s) => caja.querySelector(s);
  const planes = JSON.parse(caja.dataset.planes);
  let mensualAbierto = true;
  let parejasAbiertas = true;
  let culqiAbierto = false;
  // «Mensual automático» solo mientras el pago mensual esté abierto; apagado, el link con &forma=mensual no sirve.
  fetch('/api/reservas/opciones', { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
    .then((d) => { mensualAbierto = d?.suscripciones === true; parejasAbiertas = d?.parejas === true; culqiAbierto = d?.culqi === true; pintar(); });

  const plan = () => planes.find((p) => p.id === $('#gen-plan').value);
  const radio = (v) => caja.querySelector(`input[name="gen-forma"][value="${v}"]`);

  const pasarela = (v) => caja.querySelector(`input[name="gen-pasarela"][value="${v}"]`);

  function llenarDuraciones() {
    const p = plan();
    const sel = $('#gen-meses');
    sel.replaceChildren(...(p.duraciones ?? []).map((d) => new Option(d.meses === 1 ? '1 mes (mes a mes)' : `${d.meses} meses`, String(d.meses))));
    if (p.completa) sel.append(new Option('Renovación de 3 a 6 meses', 'completa'));
    if (p.duraciones) sel.value = p.duraciones.some((d) => d.meses === 3) ? '3' : String(p.duraciones[0].meses);
    sel.disabled = !p.duraciones;
  }

  // La elección actual: duración y si va con pago mensual (se apaga en 1 mes, en las sueltas y si está cerrado).
  function eleccion() {
    const p = plan();
    // Renovación de 3 a 6 meses: siempre mensual y sin agendar, a nombre del paciente.
    if (p.completa && $('#gen-meses').value === 'completa') return { p, d: p.completa, completa: true, puedeMensual: mensualAbierto, mensual: false, sinCita: true };
    const d = p.duraciones?.find((x) => String(x.meses) === $('#gen-meses').value) ?? null;
    const puedeMensual = Boolean(mensualAbierto && d?.rutaMensual);
    const mensual = puedeMensual && radio('mensual').checked;
    const sinCita = puedeMensual && radio('sin-cita').checked;
    return { p, d, puedeMensual, mensual, sinCita };
  }

  function pintar() {
    const { p, d, puedeMensual, mensual, sinCita, completa } = eleccion();
    $('#gen-forma-campo').hidden = Boolean(completa || p.pareja);
    for (const v of ['mensual', 'sin-cita']) {
      radio(v).disabled = !puedeMensual;
      radio(v).closest('label').classList.toggle('lk-op--off', !puedeMensual);
    }
    if (!puedeMensual) radio('completo').checked = true;
    $('#gen-nombre-campo').hidden = !sinCita;
    const puedeCulqi = culqiAbierto && !mensual && !sinCita;
    $('#gen-pasarela-campo').hidden = !culqiAbierto;
    $('#gen-pasarela-nota').hidden = puedeCulqi;
    pasarela('culqi').disabled = !puedeCulqi;
    pasarela('culqi').closest('label').classList.toggle('lk-op--off', !puedeCulqi);
    if (!puedeCulqi) pasarela('mercadopago').checked = true;
    $('#gen-resumen').textContent = completa ? `Solo si ya tiene una suscripción de 3 meses de ${p.nombre} · ${d.cuota} al mes × ${d.meses} (membresía, solo tarjeta) · el primer cobro es el día que la activa · no agenda cita · el link sirve una vez y vence en 7 días${puedeMensual ? '' : ' · el pago mensual está cerrado'}`
      : p.pareja ? `${p.nombre} · ${p.precio} · eligen un bloque de 2 horas, llenan los datos de los dos y pagan${parejasAbiertas ? '' : ' · la venta web de parejas está cerrada: el link no funcionará'}`
      : !d ? `${p.nombre} · ${p.precio} · un solo pago`
      : sinCita ? `${p.nombre} · ${d.meses} meses · ${d.cuota} al mes × ${d.meses} (membresía, solo tarjeta) · si cancela antes, paga la diferencia con el mes a mes · no agenda cita · el link sirve una vez y vence en 7 días`
        : mensual ? `${p.nombre} · ${d.meses} meses · ${d.cuota} al mes × ${d.meses} (membresía, solo tarjeta)`
          : `${p.nombre} · ${d.meses === 1 ? '1 mes' : `${d.meses} meses`} · ${d.total} en un solo pago (tarjeta hasta 12 cuotas o Yape)`
            + (d.meses === 1 ? ' · el mes a mes no tiene pago mensual automático' : '');
    // Los medios que se leen arriba son los de Mercado Pago; con Culqi, las cuotas y Yape dependen de la tarjeta y del monto.
    if (pasarela('culqi').checked) $('#gen-resumen').textContent = $('#gen-resumen').textContent.replace(' (tarjeta hasta 12 cuotas o Yape)', '')
      + (p.pareja && p.precio.includes('al mes') ? ' · con Culqi, solo en un pago' : ' · con Culqi') + ' (tarjeta, o Yape hasta S/2 000)';
    $('#gen-crear').textContent = sinCita ? 'Crear link de un solo uso' : 'Generar link';
    revisar();
    $('#gen-creado').hidden = true;
    $('#gen-copiar').textContent = 'Copiar';
  }

  // Con «ya tiene cita» hace falta el nombre: el link va a su nombre y así aparece en Suscripciones.
  function revisar() {
    const { p, sinCita, completa, puedeMensual } = eleccion();
    $('#gen-crear').disabled = (sinCita && !$('#gen-nombre').value.trim()) || Boolean(completa && !puedeMensual) || Boolean(p.pareja && !parejasAbiertas);
  }

  function mostrar(url, texto, con = 'mercadopago') {
    $('#gen-url').value = url;
    $('#gen-wa').href = `https://wa.me/?text=${encodeURIComponent(`${texto} ${url}\n\n${consejoPago(con)}`)}`;
    $('#gen-copiar').textContent = 'Copiar';
    $('#gen-creado').hidden = false;
  }

  $('#gen-plan').addEventListener('change', () => { pasarela('mercadopago').checked = true; llenarDuraciones(); pintar(); });
  $('#gen-meses').addEventListener('change', pintar);
  $('#gen-nombre').addEventListener('input', () => { revisar(); $('#gen-creado').hidden = true; });
  caja.querySelectorAll('input[name="gen-forma"], input[name="gen-pasarela"]').forEach((r) => r.addEventListener('change', pintar));

  $('#gen-crear').addEventListener('click', async () => {
    const { p, d, mensual, sinCita, completa } = eleccion();
    const b = $('#gen-crear');
    if (!sinCita) {
      let ruta = d ? (mensual ? d.rutaMensual : d.ruta) : p.ruta;
      const con = pasarela('culqi').checked ? 'culqi' : 'mercadopago';
      if (con === 'culqi') {
        b.disabled = true;
        const r = await fetch('/api/equipo/links-pago', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ producto: p.id, duracion: d?.meses ?? p.meses ?? 1 }) }).catch(() => null);
        const j = await r?.json().catch(() => null);
        revisar();
        if (!j?.ok) { alert(j?.error || 'No se pudo crear el link. Intenta de nuevo.'); return; }
        // Si mientras tanto cambió la elección, este link ya no es el que pidió.
        const ahora = eleccion();
        if (ahora.p !== p || ahora.d !== d || !pasarela('culqi').checked) return;
        ruta = conCodigo(ruta, j.k);
      }
      mostrar(location.origin + ruta, p.pareja
        ? 'Aquí pueden elegir juntos su bloque de 2 horas, una hora para cada uno, y pagar su Plan Parejas de AJL Nutrición:'
        : 'Aquí puedes elegir tu hora y pagar tu plan de AJL Nutrición:', con);
      return;
    }
    b.disabled = true;
    const r = await fetch('/api/equipo/suscripciones', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: $('#gen-nombre').value, producto: completa ? d.id : p.id, meses: d.meses }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    revisar();
    if (!j?.ok) { alert(j?.error || 'No se pudo crear el link. Intenta de nuevo.'); return; }
    mostrar(j.url, completa ? 'Activa aquí tu renovación con AJL Nutrición para completar tus 6 meses (sirve una sola vez):' : 'Activa tu plan de AJL Nutrición aquí (sirve una sola vez):');
    $('#gen-nombre').value = '';
    revisar();
  });

  $('#gen-copiar').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('#gen-url').value);
      $('#gen-copiar').textContent = 'Copiado';
    } catch {
      $('#gen-url').select();
    }
  });

  llenarDuraciones();
  pintar();
}
