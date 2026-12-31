// Pure date/time helpers for PEARL (Asia/Kolkata).
// Calendar dates (YYYY-MM-DD) are formatted from string parts — never parsed as UTC Date.

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatCalendarDate(yyyyMmDd) {
  if (!yyyyMmDd || typeof yyyyMmDd !== 'string') return '';
  const match = yyyyMmDd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return yyyyMmDd;
  const [, year, month, day] = match;
  return `${Number(day)} ${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

export function formatTimeIST(isoInstant) {
  if (!isoInstant) return '';
  const date = new Date(isoInstant);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** Friendly 12-hour IST time for concert copy (e.g. 21:00 -> "9 PM", 00:00 -> "midnight"). */
export function formatFriendlyTimeIST(isoInstant, { isEnd = false } = {}) {
  if (!isoInstant) return '';
  const hhmm = formatTimeIST(isoInstant);
  const [hStr, mStr] = hhmm.split(':');
  let h = Number(hStr);
  const m = Number(mStr);
  if (h === 24) h = 0;
  if (h === 0 && m === 0) return 'midnight';
  if (h === 12 && m === 0) return isEnd ? 'noon' : '12 PM';
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

/** Friendly concert time range (e.g. "9 PM – midnight"). */
export function formatConcertRange(stageStartIso, endIso) {
  const start = stageStartIso ? formatFriendlyTimeIST(stageStartIso) : '9 PM';
  const end = endIso ? formatFriendlyTimeIST(endIso, { isEnd: true }) : 'midnight';
  return `${start} – ${end}`;
}

/** Formats a TIMESTAMPTZ instant as an IST calendar date (never shifts near midnight). */
export function formatDateIST(isoInstant) {
  if (!isoInstant) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(isoInstant));
}

/** 12-hour IST clock with minutes (e.g. "12:00 AM", "1:00 AM"). */
function format12HourIST(isoInstant) {
  if (!isoInstant) return '';
  const hhmm = formatTimeIST(isoInstant);
  const [hStr, mStr] = hhmm.split(':');
  let h = Number(hStr);
  if (h === 24) h = 0;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${period}`;
}

/** Formats session slot; overnight slots use clear 12-hour clock (e.g. "12:00 AM – 1:00 AM"). */
export function formatSessionRange(startsAt, endsAt, isOvernight = false) {
  if (isOvernight) {
    return `${format12HourIST(startsAt)} – ${format12HourIST(endsAt)}`;
  }
  const s = formatTimeIST(startsAt);
  const e = formatTimeIST(endsAt);
  return `${s} – ${e === '00:00' ? '24:00' : e}`;
}

/** Returns numeric IST hour-of-day (e.g. 18.5 for 18:30); overnight end clamps to 24+ */
export function getIstHourValue(isoInstant, referenceDayDate) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(isoInstant));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  const dateStr = `${get('year')}-${String(get('month')).padStart(2, '0')}-${String(get('day')).padStart(2, '0')}`;
  let hour = get('hour');
  if (hour === 24) hour = 0;
  const minutes = get('minute');
  let val = hour + minutes / 60;
  if (referenceDayDate && dateStr > referenceDayDate) {
    val += 24;
  }
  return val;
}

export function formatRupees(paise, { freeWhenZero = false } = {}) {
  if (!paise) return freeWhenZero ? 'Free' : '₹0';
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}

/** Human-friendly food item wait estimate (returns null when unset). */
export function formatWaitEstimate(mins) {
  if (mins === null || mins === undefined) return null;
  if (mins === 0) return 'No wait';
  return `About ${mins} min wait`;
}

/** Sorts stall menu items by shortest wait (available with wait -> unset -> sold out). */
export function sortMenuByWait(items, enabled) {
  if (!enabled || !Array.isArray(items)) return items || [];
  return [...items].sort((a, b) => {
    if (a.is_available !== b.is_available) return a.is_available ? -1 : 1;
    const aw = a.estimated_wait_min;
    const bw = b.estimated_wait_min;
    const aHas = aw !== null && aw !== undefined;
    const bHas = bw !== null && bw !== undefined;
    if (aHas && bHas && aw !== bw) return aw - bw;
    if (aHas !== bHas) return aHas ? -1 : 1;
    return (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name);
  });
}

export const GOOGLE_MAPS_CAMPUS_URL =
  'https://www.google.com/maps/search/?api=1&query=BITS+Pilani+Hyderabad+Campus';
