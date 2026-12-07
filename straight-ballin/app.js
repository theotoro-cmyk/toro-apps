import {backend} from './config.js';
import {months,holidayFor,dateLabel,seasonStart,sundaySchedule} from './domain.js';

const app = document.querySelector('#app');
const esc = value => String(value ?? '').replace(/[&<>"']/g,char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const localNow = () => new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Europe/Zurich', dateStyle:'short',timeStyle:'short'
}).format(new Date());
const today = () => localNow().slice(0,10);
const hours = row => esc(row.starts.slice(0,5)+'–'+row.ends.slice(0,5));
const labels = {confirmed:'Basket confirmé',closed:'Salle fermée',no_basket:'Sans basket',cancelled:'Session annulée'};
const initialDate = today()<seasonStart ? seasonStart : today();
let year = Number(initialDate.slice(0,4));
let month = Number(initialDate.slice(5,7))-1;
let annual = false;
let selectedDate = initialDate;
let selectedAdminSlot = '';
let player = load('ballin-player');
let admin = null;
let viewVersion = 0;
let notice = '';
let requestInProgress = false;

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function save(key,value) {
  localStorage.setItem(key,JSON.stringify(value));
}
async function api(path, {token, body, method='GET', prefer} = {}) {
  if (!backend) throw new Error('La connexion à la base reste à configurer.');
  const headers = new Headers({apikey:backend.key});
  if (token) headers.set('Authorization','Bearer '+token);
  if (prefer) headers.set('Prefer',prefer);
  if (body instanceof File) headers.set('Content-Type','application/pdf');
  else if (body !== undefined) headers.set('Content-Type','application/json');
  const response = await fetch(backend.url+path,{headers,method,cache:'no-store',
    body:body instanceof File ? body : JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const data = await response.json().catch(()=>null);
  if (!response.ok) throw new Error(data?.msg || data?.message || 'Le service est indisponible.');
  return data;
}
const table = (name, query='') => '/rest/v1/ballin_'+name+query;
const rpc = (name,body={},token) => api('/rest/v1/rpc/ballin_'+name,{method:'POST',body,token});
async function playerToken(create=false) {
  if (!player && !create) return;
  if (player?.expires_at > Date.now()/1000+60) return player.access_token;
  if (player) {
    player = await api('/auth/v1/token?grant_type=refresh_token',
      {method:'POST',body:{refresh_token:player.refresh_token}});
  } else {
    player = await api('/auth/v1/signup',{method:'POST',body:{}});
  }
  save('ballin-player',player);
  return player.access_token;
}
function sessionForm(row,mine) {
  if (row.status!=='confirmed' || row.day+' '+row.starts.slice(0,5)<=localNow()) return '';
  const name = load('ballin-name') || {};
  return mine.includes(row.id)
    ? `<form data-action="leave"><input type="hidden" name="slot" value="${esc(row.id)}"><p class="status">Tu es inscrit.</p><button>Me désinscrire</button></form>`
    : `<details><summary>M’inscrire</summary><form data-action="join"><input type="hidden" name="slot" value="${esc(row.id)}">
      <label>Prénom<input name="given" autocomplete="given-name" required maxlength="50" value="${esc(name.given)}"></label>
      <label>Nom<input name="family" autocomplete="family-name" required maxlength="50" value="${esc(name.family)}"></label>
      <p class="muted">Tes nom et prénom sont visibles uniquement par l’administration. Ton appareil permet d’annuler ta participation.</p><button>Confirmer mon inscription</button></form></details>`;
}
function sessionLine(row,counts,mine,forms=true,showTime=true) {
  return `<article class="slot"><strong>${esc(dateLabel(row.day))}</strong>
    <p class="${row.status==='confirmed'?'status':''}">${labels[row.status]}
    ${row.exceptional?' · Exceptionnelle':''}${row.status==='confirmed'&&showTime?' · '+hours(row):''}</p>
    ${holidayFor(row.day)?'<p class="muted">'+esc(holidayFor(row.day))+'</p>':''}
    ${row.note?'<p>'+esc(row.note)+'</p>':''}
    ${row.status==='confirmed'?'<p>'+esc(counts.get(row.id)||0)+' participant(s)</p>':''}
    ${forms?sessionForm(row,mine):''}</article>`;
}
async function dataFor(page) {
  const empty = {sessions:[],counts:new Map(),mine:[],details:{},announcements:[],fresh:false};
  if (!backend || !navigator.onLine) return empty;
  const next = year+1;
  const sessionQuery = page==='accueil'
    ? '?day=gte.'+today()+'&status=eq.confirmed&order=day,starts&limit=24'
    : '?day=gte.'+year+'-01-01&day=lt.'+next+'-01-01&order=day,starts&limit=400';
  const needsSessions = ['accueil','calendrier','admin'].includes(page);
  const [sessions,details,announcements] = await Promise.all([
    needsSessions?api(table('sessions',sessionQuery)):[],
    ['salle','admin'].includes(page)?api(table('details','?id=eq.true')):[],
    ['accueil','admin'].includes(page)?api(table('announcements','?order=created_at.desc&limit=30')):[]
  ]);
  const active = ['accueil','calendrier'].includes(page) ? sessions.filter(row=>row.status==='confirmed') : [];
  const token = active.length ? await playerToken().catch(()=>null) : null;
  const [counts,mine] = await Promise.all([
    active.length?rpc('counts',{slot_ids:active.map(row=>row.id)}):[],
    token?rpc('mine',{},token):[]
  ]);
  return {sessions,counts:new Map(counts.map(row=>[row.session_id,row.total])),mine,details:details[0]||{},announcements,fresh:true};
}
function calendar({sessions,counts,mine}) {
  const weekdays=['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
  const statusText={
    confirmed:'Basket confirmé', planned:'Basket prévu', choice:'Dimanche à choisir',
    holiday:'Vacances vaudoises', closed:'Sans basket', pending:'Planning à confirmer'
  };
  const schedules=months.map((_,index)=>sundaySchedule(year,index,sessions));
  const timestamp=today();
  const monthGrid=(index)=>{
    const {dateStatuses,toChoose}=schedules[index];
    const offset=(new Date(Date.UTC(year,index,1)).getUTCDay()+6)%7;
    const length=new Date(Date.UTC(year,index+1,0)).getUTCDate();
    const blanks='<span class="calendar-blank" aria-hidden="true"></span>';
    const days=Array.from({length},(_,i)=>{
      const date=new Date(Date.UTC(year,index,i+1)).toISOString().slice(0,10);
      const status=dateStatuses.get(date);
      if (!status) {
        const holiday=holidayFor(date);
        return '<span class="calendar-inactive"'+(holiday?' title="'+esc(holiday)+'"':'')+'>'+(i+1)+'</span>';
      }
      const label=[dateLabel(date),statusText[status],holidayFor(date)].filter(Boolean).join(' · ');
      return '<button type="button" class="calendar-day" data-day="'+date+'" data-status="'+status+
        '" aria-label="'+esc(label)+'" aria-pressed="'+(date===selectedDate)+'"'+
        (date===timestamp?' aria-current="date"':'')+'>'+(i+1)+'</button>';
    }).join('');
    const choiceNotice=toChoose
      ? '<p class="calendar-choice">Dimanches à choisir · '+toChoose+' créneau'+(toChoose>1?'x':'')+' à fixer.</p>' : '';
    return '<section class="calendar-month" aria-label="'+months[index]+' '+year+'">'+
      (annual?'<h2>'+months[index]+'</h2>':'')+
      '<div class="calendar-grid">'+weekdays.map(day=>'<span class="calendar-weekday">'+day+'</span>').join('')+
      blanks.repeat(offset)+days+blanks.repeat((7-(offset+length)%7)%7)+'</div>'+choiceNotice+'</section>';
  };
  const status=schedules[month].dateStatuses.get(selectedDate);
  const holiday=holidayFor(selectedDate);
  const confirmed=sessions.filter(row=>row.day===selectedDate && row.status==='confirmed');
  const detail=status==='confirmed' ? confirmed.map(row=>sessionLine(row,counts,mine,true,false)).join('')
    : '<h2>'+esc(dateLabel(selectedDate))+'</h2><p>'+esc(statusText[status]||'Sans basket')+
      (holiday?' · '+esc(holiday):'')+'</p>';
  const selected=annual || !status ? '' : '<section class="card calendar-detail" aria-label="Détails de la date sélectionnée">'+detail+'</section>';
  return '<section class="section-banner"><h1>Calendrier</h1><div class="section-art" aria-hidden="true"><span class="sport-icon sport-icon--calendar"><i></i><b></b></span></div></section>'+
    '<div class="card calendar-card"><div class="calendar-toolbar">'+
    '<button data-calendar="prev" aria-label="Période précédente">‹</button><h2>'+(annual?'':months[month]+' ')+year+'</h2>'+
    '<button data-calendar="next" aria-label="Période suivante">›</button></div>'+
    '<button class="calendar-mode" data-calendar="mode">Vue '+(annual?'mensuelle':'annuelle')+'</button>'+
    '<div class="'+(annual?'calendar-year':'')+'">'+(annual?months.map((_,index)=>monthGrid(index)).join(''):monthGrid(month))+'</div>'+
    '<ul class="calendar-legend">'+['planned','confirmed','choice','holiday','closed'].map(key=>
      '<li data-status="'+key+'">'+statusText[key]+'</li>').join('')+'</ul>'+
    '<p><a href="https://www.vd.ch/formation/jours-feries-et-vacances-scolaires/jours-feries-et-vacances-scolaires-2027">Calendrier scolaire vaudois 2027</a></p></div>'+selected;
}
function finances() {
  return '<section class="section-banner"><h1>Paiements</h1><div class="section-art" aria-hidden="true"><span class="sport-icon sport-icon--wallet"><i></i><b></b></span></div></section>'+
    '<section class="card"><h2>Jouer une session</h2><p class="session-price">5 CHF <span>pour 2 heures de basket</span></p><p>Coordonnées de paiement à venir.</p></section>'+
    '<section class="card" id="soutien"><h2>Soutenir Straight Ballin</h2><p>Communes, entreprises et particuliers peuvent contribuer aux frais de l’association avec un don du montant de leur choix.</p><p>Les modalités pour faire un don seront indiquées ici dès qu’elles seront disponibles.</p></section>';
}
function venue({details}) {
  return `<section class="section-banner"><h1>Le terrain</h1><div class="section-art" aria-hidden="true"><span class="sport-icon sport-icon--court" aria-hidden="true"><i></i><b></b></span></div></section><section class="card"><h2>Salle de gymnastique Au Sorbier</h2><p>Route de Veytay 16, 1295 Mies</p>
    <p><a href="https://www.google.com/maps/dir/?api=1&amp;destination=Route+de+Veytay+16%2C+1295+Mies">Itinéraire Google Maps</a></p>
    <p><a href="https://www.mies.ch/N2436/enfance-et-jeunesse.html">Adresse publiée par la commune</a></p>
    <p>${details.practical?esc(details.practical).replaceAll('\n','<br>'):'Accès à la salle et stationnement à confirmer.'}</p></section>
    <section class="card"><h2>Règles de la salle Au Sorbier</h2>
    <h3>Avant d’entrer</h3>
    <ul><li>Chaussures de salle propres à semelles claires, portées uniquement à l’intérieur. Les semelles noires sont interdites, de même que les chaussures de ville.</li>
    <li>On attend le responsable de la séance. Personne n’entre avant lui.</li>
    <li>On arrive à l’heure et on respecte le créneau, ni avant ni après.</li></ul>
    <h3>Pendant la séance</h3>
    <ul><li>Pas de nourriture ni de boissons dans la salle. Pas de fumée.</li>
    <li>Le petit matériel de l’école est réservé à l’usage scolaire. Les tapis et les engins restent dans la salle.</li>
    <li>Si on déplace un engin, on le soulève pour éviter de griffer le sol.</li>
    <li>Pas de jeux qui risquent d’abîmer la salle.</li><li>Pas de chaussures dans les douches.</li>
    <li>On suit toujours les consignes du concierge.</li></ul>
    <h3>En cas de dégât</h3>
    <ul><li>On prévient tout de suite le responsable de la séance, qui avertit le concierge.</li>
    <li>Les réparations sont facturées au groupe.</li></ul>
    <h3>À la fin</h3>
    <ul><li>On remet en place ce qu’on a déplacé.</li><li>Tout le monde sort avant le responsable.</li>
    <li>Le responsable éteint la lumière et ferme la salle à clé.</li></ul>
    <p><strong>Le non-respect du règlement peut faire perdre la salle à tout le groupe.</strong></p>
    <details class="venue-rules"><summary>Lire le règlement complet de la commune</summary>
    <h3>Règlement d’utilisation de la salle de gymnastique Au Sorbier</h3>
    <h4>1. Conditions générales</h4>
    <p>La Municipalité de Mies est seule compétente pour mettre la salle de gymnastique à la disposition du public. En principe les locaux sont mis à disposition des sociétés du 1er septembre au 30 juin de 16h30 à 22h, du lundi au vendredi.</p>
    <p>Les sociétés qui désirent utiliser ces locaux doivent adresser, chaque année, avant le 31 mai, une demande écrite à la Municipalité. Les utilisateurs de ces locaux doivent se conformer aux dispositions ci-après et suivre les instructions que peut leur donner le concierge.</p>
    <p>Le prix de location est fixé par la Municipalité de Mies (annexe 1). Lorsque la salle est attribuée à une société ou un club sportif pour des entraînements hebdomadaires durant tout ou partie de l’année scolaire, la location est due même si un cours est annulé. La facturation est basée sur la réservation qui a été faite pour la saison et selon le calendrier scolaire vaudois.</p>
    <p>Un dédit en cours de saison n’est en principe pas possible. Pour des cas exceptionnels, une demande écrite doit être envoyée à la Municipalité. Le prix de location reste dû jusqu’à la fin de la saison, sauf si les locaux peuvent être reloués.</p>
    <p>En cas de location ponctuelle, un état des lieux sera effectué avant la prise et la restitution des locaux. Selon les cas, une caution pourra être exigée ; elle sera restituée après la reconnaissance des lieux.</p>
    <p>Il appartient à l’utilisateur de prendre toutes les mesures d’organisation dictées par les circonstances et d’assumer toute responsabilité pouvant découler de l’utilisation des locaux en lieu et place de la Commune, en contractant une assurance RC.</p>
    <h4>2. Règlement d’utilisation</h4>
    <p><strong>2.1</strong> L’horaire doit être strictement respecté ; en particulier les salles sont libérées à 22h00 et les vestiaires à 22h15 au plus tard.</p>
    <p><strong>2.2</strong> Les salles ne sont en principe pas mises à disposition des sociétés le samedi, le dimanche, les jours fériés et pendant les vacances scolaires vaudoises. Toute dérogation à ces dispositions fera l’objet d’une demande écrite à la Municipalité, présentée au moins 2 semaines à l’avance.</p>
    <p><strong>2.3</strong> L’accès aux salles est réglementé. Le responsable de la société reçoit un badge contre une caution de CHF 50.- et il n’a accès à la salle qu’en fonction de l’horaire accordé. Personne ne doit entrer dans la salle avant le responsable et en sortir après lui.</p>
    <p><strong>2.4</strong> Les agrès sont à disposition des sociétés, par contre le petit matériel est réservé à l’usage scolaire. Une armoire peut être mise à disposition des sociétés, contre une caution de CHF 50.-. Pour l’utilisation de la sono, prière de s’adresser au concierge.</p>
    <p><strong>2.5</strong> Les sociétés sont responsables des dommages que leurs membres pourraient causer au mobilier, aux engins, au bâtiment et à ses abords. Les dégâts causés ou constatés par les utilisateurs sont annoncés immédiatement au concierge. Les frais de réparation seront à la charge de la société.</p>
    <p><strong>2.6</strong> Les usagers doivent être chaussés de pantoufles utilisées uniquement en salle. Il est strictement interdit de pénétrer dans la salle de gymnastique avec des chaussures ou avec des pantoufles à semelle noire.</p>
    <p><strong>2.7</strong> En principe, la galerie de la salle de gymnastique est fermée. Sur demande, elle sera ouverte pour accueillir le public.</p>
    <p><strong>2.8</strong> Il est interdit :<br>a) de sortir les tapis de gymnastique ou engins quelconques de la salle ;<br>b) de fumer, de vendre et de consommer de la nourriture et des boissons dans la salle de gymnastique et sur la galerie.</p>
    <p><strong>2.9</strong> En cas de manifestations sportives, les sociétés peuvent demander à la Municipalité la mise à disposition de la cafétéria.</p>
    <p><strong>2.10</strong> Les jeux et activités susceptibles de causer des dommages aux locaux ne sont pas tolérés.</p>
    <p><strong>2.11</strong> Les usagers doivent se conformer en tout temps aux directives du concierge.</p>
    <p><strong>2.12</strong> L’autorisation d’utiliser la salle de gymnastique peut être retirée en tout temps en cas de négligence ou d’inobservation du présent règlement.</p>
    <p>Règlement adopté par la Municipalité de Mies dans sa séance du 17 septembre 1996. Modifications admises par la Municipalité de Mies dans ses séances du 25 mars 2019 et du 18 mai 2020.</p>
    </details>
    ${details.pdf_path?'<p><button data-pdf="'+esc(details.pdf_path)+'">Ouvrir le PDF officiel</button></p>':''}</section>`;
}
function home({sessions,counts,mine,announcements,fresh}) {
  const next = sessions.find(row=>row.day+' '+row.ends.slice(0,5)>localNow());
  return `<section class="hero"><img class="hero-logo" src="club-logo.jpg" alt="Emblème Straight Ballin" width="384" height="384"><p>Basket à Mies</p><h1>Prochaine session</h1>
    ${next?sessionLine(next,counts,mine):'<p>'+(fresh?'Aucune session confirmée à venir.':'Les réservations ne sont pas disponibles.')+'</p>'}
    <p><a href="#calendrier">Consulter le calendrier</a> · <a href="#paiements">5 CHF la session de 2 h</a></p></section>
    <section class="card"><h2>Annonces</h2>${fresh?(announcements.map(row=>'<p>'+esc(row.body)+'</p>').join('')||'<p>Aucune annonce publiée.</p>'):'<p>Annonces indisponibles.</p>'}</section>`;
}
async function administration(data) {
  if (!backend) return '<h1>Administration</h1><p>Connexion à configurer.</p>';
  if (!admin) return `<h1>Administration</h1><section class="card"><form data-action="login">
    <label>Adresse e-mail<input type="email" name="email" autocomplete="username" required></label>
    <label>Mot de passe<input type="password" name="password" autocomplete="current-password" required></label><button>Me connecter</button></form></section>`;
  if (admin.expires_at <= Date.now()/1000 + 30) {
    admin=await api('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:admin.refresh_token}});
  }
  if (!await rpc('admin_access',{},admin.access_token)) {
    admin=null;
    return '<h1>Administration</h1><p>Accès réservé aux administrateurs autorisés.</p>';
  }
  const {sessions,details,announcements} = data;
  const row = sessions.find(item=>item.id===selectedAdminSlot);
  const attendees = row ? await rpc('admin_list',{slot:row.id},admin.access_token) : [];
  const statusOptions = Object.entries(labels).map(([key,label])=>
    `<option value="${key}" ${key===row?.status?'selected':''}>${label}</option>`).join('');
  const adminUser = await api('/auth/v1/user',{token:admin.access_token});
  const factor = adminUser.factors?.find(item=>item.factor_type==='totp'&&item.status==='verified');
  const claims = JSON.parse(atob(admin.access_token.split('.')[1].replaceAll('-','+').replaceAll('_','/')));
  const mfa = claims.aal==='aal2';
  const payment = mfa ? (await api(table('payment_admin','?id=eq.true'),{token:admin.access_token}))[0] : {};
  return `<h1>Administration</h1><button data-logout>Déconnexion</button>
    <section class="card"><h2>Sessions · ${year}</h2>
    <div class="toolbar"><button data-calendar="year-prev">Année précédente</button><button data-calendar="year-next">Année suivante</button></div>
    <label>Session<select id="session-select"><option value="">Créer une session</option>${sessions.map(item=>
      `<option value="${esc(item.id)}" ${item.id===row?.id?'selected':''}>${esc(item.day)} · ${hours(item)} · ${labels[item.status]}</option>`).join('')}</select></label>
    <form data-action="session">
    <label>Date<input type="date" name="day" value="${esc(row?.day)}" required></label>
    <label>Début<input type="time" name="starts" required value="${esc(row?.starts.slice(0,5)||'10:30')}"></label>
    <label>Fin<input type="time" name="ends" required value="${esc(row?.ends.slice(0,5)||'12:30')}"></label>
    <label>Statut<select name="status">${statusOptions}</select></label>
    <label>Tarif horaire en CHF<input type="number" name="rate" min="0" max="1000" step=".01" required value="${(row?.rate_cents ?? 1500)/100}"></label>
    <label>Facturabilité<select name="billable"><option value="false">Non facturable</option><option value="true" ${row?.billable?'selected':''}>Facturable</option></select></label>
    <label>Comptabilisation<select name="billing"><option value="forecast">Prévision</option><option value="final" ${row?.billing==='final'?'selected':''}>Définitif</option></select></label>
    <label>Session exceptionnelle<select name="exceptional"><option value="false">Non</option><option value="true" ${row?.exceptional?'selected':''}>Oui</option></select></label>
    <label>Note publique<textarea name="note" maxlength="500">${esc(row?.note)}</textarea></label><button>Enregistrer la session</button></form>
    ${row?.billing==='forecast'?'<button data-archive="'+esc(row.id)+'">Archiver la session</button>':''}</section>
    ${row?`<section class="card"><h2>Inscriptions</h2>${attendees.map(item=>
      `<p>${esc(item.first_name)} ${esc(item.last_name)} <button data-player="${esc(item.owner)}">Retirer</button></p>`).join('')||'<p>Aucune inscription.</p>'}</section>`:''}
    <section class="card"><h2>Annonces</h2><form data-action="announcement"><label>Annonce<textarea name="body" maxlength="2000" required></textarea></label><button>Publier</button></form>
    ${announcements.map(item=>`<p>${esc(item.body)} <button data-announcement="${esc(item.id)}">Retirer</button></p>`).join('')}</section>
    <section class="card"><h2>Salle, règlement et coordonnées bancaires</h2>
    ${mfa?`<form data-action="details">
      <label>Informations pratiques<textarea name="practical" maxlength="5000">${esc(details.practical)}</textarea></label>
      <label>Nouveau PDF officiel<input type="file" name="pdf" accept="application/pdf"></label>
      <label>Résumé validé du PDF<textarea name="summary" maxlength="10000">${esc(details.summary)}</textarea></label>
      <label><span><input type="checkbox" name="approved" ${details.summary_approved?'checked':''}> Résumé vérifié et validé</span></label>
      <button>Enregistrer les informations de salle</button></form>
      <form data-action="payments"><p>Coordonnées enregistrées pour l’administration. La diffusion aux joueurs est désactivée.</p>
      <label>Titulaire<input name="account_holder" maxlength="150" value="${esc(payment?.account_holder)}"></label>
      <label>IBAN<input name="iban" maxlength="45" value="${esc(payment?.iban)}"></label>
      <label>TWINT<input name="twint" maxlength="500" value="${esc(payment?.twint)}"></label><button>Enregistrer les coordonnées</button></form>`
    : factor?`<form data-action="mfa" data-factor="${esc(factor.id)}"><label>Code de l’application d’authentification<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required></label><button>Vérifier le code</button></form>`
    : '<p>Active la double authentification pour modifier ces informations.</p><button data-enroll>Configurer la double authentification</button>'}</section>
    <section class="card"><h2>Journal</h2><button data-audit>Voir les 30 dernières actions</button><div id="audit"></div></section>`;
}
const pages={accueil:home,calendrier:calendar,salle:venue,paiements:finances,admin:()=>'<h1>Administration</h1><p>Accès administrateur en cours de configuration.</p>'};
async function render({background=false}={}) {
  const version=++viewVersion;
  const hash=location.hash.slice(1);
  const page=Object.hasOwn(pages,hash)?hash:'accueil';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash==='#'+page) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (!background) app.innerHTML='<p>Chargement…</p>';
  try {
    let data;
    try { data=await dataFor(page); }
    catch { data={sessions:[],counts:new Map(),mine:[],details:{},announcements:[],fresh:false}; }
    const html=await pages[page](data);
    if (version!==viewVersion) return;
    app.innerHTML=(notice?'<p class="notice" role="status">'+esc(notice)+'</p>':'')+html;
    notice='';
  } catch(error) {
    if (version===viewVersion) app.innerHTML='<p class="notice">'+esc(error.message)+'</p>';
  }
}
async function action(task,{reload=true}={}) {
  if (requestInProgress) return;
  requestInProgress=true;
  try {
    await task();
    if (reload) await render();
  } catch(error) {
    app.querySelector('[data-error]')?.remove();
    const feedback=document.createElement('p');
    feedback.dataset.error='';
    feedback.className='notice';
    feedback.setAttribute('role','alert');
    feedback.textContent=error.message;
    app.prepend(feedback);
  } finally { requestInProgress=false; }
}
app.addEventListener('submit',event=>{
  const form=event.target;
  event.preventDefault();
  const data=Object.fromEntries(new FormData(form));
  const token=admin?.access_token;
  action(async()=>{
    if (form.dataset.action==='join') {
      const response=await rpc('join',{slot:data.slot,given:data.given,family:data.family},await playerToken(true));
      if (response) throw new Error(response);
      save('ballin-name',{given:data.given,family:data.family});
      notice='Inscription confirmée.';
    } else if (form.dataset.action==='leave') {
      await rpc('leave',{slot:data.slot},await playerToken());
      notice='Inscription annulée.';
    } else if (form.dataset.action==='login') {
      admin=await api('/auth/v1/token?grant_type=password',{method:'POST',body:data});
    } else if (form.dataset.action==='session') {
      if (data.billing==='final' && !confirm('Valider définitivement ce coût ?')) return;
      const body={day:data.day,starts:data.starts,ends:data.ends,status:data.status,note:data.note,
        rate_cents:Math.round(Number(data.rate)*100),billing:data.billing,
        billable:data.billable==='true',exceptional:data.exceptional==='true'};
      await api(table('sessions',selectedAdminSlot?'?id=eq.'+selectedAdminSlot:''),{
        method:selectedAdminSlot?'PATCH':'POST',body,token,prefer:'return=minimal'});
      year=Number(data.day.slice(0,4));
      notice='Session enregistrée.';
    } else if (form.dataset.action==='announcement') {
      await api(table('announcements'),{method:'POST',body:data,token});
      notice='Annonce publiée.';
    } else if (form.dataset.action==='mfa') {
      const path='/auth/v1/factors/'+encodeURIComponent(form.dataset.factor);
      const challenge=await api(path+'/challenge',{method:'POST',token,body:{}});
      admin=await api(path+'/verify',{method:'POST',token,body:{challenge_id:challenge.id,code:data.code}});
      admin.expires_at ||= Math.floor(Date.now()/1000)+admin.expires_in;
    } else if (form.dataset.action==='details') {
      const body={practical:data.practical,summary:data.approved?data.summary:'',summary_approved:!!data.approved};
      if (data.pdf?.size) {
        if (data.pdf.size>10485760 || data.pdf.type!=='application/pdf' ||
          await data.pdf.slice(0,5).text()!=='%PDF-') throw new Error('Sélectionne un PDF valide de 10 Mo maximum.');
        body.pdf_path=crypto.randomUUID()+'.pdf';
        body.summary='';
        body.summary_approved=false;
        await api('/storage/v1/object/ballin-rules/'+body.pdf_path,{method:'POST',token,body:data.pdf});
      }
      if (body.summary && !confirm('Publier le résumé validé ?')) return;
      await api(table('details','?id=eq.true'),{method:'PATCH',token,body});
      notice='Informations enregistrées.';
    } else if (form.dataset.action==='payments') {
      if (!confirm('Modifier les coordonnées bancaires enregistrées ?')) return;
      data.iban=data.iban.replace(/\s/g,'').toUpperCase();
      await api(table('payment_admin','?id=eq.true'),{method:'PATCH',token,body:data});
      notice='Coordonnées enregistrées.';
    }
  });
});
app.addEventListener('change',event=>{
  if (event.target.id==='session-select') {
    selectedAdminSlot=event.target.value;
    render();
  }
});
app.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if (!button) return;
  const {day,calendar,archive,player:owner,announcement,pdf}=button.dataset;
  const token=admin?.access_token;
  if (day) {
    selectedDate=day;
    month=Number(day.slice(5,7))-1;
    annual=false;
    render({background:true}).then(()=>app.querySelector('[data-day="'+day+'"]')?.focus({preventScroll:true}));
  } else if (calendar) {
    if (calendar==='mode') annual=!annual;
    else if (annual || calendar.startsWith('year')) year+=calendar.endsWith('prev')?-1:1;
    else {
      const moved=new Date(Date.UTC(year,month+(calendar==='prev'?-1:1),1));
      year=moved.getUTCFullYear();
      month=moved.getUTCMonth();
    }
    year=Math.max(2020,Math.min(2099,year));
    const prefix=year+'-'+String(month+1).padStart(2,'0');
    if (!selectedDate.startsWith(prefix)) selectedDate=today().startsWith(prefix)?today():prefix+'-01';
    selectedAdminSlot='';
    render({background:true}).then(()=>app.querySelector('[data-calendar="'+calendar+'"]')?.focus({preventScroll:true}));
  } else if (archive && confirm('Archiver cette session et fermer les inscriptions ?')) {
    action(async()=>{
      await api(table('sessions','?id=eq.'+archive),{method:'PATCH',body:{status:'archived',billable:false},token});
      selectedAdminSlot='';
    });
  } else if (owner && confirm('Retirer cette inscription ?')) {
    action(()=>rpc('admin_remove',{slot:selectedAdminSlot,player:owner},token));
  } else if (announcement && confirm('Retirer cette annonce ?')) {
    action(()=>api(table('announcements','?id=eq.'+announcement),{method:'DELETE',token}));
  } else if (pdf) {
    action(async()=>{
      const result=await api('/storage/v1/object/sign/ballin-rules/'+encodeURIComponent(pdf),
        {method:'POST',body:{expiresIn:180}});
      const signed=result.signedURL || result.signedUrl;
      if (!signed?.startsWith('/object/sign/ballin-rules/')) throw new Error('Lien PDF indisponible.');
      const link=document.createElement('a');
      link.href=backend.url+'/storage/v1'+signed;
      link.textContent='Ouvrir le PDF officiel';
      link.target='_blank';
      link.rel='noopener noreferrer';
      button.replaceWith(link);
      link.focus();
    },{reload:false});
  } else if ('logout' in button.dataset) {
    action(async()=>{
      admin=null;
      await api('/auth/v1/logout?scope=local',{method:'POST',token}).catch(()=>null);
    });
  } else if ('enroll' in button.dataset) {
    action(async()=>{
      const response=await api('/auth/v1/factors',{method:'POST',token,body:{factor_type:'totp'}});
      button.outerHTML=`<p>Ajoute cette clé à ton application d’authentification <code>${esc(response.totp.secret)}</code></p>
        <form data-action="mfa" data-factor="${esc(response.id)}"><label>Code à six chiffres<input name="code" inputmode="numeric" pattern="[0-9]{6}" required></label><button>Activer</button></form>`;
    },{reload:false});
  } else if ('audit' in button.dataset) {
    action(async()=>{
      const events=await api(table('audit','?order=at.desc&limit=30'),{token});
      document.querySelector('#audit').innerHTML=events.map(item=>`<p>${esc(new Date(item.at).toLocaleString('fr-CH',{
        timeZone:'Europe/Zurich'}))} · ${esc(item.action)} · ${esc(item.target)}</p>`).join('')||'<p>Journal vide.</p>';
    },{reload:false});
  }
});
window.addEventListener('hashchange',()=>render());
window.addEventListener('offline',()=>render());
window.addEventListener('online',()=>render());
document.addEventListener('visibilitychange',()=>{
  if (document.visibilityState==='visible' && location.hash!=='#admin') render({background:true});
});
setInterval(()=>{
  if (document.visibilityState==='visible' && location.hash!=='#admin' && !requestInProgress &&
    !app.querySelector('details[open]') && !app.contains(document.activeElement)) render({background:true});
},30000);
window.addEventListener('pagehide',()=>{ admin=null; app.replaceChildren(); });
window.addEventListener('pageshow',event=>{ if (event.persisted) render(); });
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(()=>{});
render();
