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
