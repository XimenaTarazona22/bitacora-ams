import type { Barra } from '../dominio/agregaciones';
import { formatearHoras } from '../dominio/formato';

interface Props {
  datos: Barra[];
  formato: 'decimal' | 'hm';
  /** Con `onAlternar`, cada barra es un botón que agrega o quita su valor del filtro. */
  seleccion?: string[];
  onAlternar?: (nombre: string) => void;
}

export function BarrasHorizontales({ datos, formato, seleccion = [], onAlternar }: Props) {
  if (datos.length === 0) return <p className="vacio">Sin datos en este periodo.</p>;
  const max = Math.max(...datos.map((d) => d.horas));
  return (
    <div role="list">
      {datos.map((d) => {
        const contenido = (
          <>
            <span className="nombre" title={d.nombre}>{d.nombre}</span>
            <span className="pista" aria-hidden="true">
              <span className="relleno" style={{ display: 'block', width: `${max > 0 ? (d.horas / max) * 100 : 0}%` }} />
            </span>
            <span className="num">{formatearHoras(d.horas, formato)}</span>
          </>
        );
        if (!onAlternar) return <div className="barra-fila" role="listitem" key={d.nombre}>{contenido}</div>;
        const activa = seleccion.includes(d.nombre);
        return (
          <div role="listitem" key={d.nombre}>
            <button
              type="button"
              className={`barra-fila barra-boton${activa ? ' activa' : ''}${seleccion.length > 0 && !activa ? ' atenuada' : ''}`}
              aria-pressed={activa}
              onClick={() => onAlternar(d.nombre)}
            >
              {contenido}
            </button>
          </div>
        );
      })}
    </div>
  );
}
