export interface ArticuloFiltrable {
  nombre: string;
  categoria: string;
}

export function filtrarArticulos<T extends ArticuloFiltrable>(articulos: T[], busqueda: string, categoria: string): T[] {
  const consulta = busqueda.trim().toLocaleLowerCase('es');
  return articulos.filter(articulo => (categoria === 'Todas' || articulo.categoria === categoria)
    && `${articulo.nombre} ${articulo.categoria}`.toLocaleLowerCase('es').includes(consulta));
}
