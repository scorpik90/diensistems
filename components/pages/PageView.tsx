import Link from 'next/link';
import { getCMS } from '@/lib/cms';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import { IconArrow, IconCheck } from '@/components/icons';
import MediaPlaceholder from '@/components/MediaPlaceholder';
import CmsImage from '@/components/CmsImage';
import CatalogGrid from '@/components/CatalogGrid';
import Faq from '@/components/Faq';
import PriceTableView from '@/components/pages/PriceTableView';
import { categoryContent } from '@/lib/category-content';
import { sanitizeHtml } from '@/lib/sanitize';
import { withCmsMedia } from '@/lib/media';
import { catalogTokens } from '@/lib/tokens';
import { money } from '@/lib/format';
import { SITE_URL, breadcrumbJsonLd, faqJsonLd, jsonLd } from '@/lib/seo';
import type { Content } from '@/lib/content';
import type { SiteSettings, StaticPage } from '@/lib/types';

/**
 * Вопросы и ответы из тела статической страницы.
 *
 * В ручных страницах (аудитории, документы) блок FAQ размечен как
 * «h3-вопрос + p-ответ». Отдельного поля в CMS для них нет, поэтому
 * вытаскиваем пары из уже очищенного bodyHtml, чтобы отдать FAQPage
 * в разметке для поисковиков и ИИ-ответов.
 */
function faqFromBody(html: string): { q: string; a: string }[] {
  const pairs: { q: string; a: string }[] = [];
  const re = /<h3[^>]*>([\s\S]*?)<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const clean = (s: string) =>
      s
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
    const q = clean(m[1]);
    const a = clean(m[2]);
    if (q && a) pairs.push({ q, a });
  }
  return pairs;
}

/**
 * Универсальная страница из CMS.
 *   kind 'catalog'  → сетка позиций категории
 *   kind 'price'    → таблицы прайс-листа
 *   kind 'cases'    → индекс кейсов
 *   kind 'articles' → индекс статей
 *   kind 'static'   → текст
 *
 * Все подписи приходят из CMS (коллекция «Текстовый блок»).
 */
