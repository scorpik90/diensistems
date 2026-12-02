/**
 * Связь меню с каталогом.
 *
 * Ссылка меню с фильтром (`?range=…`, `?exact=…`, `?cargo=…`) может
 * вести на ту же страницу каталога. Next.js в этом случае не
 * перемонтирует CatalogGrid, и фильтр из адресной строки сам не
 * применится. Поэтому ссылка заранее сообщает каталогу параметры
 * событием. На другую страницу событие не отправляем — там каталог
 * прочитает адрес при загрузке.
 */
export const CATALOG_QUERY_EVENT = 'catalog:query';

export function announceCatalogQuery(href: string): void {
  if (typeof window === 'undefined') return;
  const url = new URL(href, window.location.origin);
  if (url.pathname !== window.location.pathname) return;

  const params: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    params[key] = value;
  });
  if (!Object.keys(params).length) return;

  window.dispatchEvent(
    new CustomEvent<{ params: Record<string, string> }>(CATALOG_QUERY_EVENT, {
      detail: { params },
    })
  );
}
