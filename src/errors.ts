import type { PostgrestError } from '@supabase/supabase-js';

export class ErrorDatos extends Error {
  readonly codigo: string;
  readonly detalle: string | undefined;

  constructor(mensaje: string, codigo: string, detalle?: string) {
    super(mensaje);
    this.name = 'ErrorDatos';
    this.codigo = codigo;
    this.detalle = detalle;
  }
}

export function comprobarError(error: PostgrestError | null): void {
  if (error) throw new ErrorDatos(error.message, error.code, error.details);
}

export function esErrorDeConexion(error: unknown): boolean {
  const valor = error as { name?: unknown; message?: unknown; code?: unknown; codigo?: unknown; details?: unknown; detalle?: unknown } | null;
  if (!valor || typeof valor !== 'object') return false;
  const codigo = String(valor.codigo ?? valor.code ?? '');
  const mensaje = `${String(valor.name ?? '')} ${String(valor.message ?? '')} ${String(valor.details ?? valor.detalle ?? '')}`;
  return /^08/.test(codigo) || /fetch failed|failed to fetch|network error|network request failed|econnrefused|econnreset|enotfound|etimedout|socket hang up/i.test(mensaje);
}

export function requerido<T>(valor: T | null, mensaje: string): T {
  if (valor === null) throw new ErrorDatos(mensaje, 'NO_ENCONTRADO');
  return valor;
}
