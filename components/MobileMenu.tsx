'use client';

/**
 * Мобильное меню — «островок» (client component).
 * Вся остальная шапка рендерится на сервере и не гидратируется.
 *
 * Панель выносится в портал на <body> по важной причине:
 * шапка липкая и с backdrop-filter, а такой элемент становится
 * containing block для position: fixed. Из-за этого меню с
 * position: fixed растягивалось не на экран, а на высоту шапки
 * (68 px) и не раскрывалось. В портале фиксированное позиционирование
 * считается от окна, и панель всегда поверх всего сайта.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { announceCatalogQuery } from '@/lib/nav-events';
import { IconClose, IconMenu } from './icons';

type MobileChildLink = { href: string; label: string; note?: string | null };

type MobileLink = {
  href: string;
  label: string;
  note?: string | null;
  section?: string | null;
  children?: MobileChildLink[] | null;
};

/** Сгруппировать пункты по `section`, сохранив порядок появления. */
function groupBySection(items: MobileLink[]): { section: string | null; items: MobileLink[] }[] {
  const groups: { section: string | null; items: MobileLink[] }[] = [];
  const index = new Map<string, number>();
  for (const item of items) {
    const section = item.section?.trim() || null;
    const key = section ?? '';
    let at = index.get(key);
    if (at === undefined) {
      at = groups.length;
      index.set(key, at);
      groups.push({ section, items: [] });
    }
    groups[at].items.push(item);
  }
  return groups;
}

export default function MobileMenu({
  nav,
  tech,
  phone,
  phoneRaw,
  labels,
}: {
  nav: { href: string; label: string }[];
  tech?: MobileLink[];
  phone: string;
  phoneRaw: string;
  /** Подписи из CMS */
  labels?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  /** Какой пункт третьего уровня раскрыт (по адресу родителя) */
  const [expanded, setExpanded] = useState<string | null>(null);

  const t = (key: string, fallback: string) => labels?.[key] || fallback;

  /* Портал можно создать только в браузере */
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    document.body.dataset.scrollLock = open ? 'true' : 'false';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.dataset.scrollLock = 'false';
    };
  }, [open]);

  const panel = (
    <div className="mnav" id="mnav" data-open={String(open)}>
      <div className="mnav__overlay" onClick={() => setOpen(false)} />
      <div
        className="mnav__panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('ariaLabel', 'Меню сайта')}
      >
        <div className="mnav__head">
          <span className="mnav__title">{t('title', 'Меню')}</span>
          <button
            className="mnav__close"
            type="button"
            aria-label={t('closeAria', 'Закрыть меню')}
            onClick={() => setOpen(false)}
          >
            <IconClose />
          </button>
        </div>

        <ul className="mnav__list">
          {nav.map((n) => (
            <li key={n.href}>
              <Link href={n.href} onClick={() => setOpen(false)}>
                {n.label}
                <span aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>

        {/* Остальная техника и услуги — отдельным блоком, сгруппированным
            по секциям, как выпадающее меню на десктопе */}
        {tech && tech.length > 0 && (
          <>
            <p className="mnav__title" style={{ marginTop: 18 }}>
              {t('techTitle', 'Другая техника и услуги')}
            </p>
            {groupBySection(tech).map((group, i) => (
              <div className="mnav__group" key={group.section ?? `g-${i}`}>
                {group.section && (
                  <p className="mnav__subtitle">{group.section}</p>
                )}
                <ul className="mnav__list mnav__list--sub">
                  {group.items.map((item) => {
                    const children = item.children ?? [];
                    const isOpen = expanded === item.href;
                    /* Длинный список мощностей — в два столбца с ровным
                       количеством, как в десктопном меню. */
                    const twoCols = children.length > 10;
                    const rows = twoCols ? Math.ceil(children.length / 2) : 0;

                    if (!children.length) {
                      return (
                        <li key={item.href}>
                          <Link href={item.href} onClick={() => setOpen(false)}>
                            {item.label}
                            <span aria-hidden="true">›</span>
                          </Link>
                        </li>
                      );
                    }

                    return (
                      <li key={item.href} className="mnav__item">
                        <div className="mnav__row">
                          <Link
                            href={item.href}
                            onClick={() => {
                              announceCatalogQuery(item.href);
                              setOpen(false);
                            }}
                          >
                            {item.label}
                          </Link>
                          <button
                            type="button"
                            className="mnav__toggle"
                            aria-expanded={isOpen}
                            aria-label={
                              isOpen
                                ? `Свернуть: ${item.label}`
                                : `Показать мощности: ${item.label}`
                            }
                            onClick={() => setExpanded(isOpen ? null : item.href)}
                          >
                            <span aria-hidden="true">›</span>
                          </button>
                        </div>

                        {isOpen && (
                          <ul
                            className={`mnav__list mnav__list--deep${twoCols ? ' mnav__list--deep--two' : ''}`}
                            style={
                              twoCols
                                ? { gridTemplateRows: `repeat(${rows}, auto)` }
                                : undefined
                            }
                          >
                            {children.map((child) => (
                              <li key={child.href}>
                                <Link
                                  href={child.href}
                                  onClick={() => {
                                    announceCatalogQuery(child.href);
                                    setOpen(false);
                                  }}
                                >
                                  <span>
                                    {child.label}
                                    {child.note && (
                                      <span className="mnav__deep-note">{child.note}</span>
                                    )}
                                  </span>
                                  <span aria-hidden="true">›</span>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </>
        )}

        <div className="mnav__foot">
          <a className="btn btn--block" href={`tel:${phoneRaw}`}>
            {t('callLabel', `Позвонить ${phone}`)}
          </a>
          <Link className="btn btn--outline btn--block" href="/#lead" onClick={() => setOpen(false)}>
            {t('calcLabel', 'Рассчитать стоимость')}
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button
        className="burger"
        type="button"
        aria-label={t('openAria', 'Открыть меню')}
        aria-expanded={open}
        aria-controls="mnav"
        data-mnav-open
        onClick={() => setOpen(true)}
      >
        <IconMenu />
      </button>

      {/* Панель — в портал на body, чтобы быть поверх всего сайта */}
      {mounted && createPortal(panel, document.body)}
    </>
  );
}
