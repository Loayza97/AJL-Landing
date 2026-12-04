// opcionesCancelarPareja (src/data/cancelar-pareja.js): qué opciones ve quien paga en «Cancelar mi plan» de una
// pareja, a partir de `pareja` del GET /api/suscripciones/cancelar. Nombres inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opcionesCancelarPareja, fechaLimite, introCancelarPareja } from '../../src/data/cancelar-pareja.js';

const persona = (orden, nombre, penalidad, sigue = true) => ({ orden, nombre, sigue, penalidad_centimos: penalidad });
// Pareja Constancia tras 1 cobro: S/95 por persona, S/190 las dos. Paga otra persona (sin traspaso).
const base = (o = {}) => ({
  pareja: {
    personas: [persona(1, 'Ana', 9500), persona(2, 'Beto', 9500)],
    ambos_penalidad_centimos: 19000, solo_ambos: false, puede_traspaso: false, salida_por_traspaso: false,
    traspaso_limite: null, traspaso_estado: null, quien_paga_orden: null, ...o,
  },
});

test('pareja completa tras 1 cobro: tres opciones con 9500, 9500 y 19000', () => {
  const ops = opcionesCancelarPareja(base());
  assert.deepEqual(ops.map((x) => [x.quien, x.titulo, x.penalidad_centimos]), [
    [1, 'Cancelar el plan de Ana', 9500],
    [2, 'Cancelar el plan de Beto', 9500],
    ['ambos', 'Cancelar el plan de los dos', 19000],
  ]);
  assert.ok(ops.every((x) => !x.traspaso && !x.aviso));
});

test('quien paga es paciente: aparece el traspaso con su aviso y su fecha', () => {
  // 15-ene 04:00 UTC = 14-ene 23:00 en Lima: la fecha es la de Lima.
  const ops = opcionesCancelarPareja(base({ puede_traspaso: true, quien_paga_orden: 1, traspaso_limite: '2027-01-15T04:00:00.000Z' }));
  assert.equal(ops.length, 4);
  const t = ops.at(-1);
  assert.equal(t.quien, 1);
  assert.equal(t.traspaso, true);
  assert.equal(t.titulo, 'Me retiro y Beto paga lo suyo');
  assert.equal(t.penalidad_centimos, 9500);
  assert.equal(t.aviso, 'Si Beto no autoriza su membresía nueva antes del 14 de enero, el plan se cancela y cuenta como salida de los dos: asumes también su penalidad (S/95).');
  // Paga el Paciente 2: el traspaso es de él y nombra a Ana.
  const t2 = opcionesCancelarPareja(base({ puede_traspaso: true, quien_paga_orden: 2, traspaso_limite: '2027-01-15T15:00:00.000Z' })).at(-1);
  assert.deepEqual([t2.quien, t2.titulo], [2, 'Me retiro y Ana paga lo suyo']);
  assert.match(t2.aviso, /^Si Ana no autoriza su membresía nueva antes del 15 de enero/);
});

test('ya salió una persona: una sola opción, la de quien sigue', () => {
  // ambos_penalidad_centimos ya es la de quien queda: no se ofrece «los dos».
  const ops = opcionesCancelarPareja(base({ personas: [persona(1, 'Ana', 0, false), persona(2, 'Beto', 9500)], ambos_penalidad_centimos: 9500 }));
  assert.deepEqual(ops, [{ quien: 2, titulo: 'Cancelar el plan de Beto', penalidad_centimos: 9500 }]);
});

test('desde el 3.er cobro: penalidades en 0', () => {
  const ops = opcionesCancelarPareja(base({ personas: [persona(1, 'Ana', 0), persona(2, 'Beto', 0)], ambos_penalidad_centimos: 0,
    puede_traspaso: true, quien_paga_orden: 2, traspaso_limite: '2027-01-15T15:00:00.000Z' }));
  assert.deepEqual(ops.map((x) => x.penalidad_centimos), [0, 0, 0, 0]);
  // Sin segunda penalidad que asumir, el aviso no la menciona.
  assert.equal(ops.at(-1).aviso, 'Si Ana no autoriza su membresía nueva antes del 15 de enero, el plan se cancela.');
});

