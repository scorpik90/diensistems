'use client';

/**
 * Каталог с фильтрами.
 *
 * Один компонент обслуживает и витрину на главной, и полный каталог.
 *
 * Фильтр по бренду приходит из адресной строки (?brand=Airman) —
 * ссылки на бренды в шапке и в полосе логотипов ведут сюда.
 *
 * Фильтр по мощности — свой для каждой категории:
 *   • электростанции → кВт;
 *   • компрессоры    → м³/мин (производительность) + бар (давление);
 *   • манипуляторы   → т (грузоподъёмность) + м (вылет стрелы)
 *                      + т (грузоподъёмность борта) + тип груза.
 *
 * Порядок вывода:
 *   1) позиции с меткой «Хит аренды»
 *   2) позиции с меткой «Новинка»
 *   3) остальные — по возрастанию мощности
 *
 * Подписи (бейджи, кнопки, пустое состояние) приходят из CMS.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { money, modelsLabel } from '@/lib/format';
import MediaPlaceholder from '@/components/MediaPlaceholder';
import CmsImage from '@/components/CmsImage';
import { sortByPriority } from '@/lib/sort';
import { CATALOG_QUERY_EVENT } from '@/lib/nav-events';
import {
  buildAxes,
  cargoOptionsFor,
  headlineMetric,
  inRange,
  pickSpecs,
  type CargoOption,
  type FilterAxis,
} from '@/lib/filters';
import type { CategoryId, Equipment } from '@/lib/types';

/**
 * Разобрать фильтры из параметров адреса.
 *
 * Одна функция и для первой загрузки страницы, и для перехода по меню
 * на той же странице: правила должны совпадать, иначе ссылка из меню
 * покажет не то, что написано в её адресе.
 */
function readCatalogQuery(
  q: URLSearchParams,
  axes: FilterAxis[],
  equipment: Equipment[],
  cargoOptions: CargoOption[]
): {
  brand: string[];
  exact: number | null;
  selected: Record<string, string[]>;
  cargo: string[];
} {
  const rawExact = q.get('exact');
  const exactValue = rawExact != null ? Number(rawExact.replace(',', '.')) : null;
  const hasExact =
    exactValue != null &&
    Number.isFinite(exactValue) &&
    !!axes[0] &&
    equipment.some((e) => axes[0].value(e) === exactValue);

  const selected: Record<string, string[]> = {};
  for (const axis of axes) {
    /* Точный фильтр и диапазон по одной оси несовместимы: ссылка
       с ?exact= имеет приоритет. */
    if (hasExact && axis.id === axes[0]?.id) continue;
    /* Значений может быть несколько: ?range=small&range=mid */
    const values = q
      .getAll(axis.id)
      .filter((value) => axis.ranges.some((r) => r.id === value));
    /* Невалидный параметр из старой ссылки игнорируем, а не показываем
       пустой каталог без подсвеченного фильтра. */
    if (values.length) selected[axis.id] = [...new Set(values)];
  }

  return {
    brand: [...new Set(q.getAll('brand').filter(Boolean))],
    exact: hasExact ? exactValue : null,
    selected,
    cargo: [...new Set(q.getAll('cargo').filter((id) => cargoOptions.some((o) => o.id === id)))],
  };
}

/** Подписи карточки и фильтров — из CMS */
export interface CatalogLabels {
  badgeHit?: string;
  badgeNew?: string;
  btnOrder?: string;
  btnMore?: string;
  /** Шаблон alt-текста; {title} — название позиции */
  altText?: string;
  filterBrandAria?: string;
  /** Видимая подпись группы брендов */
  filterBrand?: string;
  filterRangeAria?: string;
  allBrands?: string;
  emptyTitle?: string;
  emptyText?: string;
  reset?: string;
  unitSale?: string;
  unitRent?: string;
  /** Группа «Тип груза» у манипуляторов */
  cargoTitle?: string;
  cargoAll?: string;
  /** Подписи типов груза; id связывает подпись с логикой подбора */
  cargoOptions?: { id: string; label: string }[];
}

