import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleHoras, handleOpciones, handleApartar, handlePagar, handleEstado, handleWebhookMp, handleIcs, handleResumenDiario, handleReubicar, handleSincronizarCalendario } from './reservas.mjs';
import * as repo from '../reservas/repo.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { avisarPenalidadPendiente } from '../suscripciones/procesar.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', MP_WEBHOOK_SECRET: 'sec', RESUMEN_TOKEN: 'tok', SUSCRIPCIONES_ABIERTAS: '1' };
function deps(extra = {}) {
  const pagos = {};
  const creadas = [];
  const desactivados = [];
  return {
    db: d1DePrueba(), nutricionistas, ahora: () => t0, sendEmail: async () => true, pagos, creadas, desactivados,
    google: { listarEventos: async () => [], crearEvento: async () => ({ id: 'ev', meet: null }) },
    ...extra,
    mp: { crearPreferencia: async () => ({ id: 'pref', init_point: 'https://mp/pagar' }), obtenerPago: async (id) => pagos[id],
      crearSuscripcion: async (a) => { creadas.push(a); return { planId: 'plan1', init_point: 'https://mp/sus' }; },
      desactivarPlan: async (id) => { desactivados.push(id); return {}; }, buscarSuscripcionDePlan: async () => null, buscarSuscripcionesDePlan: async () => [], ...extra.mp },
  };
}
const get = (ruta) => new Request(`https://x.test${ruta}`);
const post = (ruta, cuerpo, headers = {}) => new Request(`https://x.test${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(cuerpo) });
const apartar = (d, o = {}) => handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z', ...o }), env, d);
const datos = { nombres: 'Ana', apellido_paterno: 'Pérez', apellido_materno: '', whatsapp: '987 654 321', email: 'ana@x.pe',
  fecha_nacimiento: '1990-05-04', tipo_documento: 'dni', documento: '12345678', acepto: true, novedades: false };

test('horas: 7 días y el equipo, sin datos privados', async () => {
  const r = await handleHoras(get('/api/reservas/horas?desde=2026-10-06&modalidad=presencial&producto=constancia&duracion=3'), env, deps());
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.dias.length, 7);
  assert.equal(d.dias[0].horas[0].inicio, '2026-10-06T15:00:00Z');
  assert.deepEqual(Object.keys(d.nutricionistas[0]).sort(), ['foto', 'id', 'nombre', 'perfil', 'tema']);
});

test('horas: parámetros inválidos dan 400', async () => {
  for (const q of ['desde=hoy&modalidad=presencial&producto=constancia&duracion=3', 'desde=2026-10-06&modalidad=casa&producto=constancia&duracion=3',
    'desde=2026-10-06&modalidad=video&producto=constancia&duracion=12', 'desde=2026-10-06&modalidad=video&producto=constancia&duracion=3&nutricionista=zzz']) {
    assert.equal((await handleHoras(get(`/api/reservas/horas?${q}`), env, deps())).status, 400, q);
  }
});

test('horas: si Google falla, 503', async () => {
  const d = deps({ google: { listarEventos: async () => { throw new Error('x'); } } });
  assert.equal((await handleHoras(get('/api/reservas/horas?desde=2026-10-06&modalidad=presencial&producto=constancia&duracion=3'), env, d)).status, 503);
});

test('apartar: devuelve token, monto del servidor y la nutricionista asignada', async () => {
  const r = await apartar(deps());
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.monto_centimos, 108000);
  assert.equal(d.requiere_dni, true);
  assert.equal(d.nutricionista.id, 'nico'); // empate de carga: gana el orden del equipo
  assert.ok(d.token.length >= 32);
});

test('apartar dos veces la misma hora presencial: la segunda da 409', async () => {
  const d = deps();
  assert.equal((await apartar(d)).status, 200);
  const r = await apartar(d);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'ocupada');
});

test('apartar más de 2 horas a la vez desde la misma IP: 429', async () => {
  const d = deps();
  const desde = (inicio) => handleApartar(new Request('https://x.test/api/reservas/apartar', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' },
    body: JSON.stringify({ producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio }) }), env, d);
  assert.equal((await desde('2026-10-06T15:00:00Z')).status, 200);
  assert.equal((await desde('2026-10-06T16:00:00Z')).status, 200);
  assert.equal((await desde('2026-10-06T17:00:00Z')).status, 429);
});

test('apartar: la purga de reservas no pagadas se manda a enSegundoPlano cuando existe', async () => {
  const programadas = [];
  const d = deps({ enSegundoPlano: (p) => programadas.push(p) });
  assert.equal((await apartar(d)).status, 200);
  assert.equal(programadas.length, 1);
  await programadas[0]; // no debe lanzar
});

test('apartar una hora que no se ofrece da 409', async () => {
  assert.equal((await apartar(deps(), { inicio: '2026-10-06T03:00:00Z' })).status, 409);
});

test('pagar: valida datos, exige documento y aceptar condiciones; guarda el detalle', async () => {
  let pedido;
  const d = deps({ mp: { crearPreferencia: async (p) => { pedido = p; return { id: 'pref', init_point: 'https://mp/pagar' }; } } });
  const { token } = await (await apartar(d)).json();
  const pagar = (o) => handlePagar(post('/api/reservas/pagar', { ...datos, token, ...o }), env, d);
  assert.equal((await pagar({ email: 'malo' })).status, 400);
  assert.equal((await pagar({ documento: '' })).status, 400);
  assert.equal((await pagar({ fecha_nacimiento: '' })).status, 400);
  assert.equal((await pagar({ acepto: false })).status, 400);
  // Menor de edad: no puede ser quien paga; menor de 14, como otra persona, pide la casilla del padre, madre o tutor.
  const nino = { para_mi: false, paciente_nombres: 'Lucía', paciente_apellidos: 'Pérez', paciente_fecha_nacimiento: '2020-01-01',
    paciente_tipo_documento: 'dni', paciente_documento: '81234567' };
  const r1 = await pagar({ fecha_nacimiento: '2020-01-01' });
  assert.equal(r1.status, 400);
  assert.match((await r1.json()).error, /Quien paga tiene que ser mayor de edad/);
  assert.equal((await pagar({ fecha_nacimiento: '2010-01-01' })).status, 400); // 16 años
  const r2 = await pagar(nino);
  assert.equal(r2.status, 400);
  assert.match((await r2.json()).error, /consentimiento del padre, madre o tutor/);
  const ok = await pagar({});
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, url: 'https://mp/pagar' });
  assert.equal(pedido.urlNotificacion, 'https://www.ajlnutricion.com/api/reservas/webhook-mp');
  // Los datos del paciente van a Mercado Pago como pagador, en su formato (sin apellido materno vacío).
  assert.deepEqual(pedido.pagador, { name: 'Ana', surname: 'Pérez', email: 'ana@x.pe', phone: { area_code: '51', number: '987654321' },
    identification: { type: 'DNI', number: '12345678' } });
  const c = await d.db.prepare('SELECT * FROM clientes').first();
  assert.deepEqual([c.nombres, c.apellido_paterno, c.apellido_materno, c.fecha_nacimiento, c.tipo_documento, c.dni],
    ['Ana', 'Pérez', null, '1990-05-04', 'dni', '12345678']);
});

test('pagar con token inexistente: 404', async () => {
  assert.equal((await handlePagar(post('/api/reservas/pagar', { ...datos, token: 'nope' }), env, deps())).status, 404);
});

test('estado con payment_id aprobado confirma como respaldo del webhook', async () => {
  const d = deps();
  const ap = await (await apartar(d)).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  const { id } = await d.db.prepare('SELECT id FROM reservas WHERE token = ?1').bind(ap.token).first();
  d.pagos['77'] = { id: 77, status: 'approved', external_reference: id, transaction_amount: 1080, currency_id: 'PEN' };
  const v = await (await handleEstado(get(`/api/reservas/estado?r=${ap.token}&payment_id=77`), env, d)).json();
  assert.equal(v.estado, 'confirmada');
  assert.equal(v.nombre, 'Ana');
  assert.equal(v.email, undefined);
});

test('webhook con firma inválida: 401 y nada cambia', async () => {
  const d = deps();
  const r = await handleWebhookMp(post('/api/reservas/webhook-mp?type=payment&data.id=77', { type: 'payment', data: { id: '77' } }, { 'x-signature': 'ts=1,v1=00', 'x-request-id': 'q' }), env, d);
  assert.equal(r.status, 401);
});

test('webhook firmado procesa el pago', async () => {
  const d = deps();
  const ap = await (await apartar(d)).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  const { id } = await d.db.prepare('SELECT id FROM reservas WHERE token = ?1').bind(ap.token).first();
  d.pagos['88'] = { id: 88, status: 'approved', external_reference: id, transaction_amount: 1080, currency_id: 'PEN' };
  const v1 = createHmac('sha256', 'sec').update('id:88;request-id:q;ts:9;').digest('hex');
  const r = await handleWebhookMp(post('/api/reservas/webhook-mp?type=payment&data.id=88', { type: 'payment', data: { id: '88' } }, { 'x-signature': `ts=9,v1=${v1}`, 'x-request-id': 'q' }), env, d);
  assert.equal(r.status, 200);
  const ics = await handleIcs(get(`/api/reservas/ics?r=${ap.token}`), env, d);
  assert.equal(ics.status, 200);
  assert.match(ics.headers.get('Content-Type'), /text\/calendar/);
});

test('webhook de otro tipo se ignora con 200; sin secreto configurado, 503', async () => {
  assert.equal((await handleWebhookMp(post('/api/reservas/webhook-mp?type=merchant_order&data.id=1', {}), env, deps())).status, 200);
  assert.equal((await handleWebhookMp(post('/api/reservas/webhook-mp?type=payment&data.id=1', {}), { ...env, MP_WEBHOOK_SECRET: '' }, deps())).status, 503);
});

test('resumen diario: token, una sola vez por día y solo con alguien que avisar', async () => {
  const enviados = [];
  const d = deps({ sendEmail: async (m) => { enviados.push(m); return true; } });
  const llamar = (auth) => handleResumenDiario(new Request('https://x.test/api/reservas/resumen-diario', { method: 'POST', headers: auth ? { Authorization: auth } : {} }), env, d);
  assert.equal((await llamar()).status, 401);
  assert.equal((await llamar('Bearer otro')).status, 401);
  assert.deepEqual(await (await llamar('Bearer tok')).json(), { ok: true, enviados: 0 });
  const ap = await (await apartar(d)).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  const d2 = { ...d, ahora: () => new Date(t0.getTime() + 2 * 3600000) };
  const llamar2 = () => handleResumenDiario(new Request('https://x.test/api/reservas/resumen-diario', { method: 'POST', headers: { Authorization: 'Bearer tok' } }), env, d2);
  assert.deepEqual(await (await llamar2()).json(), { ok: true, enviados: 1 });
  assert.deepEqual(await (await llamar2()).json(), { ok: true, enviados: 0 }); // nadie nuevo desde el último envío
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].to, 'equipo@x.pe');
  assert.equal((await handleResumenDiario(new Request('https://x.test/api/reservas/resumen-diario', { method: 'POST', headers: { Authorization: 'Bearer tok' } }), { ...env, RESUMEN_TOKEN: '' }, d2)).status, 503);
});

test('resumen diario: si el correo falla, se puede reintentar el mismo día', async () => {
  let falla = true;
  const d = deps({ sendEmail: async () => !falla });
  const ap = await (await apartar(d)).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  const d2 = { ...d, ahora: () => new Date(t0.getTime() + 2 * 3600000) };
  const llamar = () => handleResumenDiario(new Request('https://x.test/api/reservas/resumen-diario', { method: 'POST', headers: { Authorization: 'Bearer tok' } }), env, d2);
  assert.equal((await llamar()).status, 503);
  falla = false;
  assert.deepEqual(await (await llamar()).json(), { ok: true, enviados: 1 });
});

test('apartar con liberar suelta la hora anterior: cambiar de hora no gasta el límite ni bloquea la misma hora', async () => {
  const d = deps();
  const desde = (inicio, liberar) => handleApartar(new Request('https://x.test/api/reservas/apartar', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' },
    body: JSON.stringify({ producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio, liberar }) }), env, d);
  let anterior = (await (await desde('2026-10-06T15:00:00Z')).json()).token;
  for (const h of ['16', '17', '15']) {
    const r = await desde(`2026-10-06T${h}:00:00Z`, anterior);
    assert.equal(r.status, 200, h);
    anterior = (await r.json()).token;
  }
  const { n } = await d.db.prepare("SELECT COUNT(*) AS n FROM reservas WHERE estado = 'apartada'").first();
  assert.equal(n, 1);
});

test('resumen diario: si un día no se envió, el siguiente incluye lo acumulado desde el último envío', async () => {
  const enviados = [];
  const d = deps({ sendEmail: async (m) => { enviados.push(m); return true; } });
  const llamar = (horas) => handleResumenDiario(new Request('https://x.test/api/reservas/resumen-diario', { method: 'POST', headers: { Authorization: 'Bearer tok' } }),
    env, { ...d, ahora: () => new Date(t0.getTime() + horas * 3600000) });
  // Primer envío (día 1) sin nadie pendiente: no deja marca.
  // Una persona deja datos y no paga; su plazo vence a las 15:30 del día 1.
  const ap = await (await apartar(d)).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  // El cron no corre el día 2; corre recién el día 3 (más de 24 h después del vencimiento).
  assert.deepEqual(await (await llamar(50)).json(), { ok: true, enviados: 1 });
  // El día 4 no la repite: el último envío marca desde dónde mirar.
  assert.deepEqual(await (await llamar(74)).json(), { ok: true, enviados: 0 });
  assert.equal(enviados.length, 1);
});

test('horas: dias=21 devuelve tres semanas de una vez; más de 45 o no numérico da 400', async () => {
  const d = await (await handleHoras(get('/api/reservas/horas?desde=2026-10-06&modalidad=presencial&producto=constancia&duracion=3&dias=21'), env, deps())).json();
  assert.equal(d.dias.length, 21);
  assert.equal(d.dias[20].fecha, '2026-10-26');
  for (const dias of ['46', 'x', '0']) {
    assert.equal((await handleHoras(get(`/api/reservas/horas?desde=2026-10-06&modalidad=presencial&producto=constancia&duracion=3&dias=${dias}`), env, deps())).status, 400, dias);
  }
});

test('apartar guarda la versión del botón de la portada solo si es válida', async () => {
  const d = deps();
  const ok = await (await apartar(d, { variante: 'hero_b' })).json();
  const raro = await (await apartar(d, { inicio: '2026-10-06T19:00:00Z', variante: '<script>' })).json();
  const v = async (token) => (await d.db.prepare('SELECT variante FROM reservas WHERE token = ?1').bind(token).first()).variante;
  assert.equal(await v(ok.token), 'b');
  assert.equal(await v(raro.token), null);
});

test('apartar guarda el origen del enlace y su hora; uno inválido queda vacío', async () => {
  const d = deps();
  const ok = await (await apartar(d, { origen: 'ig-reel-cena-261210', origen_en: '2026-10-05T14:50:00Z' })).json();
  const raro = await (await apartar(d, { inicio: '2026-10-06T19:00:00Z', origen: '{{cuf_1}}', origen_en: 'ayer' })).json();
  const o = async (token) => d.db.prepare('SELECT origen, origen_en FROM reservas WHERE token = ?1').bind(token).first();
  assert.deepEqual(await o(ok.token), { origen: 'ig-reel-cena-261210', origen_en: '2026-10-05T14:50:00.000Z' });
  assert.deepEqual(await o(raro.token), { origen: null, origen_en: null });
});

test('apartar: si guardar el origen falla, la hora queda apartada igual', async () => {
  const d = deps();
  const real = d.db.prepare.bind(d.db);
  d.db.prepare = (sql) => (sql.includes('SET origen') ? { bind: () => ({ run: async () => { throw new Error('no such column: origen'); } }) } : real(sql));
  const r = await apartar(d, { origen: 'ig-reel-cena-261210' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ok, true);
});

test('ics: DTEND sale de fin_utc', async () => {
  const d = deps();
  await d.db.prepare(`INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fecha_lima,
    modalidad, estado, creado_en, actualizado_en, duracion_min, fin_utc)
    VALUES ('i', 'ti', 'constancia', 3, 108000, 1, 'nico', '2026-10-06T15:00:00Z', '2026-10-06', 'video', 'confirmada', 'x', 'x', 30, '2026-10-06T15:30:00Z')`).run();
  const texto = await (await handleIcs(get('/api/reservas/ics?r=ti'), env, d)).text();
  assert.match(texto, /DTEND:20261006T153000Z/);
});

test('reubicar: una cita de 30 min se valida como de 30 (cabe antes de otra que empieza a y media)', async () => {
  const d = deps();
  const ap = await (await apartar(d, { inicio: '2026-10-06T15:00:00Z' })).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  await d.db.prepare("UPDATE reservas SET estado = 'pagada_sin_hora', duracion_min = 30, fin_utc = '2026-10-06T15:30:00Z' WHERE token = ?1").bind(ap.token).run();
  await repo.crearRetencion(d.db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1, duracion_min: 30,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:30:00Z', fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 300, topeNutri: 240, ahora: d.ahora() });
  const res = await handleReubicar(post('/api/reservas/reubicar', { token: ap.token, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z', nutricionista: 'nico' }), env, d);
  assert.equal(res.status, 200);
  const r = await repo.reservaPorToken(d.db, ap.token);
  assert.equal(r.estado, 'confirmada');
  assert.equal(r.inicio_utc, '2026-10-06T17:00:00Z');
});

test('sincronizar-calendario: 401 sin token, 200 con token, 503 si Google falla', async () => {
  const envS = { RESUMEN_TOKEN: 'tok', NOTIFICATION_EMAIL: 'equipo@x.pe' };
  const correos = [];
  const base = { db: d1DePrueba(), ahora: () => new Date('2026-10-19T17:00:00Z'), sendEmail: async (m) => { correos.push(m); return true; } };
  const req = (auth) => new Request('https://x.test/api/reservas/sincronizar-calendario', { method: 'POST', headers: auth ? { Authorization: auth } : {} });
  const ok = { ...base, google: { listarCambios: async () => [] } };
  assert.equal((await handleSincronizarCalendario(req(), envS, ok)).status, 401);
  assert.equal((await handleSincronizarCalendario(req('Bearer otro'), envS, ok)).status, 401);
  const r = await handleSincronizarCalendario(req('Bearer tok'), envS, ok);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, aplicados: 0, revisar: 0, fallidos: [] });
  const cae = { ...base, google: { listarCambios: async () => { throw new Error('Google events.list 500'); } } };
  assert.equal((await handleSincronizarCalendario(req('Bearer tok'), envS, cae)).status, 503);
  assert.equal(correos.length, 0);
});

test('sincronizar-calendario: si un evento falla, avisa al equipo', async () => {
  const envS = { RESUMEN_TOKEN: 'tok', NOTIFICATION_EMAIL: 'equipo@x.pe' };
  const correos = [];
  const db = d1DePrueba();
  await db.prepare(`INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fin_utc, duracion_min,
     fecha_lima, modalidad, estado, retencion_hasta, creado_en, actualizado_en, google_event_id)
     VALUES ('r1', 'r1', 'link_c30p', 1, 0, 0, 'jussara', '2026-10-21T15:00:00Z', '2026-10-21T15:30:00Z', 30, '2026-10-21', 'presencial', 'confirmada', NULL, 'x', 'x', 'ev1')`).run();
  const prepareReal = db.prepare.bind(db);
  db.prepare = (sql) => (sql.startsWith('UPDATE reservas SET inicio_utc') ? { bind: () => ({ run: async () => { throw new Error('D1 caído'); } }) } : prepareReal(sql));
  const d = { db, ahora: () => new Date('2026-10-19T17:00:00Z'), sendEmail: async (m) => { correos.push(m); return true; },
    google: { listarCambios: async () => [{ id: 'ev1', borrado: false, reservaId: 'r1', inicio: '2026-10-21T14:00:00Z', fin: '2026-10-21T14:30:00Z', meet: false, ubicacion: true }] } };
  const r = await handleSincronizarCalendario(new Request('https://x.test/', { method: 'POST', headers: { Authorization: 'Bearer tok' } }), envS, d);
  assert.equal(r.status, 200);
  assert.equal(correos.length, 1);
  assert.equal(correos[0].to, 'equipo@x.pe');
  assert.match(correos[0].subject, /Calendario sin sincronizar/);
});

test('sincronizar-calendario: si el correo de alerta falla, la sincronización sigue en 200', async () => {
  const db = d1DePrueba();
  await db.prepare(`INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fin_utc, duracion_min,
     fecha_lima, modalidad, estado, retencion_hasta, creado_en, actualizado_en, google_event_id)
     VALUES ('r1', 'r1', 'link_c30p', 1, 0, 0, 'jussara', '2026-10-21T15:00:00Z', '2026-10-21T15:30:00Z', 30, '2026-10-21', 'presencial', 'confirmada', NULL, 'x', 'x', 'ev1')`).run();
  const prepareReal = db.prepare.bind(db);
  db.prepare = (sql) => (sql.startsWith('UPDATE reservas SET inicio_utc') ? { bind: () => ({ run: async () => { throw new Error('D1 caído'); } }) } : prepareReal(sql));
  const d = { db, ahora: () => new Date('2026-10-19T17:00:00Z'), sendEmail: async () => { throw new Error('Resend caído'); },
    google: { listarCambios: async () => [{ id: 'ev1', borrado: false, reservaId: 'r1', inicio: '2026-10-21T14:00:00Z', fin: '2026-10-21T14:30:00Z', meet: false, ubicacion: true }] } };
  const r = await handleSincronizarCalendario(new Request('https://x.test/', { method: 'POST', headers: { Authorization: 'Bearer tok' } }),
    { RESUMEN_TOKEN: 'tok', NOTIFICATION_EMAIL: 'equipo@x.pe' }, d);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).fallidos, ['ev1']);
});

test('horas: la ventana es de seis semanas (Romi, 2026-10-23): a 5 semanas hay horas; pasado el día 42, no', async () => {
  const d = await (await handleHoras(get('/api/reservas/horas?desde=2026-11-09&modalidad=video&producto=constancia&duracion=3&dias=45'), env, deps())).json();
  assert.equal(d.dias.length, 45);
  const conHoras = d.dias.filter((x) => x.horas.length).map((x) => x.fecha);
  assert.ok(conHoras.includes('2026-11-10'), 'a cinco semanas se ofrece');
  assert.ok(conHoras.every((f) => f <= '2026-11-16'), 'nada después de 42 días');
});

test('apartar con pago mensual: cotiza la cuota y guarda la forma', async () => {
  const d = deps();
  const r = await apartar(d, { forma: 'mensual' });
  const j = await r.json();
  assert.equal(j.monto_centimos, 36000);
  assert.equal(j.forma, 'mensual');
  assert.equal(j.precio_mes_centimos, 44000);
  assert.equal((await repo.reservaPorToken(d.db, j.token)).forma_pago, 'mensual');
  assert.equal((await apartar(deps(), { producto: 'basico', duracion: 1, forma: 'mensual' })).status, 400);
});

test('estado de una reserva mensual: forma_pago y cobros para retomarla', async () => {
  const d = deps();
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const v = await (await handleEstado(get(`/api/reservas/estado?r=${token}`), env, d)).json();
  assert.equal(v.forma_pago, 'mensual');
  assert.equal(v.cobros, 3);
});

test('pagar con pago mensual: pide aceptar la suscripción, crea el plan sin correo y abre Mercado Pago', async () => {
  const d = deps();
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const sin = await handlePagar(post('/api/reservas/pagar', { token, ...datos }), env, d);
  assert.equal(sin.status, 400);
  const r = await handlePagar(post('/api/reservas/pagar', { token, ...datos, acepto_suscripcion: true }), env, d);
  assert.deepEqual(await r.json(), { ok: true, url: 'https://mp/sus' });
  const reserva = await repo.reservaPorToken(d.db, token);
  const s = await sus.porReserva(d.db, reserva.id);
  assert.equal(s.cuota_centimos, 36000);
  assert.equal(s.mp_plan_id, 'plan1');
  assert.equal(s.mp_preapproval_id, null);
  assert.equal(s.dni, '12345678');
  assert.equal(s.email, 'ana@x.pe'); // el correo queda para los recibos
  assert.deepEqual(d.creadas[0], { suscripcionId: s.id, titulo: '2 sesiones al mes · 3 meses · pago mensual', cuotaCentimos: 36000, cobros: 3,
    urlRetorno: `https://www.ajlnutricion.com/reservar/listo/?r=${token}`, numeroPlan: 0 });
});

