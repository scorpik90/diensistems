/**
 * Связь меню с каталогом.
 *
 * Ссылка третьего уровня с точным фильтром (`?exact=…`) может вести
 * на ту же страницу каталога. Next.js в этом случае не перемонтирует
 * CatalogGrid, и фильтр из адресной строки сам не применится.
 * Поэтому ссылка заранее сообщает каталогу точное значение событием.
 */
export const CATALOG_EXACT_EVENT = 'catalog:exact';

export function announceCatalogExact(href: string): void {
  if (typeof window === 'undefined' || !href.includes('?exact=')) return;
  const raw = new URL(href, window.location.origin).searchParams.get('exact');
  const value = raw != null ? Number(raw.replace(',', '.')) : NaN;
  if (!Number.isFinite(value)) return;
  window.dispatchEvent(
    new CustomEvent<{ value: number }>(CATALOG_EXACT_EVENT, { detail: { value } })
  );
}
