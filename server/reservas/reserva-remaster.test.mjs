// Reserva remasterizada (encargo del 20-dic-2026, parte 4): la lógica que decide qué se ve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOLITAS, bolitaDe, estadoBolitas } from '../../src/data/pasos-reserva.js';
import { campoValido } from '../../src/data/campo-valido.js';
import { resumenReserva, textoBotonPago } from '../../src/data/resumen-reserva.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');

// ── La barra de bolitas ──────────────────────────────────────────────────────
test('bolitas: son cuatro, en este orden', () => {
  assert.deepEqual(BOLITAS, ['Plan', 'Horario', 'Datos', 'Pago']);
});

test('bolitas: elegir plan y elegir duración son la misma bolita, «Plan»', () => {
  assert.equal(bolitaDe('p1'), 1);
  assert.equal(bolitaDe('p2'), 1);
  assert.equal(bolitaDe('pp'), 1, 'el detalle del Plan Parejas también es elegir plan');
  assert.equal(bolitaDe('p3'), 2);
  assert.equal(bolitaDe('p4'), 3);
});

test('bolitas: «Pago» nunca se marca en la web, porque el pago ocurre en Mercado Pago', () => {
  for (const paso of ['p1', 'pp', 'p2', 'p3', 'p4']) assert.notEqual(bolitaDe(paso), 4, paso);
});

test('bolitas: un paso que no existe no marca ninguna', () => {
  for (const raro of ['p5', '', undefined, null, 'constructor', '__proto__']) assert.equal(bolitaDe(raro), null, String(raro));
  assert.deepEqual(estadoBolitas('p9').map((b) => b.estado), ['pendiente', 'pendiente', 'pendiente', 'pendiente']);
});

test('bolitas: las anteriores quedan hechas, la del paso es la actual y el resto espera', () => {
  assert.deepEqual(estadoBolitas('p1').map((b) => b.estado), ['actual', 'pendiente', 'pendiente', 'pendiente']);
  assert.deepEqual(estadoBolitas('p3').map((b) => b.estado), ['hecho', 'actual', 'pendiente', 'pendiente']);
  assert.deepEqual(estadoBolitas('p4'), [
    { n: 1, nombre: 'Plan', estado: 'hecho' }, { n: 2, nombre: 'Horario', estado: 'hecho' },
    { n: 3, nombre: 'Datos', estado: 'actual' }, { n: 4, nombre: 'Pago', estado: 'pendiente' },
  ]);
});

test('bolitas: cada paso de /reservar/ lleva su barra', () => {
  const pagina = leer('src/pages/reservar/index.astro');
  // Desde el 22-dic-2026 no hay pantalla de duración (p2) ni pantalla propia de Parejas (pp).
  for (const paso of ['p1', 'p3', 'p4']) assert.ok(pagina.includes(`<Bolitas paso="${paso}" />`), paso);
  assert.ok(!/Paso \d de 4/.test(pagina), 'ya no se dice «Paso n de 4»');
});

// ── El ✓ verde de cada campo ─────────────────────────────────────────────────
test('campo: nombres y apellidos', () => {
  assert.equal(campoValido('nombre', 'María José'), true);
  assert.equal(campoValido('nombre', "D'Angelo"), true);
  assert.equal(campoValido('nombre', 'M'), false);
  assert.equal(campoValido('nombre', '   '), false);
  assert.equal(campoValido('nombre', '1234'), false);
});

test('campo: lo opcional vacío no lleva ✓ (no es un error, tampoco un acierto)', () => {
  assert.equal(campoValido('nombre-opcional', ''), false);
  assert.equal(campoValido('nombre-opcional', 'Quispe'), true);
  assert.equal(campoValido('correo-opcional', ''), false);
  assert.equal(campoValido('correo-opcional', 'a@b.pe'), true);
});

test('campo: el documento se revisa según su tipo', () => {
  assert.equal(campoValido('documento', '12345678', 'dni'), true);
  assert.equal(campoValido('documento', '1234567', 'dni'), false);
  assert.equal(campoValido('documento', '12345678', 'pasaporte'), true);
  assert.equal(campoValido('documento', 'AB123', 'pasaporte'), false);
  assert.equal(campoValido('documento', '001234567', 'ce'), true);
  assert.equal(campoValido('documento', '12345678', 'otro'), false);
  assert.equal(campoValido('documento', '12345678'), true, 'sin lista de tipos al lado, es DNI');
});