test('pagar con una penalidad pendiente en ese documento: 409 sin link; el link va al correo del deudor', async () => {
  const enviados = [];
  const d = deps({ sendEmail: async (m) => { enviados.push(m); return true; } });
  await sus.crear(d.db, { id: 'old', token: 'told', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000, penalidad_centimos: 8000,
    estado: 'cancelada', penalidad_estado: 'pendiente', dni: '12345678', email: 'deudor@x.pe', creado_en: t0.toISOString() });
  const { token } = await (await apartar(d)).json();
  const r = await handlePagar(post('/api/reservas/pagar', { token, ...datos }), env, d);
  const j = await r.json();
  assert.equal(r.status, 409);
  assert.equal(j.motivo, 'penalidad');
  assert.equal(j.url, undefined);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].to, 'deudor@x.pe');
  assert.match(enviados[0].html, /suscripcion\/cancelar\/\?s=told/);
  assert.equal(j.error, 'Hay un pago pendiente de un plan anterior con este documento. Te enviamos a tu correo cómo resolverlo.');
  assert.doesNotMatch(j.error, /S\//);
  // Un segundo intento dentro de las 24 h responde igual pero no vuelve a mandar el correo.
  const r2 = await handlePagar(post('/api/reservas/pagar', { token, ...datos }), env, d);
  assert.equal(r2.status, 409);
  assert.equal(enviados.length, 1);
});

