// Lo que propone cada tipo de álbum al crearlo. Propone, no encierra: todo se puede cambiar.
// Funciones puras; pruebas en tests/unit/album-defaults.test.cjs.

export const TYPE_DEFAULTS = {
  cumple: { radiusKm: 0.25, when: 'today', quality: 'media' },
  boda: { radiusKm: 0.5, when: 'weekend', quality: 'alta' },
  viaje: { radiusKm: 5, when: 'day', quality: 'media', severalPlaces: true },
  casa: { radiusKm: 0.25, when: 'always', quality: 'media' },
  empresa: { radiusKm: 0.25, when: 'today', quality: 'media' },
  festival: { radiusKm: 1, when: 'weekend', quality: 'media' },
  custom: { radiusKm: 0.5, when: 'today', quality: 'media' },
};
export const defaultsFor = (type) => TYPE_DEFAULTS[type] || TYPE_DEFAULTS.custom;

// ── Radio ───────────────────────────────────────────────────────────────────
// De a pasos que se notan: finos cerca de 250 m, gruesos en los viajes.
const RADIUS_STEPS_KM = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2, 3, 5, 7.5, 10, 15, 20, 30, 50];
export const stepRadius = (km, direction) => (direction > 0
  ? RADIUS_STEPS_KM.find((s) => s > km + 1e-9) ?? RADIUS_STEPS_KM[RADIUS_STEPS_KM.length - 1]
  : [...RADIUS_STEPS_KM].reverse().find((s) => s < km - 1e-9) ?? RADIUS_STEPS_KM[0]);

// ── Fechas ──────────────────────────────────────────────────────────────────
export const WHEN_OPTIONS = [
  { id: 'today', label: 'Hoy' },
  { id: 'weekend', label: 'Este fin de semana' },
  { id: 'day', label: 'Otro día' },
  { id: 'always', label: 'Mientras esté activo' },
];

const at = (date, days, end) => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  if (end) d.setHours(23, 59, 59, 999); else d.setHours(0, 0, 0, 0);
  return d;
};
// Viernes de esta semana si ya es viernes, sábado o domingo; si no, el próximo.
const fridayOffset = (date) => ({ 5: 0, 6: -1, 0: -2 }[new Date(date).getDay()] ?? 5 - new Date(date).getDay());

// Devuelve { start, end }, o null si el álbum no tiene fechas.
//   today:   hasta mañana, para que entren las fotos después de medianoche
//   weekend: de viernes a domingo
//   day:     ese día y el siguiente; en un viaje, hasta lastDay (o una semana);
//            en una boda en fin de semana, de viernes a domingo
export const rangeFor = ({ when, type, now = new Date(), day = null, lastDay = null }) => {
  if (when === 'always') return null;
  if (when === 'today') return { start: at(now, 0), end: at(now, 1, true) };
  if (when === 'weekend') {
    const friday = at(now, fridayOffset(now));
    return { start: friday, end: at(friday, 2, true) };
  }
  const first = day || now;
  if (type === 'viaje') {
    const last = lastDay && at(lastDay, 0) >= at(first, 0) ? at(lastDay, 0, true) : at(first, 6, true);
    return { start: at(first, 0), end: last };
  }
  if (type === 'boda' && [5, 6, 0].includes(new Date(first).getDay())) {
    const friday = at(first, fridayOffset(first));
    return { start: friday, end: at(friday, 2, true) };
  }
  return { start: at(first, 0), end: at(first, 1, true) };
};
