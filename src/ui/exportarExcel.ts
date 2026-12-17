import * as XLSX from 'xlsx';

type Fila = (string | number)[];

const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Hoja con las fechas AAAA-MM-DD como fechas reales de Excel (filtran y agrupan como fecha). */
function hojaDe(filas: Fila[]): XLSX.WorkSheet {
  const hoja = XLSX.utils.aoa_to_sheet(filas);
  filas.forEach((fila, r) =>
    fila.forEach((v, c) => {
      const m = typeof v === 'string' ? FECHA_ISO.exec(v) : null;
      if (!m) return;
      // Serial de Excel sin pasar por Date local (evita desfase de zona horaria).
      hoja[XLSX.utils.encode_cell({ r, c })] = { t: 'n', v: Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) / 86400000 + 25569, z: 'yyyy-mm-dd' };
    }),
  );
  return hoja;
}

/** Descarga un .xlsx (escritura en memoria; nunca toca la bitácora). `extra` agrega una segunda hoja. */
export function exportarExcel(nombreArchivo: string, hoja: string, filas: Fila[], extra?: { hoja: string; filas: Fila[] }) {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hojaDe(filas), hoja.slice(0, 31));
  if (extra) XLSX.utils.book_append_sheet(libro, hojaDe(extra.filas), extra.hoja.slice(0, 31));
  XLSX.writeFile(libro, nombreArchivo);
}