test('aviso de deuda: como máximo uno cada 24 h por suscripción', async () => {
  const enviados = [];
  let ahora = t0;
  const d = deps({ sendEmail: async (m) => { enviados.push(m); return true; } });
  d.ahora = () => ahora;
  await sus.crear(d.db, { id: 'old', token: 'told', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000, penalidad_centimos: 8000,
    estado: 'cancelada', penalidad_estado: 'pendiente', dni: '12345678', email: 'deudor@x.pe', creado_en: t0.toISOString() });
  const deuda = await sus.porId(d.db, 'old');
  await avisarPenalidadPendiente(d, env, deuda);
  ahora = new Date(t0.getTime() + 23 * 3600000);
  await avisarPenalidadPendiente(d, env, deuda);
  assert.equal(enviados.length, 1);
  ahora = new Date(t0.getTime() + 24 * 3600000);
  await avisarPenalidadPendiente(d, env, deuda);
  assert.equal(enviados.length, 2);
});

test('webhook de suscripción: verifica firma y despacha por tipo', async () => {
  const llamados = [];
  const d = deps({ mp: { obtenerSuscripcion: async (id) => { llamados.push(['pre', id]); return { id, status: 'authorized' }; },
    obtenerCobroSuscripcion: async (id) => { llamados.push(['ap', id]); return { id, preapproval_id: 'nada' }; } } });
  const firmar = (dataId) => {
    const ts = '1700000000';
    const v1 = createHmac('sha256', 'sec').update(`id:${dataId};request-id:rq;ts:${ts};`).digest('hex');
    return { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': 'rq' };
  };
  for (const [type, id] of [['subscription_preapproval', 'pre9'], ['subscription_authorized_payment', '77']]) {
    const r = await handleWebhookMp(post(`/api/reservas/webhook-mp?type=${type}&data.id=${id}`, { type, data: { id } }, firmar(id)), env, d);
    assert.equal(r.status, 200);
  }
  assert.deepEqual(llamados, [['pre', 'pre9'], ['ap', '77'], ['pre', 'nada']]);
  const mal = await handleWebhookMp(post('/api/reservas/webhook-mp?type=subscription_preapproval&data.id=x', {}, { 'x-signature': 'ts=1,v1=00' }), env, d);
  assert.equal(mal.status, 401);
});

test('pagar dos veces la misma reserva mensual: plan nuevo guardado y después se desactiva el viejo', async () => {
  let n = 0;
  let d;
  d = deps({ mp: { crearSuscripcion: async () => ({ planId: `plan${++n}`, init_point: `https://mp/sus${n}` }),
    desactivarPlan: async (id) => {
      d.desactivados.push(id);
      const fila = await d.db.prepare('SELECT mp_plan_id FROM suscripciones').first();
      assert.equal(fila.mp_plan_id, 'plan2'); // el nuevo ya estaba guardado al desactivar el viejo
      return {};
    } } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  await handlePagar(post('/api/reservas/pagar', body), env, d);
  const r = await handlePagar(post('/api/reservas/pagar', { ...body, email: 'otra@x.pe' }), env, d);
  assert.deepEqual(await r.json(), { ok: true, url: 'https://mp/sus2' });
  assert.deepEqual(d.desactivados, ['plan1']);
  const s = await sus.porReserva(d.db, (await repo.reservaPorToken(d.db, token)).id);
  assert.equal(s.mp_plan_id, 'plan2');
  assert.equal(s.email, 'otra@x.pe');
});

test('cada reintento de /pagar pide un plan distinto: numeroPlan 0, 1, 2', async () => {
  let n = 0;
  const d = deps({ mp: { crearSuscripcion: async (a) => { d.creadas.push(a); return { planId: `plan${++n}`, init_point: 'https://mp/sus' }; } } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  for (let k = 0; k < 3; k++) await handlePagar(post('/api/reservas/pagar', body), env, d);
  assert.deepEqual(d.creadas.map((c) => c.numeroPlan), [0, 1, 2]);
  assert.deepEqual(d.desactivados, ['plan1', 'plan2']);
});

test('pagar de nuevo cuando ya autorizó el plan: 409 esperando_cobro, sin plan nuevo ni cancelar nada', async () => {
  const canceladas = [];
  const d = deps({ mp: { cancelarSuscripcion: async (id) => { canceladas.push(id); return {}; }, obtenerSuscripcion: async (id) => ({ id, status: 'authorized' }) } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  await handlePagar(post('/api/reservas/pagar', body), env, d);
  const id = (await sus.porReserva(d.db, (await repo.reservaPorToken(d.db, token)).id)).id;
  await sus.asociarPreapproval(d.db, id, 'pre1', t0);
  const r = await handlePagar(post('/api/reservas/pagar', { ...body, email: 'otra@x.pe' }), env, d);
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { ok: false, motivo: 'esperando_cobro',
    error: 'Ya autorizaste tu pago mensual. Estamos esperando el primer cobro de Mercado Pago; te llega un correo cuando se confirme.' });
  assert.equal(d.creadas.length, 1);
  assert.deepEqual(canceladas, []);
  assert.deepEqual(d.desactivados, []);
  const s = await sus.porId(d.db, id);
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.equal(s.email, 'ana@x.pe');
});

test('pagar de nuevo con crearSuscripcion fallando: 503, no se desactiva nada y la fila conserva el plan anterior', async () => {
  let n = 0;
  const d = deps({ mp: { crearSuscripcion: async () => { if (++n === 2) throw new Error('MP caído'); return { planId: 'plan1', init_point: 'https://mp/sus1' }; } } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  assert.equal((await handlePagar(post('/api/reservas/pagar', body), env, d)).status, 200);
  assert.equal((await handlePagar(post('/api/reservas/pagar', body), env, d)).status, 503);
  assert.deepEqual(d.desactivados, []);
  assert.equal((await sus.porReserva(d.db, (await repo.reservaPorToken(d.db, token)).id)).mp_plan_id, 'plan1');
});

test('estado de una reserva mensual sin preapproval_id: con sync busca por el plan y confirma; sin sync no consulta', async () => {
  const consultas = [];
  const d = deps({ mp: {
    buscarSuscripcionesDePlan: async (id) => { consultas.push(id); return [{ id: 'pre1', status: 'authorized', preapproval_plan_id: id }]; },
    buscarCobrosSuscripcion: async () => [{ id: 'a1' }],
    obtenerCobroSuscripcion: async (id) => ({ id, preapproval_id: 'pre1', status: 'processed', transaction_amount: 360, payment: { id: 'p1' } }),
    obtenerSuscripcion: async (id) => ({ id, status: 'authorized', preapproval_plan_id: 'plan1' }),
  } });
  d.pagos.p1 = { id: 'p1', status: 'approved', transaction_amount: 360, currency_id: 'PEN', payment_method_id: 'visa' };
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  await handlePagar(post('/api/reservas/pagar', { token, ...datos, acepto_suscripcion: true }), env, d);
  await handleEstado(get(`/api/reservas/estado?r=${token}`), env, d);
  assert.deepEqual(consultas, []);
  const v = await (await handleEstado(get(`/api/reservas/estado?r=${token}&sync=1`), env, d)).json();
  assert.deepEqual(consultas, ['plan1']);
  assert.equal(v.estado, 'confirmada');
  assert.equal((await sus.porReserva(d.db, (await repo.reservaPorToken(d.db, token)).id)).mp_preapproval_id, 'pre1');
});

test('pagar con una suscripción ya activa para esa reserva: 409 y no se crea otra en Mercado Pago', async () => {
  const d = deps();
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const reserva = await repo.reservaPorToken(d.db, token);
  await sus.crear(d.db, { id: 'sx', token: 'tsx', reserva_id: reserva.id, producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000,
    precio_mes_centimos: 44000, estado: 'activa', mp_preapproval_id: 'preX', creado_en: t0.toISOString() });
  const r = await handlePagar(post('/api/reservas/pagar', { token, ...datos, acepto_suscripcion: true }), env, d);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'suscripcion_existente');
  assert.equal(d.creadas.length, 0);
});

test('pagar de nuevo con el preapproval guardado sin autorizar: plan nuevo, se suelta y cancela el viejo', async () => {
  let n = 0;
  const canceladas = [];
  const d = deps({ mp: { crearSuscripcion: async () => ({ planId: `plan${++n}`, init_point: `https://mp/sus${n}` }),
    obtenerSuscripcion: async (id) => ({ id, status: 'pending' }), cancelarSuscripcion: async (id) => { canceladas.push(id); return {}; } } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  await handlePagar(post('/api/reservas/pagar', body), env, d);
  const id = (await sus.porReserva(d.db, (await repo.reservaPorToken(d.db, token)).id)).id;
  await sus.asociarPreapproval(d.db, id, 'pre1', t0);
  assert.deepEqual(await (await handlePagar(post('/api/reservas/pagar', body), env, d)).json(), { ok: true, url: 'https://mp/sus2' });
  assert.deepEqual(canceladas, ['pre1']);
  assert.deepEqual(d.desactivados, ['plan1']);
  assert.equal((await sus.suscripcionDePlan(d.db, 'plan1')).id, id); // el preapproval soltado es de un plan reemplazado
  const s = await sus.porId(d.db, id);
  assert.equal(s.mp_plan_id, 'plan2');
  assert.equal(s.mp_preapproval_id, null);
});

test('pagar de nuevo con plan guardado y sin preapproval: si el plan ya tiene una suscripción autorizada, 409 esperando_cobro y no se crea otro plan', async () => {
  const buscadas = [];
  const d = deps({ mp: { buscarSuscripcionDePlan: async (id) => { buscadas.push(id); return { id: 'pre1', status: 'authorized' }; } } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  assert.equal((await handlePagar(post('/api/reservas/pagar', body), env, d)).status, 200);
  const r = await handlePagar(post('/api/reservas/pagar', body), env, d);
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { ok: false, motivo: 'esperando_cobro',
    error: 'Ya autorizaste tu pago mensual. Estamos esperando el primer cobro de Mercado Pago; te llega un correo cuando se confirme.' });
  assert.deepEqual(buscadas, ['plan1']);
  assert.equal(d.creadas.length, 1);
  assert.deepEqual(d.desactivados, []);
});

test('pagar de nuevo con plan guardado y sin preapproval: si el plan no tiene suscripción autorizada, plan nuevo como siempre', async () => {
  let n = 0;
  const d = deps({ mp: { crearSuscripcion: async () => ({ planId: `plan${++n}`, init_point: `https://mp/sus${n}` }), buscarSuscripcionDePlan: async () => ({ id: 'pre1', status: 'pending' }) } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  await handlePagar(post('/api/reservas/pagar', body), env, d);
  assert.deepEqual(await (await handlePagar(post('/api/reservas/pagar', body), env, d)).json(), { ok: true, url: 'https://mp/sus2' });
  assert.deepEqual(d.desactivados, ['plan1']);
});

test('apartar con pago mensual y el interruptor apagado: 400; el pago completo sigue igual', async () => {
  for (const apagado of [{}, { SUSCRIPCIONES_ABIERTAS: '0' }, { SUSCRIPCIONES_ABIERTAS: 'true' }]) {
    const e = { ...env, SUSCRIPCIONES_ABIERTAS: undefined, ...apagado };
    const r = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z', forma: 'mensual' }), e, deps());
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'El pago mensual todavía no está disponible.');
    const ok = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z' }), e, deps());
    assert.equal(ok.status, 200);
  }
});

test('apartar con el producto interno prueba desde la web: 400, aunque el pago mensual esté abierto', async () => {
  const r = await apartar(deps(), { producto: 'prueba', duracion: 3, forma: 'mensual' });
  assert.equal(r.status, 400);
});

test('opciones: dice si el pago mensual está abierto solo con "1"', async () => {
  const pide = async (e) => (await handleOpciones(get('/api/reservas/opciones'), e)).json();
  assert.deepEqual(await pide({ SUSCRIPCIONES_ABIERTAS: '1' }), { ok: true, suscripciones: true, parejas: false });
  assert.deepEqual(await pide({}), { ok: true, suscripciones: false, parejas: false });
  assert.deepEqual(await pide({ SUSCRIPCIONES_ABIERTAS: 'true' }), { ok: true, suscripciones: false, parejas: false });
  assert.equal((await handleOpciones(post('/api/reservas/opciones', {}), {})).status, 405);
});

test('pagar de nuevo y no se puede revisar el preapproval guardado: 503 sin tocar nada', async () => {
  const d = deps({ mp: { obtenerSuscripcion: async () => { throw new Error('caído'); } } });
  const { token } = await (await apartar(d, { forma: 'mensual' })).json();
  const body = { token, ...datos, acepto_suscripcion: true };
  await handlePagar(post('/api/reservas/pagar', body), env, d);
  const id = (await sus.porReserva(d.db, (await repo.reservaPorToken(d.db, token)).id)).id;
  await sus.asociarPreapproval(d.db, id, 'pre1', t0);
  const r = await handlePagar(post('/api/reservas/pagar', body), env, d);
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, 'No pudimos revisar tu pago. Intenta en unos minutos.');
  assert.equal(d.creadas.length, 1);
  assert.equal((await sus.porId(d.db, id)).mp_preapproval_id, 'pre1');
});

test('webhook payment de un cobro de suscripción (metadata.preapproval_id): revisa los cobros y cuenta uno solo', async () => {
  const enviados = [];
  const cobros = { a1: { id: 'a1', preapproval_id: 'pre1', status: 'scheduled', transaction_amount: 5 } };
  const pagos = { p1: { id: 'p1', status: 'approved', external_reference: 'sin-reserva', metadata: { preapproval_id: 'pre1' }, payment_method_id: 'visa' } };
  const d = deps({ sendEmail: async (m) => { enviados.push(m); return true; }, mp: {
    obtenerPago: async (id) => pagos[id], obtenerCobroSuscripcion: async (id) => cobros[id],
    buscarCobrosSuscripcion: async () => Object.values(cobros) } });
  await sus.crear(d.db, { id: 's1', token: 'ts', producto: 'prueba', duracion_meses: 3, cuota_centimos: 500, precio_mes_centimos: 500, estado: 'pendiente',
    nombre: 'Yo', email: 'yo@x.pe', mp_preapproval_id: 'pre1', creado_en: t0.toISOString() });
  const { procesarCobro } = await import('../suscripciones/procesar.mjs');
  await procesarCobro(d, env, 'a1'); // aviso del cobro programado, sin payment.id
  cobros.a1 = { ...cobros.a1, status: 'processed', payment: { id: 'p1' } };
  const v1 = createHmac('sha256', 'sec').update('id:p1;request-id:q;ts:9;').digest('hex');
  const llamar = () => handleWebhookMp(post('/api/reservas/webhook-mp?type=payment&data.id=p1', { type: 'payment', data: { id: 'p1' } }, { 'x-signature': `ts=9,v1=${v1}`, 'x-request-id': 'q' }), env, d);
  assert.equal((await llamar()).status, 200);
  assert.equal((await llamar()).status, 200);
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal(s.estado, 'activa');
  assert.equal(enviados.filter((m) => /Recibimos tu pago/.test(m.subject)).length, 1);
});

test('plan de 1 mes: sin cobro automático (400); pago único del mismo plan sí aparta', async () => {
  for (const producto of ['acompanamiento', 'constancia', 'transformacion']) {
    const r = await apartar(deps(), { producto, duracion: 1, forma: 'mensual' });
    assert.equal(r.status, 400, producto);
    assert.match((await r.json()).error, /una sola vez/);
    assert.equal((await apartar(deps(), { producto, duracion: 1 })).status, 200, producto);
  }
});

test('mes suelto: se aparta y se cobra al precio regular, también en las fechas que fueron de Black Friday', async () => {
  // Black Friday (29-nov al 1-dic-2026) cobraba el mes con 10 % menos; se retiró el 3-dic-2026.
  for (const hora of ['2026-12-01T23:59:00-05:00', '2026-12-02T00:00:00-05:00']) {
    let pedido;
    const d = deps({ ahora: () => new Date(hora), mp: { crearPreferencia: async (p) => { pedido = p; return { id: 'pref', init_point: 'https://mp/pagar' }; } } });
    const r = await apartar(d, { duracion: 1, inicio: '2026-12-03T17:00:00Z' });
    const a = await r.json();
    assert.equal(r.status, 200, JSON.stringify(a));
    assert.equal(a.monto_centimos, 44000, hora);
    assert.equal((await handlePagar(post('/api/reservas/pagar', { ...datos, token: a.token }), env, d)).status, 200);
    assert.equal(pedido.montoCentimos, 44000, hora);
  }
});

test('pagar para otra persona: a Mercado Pago van los datos de quien paga; la ficha guarda al paciente y a quien paga', async () => {
  let pedido;
  const d = deps({ mp: { crearPreferencia: async (p) => { pedido = p; return { id: 'pref', init_point: 'https://mp/pagar' }; } } });
  const { token } = await (await apartar(d)).json();
  const otro = { ...datos, token, para_mi: false, autorizo_paciente: true, dispositivo: 'armor.abc12345',
    paciente_nombres: 'Lucía', paciente_apellidos: 'Rojas Díaz', paciente_fecha_nacimiento: '2011-03-14',
    paciente_tipo_documento: 'dni', paciente_documento: '81234567', paciente_email: 'lucia@x.pe' };
  const r = await handlePagar(post('/api/reservas/pagar', otro), env, d);
  assert.equal(r.status, 200);
  assert.deepEqual(pedido.pagador, { name: 'Ana', surname: 'Pérez', email: 'ana@x.pe', phone: { area_code: '51', number: '987654321' },
    identification: { type: 'DNI', number: '12345678' } });
  assert.equal(pedido.dispositivo, 'armor.abc12345');
  const ficha = await d.db.prepare('SELECT c.* FROM reservas r JOIN clientes c ON c.id = r.cliente_id WHERE r.token = ?1').bind(token).first();
  assert.deepEqual([ficha.nombre, ficha.dni, ficha.email, ficha.paciente_es_pagador, ficha.pagador_documento, ficha.pagador_email],
    ['Lucía Rojas Díaz', '81234567', 'lucia@x.pe', 0, '12345678', 'ana@x.pe']);
  assert.deepEqual([ficha.apellido_paterno, ficha.apellido_materno, ficha.fecha_nacimiento, ficha.pagador_fecha_nacimiento],
    ['Rojas Díaz', null, '2011-03-14', '1990-05-04']);
  // La fecha de quien paga no sale hacia Mercado Pago.
  assert.ok(!JSON.stringify(pedido).includes('1990-05-04'));
});

// Caso Nico (12-nov-2026): el aviso del cobro llegó 1 s antes de que Mercado Pago lo aprobara y no hubo
// un segundo aviso. La web vuelve a revisar una vez, en segundo plano, después de una espera.
function avisoFirmado(type, id) {
  const v1 = createHmac('sha256', 'sec').update(`id:${id};request-id:q;ts:9;`).digest('hex');
  return post(`/api/reservas/webhook-mp?type=${type}&data.id=${id}`, { type, data: { id } }, { 'x-signature': `ts=9,v1=${v1}`, 'x-request-id': 'q' });
}
function depsCobroPendiente() {
  const programadas = [];
  const esperas = [];
  const enviados = [];
  const cobros = { a1: { id: 'a1', preapproval_id: 'pre1', status: 'processed', transaction_amount: 5, payment: { id: 'p1' } } };
  const pagos = { p1: { id: 'p1', status: 'pending', external_reference: null, metadata: {}, point_of_interaction: { transaction_data: { subscription_id: 'pre1' } }, payment_method_id: 'visa' } };
  const d = deps({ enSegundoPlano: (p) => programadas.push(p), esperar: async (ms) => { esperas.push(ms); },
    sendEmail: async (m) => { enviados.push(m); return true; },
    mp: { obtenerPago: async (id) => pagos[id], obtenerCobroSuscripcion: async (id) => cobros[id], buscarCobrosSuscripcion: async () => Object.values(cobros) } });
  return { d, programadas, esperas, enviados, pagos };
}
async function filaPrueba(d) {
  await sus.crear(d.db, { id: 's1', token: 'ts', producto: 'prueba', duracion_meses: 3, cuota_centimos: 500, precio_mes_centimos: 1000, estado: 'pendiente',
    nombre: 'Nico', email: 'n@x.pe', mp_preapproval_id: 'pre1', creado_en: t0.toISOString() });
}

for (const [type, id] of [['subscription_authorized_payment', 'a1'], ['payment', 'p1']]) {
  test(`aviso ${type} de un cobro aún pendiente: revisa de nuevo tras la espera y lo cuenta si ya se aprobó`, async () => {
    const { d, programadas, esperas, enviados, pagos } = depsCobroPendiente();
    await filaPrueba(d);
    assert.equal((await handleWebhookMp(avisoFirmado(type, id), env, d)).status, 200);
    assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 0);
    assert.equal(programadas.length, 1);
    pagos.p1 = { ...pagos.p1, status: 'approved' };
    await Promise.all(programadas);
    assert.deepEqual(esperas, [15000]);
    const s = await sus.porId(d.db, 's1');
    assert.equal(s.cobros_aprobados, 1);
    assert.equal(s.estado, 'activa');
    assert.equal(enviados.filter((m) => /Recibimos tu pago/.test(m.subject)).length, 1);
  });
}

test('aviso de un cobro ya aprobado o rechazado: no programa otra revisión', async () => {
  for (const status of ['approved', 'rejected']) {
    const { d, programadas, pagos } = depsCobroPendiente();
    pagos.p1 = { ...pagos.p1, status };
    await filaPrueba(d);
    assert.equal((await handleWebhookMp(avisoFirmado('subscription_authorized_payment', 'a1'), env, d)).status, 200);
    assert.equal(programadas.length, 0, status);
  }
});

test('la revisión diferida que falla no rompe el aviso: queda registrada en el log', async () => {
  const { d, programadas } = depsCobroPendiente();
  await filaPrueba(d);
  assert.equal((await handleWebhookMp(avisoFirmado('subscription_authorized_payment', 'a1'), env, d)).status, 200);
  d.mp.obtenerCobroSuscripcion = async () => { throw new Error('MP caído'); };
  await Promise.all(programadas); // no lanza
});

// ─── Disponibilidad desde D1 (Tarea 5) ───────────────────────────────────────
const lunes30 = new Date('2026-11-30T15:00:00Z'); // lunes 30-nov-2026, 10:00 en Lima
let serieDia = 0;
// Un cambio de un día en disp_dia, como lo guardaría el panel.
const cambioDia = (db, { fecha, alcance = 'nutri', nutricionista_id = null, tramos = null, modalidad = null, sin_tope = 0, tope_equipo_min = null, cerrado = 0 }) => db.prepare(
  `INSERT INTO disp_dia (id, fecha, alcance, nutricionista_id, tramos, modalidad, sin_tope, tope_equipo_min, cerrado, lote, creado_por, creado_en)
   VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'l', 'romi@x.pe', 'x')`,
).bind(`p-${++serieDia}`, fecha, alcance, nutricionista_id, tramos && JSON.stringify(tramos), modalidad, sin_tope, tope_equipo_min, cerrado).run();
const horasDe = async (d, q) => {
  const r = await handleHoras(get(`/api/reservas/horas?producto=constancia&duracion=3&${q}`), env, d);
  return { status: r.status, cuerpo: await r.json() };
};

test('horas: un cambio de un día en D1 cambia /horas', async () => {
  const d = deps({ ahora: () => lunes30 });
  const q = (modalidad) => `desde=2026-12-05&modalidad=${modalidad}&nutricionista=paola`;
  assert.ok((await horasDe(d, q('presencial'))).cuerpo.dias[0].horas.length > 0);
  await cambioDia(d.db, { fecha: '2026-12-05', nutricionista_id: 'paola', tramos: [[600, 960]], modalidad: 'video' });
  assert.deepEqual((await horasDe(d, q('presencial'))).cuerpo.dias[0].horas, []);
  assert.deepEqual((await horasDe(d, q('video'))).cuerpo.dias[0].horas.map((h) => h.hora), ['10:00', '11:00', '12:00', '14:00', '15:00']);
});

test('horas: un cambio en el último día pedido también cuenta (la configuración se lee para todo el rango)', async () => {
  const d = deps({ ahora: () => lunes30 });
  await cambioDia(d.db, { fecha: '2026-12-05', nutricionista_id: 'paola', tramos: [[600, 960]], modalidad: 'video' });
  const { cuerpo } = await horasDe(d, 'desde=2026-12-01&dias=5&modalidad=presencial&nutricionista=paola');
  assert.deepEqual(cuerpo.dias.map((x) => x.fecha), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  assert.deepEqual(cuerpo.dias[4].horas, []);
  const sinCambio = await horasDe(deps({ ahora: () => lunes30 }), 'desde=2026-12-01&dias=5&modalidad=presencial&nutricionista=paola');
  assert.ok(sinCambio.cuerpo.dias[4].horas.length > 0);
});

test('horas: sin configuración responde 503, no «sin horas»', async () => {
  const d = deps({ ahora: () => lunes30 });
  await d.db.prepare('DELETE FROM disp_ajustes').run();
  const { status, cuerpo } = await horasDe(d, 'desde=2026-12-05&modalidad=video');
  assert.equal(status, 503);
  assert.equal(cuerpo.error, 'No pudimos consultar la agenda. Intenta en un momento.');
});

test('horas: con la semana del consultorio a medias responde 503', async () => {
  const d = deps({ ahora: () => lunes30 });
  await d.db.prepare("DELETE FROM disp_semana WHERE alcance = 'consultorio' AND dia = 3").run();
  assert.equal((await horasDe(d, 'desde=2026-12-07&modalidad=video')).status, 503);
});

test('apartar: sin configuración 503 y no aparta nada', async () => {
  const d = deps();
  await d.db.prepare('DELETE FROM disp_ajustes').run();
  assert.equal((await apartar(d)).status, 503);
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM reservas').first()).n, 0);
});

test('apartar: el tope del equipo de ese día sale de D1, también en la base', async () => {
  const d = deps();
  // Con tope de 60 ese día y una hora ya apartada, el motor no ofrece otra…
  await cambioDia(d.db, { fecha: '2026-10-06', alcance: 'equipo', tope_equipo_min: 60 });
  assert.equal((await apartar(d)).status, 200);
  assert.equal((await apartar(d, { inicio: '2026-10-06T19:00:00Z', modalidad: 'video' })).status, 409);
  // …y con sin tope ese día, la base deja apartar más de la cuenta.
  const e = deps();
  await cambioDia(e.db, { fecha: '2026-10-06', alcance: 'equipo', sin_tope: 1 });
  for (const [i, h] of ['15', '16', '17', '19', '20', '21', '22'].entries()) {
    const r = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'video', inicio: `2026-10-06T${h}:00:00Z` },
      { 'CF-Connecting-IP': `10.0.0.${i}` }), env, e);
    assert.equal(r.status, 200, h);
  }
  assert.equal((await e.db.prepare("SELECT SUM(duracion_min) AS m FROM reservas WHERE fecha_lima = '2026-10-06'").first()).m, 420);
});

test('reubicar: sin configuración 503 y la reserva sigue sin hora', async () => {
  const d = deps();
  const ap = await (await apartar(d, { inicio: '2026-10-06T15:00:00Z' })).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  await d.db.prepare("UPDATE reservas SET estado = 'pagada_sin_hora' WHERE token = ?1").bind(ap.token).run();
  await d.db.prepare('DELETE FROM disp_ajustes').run();
  const res = await handleReubicar(post('/api/reservas/reubicar', { token: ap.token, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z' }), env, d);
  assert.equal(res.status, 503);
  assert.equal((await repo.reservaPorToken(d.db, ap.token)).estado, 'pagada_sin_hora');
});

test('reubicar en un día sin tope de D1: la base acepta la quinta hora de la nutri que el motor ofrece', async () => {
  const d = deps();
  const ap = await (await apartar(d, { inicio: '2026-10-07T15:00:00Z' })).json();
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: ap.token }), env, d);
  await d.db.prepare("UPDATE reservas SET estado = 'pagada_sin_hora' WHERE token = ?1").bind(ap.token).run();
  for (const h of [16, 17, 19, 20]) {
    await repo.crearRetencion(d.db, { id: `n${h}`, token: `tn${h}`, producto: 'constancia', duracion_meses: 3, monto_centimos: 108000, peso_tope: 1,
      nutricionista_id: 'nico', inicio_utc: `2026-10-06T${h}:00:00Z`, fecha_lima: '2026-10-06', modalidad: 'video', tope: 9999, topeNutri: 9999, ahora: t0 });
  }
  await cambioDia(d.db, { fecha: '2026-10-06', alcance: 'equipo', sin_tope: 1 });
  const res = await handleReubicar(post('/api/reservas/reubicar', { token: ap.token, modalidad: 'video', inicio: '2026-10-06T21:00:00Z', nutricionista: 'nico' }), env, d);
  assert.equal(res.status, 200);
  assert.equal((await repo.reservaPorToken(d.db, ap.token)).estado, 'confirmada');
});

// Un tramo que empieza a y media (cambio de un día de D1): la web la ofrece y se puede apartar y reubicar ahí.
test('horas a y media: /horas ofrece 10:30, /apartar y /reubicar la aceptan; una hora que no se ofrece se sigue rechazando', async () => {
  const d = deps({ ahora: () => lunes30 });
  await cambioDia(d.db, { fecha: '2026-12-05', nutricionista_id: 'paola', tramos: [[630, 960]], modalidad: 'ambas' });
  const { cuerpo } = await horasDe(d, 'desde=2026-12-05&modalidad=video&nutricionista=paola');
  assert.deepEqual(cuerpo.dias[0].horas.map((h) => h.hora), ['10:30', '11:30', '14:00', '15:00']);
  const ap = await apartar(d, { inicio: '2026-12-05T15:30:00Z', modalidad: 'video', nutricionista: 'paola' });
  assert.equal(ap.status, 200);
  const r = await ap.json();
  assert.equal(r.inicio, '2026-12-05T15:30:00Z');
  // 10:00 no se ofrece (el tramo empieza 10:30) y 10:15 ni siquiera es un inicio válido.
  assert.equal((await apartar(d, { inicio: '2026-12-05T15:00:00Z', modalidad: 'video', nutricionista: 'paola' })).status, 409);
  assert.equal((await apartar(d, { inicio: '2026-12-05T15:15:00Z', modalidad: 'video', nutricionista: 'paola' })).status, 400);

  // Reubicar a una hora a y media.
  await handlePagar(post('/api/reservas/pagar', { ...datos, token: r.token }), env, d);
  await d.db.prepare("UPDATE reservas SET estado = 'pagada_sin_hora' WHERE token = ?1").bind(r.token).run();
  const mover = (inicio) => handleReubicar(post('/api/reservas/reubicar', { token: r.token, modalidad: 'video', inicio, nutricionista: 'paola' }), env, d);
  assert.equal((await mover('2026-12-05T15:00:00Z')).status, 409);
  assert.equal((await mover('2026-12-05T15:15:00Z')).status, 400);
  const ok = await mover('2026-12-05T16:30:00Z');
  assert.equal(ok.status, 200);
  assert.equal((await repo.reservaPorToken(d.db, r.token)).inicio_utc, '2026-12-05T16:30:00Z');
});

// ─── La forma de pago se elige al pagar (Alejandro, 22-dic-2026) ─────────────
// /apartar y /estado dicen cuánto cuesta cada forma (`formas`) y si todavía se puede cambiar (`forma_fija`);
// /pagar recibe `forma` y, mientras la reserva siga solo apartada, cambia la forma y el monto guardados.

const SIN_MENSUAL = { ...env, SUSCRIPCIONES_ABIERTAS: undefined };
const apartarEn = (d, e, o = {}) => handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z', ...o }), e, d);
const estadoDe = async (d, token, e = env) => (await handleEstado(get(`/api/reservas/estado?r=${token}`), e, d)).json();
const pagarCon = (d, token, o = {}, e = env) => handlePagar(post('/api/reservas/pagar', { ...datos, token, ...o }), e, d);
const filaDe = (d, token) => d.db.prepare('SELECT * FROM reservas WHERE token = ?1').bind(token).first();
const mes = (monto, cobros, precioMes, precio3m = null) => ({ monto_centimos: monto, cobros, precio_mes_centimos: precioMes, precio_3m_centimos: precio3m });
// producto, meses, total de pagar todo ahora y lo que cuesta pagar cada mes (null: esa compra no tiene cobro mensual).
const FORMAS = [
  ['acompanamiento', 1, 32000, null], ['acompanamiento', 3, 81000, mes(27000, 3, 32000)], ['acompanamiento', 6, 150000, mes(25000, 6, 32000, 27000)],
  ['constancia', 1, 44000, null], ['constancia', 3, 108000, mes(36000, 3, 44000)], ['constancia', 6, 195000, mes(32500, 6, 44000, 36000)],
  ['transformacion', 1, 60000, null], ['transformacion', 3, 153000, mes(51000, 3, 60000)], ['transformacion', 6, 280800, mes(46800, 6, 60000, 51000)],
  ['evaluacion', 1, 8000, null],
];

test('apartar y estado: `formas` trae el total de cada forma de pago y `forma_fija` false mientras está apartada', async () => {
  for (const [producto, duracion, total, mensual] of FORMAS) {
    const d = deps();
    const r = await apartarEn(d, env, { producto, duracion });
    assert.equal(r.status, 200, `${producto} ${duracion}`);
    const j = await r.json();
    assert.deepEqual(j.formas, { completo: { monto_centimos: total }, mensual }, `apartar ${producto} ${duracion}`);
    assert.equal(j.forma_fija, false);
    // El frente nuevo no manda forma: queda como pago completo, con el total.
    assert.equal(j.forma, 'completo');
    assert.equal(j.monto_centimos, total);
    const v = await estadoDe(d, j.token);
    assert.deepEqual(v.formas, j.formas, `estado ${producto} ${duracion}`);
    assert.equal(v.forma_fija, false);
    assert.equal(v.forma_pago, 'completo');
  }
});

test('apartar y estado con el pago mensual cerrado: `formas.mensual` es null en todas', async () => {
  for (const [producto, duracion, total] of FORMAS) {
    const d = deps();
    const j = await (await apartarEn(d, SIN_MENSUAL, { producto, duracion })).json();
    assert.deepEqual(j.formas, { completo: { monto_centimos: total }, mensual: null }, `apartar ${producto} ${duracion}`);
    assert.equal(j.forma_fija, false);
    assert.deepEqual((await estadoDe(d, j.token, SIN_MENSUAL)).formas, j.formas, `estado ${producto} ${duracion}`);
  }
});

test('apartar mandando la forma (página en caché): igual que antes, y `formas` no depende de la que eligió', async () => {
  for (const [producto, duracion, total, mensual] of FORMAS.filter((f) => f[3])) {
    const d = deps();
    const j = await (await apartarEn(d, env, { producto, duracion, forma: 'mensual' })).json();
    assert.equal(j.forma, 'mensual');
    // Lo que /apartar devuelve hoy para esa forma es lo mismo que dice `formas`.
    assert.equal(j.monto_centimos, mensual.monto_centimos);
    assert.deepEqual([j.cobros, j.precio_mes_centimos, j.precio_3m_centimos], [mensual.cobros, mensual.precio_mes_centimos, mensual.precio_3m_centimos]);
    assert.deepEqual(j.formas, { completo: { monto_centimos: total }, mensual });
    assert.equal(j.forma_fija, false);
    const v = await estadoDe(d, j.token);
    assert.deepEqual(v.formas, j.formas);
    assert.equal(v.forma_fija, false);
    assert.equal(v.forma_pago, 'mensual');
  }
});

test('apartar sin forma y pagar con forma mensual: la fila queda mensual con la cuota y a Mercado Pago va la cuota', async () => {
  const d = deps();
  const { token } = await (await apartarEn(d, env)).json();
  assert.deepEqual([(await filaDe(d, token)).forma_pago, (await filaDe(d, token)).monto_centimos], ['completo', 108000]);
  const r = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, url: 'https://mp/sus' });
  const f = await filaDe(d, token);
  assert.deepEqual([f.forma_pago, f.monto_centimos, f.estado], ['mensual', 36000, 'pagando']);
  const s = await sus.porReserva(d.db, f.id);
  assert.deepEqual([s.cuota_centimos, s.precio_mes_centimos, s.precio_3m_centimos, s.duracion_meses, s.estado], [36000, 44000, null, 3, 'pendiente']);
  assert.deepEqual(d.creadas, [{ suscripcionId: s.id, titulo: '2 sesiones al mes · 3 meses · pago mensual', cuotaCentimos: 36000, cobros: 3,
    urlRetorno: `https://www.ajlnutricion.com/reservar/listo/?r=${token}`, numeroPlan: 0 }]);
  const v = await estadoDe(d, token);
  assert.deepEqual([v.forma_pago, v.monto_centimos, v.cobros, v.forma_fija], ['mensual', 36000, 3, true]);
  assert.deepEqual(v.formas, { completo: { monto_centimos: 108000 }, mensual: mes(36000, 3, 44000) });
});

test('pagar con forma mensual en el paquete de 6 meses: cuota y precios de referencia del de 6', async () => {
  const d = deps();
  const { token } = await (await apartarEn(d, env, { duracion: 6 })).json();
  assert.equal((await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true })).status, 200);
  const f = await filaDe(d, token);
  assert.deepEqual([f.forma_pago, f.monto_centimos], ['mensual', 32500]);
  const s = await sus.porReserva(d.db, f.id);
  assert.deepEqual([s.cuota_centimos, s.precio_mes_centimos, s.precio_3m_centimos], [32500, 44000, 36000]);
  assert.deepEqual([d.creadas[0].cuotaCentimos, d.creadas[0].cobros, d.creadas[0].titulo], [32500, 6, '2 sesiones al mes · 6 meses · pago mensual']);
});

test('apartar como mensual y pagar con forma completo: la fila queda completa con el total y se abre una preferencia por el total', async () => {
  const prefs = [];
  const d = deps({ mp: { crearPreferencia: async (p) => { prefs.push(p); return { id: 'pref', init_point: 'https://mp/pagar' }; } } });
  const { token } = await (await apartarEn(d, env, { forma: 'mensual' })).json();
  assert.deepEqual([(await filaDe(d, token)).forma_pago, (await filaDe(d, token)).monto_centimos], ['mensual', 36000]);
  // Pagar todo ahora no pide aceptar los cobros mensuales.
  const r = await pagarCon(d, token, { forma: 'completo' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, url: 'https://mp/pagar' });
  const f = await filaDe(d, token);
  assert.deepEqual([f.forma_pago, f.monto_centimos, f.estado, f.mp_preference_id], ['completo', 108000, 'pagando', 'pref']);
  assert.equal(prefs.length, 1);
  assert.deepEqual([prefs[0].montoCentimos, prefs[0].titulo, prefs[0].reservaId], [108000, '2 sesiones al mes · 3 meses', f.id]);
  assert.equal(d.creadas.length, 0);
  assert.equal(await sus.porReserva(d.db, f.id), null);
  assert.equal((await estadoDe(d, token)).forma_fija, true);
});

test('pagar con otra forma cuando el pago ya empezó: 409 forma_fija y la fila no cambia', async () => {
  const MSJ = 'Ya empezaste este pago. Para cambiar la forma de pago, vuelve a elegir tu hora.';
  // Empezó pagando todo y ahora pide el mensual.
  const d = deps();
  const { token } = await (await apartarEn(d, env)).json();
  assert.equal((await pagarCon(d, token, { forma: 'completo' })).status, 200);
  const antes = await filaDe(d, token);
  assert.equal(antes.estado, 'pagando');
  const r = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { ok: false, error: MSJ, motivo: 'forma_fija' });
  assert.deepEqual(await filaDe(d, token), antes);
  assert.equal(d.creadas.length, 0);
  assert.equal(await sus.porReserva(d.db, antes.id), null);
  // Con la misma forma se puede reintentar, como siempre.
  assert.equal((await pagarCon(d, token, { forma: 'completo' })).status, 200);

  // Empezó el mensual y ahora pide pagar todo.
  const d2 = deps();
  const prefs = [];
  d2.mp.crearPreferencia = async (p) => { prefs.push(p); return { id: 'pref', init_point: 'https://mp/pagar' }; };
  const t2 = (await (await apartarEn(d2, env)).json()).token;
  assert.equal((await pagarCon(d2, t2, { forma: 'mensual', acepto_suscripcion: true })).status, 200);
  const antes2 = await filaDe(d2, t2);
  const r2 = await pagarCon(d2, t2, { forma: 'completo' });
  assert.equal(r2.status, 409);
  assert.equal((await r2.json()).motivo, 'forma_fija');
  assert.deepEqual(await filaDe(d2, t2), antes2);
  assert.equal(prefs.length, 0);
  assert.equal(d2.creadas.length, 1);
});

test('409 forma_fija también si los demás datos vienen mal: depende solo de la reserva y de la forma', async () => {
  const d = deps();
  const { token } = await (await apartarEn(d, env)).json();
  assert.equal((await pagarCon(d, token)).status, 200);
  const r = await pagarCon(d, token, { forma: 'mensual', email: 'malo' });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'forma_fija');
});

test('pagar con forma mensual cuando no se puede: 400 con los mensajes de /apartar y la fila no cambia', async () => {
  // Pago mensual cerrado.
  let d = deps();
  let token = (await (await apartarEn(d, SIN_MENSUAL)).json()).token;
  let antes = await filaDe(d, token);
  let r = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true }, SIN_MENSUAL);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'El pago mensual todavía no está disponible.');
  assert.deepEqual(await filaDe(d, token), antes);
  assert.equal(d.creadas.length, 0);
  // Plan de 1 mes.
  d = deps();
  token = (await (await apartarEn(d, env, { duracion: 1 })).json()).token;
  antes = await filaDe(d, token);
  r = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'El plan de 1 mes se paga una sola vez, sin cobro automático.');
  assert.deepEqual(await filaDe(d, token), antes);
  // Un producto sin cobro mensual (sesión única, evaluación).
  for (const producto of ['basico', 'evaluacion']) {
    d = deps();
    token = (await (await apartarEn(d, env, { producto, duracion: 1 })).json()).token;
    antes = await filaDe(d, token);
    r = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true });
    assert.equal(r.status, 400, producto);
    assert.deepEqual(await filaDe(d, token), antes);
    assert.equal(d.creadas.length, 0);
  }
});

