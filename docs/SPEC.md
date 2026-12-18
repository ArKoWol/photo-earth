# Photo Earth — спецификация

Личное офлайн-приложение для macOS: белый 3D-глобус с границами стран, пользователь ставит
флажки на города, прикрепляет к ним фото, смотрит галерею по дате. Страны с метками закрашиваются.

## Стек
- Tauri 2 (оболочка macOS), фронтенд: Vite + React 18 + TypeScript (strict).
- MapLibre GL JS v5 с `projection: { type: 'globe' }` — без внешних тайлов, только локальные GeoJSON.
- `exifr` — дата съёмки из EXIF (в т.ч. HEIC).
- Никаких сетевых запросов в рантайме. Всё (данные, шрифты/глифы) лежит в `public/`.
- Приложение должно работать и в обычном браузере (`npm run dev`) — для разработки/проверки.
  Поэтому хранилище абстрагировано (см. ниже): в Tauri — файлы в AppData, в браузере — IndexedDB.

## Структура
```
public/data/countries.geojson   границы стран (готовит data-агент)
public/data/cities.geojson      города (готовит data-агент)
public/glyphs/<fontstack>/<range>.pbf   глифы для подписей MapLibre (Noto Sans Regular, Noto Sans Medium)
scripts/data/                   скрипты подготовки данных (не входят в бандл)
src/                            фронтенд
src-tauri/                      Rust-оболочка Tauri 2
```

## Контракт данных (public/data)

### countries.geojson
FeatureCollection, Polygon/MultiPolygon. Свойства каждой фичи:
- `code: string` — уникальный ключ страны = ADM0_A3 из Natural Earth (например `FRA`, `RUS`).
- `iso2: string | null` — ISO 3166-1 alpha-2 (из ISO_A2_EH), null если нет.
- `name_ru: string`, `name_en: string`.
В MapLibre источник подключается с `promoteId: 'code'`.

### cities.geojson
FeatureCollection, Point. Свойства:
- `id: number` — geonameid.
- `name: string` — отображаемое имя (русское, если есть; иначе оригинальное).
- `name_en: string`.
- `country: string` — `code` страны из countries.geojson (ADM0_A3).
- `pop: number` — население.
Отсортированы по убыванию `pop` (для приоритета подписей).

## Модель приложения (src/types.ts)
```ts
type CountryCode = string; // ADM0_A3

interface Library {
  version: 1;
  settings: { defaultColor: string };            // цвет заливки посещённых стран по умолчанию, напр. '#7FB3D5'
  countries: Record<CountryCode, { color?: string }>; // переопределение цвета страны
  places: Place[];
  photos: Photo[];
}

interface Place {
  id: string;            // uuid
  name: string;          // имя метки (по умолчанию имя города)
  country: CountryCode;
  lon: number; lat: number;
  cityId?: number;       // geonameid, если поставлено на город из базы
  createdAt: string;     // ISO
}

interface Photo {
  id: string;            // uuid
  placeId: string;
  file: string;          // ключ/относительный путь оригинала в хранилище
  thumb: string;         // ключ/относительный путь превью (JPEG, длинная сторона 512px)
  takenAt: string | null;           // ISO, из EXIF DateTimeOriginal
  dateSource: 'exif' | 'file' | 'manual';
  originalName: string;
  width: number; height: number;
  addedAt: string;       // ISO
}
```
Страна «посещена», если в ней есть хотя бы одна Place.
Цвет заливки = `countries[code]?.color ?? settings.defaultColor`.
Дата для сортировки = `takenAt` (если null — ставим lastModified файла и dateSource='file').

## Хранилище (src/store/)
```ts
interface Store {
  load(): Promise<Library>;              // пустая библиотека, если ничего нет
  save(lib: Library): Promise<void>;
  writePhoto(photoId: string, original: File, thumb: Blob): Promise<{ file: string; thumb: string }>;
  photoUrl(key: string): Promise<string>; // URL для <img src>
  deletePhoto(photo: Photo): Promise<void>;
}
```
- `TauriStore`: `$APPDATA/library.json`, фото в `$APPDATA/photos/<id>.<ext>`, превью в `$APPDATA/thumbs/<id>.jpg`.
  Запись через `@tauri-apps/plugin-fs`, показ через `convertFileSrc` (assetProtocol включён, scope `$APPDATA/**`).
- `BrowserStore`: IndexedDB (library + блобы), URL через `URL.createObjectURL` (кэшировать).
- Выбор: `'__TAURI_INTERNALS__' in window` → TauriStore, иначе BrowserStore.
- Импорт фото всегда принимает `File` (drag-and-drop HTML5 или `<input type=file multiple>`).
  В Tauri окно настроено с `dragDropEnabled: false`, чтобы HTML5-drop отдавал File-объекты.

## UI
- Весь экран: глобус. Слева сайдбар (~300px, светлый, полупрозрачный/чистый).
- Глобус: сфера белая, границы стран тонкие серые, фон вокруг глобуса — мягкий светло-серый/градиент.
  Посещённые страны залиты своим цветом (feature-state или выражение по списку кодов).
  Точки городов с подписями появляются при приближении (крупные раньше, мелкие позже), подписи на русском.
- Сайдбар: заголовок, поиск города (по name/name_en), кнопка-флажок для перетаскивания,
  список посещённых стран (с цветным кружком — клик открывает выбор цвета) и городов внутри
  (клик — полёт камеры к метке и открытие карточки). Внизу: настройка цвета по умолчанию, счётчик «N стран».
- Постановка метки: тянем флажок из сайдбара на глобус. При отпускании ищем ближайший город
  в радиусе ~30px (queryRenderedFeatures); если найден — метка на город с его именем,
  иначе — в точку отпускания, страна определяется по полигону под точкой, имя «Новая метка» (можно переименовать).
  Если в этом городе метка уже есть — просто открываем её. Затем камера плавно центрируется и открывается карточка.
- Метки на глобусе: маркер-флажок (HTML Marker), с маленьким превью первой фото, клик — открыть карточку.
- Карточка места (панель справа): имя (редактируемое), страна, кнопка удалить метку,
  зона drag-and-drop + кнопка «Добавить фото», сетка превью отсортированная по дате (старые → новые),
  с разделителями по дням/месяцам. Клик — полноэкранный просмотрщик: стрелки ←/→, Esc, дата съёмки,
  возможность исправить дату вручную, удалить фото.
- Кнопка «Все фото страны» в списке стран — галерея всех фото страны по дате.

## Язык
Весь интерфейс на русском.
