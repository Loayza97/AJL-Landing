// Prueba la API de Culqi con llaves de PRUEBA (no mueve plata) y guarda cómo responde, sin datos personales:
//   node --env-file=.dev.vars scripts/culqi-prueba.mjs [archivo.json]
// Con llaves reales se detiene antes de hacer cualquier pedido.
import { writeFileSync } from 'node:fs';

const { CULQI_PUBLIC_KEY: pk = '', CULQI_SECRET_KEY: sk = '' } = process.env;
if (!pk.startsWith('pk_test_') || !sk.startsWith('sk_test_')) {
  console.error('Solo con llaves de prueba (pk_test_ y sk_test_).');
  process.exit(1);
}
const API = 'https://api.culqi.com/v2';
const SEGURA = 'https://secure.culqi.com/v2';

async function pedir(url, llave, cuerpo) {
  const t = Date.now();
  const r = await fetch(url, { method: cuerpo ? 'POST' : 'GET', signal: AbortSignal.timeout(25000),
    headers: { Authorization: `Bearer ${llave}`, 'Content-Type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) });
  const texto = await r.text();
  let json;
  try { json = JSON.parse(texto); } catch { json = { no_json: texto.slice(0, 200) }; }
  return { status: r.status, ms: Date.now() - t, cuerpo: json };
}

// Nada de correos, teléfonos, IP, huellas ni tokens en lo que se guarda.
const PRIVADO = /^(email|phone|phone_number|ip|device_ip|client|antifraud_details|first_name|last_name|address|card_number|last_four|device_fingerprint)$/;
function limpiar(v) {
  if (Array.isArray(v)) return v.map(limpiar);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !PRIVADO.test(k)).map(([k, x]) => [k, limpiar(x)]));
  return typeof v === 'string' ? v.replace(/\b(tkn|ype)_test_\w+/g, '$1_test_oculto') : v;
}

const tarjeta = async (numero, mes, anio, cvv, email) => pedir(`${SEGURA}/tokens`, pk,
  { card_number: numero, expiration_month: mes, expiration_year: anio, cvv, email });
const cobrar = (origen, email, reservaId, monto) => pedir(`${API}/charges`, sk, { amount: monto, currency_code: 'PEN', capture: true, email,
  source_id: origen, description: 'Prueba de integración', metadata: { reserva_id: reservaId },
  antifraud_details: { first_name: 'Prueba', last_name: 'Integracion', phone_number: '999999999' } });

const corrida = crypto.randomUUID().slice(0, 8);
const correo = `prueba${corrida}@example.com`;
const monto = 10000 + Math.floor(Math.random() * 900);
const desde = Date.now() - 60000;
const sale = {};
const mostrar = (n, r) => { sale[n] = { status: r.status, cuerpo: limpiar(r.cuerpo) }; console.log(`\n== ${n} · ${r.status} · ${r.ms} ms\n${JSON.stringify(sale[n].cuerpo).slice(0, 1500)}`); };

async function caso(nombre, token, email) {
  if (!token.cuerpo?.id) { mostrar(`${nombre}_token`, token); return null; }
  const r = await cobrar(token.cuerpo.id, email, `prueba-${corrida}-${nombre}`, monto);
  mostrar(nombre, r);
  return r.cuerpo;
}

const [ok] = await Promise.all([
  tarjeta('4111111111111111', '09', '2030', '123', correo).then((t) => caso('aprobado', t, correo)),
  tarjeta('4456530000001096', '07', '2030', '111', 'review@culqi.com').then((t) => caso('revision_3ds', t, 'review@culqi.com')),
  tarjeta('4000020000000000', '10', '2030', '354', correo).then((t) => caso('rechazado', t, correo)),
  pedir(`${SEGURA}/tokens/yape`, pk, { number_phone: '900000001', otp: '123456', amount: String(monto) }).then((t) => caso('yape', t, correo)),
]);

if (ok?.id) {
  const q = new URLSearchParams({ email: correo, amount: String(monto), creation_date_from: String(desde), creation_date_to: String(Date.now() + 60000) });
  const t0 = Date.now();
  let lista;
  for (let i = 0; i < 8; i++) {
    lista = await pedir(`${API}/charges?${q}`, sk);
    if (lista.cuerpo?.data?.some((c) => c.id === ok.id)) { console.log(`\nEl cobro apareció en la lista a los ${Date.now() - t0} ms`); break; }
    await new Promise((s) => setTimeout(s, 3000));
  }
  mostrar('lista', lista);
  mostrar('devolucion', await pedir(`${API}/refunds`, sk, { amount: monto, charge_id: ok.id, reason: 'solicitud_comprador' }));
  mostrar('devuelto', await pedir(`${API}/charges/${ok.id}`, sk));
}
if (process.argv[2]) writeFileSync(process.argv[2], `${JSON.stringify(sale, null, 2)}\n`);