test('pagar con forma mensual sin aceptar los cobros automáticos: el rechazo de siempre y la fila no cambia', async () => {
  const d = deps();
  const { token } = await (await apartarEn(d, env)).json();
  const antes = await filaDe(d, token);
  const r = await pagarCon(d, token, { forma: 'mensual' });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'Para continuar, acepta los cobros mensuales automáticos.');
  assert.deepEqual(await filaDe(d, token), antes);
  assert.equal(d.creadas.length, 0);
  // Tampoco con datos inválidos o con una penalidad pendiente se cambia la forma.
  assert.equal((await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true, email: 'malo' })).status, 400);
  assert.deepEqual(await filaDe(d, token), antes);
  await sus.crear(d.db, { id: 'old', token: 'told', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000, penalidad_centimos: 8000,
    estado: 'cancelada', penalidad_estado: 'pendiente', dni: '12345678', email: 'deudor@x.pe', creado_en: t0.toISOString() });
  const deuda = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(deuda.status, 409);
  assert.equal((await deuda.json()).motivo, 'penalidad');
  assert.deepEqual(await filaDe(d, token), antes);
});

test('pagar con la misma forma que la guardada, o con un valor que no es una forma: igual que sin forma', async () => {
  for (const forma of ['completo', 'transferencia', 'cuotas', '', null, 7]) {
    const prefs = [];
    const d = deps({ mp: { crearPreferencia: async (p) => { prefs.push(p); return { id: 'pref', init_point: 'https://mp/pagar' }; } } });
    const { token } = await (await apartarEn(d, env)).json();
    const r = await pagarCon(d, token, { forma });
    assert.equal(r.status, 200, String(forma));
    const f = await filaDe(d, token);
    assert.deepEqual([f.forma_pago, f.monto_centimos, f.estado], ['completo', 108000, 'pagando'], String(forma));
    assert.equal(prefs[0].montoCentimos, 108000);
  }
  // Guardada mensual y pide mensual: no vuelve a mirar el interruptor, como hoy.
  const d = deps();
  const { token } = await (await apartarEn(d, env, { forma: 'mensual' })).json();
  assert.equal((await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true }, SIN_MENSUAL)).status, 200);
  assert.equal(d.creadas[0].cuotaCentimos, 36000);
});

