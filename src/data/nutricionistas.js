// ─── Equipo y horarios de atención (handoff v2 de Alejandro, 1-oct-2026) ────
// Datos del equipo para la web. Horas en formato 24 h, hora de Lima; `hasta`
// es la hora en que termina la última cita. Las presenciales además se recortan
// al horario del consultorio. Desde la migración 0023 la web ya no lee `ventanas` ni
// `aperturas`: la disponibilidad vive en D1 (pestaña «Disponibilidad»). Quedan aquí
// hasta la puesta en marcha, para las pruebas (server/reservas/config-prueba.mjs).
//
// `modalidad: null`: Alejandro no la indicó todavía. Se ofrece presencial y por
// video (el consultorio único sigue mandando para las presenciales).
//
// `modalidad: 'presencial'` también se ofrece por video (Alejandro, 2026-10-15).
// `modalidad: 'video'` es solo virtual.
//
// `apodos`: cómo nombra el equipo a cada una en el calendario. Un evento de día
// completo que contenga cualquiera de estas palabras la saca ese día.
//
// `cadaDosSemanas`: una fecha en la que esa ventana SÍ aplica; aplica también
// cada 14 días antes y después. Una semana viene un día y la siguiente el otro.
// Nico alterna miércoles y sábado: viene el miércoles 28-oct-2026 y el sábado
// 7-nov-2026 (Romi, 2026-10-15). Paolo alterna martes y sábado: viene el
// sábado 17-oct-2026 y el martes 20-oct-2026 (Romi, 2026-10-15).
//
// `color`: el punto de cada una en la pestaña «Disponibilidad» del panel (solo el
// punto, nunca el nombre: el naranja y el verde no dan contraste).
//
// `tema` y `perfil`: lo que ve el paciente al tocar su foto en /reservar/
// (textos aprobados por Romi, 2026-10-29).
//
// `aperturas`: horas sueltas fuera de su horario, solo en esa fecha (AAAA-MM-DD),
// presencial o por video. El consultorio abre para ella aunque sea antes de su
// hora de apertura. Las demás reglas siguen: almuerzo, ausencias, cruces y topes.
// Cuando pasa la fecha ya no hacen nada y se pueden borrar.

export const nutricionistas = [
  {
    id: 'nico',
    color: '#2F6FB0',
    nombre: 'Nico',
    apodos: ['nico'],
    foto: '/equipo/nico.jpg',
    tema: 'Bariátrica · GLP-1 · TCA',
    perfil: 'Tiene experiencia con pacientes bariátricos, en tratamiento con Ozempic o Mounjaro, y con trastornos de la conducta alimentaria. Te explica todo con números sencillos y se enfoca en lo que más influye en tu avance. Ideal si te gusta entender el porqué de cada cambio.',
    ventanas: [
      { dia: 'lunes', modalidad: null, desde: 11, hasta: 20 },
      { dia: 'martes', modalidad: null, desde: 11, hasta: 20 },
      { dia: 'miercoles', modalidad: null, desde: 11, hasta: 20, cadaDosSemanas: '2026-10-28' },
      { dia: 'jueves', modalidad: null, desde: 11, hasta: 20 },
      { dia: 'viernes', modalidad: 'video', desde: 11, hasta: 20 },
      { dia: 'sabado', modalidad: null, desde: 9, hasta: 18, cadaDosSemanas: '2026-11-07' },
    ],
  },
  {
    id: 'paola',
    color: '#B0487A',
    nombre: 'Paola',
    apodos: ['paola'],
    foto: '/equipo/paola.jpg',
    tema: 'Ansiedad · Depresión · TCA',
    perfil: 'Tiene experiencia con personas en tratamiento por ansiedad o depresión y con trastornos de la conducta alimentaria. Es muy paciente y te explica cada cambio con ejemplos de tu día a día. Ideal si la comida te genera estrés y prefieres avanzar a tu ritmo.',
    ventanas: [
      { dia: 'lunes', modalidad: 'video', desde: 14, hasta: 20 },
      { dia: 'miercoles', modalidad: null, desde: 14, hasta: 19 }, // a las 7 p. m. da la clase (Romi, 2026-10-15)
      { dia: 'viernes', modalidad: 'presencial', desde: 14, hasta: 20 },
      { dia: 'sabado', modalidad: null, desde: 10, hasta: 19 },
    ],
  },
  {
    id: 'jussara',
    color: '#3F8F5A',
    nombre: 'Jussara',
    apodos: ['jussara', 'yuyu'],
    foto: '/equipo/jussara.jpg',
    tema: 'Nutrición hormonal',
    perfil: 'Tiene experiencia en nutrición hormonal, como problemas de tiroides o temas ginecológicos. Es alegre y cuidadosa al hablar: si hay algo difícil que decirte, te lo explica claro y sin hacerte sentir mal. Ideal si quieres mejorar tu alimentación sin sentirte juzgada.',
    ventanas: [
      { dia: 'lunes', modalidad: null, desde: 10, hasta: 17 },
      { dia: 'martes', modalidad: null, desde: 10, hasta: 17 },
      { dia: 'miercoles', modalidad: null, desde: 9, hasta: 17 }, // de 9 a 5 (Alejandro, 2026-11-10; antes 10 a 17)
      { dia: 'jueves', modalidad: null, desde: 10, hasta: 17 },
      { dia: 'viernes', modalidad: null, desde: 10, hasta: 17 },
      { dia: 'sabado', modalidad: null, desde: 9, hasta: 13 },
    ],
    aperturas: [
      { fecha: '2026-11-12', desde: 9, hasta: 10 }, // solo el jueves 12 a las 9 (Alejandro, 2026-11-10)
    ],
  },
  {
    id: 'paolo',
    color: '#C9822B',
    nombre: 'Paolo',
    apodos: ['paolo'],
    foto: '/equipo/paolo.jpg',
    tema: 'Nutrición deportiva',
    perfil: 'Tiene experiencia en nutrición deportiva, también con deportistas que compiten. Te habla claro y con números exactos de lo que necesitas comer. Ideal si entrenas o compites y quieres mejorar tu rendimiento con metas que puedas medir.',
    ventanas: [
      { dia: 'lunes', modalidad: null, desde: 14, hasta: 20 },
      { dia: 'martes', modalidad: null, desde: 14, hasta: 20, cadaDosSemanas: '2026-10-20' },
      { dia: 'jueves', modalidad: null, desde: 14, hasta: 20 }, // de 2 a 8 (Joaquín, 2026-10-23; antes 10 a 17)
      { dia: 'viernes', modalidad: null, desde: 14, hasta: 20 },
      { dia: 'sabado', modalidad: null, desde: 10, hasta: 17, cadaDosSemanas: '2026-10-17' },
    ],
  },
];

// Lo que la web puede mostrar de cada una (sin horarios ni apodos).
export const datosPublicos = ({ id, nombre, foto, tema, perfil }) => ({ id, nombre, foto, tema, perfil });
