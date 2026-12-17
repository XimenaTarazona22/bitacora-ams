import { useState } from 'react';
import {
  TIPO_VACIO, casosDelPeriodo, claveGrupo, filtrar, horasFinDeSemana, indicadores, mapaCalor, sumarPor, tecnologiasUnicas, valoresUnicos,
} from '../dominio/agregaciones';
import type { ConfigApp } from '../dominio/config';
import { SIN_TECNOLOGIA, tecnologiaDe } from '../dominio/control';
import { estadoSinPrefijo, formatearHoras, formatearNumero } from '../dominio/formato';
import { clasificarCaso, redondear2 } from '../dominio/normalizar';
import {
  type Periodo, diasDelRango, etiquetaDia, etiquetaDiaCorta, lunesDe, rangoCompleto, rangoPeriodo,
} from '../dominio/periodos';
import { type Alertas, jornadasLargas, resumenRevision } from '../dominio/reglas';
import type { Registro } from '../dominio/tipos';
import { BarrasHorizontales } from './BarrasHorizontales';
import { ControlPeriodo } from './ControlPeriodo';
import { MultiSelect } from './MultiSelect';
import { exportarExcel } from './exportarExcel';

interface Props {
  registros: Registro[];
  alertas: Alertas;
  cfg: ConfigApp;
  periodo: Periodo;
  onPeriodo: (p: Periodo) => void;
  textoLectura: string;
  onActualizar: () => void;
  onVerRevision: () => void;
  onVerCaso: (caso: string) => void;
  /** Si el Control seguimiento AMS está conectado (habilita filtro, gráfica y columna de tecnología). */
  hayTecnologia: boolean;
}

const MAX_COLUMNAS_DIARIAS = 14;
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

type Columna = 'fecha' | 'caso' | 'cliente' | 'tipo' | 'tecnologia' | 'titulo' | 'consultor' | 'estado' | 'horas';
const COLUMNAS: { id: Columna; titulo: string; num?: boolean }[] = [
  { id: 'fecha', titulo: 'Fecha' },
  { id: 'caso', titulo: 'Caso' },
  { id: 'cliente', titulo: 'Cliente' },
  { id: 'tipo', titulo: 'Tipo' },
  { id: 'tecnologia', titulo: 'Tecnología' },
  { id: 'titulo', titulo: 'Título' },
  { id: 'consultor', titulo: 'Consultor' },
  { id: 'estado', titulo: 'Estado' },
  { id: 'horas', titulo: 'Horas', num: true },
];

/** Una fila por caso y consultor: un caso con un solo consultor queda en una fila; con varios, una por consultor. */
interface FilaDetalle {
  clave: string;
  caso: string;
  casoOriginal: string;
  sinCaso: boolean;
  cliente: string;
  tipo: string;
  tecnologia: string;
  titulo: string;
  consultor: string;
  estado: string;
  horas: number;
  /** Primera y última fecha trabajada por ese consultor en el caso. */
  desde: string;
  hasta: string;
}

function filasPorConsultor(regs: Registro[], cfg: ConfigApp): FilaDetalle[] {
  const grupos = new Map<string, Registro[]>();
  for (const r of regs) {
    const k = `${claveGrupo(r, cfg)}|${r.consultor}`;
    grupos.set(k, [...(grupos.get(k) ?? []), r]);
  }
  return [...grupos].map(([clave, rs]) => {
    const orden = [...rs].sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? '') || b.fila - a.fila); // más reciente primero
    const ultimo = <K extends 'cliente' | 'tipo' | 'tecnologia' | 'titulo' | 'estado'>(campo: K) => orden.find((r) => r[campo])?.[campo] ?? '';
    const fechas = rs.map((r) => r.fecha ?? '').sort();
    return {
      clave,
      caso: orden[0]!.caso,
      casoOriginal: orden[0]!.casoOriginal,
      sinCaso: clasificarCaso(orden[0]!.caso, cfg.casos) === 'sin_caso',
      cliente: orden[0]!.cliente,
      tipo: ultimo('tipo'),
      tecnologia: ultimo('tecnologia'),
      titulo: ultimo('titulo'),
      consultor: orden[0]!.consultor,
      estado: ultimo('estado'),
      horas: redondear2(rs.reduce((t, r) => t + r.horas, 0)),
      desde: fechas[0]!,
      hasta: fechas[fechas.length - 1]!,
    };
  });
}

