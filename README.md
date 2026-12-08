# the Based — сайт

Визитка, каталог готовых комплектов, конструктор лампы и каталог деталей.

## Запуск

```bash
npm install
cp .env.example .env.local   # TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
npm run dev                  # http://localhost:5173, /api/order работает локально
npm run build && npm run preview
```

## Публикация на GitHub Pages (сейчас)

Каждый push в `main` собирает и публикует сайт: `.github/workflows/pages.yml` → `https://<owner>.github.io/<repo>/`.

Сервера на Pages нет, поэтому токен бота не используется: кнопка заказа открывает Telegram покупателя с готовым текстом заказа в чате с аккаунтом из `VITE_ORDER_TG` (в workflow). Сборка с `BASE_PATH` кладёт сайт в подпапку репозитория; все пути на сайте строятся от неё (`url()` в `src/lib/catalog.ts`).

Проверить такую сборку локально (в Git Bash — с `MSYS_NO_PATHCONV=1`, иначе путь `/…/` превратится в путь Windows):

```bash
MSYS_NO_PATHCONV=1 BASE_PATH=/thebased-site/ VITE_ORDER_TG=aspirezz npm run build
MSYS_NO_PATHCONV=1 BASE_PATH=/thebased-site/ npx vite preview   # http://localhost:4173/thebased-site/
```

## Публикация на Vercel (заявки через бота)

1. Загрузите папку в репозиторий GitHub и импортируйте его в Vercel (или `npx vercel --prod` из этой папки).
2. В проекте Vercel → Settings → Environment Variables добавьте `TELEGRAM_BOT_TOKEN` и `TELEGRAM_CHAT_ID`.
3. Свой домен подключается в Settings → Domains. Канонические ссылки, `og:image` и `sitemap.xml` берут production-домен Vercel автоматически; другой адрес можно задать переменной `SITE_URL`.

`vercel.json` включает чистые адреса (`/build`, `/parts`, `/privacy`) и кэширование. Функция `api/order.ts` проверяет заявку, сама пересчитывает цены по `src/data/catalog.json` и отправляет сообщение боту.

## Где что менять

| Что | Файл |
|---|---|
| Цены (комплект, своя лампа, плафон, основание с цоколем) | `src/data/catalog.json` → `prices` |
| Готовые комплекты: формы, цвета, тексты | `src/data/catalog.json` → `kits` |
| Названия форм, вес, время печати | `src/data/catalog.json` → `shades`, `bases` |
| Палитра Bambu Lab PLA Matte (официальные HEX) | `src/data/bambu_pla_matte.json` |
| Тексты страниц | `index.html`, `build.html`, `parts.html`, `privacy.html` |
| Карточки комплектов и деталей (генерируются при сборке) | `server/partials.ts` |

После изменения комплекта перерендерите его картинки (ниже).

## Модели и рендеры

Исходники — `../mochi_lamps/` (STL коллекции MOCHI).

```bash
python tools/extract_profiles.py                    # профили плафонов → src/data/shades.json
blender -b -P tools/export_glb.py                   # основания и цоколи → public/models/*.glb (Draco)
blender -b -P tools/render_site.py                  # все рендеры → renders_raw/
blender -b -P tools/render_site.py -- kits          # только комплекты; KITS=sunset,taiga — выборочно
npm run images                                      # renders_raw → public/img/*.webp + public/og.jpg
```

Сцены: `hero` (день/ночь), `kits` (каждый комплект днём и включённым), `details` (плетение, бархат, логотип, замок), `parts` (каждая деталь отдельно).

3D в браузере: плафон строится вращением профиля, снятого с печатного STL, плетение (ряды 0,8 мм, волны и щели) рисуется в шейдере; основание и цоколь — облегчённые меши из печатных файлов.