test('pagar con otra forma una reserva vencida: 410 como siempre y la fila no cambia', async () => {
  let reloj = t0;
  const d = deps({ ahora: () => reloj });
  const { token } = await (await apartarEn(d, env)).json();
  const antes = await filaDe(d, token);
  reloj = new Date(t0.getTime() + 16 * 60000);
  const r = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 410);
  assert.equal((await r.json()).motivo, 'vencida');
  assert.deepEqual(await filaDe(d, token), antes);
  assert.equal(d.creadas.length, 0);
});

test('dos pagos a la vez con formas distintas: el que llega tarde recibe 409 y no abre nada en Mercado Pago con otro monto', async () => {
  const prefs = [];
  const d = deps({ mp: { crearPreferencia: async (p) => { prefs.push(p); return { id: 'pref', init_point: 'https://mp/pagar' }; } } });
  const { token } = await (await apartarEn(d, env)).json();
  // Justo antes de que este pago (completo) guarde sus datos, otro pago de la misma reserva deja fijada la forma mensual.
  const batch = d.db.batch;
  let colado = false;
  d.db.batch = async (s) => {
    if (!colado) {
      colado = true;
      await d.db.prepare(`UPDATE reservas SET forma_pago = 'mensual', monto_centimos = 36000 WHERE token = ?1`).bind(token).run();
    }
    return batch(s);
  };
  const r = await pagarCon(d, token, { forma: 'completo' });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'forma_fija');
  assert.equal(prefs.length, 0);
  assert.equal(d.creadas.length, 0);
  const f = await filaDe(d, token);
  assert.deepEqual([f.forma_pago, f.monto_centimos], ['mensual', 36000]);
});