test('pendiente (antes del primer cobro): solo «los dos»', () => {
  const ops = opcionesCancelarPareja(base({ solo_ambos: true, puede_traspaso: false, quien_paga_orden: 1 }));
  assert.deepEqual(ops.map((x) => x.quien), ['ambos']);
});

test('Mercado Pago no deja bajar el monto: la salida de una persona avisa del traspaso y no se duplica la de quien paga', () => {
  const ops = opcionesCancelarPareja(base({ salida_por_traspaso: true, puede_traspaso: true, quien_paga_orden: 1, traspaso_limite: '2027-01-15T15:00:00.000Z' }));
  // Quien paga (Ana) no tiene «Cancelar el plan de Ana» además del traspaso: los dos irían por el mismo camino.
  assert.deepEqual(ops.map((x) => [x.quien, Boolean(x.traspaso)]), [[2, false], ['ambos', false], [1, true]]);
  // Traspaso implícito: si no se autoriza a tiempo, el plan termina sin otra penalidad.
  assert.equal(ops[0].aviso, 'Para bajar tu cobro, sigues con una membresía nueva con la cuota de una persona. Tienes que autorizarla antes del 15 de enero; si no, el plan termina, sin otra penalidad.');
  // El traspaso que pide quien paga sigue avisando de la segunda penalidad.
  assert.match(ops[2].aviso, /cuenta como salida de los dos: asumes también su penalidad \(S\/95\)/);
});

test('Mercado Pago no deja bajar el monto y paga otra persona: el aviso nombra a quien sigue y no amenaza con otra penalidad', () => {
  const ops = opcionesCancelarPareja(base({ salida_por_traspaso: true, traspaso_limite: '2027-01-15T15:00:00.000Z' }));
  assert.deepEqual(ops.map((x) => x.quien), [1, 2, 'ambos']);
  assert.equal(ops[0].aviso, 'Para bajar tu cobro, Beto sigue con una membresía nueva con la cuota de una persona. Hay que autorizarla antes del 15 de enero; si no, el plan termina, sin otra penalidad.');
  assert.ok(ops.every((x) => !/salida de los dos|asumes/.test(x.aviso ?? '')));
});

test('fechaLimite: día y mes en Lima', () => {
  assert.equal(fechaLimite('2027-03-01T03:00:00.000Z'), '28 de febrero');
  assert.equal(fechaLimite(null), null);
});

test('introCancelarPareja: el texto dice la causa real de «solo los dos»', () => {
  assert.equal(introCancelarPareja(base()), '¿Quién deja el plan? Si sale una persona, la otra sigue con su plan y su cuota.');
  assert.equal(introCancelarPareja(base({ solo_ambos: true, motivo_solo_ambos: 'primer_cobro' })),
    'Antes del primer cobro solo se puede cancelar el plan de los dos.');
  assert.equal(introCancelarPareja(base({ solo_ambos: true, motivo_solo_ambos: 'tarde' })),
    'Tu siguiente cobro es en menos de un día: por ahora solo se puede cancelar el plan de los dos. Si quieres que una persona siga, escríbenos por WhatsApp.');
  assert.equal(introCancelarPareja(base({ solo_ambos: true, motivo_solo_ambos: 'sin_cobro' })),
    'Desde aquí solo se puede cancelar el plan de los dos. Si quieres que una persona siga, escríbenos por WhatsApp y lo vemos contigo.');
  // Sin motivo (servidor anterior): no se afirma una causa.
  assert.equal(introCancelarPareja(base({ solo_ambos: true })), 'Desde aquí solo se puede cancelar el plan de los dos. Si quieres que una persona siga, escríbenos por WhatsApp y lo vemos contigo.');
  // Ya salió una persona: quien queda sigue con su plan.
  assert.equal(introCancelarPareja(base({ personas: [persona(1, 'Ana', 0, false), persona(2, 'Beto', 9500)] })),
    'Ana ya dejó el plan. Si cancelas el de Beto, ya no se cobra nada más.');
});