const valorColumna = (f: FilaDetalle, c: Columna) => (c === 'tecnologia' ? tecnologiaDe(f) : c === 'fecha' ? f.desde : f[c]);
/** Filas que se dibujan de entrada; el resto se ve con «Mostrar todos» (el Excel siempre trae todo). */
const LIMITE_FILAS = 300;

export function Tablero(p: Props) {
  const { registros, cfg, periodo, hayTecnologia } = p;
  const columnasTabla = COLUMNAS.filter((c) => c.id !== 'tecnologia' || hayTecnologia);
  const [clientes, setClientes] = useState<string[]>([]);
  const [tecnologias, setTecnologias] = useState<string[]>([]);
  const [consultores, setConsultores] = useState<string[]>([]);
  const [tipos, setTipos] = useState<string[]>([]);
  const [texto, setTexto] = useState('');
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean }>({ col: 'caso', asc: true });
  const [verTodo, setVerTodo] = useState(false);

  const rango = rangoPeriodo(periodo);
  // Sin Control conectado no hay tecnologías: el filtro se ignora aunque haya quedado una selección.
  const filtro = { rango, clientes, consultores, tipos, tecnologias: hayTecnologia ? tecnologias : [], incluirFinDeSemana: cfg.sumarFinDeSemana };
  const filtroCompleto = { ...filtro, rango: rangoCompleto(periodo), incluirFinDeSemana: true };

  const regs = filtrar(registros, filtro);
  // Los registros sin fecha no tienen periodo: siempre cuentan como por revisar.
  const sinFecha = registros.filter((r) => !r.fecha && (clientes.length === 0 || clientes.includes(r.cliente)) && (consultores.length === 0 || consultores.includes(r.consultor)) && (tipos.length === 0 || tipos.includes(r.tipo || TIPO_VACIO)) && (!filtro.tecnologias.length || filtro.tecnologias.includes(tecnologiaDe(r))));
  const regsCompletos = [...filtrar(registros, filtroCompleto), ...sinFecha];

  // Cada gráfica ignora su propio filtro: así se ven todas las barras y se puede cambiar o quitar la selección.
  const barras = (campo: 'cliente' | 'tipo' | 'tecnologia', propio: 'clientes' | 'tipos' | 'tecnologias') => sumarPor(filtrar(registros, { ...filtro, [propio]: [] }), campo);
  const alternar = (lista: string[], poner: (l: string[]) => void) => (n: string) => poner(lista.includes(n) ? lista.filter((x) => x !== n) : [...lista, n]);

  const ind = indicadores(regs, cfg);
  const revision = resumenRevision(regsCompletos, p.alertas, rangoCompleto(periodo));
  const fuera = cfg.sumarFinDeSemana ? 0 : horasFinDeSemana(registros, filtroCompleto);
  const dias = diasDelRango(rangoCompleto(periodo), cfg.sumarFinDeSemana);
  // Periodos largos: una columna por semana (la tabla no cabría con una por día).
  const porSemana = dias.length > MAX_COLUMNAS_DIARIAS;
  const columnas = porSemana ? [...new Set(dias.map(lunesDe))] : dias;
  const calor = mapaCalor(regs, columnas, porSemana ? lunesDe : undefined);
  const largas = jornadasLargas(regs, cfg.jornadaLarga);
  const clave = (f: string) => (porSemana ? lunesDe(f) : f);
  const largasEn = (consultor: string, columna: string) => largas.filter((j) => j.consultor === consultor && clave(j.fecha) === columna).length;
  const h = (n: number) => formatearHoras(n, cfg.formatoHoras);

  const casos = (() => {
    const t = texto.trim().toLowerCase();
    const lista = casosDelPeriodo(regs, cfg).filter(
      (f) => !t || [f.caso, f.cliente, f.titulo, f.consultores.join(' '), f.estado, f.sinCaso ? 'sin caso' : ''].join(' ').toLowerCase().includes(t),
    );
    return lista.sort((a, b) => b.horas - a.horas);
  })();

  const visibles = new Set(casos.map((f) => f.clave));
  const regsVisibles = regs.filter((r) => visibles.has(claveGrupo(r, cfg)));
  // Tabla: una fila por caso y consultor, en el orden elegido.
  const detalle = (() => {
    const dir = orden.asc ? 1 : -1;
    return filasPorConsultor(regsVisibles, cfg).sort((a, b) => {
      const va = valorColumna(a, orden.col);
      const vb = valorColumna(b, orden.col);
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es');
      return c * dir || a.caso.localeCompare(b.caso) || a.desde.localeCompare(b.desde) || a.consultor.localeCompare(b.consultor, 'es');
    });
  })();
  // Excel: un renglón por registro (con su fecha y actividades).
  const regsExcel = [...regsVisibles].sort(
    (a, b) => a.caso.localeCompare(b.caso) || (a.fecha ?? '').localeCompare(b.fecha ?? '') || a.consultor.localeCompare(b.consultor, 'es') || a.fila - b.fila,
  );
  const filasVisibles = verTodo ? detalle : detalle.slice(0, LIMITE_FILAS);

  const ordenarPor = (col: Columna) => setOrden((o) => ({ col, asc: o.col === col ? !o.asc : col !== 'horas' }));
  const marca = (col: Columna) => (orden.col === col ? (orden.asc ? ' ▲' : ' ▼') : '');
  const ariaOrden = (col: Columna) => (orden.col === col ? (orden.asc ? 'ascending' : 'descending') : 'none');

  function exportar() {
    exportarExcel(
      `Detalle_${rango.desde}_al_${rango.hasta}.xlsx`,
      'Detalle',
      [
        ['Fecha', 'Caso', 'Cliente', 'Tipo', ...(hayTecnologia ? ['Tecnología'] : []), 'Título', 'Consultor', 'Estado', 'Horas', 'Actividades'],
        ...regsExcel.map((r) => [r.fecha ?? '', r.casoOriginal || 'Sin caso', r.cliente, r.tipo, ...(hayTecnologia ? [r.tecnologia || SIN_TECNOLOGIA] : []), r.titulo, r.consultor, estadoSinPrefijo(r.estado), r.horas, r.actividades]),
      ],
      {
        hoja: 'Casos',
        filas: [
          ['Caso', 'Cliente', ...(hayTecnologia ? ['Tecnología'] : []), 'Título', 'Consultor(es)', 'Último estado', 'Horas', 'Registros'],
          ...casos.map((f) => [f.sinCaso ? 'Sin caso' : f.caso, f.cliente, ...(hayTecnologia ? [f.tecnologia || SIN_TECNOLOGIA] : []), f.titulo, f.consultores.join(', '), estadoSinPrefijo(f.estado), f.horas, f.registros]),
        ],
      },
    );
  }

  const esDia = periodo.modo === 'dia';
  const titulo = esDia ? 'Tablero diario' : periodo.modo === 'rango' ? 'Tablero por periodo' : 'Tablero semanal';

  return (
    <>
      <header>
        <h1>{titulo}</h1>
        <p className="subtitulo">{p.textoLectura} · {formatearNumero(registros.length)} registros en total</p>
      </header>

      <div className="controles">
        <ControlPeriodo periodo={periodo} onPeriodo={p.onPeriodo} />
        <MultiSelect etiqueta="Cliente" opciones={valoresUnicos(registros, 'cliente')} seleccion={clientes} onCambio={setClientes} />
        {hayTecnologia && <MultiSelect etiqueta="Tecnología" opciones={tecnologiasUnicas(registros)} seleccion={tecnologias} onCambio={setTecnologias} />}
        <MultiSelect etiqueta="Tipo" opciones={valoresUnicos(registros, 'tipo')} seleccion={tipos} onCambio={setTipos} />
        <MultiSelect etiqueta="Consultor" opciones={valoresUnicos(registros, 'consultor')} seleccion={consultores} onCambio={setConsultores} />
        <button className="btn" onClick={p.onActualizar}>Actualizar</button>
      </div>

      {fuera > 0 && <p className="nota" role="status">{h(fuera)} registradas fuera de lun–vie (no suman en los totales).</p>}

      <section className="indicadores" aria-label="Indicadores">
        <div className="indicador">
          <div className="rotulo">Horas registradas</div>
          <div className="valor">{h(ind.horas)}</div>
          <div className="detalle">{ind.consultores} consultor{ind.consultores === 1 ? '' : 'es'} · {cfg.sumarFinDeSemana ? 'lun a dom' : 'lun a vie'}</div>
        </div>
        <div className="indicador">
          <div className="rotulo">Casos trabajados</div>
          <div className="valor">{ind.casos}</div>
          <div className="detalle">{ind.registros} registros</div>
        </div>
        <div className="indicador">
          <div className="rotulo">Clientes atendidos</div>
          <div className="valor">{ind.clientes}</div>
          <div className="detalle">{ind.clienteTop ? `${ind.clienteTop.nombre} concentra el ${ind.clienteTop.porcentaje} %` : 'Sin datos'}</div>
        </div>
        <button className="indicador alerta" onClick={p.onVerRevision}>
          <div className="rotulo">Registros a revisar</div>
          <div className="valor">{revision.total}</div>
          <div className="detalle">{revision.habiles} en días hábiles · {revision.finDeSemana} en fin de semana{revision.sinFecha > 0 && ` · ${revision.sinFecha} sin fecha`}</div>
        </button>
      </section>

      <p className="subtitulo">Haz clic en una barra para filtrar por ese cliente, tipo o tecnología; vuelve a hacer clic para quitar el filtro.</p>
      <section className="graficas">
        <div className="tarjeta">
          <h2>Horas por cliente</h2>
          <BarrasHorizontales datos={barras('cliente', 'clientes')} formato={cfg.formatoHoras} seleccion={clientes} onAlternar={alternar(clientes, setClientes)} />
        </div>
        <div className="tarjeta">
          <h2>Horas por tipo de servicio</h2>
          <BarrasHorizontales datos={barras('tipo', 'tipos')} formato={cfg.formatoHoras} seleccion={tipos} onAlternar={alternar(tipos, setTipos)} />
        </div>
        {hayTecnologia && (
          <div className="tarjeta">
            <h2>Horas por tecnología</h2>
            <BarrasHorizontales datos={barras('tecnologia', 'tecnologias')} formato={cfg.formatoHoras} seleccion={tecnologias} onAlternar={alternar(tecnologias, setTecnologias)} />
          </div>
        )}
      </section>

      <section className="tarjeta">
        <h2>Horas por consultor y {porSemana ? 'semana' : 'día'}</h2>
        {calor.filas.length === 0 ? (
          <p className="vacio">Sin registros en este periodo.</p>
        ) : (
          <div className="envoltura">
            <table className="calor">
              <thead>
                <tr>
                  <th scope="col">Consultor</th>
                  {columnas.map((d) => <th scope="col" className="num" key={d}>{porSemana ? `Sem. ${etiquetaDiaCorta(d).slice(4)} ${MESES_CORTOS[Number(d.slice(5, 7)) - 1]}` : etiquetaDiaCorta(d)}</th>)}
                  <th scope="col" className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {calor.filas.map((f) => (
                  <tr key={f.consultor}>
                    <th scope="row" style={{ color: 'inherit', fontWeight: 500 }}>{f.consultor}</th>
                    {f.porDia.map((v, i) => {
                      const nLargas = largasEn(f.consultor, columnas[i]!);
                      const larga = nLargas > 0;
                      const alfa = Math.min(v / ((cfg.jornadaLarga || 10) * (porSemana ? 5 : 1)), 1) * 0.28;
                      return (
                        <td key={columnas[i]} className={`celda${larga ? ' larga' : ''}`} style={larga || v === 0 ? undefined : { background: `rgba(31,95,191,${alfa})` }}
                          title={larga ? (porSemana ? `${nLargas} jornada(s) larga(s) (≥ ${cfg.jornadaLarga} h)` : `Jornada larga (≥ ${cfg.jornadaLarga} h)`) : undefined}>
                          {v === 0 ? '–' : h(v)}{larga && <span className="sr-only"> {nLargas} jornada(s) larga(s)</span>}
                        </td>
                      );
                    })}
                    <td className="num"><strong>{h(f.total)}</strong></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  {calor.totalesDia.map((v, i) => <td className="num" key={columnas[i]}>{h(v)}</td>)}
                  <td className="num">{h(calor.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {largas.length > 0 && <p className="subtitulo">En naranja: {porSemana ? 'semanas con al menos una jornada' : 'jornadas'} de {cfg.jornadaLarga} h o más{porSemana ? ' (pase el cursor para ver cuántas)' : ''}.</p>}
      </section>

      <section className="tarjeta">
        <div className="cabecera-tabla">
          <h2>{esDia ? 'Detalle del día' : periodo.modo === 'rango' ? 'Detalle del periodo' : 'Detalle de la semana'} ({formatearNumero(detalle.length)} filas · {casos.length} casos)</h2>
          <div className="controles">
            <input type="search" aria-label="Filtrar casos" placeholder="Filtrar por texto…" value={texto} onChange={(e) => setTexto(e.target.value)} />
            <button className="btn" onClick={exportar} disabled={casos.length === 0}>Exportar a Excel</button>
          </div>
        </div>
        <div className="envoltura">
          <table>
            <thead>
              <tr>
                {columnasTabla.map((c) => (
                  <th key={c.id} scope="col" className={c.num ? 'num' : ''} aria-sort={ariaOrden(c.id)}>
                    <button onClick={() => ordenarPor(c.id)}>{c.titulo}{marca(c.id)}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filasVisibles.map((r) => (
                <tr key={r.clave}>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.desde === r.hasta ? etiquetaDia(r.desde) : `${etiquetaDia(r.desde)} – ${etiquetaDia(r.hasta)}`}</td>
                  <td className="mono">
                    {r.sinCaso ? <span className="insignia">Sin caso</span> : <button className="enlace" onClick={() => p.onVerCaso(r.caso)}>{r.casoOriginal || r.caso}</button>}
                  </td>
                  <td>{r.cliente}</td>
                  <td>{r.tipo || '—'}</td>
                  {hayTecnologia && <td>{r.tecnologia || <span className="subtitulo">{SIN_TECNOLOGIA}</span>}</td>}
                  <td>{r.titulo || '—'}</td>
                  <td>{r.consultor}</td>
                  <td>{r.estado ? <span className={`pildora${/solucionad/i.test(r.estado) ? ' ok' : ''}`}>{estadoSinPrefijo(r.estado)}</span> : <em style={{ color: 'var(--alerta-texto)' }}>vacío</em>}</td>
                  <td className="num">{h(r.horas)}</td>
                </tr>
              ))}
              {detalle.length === 0 && <tr><td colSpan={columnasTabla.length} className="vacio">No hay casos para mostrar.</td></tr>}
            </tbody>
          </table>
        </div>
        {detalle.length > LIMITE_FILAS && (
          <p className="subtitulo">
            Se muestran {formatearNumero(filasVisibles.length)} de {formatearNumero(detalle.length)} filas.{' '}
            <button className="enlace" onClick={() => setVerTodo(!verTodo)}>{verTodo ? 'Mostrar menos' : 'Mostrar todos'}</button>
            {' '}El Excel siempre trae todos los registros, con fecha y actividades.
          </p>
        )}
      </section>
    </>
  );
}
