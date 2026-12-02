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
import { buildAxes, inRange, type FilterAxis } from './filters';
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
 * Адрес пункта третьего уровня с точной мощностью.
 *
 * Берём адрес родителя и заменяем диапазон на точное значение: так
 * сохраняются остальные параметры (например, будущие уточнения), а
 * `range` больше не навязывает широкую выборку. Якорь ведёт сразу
 * к каталогу.
 */
function exactHref(url: URL, axis: FilterAxis, value: number): string {
  const q = new URLSearchParams(url.searchParams);
  q.delete('exact');
  q.delete(axis.id);
  q.set('exact', String(value));
  const search = q.toString();
  return `${url.pathname}${search ? `?${search}` : ''}#catalog`;
}

/**
 * Построить третий уровень для одного пункта меню.
 *
 * Пункт считается каталогом, если его адрес без якоря совпадает
 * с адресом категории из каталога. Числовые фильтры в адресе
 * (`?range=small`, `?pressure=…`) сужают список: под «До 50 кВт»
 * показываются только генераторы этого диапазона.
 *
 * Пункты со сценарием выбора груза (`?cargo=…`) третий уровень
 * не получают: там уже выбран другой сценарий подбора.
 */
export function childrenForHref(
  href: string,
  equipmentByPath: Map<string, Equipment[]>
): MenuChildLink[] {
  const url = new URL(href, 'https://genorg.local');
  const list = equipmentByPath.get(url.pathname);
  if (!list?.length) return [];

  const category = list[0].category;
  const axes = buildAxes(category, list);
  const axis = axes[0];
  if (!axis) return [];

  /* Незнакомые параметры и выбор груза оставляем без третьего уровня,
     чтобы список мощностей не противоречил фильтру в адресе. */
  const axisIds = new Set(axes.map((a) => a.id));
  for (const key of url.searchParams.keys()) {
    if (key === 'exact') continue;
    if (!axisIds.has(key)) return [];
  }

  /* Сужаем каталог по числовым фильтрам из адреса родителя. */
  let filtered = list;
  for (const current of axes) {
    const raw = url.searchParams.get(current.id);
    if (!raw) continue;
    const range = current.ranges.find((r) => r.id === raw);
    if (!range) return [];
    filtered = filtered.filter((e) => inRange(current.value(e), range));
  }
  if (!filtered.length) return [];

  /* Группируем позиции по основной характеристике категории:
     генераторы — кВт, компрессоры — м³/мин, манипуляторы — тонны. */
  const groups = new Map<number, Equipment[]>();
  for (const e of filtered) {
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
        href: only ? `/${only.slug}` : exactHref(url, axis, value),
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
