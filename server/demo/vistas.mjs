// ─── Checklist del demo: todas las vistas y correos del funnel, en un solo recorrido (27-dic-2026) ───
// Lo usan la página del checklist (probar.mjs) y el script que recorre cada fila (scripts/demo-recorrer.mjs).
// Códigos: los del wireflow (F1…F79), fijos. Las vistas nuevas van desde F80. Los retirados no se reutilizan.
//
// Cada fila:
//   cod, sub    código del wireflow y, si el mismo código se prueba de otra forma, una variante (la llave es cod+sub)
//   url         dónde abre «Llevarme ahí»; {ana}, {beto}… son los enlaces de las personas de ejemplo
//   prep        cómo deja la base «Llevarme ahí» antes de abrir (POST /api/demo/preparar)
//   guarda      lo que deja en el navegador antes de abrir (sessionStorage / localStorage)
//   antes       pasos que «Llevarme ahí» hace por ti; al terminar, abre la pantalla de la fila
//   pasos       lo que tocas tú. Desde el 27-dic casi no hay: solo la fila F17 deja su último toque
//               (para ver la animación). Los demás pasos pasan a «antes» al cargar el módulo.
//   ve          lo que deberías ver
//   llega       cómo comprueba el script que llegó: { texto } visible, { sel } visible o { url } en la dirección
//   cambio      (28-dic-2026) la fila cambió tras la revisión: qué cambió. El checklist la muestra sin
//               marcar (su «Bien» o «Mal» de antes no cuenta) y el filtro «Solo lo que cambió» la deja a la vista.
// Acciones: ['toca', 'Texto del botón'] · ['elige', 'Texto de la opción'] · ['escribe', '#campo', 'valor', 'nombre']
//           ['marca', '#casilla', 'nombre'] · ['primero', 'selector', 'qué es'] · ['atras', 'del navegador']

const NOMBRE = [['escribe', '#pd-nombre', 'Rosa', 'tu nombre'], ['toca', 'Empezar']];
const CORREO = [['escribe', '#pd-email', '{correo}', 'tu correo'], ['marca', '#pd-consentimiento', 'la casilla obligatoria'], ['toca', 'Continuar']];
const WSP = [['escribe', '#pd-wsp', '{wsp}', 'tu WhatsApp'], ['toca', 'Continuar']];
const RETO = [['elige', 'Como en la calle o salgo seguido'], ['toca', 'Diseñar mi plan']];
const CALC = (anio) => [['elige', 'Mujer'], ['escribe', '#pd-peso', '68', 'peso'], ['escribe', '#pd-talla', '160', 'talla'],
  ['escribe', '#pd-nac-dia', '15', 'día'], ['escribe', '#pd-nac-mes', '4', 'mes'], ['escribe', '#pd-nac-anio', anio, 'año'],
  ['elige', 'Paso casi todo el día sentado'], ['toca', 'Ver mi plan']];

// Cada pregunta: se marca la opción y se toca «Continuar» (no salta sola).
const CONTINUAR = ['toca', 'Continuar'];
const P1_NO = [['elige', 'No, esta es la primera vez'], CONTINUAR];
const P1_SI = [['elige', 'Sí, por mi cuenta'], CONTINUAR];
const P2 = [['elige', 'Bajé, pero volví a subir'], CONTINUAR];
const P3 = (t) => [['elige', t], CONTINUAR];
const P4 = (t) => [['elige', t], CONTINUAR];
const DIA = ['primero', '.sel-grilla button:not(:disabled):not([aria-disabled="true"])', 'el primer día que tiene horas'];
const HORA = ['primero', '.sel-hora', 'la primera hora'];
const LIBRE = (persona) => ({ persona, estado: 'libre' });
const AGENDADA = (persona) => ({ persona, estado: 'agendada' });

export const GRUPOS = {
  plan: '1 · Pedir el plan gratis (persona nueva)',
  volver: '2 · Volver por su plan',
  preguntas: '3 · Las 4 preguntas',
  clase: '4 · Destino 1: la clase',
  web: '5 · Destino 2: los planes de la web',
  calendario: '6 · Destino 3: el calendario',
  despues: '7 · Ya agendó: cambiar y cancelar (también desde sus correos)',
  sinEnlace: '8 · Llega sin su enlace',
  correosPlan: '9 · Correos del plan (simulados)',
  correosLlamada: '10 · Correos de la videollamada (simulados)',
};

