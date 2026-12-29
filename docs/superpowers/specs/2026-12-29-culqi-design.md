# Cobrar también con Culqi

Estado: **aprobado por Joaquín el 29-dic-2026; Alejandro todavía no lo ha visto** · 29-dic-2026 · lo pidió Joaquín.

## Qué se quiere

Lo que hoy se cobra con Mercado Pago también se podrá cobrar con Culqi. Al generar un link en el panel, el equipo elige con cuál de los dos se cobra.

**Por qué:** Culqi ya era el destino de largo plazo (spec `2026-11-09-cambio-cuenta-mercado-pago`) y el 29-dic-2026 su cuenta ya mostraba CulqiOnline y llave pública en producción. Joaquín no dio otro motivo. Se asume que las dos pasarelas conviven; si la idea es reemplazar Mercado Pago, cambian el valor por defecto y la web pública, no el resto.

## Objetivos

- Elegir Mercado Pago o Culqi en «Generar link de reserva», para las tres formas: un solo pago, mensual y mensual sin cita.
- Con Culqi funciona lo mismo que hoy: reserva, confirmación, correos, calendario, Parejas, penalidad, «Cancelar mi plan», rechazos, «Por agendar» y base maestra.
- El equipo ve en el panel con qué pasarela se cobró.

## Lo que no es

- La web pública sigue con Mercado Pago. Solo paga con Culqi quien abre un link de Culqi.
- No se mueve ninguna suscripción de una pasarela a otra.
- No cambian precios, planes ni reglas de penalidad.
- No entran los cobros de CulqiLink, que es otro comercio en la cuenta.
- No registra Yape directo, efectivo ni transferencias por WhatsApp. Es otro pedido.

## Sería un fracaso aunque funcione

- Cobrar dos veces al mismo paciente.
- Que alguien pague y la web no se entere.
- Que cambie o se corte un cobro actual de Mercado Pago.
- Que una llave secreta o un dato de tarjeta pase por el repositorio, los registros o nuestra base.

## Formas de hacerlo

| | A. Culqi maneja la suscripción | B. La web cobra cada mes |
|---|---|---|
| Cómo | Culqi guarda la tarjeta, cobra y avisa | Culqi guarda la tarjeta y la web lanza cada cobro |
| A favor | Igual que hoy con Mercado Pago, menos que mantener | Control de montos y fechas |
| En contra | Sus reglas de reintento y cancelación | Un error nuestro deja sin cobrar o cobra doble |

**Elegida: A** (Joaquín, 29-dic-2026: «es como tenemos ahora las cosas con Mercado Pago»). Se descartó usar CulqiLink a mano porque no confirma la reserva sola.

## Cómo se ve

```
Generar link de reserva
Plan        [Constancia ▾]      Duración [3 meses ▾]
Forma       (•) Un solo pago   ( ) Mensual   ( ) Mensual, ya tiene cita
Cobrar con  (•) Mercado Pago   ( ) Culqi
[Generar link]
```

- Mercado Pago sale elegido siempre. La elección no se recuerda entre links.
- El paciente ve el mismo `/reservar/`. Al pagar, en vez de ir a Mercado Pago se abre la ventana de Culqi dentro de la página.
- El consejo de WhatsApp «entra con tu cuenta de Mercado Pago» no va en los links de Culqi.
- «Reservas» y «Suscripciones» dicen «Culqi» o «Mercado Pago» junto al monto.

## Cómo funciona

**El link.** Los de Mercado Pago quedan iguales. Los de Culqi llevan además un código, `&k=…`, guardado como hash en una tabla nueva. Al apartar la hora, el servidor busca el código y guarda la pasarela en la reserva. Desde ahí el navegador no puede cambiarla. Un código inválido muestra un error y no pasa en silencio a Mercado Pago. Si el paciente borra el código, llega a la web pública, que cobra con Mercado Pago: no es un riesgo. Igual que hoy, estos links se pueden reusar y no vencen. El de «ya tiene cita» sigue siendo de un solo uso y guarda la pasarela en su suscripción.

**Un solo pago.** La tarjeta se escribe en la ventana de Culqi, que entrega un token. La web lo manda a nuestro servidor, que cobra el monto guardado en la reserva, nunca el que diga el navegador. Si el banco pide validación (3DS), se muestra y se termina el cobro. Con el cobro aprobado se confirma la reserva con el mismo código de hoy.

**Mensual.** Con el token, el servidor crea en Culqi el cliente, la tarjeta, un plan propio y la suscripción. La cita se confirma al quedar creada la suscripción, como hoy al autorizar en Mercado Pago. Culqi cobra solo y avisa cada cobro.

