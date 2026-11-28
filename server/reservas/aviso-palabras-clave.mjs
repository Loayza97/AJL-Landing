// Mientras el ajuste `palabras_clave` esté prendido (la transición, spec «Puesta en
// marcha»), un evento de día completo de Google con «no viene», «solo virtual»,
// «cerrado» o «feriado» manda sobre el panel: el motor lo lee antes que el cambio
// del día. La vista previa lo tiene que decir, o diría que la web la ofrecerá y
// /horas seguiría vacío después de guardar. Puro: recibe los eventos ya leídos.
import { ausenciasDelDia } from './disponibilidad.mjs';
import { fechaCorta } from './cambios-disponibilidad.mjs';

const unir = (partes) => (partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`);

// Qué tan fuerte choca el evento con lo que el panel quiere ofrecer.
//   cambios: los del lote; diaDe(fecha): el día resuelto después del lote (su palabrasClave).
export function avisosPalabrasClave({ cambios, eventos, diaDe, nutricionistas }) {
  const grupos = new Map(); // clave -> { tipo, nutri, titulo, fechas }
  const anotar = (tipo, nutri, titulo, fecha) => {
    const clave = `${tipo}|${nutri ?? ''}|${titulo}`;
    if (!grupos.has(clave)) grupos.set(clave, { tipo, nutri, titulo, fechas: [] });
    const g = grupos.get(clave);
    if (!g.fechas.includes(fecha)) g.fechas.push(fecha);
  };
  for (const c of cambios) {
    if (!c.fecha) continue;
    const ofrece = (c.tipo === 'dia-nutri' && c.tramos?.length) || c.tipo === 'dia-nutri-quitar';
    const reabre = c.tipo === 'dia-equipo' && c.cerrado === false;
    if (!ofrece && !reabre) continue;
    let dia;
    try { dia = diaDe(c.fecha); } catch { continue; }
    if (!dia?.palabrasClave) continue;
    for (const ev of eventos) {
      const { cerrada, ausentes, soloVirtual } = ausenciasDelDia([ev], c.fecha, nutricionistas, { palabrasClave: true });
      if (cerrada) anotar('cierra', null, ev.titulo, c.fecha);
      else if (ofrece && ausentes.has(c.nutricionistaId)) anotar('saca', c.nutricionistaId, ev.titulo, c.fecha);
      else if (c.tipo === 'dia-nutri' && c.modalidad !== 'video' && soloVirtual.has(c.nutricionistaId)) anotar('video', c.nutricionistaId, ev.titulo, c.fecha);
    }
  }
  return [...grupos.values()].map(({ tipo, nutri, titulo, fechas }) => {
    const nombre = nutricionistas.find((n) => n.id === nutri)?.nombre ?? nutri;
    const cuando = `el ${unir(fechas.sort().map(fechaCorta))}`;
    const dias = fechas.length > 1 ? 'esos días' : 'ese día';
    const evento = `(«${titulo}»)`;
    if (tipo === 'cierra') return `Google Calendar cierra ${cuando} ${evento}: mientras siga en el calendario, la web no ofrece horas ${dias} aunque guardes.`;
    if (tipo === 'saca') return `Google Calendar saca a ${nombre} ${cuando} ${evento}: mientras siga en el calendario, la web no la ofrece ${dias} aunque guardes.`;
    return `Google Calendar deja a ${nombre} solo por video ${cuando} ${evento}: mientras siga en el calendario, la web no la ofrece en presencial ${dias} aunque guardes.`;
  });
}