export const FILAS = [
  // 1 · Pedir el plan
  { cod: 'F3', nom: 'Portada · nombre', grupo: 'plan', cond: 'Navegador sin datos guardados.', url: '/plan-2-dias/', pasos: [],
    ve: 'Título «Dos días de comida, hechos a tu medida», el campo «Tu nombre» y el botón «Empezar».', llega: { sel: '#pd-nombre' } },
  { cod: 'F4', rehecho: 'Más aire entre el campo del correo y la primera casilla (20 px), en celular y compu.', nom: 'Datos · correo', grupo: 'plan', cond: 'Navegador sin datos guardados.', url: '/plan-2-dias/', antes: NOMBRE, pasos: [],
    ve: 'El campo del correo, la casilla obligatoria y, aparte y SIN marcar: «Opcional: quiero recibir por correo regalos, descuentos y novedades de AJL.» Debajo del recuadro del correo ya no está «Aquí llegan tu plan y 7 días de ejemplos.».',
    cambio: 'Sin el texto bajo el recuadro.',
    llega: { texto: 'Opcional: quiero recibir por correo regalos, descuentos y novedades de AJL.' } },
  { cod: 'F5', nom: 'Datos · WhatsApp', grupo: 'plan', cond: 'Ya escribió su nombre.', url: '/plan-2-dias/', antes: NOMBRE, pasos: CORREO,
    ve: 'El campo del WhatsApp con el código de país.', llega: { sel: '#pd-wsp' } },
  { cod: 'F6', nom: 'Datos · mayor reto', grupo: 'plan', cond: 'Ya dejó nombre y correo.', url: '/plan-2-dias/', antes: [...NOMBRE, ...CORREO], pasos: WSP,
    ve: 'Las 5 opciones del mayor reto y el botón «Diseñar mi plan».', llega: { texto: 'Como en la calle o salgo seguido' } },
  { cod: 'F7', nom: 'Calculadora', grupo: 'plan', cond: 'Ya dejó nombre, correo y WhatsApp.', url: '/plan-2-dias/', antes: [...NOMBRE, ...CORREO, ...WSP], pasos: RETO,
    ve: 'Sexo, peso, talla, fecha de nacimiento, cómo es su día y el botón «Ver mi plan». En el celular, día, mes y año abren el teclado de números del teléfono y saltan solos al siguiente. En la computadora, con el cursor al final del peso, → pasa a la talla (y ← vuelve); dentro del número las flechas mueven el cursor.',
    cambio: 'Teclado numérico nativo en el celular; en la computadora, las flechas pasan entre peso y talla.',
    llega: { sel: '#pd-peso' } },
  { cod: 'F9', nom: 'Plan de 2 días', grupo: 'plan', cond: 'Ya llenó todo menos la calculadora.', url: '/plan-2-dias/', antes: [...NOMBRE, ...CORREO, ...WSP, ...RETO], pasos: CALC('1990'),
    ve: 'Su plan de 2 días: «Día 1 · En casa / Para preparar en casa» y «Día 2 · En la calle / Para cuando comes fuera». Al final ya no está la aclaración «Este ejemplo está hecho para bajar de peso…» (queda en la calculadora y en el correo del plan). Debajo de los días: «Tu plan también está en tu correo» con «Abrir mi correo»; después «Quiero mi plan».',
    cambio: 'Descripciones parejas en los dos días; la aclaración ya no se repite al final.',
    llega: { url: '/mis-2-dias/' } },
  { cod: 'F44', nom: 'Menor de edad · calculadora', grupo: 'plan', cond: 'Ya llenó todo menos la calculadora.', url: '/plan-2-dias/', antes: [...NOMBRE, ...CORREO, ...WSP, ...RETO], pasos: CALC('2012'),
    ve: '«Gracias, Rosa» y que el plan es para mayores de 18. Sin plan y sin correos. (En su calculadora, las flechas entre peso y talla funcionan como en F7.)',
    cambio: 'Las flechas del teclado pasan entre peso y talla.', llega: { texto: 'Este plan es para personas de 18 años o más' } },

  // 2 · Volver por su plan
  { cod: 'F45', nom: 'Portada · ya pidió', grupo: 'volver', cond: 'En este navegador ya pidió su plan antes.', url: '/plan-2-dias/', guarda: { local: { 'ajl-pidio-2dias': '1' } }, pasos: [],
    ve: 'La portada con el enlace «¿Ya pediste tu plan? Te reenviamos el enlace».', llega: { texto: '¿Ya pediste tu plan? Te reenviamos el enlace' } },
  { cod: 'F46', nom: 'Reenvío · pide su correo', grupo: 'volver', cond: 'En este navegador ya pidió su plan antes.', url: '/plan-2-dias/', guarda: { local: { 'ajl-pidio-2dias': '1' } },
    pasos: [['toca', '¿Ya pediste tu plan? Te reenviamos el enlace']], ve: 'Pide el correo con el que pidió su plan y el botón «Reenviarme el enlace».', llega: { sel: '#mis-email' } },
  { cod: 'F47', nom: 'Reenvío · listo', grupo: 'volver', cond: 'Está en la pantalla que pide su correo.', url: '/mis-2-dias/', prep: { solo: 'reenvios' },
    pasos: [['escribe', '#mis-email', 'ana@demo.test', 'tu correo'], ['toca', 'Reenviarme el enlace']],
    ve: '«Si ya pediste tu plan con ese correo, te llegará el enlace en unos minutos. Revisa también la carpeta de spam.»', llega: { texto: 'te llegará el enlace en unos minutos' } },
  { cod: 'F9', sub: 'ana', nom: 'Plan de 2 días · desde su enlace', grupo: 'volver', cond: 'Abre su enlace personal (Ana).', url: '/mis-2-dias/{ana}', pasos: [],
    ve: 'Su plan («Para preparar en casa» y «Para cuando comes fuera», sin la aclaración al final), «Tu plan también está en tu correo» con «Abrir mi correo» y el botón «Quiero mi plan».',
    cambio: 'Mismo cambio que F9: descripciones parejas y sin la aclaración al final.', llega: { texto: 'Tu plan también está en tu correo' } },

  // 3 · Las preguntas
  { cod: 'F10', nom: 'Pregunta 1', grupo: 'preguntas', cond: 'Desde su plan (Beto).', url: '/mis-2-dias/{beto}', pasos: [['toca', 'Quiero mi plan']],
    ve: '«¿Ya has intentado bajar de peso?» con 5 opciones y las 4 bolitas arriba.', llega: { texto: '¿Ya has intentado bajar de peso?' } },
  { cod: 'F12', nom: 'Pregunta 2', grupo: 'preguntas', cond: 'En la pregunta 1.', url: '/quiero-mi-plan/?e={beto}', pasos: [...P1_SI],
    ve: '«¿Cómo te fue?» con 5 opciones.', llega: { texto: '¿Cómo te fue?' } },
  { cod: 'F13', nom: 'Pregunta 3', grupo: 'preguntas', cond: 'En la pregunta 2.', url: '/quiero-mi-plan/?e={beto}', antes: [...P1_SI], pasos: [...P2],
    ve: '«¿Cuándo te gustaría empezar a bajar de peso?» con 4 opciones. Sin enlace de WhatsApp.', llega: { texto: '¿Cuándo te gustaría empezar a bajar de peso?' } },
  { cod: 'F14', nom: 'Pregunta 4 · monto', grupo: 'preguntas', cond: 'En la pregunta 3.', url: '/quiero-mi-plan/?e={beto}', antes: [...P1_SI, ...P2], pasos: [...P3('Este mes')],
    ve: '«¿Cuánto podrías invertir al mes en asesoría y acompañamiento?» con 4 montos. Sin enlace de WhatsApp.', llega: { texto: '¿Cuánto podrías invertir al mes' } },
  { cod: 'F42', nom: 'Pregunta 1 · primera vez', grupo: 'preguntas', cond: 'En la pregunta 1.', url: '/quiero-mi-plan/?e={beto}', pasos: [...P1_NO],
    ve: 'Salta «¿Cómo te fue?» y va directo a la pregunta 3; la bolita 2 queda como «no aplica».', llega: { texto: '¿Cuándo te gustaría empezar a bajar de peso?' } },
  { cod: 'F43', nom: 'Pregunta 3 · primera vez · volver', grupo: 'preguntas', cond: 'Marcó «primera vez» y está en la pregunta 3.', url: '/quiero-mi-plan/?e={beto}', antes: [...P1_NO],
    pasos: [['toca', '← Anterior']], ve: 'Vuelve a la pregunta 1 (no a la 2).', llega: { texto: '¿Ya has intentado bajar de peso?' } },

  // 4 · Clase
  { cod: 'F16', nom: 'Clase · explicación', grupo: 'clase', cond: 'Ana, todavía no anotada en la clase.', url: '/quiero-mi-plan/?e={ana}', prep: { solo: 'clase' },
    antes: [...P1_NO, ...P3('Este mes')], pasos: [...P4('Menos de S/250')],
    ve: 'La explicación de la clase en vivo sin precio, «Anotarme en la lista de espera» (un toque) y, debajo y sin anotarse, «Mira los planes que siguieron algunos de nuestros pacientes»: tres tarjetas con foto, nombre y resultado (Lucía, Frank, Carolina) y «Ver más» para las otras cuatro. Abajo «← Cambiar mis respuestas».',
    cambio: 'Tarjetas de pacientes con foto, nombre y resultado.',
    llega: { texto: 'Una clase en vivo enseñándote paso a paso' } },
  { cod: 'F17', nom: 'Clase · lista de espera', grupo: 'clase', cond: 'En la explicación de la clase.', url: '/quiero-mi-plan/?e={ana}', prep: { solo: 'clase' },
    antes: [...P1_NO, ...P3('Este mes'), ...P4('Menos de S/250')], pasos: [['toca', 'Anotarme en la lista de espera']],
    ve: 'El botón gira mientras guarda (no se mueve nada) y aparece el visto ✓ dibujándose con «ya estás en la lista».', llega: { sel: '[data-clase-listo]' } },
  { cod: 'F83', nom: 'Clase · día de ejemplo gratis', grupo: 'clase', cond: 'En la explicación de la clase.', url: '/quiero-mi-plan/?e={ana}', prep: { solo: 'clase' },
    antes: [...P1_NO, ...P3('Este mes'), ...P4('Menos de S/250')], pasos: [['toca', 'Lucía']],
    ve: 'El día de ejemplo de Lucía, sin pedir datos. Al final, la caja «¿Quieres que nuestro equipo arme un plan personalizado para ti?» con «Nuestros nutricionistas lo diseñan según tu rutina, tus horarios y lo que te gusta comer. Y te acompañamos para que lo cumplas.» y el botón «Quiero mi plan personalizado» (abre WhatsApp).',
    cambio: 'Título nuevo en la caja final de los 7 días.',
    llega: { url: '/dia/lucia/' } },

  // 5 · Web
  { cod: 'F80', nom: 'Puente a los planes', grupo: 'web', cond: 'Beto, en la pregunta 4.', url: '/quiero-mi-plan/?e={beto}', antes: [...P1_NO, ...P3('Este mes')], pasos: [...P4('De S/250 a S/349')],
    ve: '«Podemos ayudarte con uno de nuestros planes», «Míralos con calma. Si necesitas ayuda para elegir, ¡consúltanos por WhatsApp!», el botón «Ver los planes» y «← Cambiar mis respuestas». No salta solo.',
    cambio: 'Título y texto nuevos, más cortos.',
    llega: { texto: 'Podemos ayudarte con uno de nuestros planes' } },
  { cod: 'F80', sub: 'volver', nom: 'Puente · cambiar mis respuestas', grupo: 'web', cond: 'En el puente.', url: '/quiero-mi-plan/?e={beto}', antes: [...P1_NO, ...P3('Este mes'), ...P4('De S/250 a S/349')],
    pasos: [['toca', '← Cambiar mis respuestas']], ve: 'Vuelve a la pregunta 4 con su respuesta marcada.', llega: { texto: '¿Cuánto podrías invertir al mes' } },
  { cod: 'F80', sub: 'solo-viendo-350', nom: 'Puente · solo viendo, camino «planes»', grupo: 'web', cond: 'Eli, en la pregunta 3.', url: '/quiero-mi-plan/?e={eli}', antes: [...P1_NO],
    pasos: [...P3('Solo estoy viendo opciones'), ...P4('De S/350 a S/600')], ve: 'El mismo puente de F80 (no el calendario), con el título nuevo.', cambio: 'Mismo título nuevo que F80.', llega: { texto: 'Podemos ayudarte con uno de nuestros planes' } },
  { cod: 'F80', sub: 'solo-viendo-600', nom: 'Puente · solo viendo, camino «videollamada»', grupo: 'web', cond: 'Eli, en la pregunta 3.', url: '/quiero-mi-plan/?e={eli}', antes: [...P1_NO],
    pasos: [...P3('Solo estoy viendo opciones'), ...P4('Más de S/600')], ve: 'El mismo puente de F80 (no el calendario), con el título nuevo.', cambio: 'Mismo título nuevo que F80.', llega: { texto: 'Podemos ayudarte con uno de nuestros planes' } },
  { cod: 'F80', sub: 'pasada-vieja', nom: 'Puente · pasada vieja guardada con «WhatsApp»', grupo: 'web', cond: 'La pestaña guardó una pasada de antes del 27-dic con el camino «whatsapp».',
    url: '/quiero-mi-plan/?e={beto}', guarda: { session: { ajl_precal: { clave: 'vieja000000000000000000', r: { intento: 'no', urgencia: 'este_mes', presupuesto: '250a349' }, camino: 'whatsapp', nombre: 'Beto', enlace: '{beto}' } } },
    pasos: [], ve: 'Abre el puente sin errores (la pantalla de WhatsApp ya no existe).', llega: { texto: 'Podemos ayudarte con uno de nuestros planes' } },
  { cod: 'F81', nom: 'Planes en la web', grupo: 'web', cond: 'En el puente.', url: '/quiero-mi-plan/?e={beto}', antes: [...P1_NO, ...P3('Este mes'), ...P4('De S/250 a S/349')],
    pasos: [['toca', 'Ver los planes']], ve: 'La página de los planes (/reservar/, la misma que abre «Mira nuestros planes» de la portada): «¿Cómo quieres que te acompañemos?», el video y los planes, con el botón verde de WhatsApp («¿No sabes cuál elegir? Escríbenos»). La dirección no lleva datos de la persona.',
    cambio: 'Lleva a /reservar/, la página de los planes.',
    llega: { url: '/reservar/' } },
  { cod: 'F21', rehecho: 'Horarios y nutricionistas de ejemplo (rotulados «(ejemplo)»): en el demo la agenda de la clínica no está conectada; la publicada sí tiene horas.', nom: 'Reservar · 1 sesión al mes', grupo: 'web', cond: 'En la página de los planes (/reservar/).', url: '/reservar/', pasos: [['elige', '1 sesión al mes'], ['toca', 'Elegir mi primera sesión ›']],
    ve: 'El paso «Elige tu primera sesión» con «1 sesión al mes». Con las fotos del equipo y horarios de ejemplo: en el demo los nombres llevan «(ejemplo)» y la agenda no es la de la clínica (la web publicada usa la real).',
    cambio: 'Ahora parte de /reservar/ (antes de la portada). Las fotos y los horarios ya se ven en el demo, con nutricionistas y horas de ejemplo.',
    llega: { texto: 'Elige tu primera sesión' } },
  { cod: 'F22', rehecho: 'Horarios y nutricionistas de ejemplo (rotulados «(ejemplo)»): en el demo la agenda de la clínica no está conectada; la publicada sí tiene horas.', nom: 'Reservar · 2 sesiones al mes', grupo: 'web', cond: 'En la página de los planes (/reservar/).', url: '/reservar/', pasos: [['elige', '2 sesiones al mes'], ['toca', 'Elegir mi primera sesión ›']],
    ve: 'El paso «Elige tu primera sesión» con «2 sesiones al mes». Con las fotos del equipo y horarios de ejemplo: en el demo los nombres llevan «(ejemplo)» y la agenda no es la de la clínica (la web publicada usa la real).',
    cambio: 'Ahora parte de /reservar/ (antes de la portada). Las fotos y los horarios ya se ven en el demo, con nutricionistas y horas de ejemplo.',
    llega: { texto: 'Elige tu primera sesión' } },
  { cod: 'F23', rehecho: 'Horarios y nutricionistas de ejemplo (rotulados «(ejemplo)»): en el demo la agenda de la clínica no está conectada; la publicada sí tiene horas.', nom: 'Reservar · 4 sesiones al mes', grupo: 'web', cond: 'En la página de los planes (/reservar/).', url: '/reservar/', pasos: [['elige', '4 sesiones al mes'], ['toca', 'Elegir mi primera sesión ›']],
    ve: 'El paso «Elige tu primera sesión» con «4 sesiones al mes». Con las fotos del equipo y horarios de ejemplo: en el demo los nombres llevan «(ejemplo)» y la agenda no es la de la clínica (la web publicada usa la real).',
    cambio: 'Ahora parte de /reservar/ (antes de la portada). Las fotos y los horarios ya se ven en el demo, con nutricionistas y horas de ejemplo.',
    llega: { texto: 'Elige tu primera sesión' } },
  { cod: 'F84', rehecho: 'Horarios y nutricionistas de ejemplo (rotulados «(ejemplo)»): en el demo la agenda de la clínica no está conectada; la publicada sí tiene horas.', nom: 'Reservar · evaluación', grupo: 'web', cond: 'En la página de los planes (/reservar/).', url: '/reservar/', pasos: [['toca', 'Elegir la evaluación']],
    ve: 'El paso «Elige tu primera sesión» con la evaluación. Con las fotos del equipo y horarios de ejemplo: en el demo los nombres llevan «(ejemplo)» y la agenda no es la de la clínica (la web publicada usa la real).',
    cambio: 'Ahora parte de /reservar/ (antes de la portada). Las fotos y los horarios ya se ven en el demo, con nutricionistas y horas de ejemplo.',
    llega: { texto: 'Elige tu primera sesión' } },

  // 6 · Calendario
  { cod: 'F27', nom: 'Calendario · camino «planes»', grupo: 'calendario', cond: 'Caro, sin videollamada, en la pregunta 3.', url: '/quiero-mi-plan/?e={caro}', prep: LIBRE('caro'), antes: [...P1_NO],
    pasos: [...P3('Esta semana'), ...P4('De S/350 a S/600')],
    ve: '«← Volver» arriba, «Agenda tu llamada de diagnóstico», días de las próximas 72 horas (9:30 nunca aparece: es la hora ocupada de ejemplo), SIN el texto «Toca un día para ver sus horas», y debajo del calendario el botón con borde «Prefiero ver los planes y sus precios» (Confirmar sigue siendo el principal).',
    cambio: '«Toca un día para ver sus horas» queda solo para lector de pantalla. Sigue el enlace a los planes.',
    llega: { texto: 'Agenda tu llamada de diagnóstico' } },
  { cod: 'F14', sub: 'atras-del-calendario', nom: 'Pregunta 4 · volver del calendario con «atrás»', grupo: 'calendario', cond: 'Caro llegó al calendario desde las preguntas.',
    url: '/quiero-mi-plan/?e={caro}', prep: LIBRE('caro'), antes: [...P1_NO, ...P3('Esta semana'), ...P4('De S/350 a S/600')], pasos: [['atras', 'del navegador']],
    ve: 'Vuelve a la pregunta 4 con «De S/350 a S/600» marcado, para poder cambiarla (no rebota al calendario).', llega: { texto: '¿Cuánto podrías invertir al mes' } },
  { cod: 'F14', sub: 'volver-del-calendario', nom: 'Pregunta 4 · volver del calendario con «← Volver»', grupo: 'calendario', cond: 'Caro llegó al calendario desde las preguntas.',
    url: '/quiero-mi-plan/?e={caro}', prep: LIBRE('caro'), antes: [...P1_NO, ...P3('Esta semana'), ...P4('De S/350 a S/600')], pasos: [['toca', '← Volver']],
    ve: 'Vuelve a la pregunta 4 con «De S/350 a S/600» marcado.', cambio: '«← Volver» a las preguntas.', llega: { texto: '¿Cuánto podrías invertir al mes' } },
  { cod: 'F36', nom: 'Calendario · camino «videollamada»', grupo: 'calendario', cond: 'Dani, sin videollamada, en la pregunta 3.', url: '/quiero-mi-plan/?e={dani}', prep: LIBRE('dani'), antes: [...P1_NO],
    pasos: [...P3('Esta semana'), ...P4('Más de S/600')], ve: 'El mismo calendario, y debajo el botón con borde «Prefiero ver los planes y sus precios» (Confirmar sigue siendo el principal). Al tocarlo: /reservar/; el toque se cuenta.',
    cambio: 'También muestra el enlace a los planes.', llega: { texto: 'Agenda tu llamada de diagnóstico' } },
  { cod: 'F36', sub: 'volver-y-repetir', nom: 'Calendario · volver y cambiar la pregunta 1', grupo: 'calendario', cond: 'Dani llegó al calendario, volvió con «← Volver» y retrocedió hasta la pregunta 1.',
    url: '/quiero-mi-plan/?e={dani}', prep: LIBRE('dani'), antes: [...P1_NO, ...P3('Esta semana'), ...P4('Más de S/600'), ['toca', '← Volver'], ['toca', '← Anterior'], ['toca', '← Anterior']],
    pasos: [...P1_NO], ve: 'Pasa a la pregunta 3 con «Esta semana» marcado (antes la pantalla quedaba en blanco, solo con el título y las bolitas).',
    cambio: 'Corregida la pantalla en blanco al volver y cambiar la primera respuesta.',
    llega: { texto: '¿Cuándo te gustaría empezar a bajar de peso?' } },
  { cod: 'F81', sub: 'desde-calendario', rehecho: '«Llevarme ahí» tocaba el botón por ti y te dejaba ya en /reservar/: por eso no lo veías. Ahora te deja en el calendario, con el botón a la vista, para que lo toques tú.', nom: 'Planes en la web · desde el calendario', grupo: 'calendario', cond: 'Caro en el calendario.', url: '/videollamada/?e={caro}&desde=planes', prep: LIBRE('caro'),
    pasos: [['toca', 'Prefiero ver los planes y sus precios']], ve: 'Antes de tocar: debajo del calendario, el botón con borde «Prefiero ver los planes y sus precios». Al tocarlo: la página de los planes, /reservar/ (como F81). El toque se cuenta (sin datos personales).',
    cambio: 'Se mantiene el enlace a los planes.', llega: { url: '/reservar/' } },
  { cod: 'F29', nom: 'Calendario · elige día', grupo: 'calendario', cond: 'Caro en el calendario.', url: '/videollamada/?e={caro}&desde=planes', prep: LIBRE('caro'), pasos: [DIA],
    ve: 'Sube la hoja con las horas de ese día (en celular) o se marcan sus horas (en computadora). Entre una videollamada y otra hay media hora libre: con una cita de 10:00 a 10:30, la siguiente hora libre es 11:00.',
    cambio: 'Media hora de descanso entre videollamadas.', llega: { sel: '.sel-hora' } },
  { cod: 'F30', nom: 'Calendario · elige hora', grupo: 'calendario', cond: 'Caro eligió un día.', url: '/videollamada/?e={caro}&desde=planes', prep: LIBRE('caro'), antes: [DIA], pasos: [HORA],
    ve: 'La barra dice el día y la hora elegidos, centrados en su mitad, y «Confirmar mi llamada» se activa.',
    cambio: 'El día y la hora elegidos van centrados.', llega: { sel: '[data-confirmar]:not(:disabled)' } },
  { cod: 'F31', nom: 'Videollamada confirmada', grupo: 'calendario', cond: 'Caro eligió día y hora.', url: '/videollamada/?e={caro}&desde=planes', prep: LIBRE('caro'), antes: [DIA, HORA],
    pasos: [['toca', 'Confirmar mi llamada']],
    ve: 'Primero la fecha, «Agregar a mi calendario», «Cambiar horario» y «Cancelar videollamada»; después «Mientras tanto mira cómo funcionan nuestros asesoramientos» con el video (no se reproduce solo); después la tarjeta «Nuestros planes» con el precio al mes del plan de 6 meses (el mismo que abre la web) y «Ver los planes»; al final los testimonios.',
    cambio: 'Tarjeta de precios propia, con los botones debajo.',
    llega: { sel: '[data-estado="agendada"] [data-video-como]' } },
  { cod: 'F35', nom: 'Calendario · datos ya usados', grupo: 'calendario', cond: 'Otra ficha con el mismo correo de Caro ya tiene una videollamada.', url: '/videollamada/?e={caro}&desde=planes',
    prep: { persona: 'caro', estado: 'datos-usados' }, antes: [DIA, HORA], pasos: [['toca', 'Confirmar mi llamada']],
    ve: 'Avisa que ya tiene una videollamada, con «Enviarme el enlace para cambiarla o cancelarla» y «Prefiero escribir por WhatsApp».', llega: { texto: 'Enviarme el enlace para cambiarla o cancelarla' } },
  { cod: 'F37', nom: 'Calendario · sin horarios', grupo: 'calendario', cond: 'No queda ningún horario libre.', url: '/videollamada/?e={caro}&desde=planes', prep: { persona: 'caro', estado: 'libre', agendaLlena: true }, pasos: [],
    ve: '«Por ahora no quedan horarios» con «Escribir por WhatsApp» y «Ver los planes» (a /reservar/).', llega: { texto: 'Por ahora no quedan horarios' } },
  { cod: 'F81', sub: 'sin-horarios', nom: 'Planes en la web · sin horarios', grupo: 'calendario', cond: 'No queda ningún horario libre.', url: '/videollamada/?e={caro}&desde=planes',
    prep: { persona: 'caro', estado: 'libre', agendaLlena: true }, pasos: [['toca', 'Ver los planes']], ve: 'La página de los planes, /reservar/.', cambio: 'Como F81: ahora va a /reservar/.', llega: { url: '/reservar/' } },

  // 7 · Después de agendar
  { cod: 'F39', nom: 'Videollamada ya agendada', grupo: 'despues', cond: 'Fio ya tiene una videollamada y vuelve a su enlace.', url: '/videollamada/?e={fio}', prep: AGENDADA('fio'), pasos: [],
    ve: 'Su videollamada (fecha, enlace, video, precios y testimonios) con «Cambiar horario» y «Cancelar videollamada».', cambio: 'La misma pantalla de F31: título del video y tarjeta de precios nuevos.', llega: { texto: 'Cambiar horario' } },
  { cod: 'F32', nom: 'Cambiar horario', grupo: 'despues', cond: 'Fio ve su videollamada.', url: '/videollamada/?e={fio}', prep: AGENDADA('fio'), pasos: [['toca', 'Cambiar horario']],
    ve: '«Cambia tu videollamada» con su cita de ahora a la vista («Ahora es el …»), el calendario, «Cambiar mi llamada» y «← Mantener mi horario». Sin la foto ni la parte que presenta la llamada de diagnóstico.',
    cambio: 'Al cambiar: título propio y la cita actual a la vista.', llega: { texto: 'Cambia tu videollamada' } },
  { cod: 'F31', sub: 'cambiada', nom: 'Videollamada cambiada', grupo: 'despues', cond: 'Fio está cambiando el horario.', url: '/videollamada/?e={fio}', prep: AGENDADA('fio'),
    antes: [['toca', 'Cambiar horario']], pasos: [DIA, ['primero', '.sel-hora:not([aria-pressed="true"])', 'otra hora'], ['toca', 'Cambiar mi llamada']],
    ve: 'Su videollamada con la nueva hora.', llega: { texto: 'Cambiar horario' } },
  { cod: 'F33', nom: 'Cancelar · confirmar', grupo: 'despues', cond: 'Fio ve su videollamada.', url: '/videollamada/?e={fio}', prep: AGENDADA('fio'), pasos: [['toca', 'Cancelar videollamada']],
    ve: 'Arriba de todo «¿Cancelar tu videollamada?» con su fecha, «Sí, cancelar» y «No, mantenerla». Nada más en la pantalla (sin video, precios ni testimonios).',
    cambio: 'Antes los precios se metían entre la cita y la pregunta.', llega: { texto: 'Sí, cancelar' } },
  { cod: 'F34', nom: 'Cancelar · listo', grupo: 'despues', cond: 'Fio está por cancelar.', url: '/videollamada/?e={fio}', prep: AGENDADA('fio'), antes: [['toca', 'Cancelar videollamada']], pasos: [['toca', 'Sí, cancelar']],
    ve: '«Cancelaste tu videollamada» con «Elegir otro horario».', llega: { texto: 'Cancelaste tu videollamada' } },
  { cod: 'F32', sub: 'correo', nom: 'Cambiar horario · desde el correo', grupo: 'despues', cond: 'Fio toca «Cambiar horario» en su correo.', url: '/videollamada/?e={fio}&accion=cambiar', prep: AGENDADA('fio'), pasos: [],
    ve: 'Abre directo «Cambia tu videollamada» (como F32), con su cita de ahora a la vista.',
    cambio: 'Al cambiar: título propio y la cita actual a la vista.', llega: { texto: 'Cambia tu videollamada' } },
  { cod: 'F33', sub: 'correo', nom: 'Cancelar · desde el correo', grupo: 'despues', cond: 'Fio toca «Cancelar» en su correo.', url: '/videollamada/?e={fio}&accion=cancelar', prep: AGENDADA('fio'), pasos: [],
    ve: 'Arriba de todo «¿Cancelar tu videollamada?» con su fecha, «Sí, cancelar» y «No, mantenerla»; sin video ni planes debajo. Abrir el enlace NO cancela solo.',
    cambio: 'La pregunta y la fecha van arriba de todo.', llega: { texto: 'Sí, cancelar' } },
  { cod: 'F32', sub: 'directo', nom: 'Cambiar horario · enlace propio (agendó antes sin plan)', grupo: 'despues', cond: 'Gabo agendó por el camino directo y toca «Cambiar horario» en su correo.',
    url: '/videollamada/?e={gabo}&accion=cambiar', prep: AGENDADA('gabo'), pasos: [], ve: 'Abre «Cambia tu videollamada» (no lo manda a la portada).', cambio: 'Como F32.', llega: { texto: 'Cambia tu videollamada' } },
  { cod: 'F34', sub: 'directo', nom: 'Cancelar · enlace propio', grupo: 'despues', cond: 'Gabo toca «Cancelar» en su correo.', url: '/videollamada/?e={gabo}&accion=cancelar', prep: AGENDADA('gabo'),
    pasos: [['toca', 'Sí, cancelar']], ve: '«Cancelaste tu videollamada».', llega: { texto: 'Cancelaste tu videollamada' } },

  // 8 · Sin su enlace
  { cod: 'F82', nom: 'Aviso · sin su enlace', grupo: 'sinEnlace', cond: 'Abre «Quiero mi plan» sin su enlace.', url: '/quiero-mi-plan/', pasos: [],
    ve: 'Lo lleva a la portada del plan gratis con «Para ver tus opciones, primero pide tu plan gratis. Con él te mostramos qué te conviene.» Cómo se llega en la vida real: alguien escribe a mano ajlnutricion.com/quiero-mi-plan/, o copia el enlace de «Quiero mi plan» sin la parte final (la que lo identifica).',
    cambio: 'Sin cambio de pantalla: se explica cómo se llega.', llega: { texto: 'Para ver tus opciones, primero pide tu plan gratis' } },
  { cod: 'F82', sub: 'videollamada', nom: 'Aviso · videollamada sin enlace', grupo: 'sinEnlace', cond: 'Abre /videollamada/ sin enlace (p. ej. desde un anuncio viejo).', url: '/videollamada/', pasos: [],
    ve: 'La misma portada con el aviso. Cómo se llega: un anuncio o publicación vieja que enlazaba /videollamada/ suelto, o alguien que escribe la dirección a mano.',
    cambio: 'Sin cambio de pantalla: se explica cómo se llega.', llega: { texto: 'Para ver tus opciones, primero pide tu plan gratis' } },
  { cod: 'F82', sub: 'enlace-malo', nom: 'Aviso · enlace que no existe', grupo: 'sinEnlace', cond: 'Abre /videollamada/ con un enlace inventado.', url: '/videollamada/?e=noexiste00000000000', pasos: [],
    ve: 'La misma portada con el aviso. Cómo se llega: un enlace copiado a medias (le falta o le sobra una letra) o el de una ficha que ya no existe.',
    cambio: 'Sin cambio de pantalla: se explica cómo se llega.', llega: { texto: 'Para ver tus opciones, primero pide tu plan gratis' } },

  // 9 · Correos del plan
  { cod: 'F59', nom: 'Correo · te falta un paso', grupo: 'correosPlan', cond: 'Hugo dejó su correo y no terminó la calculadora en 2 horas.', url: '/api/demo/correos?ver=falta-un-paso', prep: { correo: 'falta-un-paso' }, pasos: [],
    ve: '«Hugo, te falta un paso para tu plan» y el botón «Terminar mi plan».', llega: { texto: 'te falta un paso' } },
  { cod: 'F61', nom: 'Correo · tu plan', grupo: 'correosPlan', cond: 'Ana terminó la calculadora.', url: '/api/demo/correos?ver=serie-0', prep: { correo: 'serie-0' }, pasos: [],
    ve: '«Ana, tu plan ya está listo» y el botón «Ver mi plan».', llega: { texto: 'tu plan ya está listo' } },
  { cod: 'F57', nom: 'Correo · tu enlace', grupo: 'correosPlan', cond: 'Ana pidió que le reenviemos el enlace.', url: '/api/demo/correos?ver=reenvio', prep: { correo: 'reenvio' }, pasos: [],
    ve: '«Tu enlace a tu plan» y el botón «Ver mi plan»: ese botón ES el enlace (no hay otra dirección escrita en el correo).', cambio: 'Aclarado: el enlace es el botón «Ver mi plan».', llega: { texto: 'Tu enlace a tu plan' } },
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({
    cod: `F${63 + n}`, nom: `Correo · día ${n}`, grupo: 'correosPlan', cond: `Día ${n} de la serie de Ana.`, url: `/api/demo/correos?ver=serie-${n}`, prep: { correo: `serie-${n}` }, pasos: [],
    ve: `El correo del día${[3, 5, 7].includes(n) ? ', sin la «P. D. 2» de la clase (preparada pero apagada)' : ' con su testimonio'}. Ya no dice «Te cuento por qué te lo mando.»${n < 7 ? ' y el cierre es una frase completa: «Mañana te cuento el caso de…».' : '.'}`,
    cambio: 'Quitar «Te cuento por qué te lo mando.» y cerrar con «Mañana te cuento el caso de una pareja que…».',
    llega: { sel: '#demo-correo' },
  })),

  // 10 · Correos de la videollamada
  { cod: 'F73', nom: 'Correo · confirmación', grupo: 'correosLlamada', cond: 'Fio agendó.', url: '/api/demo/correos?ver=confirmacion', prep: { correo: 'confirmacion' }, pasos: [],
    ve: '«Tu videollamada: …» con «Unirme a la videollamada», «Cambiar horario» y «Cancelar», y debajo de los datos de la cita un enlace discreto a los planes y sus precios (/reservar/).',
    cambio: 'Enlace discreto a los planes, debajo de la cita.', llega: { texto: 'Tu videollamada' } },
  { cod: 'F74', nom: 'Correo · aviso interno', grupo: 'correosLlamada', cond: 'Fio agendó. Llega a un solo correo, el que se configure en el secreto AVISO_VIDEOLLAMADA_PARA (si trae dos, no sale).',
    cambio: 'Llega a un solo correo.', url: '/api/demo/correos?ver=equipo', prep: { correo: 'equipo' }, pasos: [],
    ve: '«Videollamada agendada: Fio Demo, …» con su WhatsApp y «Abrir el Panel de leads». Sin peso ni talla.', llega: { texto: 'Videollamada agendada' } },
  { cod: 'F76', nom: 'Correo · recordatorio', grupo: 'correosLlamada', cond: 'Faltan 2 horas para la videollamada de Fio.', url: '/api/demo/correos?ver=recordatorio', prep: { correo: 'recordatorio' }, pasos: [],
    ve: '«Hoy conversamos: …».', llega: { texto: 'Hoy conversamos' } },
  { cod: 'F78', nom: 'Correo · cambio de horario', grupo: 'correosLlamada', cond: 'Fio cambió el horario.', url: '/api/demo/correos?ver=cambio', prep: { correo: 'cambio' }, pasos: [],
    ve: '«Cambiamos tu videollamada: …», con aire entre el borde de arriba y el encabezado.', cambio: 'Más aire arriba en la franja del título.', llega: { texto: 'Cambiamos tu videollamada' } },
  { cod: 'F79', nom: 'Correo · cancelación', grupo: 'correosLlamada', cond: 'Fio canceló.', url: '/api/demo/correos?ver=cancelacion', prep: { correo: 'cancelacion' }, pasos: [],
    ve: '«Cancelaste tu videollamada», con aire entre el borde de arriba y el encabezado.', cambio: 'Más aire arriba en la franja del título.', llega: { texto: 'Cancelaste tu videollamada' } },
];

