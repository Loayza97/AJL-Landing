// Panel del equipo (/panel/): login, carga inicial y recarga al volver a la
// pestaña. Primero los links (dicen si hay sesión) y después las reservas.
// La pestaña «Disponibilidad» pide su mes solo si es la que se ve.
import { montarLogin } from './panel-login.js';
import { cargarLinks } from './panel-links.js';
import { cargarReservas } from './panel-reservas.js';
import { cargarSuscripciones } from './panel-suscripciones.js';
import { cargarPorAgendar } from './panel-por-agendar.js';
import { cargarRechazos } from './panel-rechazos.js';
import './panel-links-reserva.js';
import { refrescarDisponibilidad } from './panel-disponibilidad.js';
import './panel-disp-cajon.js';
import './panel-disp-semana.js';

const cargarTodo = async () => { if ((await cargarLinks()) !== false) { refrescarDisponibilidad(); await cargarPorAgendar(); await cargarRechazos(); await cargarReservas(); await cargarSuscripciones(); } };
montarLogin({ onEntrar: cargarTodo });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cargarTodo(); });
cargarTodo();
