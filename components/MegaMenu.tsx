'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { announceCatalogQuery } from '@/lib/nav-events';

/**
 * Пункт меню с выпадающим списком.
 *
 * Открывается при наведении мышью и при фокусе с клавиатуры,
 * закрывается по Escape или при уходе курсора. Состояние хранится
 * в React, поэтому у ссылки корректные aria-expanded и aria-haspopup.
 *
 * Второй уровень сгруппирован по полю `section` из CMS: пункты идут
 * секциями с заголовками, а секции пакуются в колонки не длиннее
 * шести пунктов. Порядок секций — по первому пункту, порядок внутри —
 * порядок `order` из CMS (он уже применён в lib/content).
 */
interface MenuChildLink {
  href: string;
  label: string;
  note?: string | null;
}

interface MenuLink {
  href: string;
  label: string;
  note?: string | null;
  section?: string | null;
  /** Третий уровень: мощности каталога, посчитанные по данным CMS */
  children?: MenuChildLink[] | null;
}

interface MenuSection {
  section: string | null;
  links: MenuLink[];
}

/** В одной колонке выпадашки — не больше шести пунктов. */
const MAX_PER_COLUMN = 6;

/**
 * Разложить пункты по колонкам.
 *
 * Сначала пункты собираются в секции по `section`, затем секции пакуются
 * в колонки подряд: пока суммарно не набралось шести пунктов. Секция
 * не разрывается, если сама помещается в лимит; слишком длинная секция
 * режется на несколько колонок с повторением заголовка.
 */
function buildColumns(items: MenuLink[]): MenuSection[][] {
  const sections: MenuSection[] = [];
  const index = new Map<string, number>();
  for (const item of items) {
    const section = item.section?.trim() || null;
    const key = section ?? '';
    let at = index.get(key);
    if (at === undefined) {
      at = sections.length;
      index.set(key, at);
      sections.push({ section, links: [] });
    }
    sections[at].links.push(item);
  }

  const columns: MenuSection[][] = [];
  let current: MenuSection[] = [];
  let count = 0;
  const flush = () => {
    if (current.length) columns.push(current);
    current = [];
    count = 0;
  };

  for (const sec of sections) {
    if (sec.links.length > MAX_PER_COLUMN) {
      flush();
      for (let i = 0; i < sec.links.length; i += MAX_PER_COLUMN) {
        columns.push([
          { section: sec.section, links: sec.links.slice(i, i + MAX_PER_COLUMN) },
        ]);
      }
      continue;
    }
    if (count + sec.links.length > MAX_PER_COLUMN) flush();
    current.push(sec);
    count += sec.links.length;
  }
  flush();
  return columns;
}

export default function MegaMenu({
  label,
  href,
  items,
  active,
}: {
  label: string;
  href: string;
  items: MenuLink[];
  active?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Колонки не длиннее шести пунктов; внутри — секции с заголовками. */
  const columns = useMemo(() => buildColumns(items), [items]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  const show = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
  };

  /* Задержка на закрытие: даже если курсор на секунду вышел за
     пределы пункта, меню не захлопывается мгновенно. */
  const hide = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 220);
  };

  return (
    <div
      className="nav__item"
      ref={wrapRef}
      onMouseEnter={show}
      onMouseLeave={hide}
    >
      <Link
        href={href}
        className={`nav__link nav__link--drop${active === href ? ' nav__link--active' : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
        /* Фокус на пункте тоже раскрывает список — для клавиатуры */
        onFocus={show}
        onBlur={(e) => {
          if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node)) {
            hide();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            /* Фокус переносим в выпадающий список, но только после
               того, как он появился в DOM (иначе фокус не ставится) */
            requestAnimationFrame(() => {
              wrapRef.current?.querySelector<HTMLAnchorElement>('.nav__drop a')?.focus();
            });
          }
        }}
      >
        {label}
        <svg className="nav__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </Link>

      <div className="nav__drop" hidden={!open}>
        <div className="nav__drop-cols">
          {columns.map((sections, colIdx) => (
            <div className="nav__drop-col" key={`col-${colIdx}`}>
              {sections.map((sec, secIdx) => (
                <div
                  className="nav__drop-section"
                  key={`${sec.section ?? 'plain'}-${colIdx}-${secIdx}`}
                >
                  {sec.section && (
                    <p className="nav__drop-heading">{sec.section}</p>
                  )}
                  <ul className="nav__drop-list">
                    {sec.links.map((it, i) => {
                      const sub = it.children ?? [];
                      /* Больше десяти пунктов — раскладываем в два столбца
                         с ровным количеством: 16 → 8 + 8, 11 → 6 + 5.
                         grid-auto-flow: column заполняет столбцы сверху вниз. */
                      const twoCols = sub.length > 10;
                      const rows = twoCols ? Math.ceil(sub.length / 2) : 0;
                      return (
                        <li
                          key={`${it.href}-${i}`}
                          className={`nav__drop-item${sub.length ? ' nav__drop-item--sub' : ''}`}
                        >
                          <Link
                            href={it.href}
                            onClick={() => {
                              announceCatalogQuery(it.href);
                              setOpen(false);
                            }}
                            className={sub.length ? 'nav__drop-link nav__drop-link--sub' : undefined}
                          >
                            <span className="nav__drop-title">{it.label}</span>
                            {it.note && <span className="nav__drop-note">{it.note}</span>}
                            {sub.length > 0 && (
                              <svg
                                className="nav__sub-chev"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                aria-hidden="true"
                              >
                                <path d="m9 6 6 6-6 6" />
                              </svg>
                            )}
                          </Link>

                          {sub.length > 0 && (
                            <ul
                              className={`nav__sub${twoCols ? ' nav__sub--two' : ''}`}
                              style={
                                twoCols
                                  ? { gridTemplateRows: `repeat(${rows}, auto)` }
                                  : undefined
                              }
                            >
                              {sub.map((child, ci) => (
                                <li key={`${child.href}-${ci}`}>
                                  <Link
                                    href={child.href}
                                    onClick={() => {
                                      announceCatalogQuery(child.href);
                                      setOpen(false);
                                    }}
                                  >
                                    <span className="nav__sub-title">{child.label}</span>
                                    {child.note && (
                                      <span className="nav__sub-note">{child.note}</span>
                                    )}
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
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
