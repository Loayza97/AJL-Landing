# Plan Parejas pagable en la web, de punta a punta

Fecha: 2026-12-02. Pedido por Alejandro. Estado: aprobado por Alejandro el 03-dic-2026; plan en `docs/superpowers/plans/2026-12-03-parejas-compra-web.md`. Nada construido.

## Qué se quiere y por qué

Hoy el flujo del Plan Parejas en `/reservar/?plan=parejas` termina en un link a WhatsApp. Se quiere que una persona pueda elegir el plan, reservar la primera cita, pagar por los dos y dejar todo registrado sin pasar por el chat.

## Metas, no metas y anti-metas

**Metas:** compra completa en la web con las mismas formas de pago que los planes individuales; dos pacientes totalmente separados por dentro; citas de la pareja siempre seguidas y con la misma nutricionista; cancelación de uno solo sin afectar al otro.

**No metas:** renovaciones, grupos de 3 o más, cambios de precio.

**Fracaso aunque funcione:** que queden media pareja reservada o cobrada; que a uno se le penalice por la salida del otro; que las citas de la pareja queden separadas; que se rompa la compra individual.

## Producto y precios

Fuente de precios: `planParejas` en `src/data/plans.js`. El servidor cotiza; nunca confía en un monto del navegador.

| Opción | Sesiones por persona | Pago completo (pareja) | Mensual (pareja) | Por persona al mes |
|---|---|---|---|---|
| Pareja Acompañamiento, 3 meses | 5 | S/1.650 | S/550 × 3 | S/275 |
| Pareja Constancia, 3 meses (recomendado) | 7 | S/1.950 | S/650 × 3 | S/325 |
| Mes suelto | 3 | S/840 | no hay (pago único) | S/420 |

### Sesiones por persona

| Plan | Mes 1 | Mes 2 | Mes 3 |
|---|---|---|---|
| 7 sesiones | 60 min + control 30 + evaluación 30 | 60 + control 30 | 60 + control 30 |
| 5 sesiones | 60 min + control 30 + evaluación 30 | 60 | 60 |
| Mes suelto | 60 min + control 30 + evaluación 30 | | |

El control de 30 min es virtual, como en los planes individuales. El link de pareja ofrece los mismos tipos que los links individuales de hoy (c30v o c30p); el equipo elige, como hoy. Reemplaza lo decidido el 22-nov («sesiones de 1 h para los dos juntos»).

## Reglas de agenda

- Cada persona tiene su propia cita. Van una tras otra, el mismo día, con la misma nutricionista y la misma modalidad.
- Sesiones de 60 min: bloque de 2 h. Controles y evaluación de 30 min: bloque de 1 h.
- El bloque **empieza siempre en hora en punto** (5:00, 6:00; nunca 5:30). La segunda persona de un bloque de 1 h sí empieza a y media. Se ofrece toda hora en punto en que el bloque entero cabe, aunque el turno de la nutricionista empiece a y media (hoy el motor cuenta desde el inicio del turno).
- El bloque se aparta y se confirma entero o no se aparta. Cuenta completo en los topes del día. Para el límite antiabuso de horas apartadas cuenta como una sola.

## Compra

1. En el paso de parejas de `/reservar/`: elegir opción y forma de pago. El WhatsApp queda como vía secundaria para dudas.
2. Elegir hora: bloques de 2 h.
3. Datos de **Paciente 1** y **Paciente 2**: nombres, apellidos, tipo y número de documento, fecha de nacimiento, WhatsApp y correo. Todos obligatorios (apellido materno, como hoy, si tiene). Documentos y WhatsApp distintos entre sí. Paga el Paciente 1, salvo que se indique que paga otra persona, y entonces se piden sus datos como hoy.
4. Un solo pago (completo o mes suelto) o una sola autorización de cobro mensual.

Una penalidad pendiente en el documento de cualquiera de los dos o de quien paga bloquea la compra, como hoy.

## Después de pagar

- Quedan dos pacientes y dos citas, enlazados a una misma compra. El dinero (bruto y neto) se registra mitad y mitad.
- Cada paciente recibe la confirmación e invitación de su cita. Quien paga recibe además el comprobante de la compra y el link de cancelación. El equipo recibe un aviso con los dos.
- En el panel y en la fila para la Base Maestra: una fila por persona, con el nombre interno «Pareja Acompañamiento» o «Pareja Constancia».
- «Pagó pero la hora se ocupó»: se vuelve a elegir el bloque entero.

## Citas siguientes

- En «Por agendar», cada paciente muestra sus citas pendientes por separado.
- El equipo genera un **link de pareja** (bloque 60+60, o 30+30). Lo abre cualquiera de los dos, elige una hora en punto y se crean las dos citas seguidas, cada una con sus avisos.
- El link ya sabe quiénes son los dos.
- Si uno se retira, el otro pasa a los links individuales.
- Mover o cancelar una sola cita desde el panel sigue como hoy, a criterio del equipo.

## Cancelación y penalidad (cobro mensual)

- Quien paga cancela desde su link: a uno o a los dos. Ve la penalidad antes de confirmar y puede pagarla como en los planes individuales.
- Si sale uno, el otro sigue con su plan y su cuota; el cobro mensual baja a la mitad.
- Penalidad por persona que sale, con referencia en el mes suelto de pareja (S/420):

