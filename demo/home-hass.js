// A fake home for demo/home.html: a year of a house with a heat pump, solar panels and an electric car, answering
// the same websocket messages as test/fixtures/fake-hass.js (history and long-term statistics). Where that fake
// is a December day for tests, this one has seasons: long sunny days and a surplus for the grid in summer, the heat
// pump working hard in winter, so a year of it looks like a year.
//
//   const hass = createHomeHass({dark: true});
//
// No randomness: every value is a formula of the time (local hour, day of the year, slow hash-based "weather"
// noise), so a reload draws the same charts. The house is simulated once, every 5 minutes from 400 days back to a
// day ahead (about 1 MB per signal); history and statistics are read from that. All names and numbers are made up.

const MIN = 6e4;
const H = 36e5;
const D = 864e5;
const STEP = 5 * MIN;
const BACK = 400 * D;

// --- Deterministic noise (as in test/fixtures/fake-hass.js) ---------------------------------------------------

function hash(seed, n) {
  let h = Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(n | 0, 0x85ebca77);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(seed, t, period) {
  const x = t / period;
  const k = Math.floor(x);
  const u = (1 - Math.cos(Math.PI * (x - k))) / 2;
  const a = hash(seed, k);
  return a + (hash(seed, k + 1) - a) * u;
}

/** 1 between hours a and b, with half-hour ramps (wraps past midnight when a > b). */
function bump(h, a, b) {
  const clamp = (x) => Math.max(0, Math.min(1, x));
  if (a > b) return Math.max(bump(h, a, 24.5), bump(h, -0.5, b));
  return clamp((h - a) / 0.5 + 0.5) * clamp((b - h) / 0.5 + 0.5);
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const round = (v, decimals) => Math.round(v * 10 ** decimals) / 10 ** decimals;
const cosDay = (doy, peak) => Math.cos((2 * Math.PI * (doy - peak)) / 365);

// --- A day: the sun, the weather of the season and the plan of the household ------------------------------------

function dayOf(t) {
  const d = new Date(t);
  const y = d.getFullYear();
  const index = Math.round(Date.UTC(y, d.getMonth(), d.getDate()) / D);
  const doy = index - Math.round(Date.UTC(y, 0, 1) / D);
  // Hours the clock is ahead of standard time (summer time, where the zone has it).
  const shift = (new Date(y, 0, 1).getTimezoneOffset() - d.getTimezoneOffset()) / 60;
  const summer = (1 + cosDay(doy, 172)) / 2;
  const length = 12 + 4.4 * cosDay(doy, 172);
  const noon = 12.4 + shift;
  // The car: charged on some nights from 22:00, on some sunny summer days at noon instead.
  const charges = hash(201, index) < 0.4;
  const atNoon = charges && summer > 0.55 && hash(203, index) < 0.45;
  return {
    index,
    summer,
    rise: noon - length / 2,
    set: noon + length / 2,
    length,
    peak: 6400 * (0.3 + 0.7 * summer),
    mean: 8.5 - 10.5 * cosDay(doy, 20),
    swing: 2.5 + 3.5 * summer,
    car: charges ? { start: atNoon ? 10.5 : 22 + 1.5 * hash(204, index), hours: 2 + 3 * hash(202, index) } : null,
    washer: hash(92, index) < 0.4,
    dishwasher: hash(94, index) < 0.85,
    oven: hash(93, index) < 0.55,
  };
}

// --- Signals, every 5 minutes --------------------------------------------------------------------------------

// W, °C and on/off (1/0) per sample; energy meters integrate the power signals.
const SIGNALS = [
  'house',
  'solar',
  'import',
  'export',
  'heat_pump',
  'car',
  'washer',
  'dishwasher',
  'oven',
  'other',
  'outdoor',
  'indoor',
  'heating',
];
const CYCLE = 3 * H;

function outdoorAt(day, t, h) {
  return (
    day.mean +
    day.swing * Math.cos((2 * Math.PI * (h - 15)) / 24) +
    9 * (smooth(31, t, 3.1 * D) - 0.5) +
    0.7 * (smooth(32, t, 2 * H) - 0.5)
  );
}

function carAt(plan, h) {
  if (!plan) return 0;
  return h >= plan.start && h < plan.start + plan.hours ? 3700 : 0;
}

function sample(day, yesterday, t, h, out, i) {
  const outdoor = outdoorAt(day, t, h);
  // Space heating in cycles of 3 hours, on for longer the colder it is at the cycle's start; hot water twice a day.
  const k = Math.floor(t / CYCLE);
  const pos = t - k * CYCLE;
  const duty = clamp01((15 - outdoorAt(day, k * CYCLE, h - pos / H)) / 24);
  const heating = duty > 0.08 && pos < Math.max(0.25, duty) * CYCLE;
  const water = bump(h, 6, 6.75) + bump(h, 19.5, 20.1) > 0.5 ? 1600 : 0;
  const heatPump = (heating ? 400 + 800 * duty : 15) + water;
  // Indoors: warmer in the evening and in summer, a little cooler while the heat pump rests in a cold spell.
  const resting = duty > 0.08 && !heating ? 0.2 * duty : 0;
  const indoor =
    21.2 +
    0.4 * Math.cos((2 * Math.PI * (h - 19)) / 24) +
    1.1 * day.summer +
    0.25 * Math.max(0, outdoor - 21) +
    0.35 * (smooth(11, t, 1.7 * D) - 0.5) +
    0.15 * (smooth(12, t, 70 * MIN) - 0.5) -
    resting;

  let solar = 0;
  if (h > day.rise && h < day.set) {
    const bell = Math.sin((Math.PI * (h - day.rise)) / day.length) ** 2;
    const clear = 0.2 + 0.8 * smooth(51, t, 1.3 * D);
    const clouds = 1 - (1 - clear) * 0.85 * smooth(52, t, 25 * MIN);
    solar = day.peak * bell * clear * clouds;
  }

  // The car's night charge runs past midnight: yesterday's plan, 24 hours on.
  const car = carAt(day.car, h) || carAt(yesterday.car, h + 24);
  const washer = !day.washer || h < 9.5 || h >= 11 ? 1 : h < 9.85 ? 2000 : 250;
  let dishwasher = 0.5;
  if (day.dishwasher && h >= 20.5 && h < 21.9) dishwasher = h < 20.9 || h >= 21.6 ? 1800 : 100;
  const oven = day.oven && h >= 17.5 && h < 18.4 ? 2200 : 0;

  // Everything else: base load, a fridge, lights after dark, morning and evening activity, a kettle now and then.
  const minute = Math.floor(t / MIN);
  const dark = h < day.rise + 0.5 || h > day.set - 0.5 ? 1 : 0;
  const morning = bump(h, 6.3, 8.2);
  const evening = bump(h, 17, 22.3);
  let other =
    110 +
    40 * smooth(61, t, 50 * MIN) +
    (minute % 47 < 16 ? 80 : 0) +
    160 * dark * Math.max(morning, bump(h, 16, 23.2)) +
    200 * morning +
    280 * evening +
    60 * bump(h, 9, 16);
  const slot = Math.floor(t / (20 * MIN));
  const at = minute - slot * 20;
  const begins = Math.floor(hash(63, slot) * 12);
  if (
    hash(62, slot) < 0.22 * Math.max(morning, evening) + 0.03 &&
    at >= begins &&
    at < begins + 5 + Math.floor(hash(64, slot) * 6)
  ) {
    other += 1100 + 1300 * hash(65, slot);
  }

  const house = other + heatPump + car + washer + dishwasher + oven;
  out.house[i] = house;
  out.solar[i] = solar;
  out.import[i] = Math.max(0, house - solar);
  out.export[i] = Math.max(0, solar - house);
  out.heat_pump[i] = heatPump;
  out.car[i] = car;
  out.washer[i] = washer;
  out.dishwasher[i] = dishwasher;
  out.oven[i] = oven;
  out.other[i] = other;
  out.outdoor[i] = outdoor;
  out.indoor[i] = indoor;
  out.heating[i] = heating ? 1 : 0;
}

function simulate(from, count) {
  const out = Object.fromEntries(SIGNALS.map((s) => [s, new Float32Array(count)]));
  let day = null;
  let yesterday = dayOf(from - D);
  let dayEnd = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const t = from + i * STEP;
    if (t >= dayEnd) {
      if (day) yesterday = day;
      day = dayOf(t);
      const d = new Date(t);
      dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    }
    const d = new Date(t);
    sample(day, yesterday, t, d.getHours() + d.getMinutes() / 60, out, i);
  }
  return out;
}

// --- Entities -------------------------------------------------------------------------------------------------

const power = (name, signal) => ({
  signal,
  decimals: 0,
  attributes: { friendly_name: name, unit_of_measurement: 'W', device_class: 'power', state_class: 'measurement' },
});
const temperature = (name, signal) => ({
  signal,
  decimals: 1,
  attributes: {
    friendly_name: name,
    unit_of_measurement: '°C',
    device_class: 'temperature',
    state_class: 'measurement',
  },
});
const meter = (name, signal, reading) => ({
  signal,
  meter: reading,
  attributes: {
    friendly_name: name,
    unit_of_measurement: 'kWh',
    device_class: 'energy',
    state_class: 'total_increasing',
  },
});

const ENTITIES = {
  'sensor.house_power': power('House power', 'house'),
  'sensor.solar_power': power('Solar power', 'solar'),
  'sensor.outdoor_temperature': temperature('Outdoor temperature', 'outdoor'),
  'sensor.living_room_temperature': temperature('Living room temperature', 'indoor'),
  'binary_sensor.heat_pump_heating': {
    signal: 'heating',
    binary: true,
    attributes: { friendly_name: 'Heat pump heating', device_class: 'running' },
  },
  'sensor.house_energy': meter('House energy', 'house', 21480.2),
  'sensor.solar_energy': meter('Solar energy', 'solar', 15902.7),
  'sensor.grid_import_energy': meter('Grid import', 'import', 14217.9),
  'sensor.grid_export_energy': meter('Grid export', 'export', 8640.4),
  'sensor.heat_pump_energy': meter('Heat pump energy', 'heat_pump', 9531.6),
  'sensor.car_charger_energy': meter('Car charger energy', 'car', 4120.8),
  'sensor.washer_energy': meter('Washer energy', 'washer', 402.3),
  'sensor.dishwasher_energy': meter('Dishwasher energy', 'dishwasher', 611.5),
  'sensor.oven_energy': meter('Oven energy', 'oven', 498.1),
  'sensor.other_energy': meter('Other energy', 'other', 6316.0),
};

// --- Calendar periods (local time, weeks from Monday), as the recorder keeps them ------------------------------

function periodStart(period, t) {
  if (period === '5minute') return Math.floor(t / (5 * MIN)) * 5 * MIN;
  const d = new Date(t);
  d.setMinutes(0, 0, 0);
  if (period === 'hour') return d.getTime();
  d.setHours(0);
  if (period === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (period === 'month') d.setDate(1);
  return d.getTime();
}

function periodEnd(period, start) {
  if (period === '5minute') return start + 5 * MIN;
  if (period === 'hour') return start + H;
  const d = new Date(start);
  if (period === 'day') d.setDate(d.getDate() + 1);
  else if (period === 'week') d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + 1);
  return d.getTime();
}

const PERIODS = ['5minute', 'hour', 'day', 'week', 'month'];

// --- The fake -------------------------------------------------------------------------------------------------

/**
 * @param {object} [o]
 * @param {boolean} [o.dark]      hass.themes.darkMode
 * @param {string} [o.language]   hass.locale.language
 */
export function createHomeHass({ dark = true, language = 'en' } = {}) {
  const clock = () => Date.now();
  const from = Math.floor((clock() - BACK) / STEP) * STEP;
  const count = Math.ceil((BACK + D) / STEP);
  const data = simulate(from, count);
  const indexOf = (t) => Math.floor((t - from) / STEP);
  const inRange = (i) => Math.max(0, Math.min(count - 1, i));

  // kWh from the start of the simulation to each sample: prefix[i] is the energy before sample i.
  const prefixes = new Map();
  const prefix = (signal) => {
    if (!prefixes.has(signal)) {
      const p = new Float64Array(count + 1);
      const values = data[signal];
      for (let i = 0; i < count; i += 1) p[i + 1] = p[i] + (values[i] * STEP) / 3.6e9;
      prefixes.set(signal, p);
    }
    return prefixes.get(signal);
  };
  // kWh used before time t (samples from the start of the simulation).
  const energyBefore = (signal, t) => prefix(signal)[Math.max(0, Math.min(count, Math.ceil((t - from) / STEP)))];

  const valueAt = (id, t) => {
    const e = ENTITIES[id];
    const i = inRange(indexOf(t));
    if (e.binary) return data[e.signal][i] ? 'on' : 'off';
    if (e.meter !== undefined) return round(e.meter + energyBefore(e.signal, from + (i + 1) * STEP), 2);
    return round(data[e.signal][i], e.decimals);
  };

  function stateObject(id, t) {
    const value = String(valueAt(id, t));
    let changed = Math.floor(t / STEP) * STEP;
    for (let n = 0; n < 288 && String(valueAt(id, changed - STEP)) === value; n += 1) changed -= STEP;
    const iso = new Date(changed).toISOString();
    return {
      entity_id: id,
      state: value,
      attributes: { ...ENTITIES[id].attributes },
      last_changed: iso,
      last_updated: iso,
      context: { id: `home-${id}` },
    };
  }

  // Compressed history: the state at start_time first, then a row per change.
  function history(msg) {
    const end = Math.min(msg.end_time ? Date.parse(msg.end_time) : clock(), clock());
    const start = Math.max(Date.parse(msg.start_time), from);
    const out = {};
    if (!(end > start)) return out;
    for (const id of msg.entity_ids || []) {
      if (!ENTITIES[id]) continue;
      const row = (t) => {
        const r = { s: String(valueAt(id, t)), lu: t / 1000 };
        if (msg.no_attributes === false) r.a = ENTITIES[id].attributes;
        return r;
      };
      const rows = [row(start)];
      let last = rows[0].s;
      for (let t = Math.floor(start / STEP) * STEP + STEP; t <= end; t += STEP) {
        const r = row(t);
        if (r.s === last) continue;
        last = r.s;
        rows.push(r);
      }
      out[id] = rows;
    }
    return out;
  }

  function statistics(msg) {
    const period = msg.period || 'hour';
    if (!PERIODS.includes(period)) throw new Error(`home hass: unknown statistics period "${period}"`);
    const types = msg.types || ['mean', 'min', 'max', 'sum', 'state', 'change'];
    const start = Date.parse(msg.start_time);
    const end = Math.min(msg.end_time ? Date.parse(msg.end_time) : Infinity, clock());
    // 5-minute statistics up to the last full 5 minutes, hourly ones up to the last full hour; days, weeks and
    // months from hours, so the period in progress holds the hours so far. Nothing before the house was simulated.
    const compiled = period === '5minute' ? Math.floor(clock() / (5 * MIN)) * 5 * MIN : Math.floor(clock() / H) * H;
    const short = period === '5minute' || period === 'hour';
    const out = {};
    for (const id of msg.statistic_ids || []) {
      const e = ENTITIES[id];
      if (!e || e.binary) continue;
      const rows = [];
      let s = periodStart(period, start);
      if (short && s < start) s = periodEnd(period, s);
      for (; s < end && s < compiled; s = periodEnd(period, s)) {
        const pe = periodEnd(period, s);
        if (short && pe > compiled) break;
        const lo = Math.max(s, from, short ? s : Math.ceil(start / H) * H);
        const hi = Math.min(pe, compiled);
        if (hi <= lo) continue;
        const r = { start: s, end: pe };
        if (e.meter !== undefined) {
          const before = energyBefore(e.signal, hi);
          const values = {
            sum: round(before, 3),
            state: round(e.meter + before, 3),
            change: round(before - energyBefore(e.signal, lo), 3),
          };
          for (const x of types) if (x in values) r[x] = values[x];
        } else {
          let total = 0;
          let n = 0;
          let min = Infinity;
          let max = -Infinity;
          for (let i = Math.ceil((lo - from) / STEP); i < Math.ceil((hi - from) / STEP); i += 1) {
            const v = data[e.signal][i];
            total += v;
            n += 1;
            if (v < min) min = v;
            if (v > max) max = v;
          }
          if (!n) continue;
          const values = { mean: round(total / n, 3), min: round(min, 3), max: round(max, 3) };
          for (const x of types) if (x in values) r[x] = values[x];
        }
        rows.push(r);
      }
      out[id] = rows;
    }
    return out;
  }

  const states = () => Object.fromEntries(Object.keys(ENTITIES).map((id) => [id, stateObject(id, clock())]));
  const hass = {
    locale: { language, number_format: 'language', time_format: 'language' },
    language,
    themes: { theme: 'default', darkMode: dark },
    states: states(),
    async callWS(msg) {
      if (msg.type === 'history/history_during_period') return history(msg);
      if (msg.type === 'recorder/statistics_during_period') return statistics(msg);
      throw new Error(`home hass: unsupported message "${msg.type}"`);
    },
    connection: {
      async subscribeMessage(_callback, msg) {
        throw new Error(`home hass: unsupported subscription "${msg.type}"`);
      },
    },
  };
  return {
    hass,
    /** A new hass object with the states of now, as Home Assistant hands cards one on every change. */
    tick: () => ({ ...hass, states: states() }),
  };
}
