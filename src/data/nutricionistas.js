// ─── Equipo (handoff v2 de Alejandro, 1-oct-2026) ───────────────────────────
// Datos del equipo para la web. Cuándo atiende cada una (semana tipo, cambios de
// un día, consultorio, almuerzo y topes) no está aquí: vive en D1 y se cambia en
// la pestaña «Disponibilidad» del panel (DESARROLLO.md).
//
// `apodos`: cómo nombra el equipo a cada una en el calendario. Un evento con hora
// que la nombra le ocupa ese tramo. Mientras la web lea las palabras clave (hasta
// la migración de los eventos de Google), un evento de día completo con su apodo
// también la saca ese día.
//
// `color`: el punto de cada una en la pestaña «Disponibilidad» del panel (solo el
// punto, nunca el nombre: el naranja y el verde no dan contraste).
//
// `tema` y `perfil`: lo que ve el paciente al tocar su foto en /reservar/
// (textos aprobados por Romi, 2026-10-29).

export const nutricionistas = [
  {
    id: 'nico',
    color: '#2F6FB0',
    nombre: 'Nico',
    apodos: ['nico'],
    foto: '/equipo/nico.jpg',
    tema: 'Bariátrica · GLP-1 · TCA',
    perfil: 'Tiene experiencia con pacientes bariátricos, en tratamiento con Ozempic o Mounjaro, y con trastornos de la conducta alimentaria. Te explica todo con números sencillos y se enfoca en lo que más influye en tu avance. Ideal si te gusta entender el porqué de cada cambio.',
  },
  {
    id: 'paola',
    color: '#B0487A',
    nombre: 'Paola',
    apodos: ['paola'],
    foto: '/equipo/paola.jpg',
    tema: 'Ansiedad · Depresión · TCA',
    perfil: 'Tiene experiencia con personas en tratamiento por ansiedad o depresión y con trastornos de la conducta alimentaria. Es muy paciente y te explica cada cambio con ejemplos de tu día a día. Ideal si la comida te genera estrés y prefieres avanzar a tu ritmo.',
  },
  {
    id: 'jussara',
    color: '#3F8F5A',
    nombre: 'Jussara',
    apodos: ['jussara', 'yuyu'],
    foto: '/equipo/jussara.jpg',
    tema: 'Nutrición hormonal',
    perfil: 'Tiene experiencia en nutrición hormonal, como problemas de tiroides o temas ginecológicos. Es alegre y cuidadosa al hablar: si hay algo difícil que decirte, te lo explica claro y sin hacerte sentir mal. Ideal si quieres mejorar tu alimentación sin sentirte juzgada.',
  },
  {
    id: 'paolo',
    color: '#C9822B',
    nombre: 'Paolo',
    apodos: ['paolo'],
    foto: '/equipo/paolo.jpg',
    tema: 'Nutrición deportiva',
    perfil: 'Tiene experiencia en nutrición deportiva, también con deportistas que compiten. Te habla claro y con números exactos de lo que necesitas comer. Ideal si entrenas o compites y quieres mejorar tu rendimiento con metas que puedas medir.',
  },
];

// Lo que la web puede mostrar de cada una (sin apodos ni color).
export const datosPublicos = ({ id, nombre, foto, tema, perfil }) => ({ id, nombre, foto, tema, perfil });
