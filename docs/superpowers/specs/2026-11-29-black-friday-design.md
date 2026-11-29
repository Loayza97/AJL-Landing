# Black Friday en la web (29-nov al 1-dic-2026)

Pedido de Alejandro (29-nov-2026): volver a poner los descuentos del Cyber Wow con tema Black Friday,
cuenta regresiva y fin automático; además, 10 % en el mes a mes.

## Intención
Vender más hasta el cierre de noviembre. **Extendida un día el 29-nov-2026 (Alejandro): cierra el martes 1-dic a las 11:59 p. m.** Debe terminar solo al marcar las 00:00 del 2-dic (hora de Lima; antes, del 1-dic),
sin publicar nada. («31 de noviembre» no existe; se aprobó el 30.)

## Qué se ve
- Portada: franja con contador y «Ver ofertas», estrella «Hasta 26 %», tachado y porcentaje en 1, 3 y 6 meses.
- `/reservar/`, pasos 1 y 2: franja, estrella e insignias.
- Tema: negro y dorado, texto «Black Friday».

## Qué se cobra
- 1 mes: 10 % menos (288, 396, 540), pago único. Lo decide el servidor al apartar la hora; quien apartó
  antes de las 00:00 paga ese monto aunque pague después (retención de hasta 30 min).
- 3 y 6 meses: sin cambios; el porcentaje es el ahorro frente al mes regular (como en el Cyber).
- No cambian: `plans.js` (precio regular), cuotas y penalidad del pago mensual, Plan Parejas,
  sesión única, evaluación, links del panel, banner y botones de WhatsApp.

## Enfoques
1. Adaptar el código del tag `cyber-wow-2026-11-02` sobre `main` de hoy (elegido).
2. Deshacer el commit que retiró el Cyber: choca con los cambios posteriores de portada y reserva.

## Cambio frente al Cyber
La campaña nace apagada (`.bf` oculto) y un script la enciende dentro de la ventana, porque ahora hay un
precio distinto: pasada la hora se debe ver el precio regular (`.bf-no`), no solo ocultar adornos.