| Plan | Cuota por persona | Sale tras 1 cobro | Sale tras 2 cobros | Desde el 3.er cobro |
|---|---|---|---|---|
| 5 sesiones | S/275 | S/145 | S/290 | 0 |
| 7 sesiones | S/325 | S/95 | S/190 | 0 |

- Salen los dos: el doble.
- La penalidad la asume siempre quien paga, salga quien salga. La deuda queda en su documento y le bloquea compras nuevas, como hoy.
- Pago completo y mes suelto: igual que en los planes individuales.

### Si quien se retira es quien paga

La pantalla de cancelación ofrece, además, «me retiro y la otra persona paga lo suyo»:

1. Quien paga abona su propia penalidad (o queda debiéndola).
2. El equipo recibe un aviso y manda a la persona que sigue una membresía nueva: su cuota, los cobros que faltan, sin penalidad por el cambio y con la misma referencia de S/420.
3. Cuando la autoriza, se cancela la original, antes del siguiente cargo.
4. Si no la autoriza antes del siguiente cargo, la original se cancela igual y cuenta como salida de los dos: quien paga asume también la segunda penalidad. La pantalla lo advierte antes de confirmar.

La otra opción sigue disponible: retirarse y seguir pagando lo de la otra persona con el cobro reducido. En esta versión la membresía nueva la arma el equipo a mano; es el mismo respaldo previsto si falla la prueba de Mercado Pago.

## Textos de la web

| Hoy | Queda |
|---|---|
| «La primera sesión es una para cada uno; las demás, juntos.» | «Cada uno tiene su sesión, una después de la otra.» |
| «Sesiones de 1 hora en Lince o virtuales» | «Sesiones 1 a 1 en Lince o virtuales, y controles virtuales» |
| «Un chat con nuestro equipo de nutricionistas» | «Cada uno con su chat con nuestro equipo» |

Las condiciones de la web suman las reglas de parejas (cancelación por persona, quién paga, tratamiento de los datos del segundo paciente) y sube la versión que se acepta.

## Enfoques considerados

**Cobro mensual**
- **A. Una suscripción de Mercado Pago por la pareja; al salir uno se baja el monto (elegido).** Una sola autorización. Hay que construir el cambio de monto, y no está comprobado que Mercado Pago lo permita en suscripciones creadas desde un plan.
- B. Dos suscripciones. Independientes de origen, pero quien paga autoriza dos veces y puede quedar media pareja pagada.

**Citas siguientes**
- **1. Link de pareja (elegido).** La regla del bloque se cumple sola.
- 2. El equipo agenda las dos a mano. Casi nada que construir, pero coordinación por chat en cada sesión.

## Prueba de Mercado Pago, antes de publicar

Con la suscripción interna de prueba (S/5): autorizar, bajar el monto con `PUT /preapproval/{id}` y ver que el siguiente cobro llegue con el monto nuevo y sin pedir otra autorización. Alejandro prefirió hacerla justo antes de publicar y aceptó rehacer la cancelación si falla.

**Si falla (respaldo aceptado):** cancelar a uno desde la web avisa al equipo, que le manda a la persona que queda una membresía nueva (su cuota, los cobros que faltan, sin penalidad). Ella o quien paga la autoriza, y recién entonces se cancela la original, antes del siguiente cargo. Si no autoriza, ese cobro se pierde.

## Antes de abrir la venta

Las automatizaciones de pacientes (saludos, siguiente cita, recordatorios) están en `~/ailab`, fuera de este repo. Los cambios de parejas estaban sin desplegar al 30-nov y el robot de siguiente cita no sabe agendar bloques de pareja. No se construyen aquí, pero hay que revisarlas antes de vender el primer plan.

## Decisiones de quien diseña (revisables)

- Si la persona que sigue no autoriza su membresía a tiempo, cuenta como salida de los dos.
- La web solo construye la cancelación. Cambiar de plan, congelar o mover con poco aviso sigue las reglas individuales, aplicadas a cada persona por separado y resueltas por el equipo; la referencia mes a mes es S/420. Quien pide mover tarde asume lo suyo; al otro no se le cobra.
- El consentimiento del Paciente 2 es una declaración de quien compra («tengo su autorización»), junto a la aceptación de condiciones. Los avisos de novedades solo van a quien los marca para sí.
- «Por agendar» sigue mostrando solo suscripciones. El link de pareja se puede generar desde la compra en el panel, sea cual sea la forma de pago.
- En esta versión el link de pareja sirve solo para parejas que compraron en la web.
- Nombre interno del mes suelto: «Pareja 1 mes». El equipo tiene que agregar los tres nombres a la lista de productos de la Base Maestra.
- La evaluación de cierre y los controles admiten las mismas modalidades que sus links individuales de hoy.
- El cobro fallido o la cancelación desde la cuenta de Mercado Pago afectan a los dos, con la penalidad de cada uno.
- La oferta de Black Friday no aplica a parejas.
- La venta mensual respeta el mismo interruptor que las suscripciones individuales (`SUSCRIPCIONES_ABIERTAS`).

## Queda para quien construye

Modelo de datos en D1 (migración desde `0024`), cómo se enlazan las dos reservas y la suscripción con sus dos personas, diseño de las pantallas dentro del estilo actual, y reparto en tareas. Pruebas: `npm test`, `npm run build`, `npm run smoke`. Nada va a `main` sin el visto bueno de Alejandro o Joaquín. El repositorio es público: ningún secreto ni dato de pacientes.
