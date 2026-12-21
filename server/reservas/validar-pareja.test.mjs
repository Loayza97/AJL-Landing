// validarDatosPareja (src/data/validar-datos.js): datos de los dos pacientes del Plan Parejas y de quien paga.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarDatos, validarDatosPareja } from '../../src/data/validar-datos.js';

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

test('paga otra persona: se valida como hoy con «para otra persona» (sin fecha de nacimiento, mismos errores)', () => {
  const sinFecha = { ...OTRO };
  delete sinFecha.fecha_nacimiento;
  const ok = v({ quien_paga: 'otro', pagador: sinFecha });
  assert.equal(ok.ok, true);
  assert.equal(ok.pagador.documento, '33333333');
  // Una fecha de menor de edad no se mira, igual que hoy.
  assert.equal(v({ quien_paga: 'otro', pagador: { ...OTRO, fecha_nacimiento: '2010-01-01' } }).ok, true);
  // Lo que hoy se rechaza de quien paga se rechaza igual, con el mismo texto.
  const hoy = validarDatos({ para_mi: false, nombres: 'Carla', apellido_paterno: 'Prueba', tipo_documento: 'dni', documento: '',
    whatsapp: '900000003', email: 'carla@ejemplo.pe' }, HOY);
  for (const [o, error] of [[{ documento: '' }, hoy.error], [{ email: 'malo' }, 'Revisa tu correo.'], [{ whatsapp: '12' }, 'Revisa tu número de WhatsApp.'],
    [{ nombres: '' }, 'Escribe tus nombres.']]) {
    const r = v({ quien_paga: 'otro', pagador: { ...sinFecha, ...o } });
    assert.equal(r.ok, false);
    assert.equal(r.error, error, JSON.stringify(o));
    assert.equal(r.campo, 'pagador');
  }
  assert.equal(hoy.error, 'Escribe tu DNI (8 dígitos).');
  assert.equal(v({ quien_paga: 'otro', pagador: undefined }).ok, false);
});

test('el paciente que paga tiene que ser mayor de edad; el que no paga puede ser menor', () => {
  const menor = { ...P2, fecha_nacimiento: '2012-01-01' }; // 14 años
  const r = v({ quien_paga: 'p2', p2: menor });
  assert.equal(r.ok, false);
  assert.match(r.error, /^Quien paga tiene que ser mayor de edad/);
  assert.equal(r.campo, 'p2');
  assert.equal(v({ p2: menor }).ok, true);
});

test('menor de 14: pide el consentimiento del tutor en ese paciente', () => {
  const nino = { ...P2, fecha_nacimiento: '2018-01-01' };
  const r = v({ p2: nino });
  assert.equal(r.ok, false);
  assert.equal(r.campo, 'p2');
  assert.match(r.error, /consentimiento del padre, madre o tutor/);
  assert.equal(v({ p2: { ...nino, consentimiento_tutor: true } }).ok, true);
});

test('un dato mal en un paciente dice cuál', () => {
  const r = v({ p2: { ...P2, email: 'malo' } });
  assert.equal(r.ok, false);
  assert.equal(r.campo, 'p2');
  assert.match(r.error, /^Paciente 2: /);
  assert.equal(r.error, 'Paciente 2: revisa el correo.');
  assert.match(v({ p1: { ...P1, documento: '' } }).error, /^Paciente 1: /);
});

test('quien_paga desconocido → error', () => {
  const r = v({ quien_paga: 'p3' });
  assert.equal(r.ok, false);
  assert.equal(r.campo, 'quien_paga');
});

test('cada error por paciente se lee en tercera persona, sin «tu» ni contracciones rotas', () => {
  const casos = [
    [{ tipo_documento: 'xx' }, 'Paciente 2: elige el tipo de documento.'],
    [{ documento: '123' }, 'Paciente 2: escribe el DNI (8 dígitos).'],
    [{ tipo_documento: 'ce', documento: '12' }, 'Paciente 2: revisa el número del documento.'],
    [{ nombres: '' }, 'Paciente 2: escribe los nombres.'],
    [{ apellido_paterno: '' }, 'Paciente 2: escribe el apellido paterno.'],
    [{ apellido_materno: '1' }, 'Paciente 2: revisa el apellido materno.'],
    [{ fecha_nacimiento: '' }, 'Paciente 2: revisa la fecha de nacimiento.'],
    [{ whatsapp: '12' }, 'Paciente 2: revisa el número de WhatsApp.'],
    [{ email: 'malo' }, 'Paciente 2: revisa el correo.'],
  ];
  for (const [cambio, esperado] of casos) {
    const r = v({ p2: { ...P2, ...cambio } });
    assert.equal(r.ok, false);
    assert.equal(r.error, esperado);
    assert.equal(r.campo, 'p2');
    assert.doesNotMatch(r.error, /\btus?\b|de el /);
  }
});

test('menor sin la casilla del tutor: el error nombra al paciente y se lee en tercera persona', () => {
  const textos = { 1: 'Paciente 1: para continuar, marca la casilla de consentimiento del padre, madre o tutor.',
    2: 'Paciente 2: para continuar, marca la casilla de consentimiento del padre, madre o tutor.' };
  const nino = { fecha_nacimiento: '2018-01-01' };
  for (const [n, clave] of [[1, 'p1'], [2, 'p2']]) {
    // Quien paga es mayor: el menor es el otro paciente.
    const r = v({ quien_paga: n === 1 ? 'p2' : 'p1', [clave]: { ...(n === 1 ? P1 : P2), ...nino } });
    assert.equal(r.ok, false);
    assert.equal(r.campo, clave);
    assert.equal(r.error, textos[n]);
  }
});