export default async function PageView({
  page,
  settings,
  content,
}: {
  page: StaticPage;
  settings: SiteSettings;
  content: Content;
}) {
  const cms = getCMS();
  /* Посадочная страница ПЭС показывает живую таблицу посменного тарифа
     и ссылки на станции из каталога, поэтому данные грузим и для неё. */
  const isPesShift = page.slug === 'pes-na-smenu';
  const items = page.category
    ? await cms.getEquipmentByCategory(page.category)
    : isPesShift
      ? await cms.getEquipmentByCategory('pes')
      : [];
  const priceTables =
    page.kind === 'price' || isPesShift ? await cms.getPriceTables() : [];
  const cases = page.kind === 'cases' ? await cms.getCases() : [];
  const articles = page.kind === 'articles' ? await cms.getArticles() : [];
  const categories = await cms.getCategories();

  /* Подстановки: числа берутся из каталога этой категории */
  const tokens = page.category
    ? catalogTokens(items, page.category, settings)
    : catalogTokens([], 'generator', settings);

  /* Контент для SEO/GEO: краткий ответ, факты, вопросы */
  const cat = categoryContent(
    page.kind,
    page.slug,
    page.category,
    items,
    categories.find((c) => c.id === page.category) ?? null,
    settings,
    tokens
  );

  /* FAQ для статических страниц — из размеченных h3/p в bodyHtml. */
  const staticFaq = !page.category && page.bodyHtml ? faqFromBody(page.bodyHtml) : [];

  const b = content.o('catalog.main', tokens);
  const card = content.o('catalog.card', tokens);
  const cargo = content.o('catalog.cargo', tokens);
  const pes = content.o('pes.shift', tokens);
  const casesLabels = content.o('cases.main', tokens);
  const articlesLabels = content.o('articles.main', tokens);
  const crumbHome = content.s('global.breadcrumbHome', 'text', tokens) || 'Главная';

  /* ─── ПЭС на смену: живая таблица тарифа и ссылки на модели ───
     В тексте страницы стоит пустой слот <div id="pes-shift-data">.
     Разрезаем bodyHtml по нему, чтобы вставить данные из CMS и
     каталога в нужное место, а не дублировать блоки в конце страницы. */
  const PES_SLOT = '<div id="pes-shift-data"></div>';
  const rawBody = page.bodyHtml ?? '';
  const slotAt = isPesShift ? rawBody.indexOf(PES_SLOT) : -1;
  const bodyBefore = slotAt >= 0 ? rawBody.slice(0, slotAt) : rawBody;
  const bodyAfter = slotAt >= 0 ? rawBody.slice(slotAt + PES_SLOT.length) : '';

  const shiftPrices = items
    .map((e) => e.price?.value)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const shiftMin = shiftPrices.length ? Math.min(...shiftPrices) : null;
  const shiftMax = shiftPrices.length ? Math.max(...shiftPrices) : null;

  const eyebrow =
    page.kind === 'catalog'
      ? b.eyebrowCatalog
      : page.kind === 'price'
        ? b.eyebrowPrice
        : page.kind === 'cases'
          ? b.eyebrowCases
          : page.kind === 'articles'
            ? b.eyebrowArticles
            : b.eyebrowStatic;

  return (
    <>
      <SiteHeader settings={settings} content={content} tokens={tokens} active={page.slug} />

      <main id="main">
        <section className="section section--tight">
          <div className="container">
            <nav aria-label="Хлебные крошки">
              <ul className="crumbs">
                <li><Link href="/">{crumbHome}</Link></li>
                <li aria-hidden="true">/</li>
                <li aria-current="page">{page.title}</li>
              </ul>
            </nav>

            <div className="head">
              <span className="head__eyebrow">{eyebrow}</span>
              <h1 style={{ fontSize: 'clamp(1.75rem, 1.2rem + 2vw, 2.75rem)' }}>{page.title}</h1>
              {/* На страницах каталогов текст из legacy-описания повторял
                  то, что уже сказано в блоке «краткий ответ» ниже,
                  поэтому здесь он не выводится. */}
              {page.excerpt && page.kind !== 'catalog' && <p>{page.excerpt}</p>}
            </div>

            {/* ─── Каталог ─── */}
            {page.kind === 'catalog' && items.length > 0 && (
              <>
                {/* Краткий ответ + факты.
                    Первыми словами страницы — прямой ответ и конкретные
                    цифры: так выглядит цитирование в генеративной выдаче
                    (ЯндексGPT, Алиса, ChatGPT, Perplexity). */}
                {cat && (
                  <div className="answer">
                    <p className="answer__text">{cat.answer}</p>
                    <dl className="answer__facts">
                      {cat.facts.map((f) => (
                        <div key={f.label}>
                          <dt>{f.label}</dt>
                          <dd>{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                <h2 className="section__h2" id="catalog">
                  {b.h2Models}
                </h2>
                <CatalogGrid
                  equipment={items}
                  category={page.category}
                  labels={{
                    badgeHit: card.badgeHit as string,
                    badgeNew: card.badgeNew as string,
                    btnOrder: card.btnOrder as string,
                    btnMore: card.btnMore as string,
                    filterBrandAria: card.filterBrandAria as string,
                    filterBrand: card.filterBrand as string,
                    filterRangeAria: card.filterRangeAria as string,
                    allBrands: card.allBrands as string,
                    emptyTitle: card.emptyTitle as string,
                    emptyText: card.emptyText as string,
                    reset: card.reset as string,
                    cargoTitle: cargo.title as string,
                    cargoAll: cargo.all as string,
                    cargoOptions: (cargo.options ?? []) as { id: string; label: string }[],
                  }}
                />

                {/* Что входит в аренду — с конкретикой по условиям.
                    Состав зависит от тарифа, о чём и говорит сноска. */}
                {cat && cat.includes.length > 0 && (
                  <>
                    <h2 className="section__h2">{b.h2Includes}</h2>
                    <ul className="answer__includes">
                      {cat.includes.map((t) => (
                        <li key={t}>
                          <IconCheck />
                          {t}
                        </li>
                      ))}
                    </ul>
                    {cat.includesNote && <p className="answer__note">{cat.includesNote}</p>}
                  </>
                )}

                {/* Частые вопросы — источник быстрых ответов.
                    Используем тот же аккордеон, что на главной:
                    свои стили сломали бы его оформление. */}
                {cat && cat.faq.length > 0 && (
                  <>
                    <h2 className="section__h2">{b.h2Faq as string}</h2>
                    <Faq items={cat.faq} />
                  </>
                )}
              </>
            )}

            {/* ─── Прайс-лист ─── */}
            {page.kind === 'price' && (
              <>
                <h2 className="section__h2">{b.h2Prices}</h2>
                {priceTables.map((t) => (
                  <PriceTableView table={t} key={t.index} />
                ))}
              </>
            )}

            {/* ─── Кейсы ─── */}
            {page.kind === 'cases' && (
              <>
                <h2 className="section__h2">{b.h2Cases}</h2>
                <div className="cases">
                {cases.map((c) => {
                  return (
                  <Link className="case" href={`/${c.slug}`} key={c.slug}>
                    <div className="case__media">
                      {c.image ? (
                        <CmsImage
                          image={c.image}
                          alt={c.imageAlt || c.title}
                          width={400}
                          height={300}
                        />
                      ) : (
                        <MediaPlaceholder
                          kind="case"
                          title={c.title}
                          subtitle={casesLabels.placeholder as string}
                        />
                      )}
                    </div>
                    <div className="case__overlay" />
                    <div className="case__body">
                      {c.kW && <span className="case__meta">{c.kW} кВт</span>}
                      <h3 className="case__title">{c.title}</h3>
                      <span className="case__link">
                        {casesLabels.cta as string}
                        <IconArrow />
                      </span>
                    </div>
                  </Link>
                  );
                })}
                </div>
              </>
            )}

            {/* ─── Статьи ─── */}
            {page.kind === 'articles' && (
              <div className="articles">
                {articles.map((a) => (
                  <Link className="article-card" href={`/${a.slug}`} key={a.slug}>
                    <h2>{a.title}</h2>
                    <span className="case__link">
                      {articlesLabels.cta as string}
                      <IconArrow />
                    </span>
                  </Link>
                ))}
              </div>
            )}

            {/* ─── Текст ─── */}
            {rawBody && (
              <>
                {/* Заголовок раздела — нужен для структуры страницы
                    и для «быстрых ответов» поисковиков */}
                {(page.kind === 'price' ||
                  page.kind === 'cases' ||
                  page.kind === 'articles' ||
                  ['dostavka', 'prodazhatopliva', 'dopoborudovanie'].includes(page.slug)) && (
                  <h2 className="section__h2">
                    {page.kind === 'price'
                      ? b.h2Prices
                      : page.kind === 'cases'
                        ? b.h2Cases
                        : page.kind === 'articles'
                          ? b.h2Articles
                          : page.slug === 'dostavka'
                            ? b.h2Delivery
                            : page.slug === 'prodazhatopliva'
                              ? b.h2Fuel
                              : b.h2Noise}
                  </h2>
                )}
                {bodyBefore && (
                  <div
                    className="prose legacy-content"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(withCmsMedia(bodyBefore)) }}
                  />
                )}
              </>
            )}

            {/* ─── ПЭС на смену: живой тариф и ссылки на модели ─── */}
            {isPesShift && (
              <>
                {priceTables.some((t) => t.index === 1) && (
                  <>
                    <h2 className="section__h2" id="tariff">
                      {(pes.h2Tariff as string) || 'Тариф на смену 8 часов'}
                    </h2>
                    {priceTables
                      .filter((t) => t.index === 1)
                      .map((t) => (
                        <PriceTableView table={t} key={t.index} />
                      ))}
                    {pes.tariffNote && (
                      <p className="answer__note">{pes.tariffNote as string}</p>
                    )}
                  </>
                )}

                {items.length > 0 && (
                  <>
                    <h2 className="section__h2" id="models">
                      {(pes.h2Models as string) || 'ПЭС по мощности'}
                    </h2>
                    <ul className="pes-models">
                      {items.map((e) => (
                        <li key={e.slug}>
                          <Link href={`/${e.slug}`}>
                            <span>
                              {e.title.replace(
                                /^Аренда передвижной электростанции /,
                                'ПЭС '
                              )}
                            </span>
                            {e.price && e.price.value > 0 && (
                              <b>
                                {money(e.price.value)} ₽{e.price.unit}
                              </b>
                            )}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}

            {rawBody && bodyAfter && (
              <div
                className="prose legacy-content"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(withCmsMedia(bodyAfter)) }}
              />
            )}

            {/* Кнопка подбора есть только в каталогах аренды.
                В разделе продажи б/у техники расчёт аренды неуместен. */}
            {page.kind === 'catalog' && page.category !== 'used' && (
              <p style={{ marginTop: 28 }}>
                <Link className="btn btn--outline" href="/#lead">
                  {b.ctaCalc as string}
                  <IconArrow className="btn__icon" />
                </Link>
              </p>
            )}
          </div>
        </section>
      </main>

      <SiteFooter settings={settings} content={content} tokens={tokens} />

      {/* ─── Разметка для поисковиков и ИИ-ответов ─── */}
      <>
        {/* Список моделей с ценами — из него собираются
            расширенные сниппеты и карусели товаров */}
        {cat && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: jsonLd({
                '@context': 'https://schema.org',
                '@type': 'ItemList',
                name: `${page.title} — каталог`,
                numberOfItems: items.length,
                itemListElement: items.slice(0, 30).map((e, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  url: `${SITE_URL}/${e.slug}`,
                  name: e.title,
                })),
              }),
            }}
          />
        )}

        {/* ПЭС на смену: список моделей и услуга с диапазоном цен.
            Данные — из каталога и прайса CMS, без выдуманных значений. */}
        {isPesShift && items.length > 0 && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: jsonLd({
                '@context': 'https://schema.org',
                '@type': 'ItemList',
                name: `${page.title} — модели ПЭС`,
                numberOfItems: items.length,
                itemListElement: items.slice(0, 30).map((e, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  url: `${SITE_URL}/${e.slug}`,
                  name: e.title,
                })),
              }),
            }}
          />
        )}

        {isPesShift && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: jsonLd({
                '@context': 'https://schema.org',
                '@type': 'Service',
                name: page.title,
                serviceType: 'Аренда передвижных электростанций на смену',
                description: page.excerpt,
                areaServed: [
                  { '@type': 'City', name: 'Москва' },
                  { '@type': 'AdministrativeArea', name: 'Московская область' },
                ],
                provider: {
                  '@type': 'Organization',
                  name: settings.company,
                  telephone: settings.phone,
                  url: SITE_URL,
                },
                ...(shiftMin != null && shiftMax != null
                  ? {
                      offers: {
                        '@type': 'AggregateOffer',
                        priceCurrency: 'RUB',
                        lowPrice: shiftMin,
                        highPrice: shiftMax,
                        offerCount: items.length,
                        availability: 'https://schema.org/InStock',
                        url: `${SITE_URL}/${page.slug}`,
                      },
                    }
                  : {}),
              }),
            }}
          />
        )}

        {/* FAQPage — источник быстрых ответов (каталоги и ручные страницы) */}
        {(cat?.faq.length || staticFaq.length) > 0 && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: jsonLd(faqJsonLd(cat?.faq.length ? cat.faq : staticFaq)),
            }}
          />
        )}

        {/* Хлебные крошки — показывают структуру раздела */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLd(
              breadcrumbJsonLd([
                { name: crumbHome, url: '/' },
                { name: page.title, url: `/${page.slug}` },
              ])
            ),
          }}
        />
      </>
    </>
  );
}