test('campo: el WhatsApp se revisa con el código de país', () => {
  assert.equal(campoValido('whatsapp', '987 654 321', '51'), true);
  assert.equal(campoValido('whatsapp', '98765432', '51'), false);
  assert.equal(campoValido('whatsapp', '+34 612 345 678', ''), true);
  assert.equal(campoValido('whatsapp', '', '51'), false);
  // Demasiado largo: el servidor lo rechaza, así que tampoco lleva ✓.
  assert.equal(campoValido('whatsapp', '98765432112345', '51'), false);
});

test('campo: correo', () => {
  assert.equal(campoValido('correo', 'persona@correo.pe'), true);
  assert.equal(campoValido('correo', 'persona@correo'), false);
  assert.equal(campoValido('correo', ''), false);
});

test('campo: una regla desconocida nunca da ✓', () => {
  assert.equal(campoValido('inventada', 'lo que sea'), false);
  assert.equal(campoValido(undefined, 'lo que sea'), false);
});

test('campo: lo que lleva ✓ es lo mismo que acepta el servidor', async () => {
  const { validarDatos } = await import('../../src/data/validar-datos.js');
  const base = { nombres: 'Ana', apellido_paterno: 'Quispe', apellido_materno: '', tipo_documento: 'dni', documento: '12345678',
    whatsapp: '+51987654321', email: 'persona@correo.pe', fecha_nacimiento: '1990-05-10', para_mi: true, acepto: true };
  assert.equal(validarDatos(base, '2026-12-20').ok, true);
  // Cada campo con ✓ arriba pasa; el mismo campo sin ✓ hace fallar al servidor.
  const { telefonoCompleto } = await import('../../src/data/telefono.js');
  const casos = {
    nombres: ['nombre', ['A', '1234', '', 'x'.repeat(61)], ['Ana', 'María José', "O'Brien"]],
    apellido_paterno: ['nombre', ['Q', '99'], ['Quispe', 'De la Cruz']],
    documento: ['documento', ['1234', '123456789', 'ABCDEFGH'], ['12345678', '00000001']],
    email: ['correo', ['a@b', 'sin-arroba.pe', 'a b@c.pe'], ['persona@correo.pe', 'a.b+c@d.com.pe']],
  };
  for (const [campo, [regla, malos, buenos]] of Object.entries(casos)) {
    for (const v of malos) {
      assert.equal(campoValido(regla, v, 'dni'), false, `${campo}: «${v}» no lleva ✓`);
      assert.equal(validarDatos({ ...base, [campo]: v }, '2026-12-20').ok, false, `${campo}: el servidor rechaza «${v}»`);
    }
    for (const v of buenos) {
      assert.equal(campoValido(regla, v, 'dni'), true, `${campo}: «${v}» lleva ✓`);
      assert.equal(validarDatos({ ...base, [campo]: v }, '2026-12-20').ok, true, `${campo}: el servidor acepta «${v}»`);
    }
  }
  // WhatsApp: se escribe sin código y viaja con él.
  for (const [escrito, pais] of [['987654321', '51'], ['987 654 321', '51'], ['98765432', '51'], ['98765432112345', '51'], ['612345678', '34'], ['+34 612 345 678', ''], ['12', '1'], ['', '51']]) {
    const servidor = validarDatos({ ...base, whatsapp: telefonoCompleto(pais, escrito) }, '2026-12-20').ok;
    // Un ✓ nunca promete de más. Al revés no hace falta: a un celular peruano de 8 dígitos el servidor lo
    // deja pasar por su largo, pero no está completo y por eso no lleva ✓.
    if (campoValido('whatsapp', escrito, pais)) assert.equal(servidor, true, `WhatsApp «${escrito}» con código «${pais}» lleva ✓ y el servidor lo rechaza`);
    if (!servidor) assert.equal(campoValido('whatsapp', escrito, pais), false, `WhatsApp «${escrito}» con código «${pais}»`);
  }
});

// ── El resumen de arriba y el botón ──────────────────────────────────────────
const reserva = { titulo: '2 sesiones al mes · 3 meses', monto_centimos: 108000, etiqueta: 'Miércoles 6 de enero · 10:00 a. m.',
  modalidad: 'presencial', nutricionista: { id: 'x', nombre: 'Nombre' } };

