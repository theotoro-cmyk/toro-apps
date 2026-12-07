export const months = Array.from({length:12}, (_, index) =>
  new Intl.DateTimeFormat('fr-CH',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,index,1))));
export const holidays = [
  ['2025-12-20','2026-01-04','Vacances d’hiver'],['2026-02-14','2026-02-22','Relâches'],
  ['2026-04-03','2026-04-19','Vacances de Pâques'],['2026-05-14','2026-05-17','Pont de l’Ascension'],
  ['2026-06-27','2026-08-16','Vacances d’été'],['2026-10-10','2026-10-25','Vacances d’automne'],
  ['2026-12-24','2027-01-10','Vacances d’hiver'],['2027-02-06','2027-02-14','Relâches'],
  ['2027-03-26','2027-04-11','Vacances de Pâques'],['2027-05-06','2027-05-09','Pont de l’Ascension'],
  ['2027-07-03','2027-08-22','Vacances d’été'],['2027-10-09','2027-10-24','Vacances d’automne'],
  ['2027-12-24','2028-01-09','Vacances d’hiver']
];
export const holidayFor = date => holidays.find(([start,end]) => start <= date && date <= end)?.[2];
export function sundayDates(year, month) {
  const date = new Date(Date.UTC(year,month,1));
  date.setUTCDate(1 + (7-date.getUTCDay())%7);
  const dates = [];
  while (date.getUTCMonth() === month) {
    dates.push(date.toISOString().slice(0,10));
    date.setUTCDate(date.getUTCDate()+7);
  }
  return dates;
}
export const dateLabel = date => new Intl.DateTimeFormat('fr-CH',{
  weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'
}).format(new Date(date+'T12:00:00Z'));
export const money = cents => new Intl.NumberFormat('fr-CH',{style:'currency',currency:'CHF'}).format(cents/100);
export function quarterTotals(sessions, year, quarter, billing) {
  const rows = sessions.filter(row => row.day.startsWith(String(year)) &&
    Math.ceil(Number(row.day.slice(5,7))/3) === quarter);
  const charges = rows.filter(row => row.billing === billing && row.billable);
  return {sessions:charges.length, minutes:charges.reduce((total,row)=>total+row.minutes,0),
    closures:rows.filter(row=>row.status==='closed').length,
    cents:charges.reduce((total,row)=>total+Math.round(row.minutes*row.rate_cents/60),0)};
}

export const seasonStart = '2027-01-17';
export function sundaySchedule(year, month, sessions) {
  const dateStatuses = new Map();
  const available = [];
  const confirmed = new Set();
  const closed = new Set();
  for (const session of sessions) {
    if (session.status === 'confirmed') confirmed.add(session.day);
    else if (['closed','cancelled','no_basket'].includes(session.status)) closed.add(session.day);
  }

  for (const day of sundayDates(year, month)) {
    if (holidayFor(day)) dateStatuses.set(day,'holiday');
    else if (day < seasonStart) dateStatuses.set(day,'closed');
    else if (confirmed.has(day)) dateStatuses.set(day,'confirmed');
    else if (closed.has(day)) dateStatuses.set(day,'closed');
    else available.push(day);
  }

  const confirmedCount = [...dateStatuses.values()].filter(status=>status==='confirmed').length;
  const remaining = Math.max(0,3-confirmedCount);
  const toChoose = year === 2027 && remaining > 0 && available.length > remaining ? remaining : 0;
  for (const day of available) {
    dateStatuses.set(day,remaining===0?'closed':year!==2027?'pending':toChoose?'choice':'planned');
  }
  return {dateStatuses,toChoose};
}