**Avisos.** Una dirección nueva recibe los avisos de Culqi. La guía de Culqi no describe una firma para comprobarlos, así que el aviso nunca se cree por sí solo: solo trae un id, y el servidor le pregunta a Culqi qué pasó. La revisión periódica que ya existe cubre avisos perdidos.

**Contra el cobro doble.** Antes de cobrar, el servidor marca la reserva como «cobrando» en un solo paso; un segundo clic no cobra. Si Culqi no responde, no se reintenta a ciegas: primero se busca si el cobro existe. Si no se puede saber, se avisa al equipo.

**Encendido.** `CULQI_ABIERTO` empieza en "0" en producción y "1" en la versión de prueba. Apagado, el panel no ofrece Culqi y sus links no cobran, pero las suscripciones ya vivas se siguen procesando.

## Diferencias con Mercado Pago

| Tema | Con Culqi | Fuente |
|---|---|---|
| Yape | Hasta S/2000 por pago. Por encima no se ofrece Yape | Guía de Culqi |
| Cuotas | Dependen de la tarjeta del paciente | Guía de Culqi |
| Bajar la cuota cuando sale uno de una pareja | La librería oficial no permite cambiar el monto de un plan. Se usa el traspaso, igual que hoy (`MP_CAMBIO_MONTO = "0"`) | Librería oficial |
| Cobros fallidos | Culqi cancela la suscripción al pasar su límite de reintentos. Se trata como el cobro fallido de hoy | Guía de Culqi |
| Cantidad de cobros | El plan admite un número limitado de cobros | Manual de Culqi |

## Probar antes de construir

Con llaves de prueba. Si algo sale distinto, se corrige este documento antes de seguir.

1. Un plan de 3 cobros termina solo, y qué campo lo controla (se espera `interval_count`).
2. Cuándo ocurre el primer cobro: al crear la suscripción o en el proceso diario. Si tarda, el texto al paciente lo dice.
3. Cuántos reintentos hace y qué avisos manda.
4. Cómo responde el 3DS, tanto en pago único como al guardar la tarjeta.
5. Si se puede buscar un cobro por el id de la reserva, para la regla contra el cobro doble. Si no se puede, un cobro sin respuesta queda siempre en revisión del equipo.
6. Si los avisos traen alguna firma. Si la traen, se valida además de consultar a Culqi.

### Resultado con llaves de prueba (29-dic-2026, pago único)

- Cobro aprobado: 201. Pide 3DS: 200 con `action_code: "REVIEW"`. Rechazado: 400 con `object: "error"`, `charge_id`, `decline_code` y `user_message`.
- Los campos reales no son los de la guía: el resultado viene en `outcome.type` (`venta_exitosa`) y la moneda en `currency_code`.
- El cobro aparece en la lista en menos de un segundo, filtrando por correo, monto y fecha, y trae `metadata.reserva_id`. La lista también trae los rechazados.
- Tras una devolución total, `amount_refunded` es igual a `amount` y `net_amount` queda en 0.
- Falta comprobar: el 3DS completo en el navegador y si los avisos traen firma. Los puntos 1, 2 y 3 son de la entrega 2.

### Resultado con llaves de prueba (29-dic-2026, mensual)

- Rutas: `POST /recurrent/plans/create`, `POST /recurrent/subscriptions/create`, `GET` y `DELETE /recurrent/subscriptions/{id}`. Mes = `interval_unit_time: 3`.
- **Primer cobro: segundos después de crear la suscripción.** El siguiente queda a un mes (`next_billing_date`).
- `interval_count: 3` aparece como `total_period: 3` en la lista. Que termine sola a los 3 cobros se comprueba con una suscripción diaria de prueba (`sxn_test_6nYwsltLTbe2rBdT`, creada el 29-dic). Aunque no terminara, la web la cancela tras el último cobro, como hoy.
- Estados vistos: 1 creada sin cobro, 3 al día, 4 cancelada. En cada cobro, `charger_status` 1 es cobrado y 2 rechazado.
- Tarjeta rechazada: la suscripción **se crea igual** (201) y queda viva para reintentar. Por eso la web la cancela en el momento.
- El cobro no trae `metadata`; su descripción es `Subs <short_name del plan>`. El plan lleva ahí el id de nuestra suscripción.
- Un correo repetido no crea otro cliente (400): se busca el que ya existe. La misma tarjeta en el mismo plan da 400.
- Falta comprobar: cuántas veces reintenta un cobro mensual rechazado y qué responde el guardado de una tarjeta que exige 3DS.

