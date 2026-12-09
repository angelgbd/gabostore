import { ErrorNegocio } from './ErrorNegocio.js';

export interface FiltrosVentas {
  fechaDesde?: string;
  fechaHasta?: string;
  montoMinimo?: number;
  montoMaximo?: number;
  producto?: string;
  cantidad?: number;
}

export interface FiltrosVentasConsulta {
  desdeUtc?: string;
  hastaUtcExclusivo?: string;
  montoMinimo?: number;
  montoMaximo?: number;
  producto?: string;
  cantidad?: number;
}

const zonaVentas = 'America/Hermosillo';
const diaMs = 86_400_000;

function fechaValida(valor: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw new ErrorNegocio('Selecciona fechas válidas para el historial.');
  const instante = Date.parse(`${valor}T00:00:00.000Z`);
  if (!Number.isFinite(instante) || new Date(instante).toISOString().slice(0, 10) !== valor) {
    throw new ErrorNegocio('Selecciona fechas válidas para el historial.');
  }
  return instante;
}

function medianocheHermosilloUtc(fechaUtc: number): string {
  const candidato = fechaUtc + 12 * 60 * 60 * 1000;
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zonaVentas, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(candidato));
  const obtener = (tipo: Intl.DateTimeFormatPartTypes) => Number(partes.find(p => p.type === tipo)?.value);
  const representado = Date.UTC(obtener('year'), obtener('month') - 1, obtener('day'), obtener('hour'), obtener('minute'), obtener('second'));
  return new Date(fechaUtc - (representado - candidato)).toISOString();
}

function importeValido(valor: number | undefined, etiqueta: string): number | undefined {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > 999999999999.99
    || Math.abs(valor * 100 - Math.round(valor * 100)) > .001) {
    throw new ErrorNegocio(`${etiqueta} debe ser un importe en pesos, con hasta dos decimales.`);
  }
  return valor;
}

export function validarFiltrosVentas(filtros: FiltrosVentas = {}): FiltrosVentasConsulta {
  if (!filtros || typeof filtros !== 'object' || Array.isArray(filtros)) throw new ErrorNegocio('Los filtros de venta no son válidos.');
  const desde = filtros.fechaDesde ? fechaValida(filtros.fechaDesde) : undefined;
  const hasta = filtros.fechaHasta ? fechaValida(filtros.fechaHasta) : undefined;
  if (desde !== undefined && hasta !== undefined && hasta < desde) throw new ErrorNegocio('La fecha inicial no puede ser posterior a la fecha final.');
  const montoMinimo = importeValido(filtros.montoMinimo, 'El monto mínimo');
  const montoMaximo = importeValido(filtros.montoMaximo, 'El monto máximo');
  if (montoMinimo !== undefined && montoMaximo !== undefined && montoMinimo > montoMaximo) {
    throw new ErrorNegocio('El monto mínimo no puede ser mayor al monto máximo.');
  }
  let producto: string | undefined;
  if (filtros.producto !== undefined) {
    if (typeof filtros.producto !== 'string' || filtros.producto.length > 120) throw new ErrorNegocio('El nombre del artículo no es válido.');
    producto = filtros.producto.trim() || undefined;
  }
  if (filtros.cantidad !== undefined && (!Number.isSafeInteger(filtros.cantidad) || filtros.cantidad < 1 || filtros.cantidad > 2147483647)) {
    throw new ErrorNegocio('La cantidad debe ser un entero positivo.');
  }
  return {
    ...(desde !== undefined ? { desdeUtc: medianocheHermosilloUtc(desde) } : {}),
    ...(hasta !== undefined ? { hastaUtcExclusivo: medianocheHermosilloUtc(hasta + diaMs) } : {}),
    ...(montoMinimo !== undefined ? { montoMinimo } : {}),
    ...(montoMaximo !== undefined ? { montoMaximo } : {}),
    ...(producto ? { producto } : {}),
    ...(filtros.cantidad !== undefined ? { cantidad: filtros.cantidad } : {}),
  };
}

export function coincideDetalleVenta(items: { nombre: string; cantidad: number }[], filtros: Pick<FiltrosVentasConsulta, 'producto' | 'cantidad'>): boolean {
  if (!filtros.producto && filtros.cantidad === undefined) return true;
  return items.some(item => (!filtros.producto || item.nombre.toLocaleLowerCase('es-MX').includes(filtros.producto.toLocaleLowerCase('es-MX')))
    && (filtros.cantidad === undefined || item.cantidad === filtros.cantidad));
}
