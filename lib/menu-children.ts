/**
 * Третий уровень меню — список мощностей (или другой основной
 * характеристики) для пунктов каталога.
 *
 * Данные не хранятся в CMS отдельно: они считаются по каталогу.
 * Поэтому список всегда соответствует реальному парку, а правило
 * «одна карточка → карточка, две и больше → каталог с фильтром»
 * работает автоматически.
 */
import type { CategoryId, Equipment, MenuChildLink, MenuItem } from './types';
import { axesFor } from './filters';
import { plural } from './format';

/** Как называть позицию в третьем уровне — по категории */
const CHILD_NOUN: Record<CategoryId, string> = {
  generator: 'Генератор',
  pes: 'ПЭС',
  compressor: 'Компрессор',
  'compressor-shift': 'Компрессор на смену',
  manipulator: 'Манипулятор',
  used: 'Б/у генератор',
};

/** 9.3 → «9,3» */
function fmt(n: number): string {
  return String(n).replace('.', ',');
}

function variantsLabel(n: number): string {
  return `${n} ${plural(n, 'вариант', 'варианта', 'вариантов')}`;
}

/**
 * Построить третий уровень для одного пункта меню.
 *
 * Пункт считается каталогом, если его адрес без якоря и параметров
 * совпадает с адресом категории из каталога. Пункты с фильтром
 * (`?range=…`, `?cargo=…`) и карточки товаров третий уровень не получают:
 * у них уже есть собственный сценарий выбора.
 */
export function childrenForHref(
  href: string,
  equipmentByPath: Map<string, Equipment[]>
): MenuChildLink[] {
  const path = href.split('#')[0];
  if (!path.startsWith('/') || path.includes('?')) return [];

  const list = equipmentByPath.get(path);
  if (!list?.length) return [];

  const category = list[0].category;
  const axis = axesFor(category)[0];
  if (!axis) return [];

  /* Группируем позиции по основной характеристике категории:
     генераторы — кВт, компрессоры — м³/мин, манипуляторы — тонны. */
  const groups = new Map<number, Equipment[]>();
  for (const e of list) {
    const value = axis.value(e);
    if (value == null || !Number.isFinite(value)) continue;
    const bucket = groups.get(value);
    if (bucket) bucket.push(e);
    else groups.set(value, [e]);
  }

  const noun = CHILD_NOUN[category] ?? 'Позиция';
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([value, items]) => {
      const only = items.length === 1 ? items[0] : null;
      return {
        label: `${noun} ${fmt(value)} ${axis.unit}`,
        /* Одна карточка — сразу на неё; несколько — каталог с точным
           фильтром по этой характеристике. */
        href: only
          ? `/${only.slug}`
          : `${path}?exact=${encodeURIComponent(String(value))}#catalog`,
        note: items.length > 1 ? variantsLabel(items.length) : null,
      };
    });
}

/** Проиндексировать каталог по адресам категорий */
export function indexEquipment(equipment: Equipment[]): Map<string, Equipment[]> {
  const map = new Map<string, Equipment[]>();
  for (const e of equipment) {
    if (!e.categorySlug) continue;
    const path = `/${e.categorySlug}`;
    const list = map.get(path);
    if (list) list.push(e);
    else map.set(path, [e]);
  }
  return map;
}

/** Добавить третий уровень к пунктам меню */
export function attachMenuChildren(
  menu: MenuItem[],
  equipment: Equipment[]
): MenuItem[] {
  const byPath = indexEquipment(equipment);
  return menu.map((item) => {
    const children = childrenForHref(item.href, byPath);
    return children.length ? { ...item, children } : item;
  });
}