test('resumen: plan y duración, día y hora, nutricionista y precio', () => {
  assert.deepEqual(resumenReserva(reserva), {
    titulo: '2 sesiones al mes · 3 meses', detalle: 'Miércoles 6 de enero · 10:00 a. m. · Presencial · con Nombre', precio: 'S/1.080', sufijo: '',
  });
});

test('resumen: en pago mensual el precio es «al mes»; en pareja, de los dos', () => {
  assert.equal(resumenReserva({ ...reserva, monto_centimos: 36000, forma: 'mensual' }).sufijo, 'al mes');
  assert.equal(resumenReserva({ ...reserva, monto_centimos: 36000, forma_pago: 'mensual' }).sufijo, 'al mes', 'al retomar la reserva el servidor la llama forma_pago');
  assert.equal(resumenReserva({ ...reserva, pareja: true }).sufijo, 'los dos');
  assert.equal(resumenReserva({ ...reserva, forma: 'mensual', pareja: [{ orden: 1 }, { orden: 2 }] }).sufijo, 'al mes, los dos');
});

test('resumen: sin nutricionista asignada dice «el equipo»; nunca un nombre inventado', () => {
  assert.match(resumenReserva({ ...reserva, nutricionista: null, modalidad: 'video' }).detalle, /· Virtual · con el equipo$/);
});

test('botón: «Pagar S/… con Mercado Pago», con el monto que cobra el servidor', () => {
  assert.equal(textoBotonPago(reserva), 'Pagar S/1.080 con Mercado Pago');
  assert.equal(textoBotonPago({ ...reserva, monto_centimos: 36000, forma: 'mensual' }), 'Pagar S/360 al mes con Mercado Pago');
  assert.equal(textoBotonPago({ titulo: 'Una evaluación', monto_centimos: 8000 }), 'Pagar S/80 con Mercado Pago');
});

test('resumen y botón: ningún precio ni nombre escrito en la página o en el controlador', () => {
  const fuentes = leer('src/scripts/reservar.js') + leer('src/data/resumen-reserva.js') + leer('src/scripts/resumen.js');
  assert.ok(!/con (Paola|Nico|Jussara|Paolo|Ana)\b/.test(fuentes));
  assert.ok(!/Pagar S\/\d/.test(fuentes));
});

// ── Los conteos del embudo no se tocan ───────────────────────────────────────
test('conteos: paso 1, calendario, hora tocada y los cuatro del paso 4 siguen disparando', () => {
  const js = leer('src/scripts/reservar.js');
  assert.ok(js.includes("const PASOS_CONTADOS = { p1: 'reservar_p1', p3: 'reservar_p3' };"));
  assert.ok(js.includes('if (PASOS_CONTADOS[paso]) medirPaso(PASOS_CONTADOS[paso]);'), 'se cuenta al entrar a cada paso');
  assert.match(js, /async function apartar\(eleccion\) \{\s*medirPaso\('reservar_hora'\);/, 'la hora se cuenta al tocarla, antes de hablar con el servidor');
  for (const llamada of ["medirPaso4('reservar_p4');", "medirPaso4('reservar_p4', 'click');", "medirPaso4('reservar_p4_escribe');",
    "medirPaso4('reservar_p4_contacto');", "medirPaso4('reservar_p4_enviado');"]) {
    assert.ok(js.includes(llamada), llamada);
  }
  // «Dejó nombre y WhatsApp» lee estos dos campos: tienen que seguir existiendo con ese id.
  const pagina = leer('src/pages/reservar/index.astro');
  for (const id of ['f-nombres', 'f-whatsapp', 'f-pais']) assert.ok(pagina.includes(`id="${id}"`), id);
});

test('botón de pago con Culqi: dice los medios, y sin Yape por encima de S/2000', () => {
  const r = { titulo: 'x', pasarela: 'culqi' };
  assert.equal(textoBotonPago({ ...r, monto_centimos: 200000 }), 'Pagar S/2.000 con tarjeta o Yape');
  assert.equal(textoBotonPago({ ...r, monto_centimos: 36000, forma: 'mensual' }), 'Pagar S/360 al mes con tarjeta');
  assert.equal(textoBotonPago({ ...r, monto_centimos: 200100 }), 'Pagar S/2.001 con tarjeta');
  assert.match(textoBotonPago({ ...r, pasarela: 'mercadopago', monto_centimos: 8000 }), /con Mercado Pago$/);
});
