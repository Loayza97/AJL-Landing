# Culqi mensual (entrega 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** que los dos links mensuales, «Cancelar mi plan», la penalidad y el Plan Parejas mensual funcionen con Culqi.

**Architecture:** Culqi maneja la suscripción. `server/pagos/culqi-mensual.mjs` habla con su API y además se presenta con la forma del cliente de Mercado Pago (`comoMp`), para que `procesarCobro`, las bajas y el traspaso sigan siendo un solo código. `server/suscripciones/culqi.mjs` suscribe, espera el primer cobro y sincroniza.

**Spec:** `docs/superpowers/specs/2026-12-29-culqi-design.md`

## Global Constraints

- Mercado Pago no cambia: sus pruebas pasan sin cambiar lo que esperan.
- Nunca dos suscripciones vivas para la misma compra. Si no se sabe si se cobró, no se deja pagar de nuevo.
- Una tarjeta rechazada deja la suscripción cancelada en Culqi antes de permitir otro intento.
- Migración nueva `0041` (la 0040 ya corrió en la base de prueba): solo `suscripciones.pasarela`.
- Con Culqi apagado, lo que ya está vivo se sigue procesando y cancelando.

## Review Focus

- Culqi sin responder al crear la suscripción: se busca por su plan; nunca se crea otra.
- Tarjeta rechazada y Culqi no deja cancelar: queda en revisión y se avisa, porque podría cobrar después.
- El aviso llega mientras la web todavía espera el cobro: una sola cita y un solo recibo.
- Un cobro mensual que falla hasta que Culqi cancela: es cobro fallido, no una baja del paciente.
- Penalidad con doble toque: un solo cobro.

## Tasks

1. **Cliente** (`server/pagos/culqi-mensual.mjs`): `guardarTarjeta`, `crearPlan`, `crear`, `leer`, `porPlan`, `cancelar`, `comoMp`. Pruebas con las respuestas reales.
2. **Base y motor** (`0041`, `server/pagos/pasarela.mjs` con `conPasarela(deps, s)`, `server/suscripciones/culqi.mjs` con `suscribirConCulqi` y `sincronizarCulqi`).
3. **Reserva mensual**: `/pagar` y `/cobrar-culqi` con `forma_pago = 'mensual'`, también en pareja; aviso de Culqi y revisión periódica.
4. **Link sin cita**: `/api/suscripciones/link` y `/api/suscripciones/cobrar-culqi`; el panel elige la pasarela. La marca de cobro es `link_usado_en`.
5. **Cancelar y penalidad**: baja, traspaso y penalidad con Culqi.
6. **Páginas**: panel, `/reservar/`, `/suscribirse/`, `/suscripcion/cancelar/`.
7. **Textos**: correos que nombran la pasarela, privacidad y condiciones, `CHANGELOG.md`, `DESARROLLO.md`.
8. **Recorrido** en la copia local con la API de prueba. Publicar solo con permiso.