test('otro pago empieza justo antes de cambiar la forma: 409 forma_fija, la fila sigue con la forma con que empezó', async () => {
  const d = deps();
  const { token } = await (await apartarEn(d, env)).json();
  // Entre que /pagar lee la reserva (apartada) y cambia la forma, otro intento ya la dejó «pagando».
  const prepare = d.db.prepare;
  d.db.prepare = (sql) => {
    if (/SET forma_pago = \?1, monto_centimos = \?2/.test(sql)) {
      d.db.prepare = prepare;
      const cambiar = prepare(sql);
      return { bind: (...p) => ({ run: async () => {
        await prepare(`UPDATE reservas SET estado = 'pagando' WHERE token = ?1`).bind(token).run();
        return cambiar.bind(...p).run();
      } }) };
    }
    return prepare(sql);
  };
  const r = await pagarCon(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'forma_fija');
  const f = await filaDe(d, token);
  assert.deepEqual([f.forma_pago, f.monto_centimos, f.estado], ['completo', 108000, 'pagando']);
  assert.equal(d.creadas.length, 0);
  assert.equal(await d.db.prepare('SELECT COUNT(*) AS n FROM clientes').first().then((x) => x.n), 0);
});

test('reubicar: la vista de la cita ya pagada trae `formas` y `forma_fija` true', async () => {
  const d = deps();
  const { token } = await (await apartarEn(d, env)).json();
  assert.equal((await pagarCon(d, token)).status, 200);
  await d.db.prepare(`UPDATE reservas SET estado = 'pagada_sin_hora' WHERE token = ?1`).bind(token).run();
  const r = await handleReubicar(post('/api/reservas/reubicar', { token, modalidad: 'presencial', inicio: '2026-10-06T20:00:00Z', nutricionista: 'nico' }), env, d);
  assert.equal(r.status, 200);
  const v = await r.json();
  assert.equal(v.forma_fija, true);
  assert.deepEqual(v.formas, { completo: { monto_centimos: 108000 }, mensual: mes(36000, 3, 44000) });
});
