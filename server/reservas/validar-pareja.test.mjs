// validarDatosPareja (src/data/validar-datos.js): datos de los dos pacientes del Plan Parejas y de quien paga.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarPacientePareja, validarDatosPareja } from '../../src/data/validar-datos.js';

const HOY = '2026-10-05';
// Datos de prueba, inventados.
const P1 = { nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: 'Uno', tipo_documento: 'dni', documento: '11111111',
  fecha_nacimiento: '1990-05-04', pais: 'PE', whatsapp: '900 000 001', email: 'ana@ejemplo.pe' };
const P2 = { nombres: 'Beto', apellido_paterno: 'Prueba', apellido_materno: 'Dos', tipo_documento: 'dni', documento: '22222222',
  fecha_nacimiento: '1991-06-07', pais: 'PE', whatsapp: '900 000 002', email: 'beto@ejemplo.pe' };
const OTRO = { nombres: 'Carla', apellido_paterno: 'Prueba', apellido_materno: '', tipo_documento: 'dni', documento: '33333333',
  fecha_nacimiento: '1970-01-01', whatsapp: '900 000 003', email: 'carla@ejemplo.pe' };
const base = { p1: P1, p2: P2, quien_paga: 'p1', autorizo_p2: true, acepto: true };
const v = (o = {}) => validarDatosPareja({ ...base, ...o }, HOY);

test('datos completos, paga el paciente 1: dos clientes y el pagador es p1', () => {
  const r = v();
  assert.equal(r.ok, true);
  assert.equal(r.quienPaga, 'p1');
  assert.equal(r.pacientes.length, 2);
  assert.equal(r.pacientes[0].dni, '11111111');
  assert.equal(r.pacientes[0].nombre, 'Ana Prueba Uno');
  assert.equal(r.pacientes[1].dni, '22222222');
  assert.equal(r.pacientes[1].whatsapp, '900000002');
  assert.equal(r.pacientes[1].email, 'beto@ejemplo.pe');
  assert.equal(r.pagador.documento, '11111111');
  assert.equal(r.pagador.email, 'ana@ejemplo.pe');
});

test('documentos repetidos entre pacientes → error en p2.documento', () => {
  const r = v({ p2: { ...P2, documento: '11.111.111' } });
  assert.equal(r.ok, false);
  assert.equal(r.campo, 'p2.documento');
  assert.match(r.error, /documento/i);
});

test('WhatsApp repetido entre pacientes → error', () => {
  const r = v({ p2: { ...P2, whatsapp: '+51 900 000 001' } });
  assert.equal(r.ok, false);
  assert.equal(r.campo, 'p2.whatsapp');
  assert.match(r.error, /WhatsApp/);
});

test('sin autorizo_p2 → error', () => {
  for (const autorizo of [undefined, false, 'true']) {
    const r = v({ autorizo_p2: autorizo });
    assert.equal(r.ok, false);
    assert.equal(r.campo, 'autorizo_p2');
    assert.match(r.error, /autorización/);
  }
});

test('sin aceptar las condiciones → el error de hoy', () => {
  const r = v({ acepto: false });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Para continuar, acepta las condiciones del servicio.');
});

test('paga el paciente 2: pagador con los datos de p2 y quienPaga p2', () => {
  const r = v({ quien_paga: 'p2', pagador: OTRO }); // un pagador mandado de más se ignora
  assert.equal(r.ok, true);
  assert.equal(r.quienPaga, 'p2');
  assert.deepEqual(r.pagador, { nombres: 'Beto', apellido_paterno: 'Prueba', apellido_materno: 'Dos', tipo_documento: 'dni',
    documento: '22222222', whatsapp: '900000002', email: 'beto@ejemplo.pe', fecha_nacimiento: r.pacientes[1].fecha_nacimiento });
});

test('paga otra persona: sus datos van en pagador', () => {
  const r = v({ quien_paga: 'otro', pagador: OTRO });
  assert.equal(r.ok, true);
  assert.equal(r.quienPaga, 'otro');
  assert.equal(r.pagador.documento, '33333333');
  assert.equal(r.pagador.email, 'carla@ejemplo.pe');
  assert.equal(r.pacientes[0].dni, '11111111');
});

