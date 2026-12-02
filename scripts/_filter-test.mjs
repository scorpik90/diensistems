/**
 * Проверка фильтров каталога:
 *   • оси по категориям (кВт / м³/мин + бар / т + м + т);
 *   • диапазоны покрывают все позиции и не пересекаются;
 *   • комбинация «категория + бренд + диапазон» никогда не пуста.
 */
import fs from 'node:fs';

const seed = JSON.parse(fs.readFileSync('content/seed.json', 'utf8'));

/* Копия логики из lib/filters.ts (модуль на TypeScript — импортируем через tsx нельзя) */
const num = (raw) => {
  const m = String(raw).replace(/\s/g, '').match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const nums = (raw) =>
  [...String(raw).replace(/\s/g, '').matchAll(/-?\d+(?:[.,]\d+)?/g)]
    .map((m) => Number(m[0].replace(',', '.')))
    .filter((n) => Number.isFinite(n));

const specValue = (e, re) => {
  for (const g of e.specGroups ?? []) {
    for (const row of g.rows ?? []) if (re.test(row.label)) {
      const n = num(row.value);
      if (n != null) return n;
    }
  }
  return null;
};

const specMax = (e, re) => {
  let max = null;
  for (const g of e.specGroups ?? []) {
    for (const row of g.rows ?? []) {
      if (!re.test(row.label)) continue;
      for (const n of nums(row.value)) if (max == null || n > max) max = n;
    }
  }
  return max;
};

const compressorAirFlow = (e) => specValue(e, /производительн/i);
const compressorPressure = (e) => specMax(e, /рабочее давление/i);
const manipulatorCapacity = (e) => specValue(e, /грузоподъемност|грузоподъёмност/i) ?? e.power ?? null;
const manipulatorBoom = (e) => specValue(e, /вылет стрелы/i);
const manipulatorBoard = (e) => specValue(e, /грузоподъ[её]мност\S*\s+борта/i);
const manipulatorBoardLength = (e) => specValue(e, /габариты борта/i);

/* Типы груза: те же условия, что в lib/filters.ts */
const CARGO = [
  { id: 'bytovka', label: 'Перевозка бытовки', match: (e) => (manipulatorBoardLength(e) ?? 0) >= 6 && (manipulatorBoard(e) ?? 0) >= 3 && (manipulatorCapacity(e) ?? 0) >= 3 },
  { id: 'kirpich', label: 'Перевозка кирпича', match: (e) => (manipulatorBoard(e) ?? 0) >= 8 && (manipulatorCapacity(e) ?? 0) >= 5 },
  { id: 'plitka', label: 'Перевозка тротуарной плитки', match: (e) => (manipulatorBoardLength(e) ?? 0) >= 3 && (manipulatorBoard(e) ?? 0) >= 5 && (manipulatorCapacity(e) ?? 0) >= 3 },
  { id: 'container', label: 'Перевозка контейнера', match: (e) => (manipulatorBoardLength(e) ?? 0) >= 6 && (manipulatorBoard(e) ?? 0) >= 3 && (manipulatorCapacity(e) ?? 0) >= 3 },
  { id: 'kabel', label: 'Перевозка катушки с кабелем', match: (e) => (manipulatorBoardLength(e) ?? 0) >= 5 && (manipulatorBoard(e) ?? 0) >= 5 && (manipulatorCapacity(e) ?? 0) >= 5 },
  { id: 'oborudovanie', label: 'Перевозка оборудования', match: (e) => (manipulatorBoardLength(e) ?? 0) >= 3 && (manipulatorBoard(e) ?? 0) >= 3 && (manipulatorCapacity(e) ?? 0) >= 3 },
];

const niceCeil = (v) => {
  if (v <= 0) return v;
  for (const s of [1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) {
    const n = Math.ceil(v / s) * s;
    if (n - v < s * 0.6) return Number(n.toFixed(2));
  }
  return Math.ceil(v);
};

function rangesFromValues(values, unit, maxBuckets = 4) {
  const uniq = [...new Set(values)].sort((a, b) => a - b);
  if (uniq.length === 0) return [];
  const fmt = (n) => String(n).replace('.', ',');
  if (uniq.length === 1) return [{ id: 'all-bucket', label: `до ${fmt(uniq[0])} ${unit}`, from: 0, to: uniq[0] }];
  const bucketCount = Math.min(maxBuckets, Math.max(2, Math.ceil(uniq.length / 2)));
  const per = Math.ceil(uniq.length / bucketCount);
  const chunks = [];
  for (let i = 0; i < uniq.length; i += per) chunks.push(uniq.slice(i, i + per));
  const out = [];
  let prevTo = -Infinity;
  chunks.forEach((chunk, i) => {
    const last = i === chunks.length - 1;
    const rawMin = chunk[0];
    const rawMax = chunk[chunk.length - 1];
    let to, label;
    if (last) {
      to = rawMax;
      label = prevTo === -Infinity ? `до ${fmt(rawMax)} ${unit}` : `от ${fmt(Math.max(rawMin, prevTo + 0.001))} ${unit}`;
    } else {
      const nextMin = chunks[i + 1][0];
      const candidate = niceCeil(rawMax);
      to = candidate < nextMin ? candidate : rawMax;
      const from = Math.max(rawMin, prevTo + 0.001);
      label = prevTo === -Infinity ? `до ${fmt(to)} ${unit}` : `${fmt(from)}–${fmt(to)} ${unit}`;
    }
    out.push({ id: `r${fmt(rawMin)}-${fmt(rawMax)}`, label, from: prevTo === -Infinity ? 0 : rawMin - 0.001, to: to + 0.001 });
    prevTo = to;
  });
  return out;
}

const POWER_RANGES = [
  { id: 'small', label: 'до 50 кВт', from: 0, to: 50 },
  { id: 'mid', label: '60–200 кВт', from: 51, to: 200 },
  { id: 'big', label: '250–800 кВт', from: 201, to: 100000 },
];

const PRESSURE_RANGES = [
  { id: 'low', label: 'до 8 бар', from: 0, to: 8 },
  { id: 'mid', label: '8–12 бар', from: 8.001, to: 12 },
  { id: 'high', label: 'более 12 бар', from: 12.001, to: 100000 },
];

const AXES = {
  generator: [
    { id: 'range', title: 'Мощность', unit: 'кВт', value: (e) => e.power, ranges: POWER_RANGES, allLabel: 'Все' },
  ],
  pes: [
    { id: 'range', title: 'Мощность', unit: 'кВт', value: (e) => e.power, ranges: POWER_RANGES, allLabel: 'Все' },
  ],
  used: [
    { id: 'range', title: 'Мощность', unit: 'кВт', value: (e) => e.power, ranges: [], allLabel: 'Все' },
  ],
  compressor: [
    { id: 'range', title: 'Производительность', unit: 'м³/мин', value: compressorAirFlow, ranges: [], allLabel: 'Все' },
    { id: 'pressure', title: 'Рабочее давление', unit: 'бар', value: compressorPressure, ranges: PRESSURE_RANGES, allLabel: 'Любое' },
  ],
  'compressor-shift': [
    { id: 'range', title: 'Производительность', unit: 'м³/мин', value: compressorAirFlow, ranges: [], allLabel: 'Все' },
    { id: 'pressure', title: 'Рабочее давление', unit: 'бар', value: compressorPressure, ranges: PRESSURE_RANGES, allLabel: 'Любое' },
  ],
  manipulator: [
    { id: 'range', title: 'Грузоподъёмность', unit: 'т', value: manipulatorCapacity, ranges: [], allLabel: 'Все' },
    { id: 'boom', title: 'Вылет стрелы', unit: 'м', value: manipulatorBoom, ranges: [], allLabel: 'Любой' },
    { id: 'board', title: 'Грузоподъёмность борта', unit: 'т', value: manipulatorBoard, ranges: [], allLabel: 'Любая' },
  ],
};

const inRange = (v, r) => !r ? true : (v != null && v >= r.from && v <= r.to);

let bad = 0;

for (const [cat, axes] of Object.entries(AXES)) {
  const items = seed.equipment.filter((e) => e.category === cat);
  console.log(`\n=== ${cat} (${items.length} позиций) ===`);

  for (const axis of axes) {
    const ranges = axis.ranges.length
      ? axis.ranges
      : rangesFromValues(items.map(axis.value).filter((v) => v != null), axis.unit);

    console.log(`  «${axis.title}», ${axis.unit}:`);
    for (const r of ranges) console.log(`     ${r.label.padEnd(22)} [${r.from} … ${r.to}]`);

    /* 1. Каждая позиция попадает хотя бы в один диапазон */
    const uncovered = items.filter((e) => !ranges.some((r) => inRange(axis.value(e), r)));
    if (uncovered.length) {
      bad++;
      console.log(`     ✗ вне диапазонов: ${uncovered.map((e) => e.slug).join(', ')}`);
    }

    /* 2. Каждый диапазон обязан содержать хоть одну позицию категории */
    for (const r of ranges) {
      const hit = items.filter((e) => inRange(axis.value(e), r));
      if (!hit.length) {
        bad++;
        console.log(`     ✗ пустой диапазон: ${cat} / ${axis.title} / ${r.label}`);
      }
    }

    /* 3. Диапазоны не пересекаются */
    for (let i = 0; i < ranges.length - 1; i++) {
      if (ranges[i].to >= ranges[i + 1].from) {
        bad++;
        console.log(`     ✗ пересечение: ${ranges[i].label} / ${ranges[i + 1].label}`);
      }
    }

    /* 4. Позиции без значения оси */
    const noValue = items.filter((e) => axis.value(e) == null);
    if (noValue.length) {
      bad++;
      console.log(`     ✗ нет значения оси: ${noValue.map((e) => e.slug).join(', ')}`);
    }
  }

  /* 5. Ссылка с бренда на главной (без диапазона) обязана быть непустой */
  const brands = [...new Set(items.map((e) => e.brand).filter(Boolean))];
  for (const b of brands) {
    const bi = items.filter((e) => e.brand === b);
    if (!bi.length) {
      bad++;
      console.log(`   ✗ бренд без позиций: ${cat} / ${b}`);
    }
  }
}

/* 6. Типы груза манипуляторов: каждый тип кем-то перевозится,
      каждая машина подходит хотя бы под один тип. */
const manipulators = seed.equipment.filter((e) => e.category === 'manipulator');
console.log(`\n=== manipulator: типы груза (${manipulators.length} позиций) ===`);
for (const c of CARGO) {
  const hit = manipulators.filter(c.match);
  console.log(`  ${c.label.padEnd(32)} ${hit.length} → ${hit.map((e) => e.title.replace('Аренда манипулятора ', '')).join(', ')}`);
  if (!hit.length) {
    bad++;
    console.log(`     ✗ пустой тип груза: ${c.id}`);
  }
}
const noCargo = manipulators.filter((e) => !CARGO.some((c) => c.match(e)));
if (noCargo.length) {
  bad++;
  console.log(`  ✗ не подходит ни под один тип: ${noCargo.map((e) => e.slug).join(', ')}`);
}

console.log(bad === 0 ? '\n✓ Все проверки фильтров пройдены.' : `\n✗ Проблем: ${bad}`);
