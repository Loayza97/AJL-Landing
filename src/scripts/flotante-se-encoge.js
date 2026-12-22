// El botón flotante de WhatsApp en celular se encoge a círculo mientras la persona se mueve por la
// página y vuelve a mostrar su texto cuando se queda quieta (decisión de Alejandro, 21-dic-2026,
// «acepto tu recomendacion construyelo asi»). Patrón de botón flotante extendido.
//   - Portada (FloatingWhatsApp.astro): empieza con texto; se encoge al desplazarse, hacia abajo o
//     hacia arriba (quien sube suele estar releyendo y el texto le taparía lo que mira, y así no
//     parpadea a cada tirón); vuelve a 1,5 s de quedarse quieta. Si después se siente invasivo,
//     subir la espera a 2,5 s.
//   - Reserva (WhatsAppDudas.astro): empieza en círculo; el texto sale solo si la persona lleva
//     20 s sin desplazarse ni tocar nada en el paso (regla de «duda»): quien avanza rápido no lo ve.
// Dato medido: sin texto, los toques bajaron de 5,1 % a 3,2 % de las visitas (29-nov a 12-dic-2026).
// Que encogerlo al moverse no los baje no está medido.
// Solo en celular; en computadora el flotante queda al costado con su texto y no tapa nada.

const EVENTOS_DE_MOVIMIENTO = ['scroll'];
const EVENTOS_DE_INTERACCION = ['scroll', 'pointerdown', 'keydown', 'change'];

export function encogerAlMoverse(flotante, {
  clase,
  espera,
  empiezaChico = false,
  contarToques = false,
  anchoCelular = 640,
}) {
  if (!flotante) return;
  const celular = matchMedia(`(max-width: ${anchoCelular}px)`);
  let reloj;

  const encoger = () => flotante.classList.add(clase);
  const abrir = () => flotante.classList.remove(clase);
  const esperarQuietud = () => {
    clearTimeout(reloj);
    reloj = setTimeout(abrir, espera);
  };
  const alMoverse = (e) => {
    // Tocar el propio botón no cuenta como moverse.
    if (!celular.matches || (e.target instanceof Node && flotante.contains(e.target))) return;
    encoger();
    esperarQuietud();
  };

  const arrancar = () => {
    clearTimeout(reloj);
    if (!celular.matches) { abrir(); return; }
    if (empiezaChico) { encoger(); esperarQuietud(); } else abrir();
  };

  for (const ev of contarToques ? EVENTOS_DE_INTERACCION : EVENTOS_DE_MOVIMIENTO) {
    window.addEventListener(ev, alMoverse, { passive: true, capture: true });
  }
  celular.addEventListener?.('change', arrancar);
  arrancar();
}