test('paga otra persona: se piden todos sus datos, también la fecha, y cada error dice su campo', () => {
  assert.equal(v({ quien_paga: 'otro', pagador: OTRO }).pagador.fecha_nacimiento, '1970-01-01', 'va a pagador_fecha_nacimiento');
  for (const [o, error, campo] of [[{ documento: '' }, 'Quien paga: escribe el DNI (8 dígitos).', 'pagador.documento'],
    [{ email: 'malo' }, 'Quien paga: revisa el correo.', 'pagador.email'], [{ whatsapp: '12' }, 'Quien paga: revisa el número de WhatsApp.', 'pagador.whatsapp'],
    [{ nombres: '' }, 'Quien paga: escribe los nombres.', 'pagador.nombres'],
    [{ fecha_nacimiento: '' }, 'Quien paga: revisa la fecha de nacimiento.', 'pagador.fecha_nacimiento'],
    [{ fecha_nacimiento: '2008-10-06' }, 'Quien paga tiene que ser mayor de edad.', 'pagador.fecha_nacimiento']]) {
    assert.deepEqual(v({ quien_paga: 'otro', pagador: { ...OTRO, ...o } }), { ok: false, error, campo });
  }
  assert.equal(v({ quien_paga: 'otro', pagador: { ...OTRO, fecha_nacimiento: '2008-10-05' } }).ok, true, 'cumple 18 hoy');
  assert.equal(v({ quien_paga: 'otro', pagador: undefined }).ok, false);
});

test('el paciente que paga tiene que ser mayor de edad; el que no paga puede ser menor', () => {
  const menor = { ...P2, fecha_nacimiento: '2012-01-01' }; // 14 años
  const r = v({ quien_paga: 'p2', p2: menor });
  assert.equal(r.ok, false);
  assert.match(r.error, /^Quien paga tiene que ser mayor de edad/);
  assert.equal(r.campo, 'quien_paga', 'se corrige en «¿Quién paga?»');
  assert.equal(v({ p2: menor }).ok, true);
});

test('por bloque: cada persona se revisa sola, sin mirar todavía quién paga', () => {
  assert.equal(validarPacientePareja('p1', { p1: P1 }, HOY).ok, true, 'el primer bloque no pide nada del segundo');
  assert.equal(validarPacientePareja('p1', { p1: { ...P1, fecha_nacimiento: '2012-01-01' } }, HOY).ok, true);
  assert.equal(validarPacientePareja('p1', {}, HOY).campo, 'p1.nombres');
  assert.equal(validarPacientePareja('p2', { p1: P1, p2: P2 }, HOY).campo, 'autorizo_p2');
  assert.equal(validarPacientePareja('p2', { p1: P1, p2: P2, autorizo_p2: true }, HOY).ok, true);
});

test('menor de 14: pide el consentimiento del tutor en ese paciente', () => {
  const nino = { ...P2, fecha_nacimiento: '2018-01-01' };
  const r = v({ p2: nino });
  assert.equal(r.campo, 'p2.consentimiento_tutor');
  assert.equal(r.error, 'Tu pareja: para continuar, marca la casilla de consentimiento del padre, madre o tutor.');
  assert.equal(v({ p2: { ...nino, consentimiento_tutor: true } }).ok, true);
  const yo = v({ quien_paga: 'p2', p1: { ...P1, fecha_nacimiento: '2018-01-01' } });
  assert.equal(yo.campo, 'p1.consentimiento_tutor');
});

test('quien_paga desconocido → error', () => {
  const r = v({ quien_paga: 'p3' });
  assert.equal(r.ok, false);
  assert.equal(r.campo, 'quien_paga');
});

test('cada error dice de quién es y qué campo: los de la pareja, en tercera persona', () => {
  const casos = [
    [{ tipo_documento: 'xx' }, 'Tu pareja: elige el tipo de documento.', 'documento', 'Elige tu tipo de documento.'],
    [{ documento: '123' }, 'Tu pareja: escribe el DNI (8 dígitos).', 'documento', 'Escribe tu DNI (8 dígitos).'],
    [{ tipo_documento: 'ce', documento: '12' }, 'Tu pareja: revisa el número del documento.', 'documento', 'Revisa el número de tu documento.'],
    [{ nombres: '' }, 'Tu pareja: escribe los nombres.', 'nombres', 'Escribe tus nombres.'],
    [{ apellido_paterno: '' }, 'Tu pareja: escribe el apellido paterno.', 'apellido_paterno', 'Escribe tu apellido paterno.'],
    [{ apellido_materno: '1' }, 'Tu pareja: revisa el apellido materno.', 'apellido_materno', 'Revisa tu apellido materno.'],
    [{ fecha_nacimiento: '' }, 'Tu pareja: revisa la fecha de nacimiento.', 'fecha_nacimiento', 'Revisa tu fecha de nacimiento.'],
    [{ whatsapp: '12' }, 'Tu pareja: revisa el número de WhatsApp.', 'whatsapp', 'Revisa tu número de WhatsApp.'],
    [{ email: 'malo' }, 'Tu pareja: revisa el correo.', 'email', 'Revisa tu correo.'],
  ];
  for (const [cambio, suyo, dato, mio] of casos) {
    assert.deepEqual(v({ p2: { ...P2, ...cambio } }), { ok: false, error: suyo, campo: `p2.${dato}` });
    assert.deepEqual(v({ p1: { ...P1, ...cambio } }), { ok: false, error: mio, campo: `p1.${dato}` });
  }
});
