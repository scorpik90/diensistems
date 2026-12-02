import type { Core } from '@strapi/strapi';

/**
 * Коллекции, изменения в которых должны сразу попадать на сайт.
 *
 * Next.js держит страницы в ISR и кэширует запросы к Strapi под тегом `cms`.
 * После сохранения в этих коллекциях Strapi дёргает /api/revalidate сайта,
 * и правка (включая isActive = false в меню) видна без ожидания 60 секунд.
 */
const REVALIDATE_MODELS = [
  'api::menu-item.menu-item',
  'api::content-block.content-block',
  'api::page.page',
  'api::category.category',
  'api::site-setting.site-setting',
  'api::equipment-item.equipment-item',
];

export default {
  /**
   * An asynchronous register function that runs before
   * your application is initialized.
   *
   * This gives you an opportunity to extend code.
   */
  register(/* { strapi }: { strapi: Core.Strapi } */) {},

  /**
   * An asynchronous bootstrap function that runs before
   * your application gets started.
   *
   * This gives you an opportunity to set up your data model,
   * run jobs, or perform some special logic.
   */
  bootstrap({ strapi }: { strapi: Core.Strapi }) {
    const url = process.env.WEB_REVALIDATE_URL;
    const secret = process.env.REVALIDATE_SECRET;

    if (!url || !secret) {
      strapi.log.info(
        '[revalidate] WEB_REVALIDATE_URL или REVALIDATE_SECRET не заданы — ' +
          'автосброс кэша сайта выключен'
      );
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;

    /* Импорт контента меняет десятки записей подряд. Чтобы не слать
       столько же запросов на сайт, изменения склеиваются в один вызов. */
    const flush = async () => {
      timer = null;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-revalidate-secret': secret,
          },
          body: JSON.stringify({ secret, source: 'strapi' }),
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) {
          strapi.log.warn(`[revalidate] сайт ответил HTTP ${res.status}`);
        }
      } catch (e) {
        strapi.log.warn(`[revalidate] сайт недоступен: ${(e as Error).message}`);
      }
    };

    const schedule = () => {
      if (timer) return;
      timer = setTimeout(flush, 1500);
    };

    strapi.db.lifecycles.subscribe({
      models: REVALIDATE_MODELS,
      afterCreate: schedule,
      afterUpdate: schedule,
      afterDelete: schedule,
    });

    strapi.log.info('[revalidate] автосброс кэша сайта включён');
  },
};
