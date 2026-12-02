import { NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';

/**
 * On-demand сброс кэша сайта.
 *
 * Страницы живут в ISR (revalidate = 60), поэтому правка меню, текста или
 * публикация страницы в CMS проявлялись на сайте с задержкой до минуты.
 * Strapi после сохранения дёргает этот эндпоинт, и изменения видны сразу.
 *
 * Защита: запрос должен принести REVALIDATE_SECRET. Без него эндпоинт
 * отвечает 503/401 — иначе любой мог бы бесконечно сбрасывать кэш.
 *
 * Секрет принимается в заголовке `x-revalidate-secret`, в
 * `Authorization: Bearer ...` или в теле { secret }.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function secretFrom(request: Request, bodySecret?: string | null): string | null {
  const header = request.headers.get('x-revalidate-secret');
  if (header) return header;

  const auth = request.headers.get('authorization');
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();

  const query = new URL(request.url).searchParams.get('secret');
  if (query) return query;

  return bodySecret ?? null;
}

async function handle(request: Request): Promise<NextResponse> {
  const expected = process.env.REVALIDATE_SECRET;
  if (!expected) {
    return NextResponse.json(
      { revalidated: false, message: 'REVALIDATE_SECRET не задан' },
      { status: 503 }
    );
  }

  let body: { secret?: string; path?: string; tag?: string } = {};
  if (request.method === 'POST') {
    try {
      body = (await request.json()) as typeof body;
    } catch {
      /* пустое тело — секрет может прийти заголовком */
    }
  }

  if (secretFrom(request, body.secret) !== expected) {
    return NextResponse.json(
      { revalidated: false, message: 'Неверный секрет' },
      { status: 401 }
    );
  }

  /* Тег `cms` висит на всех fetch'ах к Strapi; layout сбрасывает все
     страницы, которые его используют. */
  revalidateTag('cms');
  revalidatePath('/', 'layout');

  if (body.path) revalidatePath(body.path);

  return NextResponse.json({ revalidated: true, now: Date.now() });
}

export async function POST(request: Request) {
  return handle(request);
}

/* GET — для ручной проверки: /api/revalidate?secret=... */
export async function GET(request: Request) {
  return handle(request);
}
