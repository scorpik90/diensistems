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
import { useEffect, useMemo, useState } from 'react';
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
  type FilterRange,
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
  brand: string | null;
  exact: number | null;
  selected: Record<string, string | null>;
  cargo: string | null;
} {
  const rawExact = q.get('exact');
  const exactValue = rawExact != null ? Number(rawExact.replace(',', '.')) : null;
  const hasExact =
    exactValue != null &&
    Number.isFinite(exactValue) &&
    !!axes[0] &&
    equipment.some((e) => axes[0].value(e) === exactValue);

  const selected: Record<string, string | null> = {};
  for (const axis of axes) {
    /* Точный фильтр и диапазон по одной оси несовместимы: ссылка
       с ?exact= имеет приоритет. */
    if (hasExact && axis.id === axes[0]?.id) continue;
    const value = q.get(axis.id);
    /* Невалидный параметр из старой ссылки игнорируем, а не показываем
       пустой каталог без подсвеченного фильтра. */
    if (value && axis.ranges.some((r) => r.id === value)) selected[axis.id] = value;
  }

  const c = q.get('cargo');
  return {
    brand: q.get('brand'),
    exact: hasExact ? exactValue : null,
    selected,
    cargo: c && cargoOptions.some((o) => o.id === c) ? c : null,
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
  /** Кнопка свёрнутого блока фильтров */
  filters?: string;
  /** Подпись, когда фильтры не выбраны */
  allParams?: string;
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
  /* Выбранный диапазон по каждой оси: 'range', 'pressure', 'boom', 'board' */
  const [selected, setSelected] = useState<Record<string, string | null>>({});
  const [brand, setBrand] = useState<string | null>(null);
  /* Выбранный тип груза — только у манипуляторов */
  const [cargo, setCargo] = useState<string | null>(null);
  /* Точная мощность из третьего уровня меню: ?exact=9.
     Отдельно от диапазонов, чтобы не менять привычные чипы фильтра. */
  const [exact, setExact] = useState<number | null>(null);
  /* Фильтры свёрнуты по умолчанию: в строке видно только выбранное. */
  const [filtersOpen, setFiltersOpen] = useState(false);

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
    nextBrand: string | null,
    nextSelected: Record<string, string | null>,
    nextCargo: string | null,
    nextExact: number | null
  ) => {
    const q = new URLSearchParams(window.location.search);
    if (nextBrand) q.set('brand', nextBrand);
    else q.delete('brand');
    for (const axis of axes) {
      const value = nextSelected[axis.id];
      if (value) q.set(axis.id, value);
      else q.delete(axis.id);
    }
    if (nextCargo) q.set('cargo', nextCargo);
    else q.delete('cargo');
    if (nextExact != null) q.set('exact', String(nextExact));
    else q.delete('exact');
    const search = q.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`
    );
  };

  const chooseRange = (axisId: string, next: string | null) => {
    const updated = { ...selected, [axisId]: next };
    setSelected(updated);
    /* Выбор диапазона по основной оси снимает точный фильтр */
    const keepExact = axisId === axes[0]?.id ? null : exact;
    setExact(keepExact);
    syncUrl(brand, updated, cargo, keepExact);
  };

  const chooseBrand = (next: string | null) => {
    setBrand(next);
    syncUrl(next, selected, cargo, exact);
  };

  const chooseCargo = (next: string | null) => {
    setCargo(next);
    syncUrl(brand, selected, next, exact);
  };

  const chooseExact = (next: number | null) => {
    setExact(next);
    const updated = { ...selected };
    if (axes[0]) updated[axes[0].id] = null;
    setSelected(updated);
    syncUrl(brand, updated, cargo, next);
  };

  const resetFilters = () => {
    setBrand(null);
    setSelected({});
    setCargo(null);
    setExact(null);
    syncUrl(null, {}, null, null);
  };

  const brands = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of equipment) if (e.brand) m.set(e.brand, (m.get(e.brand) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [equipment]);

  /* Выбранные фильтры — для свёрнутой строки: пользователь видит,
     что именно сейчас отфильтровано, не раскрывая панель. */
  const activeFilters: string[] = [];
  for (const axis of axes) {
    const value = selected[axis.id];
    if (!value) continue;
    const range = axis.ranges.find((r) => r.id === value);
    if (range) activeFilters.push(`${axis.title}: ${range.label}`);
  }
  if (exact != null && axes[0]) {
    activeFilters.push(`${axes[0].title}: ${exact} ${axes[0].unit}`);
  }
  if (cargo) {
    const option = cargoOptions.find((o) => o.id === cargo);
    if (option) activeFilters.push(`${labels.cargoTitle || 'Груз'}: ${option.label}`);
  }
  if (brand) {
    activeFilters.push(`${labels.filterBrand || 'Бренд'}: ${brand}`);
  }

  /* Если выбранный диапазон исчез (сменилась категория) — сбрасываем */
  useEffect(() => {
    setSelected((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [axisId, value] of Object.entries(prev)) {
        if (!value) continue;
        const axis = axes.find((a) => a.id === axisId);
        if (!axis || !axis.ranges.some((r) => r.id === value)) {
          next[axisId] = null;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [axes]);

  /* Если выбранный тип груза пропал (сменилась категория) — сбрасываем */
  useEffect(() => {
    setCargo((prev) =>
      prev && !cargoOptions.some((o) => o.id === prev) ? null : prev
    );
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
    if (brand) list = list.filter((e) => e.brand === brand);

    /* Условия по разным осям складываются: производительность И давление,
       грузоподъёмность И вылет стрелы И борт. */
    for (const axis of axes) {
      const value = selected[axis.id];
      if (!value) continue;
      const range: FilterRange | null =
        axis.ranges.find((r) => r.id === value) ?? null;
      if (!range) continue;
      list = list.filter((e) => inRange(axis.value(e), range));
    }

    /* Точная мощность/производительность из третьего уровня меню */
    if (exact != null && axes[0]) {
      list = list.filter((e) => axes[0].value(e) === exact);
    }

    /* Тип груза — отдельное условие: позиция должна уметь перевезти
       именно этот груз по грузоподъёмности и длине борта. */
    if (cargo) {
      const option = cargoOptions.find((o) => o.id === cargo);
      if (option) list = list.filter(option.match);
    }

    return limit ? list.slice(0, limit) : list;
  }, [equipment, selected, brand, limit, axes, cargo, cargoOptions, exact]);

  const rangeAria = (title: string) =>
    (labels.filterRangeAria || 'Фильтр: {title}').replace('{title}', title);

  return (
    <>
      {showFilters && (
        <div className={`filterbar${filtersOpen ? ' filterbar--open' : ''}`}>
          <div className="filterbar__bar">
            <button
              type="button"
              className="filterbar__toggle"
              aria-expanded={filtersOpen}
              aria-controls="catalog-filters"
              onClick={() => setFiltersOpen((v) => !v)}
            >
              {labels.filters || 'Фильтры'}
              {activeFilters.length > 0 && (
                <span className="filterbar__badge">{activeFilters.length}</span>
              )}
              <svg
                className="filterbar__chev"
                viewBox="0 0 16 16"
                width="14"
                height="14"
                aria-hidden="true"
              >
                <path
                  d="M4 6l4 4 4-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <div className="filterbar__active">
              {activeFilters.length === 0 ? (
                <span className="filterbar__active-empty">
                  {labels.allParams || 'Все параметры'}
                </span>
              ) : (
                activeFilters.map((f) => (
                  <span className="filterbar__active-item" key={f}>
                    {f}
                  </span>
                ))
              )}
            </div>
            <p className="filterbar__count">{modelsLabel(shown.length)}</p>
          </div>
          <div className="filterbar__panel" id="catalog-filters" hidden={!filtersOpen}>
          {axes
            .filter((axis) => axis.ranges.length > 0)
            .map((axis) => (
              <div
                className="filterbar__group"
                key={axis.id}
                role="group"
                aria-label={rangeAria(axis.title)}
              >
                <span className="filterbar__label" aria-hidden="true">
                  {axis.title}
                </span>
                <div className="filterbar__chips">
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={!selected[axis.id] && !(exact != null && axis.id === axes[0]?.id)}
                    onClick={() => chooseRange(axis.id, null)}
                  >
                    {axis.allLabel}
                  </button>
                  {exact != null && axis.id === axes[0]?.id && (
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={true}
                      title="Сбросить точный фильтр"
                      onClick={() => chooseExact(null)}
                    >
                      {String(exact).replace('.', ',')} {axis.unit}
                    </button>
                  )}
                  {axis.ranges.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="chip"
                      aria-pressed={selected[axis.id] === r.id}
                      onClick={() =>
                        chooseRange(axis.id, selected[axis.id] === r.id ? null : r.id)
                      }
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

          {cargoOptions.length > 0 && (
            <div
              className="filterbar__group"
              role="group"
              aria-label={labels.cargoTitle || 'Тип груза'}
            >
              <span className="filterbar__label" aria-hidden="true">
                {labels.cargoTitle || 'Тип груза'}
              </span>
              <div className="filterbar__chips">
                <button
                  type="button"
                  className="chip"
                  aria-pressed={!cargo}
                  onClick={() => chooseCargo(null)}
                >
                  {labels.cargoAll || 'Любой груз'}
                </button>
                {cargoOptions.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className="chip"
                    aria-pressed={cargo === o.id}
                    onClick={() => chooseCargo(cargo === o.id ? null : o.id)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {brands.length > 0 && (
            <div
              className="filterbar__group"
              role="group"
              aria-label={labels.filterBrandAria || 'Фильтр по бренду'}
            >
              <span className="filterbar__label" aria-hidden="true">
                {labels.filterBrand || 'Бренд'}
              </span>
              <div className="filterbar__chips">
                <button
                  type="button"
                  className="chip"
                  aria-pressed={brand === null}
                  onClick={() => chooseBrand(null)}
                >
                  {labels.allBrands || 'Все бренды'}
                </button>
                {brands.map(([b, n]) => (
                  <button
                    key={b}
                    type="button"
                    className="chip"
                    aria-pressed={brand === b}
                    onClick={() => chooseBrand(brand === b ? null : b)}
                  >
                    {b} <span className="chip__count">{n}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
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
