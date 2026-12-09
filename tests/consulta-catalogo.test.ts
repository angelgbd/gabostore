import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrarArticulos } from '../src/consultaCatalogo.js';

const articulos = [
  { id: 1, nombre: 'Playera Essential', categoria: 'Playeras' },
  { id: 2, nombre: 'Chino Slim', categoria: 'Pantalones' },
  { id: 3, nombre: 'Gorra', categoria: 'Accesorios' },
];

test('casos de catálogo: búsqueda, categoría combinada, sin coincidencias y lista vacía', () => {
  assert.deepEqual(filtrarArticulos(articulos, ' playera ', 'Todas').map(a => a.id), [1]);
  assert.deepEqual(filtrarArticulos(articulos, 'SLIM', 'Pantalones').map(a => a.id), [2]);
  assert.deepEqual(filtrarArticulos(articulos, 'slim', 'Playeras'), []);
  assert.deepEqual(filtrarArticulos([], '', 'Todas'), []);
});
