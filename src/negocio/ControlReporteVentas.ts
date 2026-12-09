import { ErrorNegocio } from './ErrorNegocio.js';
import { validarFiltrosVentas, type FiltrosVentas } from './FiltrosVentas.js';

export interface VentaReporte {
  id: number;
  fecha: string;
  pedidoId: number | null;
  metodoPago: string;
  referenciaPago?: string;
  unidades: number;
  total: number;
  items: {
    nombre: string;
    tallaMedida: string;
    cantidad: number;
    precioUnitario: number;
    subtotal: number;
  }[];
}

export interface TotalMetodoPago {
  metodoPago: string;
  ventas: number;
  importe: number;
}

export interface ReporteVentas {
  desde: string;
  hasta: string;
  totalVentas: number;
  unidadesVendidas: number;
  importeTotal: number;
  ticketPromedio: number;
  porMetodoPago: TotalMetodoPago[];
  registros: VentaReporte[];
}

export interface DatosReporteVentas {
  consultarPeriodo(desdeUtc: string, hastaUtcExclusivo: string, filtros?: Pick<FiltrosVentas, 'montoMinimo' | 'montoMaximo' | 'producto' | 'cantidad'>): Promise<VentaReporte[]>;
}

const zonaReporte = 'America/Hermosillo';
const milisegundosDia = 86_400_000;

function fechaValida(valor: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw new ErrorNegocio('Selecciona fechas válidas para el reporte.');
  const anio = Number(valor.slice(0, 4));
  const mes = Number(valor.slice(5, 7));
  const dia = Number(valor.slice(8, 10));
  if (anio < 1900 || mes < 1 || mes > 12 || dia < 1 || dia > 31) throw new ErrorNegocio('Selecciona fechas válidas para el reporte.');
  const instante = Date.UTC(anio, mes - 1, dia);
  if (new Date(instante).toISOString().slice(0, 10) !== valor) throw new ErrorNegocio('Selecciona fechas válidas para el reporte.');
  return instante;
}

function medianocheUtc(fechaLocalUtc: number): string {
  const candidato = fechaLocalUtc + 12 * 60 * 60 * 1000;
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zonaReporte,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(candidato));
  const obtener = (tipo: Intl.DateTimeFormatPartTypes) => Number(partes.find(p => p.type === tipo)?.value);
  const medianocheRepresentadaUtc = Date.UTC(obtener('year'), obtener('month') - 1, obtener('day'), obtener('hour'), obtener('minute'), obtener('second'));
  const offset = medianocheRepresentadaUtc - candidato;
  return new Date(fechaLocalUtc - offset).toISOString();
}

function dineroCentavos(valor: number): number {
  return Math.round(valor * 100);
}

export class ControlReporteVentas {
  constructor(private readonly datos: DatosReporteVentas) {}

  async generar(desde: string, hasta: string, filtros: Pick<FiltrosVentas, 'montoMinimo' | 'montoMaximo' | 'producto' | 'cantidad'> = {}): Promise<ReporteVentas> {
    const inicioLocal = fechaValida(desde);
    const finLocal = fechaValida(hasta);
    const diasIncluidos = (finLocal - inicioLocal) / milisegundosDia + 1;
    if (finLocal < inicioLocal) throw new ErrorNegocio('La fecha inicial debe ser anterior o igual a la fecha final.');
    if (diasIncluidos > 366) throw new ErrorNegocio('El periodo del reporte no puede superar 366 días.');

    const finExclusivoLocal = finLocal + milisegundosDia;
    const filtrosValidados = validarFiltrosVentas({ ...filtros, fechaDesde: desde, fechaHasta: hasta });
    const registrosConsultados = await this.datos.consultarPeriodo(
      medianocheUtc(inicioLocal),
      medianocheUtc(finExclusivoLocal),
      filtros,
    );
    const registros = registrosConsultados.filter(venta =>
      (filtrosValidados.montoMinimo === undefined || venta.total >= filtrosValidados.montoMinimo)
      && (filtrosValidados.montoMaximo === undefined || venta.total <= filtrosValidados.montoMaximo));
    const importeCentavos = registros.reduce((suma, venta) => suma + dineroCentavos(venta.total), 0);
    const unidadesVendidas = registros.reduce((suma, venta) => suma + venta.unidades, 0);
    const porMetodo = new Map<string, { ventas: number; centavos: number }>();
    for (const venta of registros) {
      const total = porMetodo.get(venta.metodoPago) ?? { ventas: 0, centavos: 0 };
      total.ventas += 1;
      total.centavos += dineroCentavos(venta.total);
      porMetodo.set(venta.metodoPago, total);
    }

    return {
      desde,
      hasta,
      totalVentas: registros.length,
      unidadesVendidas,
      importeTotal: importeCentavos / 100,
      ticketPromedio: registros.length ? Math.round(importeCentavos / registros.length) / 100 : 0,
      porMetodoPago: [...porMetodo].map(([metodoPago, total]) => ({
        metodoPago,
        ventas: total.ventas,
        importe: total.centavos / 100,
      })),
      registros,
    };
  }
}