**Cambio sobre lo aprobado:** la cita se confirma con el primer cobro **hecho**, no al crear la suscripción. Con Culqi se sabe en segundos, así que nadie queda con cita sin haber pagado.

## Para quien construye

- Cliente nuevo en `server/pagos/culqi.mjs`. Traduce las respuestas de Culqi a la forma que ya leen `confirmarConPago` y `procesar.mjs` (`status`, `transaction_amount`, `external_reference`, neto), para no duplicar la lógica de confirmación.
- Todo uso de `deps.mp` sobre una reserva o suscripción existente pasa a elegir el cliente según su `pasarela`. Son `reservas`, `suscripciones`, `confirmar`, `procesar`, `revision`, `penalidad`, `pareja`, `sin-cobro` y `rechazos`.
- Migración `0040` (al escribir esto se pensó en `0031`, que `main` ya usa), que solo agrega: `reservas.pasarela` y `suscripciones.pasarela` (por defecto `mercadopago`), la marca de cobro en curso, los ids de cliente y tarjeta de Culqi, y la tabla `links_pago` (hash, pasarela, plan, quién y cuándo).
- Los ids de Culqi (`chr_`, `sxn_`, `pln_`) se guardan en las columnas `mp_*` existentes, como ya se hace con `transf-…`. No chocan con los de Mercado Pago.
- Ventana de pago: Checkout Custom. Culqi anuncia que la versión 4 dejará de estar disponible. Su script se carga solo si la reserva es de Culqi.
- Llaves: `CULQI_PUBLIC_KEY` y `CULQI_SECRET_KEY`, cargadas con `wrangler pages secret put`. Prueba usa `test`; producción, `live`.
- El PR #28 ya está en `main` y esta rama parte de ahí. Desde el 22-dic-2026 el paciente elige «un solo pago» o «mensual» en el paso 4: hasta la entrega 2, una reserva de Culqi no ofrece el mensual.
- Queda a criterio de quien construye: nombres internos, textos menores y estilos dentro del diseño actual.

## Entregas

Cada una con su rama, pruebas y pull request. Ninguna se publica sin el OK de Joaquín o Alejandro.

1. **Pago único:** pruebas previas, base, selector del panel, ventana de pago, avisos y devoluciones que cancelan la cita. Incluye el pago único de Parejas.
2. **Mensual:** los dos tipos de link mensual, cobros, «Cancelar mi plan», penalidad y el pago mensual de Parejas con traspaso. La penalidad va aquí y no después, porque nadie debe suscribirse sin poder cancelar.
3. **Panel completo:** «Pagos rechazados» y «Por agendar» con Culqi, incluidas las suscripciones hechas a mano en CulqiOnline.

El selector solo ofrece Culqi en las formas ya publicadas.

## Cómo sabremos que está bien

- Todas las pruebas actuales de Mercado Pago pasan sin cambiar lo que esperan.
- Pruebas nuevas: doble clic, Culqi sin responder, aviso falso, aviso repetido, monto distinto, código inválido, pasarela apagada, hora vencida, tarjeta rechazada y devolución.
- Recorrido completo en la versión de prueba, en celular y computadora.
- Antes de abrirlo a pacientes, un pago real pequeño con su devolución. Para la entrega 2, también una suscripción real cancelada.

## Textos legales

`/privacidad/` ya nombra a Culqi, pero dice que los pagos de la web van por Mercado Pago: se corrige junto con la entrega 1. En las condiciones se revisa toda mención a Mercado Pago que deje de ser cierta. Si Culqi recibe nombre, correo, teléfono o documento, la política debe decirlo.

## Por decidir (Alejandro)

1. ¿Las dos pasarelas conviven, o Culqi va a reemplazar a Mercado Pago?
2. ¿Quién puede elegir Culqi? Propuesta: todo el equipo con acceso al panel.
3. Comisiones de Culqi en su contrato, para saber cuánto queda por venta. No están verificadas aquí y no frenan la construcción.

## Visto al recorrer el mensual contra Culqi (29-dic-2026)

- El nombre y la descripción del plan solo admiten letras, números y espacios, y **no puede haber dos planes con el mismo nombre**. El nombre termina con la suscripción y el intento.
- Crear otra vez el mismo cliente enseguida responde 429 por un rato. Por eso se busca primero por correo.
- Nombres de una letra o con «ª» se rechazan; se limpian antes de mandarlos.
- La tarjeta de prueba con 3DS se guardó y cobró sin pedir código. El 3DS del pago mensual está escrito, pero no se vio en vivo.