/** Стрелка у выпадающего списка фильтра */
function SelectChevron() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M4 6l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Выпадающий список с множественным выбором (чекбоксы). */
function FilterSelect({
  label,
  allLabel,
  options,
  selected,
  onChange,
  wide,
  exactOption,
  groupLabel,
}: {
  label: string;
  allLabel: string;
  options: { id: string; label: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** «Тип груза» — длинные подписи, нужна ширина больше */
  wide?: boolean;
  /** Взаимоисключающий вариант: точное значение из меню (?exact=16) */
  exactOption?: { label: string; checked: boolean; onToggle: (checked: boolean) => void };
  /** Имя группы для скринридеров (из CMS) */
  groupLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  /* Закрываем по клику вне списка и по Esc — как у обычного селекта. */
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const summary = (() => {
    if (exactOption?.checked) return exactOption.label;
    if (selected.length === 0) return allLabel;
    return options
      .filter((o) => selected.includes(o.id))
      .map((o) => o.label)
      .join(', ');
  })();
  const isActive = selected.length > 0 || !!exactOption?.checked;

  return (
    <div
      className={`fselect${wide ? ' fselect--wide' : ''}${open ? ' fselect--open' : ''}`}
      ref={root}
    >
      <span className="fselect__label">{label}</span>
      <button
        type="button"
        ref={button}
        className={`fselect__btn${isActive ? ' is-active' : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`${label}: ${summary}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fselect__value">{summary}</span>
        <SelectChevron />
      </button>
      {open && (
        <div className="fselect__panel" role="group" aria-label={groupLabel ?? label}>
          <label className="fselect__option">
            <input
              type="checkbox"
              checked={selected.length === 0 && !exactOption?.checked}
              onChange={() => onChange([])}
            />
            <span>{allLabel}</span>
          </label>
          {exactOption && (
            <label className="fselect__option">
              <input
                type="checkbox"
                checked={exactOption.checked}
                onChange={(e) => exactOption.onToggle(e.target.checked)}
              />
              <span>{exactOption.label}</span>
            </label>
          )}
          {options.map((o) => (
            <label className="fselect__option" key={o.id}>
              <input
                type="checkbox"
                checked={selected.includes(o.id)}
                onChange={(e) => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(o.id);
                  else next.delete(o.id);
                  onChange([...next]);
                }}
              />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function Card({ item, labels = {} }: { item: Equipment; labels?: CatalogLabels }) {
  const isHit = item.power === 60 || item.power === 100;
  const metric = headlineMetric(item);
  /* Продажа б/у — это не аренда: заказать и рассчитать тут нечего */
  const isUsed = item.category === 'used';
  /* Три ключевые характеристики — из ТТХ позиции, а не из заглушек */
  const specs = pickSpecs(item);
  const unit = labels.unitSale || '/шт.';
  /* alt из CMS — если у позиции нет своего описания фото */
  const alt =
    item.imageAlt ||
    (labels.altText || '{title} — аренда').replace('{title}', item.title);

  return (
    <article className="card">
      {/* Вся карточка — ссылка на страницу позиции.
          Кнопки вынесены из ссылки: вложенные <a> недопустимы,
          а так клик по фото, заголовку и характеристикам
          открывает товар, и кнопки продолжают работать. */}
      <Link className="card__cover" href={`/${item.slug}`}>
        <div className="card__media">
          {!isUsed && (
            <span
              className={`card__tag${isHit ? ' card__tag--hot' : ''}${item.isNew && !isHit ? ' card__tag--new' : ''}`}
            >
              {isHit
                ? labels.badgeHit || 'Хит аренды'
                : item.isNew
                  ? labels.badgeNew || 'Новинка'
                  : metric
                    ? `${metric.value} ${metric.unit}`
                    : item.categoryLabel}
            </span>
          )}
          {item.image ? (
            <CmsImage
              image={item.image}
              alt={alt}
              width={400}
              height={300}
            />
          ) : (
            <MediaPlaceholder kind="product" title={item.model} subtitle={item.categoryLabel} />
          )}
        </div>

        <div className="card__info">
          <h3 className="card__title">{item.title}</h3>
          <p className="card__model">{item.model}</p>

          <ul className="card__specs">
            {specs.map((s) => (
              <li key={s.label}>
                <span>{s.label}</span>
                <b>{s.value}</b>
              </li>
            ))}
          </ul>
        </div>
      </Link>

      <div className="card__body">
        {item.price && item.price.value > 0 && (
          <div className="card__price">
            <span className="card__price-val">
              {money(item.price.value)} ₽
              {/* Продажа — цена разовая, а не за сутки */}
              {!isUsed && <small>{item.price.unit || labels.unitRent || '/сутки'}</small>}
              {isUsed && <small>{unit}</small>}
            </span>
          </div>
        )}

        <div className="card__actions">
          {!isUsed && (
            <Link
              className="btn btn--sm"
              href={`/?model=${encodeURIComponent(item.model)}&kw=${item.power ?? ''}&cat=${item.category}#lead`}
            >
              {labels.btnOrder || 'Заказать'}
            </Link>
          )}
          <Link className="btn btn--outline btn--sm" href={`/${item.slug}`}>
            {labels.btnMore || 'Подробнее'}
          </Link>
        </div>
      </div>
    </article>
  );
}

export default function CatalogGrid({
  equipment,
  limit,
  showFilters = true,
  category,
  labels = {},
}: {
  equipment: Equipment[];
  /** Сколько карточек показать (витрина на главной) */
  limit?: number;
  showFilters?: boolean;
  /** Категория каталога — от неё зависит ось фильтра */
  category?: CategoryId;
  /** Подписи из CMS */
  labels?: CatalogLabels;
}) {
  /* Выбранные диапазоны по каждой оси: 'range', 'pressure', 'boom', 'board'.
     Внутри оси выбор множественный — можно взять несколько диапазонов. */
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [brand, setBrand] = useState<string[]>([]);
  /* Выбранные типы груза — только у манипуляторов */
  const [cargo, setCargo] = useState<string[]>([]);
  /* Точная мощность из третьего уровня меню: ?exact=9.
     Отдельно от диапазонов, чтобы не менять привычные чипы фильтра. */
  const [exact, setExact] = useState<number | null>(null);

  /* Оси фильтра — свои для каждой категории */
  const axes = useMemo(() => buildAxes(category, equipment), [category, equipment]);

  /* Типы груза: id и условие подбора — в коде, подписи — из CMS */
  const cargoOptions = useMemo<CargoOption[]>(() => {
    const options = cargoOptionsFor(category);
    if (!options.length) return options;
    const cmsLabels = new Map((labels.cargoOptions ?? []).map((o) => [o.id, o.label]));
    return options.map((o) => ({ ...o, label: cmsLabels.get(o.id) ?? o.label }));
  }, [category, labels.cargoOptions]);

  /* Фильтры можно задать ссылкой: /arendageneratorov?range=mid
     Так пункты меню «до 50 кВт», «60–200 кВт» ведут сразу к нужной
     группе моделей, а ссылку можно отправить клиенту. */
  useEffect(() => {
    const next = readCatalogQuery(
      new URLSearchParams(window.location.search),
      axes,
      equipment,
      cargoOptions
    );
    setBrand(next.brand);
    setExact(next.exact);
    setSelected(next.selected);
    setCargo(next.cargo);
    // Читаем адрес один раз при загрузке страницы.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Переход по меню на той же странице каталога: Next не перемонтирует
     компонент, поэтому фильтры (диапазон, точная мощность, бренд, груз)
     приходят событием от ссылки, а не только из адресной строки. */
  useEffect(() => {
    const onQuery = (e: Event) => {
      const params = (e as CustomEvent<{ params?: Record<string, string> }>).detail?.params;
      if (!params) return;
      const next = readCatalogQuery(
        new URLSearchParams(params),
        axes,
        equipment,
        cargoOptions
      );
      setBrand(next.brand);
      setExact(next.exact);
      setSelected(next.selected);
      setCargo(next.cargo);
    };
    window.addEventListener(CATALOG_QUERY_EVENT, onQuery);
    return () => window.removeEventListener(CATALOG_QUERY_EVENT, onQuery);
  }, [axes, equipment, cargoOptions]);

  /* Держим адрес в актуальном состоянии, чтобы фильтром можно было
     поделиться и чтобы работала кнопка «назад» после перехода по ссылке. */
  const syncUrl = (
    nextBrand: string[],
    nextSelected: Record<string, string[]>,
    nextCargo: string[],
    nextExact: number | null
  ) => {
    const q = new URLSearchParams(window.location.search);
    q.delete('brand');
    for (const b of nextBrand) q.append('brand', b);
    for (const axis of axes) {
      q.delete(axis.id);
      for (const value of nextSelected[axis.id] ?? []) q.append(axis.id, value);
    }
    q.delete('cargo');
    for (const c of nextCargo) q.append('cargo', c);
    if (nextExact != null) q.set('exact', String(nextExact));
    else q.delete('exact');
    const search = q.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`
    );
  };

  const chooseRanges = (axisId: string, next: string[]) => {
    const updated = { ...selected, [axisId]: next };
    setSelected(updated);
    /* Выбор диапазона по основной оси снимает точный фильтр */
    const keepExact = axisId === axes[0]?.id ? null : exact;
    setExact(keepExact);
    syncUrl(brand, updated, cargo, keepExact);
  };

  const chooseBrands = (next: string[]) => {
    setBrand(next);
    syncUrl(next, selected, cargo, exact);
  };

  const chooseCargoes = (next: string[]) => {
    setCargo(next);
    syncUrl(brand, selected, next, exact);
  };

  const chooseExact = (next: number | null) => {
    setExact(next);
    const updated = { ...selected };
    if (axes[0]) updated[axes[0].id] = [];
    setSelected(updated);
    syncUrl(brand, updated, cargo, next);
  };

  const resetFilters = () => {
    setBrand([]);
    setSelected({});
    setCargo([]);
    setExact(null);
    syncUrl([], {}, [], null);
  };

  const brands = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of equipment) if (e.brand) m.set(e.brand, (m.get(e.brand) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [equipment]);

  /* Есть ли активные условия — от этого зависит кнопка сброса. */
  const hasFilters =
    brand.length > 0 ||
    exact != null ||
    cargo.length > 0 ||
    Object.values(selected).some((values) => values.length > 0);

  /* Если выбранный диапазон исчез (сменилась категория) — сбрасываем */
  useEffect(() => {
    setSelected((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [axisId, values] of Object.entries(prev)) {
        if (!values.length) continue;
        const axis = axes.find((a) => a.id === axisId);
        const kept = axis
          ? values.filter((value) => axis.ranges.some((r) => r.id === value))
          : [];
        if (kept.length !== values.length) {
          next[axisId] = kept;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [axes]);

  /* Если выбранный тип груза пропал (сменилась категория) — сбрасываем */
  useEffect(() => {
    setCargo((prev) => {
      const kept = prev.filter((id) => cargoOptions.some((o) => o.id === id));
      return kept.length === prev.length ? prev : kept;
    });
  }, [cargoOptions]);

  /* Если точного значения больше нет в каталоге — снимаем фильтр */
  useEffect(() => {
    setExact((prev) => {
      if (prev == null) return prev;
      const axis = axes[0];
      if (!axis) return null;
      return equipment.some((e) => axis.value(e) === prev) ? prev : null;
    });
  }, [axes, equipment]);

  const shown = useMemo(() => {
    let list = sortByPriority(equipment);
    if (brand.length > 0) list = list.filter((e) => e.brand != null && brand.includes(e.brand));

    /* Условия по разным осям складываются: производительность И давление,
       грузоподъёмность И вылет стрелы И борт. Внутри оси значения
       объединяются по «ИЛИ»: выбрано несколько диапазонов — подходит любой. */
    for (const axis of axes) {
      const values = selected[axis.id] ?? [];
      if (values.length === 0) continue;
      const ranges = axis.ranges.filter((r) => values.includes(r.id));
      if (ranges.length === 0) continue;
      list = list.filter((e) => ranges.some((r) => inRange(axis.value(e), r)));
    }

    /* Точная мощность/производительность из третьего уровня меню */
    if (exact != null && axes[0]) {
      list = list.filter((e) => axes[0].value(e) === exact);
    }

    /* Тип груза — отдельное условие: позиция должна уметь перевезти
       хотя бы один из выбранных грузов. */
    if (cargo.length > 0) {
      const options = cargoOptions.filter((o) => cargo.includes(o.id));
      if (options.length > 0) list = list.filter((e) => options.some((o) => o.match(e)));
    }

    return limit ? list.slice(0, limit) : list;
  }, [equipment, selected, brand, limit, axes, cargo, cargoOptions, exact]);

  const rangeAria = (title: string) =>
    (labels.filterRangeAria || 'Фильтр: {title}').replace('{title}', title);

  return (
    <>
      {showFilters && (
        <div className="filterbar">
          <div className="filterbar__panel" id="catalog-filters">
            {/* Компактные выпадающие списки: каждая ось — одной строкой,
                панель не растягивается по высоте. */}
            {axes
              .filter((axis) => axis.ranges.length > 0)
              .map((axis) => {
                const isMain = axis.id === axes[0]?.id;
                return (
                  <FilterSelect
                    key={axis.id}
                    label={axis.title}
                    groupLabel={rangeAria(axis.title)}
                    allLabel={axis.allLabel}
                    options={axis.ranges.map((r) => ({ id: r.id, label: r.label }))}
                    selected={selected[axis.id] ?? []}
                    onChange={(next) => chooseRanges(axis.id, next)}
                    exactOption={
                      isMain && exact != null
                        ? {
                            label: `${String(exact).replace('.', ',')} ${axis.unit}`,
                            checked: true,
                            onToggle: () => chooseExact(null),
                          }
                        : undefined
                    }
                  />
                );
              })}

            {cargoOptions.length > 0 && (
              <FilterSelect
                label={labels.cargoTitle || 'Тип груза'}
                allLabel={labels.cargoAll || 'Любой груз'}
                options={cargoOptions.map((o) => ({ id: o.id, label: o.label }))}
                selected={cargo}
                onChange={chooseCargoes}
                wide
              />
            )}

            {brands.length > 0 && (
              <FilterSelect
                label={labels.filterBrand || 'Бренд'}
                groupLabel={labels.filterBrandAria || 'Фильтр по бренду'}
                allLabel={labels.allBrands || 'Все бренды'}
                options={brands.map(([b, n]) => ({ id: b, label: `${b} (${n})` }))}
                selected={brand}
                onChange={chooseBrands}
              />
            )}

            <div className="filterbar__meta">
              {hasFilters && (
                <button
                  type="button"
                  className="filterbar__reset"
                  onClick={resetFilters}
                >
                  {labels.reset || 'Сбросить фильтры'}
                </button>
              )}
              <p className="filterbar__count">{modelsLabel(shown.length)}</p>
            </div>
          </div>
        </div>
      )}

      {/* Б/у — две позиции с длинными названиями. Шире карточка
          позволяет показать название целиком в одну строку. */}
      <div className={`cards${category === 'used' ? ' cards--used' : ''}`}>
        {shown.map((e) => (
          <Card item={e} key={e.slug} labels={labels} />
        ))}
      </div>

      {shown.length === 0 && (
        <div className="empty">
          <p className="empty__title">{labels.emptyTitle || 'По этим условиям ничего не нашлось'}</p>
          <p className="empty__text">
            {labels.emptyText ||
              'Попробуйте снять фильтр по бренду или выбрать другой диапазон.'}
          </p>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={resetFilters}
          >
            {labels.reset || 'Сбросить фильтры'}
          </button>
        </div>
      )}
    </>
  );
}