// Lo que no es una pantalla (entradas, decisiones y tareas automáticas) y lo retirado: se lista, no se prueba con clics.
export const APARTE = [
  ['F1', 'Llega desde Instagram', 'Entrada: la prueban F3 a F9.'],
  ['F2', '¿Ya pidió su plan?', 'Decisión: la prueban F3 (no) y F45 (sí).'],
  ['F8', '¿Es mayor de 18? · calculadora', 'Decisión: la prueban F9 (sí) y F44 (no). Los datos de menores ya no se borran solos: solo a pedido (27-dic).'],
  ['F11', '¿Es la primera vez?', 'Decisión: la prueban F12 (sí) y F42 (no).'],
  ['F15', 'Pregunta 4', 'Decisión: la prueban F16, F80, F27 y F36.'],
  ['F24', '¿Solo está viendo?', 'Decisión: la prueban las dos filas «Puente · solo viendo» (F80).'],
  ['F25', '¿Ya tiene videollamada?', 'Decisión: la prueba F39.'],
  ['F26', '¿Hay horarios libres?', 'Decisión: la prueban F27 (sí) y F37 (no).'],
  ['F56', 'Auto · reenvío del enlace', 'Automático: lo prueba F57.'],
  ['F58', 'Auto · te falta un paso', 'Automático: lo prueba F59.'],
  ['F60', 'Auto · borrado de datos', 'Bloqueado (27-dic): no borra nada; el borrado es solo a pedido.'],
  ['F62', 'Auto · correo del plan', 'Automático: lo prueba F61.'],
  ['F63', 'Auto · serie de 7 días', 'Automático: lo prueban F64 a F70. En la bandeja, «Mandar el siguiente correo de la serie» adelanta un día.'],
  ['F71', 'Auto · cita en el calendario', 'En el demo, calendario simulado en la base local.'],
  ['F72', 'Auto · confirmación', 'Automático: lo prueba F73.'],
  ['F75', 'Auto · recordatorio', 'Automático: lo prueba F76.'],
  ['F77', 'Auto · cambio o cancelación', 'Automático: lo prueban F78 y F79.'],
];
export const RETIRADOS = [
  ['F18', 'Video y planes', 'Retirado el 27-dic: lo reemplaza el puente F80.'],
  ['F19', 'Video · portada de la web', 'Retirado el 27-dic: el recorrido ya no enlaza el video de la portada; el video «cómo trabajamos» va en F31.'],
  ['F20', 'Reservar · Una sola sesión', 'Retirado: la web dejó de ofrecerla el 21-dic; en su lugar, la evaluación (F84).'],
  ['F28', 'Reservar · desde el calendario', 'Retirado el 27-dic: sin horarios lleva a los planes de la web (F81).'],
  ['F38', 'Calendario · igual quiere conversar', 'Retirado el 27-dic: «solo viendo» va al puente (F80).'],
  ['F40', 'Planes · solo está viendo', 'Retirado el 27-dic: lo reemplaza el puente (F80).'],
  ['F41', 'WhatsApp · te esperamos', 'Retirado el 27-dic: WhatsApp salió de las preguntas 3 y 4.'],
  ['F48', 'Llega sin su enlace', 'Retirado el 27-dic: sin enlace va a la portada con aviso (F82).'],
  ['F49', 'Sin plan · pregunta 1', 'Retirado el 27-dic (F82).'],
  ['F50', 'Sin plan · clase', 'Retirado el 27-dic (F82).'],
  ['F51', 'Sin plan · conversemos antes', 'Retirado el 27-dic (F82).'],
  ['F52', 'Videollamada · presentación', 'Retirado el 27-dic (F82).'],
  ['F53', 'Videollamada · formulario', 'Retirado el 27-dic (F82). Quien ya agendó así conserva su enlace: F32 y F34 «enlace propio».'],
  ['F54', '¿Es mayor de 18? · formulario', 'Retirado el 27-dic (F82).'],
  ['F55', 'Menor de edad · videollamada', 'Retirado el 27-dic (F82).'],
];

export const llave = (f) => (f.sub ? `${f.cod}-${f.sub}` : f.cod);

// Desde el 27-dic «Llevarme ahí» abre la pantalla que dice cada fila (antes abría una pantalla antes).
// Solo F17 deja su último toque, para que la persona vea la animación del visto.
// F81-desde-calendario (28-dic-2026): lo que se revisa es el botón, que está en el calendario; si «Llevarme ahí» lo tocaba, no se veía.
const DEJA_ULTIMO_TOQUE = new Set(['F17', 'F81-desde-calendario']);
for (const f of FILAS) {
  if (!f.pasos || !f.pasos.length) continue;
  const quedan = DEJA_ULTIMO_TOQUE.has(llave(f)) ? f.pasos.slice(-1) : [];
  f.antes = [...(f.antes || []), ...f.pasos.slice(0, f.pasos.length - quedan.length)];
  f.pasos = quedan;
}
