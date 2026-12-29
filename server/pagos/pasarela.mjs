// Las dependencias con las que se atiende una suscripción: en una de Culqi, `mp` habla con Culqi (culqi-mensual.mjs,
// comoMp). Así las bajas, los cobros y el traspaso son un solo código. Quien llame a deps.mp sobre una suscripción
// que ya existe pasa por aquí.
import { esCulqi } from '../../src/data/pasarelas.js';

export const conPasarela = (deps, s) => (esCulqi(s) ? { ...deps, mp: deps.culqi.mensual.comoMp } : deps);
