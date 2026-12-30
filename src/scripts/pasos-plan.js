// Hasta dónde llega una visita en /mis-2-dias/ (30-dic-2026). Se llama cuando el plan ya está pintado y visible.
// Solo mira qué entra en la pantalla: sin cookies, sin grabar y sin librerías.
// Nada cuenta con la pestaña oculta. La página se lee de arriba abajo, así que un paso da por hechos los anteriores:
// quien salta de golpe al final no deja el segundo día sin contar.
import { PASOS_PLAN } from '../data/medicion-funnel.js';

export function vigilarPlan({ segundoDia, boton, anotar, alTocar, doc = document, Observador = globalThis.IntersectionObserver }) {
  const hasta = (paso) => PASOS_PLAN.slice(0, PASOS_PLAN.indexOf(paso) + 1).forEach(anotar);
  // Tocarlo implica haberlo visto, haya avisado o no el observador.
  boton.addEventListener('click', () => { hasta('boton'); alTocar(); });

  const empezar = () => {
    anotar('abrio');
    if (!Observador) return;
    const mirar = (el, paso, opciones) => {
      const o = new Observador((entradas) => {
        if (doc.visibilityState === 'hidden' || !entradas.some((e) => e.isIntersecting)) return;
        o.disconnect();
        hasta(paso);
      }, opciones);
      o.observe(el);
    };
    // Segundo día: cuando su comienzo pasa del cuarto de abajo de la pantalla (no basta con que asome).
    mirar(segundoDia, 'dia2', { rootMargin: '0px 0px -25% 0px' });
    mirar(boton, 'boton', { threshold: 0.75 });
  };

  if (doc.visibilityState !== 'hidden') return empezar();
  const alVolver = () => {
    if (doc.visibilityState === 'hidden') return;
    doc.removeEventListener('visibilitychange', alVolver);
    empezar();
  };
  doc.addEventListener('visibilitychange', alVolver);
}
