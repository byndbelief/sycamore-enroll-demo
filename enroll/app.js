/* Sycamore Creek enrollment app: demo with sample data only. Nothing is sent anywhere. */
/* Sycamore Creek enrollment app: the core (state and rules), no screen code.
   Runs in the browser (window.ENR) and in Node for tests (module.exports).
   Times are school-local (Pacific) wall-clock strings "YYYY-MM-DDTHH:MM", compared and shifted as if UTC,
   so the demo never depends on the viewer's time zone. Sample data only: nothing is sent anywhere. */
(function (root) {
'use strict';

// ---------- time ----------
function ms(t) { return Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), +(t.slice(11, 13) || 0), +(t.slice(14, 16) || 0)); }
function iso(m) { var d = new Date(m); return d.toISOString().slice(0, 16); }
function addDays(t, n) { return iso(ms(t) + n * 864e5); }
function day(t) { return t.slice(0, 10); }
function at(d, hm) { return d + 'T' + (hm || '00:00'); }
function daysBetween(a, b) { return Math.round((ms(day(b) + 'T00:00') - ms(day(a) + 'T00:00')) / 864e5); }
function weekStart(t) { var d = new Date(ms(day(t) + 'T00:00')); var wd = (d.getUTCDay() + 6) % 7; return day(iso(d.getTime() - wd * 864e5)); }

// ---------- random, seeded (the same seed and list always give the same order) ----------
function hash32(str) { var h = 2166136261 >>> 0; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
function rng(seedStr) { var a = hash32(seedStr) || 1; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function fingerprint(list) { var s = list.join('|'); var a = hash32(s).toString(16), b = hash32('x' + s).toString(16); a = ('00000000' + a).slice(-8); b = ('00000000' + b).slice(-8); return a + b; }
function newSeed(r) { r = r || Math.random; function five() { return String(10000 + Math.floor(r() * 90000)); } return five() + '-' + five() + '-' + five(); }

// ---------- grades ----------
var GRADES = ['TK', 'K', '1', '2', '3', '4', '5', '6', '7', '8'];
// The school's published ages (Enrollment Timeline, read 7 Dec 2026), for the school year starting fall Y:
// TK = turns 4 by Sep 1 of Y; K = 5 by June 1 of Y; grades 1-8 = 6..13 by June 1. A child who turns 5 after June 1 has two years of kindergarten (TK).
function gradeFor(dob, fallYear) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  var y = +dob.slice(0, 4), md = dob.slice(5);
  var june = fallYear - y; if (md > '06-01') june--;
  if (june >= 5) { var idx = june - 4; return idx > 9 ? null : GRADES[idx]; }
  var sep = fallYear - y; if (md > '09-01') sep--;
  return sep >= 4 ? 'TK' : null;
}

// ---------- roles: who can do what (People and roles) ----------
var ROLES = { office: 'Office', director: 'Director', marketing: 'Marketing (Bloomwell)' };   // office and enrollment are one role for now (Erik, 8 Dec 2026)
var PERMS = {
  results:   { office: 1, enroll: 1, director: 1, marketing: 1 },
  families:  { office: 1, enroll: 1, director: 1, marketing: 0 },
  tours:     { office: 1, enroll: 1, director: 1, marketing: 0 },
  docs:      { office: 1, enroll: 1, director: 1, marketing: 0 },
  iep:       { office: 0, enroll: 0, director: 1, marketing: 0 },
  window:    { office: 1, enroll: 1, director: 1, marketing: 0 },
  draw:      { office: 1, enroll: 1, director: 1, marketing: 0 },
  signoff:   { office: 0, enroll: 0, director: 1, marketing: 0 },
  offers:    { office: 1, enroll: 1, director: 1, marketing: 0 },
  emails:    { office: 1, enroll: 1, director: 1, marketing: 0 },
  handoff:   { office: 1, enroll: 1, director: 1, marketing: 0 },
  people:    { office: 0, enroll: 0, director: 1, marketing: 0 },
  audit:     { office: 1, enroll: 1, director: 1, marketing: 0 }
};
function can(role, what) { return !!(PERMS[what] && PERMS[what][role]); }
var STAFF = { office: 'Office', enroll: 'Office', director: 'Sarah', marketing: 'Bloomwell team', system: 'System' };   // the name logged for a role; the app sets it to whoever is signed in

// ---------- sources ----------
var SOURCES = { fb_ad: 'Facebook ad', fb_lead: 'Facebook lead form', google: 'Google search ad', instagram: 'Instagram', friend: 'A friend', website: 'Website', event: 'School event', unknown: 'Not known' };
var SAID = { friend: 'A friend or family', website: 'Our website', event: 'A school event', social: 'Social media', other: 'Other' };
var TAG_SRC = { facebook: 'fb_ad', fb: 'fb_ad', fblead: 'fb_lead', google: 'google', instagram: 'instagram' };
function sourceFrom(tag, said) {
  if (tag && tag.src && TAG_SRC[tag.src]) return { kind: TAG_SRC[tag.src], campaign: tag.c ? campaignName(tag.c) : '', said: said || '' };
  var k = said === 'friend' ? 'friend' : said === 'website' ? 'website' : said === 'event' ? 'event' : 'unknown';
  return { kind: k, campaign: '', said: said || '' };
}
function campaignName(slug) { return String(slug).replace(/[^a-z0-9-]/gi, '').replace(/-/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }); }
function slug(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
function adLink(base, where, campaign, page) { var src = { Facebook: 'facebook', Instagram: 'instagram', Google: 'google' }[where] || 'facebook'; return base + (page === 'interest' ? 'interest' : 'tour') + '?src=' + src + '&c=' + slug(campaign || 'campaign'); }

// ---------- state ----------
function blankState(now) {
  return {
    v: 1, now: now, seq: 1, appSeq: 100,
    cfg: {
      year: 2027, label: '2027–28',
      open: '2027-01-08T12:00', close: '2027-02-05T12:00', lottery: '2027-02-17T16:00', offers: '2027-02-18T09:00',
      acceptDays: 7, packetDue: '2027-03-19',
      // the school's published lottery preferences, in its order (Enrollment Timeline, read 7 Dec 2026)
      priorities: [{ k: 'staff', en: 'Child of a teacher, staff or board member', how: 'Checked by the director · up to 10% of enrollment' },
                   { k: 'sib', en: 'Brother or sister enrolled now', how: 'Checked against current students' },
                   { k: 'county', en: 'Lives in Orange County', how: 'Checked with two proofs of residency' },
                   { k: 'local', en: 'Attends, or lives in the boundary of, the neighborhood public school', how: 'Checked against the address' }],
      seats: { TK: 20, K: 14, 1: 3, 2: 2, 3: 2, 4: 1, 5: 2, 6: 4, 7: 1, 8: 0 },
      autoOffer: true, remind: true,
      signer: ''   // who the emails come from: a person's name, set on Email wording (9 Dec 2026)
    },
    families: [], tours: [], bookings: [], apps: [], draws: {}, emails: [], audit: [], notes: [], exports: [], plan: [],
    current: [], backAsked: null,   // students here this year, and whether each is coming back (9 Dec 2026)
    staff: [{ id: 's1', name: 'Office', email: 'office@school.example', role: 'office' },
            { id: 's3', name: 'Sarah', email: 'sarah@school.example', role: 'director' }, { id: 's4', name: 'Bloomwell team', email: 'team@agency.example', role: 'marketing' }],
    tplText: {}
  };
}
function id(S, p) { return p + (S.seq++); }
function fam(S, fid) { for (var i = 0; i < S.families.length; i++) if (S.families[i].id === fid) return S.families[i]; return null; }
function app(S, aid) { for (var i = 0; i < S.apps.length; i++) if (S.apps[i].id === aid) return S.apps[i]; return null; }
function tour(S, tid) { for (var i = 0; i < S.tours.length; i++) if (S.tours[i].id === tid) return S.tours[i]; return null; }
function appsOf(S, fid) { return S.apps.filter(function (a) { return a.fam === fid; }); }
function log(S, who, kind, text, t) { S.audit.push(Object.freeze({ at: t || S.now, who: who, kind: kind, text: text })); }

function windowState(S, t) { t = t || S.now; if (t < S.cfg.open) return 'before'; if (t <= S.cfg.close) return 'open'; return 'closed'; }

// ---------- emails (templates in English and Spanish; shown on screen, never sent) ----------
var TPL = {
  interest: { name: 'Interest confirmation', en: 'You’re on the interest list', es: 'Ya está en la lista de interés' },
  tour:     { name: 'Tour confirmation', en: 'Your tour is booked: {tour}', es: 'Su visita está reservada: {tour}' },
  tourrem:  { name: 'Tour reminder', en: 'Your tour is tomorrow', es: 'Su visita es mañana' },
  thanks:   { name: 'Thanks for visiting', en: 'Thanks for visiting Sycamore Creek', es: 'Gracias por visitar Sycamore Creek' },
  missed:   { name: 'Sorry we missed you', en: 'Sorry we missed you: book another date', es: 'Lo extrañamos: reserve otra fecha' },
  open:     { name: 'Applications open', en: 'Applications for {year} are open', es: 'Las solicitudes para {year} están abiertas' },
  last:     { name: 'Last week to apply', en: 'One week left to apply', es: 'Queda una semana para solicitar' },
  recv:     { name: 'Application received', en: 'Application received: {student}, {grade}', es: 'Solicitud recibida: {student}, {grade}' },
  offer:    { name: 'Offer', en: 'A seat for {student} at Sycamore Creek', es: 'Un lugar para {student} en Sycamore Creek' },
  offrem:   { name: 'Offer reminder', en: '2 days left to accept {student}’s seat', es: 'Quedan 2 días para aceptar el lugar de {student}' },
  wait:     { name: 'Waitlist', en: '{student} is #{n} on the {grade} waitlist', es: '{student} está en el n.º {n} de la lista de espera de {grade}' }
};
function fill(s, v) { return s.replace(/\{(\w+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; }); }
function email(S, f, tpl, vars, a) {
  vars = vars || {}; vars.year = vars.year || S.cfg.label;
  var e = { id: id(S, 'e'), fam: f.id, app: a ? a.id : null, tpl: tpl, lang: f.lang, at: S.now, vars: vars, subject: fill(TPL[tpl][f.lang] || TPL[tpl].en, vars), from: signer(S) };
  var lt = liveText(S, tpl, f.lang); if (lt) e.custom = { subject: lt.subject, body: lt.body, v: lt.v };
  S.emails.push(e); return e;
}

// who an email comes from: the name the office typed, or the office itself. Emails already sent keep the name they went out with.
var OFFICE_NAME = 'The enrollment office';
function signer(S) { return (S.cfg.signer || '').trim() || OFFICE_NAME; }
function setSigner(S, name, who) { if (!can(who, 'emails')) return { err: 'role' }; name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40); if (/[<>@{}]/.test(name)) return { err: 'name' }; var was = signer(S); S.cfg.signer = name; if (signer(S) !== was) log(S, STAFF[who], 'Emails', 'Emails now come from ' + signer(S) + ' (was ' + was + ')'); return { ok: true, name: signer(S) }; }

// ---------- family actions ----------
function joinInterest(S, d) {
  if (!d.first || !d.email) return { err: 'missing' };
  var f = { id: id(S, 'f'), parent: { first: d.first.trim(), last: (d.last || '').trim(), email: d.email.trim(), phone: (d.phone || '').trim(), addr: d.addr || '' },
            lang: d.lang === 'es' ? 'es' : 'en', grade: d.grade || '', source: sourceFrom(d.tag, d.said), joined: S.now, kids: d.kids || [] };
  if (d.leadForm) f.source = { kind: 'fb_lead', campaign: d.campaign || '', said: '' };
  else if (d.campaign && f.source.kind !== 'friend' && f.source.kind !== 'website' && f.source.kind !== 'event' && f.source.kind !== 'unknown') f.source.campaign = d.campaign;
  S.families.push(f);
  email(S, f, 'interest', { parent: f.parent.first });
  return { fam: f };
}
function booked(S, tid) { return S.bookings.filter(function (b) { return b.tour === tid && b.status === 'booked'; }).length; }   // one place is one family, however many of them come (Erik, 8 Dec 2026)
function party(b) { return (b.adults || 0) + (b.kids || 0); }   // how many people that family is bringing: for the office to know, not for the count
function seatsLeft(S, tid) { var t = tour(S, tid); return t ? t.cap - booked(S, tid) : 0; }
function bookTour(S, fid, tid, adults, grade, kids) {
  var t = tour(S, tid), f = fam(S, fid); adults = +adults || 1; kids = Math.max(0, +kids || 0);
  if (!t || !f) return { err: 'missing' };
  if (at(t.date, t.start) <= S.now) return { err: 'past' };
  if (seatsLeft(S, tid) < 1) return { err: 'full', tour: t };
  S.bookings.filter(function (b) { return b.fam === fid && b.status === 'booked' && at(tour(S, b.tour).date, tour(S, b.tour).start) > S.now; })
    .forEach(function (b) { b.status = 'moved'; });
  var b = { id: id(S, 'b'), tour: tid, fam: fid, adults: adults, kids: kids, grade: grade || f.grade, at: S.now, status: 'booked', came: null };
  S.bookings.push(b);
  email(S, f, 'tour', { parent: f.parent.first, tour: t.date }, null);
  return { booking: b };
}
function cancelBooking(S, bid) { var b = S.bookings.filter(function (x) { return x.id === bid; })[0]; if (!b) return { err: 'missing' }; b.status = 'cancelled'; return { booking: b }; }

function apply(S, fid, d) {
  var f = fam(S, fid); if (!f) return { err: 'missing' };
  var ws = windowState(S);
  if (ws === 'before') return { err: 'not-open' };
  var g = d.grade, fit = gradeFor(d.dob, S.cfg.year);
  if (!d.first || !d.last || !d.dob || !g) return { err: 'missing' };
  if (!fit) return { err: 'dob' };
  var a = { id: 'SC27-' + ('0000' + (++S.appSeq)).slice(-4), fam: fid, child: { first: d.first.trim(), last: d.last.trim(), dob: d.dob, grade: g, school: d.school || '', gradeNote: fit !== g ? (d.gradeNote || '') : '' },
            pri: { sib: d.sib || null, staff: !!d.staff, county: !!d.county, local: !!d.local }, at: S.now, inWindow: ws === 'open', status: 'applied',
            group: null, drawn: null, wl: null, offer: null, decided: null, packet: null, exported: null };
  S.apps.push(a);
  log(S, 'Family', 'Application', 'Application ' + a.id + ' from ' + f.parent.first + ' ' + f.parent.last + (a.inWindow ? '' : ' (after the window)'));
  if (!a.inWindow) {
    var lastDraw = S.draws[g];
    if (lastDraw) { a.status = 'waitlist'; a.wl = nextWl(S, g); }
  }
  email(S, f, 'recv', { parent: f.parent.first, student: a.child.first + ' ' + a.child.last, grade: g, dob: d.dob }, a);
  return { app: a };
}
function nextWl(S, g) { var n = 0; S.apps.forEach(function (a) { if (a.child.grade === g && a.status === 'waitlist' && a.wl > n) n = a.wl; }); return n + 1; }

// ---------- the lottery ----------
function groupOf(S, a) { var p = S.cfg.priorities; for (var i = 0; i < p.length; i++) { var k = p[i].k; if (k === 'sib' ? !!a.pri.sib : !!a.pri[k]) return i + 1; } return p.length + 1; }
function pool(S, g) { return S.apps.filter(function (a) { return a.child.grade === g && a.inWindow && a.status !== 'withdrawn'; }).map(function (a) { return a.id; }).sort(); }
function needsDraw(S, g) { return pool(S, g).length > (S.cfg.seats[g] || 0); }
function drawOrder(S, g, seed) {
  var ids = pool(S, g), fp = fingerprint(ids), r = rng(seed + '|' + fp), groups = {};
  ids.forEach(function (x) { var k = groupOf(S, app(S, x)); (groups[k] = groups[k] || []).push(x); });
  var order = [];
  Object.keys(groups).map(Number).sort(function (a, b) { return a - b; }).forEach(function (k) {
    var l = groups[k].slice(); for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = l[i]; l[i] = l[j]; l[j] = t; } order = order.concat(l);
  });
  return { order: order, fp: fp, n: ids.length };
}
function runDraw(S, g, who, seed) {
  if (windowState(S) !== 'closed') return { err: 'window' };
  if (S.now < S.cfg.lottery) return { err: 'early' };
  if (S.draws[g]) return { err: 'done' };
  seed = seed || newSeed();
  var d = drawOrder(S, g, seed), seats = S.cfg.seats[g] || 0, lot = d.n > seats;
  d.order.forEach(function (x, i) {
    var a = app(S, x); a.group = groupOf(S, a); a.drawn = i + 1;
    if (i < seats) { a.status = 'toOffer'; } else { a.status = 'waitlist'; a.wl = i - seats + 1; }
  });
  // applications after the window go to the end, by the time they came in
  var late = S.apps.filter(function (a) { return a.child.grade === g && !a.inWindow && a.status === 'applied'; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  var wl = Math.max(0, d.n - seats); late.forEach(function (a) { a.status = 'waitlist'; a.wl = ++wl; });
  S.draws[g] = { by: STAFF[who] || who, role: who, at: S.now, seed: lot ? seed : null, fp: d.fp, n: d.n, seats: seats, lottery: lot, order: d.order, signed: null };
  log(S, STAFF[who] || who, 'Lottery', lot ? ('Ran the ' + gradeLong(g) + ' drawing · seed ' + seed + ' · ' + d.n + ' applications') : ('No drawing for ' + gradeLong(g) + ': ' + d.n + ' applications, ' + seats + ' seats'));
  return { draw: S.draws[g] };
}
function signOff(S, g, who) { var d = S.draws[g]; if (!d) return { err: 'missing' }; if (!can(who, 'signoff')) return { err: 'role' }; if (d.signed) return { err: 'done' }; d.signed = { by: STAFF[who], at: S.now }; log(S, STAFF[who], 'Lottery', 'Signed off the ' + gradeLong(g) + ' drawing'); return { draw: d }; }
function acceptBy(S) { return at(day(addDays(S.now, S.cfg.acceptDays)), '17:00'); }
function offer(S, a, who) {
  var f = fam(S, a.fam); a.status = 'offered'; a.wl = null; a.offer = { sent: S.now, by: acceptBy(S), reminded: false };
  email(S, f, 'offer', { parent: f.parent.first, student: a.child.first + ' ' + a.child.last, grade: a.child.grade, accept_by: a.offer.by }, a);
}
function sendOffers(S, who) {
  if (!can(who, 'offers')) return { err: 'role' };
  var n = 0, w = 0;
  Object.keys(S.draws).forEach(function (g) {
    var d = S.draws[g]; if (!d.signed && d.lottery) return;
    S.apps.forEach(function (a) {
      if (a.child.grade !== g) return;
      if (a.status === 'toOffer') { offer(S, a, who); n++; }
      else if (a.status === 'waitlist' && !a.wlSent) { var f = fam(S, a.fam); a.wlSent = S.now; email(S, f, 'wait', { parent: f.parent.first, student: a.child.first + ' ' + a.child.last, grade: g, n: a.wl }, a); w++; }
    });
  });
  if (n || w) log(S, STAFF[who], 'Offer', 'Sent ' + n + ' offer' + (n === 1 ? '' : 's') + ' and ' + w + ' waitlist email' + (w === 1 ? '' : 's'));
  return { offers: n, waitlist: w };
}
function nextOnWaitlist(S, g) { return S.apps.filter(function (a) { return a.child.grade === g && a.status === 'waitlist'; }).sort(function (a, b) { return a.wl - b.wl; })[0] || null; }
function seatOpened(S, g, why) {
  if (!S.cfg.autoOffer) return null;
  var nx = nextOnWaitlist(S, g); if (!nx) return null;
  var was = nx.wl; offer(S, nx, 'system');
  S.apps.forEach(function (a) { if (a.child.grade === g && a.status === 'waitlist' && a.wl > was) a.wl--; });
  log(S, 'System', 'Offer', 'Offered the ' + gradeLong(g) + ' seat to ' + nx.child.first + ' ' + nx.child.last + ' (waitlist #' + was + ') after ' + why);
  return nx;
}
function respond(S, aid, yes, who) {
  var a = app(S, aid); if (!a || a.status !== 'offered') return { err: 'state' };
  a.decided = S.now; var name = a.child.first + ' ' + a.child.last;
  if (yes) { a.status = 'accepted'; a.packet = newPacket(); log(S, who || 'Family', 'Offer', name + '’s family accepted the ' + gradeLong(a.child.grade) + ' seat'); return { app: a }; }
  a.status = 'declined'; log(S, who || 'Family', 'Offer', name + '’s family declined the ' + gradeLong(a.child.grade) + ' seat');
  var nx = seatOpened(S, a.child.grade, 'a decline'); return { app: a, next: nx };
}
function withdraw(S, aid) { var a = app(S, aid); if (!a || ['applied', 'waitlist'].indexOf(a.status) < 0) return { err: 'state' }; var was = a.status, g = a.child.grade, n = a.wl; a.status = 'withdrawn'; a.wl = null; if (was === 'waitlist') S.apps.forEach(function (x) { if (x.child.grade === g && x.status === 'waitlist' && x.wl > n) x.wl--; }); log(S, 'Family', 'Application', a.id + ' withdrawn by the family'); return { app: a }; }

// ---------- the registration packet ----------
var DOCS = [['birth', 'Birth certificate', 'Acta de nacimiento'], ['imm', 'Immunization record', 'Cartilla de vacunas'], ['res1', 'Proof of address 1', 'Comprobante de domicilio 1'], ['res2', 'Proof of address 2', 'Comprobante de domicilio 2'], ['iep', 'IEP or 504 plan, if any', 'Plan IEP o 504, si tiene']];
var FORMS = [['info', 'Student information', 'Información del estudiante'], ['emerg', 'Emergency contacts', 'Contactos de emergencia'], ['media', 'Photo and media permission', 'Permiso de fotos y medios'], ['hb', 'Family handbook: I’ve read it', 'Manual para familias: lo leí']];
function newPacket() { var p = { docs: {}, forms: {} }; DOCS.forEach(function (d) { p.docs[d[0]] = { st: d[0] === 'iep' ? 'opt' : 'need' }; }); FORMS.forEach(function (f) { p.forms[f[0]] = { st: 'need' }; }); return p; }
function upload(S, aid, doc, file) { var a = app(S, aid); if (!a || !a.packet || !a.packet.docs[doc]) return { err: 'state' }; var d = a.packet.docs[doc]; d.st = 'wait'; d.at = S.now; d.file = { name: String(file && file.name || 'photo.jpg').slice(0, 80), size: file && file.size || 0 }; d.note = ''; return { doc: d }; }
function reviewDoc(S, aid, doc, ok, note, who) {
  var a = app(S, aid); if (!a || !a.packet) return { err: 'state' }; if (!can(who, doc === 'iep' ? 'iep' : 'docs')) return { err: 'role' };
  var d = a.packet.docs[doc]; if (!d || d.st !== 'wait') return { err: 'state' };
  d.st = ok ? 'ok' : 'again'; d.by = STAFF[who]; d.checked = S.now; d.note = ok ? '' : (note || '');
  log(S, STAFF[who], 'Document', (ok ? 'Accepted ' : 'Asked for another ') + docName(doc) + ' for ' + a.child.first + ' ' + a.child.last + (ok ? '' : (note ? ' · “' + note + '”' : '')));
  maybeRegistered(S, a); return { doc: d };
}
function openDoc(S, aid, doc, who) { var a = app(S, aid); if (!can(who, doc === 'iep' ? 'iep' : 'docs')) return { err: 'role' }; log(S, STAFF[who], 'Document', 'Opened ' + a.child.first + ' ' + a.child.last + '’s ' + docName(doc).toLowerCase()); return { ok: 1 }; }
function sign(S, aid, form, name) { var a = app(S, aid); if (!a || !a.packet || !a.packet.forms[form] || !name || !name.trim()) return { err: 'state' }; a.packet.forms[form] = { st: 'ok', at: S.now, name: name.trim() }; maybeRegistered(S, a); return { ok: 1 }; }
function docName(k) { for (var i = 0; i < DOCS.length; i++) if (DOCS[i][0] === k) return DOCS[i][1]; return k; }
function packetDone(a) { if (!a.packet) return [0, 8]; var n = 0; ['birth', 'imm', 'res1', 'res2'].forEach(function (k) { if (a.packet.docs[k].st === 'ok') n++; }); FORMS.forEach(function (f) { if (a.packet.forms[f[0]].st === 'ok') n++; }); return [n, 8]; }
function maybeRegistered(S, a) { var p = packetDone(a); if (a.status === 'accepted' && p[0] === p[1]) { a.status = 'registered'; a.registered = S.now; log(S, 'System', 'Registration', a.child.first + ' ' + a.child.last + ' is registered: all documents and forms done'); } }

// ---------- tours: check-in ----------
function checkIn(S, bid, came, who) { var b = S.bookings.filter(function (x) { return x.id === bid; })[0]; if (!b) return { err: 'missing' }; if (!can(who, 'tours')) return { err: 'role' }; b.came = !!came; b.by = STAFF[who]; return { booking: b }; }

// ---------- hand-off ----------
function exportRows(S) { return S.apps.filter(function (a) { return a.status === 'registered' && !a.exported; }); }
function exportCsv(S, ids, who) {
  if (!can(who, 'handoff')) return { err: 'role' };
  var rows = [['student_first', 'student_last', 'birth_date', 'grade', 'language_at_home', 'parent_first', 'parent_last', 'email', 'phone', 'address', 'application', 'sibling', 'start_year']];
  var list = S.apps.filter(function (a) { return ids.indexOf(a.id) >= 0 && a.status === 'registered'; });
  list.forEach(function (a) { var f = fam(S, a.fam); rows.push([a.child.first, a.child.last, a.child.dob, a.child.grade, f.lang === 'es' ? 'Spanish' : 'English', f.parent.first, f.parent.last, f.parent.email, f.parent.phone, f.parent.addr, a.id, a.pri.sib ? a.pri.sib.name : '', S.cfg.label]); a.exported = S.now; });
  if (list.length) { S.exports.push({ at: S.now, by: STAFF[who], n: list.length }); log(S, STAFF[who], 'Hand-off', 'Exported ' + list.length + ' student' + (list.length === 1 ? '' : 's') + ' for the student system'); }
  return { csv: csv(rows), n: list.length };
}
function csv(rows) { return rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); if (/^[=+\-@]/.test(c)) c = "'" + c; return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\n') + '\n'; }

// ---------- window settings ----------
function setSeats(S, g, n, who, why) { if (!can(who, 'window')) return { err: 'role' }; n = Math.max(0, Math.min(99, parseInt(n, 10) || 0)); var was = S.cfg.seats[g]; if (was === n) return { ok: 1 }; if (S.draws[g]) return { err: 'drawn' }; S.cfg.seats[g] = n; log(S, STAFF[who], 'Window', 'Changed ' + gradeLong(g) + ' seats from ' + was + ' to ' + n + (why ? ' · “' + why + '”' : '')); return { ok: 1 }; }
function movePriority(S, i, dir, who) { if (!can(who, 'window')) return { err: 'role' }; if (windowState(S) !== 'before') return { err: 'locked' }; var p = S.cfg.priorities, j = i + dir; if (j < 0 || j >= p.length) return { err: 'edge' }; var t = p[i]; p[i] = p[j]; p[j] = t; log(S, STAFF[who], 'Window', 'Moved “' + t.en + '” to priority ' + (j + 1)); return { ok: 1 }; }
function setToggle(S, k, on, who) { if (!can(who, 'offers')) return { err: 'role' }; S.cfg[k] = !!on; log(S, STAFF[who], 'Offer', (k === 'autoOffer' ? 'Automatic offers to the next family ' : 'Deadline reminders ') + (on ? 'turned on' : 'turned off')); return { ok: 1 }; }
function addNote(S, fid, text, who) { if (!text || !text.trim()) return { err: 'empty' }; var n = { fam: fid, by: STAFF[who], at: S.now, text: text.trim().slice(0, 1000) }; S.notes.push(n); return { note: n }; }

// ---------- the clock: what happens on its own as time passes ----------
function tick(S, to, bots) {
  // walk minute marks that matter: each day at 08:00 (emails), plus the window close and offer deadlines
  while (S.now < to) {
    var next = nextMark(S, to);
    S.now = next;
    runPlan(S, bots);
    automations(S);
    if (bots) bots(S);
  }
}
function nextMark(S, to) {
  var c = [to], d8 = at(day(S.now), '08:00'); if (d8 <= S.now) d8 = at(day(addDays(S.now, 1)), '08:00'); c.push(d8);
  if (S.now < S.cfg.close) c.push(S.cfg.close);
  if (S.now < S.cfg.open) c.push(S.cfg.open);
  S.apps.forEach(function (a) { if (a.status === 'offered' && a.offer.by > S.now) c.push(a.offer.by); });
  for (var i = 0; i < S.plan.length; i++) if (!S.plan[i].done && S.plan[i].at > S.now) { c.push(S.plan[i].at); break; }
  return c.sort()[0];
}
function automations(S) {
  var now = S.now;
  // applications open: email the interest list (once)
  if (!S.sentOpen && now >= S.cfg.open) { S.sentOpen = now; S.families.forEach(function (f) { if (f.joined <= now && !appsOf(S, f.id).length) email(S, f, 'open', { parent: f.parent.first }); }); log(S, 'System', 'Window', 'Opened the application window · “Applications open” emailed'); }
  if (!S.sentLast && now >= addDays(S.cfg.close, -7) && now < S.cfg.close) { S.sentLast = now; S.families.forEach(function (f) { if (!appsOf(S, f.id).length) email(S, f, 'last', { parent: f.parent.first }); }); }
  if (!S.frozen && now >= S.cfg.close) { var ids = S.apps.filter(function (a) { return a.inWindow; }).map(function (a) { return a.id; }).sort(); S.frozen = { at: S.cfg.close, fp: fingerprint(ids), n: ids.length }; log(S, 'System', 'Window', 'Closed the window · ' + ids.length + ' applications frozen, fingerprint ' + S.frozen.fp.slice(0, 4) + '…' + S.frozen.fp.slice(-4), S.cfg.close); }
  // tours: reminder the day before at 8:00, thanks or missed the next morning
  if (now.slice(11) === '08:00') {
    S.bookings.forEach(function (b) {
      if (b.status !== 'booked') return; var t = tour(S, b.tour), f = fam(S, b.fam);
      if (t.date === day(addDays(now, 1)) && !b.rem) { b.rem = now; email(S, f, 'tourrem', { parent: f.parent.first, tour: t.date }); }
      if (t.date < day(now) && !b.after && b.came !== null) { b.after = now; email(S, f, b.came ? 'thanks' : 'missed', { parent: f.parent.first }); }
    });
  }
  // offers: reminders 2 days out, then the deadline
  S.apps.forEach(function (a) {
    if (a.status !== 'offered') return; var f = fam(S, a.fam);
    if (S.cfg.remind && !a.offer.reminded && now >= at(day(addDays(a.offer.by, -2)), '08:00')) { a.offer.reminded = now; email(S, f, 'offrem', { parent: f.parent.first, student: a.child.first + ' ' + a.child.last, accept_by: a.offer.by }, a); }
    if (now >= a.offer.by) { a.status = 'expired'; a.decided = a.offer.by; log(S, 'System', 'Offer', a.child.first + ' ' + a.child.last + '’s offer ran out without an answer', a.offer.by); seatOpened(S, a.child.grade, 'an offer ran out'); }
  });
}
// background families' own steps (sample data), planned ahead and played as the clock passes
function runPlan(S) {
  for (var i = 0; i < S.plan.length; i++) {
    var p = S.plan[i]; if (p.done || p.at > S.now) continue; p.done = 1;
    var f = p.fam ? fam(S, p.fam) : null;
    if (p.t === 'join') { var r = joinInterest(S, p.d); if (r.fam) { r.fam.joined = p.at; relink(S, p.key, r.fam.id); } }
    else if (p.t === 'book' && f) { var opts = S.tours.filter(function (t) { return at(t.date, t.start) > S.now && seatsLeft(S, t.id) >= 1; }).slice(0, 3); var esT = opts.filter(function (t) { return t.lang === 'es'; }); if (p.es && esT.length) opts = esT; if (opts.length) { var tt = opts[p.pick % opts.length]; var rb = bookTour(S, f.id, tt.id, p.adults, f.grade); if (rb.booking) S.plan.push({ t: 'came', at: at(tt.date, '11:30'), b: rb.booking.id, came: p.came }); } }
    else if (p.t === 'came') { var b = S.bookings.filter(function (x) { return x.id === p.b; })[0]; if (b && b.status === 'booked') { b.came = p.came; b.by = 'Office'; } }
    else if (p.t === 'apply' && f) { if (windowState(S) !== 'before') apply(S, f.id, p.d); }
    else if (p.t === 'respond') { var a = S.apps.filter(function (x) { return x.fam === p.fam && x.status === 'offered'; })[0]; if (a) respond(S, a.id, p.yes); }
    else if (p.t === 'upload') { var a2 = S.apps.filter(function (x) { return x.fam === p.fam && x.packet; })[0]; if (a2 && a2.packet.docs[p.doc] && ['need', 'again'].indexOf(a2.packet.docs[p.doc].st) >= 0) upload(S, a2.id, p.doc, { name: p.doc + '.jpg', size: 900000 }); }
    else if (p.t === 'sign') { var a3 = S.apps.filter(function (x) { return x.fam === p.fam && x.packet; })[0]; if (a3) sign(S, a3.id, p.form, p.name); }
  }
  S.plan.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
}
function relink(S, key, fid) { S.plan.forEach(function (p) { if (p.key === key) p.fam = fid; }); }

// ---------- results: counts only, never families ----------
var STEPS = ['Interest sign-ups', 'Tours booked', 'Tours attended', 'Applications', 'Offers accepted', 'Registered'];
function srcKey(f) { return f.source.kind + '|' + (f.source.campaign || ''); }
function events(S) {
  // one row per family per step, with the date it happened
  var out = [];
  S.families.forEach(function (f) {
    var k = srcKey(f);
    out.push([k, 0, f.joined]);
    var bs = S.bookings.filter(function (b) { return b.fam === f.id && b.status !== 'cancelled'; });
    if (bs.length) out.push([k, 1, bs[0].at]);
    var came = bs.filter(function (b) { return b.came === true; }); if (came.length) { var t = tour(S, came[0].tour); out.push([k, 2, at(t.date, t.start)]); }
    var as = appsOf(S, f.id); if (as.length) out.push([k, 3, as[0].at]);
    var acc = as.filter(function (a) { return (a.status === 'accepted' || a.status === 'registered') && a.decided; }); if (acc.length) out.push([k, 4, acc[0].decided]);
    var reg = as.filter(function (a) { return a.status === 'registered'; }); if (reg.length) out.push([k, 5, reg[0].registered]);
  });
  return out;
}
function results(S, from, to) {
  var by = {}, tot = [0, 0, 0, 0, 0, 0], wk = {};
  events(S).forEach(function (e) {
    if (e[2] < from || e[2] > to) return;
    (by[e[0]] = by[e[0]] || [0, 0, 0, 0, 0, 0])[e[1]]++; tot[e[1]]++;
    var w = weekStart(e[2]); (wk[w] = wk[w] || [0, 0, 0, 0, 0, 0])[e[1]]++;
  });
  var rows = Object.keys(by).map(function (k) { var p = k.split('|'); return { kind: p[0], name: SOURCES[p[0]], campaign: p[1], n: by[k] }; })
    .sort(function (a, b) { return b.n[0] - a.n[0] || (a.name < b.name ? -1 : 1); });
  var weeks = Object.keys(wk).sort().map(function (w) { return { week: w, n: wk[w] }; });
  return { rows: rows, total: tot, weeks: weeks };
}
function shown(n) { return n > 0 && n < 5 ? 'under 5' : String(n); }
function rate(a, b) { return (a >= 5 && b >= 5) ? Math.round(b / a * 100) + '%' : ''; }
function resultsCsv(R) {
  var rows = [['source', 'campaign'].concat(STEPS)];
  R.rows.forEach(function (r) { rows.push([r.name, r.campaign].concat(r.n.map(shown))); });
  rows.push(['All sources', ''].concat(R.total.map(shown)));
  rows.push([]); rows.push(['week of'].concat(STEPS));
  R.weeks.forEach(function (w) { rows.push([w.week].concat(w.n.map(shown))); });
  return csv(rows);
}

function gradeLong(g) { return g === 'TK' ? 'TK' : g === 'K' ? 'Kindergarten' : g + (g === '1' ? 'st' : g === '2' ? 'nd' : g === '3' ? 'rd' : 'th') + ' grade'; }
function stage(S, f) {
  var as = appsOf(S, f.id), a = as[as.length - 1];
  if (a) return { registered: 'done', accepted: 'reg', offered: 'off', toOffer: 'app', waitlist: 'wl', declined: 'dec', expired: 'dec', withdrawn: 'dec', applied: 'app' }[a.status];
  if (S.bookings.some(function (b) { return b.fam === f.id && b.status === 'booked'; })) return 'tour';
  return 'int';
}

// every family counted once, by the grade they want and where they stand today
var BOARD = ['int', 'tour', 'app', 'off', 'wl', 'reg', 'done', 'dec'];
function famGrade(S, f) { var as = appsOf(S, f.id); return as.length ? as[as.length - 1].child.grade : (f.grade || ''); }
function byGrade(S) {
  var rows = {}, tot = {}; GRADES.concat(['']).forEach(function (g) { rows[g] = {}; });
  S.families.forEach(function (f) { var g = famGrade(S, f); if (!rows[g]) g = ''; var st = stage(S, f); rows[g][st] = (rows[g][st] || 0) + 1; tot[st] = (tot[st] || 0) + 1; });
  function line(g, o) { var n = BOARD.map(function (k) { return o[k] || 0; }); return { grade: g, n: n, all: n.reduce(function (a, b) { return a + b; }, 0) }; }
  return { stages: BOARD, rows: GRADES.concat(['']).map(function (g) { return line(g, rows[g]); }).filter(function (r) { return r.grade || r.all; }), total: line('all', tot) };
}

// ---------- students here this year: one tick to say they are coming back ----------
function nextGrade(g) { var i = GRADES.indexOf(g); return i >= 0 && i < GRADES.length - 1 ? GRADES[i + 1] : null; }
function cur(S, cid) { for (var i = 0; i < S.current.length; i++) if (S.current[i].id === cid) return S.current[i]; return null; }
function answerBack(S, cid, yes, who) {
  var c = cur(S, cid); if (!c) return { err: 'missing' };
  if (who && !can(who, 'families')) return { err: 'role' };
  c.back = yes ? 'yes' : 'no'; c.at = S.now; c.by = who ? STAFF[who] : 'family';
  log(S, who ? STAFF[who] : 'Family', 'Returning', c.child + (yes ? ' is coming back' : ' is not coming back') + ' for ' + gradeLong(c.next) + (who ? ' (marked by the office)' : ''));
  return { ok: true, c: c };
}
function returning(S) {
  var by = {}; GRADES.forEach(function (g) { by[g] = [0, 0, 0]; });
  S.current.forEach(function (c) { if (by[c.next]) by[c.next][c.back === 'yes' ? 0 : c.back === 'no' ? 1 : 2]++; });
  var rows = GRADES.filter(function (g) { return by[g][0] + by[g][1] + by[g][2] > 0; }).map(function (g) { return { grade: g, yes: by[g][0], no: by[g][1], wait: by[g][2], all: by[g][0] + by[g][1] + by[g][2] }; });
  var t = { yes: 0, no: 0, wait: 0, all: 0 }; rows.forEach(function (r) { t.yes += r.yes; t.no += r.no; t.wait += r.wait; t.all += r.all; });
  return { rows: rows, total: t };
}
function remindBack(S, who) {
  if (!can(who, 'families')) return { err: 'role' };
  var L = S.current.filter(function (c) { return !c.back; }); if (!L.length) return { err: 'none' };
  L.forEach(function (c) { c.reminded = S.now; });
  log(S, STAFF[who], 'Returning', 'Sent a reminder to ' + L.length + ' families who have not answered');
  return { ok: true, n: L.length };
}

// ---------- the phone call after a tour: the one follow-up a person does (the office's own steps, 9 Dec 2026) ----------
var CALL_DAYS = 30, CALL_HOW = { spoke: 'spoke with them', vm: 'left a voicemail', skip: 'no call needed' };
function callsDue(S) {
  var from = day(addDays(S.now, -CALL_DAYS)), today = day(S.now);
  return S.bookings.filter(function (b) { if (b.status !== 'booked' || b.came === null || b.called) return false; var t = tour(S, b.tour); return t && t.date < today && t.date >= from; })
    .sort(function (a, b) { var ta = tour(S, a.tour).date, tb = tour(S, b.tour).date; return ta === tb ? (a.id < b.id ? -1 : 1) : (ta < tb ? 1 : -1); });
}
function logCall(S, bid, how, who) {
  var b = S.bookings.filter(function (x) { return x.id === bid; })[0]; if (!b) return { err: 'missing' };
  if (!can(who, 'tours')) return { err: 'role' }; if (!CALL_HOW[how]) return { err: 'how' };
  b.called = { at: S.now, by: STAFF[who], how: how };
  var t = tour(S, b.tour), f = fam(S, b.fam);
  if (how !== 'skip') S.notes.push({ fam: b.fam, by: STAFF[who], at: S.now, text: 'Called after the ' + t.date.slice(5).replace('-', '/') + ' tour: ' + CALL_HOW[how] + '.' });
  log(S, STAFF[who], 'Tours', 'Follow-up call for ' + (f ? f.parent.first + ' ' + f.parent.last : 'a family') + ': ' + CALL_HOW[how]);
  return { ok: true, booking: b };
}

// ---------- bringing in a leads sheet (the school's Google Sheet layout), without emailing anyone ----------
function parseCsv(text) {
  var rows = [], row = [], cell = '', q = false, i, c; text = String(text || '').replace(/\r\n?/g, '\n');
  if (text.indexOf('\t') >= 0 && text.indexOf(',') < 0) text = text.replace(/\t/g, ',');   // pasted straight from a sheet
  for (i = 0; i < text.length; i++) { c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (x) { return String(x).trim(); }); });
}
var LEAD_SRC = [[/lead ad|lead form/i, 'fb_lead'], [/meta|facebook|\bfb\b/i, 'fb_ad'], [/instagram/i, 'instagram'], [/google/i, 'google'], [/event|rsvp/i, 'event'], [/friend|referr/i, 'friend'], [/web|landing/i, 'website']];
function leadGrade(x) { x = String(x || '').split(',')[0].trim(); if (/^tk\b|transitional/i.test(x)) return 'TK'; if (/^k\b|kinder/i.test(x)) return 'K'; var m = x.match(/^(\d)/); return m && +m[1] >= 1 && +m[1] <= 8 ? m[1] : ''; }
function leadYes(x) { return /^(yes|true|y|x|attended.*)$/i.test(String(x || '').trim()); }
function leadDate(x) { x = String(x || '').trim(); var m = x.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2); m = x.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); return ''; }
function readLeads(S, text) {
  var R = parseCsv(text); if (R.length < 2) return { err: 'empty' };
  var h = R[0].map(function (x) { return String(x).toLowerCase().replace(/\s+/g, ' ').trim(); });
  function col(re) { for (var i = 0; i < h.length; i++) if (re.test(h[i])) return i; return -1; }
  var C = { name: col(/^parent/), date: col(/lead date|^date/), src: col(/^source/), email: col(/^e-?mail/), phone: col(/^phone/), grade: col(/^grade/), toured: col(/^toured/), notes: col(/^notes?$/) };
  if (C.name < 0 || C.email < 0) return { err: 'columns', need: ['Parent Name', 'Email'] };
  var have = {}; S.families.forEach(function (f) { have[f.parent.email.toLowerCase()] = 1; });
  var out = { rows: R.length - 1, add: [], dup: 0, noEmail: 0, twice: 0, cols: Object.keys(C).filter(function (k) { return C[k] >= 0; }), unknownSrc: 0 }, seen = {};
  R.slice(1).forEach(function (r) {
    function g(k) { return C[k] >= 0 ? String(r[C[k]] || '').trim() : ''; }
    var em = g('email').toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(em)) { out.noEmail++; return; }
    if (have[em]) { out.dup++; return; } if (seen[em]) { out.twice++; return; } seen[em] = 1;
    var nm = g('name').split(/\s+/), kind = 'unknown'; for (var i = 0; i < LEAD_SRC.length; i++) if (LEAD_SRC[i][0].test(g('src'))) { kind = LEAD_SRC[i][1]; break; }
    if (kind === 'unknown') out.unknownSrc++;
    out.add.push({ first: nm[0] || 'Parent', last: nm.slice(1).join(' '), email: em, phone: g('phone'), grade: leadGrade(g('grade')), kind: kind, joined: leadDate(g('date')), toured: leadYes(g('toured')), notes: g('notes').slice(0, 300) });
  });
  return out;
}
function importLeads(S, text, who) {
  if (!can(who, 'families')) return { err: 'role' };
  var L = readLeads(S, text); if (L.err) return L;
  L.add.forEach(function (d) {
    var f = { id: id(S, 'f'), parent: { first: d.first, last: d.last, email: d.email, phone: d.phone, addr: '' }, lang: 'en', grade: d.grade, source: { kind: d.kind, campaign: '', said: '' }, joined: d.joined ? at(d.joined, '12:00') : S.now, kids: [], imported: S.now };
    if (f.joined > S.now) f.joined = S.now;
    S.families.push(f);
    var bits = ['Brought in from the leads sheet.']; if (d.toured) bits.push('Toured before.'); if (d.notes) bits.push('Sheet note: ' + d.notes);
    S.notes.push({ fam: f.id, by: STAFF[who], at: S.now, text: bits.join(' ') });
  });
  log(S, STAFF[who], 'Families', 'Brought in ' + L.add.length + ' families from a leads sheet (' + L.dup + ' already here, ' + L.noEmail + ' without an email). No emails were sent');
  return { ok: true, n: L.add.length, dup: L.dup, noEmail: L.noEmail };
}

// ---------- staff: sign-in and roles ----------
function staffBy(S, k, v) { return (S.staff || []).filter(function (p) { return p[k] === v && !p.removed; })[0] || null; }
function signInCode(S, email) {
  var p = staffBy(S, 'email', String(email || '').trim().toLowerCase()); if (!p) return { sent: true };   // same answer either way: nothing tells whether an address is on the list
  var code = String(100000 + (hash32(p.email + S.now + (S.seq++)) % 900000)); p.code = { code: code, until: iso(ms(S.now) + 10 * 6e4), tries: 0 }; return { sent: true, demoCode: code };
}
function verifyCode(S, email, code) {
  var p = staffBy(S, 'email', String(email || '').trim().toLowerCase()); if (!p || !p.code) return { err: 'code' };
  if (p.code.tries >= 5 || S.now > p.code.until) { p.code = null; return { err: 'expired' }; }
  if (String(code).trim() !== p.code.code) { p.code.tries++; return { err: 'code' }; }
  p.code = null; log(S, p.name, 'Sign-in', p.name + ' signed in'); return { person: p };
}
function directors(S) { return S.staff.filter(function (p) { return p.role === 'director' && !p.removed; }).length; }
function invite(S, d, who) {
  if (!can(who, 'people')) return { err: 'role' };
  var email = String(d.email || '').trim().toLowerCase(), name = String(d.name || '').trim();
  if (!name || !/^\S+@\S+\.\S+$/.test(email) || !ROLES[d.role]) return { err: 'missing' };
  if (staffBy(S, 'email', email)) return { err: 'exists' };
  var p = { id: id(S, 'person'), name: name, email: email, role: d.role, invited: S.now }; S.staff.push(p);
  log(S, STAFF[who], 'Roles', 'Added ' + name + ' as ' + ROLES[d.role]); return { person: p };
}
function setRole(S, pid, role, who) {
  if (!can(who, 'people')) return { err: 'role' }; var p = staffBy(S, 'id', pid); if (!p || !ROLES[role]) return { err: 'missing' };
  if (p.role === 'director' && role !== 'director' && directors(S) === 1) return { err: 'last-director' };
  var was = p.role; p.role = role; log(S, STAFF[who], 'Roles', 'Changed ' + p.name + ' from ' + ROLES[was] + ' to ' + ROLES[role]); return { person: p };
}
function removePerson(S, pid, who) {
  if (!can(who, 'people')) return { err: 'role' }; var p = staffBy(S, 'id', pid); if (!p) return { err: 'missing' };
  if (p.role === 'director' && directors(S) === 1) return { err: 'last-director' };
  p.removed = S.now; log(S, STAFF[who], 'Roles', 'Removed ' + p.name + ' (' + ROLES[p.role] + ')'); return { person: p };
}

// ---------- email wording: edits, and a second person checks the Spanish before it goes live ----------
var VARS = ['parent', 'student', 'grade', 'tour', 'accept_by', 'n', 'year', 'dob'];
function liveText(S, k, lang) { var t = (S.tplText || {})[k]; if (!t || !t[lang]) return null; return t[lang].live || null; }
function pendingText(S, k) { var t = (S.tplText || {})[k]; return t && t.es && t.es.pending || null; }
function editTemplate(S, k, lang, subject, body, by, who) {
  if (!can(who, 'emails')) return { err: 'role' }; if (!TPL[k] || (lang !== 'en' && lang !== 'es')) return { err: 'missing' };
  subject = String(subject || '').trim(); body = String(body || '').replace(/\r/g, '').trim();
  if (!subject || !body) return { err: 'empty' };
  var bad = (subject + ' ' + body).match(/\{(\w+)\}/g) || [], unknown = bad.map(function (x) { return x.slice(1, -1); }).filter(function (x) { return VARS.indexOf(x) < 0; });
  if (unknown.length) return { err: 'vars', vars: unknown };
  S.tplText = S.tplText || {}; var t = S.tplText[k] = S.tplText[k] || {}; t[lang] = t[lang] || {};
  var v = { subject: subject.slice(0, 200), body: body.slice(0, 4000), by: by, at: S.now, v: (S.seq++) };
  if (lang === 'en') { t.en.live = v; log(S, by, 'Emails', 'Edited the English “' + TPL[k].name + '” email · live now'); }
  else { t.es.pending = v; log(S, by, 'Emails', 'Edited the Spanish “' + TPL[k].name + '” email · waiting for a check'); }
  return { text: v };
}
function checkSpanish(S, k, by, who) {
  if (!can(who, 'emails')) return { err: 'role' }; var p = pendingText(S, k); if (!p) return { err: 'none' };
  if (p.by === by) return { err: 'same-person' };
  S.tplText[k].es.live = Object.assign({}, p, { checked: by, checkedAt: S.now }); S.tplText[k].es.pending = null;
  log(S, by, 'Emails', 'Checked the Spanish “' + TPL[k].name + '” email · live now'); return { text: S.tplText[k].es.live };
}
function resetTemplate(S, k, who) { if (!can(who, 'emails')) return { err: 'role' }; if (S.tplText) delete S.tplText[k]; log(S, STAFF[who], 'Emails', 'Put the “' + TPL[k].name + '” email back to the original wording'); return { ok: 1 }; }

// ---------- the Board's lottery report: numbers only, enough to check the drawing ----------
function report(S, g) {
  var d = S.draws[g]; if (!d) return null;
  return { grade: g, year: S.cfg.label, by: d.by, role: d.role, at: d.at, seed: d.seed, fp: d.fp, n: d.n, seats: d.seats, lottery: d.lottery, signed: d.signed,
    frozen: S.frozen || null, priorities: S.cfg.priorities.map(function (p) { return p.en; }),
    rows: d.order.map(function (x, i) { var a = app(S, x); return { drawn: i + 1, id: x, group: a.group, result: i < d.seats ? 'Seat' : 'Waitlist ' + (i - d.seats + 1) }; }),
    late: S.apps.filter(function (a) { return a.child.grade === g && !a.inWindow; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; }).map(function (a) { return { id: a.id, at: a.at }; }),
    check: drawOrder(S, g, d.seed || '').order.join() === d.order.join() };
}

var API = { ms: ms, iso: iso, addDays: addDays, day: day, at: at, daysBetween: daysBetween, weekStart: weekStart, hash32: hash32, rng: rng, fingerprint: fingerprint, newSeed: newSeed,
  GRADES: GRADES, gradeFor: gradeFor, gradeLong: gradeLong, ROLES: ROLES, PERMS: PERMS, can: can, STAFF: STAFF, SOURCES: SOURCES, SAID: SAID, sourceFrom: sourceFrom, adLink: adLink, slug: slug, campaignName: campaignName,
  blankState: blankState, fam: fam, app: app, tour: tour, appsOf: appsOf, log: log, windowState: windowState, TPL: TPL, fill: fill, email: email,
  joinInterest: joinInterest, booked: booked, party: party, seatsLeft: seatsLeft, bookTour: bookTour, cancelBooking: cancelBooking, apply: apply,
  groupOf: groupOf, pool: pool, needsDraw: needsDraw, drawOrder: drawOrder, runDraw: runDraw, signOff: signOff, sendOffers: sendOffers, respond: respond, withdraw: withdraw, nextOnWaitlist: nextOnWaitlist,
  DOCS: DOCS, FORMS: FORMS, upload: upload, reviewDoc: reviewDoc, openDoc: openDoc, sign: sign, docName: docName, packetDone: packetDone,
  checkIn: checkIn, exportRows: exportRows, exportCsv: exportCsv, csv: csv, setSeats: setSeats, movePriority: movePriority, setToggle: setToggle, addNote: addNote,
  tick: tick, STEPS: STEPS, staffBy: staffBy, signInCode: signInCode, verifyCode: verifyCode, invite: invite, setRole: setRole, removePerson: removePerson, VARS: VARS, liveText: liveText, pendingText: pendingText, editTemplate: editTemplate, checkSpanish: checkSpanish, resetTemplate: resetTemplate, report: report, results: results, shown: shown, rate: rate, resultsCsv: resultsCsv, stage: stage,
  signer: signer, setSigner: setSigner, OFFICE_NAME: OFFICE_NAME, BOARD: BOARD, famGrade: famGrade, byGrade: byGrade, nextGrade: nextGrade, cur: cur, answerBack: answerBack, returning: returning, remindBack: remindBack,
  CALL_DAYS: CALL_DAYS, CALL_HOW: CALL_HOW, callsDue: callsDue, logCall: logCall, parseCsv: parseCsv, readLeads: readLeads, importLeads: importLeads, leadGrade: leadGrade };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.ENR = API;
})(this);

/* Sample data for the enrollment app demo: invented families only (no real children, no real families),
   played forward through the season so each demo date shows a believable state. Deterministic: the same every time. */
(function (root) {
'use strict';
var E = (typeof module !== 'undefined' && module.exports) ? require('./core.js') : root.ENR;

var FIRST_P = ['Jordan', 'Hannah', 'Megan', 'Thu', 'Wei', 'Marisol', 'Rosa', 'Guadalupe', 'Priya', 'Caleb', 'Lucía', 'Imran', 'Kenji', 'Amara', 'Sam', 'Elena', 'Marcus', 'Leah', 'Tomás', 'Aisha', 'Brian', 'Carmen', 'Diego', 'Nora', 'Fatima', 'Grace', 'Hector', 'Isabel', 'Javier', 'Karen', 'Laura', 'Miguel', 'Nadia', 'Omar', 'Paula', 'Quinn', 'Raquel', 'Sergio', 'Tanya', 'Uma', 'Victor', 'Wendy', 'Xavier', 'Yolanda', 'Zoe', 'Adriana', 'Ben', 'Claudia', 'Daniela', 'Ethan', 'Felipe', 'Gloria', 'Hiro', 'Irene', 'Jasmine', 'Kevin', 'Lorena', 'Mónica', 'Nathan', 'Olga'];
var LAST = ['Ellis', 'Brooks', 'O’Hara', 'Pham', 'Chen', 'Vega', 'Delgado', 'Torres', 'Natarajan', 'Ward', 'Morales', 'Khan', 'Sato', 'Okafor', 'Kowalski', 'Ruiz', 'Lindqvist', 'Park', 'Haddad', 'Alvarez', 'Bell', 'Fischer', 'Silva', 'Nguyen', 'Herrera', 'Castillo', 'Reyes', 'Mendoza', 'Flores', 'Gutiérrez', 'Romero', 'Navarro', 'Ortiz', 'Ramos', 'Kim', 'Patel', 'Cohen', 'Novak', 'Rossi', 'Dubois', 'Weber', 'Yamada', 'Abara', 'Mensah', 'Larsen', 'Moreau', 'Quintero', 'Salazar', 'Acosta', 'Espinoza'];
var KIDS = ['Rowan', 'Theo', 'Liam', 'Noah', 'Mei', 'Daniel', 'Iván', 'Emilia', 'Asha', 'Ivy', 'Gael', 'Zara', 'Ezra', 'Lena', 'Marco', 'Owen', 'Nora', 'Maya', 'Teo', 'Luna', 'Mateo', 'Ava', 'Leo', 'Camila', 'Eli', 'Sofia', 'Milo', 'Valentina', 'Kai', 'Isla', 'Hugo', 'Elena', 'Felix', 'Aria', 'Santiago', 'Iris', 'Julian', 'Lucia', 'Arlo', 'Ximena', 'Rafael', 'Olive', 'Diego', 'June', 'Nico', 'Rosa', 'Abel', 'Frida', 'Jonah', 'Paz'];
var ES_FIRST = ['Marisol', 'Rosa', 'Guadalupe', 'Lucía', 'Tomás', 'Carmen', 'Diego', 'Hector', 'Isabel', 'Javier', 'Miguel', 'Raquel', 'Sergio', 'Yolanda', 'Adriana', 'Claudia', 'Daniela', 'Felipe', 'Gloria', 'Lorena', 'Mónica'];
var SRC_MIX = [['fb_ad', 'Spring tours', 58], ['fb_lead', 'Spring tours', 37], ['google', 'Enroll 2027–28', 31], ['instagram', '', 12], ['friend', '', 44], ['website', '', 21], ['event', '', 9], ['unknown', '', 2]];
var QUOTA = { TK: 31, K: 38, 1: 9, 2: 4, 3: 6, 4: 2, 5: 1, 6: 7, 7: 1, 8: 2 };
var TOURS = [['2026-10-20', '09:00', '9:00 – 10:15 am', ''], ['2026-11-14', '10:00', '10:00 – 11:15 am', ''], ['2026-12-08', '09:00', '9:00 – 10:15 am', ''], ['2026-12-15', '17:30', '5:30 – 6:45 pm', ''],
  ['2027-01-12', '09:00', '9:00 – 10:15 am', ''], ['2027-01-14', '09:00', '9:00 – 10:15 am', ''], ['2027-01-23', '10:00', '10:00 – 11:15 am', 'es'], ['2027-01-26', '09:00', '9:00 – 10:15 am', ''], ['2027-02-02', '17:30', '5:30 – 6:45 pm', ''],
  ['2027-02-23', '09:00', '9:00 – 10:15 am', ''], ['2027-02-25', '09:00', '9:00 – 10:15 am', 'es'], ['2027-03-06', '10:00', '10:00 – 11:15 am', ''], ['2027-03-09', '17:30', '5:30 – 6:45 pm', '']];
var SCENARIOS = { before: '2026-12-07T08:05', open: '2027-01-11T08:30', offers: '2027-02-19T09:40' };
var VISITOR = { first: 'Ana', last: 'Ramírez', email: 'ana.ramirez@example.com', phone: '(714) 555-0148', addr: '4180 Sample Lane, Cypress, CA 90630', lang: 'es', grade: 'K',
  child: { first: 'Sofía', last: 'Ramírez', dob: '2022-03-14', grade: 'K', school: 'Preschool' }, sib: { name: 'Mateo Ramírez', grade: '3' } };

function pick(r, a) { return a[Math.floor(r() * a.length)]; }
function dobFor(r, g, fall) { var age = E.GRADES.indexOf(g) + 4; var y = fall - age; var m = 1 + Math.floor(r() * 12), d = 1 + Math.floor(r() * 28); /* TK: 4 by Sep 1; K and up: the age by June 1 */ if (g === 'TK' ? (m > 9 || (m === 9 && d > 1)) : (m > 6 || (m === 6 && d > 1))) y--; return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2); }
function within(r, a, b) { var x = E.ms(a) + Math.floor(r() * (E.ms(b) - E.ms(a))); var t = E.iso(x); var h = 7 + Math.floor(r() * 14); return t.slice(0, 11) + ('0' + h).slice(-2) + ':' + ('0' + Math.floor(r() * 60)).slice(-2); }

function build(scenario, opts) {
  opts = opts || {};
  var target = SCENARIOS[scenario] || SCENARIOS.offers;
  var r = E.rng('sycamore-sample-2027');
  var S = E.blankState('2026-10-05T07:00');
  TOURS.forEach(function (t, i) { S.tours.push({ id: 't' + (i + 1), date: t[0], start: t[1], time: t[2], lang: t[3], cap: t[0] === '2027-03-06' ? 10 : 8 });   /* places are families (8 Dec 2026) */ });
  // the families: who they are, where they came from, and what they'll do
  var list = [];
  SRC_MIX.forEach(function (s) { for (var i = 0; i < s[2]; i++) list.push({ kind: s[0], campaign: s[1] }); });
  for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = list[i]; list[i] = list[j]; list[j] = t; }
  var quota = JSON.parse(JSON.stringify(QUOTA)), late = { K: 1, 7: 1 };
  list.forEach(function (src, n) {
    var es = r() < 0.32, first = es ? pick(r, ES_FIRST) : pick(r, FIRST_P), last = pick(r, LAST);
    var joined = within(r, '2026-10-05T07:00', '2027-02-15T20:00');
    var said = src.kind === 'friend' ? 'friend' : src.kind === 'website' ? 'website' : src.kind === 'event' ? 'event' : (r() < 0.3 ? 'friend' : r() < 0.5 ? 'social' : '');
    var g = pick(r, ['TK', 'TK', 'K', 'K', 'K', '1', '2', '3', '4', '5', '6', '6', '7', '8']);
    var key = 'k' + n;
    var d = { first: first, last: last, email: (first + '.' + last).toLowerCase().normalize('NFD').replace(/[̀-ͯ’]/g, '') + n + '@example.com', phone: '(714) 555-' + String(1000 + Math.floor(r() * 8999)),
      addr: (100 + Math.floor(r() * 8800)) + ' Sample ' + pick(r, ['Ave', 'St', 'Way', 'Ln']) + ', ' + pick(r, ['Cypress', 'Cypress', 'Los Alamitos', 'La Palma', 'Buena Park', 'Garden Grove']) + ', CA',
      lang: es ? 'es' : 'en', grade: g, said: said };
    if (src.kind === 'fb_lead') { d.leadForm = 1; d.campaign = src.campaign; } else if (['fb_ad', 'google', 'instagram'].indexOf(src.kind) >= 0) { d.tag = { src: { fb_ad: 'facebook', google: 'google', instagram: 'instagram' }[src.kind], c: '' }; d.campaign = src.campaign; }
    S.plan.push({ t: 'join', at: joined, key: key, d: d, campaign: src.campaign });
    if (r() < (joined > '2027-02-01' ? 0.3 : 0.55)) S.plan.push({ t: 'book', at: E.addDays(joined, r() * 3 | 0), key: key, adults: r() < 0.55 ? 2 : 1, pick: Math.floor(r() * 7), came: r() < 0.82, es: es });
    // apply in the window, to fill each grade's quota; a couple apply after it closes
    var appAt = null, inWin = joined < '2027-02-02T00:00';
    if (inWin && quota[g] > 0) { quota[g]--; var from = joined > S.cfg.open ? joined : S.cfg.open; appAt = within(r, from, '2027-02-04T20:00'); if (appAt < from) appAt = from; }
    else if (!inWin && late[g]) { late[g]--; appAt = within(r, '2027-02-18T06:00', '2027-02-19T07:00'); }
    if (appAt) {
      var kid = pick(r, KIDS), sib = r() < 0.2, staff = !sib && r() < 0.04, cr;
      S.plan.push({ t: 'apply', at: appAt, key: key, d: { first: kid, last: last, dob: dobFor(r, g, 2027), grade: g, school: '', sib: sib ? { name: pick(r, KIDS) + ' ' + last, grade: pick(r, ['1', '2', '3', '4', '5', '6']) } : null, staff: staff, county: (cr = r()) < 0.8, local: cr < 0.12 } });
      var roll = r(), after = 1 + Math.floor(r() * 4);
      if (roll < 0.76) {
        // most answer within a day; the rest over the week
        var resp = r() < 0.65 ? within(r, '2027-02-18T10:00', '2027-02-18T23:00') : within(r, '2027-02-19T10:00', '2027-02-24T20:00');
        S.plan.push({ t: 'respond', at: resp, key: key, yes: true });
        ['birth', 'imm', 'res1', 'res2'].forEach(function (doc) { if (r() < 0.8) S.plan.push({ t: 'upload', at: E.iso(E.ms(resp) + Math.floor(r() * 5 * 864e5) + 36e5), key: key, doc: doc }); });
        E.FORMS.forEach(function (fm) { if (r() < 0.9) S.plan.push({ t: 'sign', at: E.iso(E.ms(resp) + Math.floor(r() * 3 * 864e5) + 6e5), key: key, form: fm[0], name: first + ' ' + last }); });
      } else if (roll < 0.84) S.plan.push({ t: 'respond', at: within(r, '2027-02-18T12:00', '2027-02-21T20:00'), key: key, yes: false });
    }
  });
  if (scenario === 'offers') {
    // the visitor's family exists in this scenario: applied in the window, waiting on an offer
    var v = VISITOR;
    S.plan.push({ t: 'join', at: '2026-10-28T19:20', key: 'visitor', d: { first: v.first, last: v.last, email: v.email, phone: v.phone, addr: v.addr, lang: v.lang, grade: v.grade, said: 'friend', tag: { src: 'facebook', c: 'spring-tours' }, campaign: 'Spring tours' } });
    S.plan.push({ t: 'book', at: '2026-10-29T08:00', key: 'visitor', adults: 2, pick: 0, came: true, es: true });
    S.plan.push({ t: 'apply', at: '2027-01-11T20:14', key: 'visitor', d: { first: v.child.first, last: v.child.last, dob: v.child.dob, grade: v.child.grade, school: v.child.school, sib: v.sib, staff: false, county: true, local: false } });
  }
  S.plan.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  // staff steps in the sample season, done by the people who'd do them
  function bots(S) {
    var now = S.now;
    if (now >= '2027-02-17T16:12' && !S.botDrew) { S.botDrew = 1; var keep = S.now; S.now = '2027-02-17T16:12'; E.GRADES.forEach(function (g, i) { E.runDraw(S, g, 'enroll', ['48213-90577-11846', '30614-22790-58123', '71145-60382-90417', '15520-88841-27306', '66207-13398-40581', '92834-55017-36672', '24476-71920-85143', '57391-40268-11994', '83015-29654-70228', '40962-87133-52310'][i]); }); S.now = '2027-02-17T16:40'; E.GRADES.forEach(function (g) { if (S.draws[g]) E.signOff(S, g, 'director'); }); S.now = keep; }
    if (now >= '2027-02-18T09:00' && !S.botSent) { S.botSent = 1; var k2 = S.now; S.now = '2027-02-18T09:00'; E.sendOffers(S, 'enroll'); S.now = k2; }
    if (now.slice(11) === '08:00' && now < target) {
      S.apps.forEach(function (a) { if (!a.packet) return; Object.keys(a.packet.docs).forEach(function (k) { var d = a.packet.docs[k]; if (d.st === 'wait' && E.daysBetween(d.at, now) >= 1 && E.hash32(a.id + k) % 5 !== 0) E.reviewDoc(S, a.id, k, E.hash32(a.id + k) % 11 !== 0, 'The second page is cut off. Please send a photo of the whole page.', 'office'); }); });
    }
  }
  E.tick(S, target, bots);
  // the visitor's family's offer stays open for the demo
  var vf = S.families.filter(function (f) { return f.parent.email === VISITOR.email; })[0];
  if (vf) {
    S.notes.push({ fam: vf.id, by: 'Office', at: '2027-01-07T10:15', text: 'Prefers email after 6 pm. Mateo’s teacher is Ms. Ortega.' });
  }
  // follow-up calls after tours: the office has made most of them already; a few are still to do
  S.bookings.forEach(function (b) { if (b.status === 'booked' && b.came !== null && E.hash32('call' + b.id) % 4 !== 0) { var tt = E.tour(S, b.tour); b.called = { at: E.addDays(E.at(tt.date, '15:00'), 1), by: 'Office', how: b.came ? 'spoke' : 'vm' }; } });
  // students here this year (invented), asked on Dec 1 whether they are coming back. Its own random stream, so the families above never change.
  var r2 = E.rng('sycamore-current-2026'), NOW = { TK: 18, K: 22, 1: 20, 2: 19, 3: 21, 4: 17, 5: 14, 6: 12, 7: 10 }, late2 = scenario !== 'before', n2 = 0;
  S.backAsked = '2026-12-01T09:00';
  E.GRADES.forEach(function (g) { for (var i = 0; i < (NOW[g] || 0); i++) {
    var es2 = r2() < 0.3, pf = es2 ? pick(r2, ES_FIRST) : pick(r2, FIRST_P), ln = pick(r2, LAST), roll2 = r2(), when2 = within(r2, '2026-12-01T10:00', late2 ? '2027-01-06T18:00' : '2026-12-06T20:00');
    var c = { id: 'c' + (++n2), child: pick(r2, KIDS) + ' ' + ln.charAt(0) + '.', parent: pf + ' ' + ln, grade: g, next: E.nextGrade(g), lang: es2 ? 'es' : 'en', back: null, at: null };
    if (roll2 < (late2 ? 0.88 : 0.52)) { c.back = 'yes'; c.at = when2; c.by = 'family'; } else if (roll2 < (late2 ? 0.94 : 0.55)) { c.back = 'no'; c.at = when2; c.by = 'family'; }
    S.current.push(c);
  } });
  S.scenario = scenario; S.visitor = vf ? vf.id : null;
  return S;
}

var API = { build: build, SCENARIOS: SCENARIOS, VISITOR: VISITOR };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.ENRSAMPLE = API;
})(this);

/* Screens: shared helpers, email wording (English and Spanish), the family and office frames. */
function whoComes(b, es) { var a = b.adults || 0, k = b.kids || 0; return es ? a + (a === 1 ? ' adulto' : ' adultos') + (k ? ', ' + k + (k === 1 ? ' niño' : ' niños') : '') : a + (a === 1 ? ' adult' : ' adults') + (k ? ', ' + k + (k === 1 ? ' child' : ' children') : ''); }
var E = window.ENR, X = window.ENRSAMPLE;
var S = null, LANG = 'en', ROLE = 'family', UI = { apply: null, fams: { q: '', stage: 'all', grade: '', src: '', sort: 'act', n: 40 }, audit: 'All', range: 'season', from: '', to: '', drawG: 'K', tourSel: null, tag: null, prev: 'ph' };

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function T(en, es) { return LANG === 'es' ? es : en; }
function I(id, c) { return '<svg class="i' + (c ? ' ' + c : '') + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
function D(t) { return new Date(E.ms(t)); }
function loc() { return LANG === 'es' ? 'es-US' : 'en-US'; }
function fDay(t, l) { return D(t).toLocaleDateString(l || loc(), { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); }
function fDate(t, l) { return D(t.length === 10 ? t + 'T12:00' : t).toLocaleDateString(l || loc(), { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }); }
function fShort(t, l) { return D(t).toLocaleDateString(l || loc(), { timeZone: 'UTC', month: 'short', day: 'numeric' }); }
function fTime(t, l) { return D(t).toLocaleTimeString(l || loc(), { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }).replace(' AM', ' am').replace(' PM', ' pm').replace(' a. m.', ' a. m.'); }
function fDT(t, l) { return fDay(t, l) + ', ' + fTime(t, l); }
function fDTy(t, l) { return D(t).toLocaleDateString(l || loc(), { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + ', ' + fTime(t, l); }
function draft(s) { return ' <span class="draft">' + (s || T('Draft: to confirm', 'Borrador: por confirmar')) + '</span>'; }
var GN = { TK: ['TK', 'TK'], K: ['Kindergarten', 'Kínder'], 1: ['1st grade', '1.º grado'], 2: ['2nd grade', '2.º grado'], 3: ['3rd grade', '3.º grado'], 4: ['4th grade', '4.º grado'], 5: ['5th grade', '5.º grado'], 6: ['6th grade', '6.º grado'], 7: ['7th grade', '7.º grado'], 8: ['8th grade', '8.º grado'] };
function gname(g, l) { var n = GN[g]; if (!n) return esc(g); return (l || LANG) === 'es' ? n[1] : n[0]; }
function gs(g) { return g === 'TK' || g === 'K' ? g : g + (g === '1' ? 'st' : g === '2' ? 'nd' : g === '3' ? 'rd' : 'th'); }
function gradeSel(id, val, notSure, extra) { var h = '<select id="' + id + '"' + (extra || '') + '>'; if (notSure) h += '<option value="">' + T('Not sure yet', 'Aún no sé') + '</option>'; E.GRADES.forEach(function (g) { h += '<option value="' + g + '"' + (g === val ? ' selected' : '') + '>' + gname(g) + '</option>'; }); return h + '</select>'; }
function fld(id, label, input, hint, opt) { return '<div class="fld"><label for="' + id + '">' + label + (opt ? ' <span class="opt">(' + T('optional', 'opcional') + ')</span>' : '') + '</label>' + (hint ? '<span class="hint" id="' + id + '-h">' + hint + '</span>' : '') + input + '</div>'; }
function ini(n) { return esc(String(n).split(' ').map(function (x) { return x[0] || ''; }).slice(0, 2).join('').toUpperCase()); }
function pname(f) { return f.parent.first + ' ' + f.parent.last; }
function cname(a) { return a.child.first + ' ' + a.child.last; }
function val(id) { var e = document.getElementById(id); return e ? e.value : ''; }
function checked(id) { var e = document.getElementById(id); return !!(e && e.checked); }
function me() { return S.me ? E.fam(S, S.me) : null; }
function myApps() { return S.me ? E.appsOf(S, S.me) : []; }
function srcName(f) { return E.SOURCES[f.source.kind] + (f.source.campaign ? ' · ' + f.source.campaign : ''); }
function srcIcon(k) { return I(/fb_|google|instagram/.test(k) ? 'i-ad' : k === 'friend' ? 'i-heart' : 'i-globe', 's'); }
function saidName(k) { return E.SAID[k] || ''; }
function download(name, text, type) { try { var b = new Blob([text], { type: type || 'text/csv' }); var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); } catch (e) { toast('This browser blocked the download.'); } }
function toast(msg) { var t = document.getElementById('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(function () { t.hidden = true; }, 4200); }

// ---------- emails: what each one says (shown on screen; nothing is sent) ----------
function emailBody(e, l) {
  l = l || e.lang; var v = e.vars || {}, es = l === 'es', f = E.fam(S, e.fam) || { parent: { first: v.parent || '' } };
  var hi = es ? 'Hola, ' + esc(v.parent || f.parent.first) + ':' : 'Hello ' + esc(v.parent || f.parent.first) + ',';
  var isD = function (x) { return /^\d{4}-\d{2}-\d{2}/.test(x || ''); }, lc = es ? 'es-US' : 'en-US';
  var tour = v.tour ? (isD(v.tour) ? fDay(v.tour + 'T12:00', lc) : esc(v.tour)) : '';
  var by = function (x) { return x ? (isD(x) ? fDTy(x, lc) : esc(x)) : ''; };
  var P = function (a, b) { return '<p>' + (es ? b : a) + '</p>'; };
  var B = {
    interest: P('Thanks for your interest in Sycamore Creek. You’re on the interest list. This is not an application and doesn’t hold a place.', 'Gracias por su interés en Sycamore Creek. Ya está en la lista de interés. Esto no es una solicitud y no reserva un lugar.') + P('We’ll email you about tours, open houses and the day applications open.', 'Le escribiremos sobre visitas, días de puertas abiertas y el día que abran las solicitudes.'),
    tour: P('Your tour is booked for <b>' + tour + '</b>. Please meet us at the front office, by visitor parking. Tours are about an hour, and children are welcome.', 'Su visita está reservada para el <b>' + tour + '</b>. Nos vemos en la oficina principal, junto al estacionamiento de visitas. Las visitas duran una hora, y los niños son bienvenidos.') + P('Need another date? Use the link in this email to change or cancel.', '¿Necesita otra fecha? Use el enlace de este correo para cambiarla o cancelarla.'),
    tourrem: P('A reminder: your tour is tomorrow, <b>' + tour + '</b>, at the front office.', 'Un recordatorio: su visita es mañana, <b>' + tour + '</b>, en la oficina principal.'),
    thanks: P('Thank you for visiting Sycamore Creek. When you’re ready, the application link is below.', 'Gracias por visitar Sycamore Creek. Cuando esté listo, el enlace para solicitar está abajo.'),
    missed: P('We missed you at your tour. You’re welcome to book another date.', 'Lo extrañamos en su visita. Puede reservar otra fecha.'),
    open: P('Applications for ' + esc(v.year) + ' are open until ' + fDTy(S.cfg.close, es ? 'es-US' : 'en-US') + '. Every application in the window has the same chance in the lottery.', 'Las solicitudes para ' + esc(v.year) + ' están abiertas hasta el ' + fDTy(S.cfg.close, 'es-US') + '. Todas las solicitudes dentro del plazo tienen la misma oportunidad en el sorteo.'),
    last: P('One week left: applications close ' + fDTy(S.cfg.close, es ? 'es-US' : 'en-US') + '.', 'Queda una semana: las solicitudes cierran el ' + fDTy(S.cfg.close, 'es-US') + '.'),
    recv: P('We have ' + esc(v.student) + '’s application. Please keep this email.', 'Recibimos la solicitud de ' + esc(v.student) + '. Guarde este correo, por favor.') +
      '<dl class="kv"><dt>' + (es ? 'Escuela' : 'School') + '</dt><dd>Sycamore Creek Community Charter School</dd><dt>' + (es ? 'Grado solicitado' : 'Grade applied for') + '</dt><dd>' + (GN[v.grade] ? gname(v.grade, l) : esc(v.grade)) + ', ' + esc(S.cfg.label) + '</dd><dt>' + (es ? 'Estudiante' : 'Student') + '</dt><dd>' + esc(v.student) + '</dd><dt>' + (es ? 'Fecha de nacimiento' : 'Date of birth') + '</dt><dd>' + (v.dob ? (isD(v.dob) ? fDate(v.dob, lc) : esc(v.dob)) : '') + '</dd><dt>' + (es ? 'Recibida' : 'Received') + '</dt><dd>' + fDTy(e.at, es ? 'es-US' : 'en-US') + '</dd></dl>',
    offer: P('Good news: ' + esc(v.student) + ' has a seat in ' + (GN[v.grade] ? gname(v.grade, l) : esc(v.grade)) + ' for ' + esc(S.cfg.label) + '.', 'Buenas noticias: ' + esc(v.student) + ' tiene un lugar en ' + (GN[v.grade] ? gname(v.grade, l) : esc(v.grade)) + ' para ' + esc(S.cfg.label) + '.') + P('<b>Please accept or decline by ' + by(v.accept_by) + '.</b> If we don’t hear from you by then, the seat goes to the next family on the waitlist.', '<b>Acepte o rechace antes del ' + by(v.accept_by) + '.</b> Si no sabemos de usted para entonces, el lugar pasa a la siguiente familia en la lista de espera.'),
    offrem: P('Two days left to accept ' + esc(v.student) + '’s seat. The deadline is ' + by(v.accept_by) + '.', 'Quedan dos días para aceptar el lugar de ' + esc(v.student) + '. La fecha límite es el ' + by(v.accept_by) + '.'),
    wait: P(esc(v.student) + ' is #' + esc(v.n) + ' on the ' + (GN[v.grade] ? gname(v.grade, l) : esc(v.grade)) + ' waitlist. When a seat opens, we offer it to the next family in order.', esc(v.student) + ' está en el n.º ' + esc(v.n) + ' de la lista de espera de ' + (GN[v.grade] ? gname(v.grade, l) : esc(v.grade)) + '. Cuando se abra un lugar, lo ofrecemos a la siguiente familia en orden.')
  }[e.tpl] || '';
  return '<p>' + hi + '</p>' + B + P('Questions? Call the office at 714-594-3660.', '¿Preguntas? Llame a la oficina al 714-594-3660.');
}
function subj(e, l) { l = l || e.lang; if (e.custom && e.lang === l) return E.fill(e.custom.subject, fmtVars(e.vars, l)); var t = E.TPL[e.tpl], v = Object.assign({}, e.vars || {}); if (v.grade && GN[v.grade]) v.grade = (GN[v.grade] ? gname(v.grade, l) : esc(v.grade)); if (v.tour && /^\d{4}-/.test(v.tour)) v.tour = fDay(v.tour + 'T12:00', l === 'es' ? 'es-US' : 'en-US'); return E.fill(l === 'es' ? t.es : t.en, v); }
function fmtVars(v, l) { var o = Object.assign({}, v || {}), lc = l === 'es' ? 'es-US' : 'en-US'; if (o.grade && GN[o.grade]) o.grade = gname(o.grade, l); if (o.tour && /^\d{4}-/.test(o.tour)) o.tour = fDay(o.tour + 'T12:00', lc); if (o.accept_by && /^\d{4}-/.test(o.accept_by)) o.accept_by = fDTy(o.accept_by, lc); if (o.dob && /^\d{4}-/.test(o.dob)) o.dob = fDate(o.dob, lc); return o; }
function customBody(c, v, l) { var o = fmtVars(v, l); return c.body.split(/\n\s*\n/).map(function (para) { return '<p>' + esc(E.fill(para, o)).replace(/\n/g, '<br>') + '</p>'; }).join(''); }
function emailCard(e, l) { l = l || e.lang; if (e.custom && e.lang === l) return '<div class="email"><div class="eh"><b>' + esc(E.fill(e.custom.subject, fmtVars(e.vars, l))) + '</b><br>' + (l === 'es' ? 'De' : 'From') + ': ' + fromName(e, l) + ', Sycamore Creek Community Charter School · ' + fDT(e.at, l === 'es' ? 'es-US' : 'en-US') + '</div><div class="eb">' + customBody(e.custom, e.vars, l) + sig(e, l) + '</div></div>'; return '<div class="email"><div class="eh"><b>' + esc(subj(e, l)) + '</b><br>' + (l === 'es' ? 'De' : 'From') + ': ' + fromName(e, l) + ', Sycamore Creek Community Charter School · ' + fDT(e.at, l === 'es' ? 'es-US' : 'en-US') + '</div><div class="eb">' + emailBody(e, l) + sig(e, l) + '</div></div>'; }
function fromName(e, l) { var n = e.from || E.signer(S); return esc(n === E.OFFICE_NAME && l === 'es' ? 'La oficina de inscripción' : n); }
function sig(e, l) { var n = e.from || E.signer(S), es = l === 'es', one = n !== E.OFFICE_NAME; return '<p class="esig">' + (es ? (one ? 'Si responde a este correo, me llega a mí.' : 'Si responde a este correo, nos llega a la oficina.') : (one ? 'If you reply to this email, it comes to me.' : 'If you reply to this email, it comes to us in the office.')) + '<br><b>' + esc(one ? n : (es ? 'La oficina de inscripción' : n)) + '</b><br>Sycamore Creek Community Charter School</p>'; }

// ---------- the family frame ----------
function famShell(body) {
  return '<div class="fam"><header class="fbar"><div class="fbar-in"><a class="fhome" href="./" title="' + T('School website', 'Sitio web de la escuela') + '"><img src="img/logo-white.png" alt="' + T('Sycamore Creek Community Charter School: school website', 'Sycamore Creek Community Charter School: sitio web de la escuela') + '" width="181" height="38"></a>' +
    '<div class="lang" role="group" aria-label="' + T('Language', 'Idioma') + '"><button type="button" data-lang="en" aria-pressed="' + (LANG === 'en') + '" lang="en">English</button><button type="button" data-lang="es" aria-pressed="' + (LANG === 'es') + '" lang="es">Español</button></div></div></header>' +
    '<div class="fedge" aria-hidden="true"></div><div class="fwash" aria-hidden="true"></div><div class="fwash r" aria-hidden="true"></div>' +
    '<main class="fmain" id="main" tabindex="-1">' + famNav() + body + '</main>' +
    '<footer class="ffoot"><span>' + T('Questions? Call the office:', '¿Preguntas? Llame a la oficina:') + ' <a href="tel:7145943660">714-594-3660</a></span><span class="sample">' + T('Sample data', 'Datos de muestra') + '</span></footer></div>';
}
function famNav() {
  if (UI.plain) return '';
  var r = location.hash.split('?')[0], has = myApps().length;
  var L = [['#/f/interest', T('Interest list', 'Lista de interés')], ['#/f/tour', T('Tours', 'Visitas')], [has ? '#/f/status' : '#/f/apply', has ? T('My application', 'Mi solicitud') : T('Apply', 'Solicitar')]];
  return '<nav class="fnav" aria-label="' + T('Enrollment', 'Inscripción') + '">' + L.map(function (l) { return '<a href="' + l[0] + '"' + (r.indexOf(l[0]) === 0 ? ' aria-current="page"' : '') + '>' + l[1] + '</a>'; }).join('') + '</nav>';
}
function done(h1, lede) { return '<div class="done-mark">' + I('i-check') + '</div><h1>' + h1 + '</h1>' + (lede ? '<p class="lede">' + lede + '</p>' : ''); }
function kick(s) { return '<p class="kick">' + s + '</p>'; }
function enrKick() { return kick(T('Enrollment ', 'Inscripción ') + esc(S.cfg.label)); }
function alertBox(kind, b, rest) { return '<div class="alert ' + kind + '" role="' + (kind === 'err' ? 'alert' : 'status') + '">' + I(kind === 'err' ? 'i-alert' : 'i-check') + '<span><b>' + b + '</b>' + (rest || '') + '</span></div>'; }

// ---------- the office frame ----------
var NAV = [['today', 'Today', 'i-home', 'families'], ['families', 'Families', 'i-users', 'families'], ['tours', 'Tours', 'i-cal', 'tours'], ['returning', 'Returning students', 'i-check', 'families'], ['window', 'Window and lottery', 'i-dice', 'families'], ['results', 'Results', 'i-chart', 'results'], ['emails', 'Emails', 'i-mail', 'emails'], ['handoff', 'Hand-off', 'i-out', 'handoff'], ['roles', 'People and roles', 'i-key', 'audit'], ['audit', 'Audit log', 'i-list', 'audit']];
var TABS = [['today', 'Today', 'i-home'], ['families', 'Families', 'i-users'], ['tours', 'Tours', 'i-cal'], ['window', 'Lottery', 'i-dice'], ['more', 'More', 'i-more']];
function todayCount() { return S.apps.filter(function (a) { return a.packet && Object.keys(a.packet.docs).some(function (k) { return a.packet.docs[k].st === 'wait'; }); }).length + S.apps.filter(function (a) { return a.at > E.addDays(S.now, -1); }).length; }
function offShell(cur, title, body, o) {
  o = o || {};
  if (ROLE === 'marketing') return mktShell(title, body);
  var tab = TABS.some(function (t) { return t[0] === cur; }) ? cur : 'more', n = todayCount();
  var nav = NAV.filter(function (x) { return E.can(ROLE, x[3]); });
  var side = '<aside class="oside" aria-label="Office menu"><div class="olog" style="background:var(--green)"><img src="img/logo-white.png" alt="Sycamore Creek" width="114" height="30"></div><div class="olog" style="padding:8px 14px"><div><small>Enrollment</small><b style="font-size:13.5px">' + esc(S.cfg.label) + ' · office</b></div></div><nav>' +
    nav.map(function (x, i) { var g = x[0] === 'today' ? '<div class="grp">Every day</div>' : x[0] === 'window' ? '<div class="grp">Enrollment</div>' : x[0] === 'handoff' ? '<div class="grp">Admin</div>' : ''; return g + '<a href="#/o/' + x[0] + '"' + ((cur === x[0] || o.parent === x[0]) ? ' aria-current="page"' : '') + '>' + I(x[2]) + x[1] + (x[0] === 'today' && n ? '<span class="n">' + n + '</span>' : '') + '</a>'; }).join('') +
    '</nav><div class="me"><span class="av">' + ini(E.STAFF[ROLE]) + '</span><span><b>' + esc(E.STAFF[ROLE]) + '</b><small>' + esc(E.ROLES[ROLE]) + ' · <button type="button" class="lnk sm" data-act="signout">Sign out</button></small></span></div></aside>';
  var top = '<header class="otop">' + (o.back ? '<a class="ib back" href="' + o.back + '" aria-label="Back">' + I('i-left') + '</a>' : '') + '<h1>' + title + '</h1>' + (o.acts || '') + '</header>';
  var tabs = '<nav class="otabs" aria-label="Office tabs">' + TABS.map(function (t) { return '<a href="#/o/' + t[0] + '"' + (tab === t[0] ? ' aria-current="page"' : '') + '>' + I(t[2]) + t[1] + (t[0] === 'today' && n ? '<span class="n">' + n + '</span>' : '') + '</a>'; }).join('') + '</nav>';
  return '<div class="off">' + side + '<div class="ocol">' + top + '<main class="omain" id="main" tabindex="-1">' + body + '</main></div>' + tabs + '</div>';
}
function mktShell(title, body) {
  var side = '<aside class="oside" aria-label="Menu"><div class="olog" style="background:var(--green)"><img src="img/logo-white.png" alt="Sycamore Creek" width="114" height="30"></div><div class="olog" style="padding:8px 14px"><div><small>Enrollment</small><b style="font-size:13.5px">' + esc(S.cfg.label) + ' · results</b></div></div><nav><a href="#/o/results" aria-current="page">' + I('i-chart') + 'Results</a></nav><div class="me"><span class="av">' + ini(E.STAFF.marketing) + '</span><span><b>' + esc(E.STAFF.marketing) + '</b><small>Marketing · <button type="button" class="lnk sm" data-act="signout">Sign out</button></small></span></div></aside>';
  return '<div class="off mkt">' + side + '<div class="ocol"><header class="otop"><h1>' + title + '</h1><span class="pill p-tour">Marketing</span><button class="btn mini only-s" type="button" data-act="signout">Sign out</button></header><main class="omain" id="main" tabindex="-1">' + body + '</main></div></div>';
}
function sec(title, icon, cnt, body, o) { o = o || {}; return '<section class="sec"' + (o.id ? ' id="' + o.id + '"' : '') + '><div class="sech"><h2>' + I(icon) + title + (cnt != null ? ' <span class="cnt' + (o.hot ? ' hot' : '') + '">' + cnt + '</span>' : '') + '</h2>' + (o.more || '') + '</div>' + body + '</section>'; }
function row(av, main, sub, right, href) { return '<li class="row' + (href ? ' link' : '') + '">' + (av ? '<span class="av">' + av + '</span>' : '') + '<span class="w">' + (href ? '<a class="rl" href="' + href + '"><b>' + main + '</b></a>' : '<b>' + main + '</b>') + '<span class="sub">' + sub + '</span></span>' + (right ? '<span class="r">' + right + '</span>' : '') + (href ? I('i-right', 's chev') : '') + '</li>'; }
function when(extra) { return '<p class="when"><span>' + fDTy(S.now, 'en-US') + '</span><span class="sample">Sample data</span>' + (extra || '') + '</p>'; }
function lock(icon, html) { return '<div class="lock">' + I(icon, 's') + '<span>' + html + '</span></div>'; }
function empty(icon, b, p, act) { return '<div class="empty">' + I(icon) + '<b>' + b + '</b>' + (p ? '<p>' + p + '</p>' : '') + (act || '') + '</div>'; }
var STG = { int: ['Interest', 'p-int'], tour: ['Tour booked', 'p-tour'], app: ['Applied', 'p-app'], off: ['Offered', 'p-off'], wl: ['Waitlist', 'p-wl'], reg: ['Registering', 'p-reg'], done: ['Registered', 'p-done'], dec: ['Declined', 'p-dec'] };
function pill(k) { var s = STG[k]; return '<span class="pill ' + s[1] + '">' + s[0] + '</span>'; }
function noRole(what) { return offShell('', 'Not for this role', empty('i-lock', 'This screen isn’t open to ' + esc(E.ROLES[ROLE]), what || 'People and roles sets who sees what.')); }

// ---------- dialogs ----------
function dialog(h, body, acts) {
  var d = document.getElementById('dlg'); UI.lastFocus = document.activeElement;
  d.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="dh"><div class="sheet"><h2 id="dh">' + h + '</h2>' + body + '<div class="acts" style="margin-top:10px">' + acts + '</div></div></div>';
  var f = d.querySelector('input,textarea,select,button'); if (f) f.focus();
}
function closeD() { document.getElementById('dlg').innerHTML = ''; if (UI.lastFocus && document.body.contains(UI.lastFocus)) UI.lastFocus.focus(); }

/* Family screens, phone first, English and Spanish. */
var F = {};
function dates() {
  return '<ol class="tl">' +
    '<li class="' + (me() ? 'done' : 'now') + '"><span class="dot">' + (me() ? I('i-check') : '1') + '</span><div><b>' + T('On the interest list', 'En la lista de interés') + '</b><span>' + (me() ? (me().grade ? gname(me().grade) + ' · ' : '') + (me().lang === 'es' ? T('emails in Spanish', 'correos en español') : T('emails in English', 'correos en inglés')) : T('Takes a minute', 'Toma un minuto')) + '</span></div></li>' +
    '<li class="' + (me() ? 'now' : '') + '"><span class="dot">2</span><div><b>' + T('Come for a tour', 'Venga a una visita') + '</b><span>' + T('Tours run October to March.', 'Hay visitas de octubre a marzo.') + '</span></div></li>' +
    '<li><span class="dot">3</span><div><b>' + T('Apply: ', 'Solicite: ') + fDay(S.cfg.open) + T(' to ', ' al ') + fDay(S.cfg.close) + '</b><span>' + T('We email you the day it opens.', 'Le escribimos el día que abra.') + draft() + '</span></div></li>' +
    '<li><span class="dot">4</span><div><b>' + T('Lottery: ', 'Sorteo: ') + fDay(S.cfg.lottery) + T(', if needed', ', si hace falta') + '</b><span>' + T('Only when a grade has more applicants than seats.', 'Solo cuando un grado tiene más solicitantes que lugares.') + '</span></div></li></ol>';
}
F.interest = function () {
  var f = me(), v = X.VISITOR;
  if (f) return famShell(enrKick() + done(T('You’re on the interest list', 'Ya está en la lista de interés'), T('We sent a note to ', 'Enviamos una nota a ') + esc(f.parent.email) + T('. Nothing else to do today.', '. No tiene que hacer nada más hoy.')) +
    '<div class="panel"><h2>' + T('What happens next', 'Qué sigue') + '</h2>' + dates() + '<div class="acts"><a class="btn main" href="#/f/tour">' + T('Book a tour', 'Reservar una visita') + '</a></div></div>' + lastEmail(f, 'interest'));
  return famShell(enrKick() + '<h1>' + T('Join the interest list', 'Únase a la lista de interés') + '</h1>' +
    '<p class="lede">' + T('Hear about tours, open houses and when applications open.', 'Reciba noticias de visitas, días de puertas abiertas y cuándo abren las solicitudes.') + '</p>' +
    '<p class="not-app">' + I('i-info') + '<span><b>' + T('This is not an application.', 'Esto no es una solicitud.') + '</b> ' + T('It doesn’t hold a place. Applications for ', 'No reserva un lugar. Las solicitudes para ') + esc(S.cfg.label) + T(' open ', ' abren el ') + fDay(S.cfg.open) + '.' + draft() + '</span></p>' +
    (UI.err ? alertBox('err', T('Please add your name and email.', 'Agregue su nombre y correo, por favor.')) : '') +
    '<form class="panel" data-act="join" novalidate><div class="two">' +
    fld('pf', T('Your first name', 'Su nombre'), '<input type="text" id="pf" autocomplete="given-name" required value="' + esc(v.first) + '">') + fld('pl2', T('Last name', 'Apellido'), '<input type="text" id="pl2" autocomplete="family-name" value="' + esc(v.last) + '">') + '</div>' +
    fld('pe', T('Email', 'Correo electrónico'), '<input type="email" id="pe" autocomplete="email" required value="' + esc(v.email) + '">') +
    fld('pp', T('Phone', 'Teléfono'), '<input type="tel" id="pp" autocomplete="tel" value="' + esc(v.phone) + '" aria-describedby="pp-h">', T('Only if we need to reach you about a tour.', 'Solo si necesitamos comunicarnos sobre una visita.'), true) +
    '<div class="two">' + fld('pg', T('Child’s grade next year', 'Grado del niño el próximo año'), gradeSel('pg', 'K', true)) +
    fld('plg', T('Language for emails', 'Idioma de los correos'), '<select id="plg"><option value="en">English</option><option value="es"' + (LANG === 'es' ? ' selected' : '') + '>Español</option></select>') + '</div>' +
    fld('ph', T('How did you hear about us?', '¿Cómo supo de nosotros?'), '<select id="ph"><option value="">' + T('Choose one', 'Elija una') + '</option><option value="friend">' + T('A friend or family', 'Un amigo o familiar') + '</option><option value="website">' + T('Our website', 'Nuestro sitio web') + '</option><option value="event">' + T('A school event', 'Un evento de la escuela') + '</option><option value="social">' + T('Social media', 'Redes sociales') + '</option><option value="other">' + T('Other', 'Otro') + '</option></select>', null, true) +
    '<p class="pri-note">' + T('Another child? Add them when you apply.', '¿Otro niño? Agréguelo cuando solicite.') + '</p>' +
    '<div class="acts"><button class="btn main" type="submit">' + T('Join the list', 'Unirme a la lista') + '</button></div></form>');
};
function lastEmail(f, tpl) { var e = S.emails.filter(function (x) { return x.fam === f.id && x.tpl === tpl; }).pop(); return e ? '<h2>' + T('The email we sent', 'El correo que enviamos') + '</h2>' + emailCard(e, LANG) + '<p class="pri-note">' + T('Sample: shown here, not sent.', 'Muestra: se ve aquí, no se envía.') + '</p>' : ''; }

function myBooking() { var f = me(); if (!f) return null; return S.bookings.filter(function (b) { return b.fam === f.id && b.status === 'booked' && E.at(E.tour(S, b.tour).date, E.tour(S, b.tour).start) > S.now; })[0] || null; }
F.tour = function () {
  var f = me(), b = myBooking();
  if (b && !UI.changeTour) {
    var t = E.tour(S, b.tour);
    return famShell(enrKick() + done(T('Your tour is booked', 'Su visita está reservada'), T('A confirmation is on its way to ', 'Le enviamos la confirmación a ') + esc(f.parent.email) + T('. We’ll email a reminder the day before.', '. Le mandaremos un recordatorio por correo el día anterior.')) +
      '<div class="panel"><dl class="kv"><dt>' + T('When', 'Cuándo') + '</dt><dd>' + fDay(E.at(t.date, t.start)) + ' · ' + esc(t.time) + '</dd>' + (t.lang === 'es' ? '<dt>' + T('Language', 'Idioma') + '</dt><dd>' + T('Spanish', 'Español') + '</dd>' : '') + '<dt>' + T('Who', 'Quiénes') + '</dt><dd>' + whoComes(b, LANG === 'es') + '</dd><dt>' + T('Where', 'Dónde') + '</dt><dd>' + T('Front office, by visitor parking', 'Oficina principal, junto al estacionamiento de visitas') + '</dd></dl>' +
      '<div class="links"><button type="button" class="lnk" data-act="tour-change">' + I('i-cal') + T('Change date', 'Cambiar la fecha') + '</button><button type="button" class="lnk" data-act="tour-cancel" data-id="' + b.id + '">' + I('i-x') + T('Cancel the tour', 'Cancelar la visita') + '</button><button type="button" class="lnk" data-act="ics" data-id="' + b.id + '">' + I('i-plus') + T('Add to my calendar', 'Agregar a mi calendario') + '</button></div></div>' + lastEmail(f, 'tour'));
  }
  var up = S.tours.filter(function (t) { return E.at(t.date, t.start) > S.now; }).slice(0, 6), sel = UI.tourPick || (up.filter(function (t) { return E.seatsLeft(S, t.id) > 0; })[0] || {}).id;
  var h = '<p class="lede">' + T('See the classrooms and the garden, and ask anything.', 'Conozca los salones y el jardín, y pregunte lo que quiera.') + '</p>';
  if (UI.full) { var ft = E.tour(S, UI.full);
    h += alertBox('err', fDay(E.at(ft.date, ft.start)) + T(' just filled. ', ' se acaba de llenar. '), T('Another family booked the last place while you were choosing. Please pick another date.', 'Otra familia reservó el último lugar mientras usted elegía. Elija otra fecha, por favor.')); }
  if (UI.err) h += alertBox('err', T('Please add your name and email.', 'Agregue su nombre y correo, por favor.'));
  if (!up.length) return famShell(enrKick() + '<h1>' + T('Come for a tour', 'Venga a una visita') + '</h1>' + h + empty('i-cal', T('No tour dates right now', 'No hay fechas de visita por ahora'), T('Join the interest list and we’ll email you new dates.', 'Únase a la lista de interés y le enviaremos nuevas fechas.')));
  h += '<form class="panel" data-act="book" novalidate><fieldset class="fld" style="border:0;margin:14px 0 0;padding:0"><legend>' + T('Pick a date', 'Elija una fecha') + '</legend><span class="hint">' + T('Tours are about an hour. Children are welcome. Meet at the front office.', 'Las visitas duran una hora. Los niños son bienvenidos. Nos vemos en la oficina.') + draft() + '</span><ul class="slots">';
  up.forEach(function (t) { var left = E.seatsLeft(S, t.id), full = left <= 0;
    h += '<li><label class="slot' + (full ? ' full' : '') + (UI.full === t.id ? ' gone' : '') + '"><input type="radio" name="slot" value="' + t.id + '"' + (full ? ' disabled' : '') + (t.id === sel && !full ? ' checked' : '') + '><span><b>' + fDay(E.at(t.date, t.start)) + '</b><small>' + esc(t.time) + (t.lang ? ' · ' + T('in Spanish', 'en español') : '') + '</small></span><span class="left' + (left > 0 && left <= 3 ? ' few' : '') + '">' + (full ? T('Full', 'Lleno') : left + ' ' + T(left === 1 ? 'family place left' : 'family places left', left === 1 ? 'lugar para una familia' : 'lugares para familias')) + '</span></label></li>'; });
  h += '</ul></fieldset><p class="hint" style="margin:10px 0 0">' + T('One place is for your whole family. Tell us who is coming so we know how many to expect.', 'Un lugar es para toda su familia. Díganos quiénes vienen para saber a cuántos esperar.') + '</p><div class="two">' + fld('ta', T('Adults coming', 'Adultos que vienen'), '<select id="ta"><option>1</option><option selected>2</option><option>3</option><option>4</option></select>') + fld('tk', T('Children coming', 'Niños que vienen'), '<select id="tk"><option selected>0</option><option>1</option><option>2</option><option>3</option><option>4</option></select>') + '</div><div class="two">' + fld('tg', T('Child’s grade next year', 'Grado el próximo año'), gradeSel('tg', f ? f.grade : 'K', true)) + '</div>';
  if (f) h += '<p class="pri-note">' + T('Booking as ', 'Reserva a nombre de ') + '<b>' + esc(pname(f)) + '</b> · ' + esc(f.parent.email) + '</p>';
  else h += '<div class="two">' + fld('tf', T('Your first name', 'Su nombre'), '<input type="text" id="tf" autocomplete="given-name" value="' + esc(X.VISITOR.first) + '">') + fld('tl2', T('Last name', 'Apellido'), '<input type="text" id="tl2" autocomplete="family-name" value="' + esc(X.VISITOR.last) + '">') + '</div>' + fld('te', T('Email', 'Correo electrónico'), '<input type="email" id="te" autocomplete="email" value="' + esc(X.VISITOR.email) + '">', T('We also add you to the interest list.', 'También lo agregamos a la lista de interés.'));
  h += '<div class="acts"><button class="btn main" type="submit">' + T('Book this tour', 'Reservar esta visita') + '</button>' + (UI.changeTour ? '<button class="btn" type="button" data-act="tour-keep">' + T('Keep my date', 'Conservar mi fecha') + '</button>' : '') + '</div></form>';
  return famShell(enrKick() + '<h1>' + T('Come for a tour', 'Venga a una visita') + '</h1>' + h);
};

// ----- apply, in 4 steps -----
function applyHead() { return kick(T('Application ', 'Solicitud ') + esc(S.cfg.label) + T(' · closes ', ' · cierra el ') + fDay(S.cfg.close)) + '<h1>' + T('Apply to Sycamore Creek', 'Solicite a Sycamore Creek') + '</h1>'; }
function stepper(n) { var L = [T('Parent', 'Padre/madre'), T('Student', 'Estudiante'), T('Priorities', 'Prioridades'), T('Check and send', 'Revisar y enviar')];
  return '<ol class="stepper" aria-label="' + T('Steps', 'Pasos') + '">' + L.map(function (l, i) { return '<li class="' + (i < n - 1 ? 'done' : i === n - 1 ? 'now' : '') + '"' + (i === n - 1 ? ' aria-current="step"' : '') + '>' + (i + 1) + '<span> · ' + l + '</span></li>'; }).join('') + '</ol><p style="margin:4px 0 0;font-weight:700">' + T('Step', 'Paso') + ' ' + n + ' ' + T('of 4', 'de 4') + ': ' + L[n - 1] + '</p>'; }
function draftApp() { if (!S.drafts) S.drafts = {}; var k = S.me || 'new'; if (!S.drafts[k]) { var f = me(), v = X.VISITOR; S.drafts[k] = { step: 1, pf: f ? f.parent.first : v.first, pl: f ? f.parent.last : v.last, pe: f ? f.parent.email : v.email, pp: f ? f.parent.phone : v.phone, pa: f && f.parent.addr || v.addr, plg: f ? f.lang : LANG, first: v.child.first, last: v.child.last, dob: v.child.dob, grade: f && f.grade || 'K', school: '', sib: false, sibName: v.sib.name, sibGrade: v.sib.grade, staff: false, district: true, none: false, ok: false, saved: null }; } return S.drafts[k]; }
function saveLine(d) { return '<p class="save">' + (d.saved ? I('i-check', 's') + T('Saved ', 'Guardado ') + fTime(d.saved) + ' · ' : '') + '<button type="button" class="lnk" data-act="apply-later" style="font-weight:700;display:inline">' + T('Finish later', 'Terminar después') + '</button></p>'; }
function gcheck(dob, chosen) { var g = E.gradeFor(dob, S.cfg.year);
  if (!dob) return '<div class="gcheck" id="gck" role="status"></div>';
  if (!g) return '<div class="gcheck warn" id="gck" role="status">' + I('i-alert') + '<span>' + T('This birth date doesn’t fit TK to 8th grade for ', 'Esta fecha no corresponde de TK a 8.º grado para ') + esc(S.cfg.label) + T('. Please check it.', '. Revísela, por favor.') + '</span></div>';
  if (g === chosen) return '<div class="gcheck" id="gck" role="status">' + I('i-check') + '<span>' + T('Born ', 'Nació el ') + fDate(dob) + ': <b>' + gname(g) + '</b> ' + T('in ', 'en ') + esc(S.cfg.label) + T('. That matches.', '. Coincide.') + '</span></div>';
  return '<div class="gcheck warn" id="gck" role="status">' + I('i-alert') + '<span>' + T('Born ', 'Nació el ') + fDate(dob) + T(' fits ', ': corresponde a ') + '<b>' + gname(g) + '</b>' + T(', not ', ', no a ') + gname(chosen) + '. <button type="button" class="btn quiet" style="min-height:32px;padding:0" data-act="use-grade" data-g="' + g + '">' + T('Use ', 'Usar ') + gname(g) + '</button> ' + T('or tell us why below.', 'o díganos por qué abajo.') + '</span></div>'; }
F.apply = function (step) {
  var ws = E.windowState(S);
  if (ws === 'before') return famShell(enrKick() + '<h1>' + T('Applications aren’t open yet', 'Las solicitudes aún no están abiertas') + '</h1>' +
    '<div class="panel"><dl class="kv"><dt>' + T('Opens', 'Abren') + '</dt><dd>' + fDTy(S.cfg.open) + '</dd><dt>' + T('Closes', 'Cierran') + '</dt><dd>' + fDTy(S.cfg.close) + '</dd><dt>' + T('Lottery', 'Sorteo') + '</dt><dd>' + fDTy(S.cfg.lottery) + T(', open to the public', ', abierto al público') + '</dd><dt>' + T('Offers by', 'Ofertas antes del') + '</dt><dd>' + fDay(S.cfg.offers) + T(', by email', ', por correo') + '</dd></dl>' + draft() +
    '<p class="pri-note">' + T('Every application in the window has the same chance. Applying on the first day doesn’t help, and applying late in the window doesn’t hurt.', 'Todas las solicitudes dentro del plazo tienen la misma oportunidad. Solicitar el primer día no ayuda, y solicitar al final del plazo no perjudica.') + '</p></div>' +
    '<h2>' + T('Get a reminder when it opens', 'Reciba un aviso cuando abran') + '</h2><p style="margin:0 0 4px">' + T('Join the interest list and we’ll email you on ', 'Únase a la lista de interés y le escribimos el ') + fDay(S.cfg.open) + '.</p>' +
    '<div class="acts"><a class="btn main" href="#/f/interest">' + T('Join the interest list', 'Unirme a la lista de interés') + '</a><a class="btn" href="#/f/tour">' + T('Book a tour', 'Reservar una visita') + '</a></div>');
  var d = draftApp(); step = Math.min(+step || d.step || 1, d.step || 1); var h = applyHead();
  if (ws === 'closed') h += '<p class="not-app">' + I('i-info') + '<span><b>' + T('The window has closed.', 'El plazo ya cerró.') + '</b> ' + T('You can still apply. Applications now go to the end of the waitlist, in the order they come in.', 'Todavía puede solicitar. Las solicitudes ahora van al final de la lista de espera, en el orden en que llegan.') + '</span></p>';
  h += stepper(step) + (UI.err ? alertBox('err', UI.err) : '');
  if (step === 1) h += '<form class="panel" style="margin-top:12px" data-act="apply-1" novalidate><div class="two">' + fld('af', T('First name', 'Nombre'), '<input type="text" id="af" value="' + esc(d.pf) + '" autocomplete="given-name">') + fld('al', T('Last name', 'Apellido'), '<input type="text" id="al" value="' + esc(d.pl) + '" autocomplete="family-name">') + '</div>' +
    fld('ae', T('Email', 'Correo electrónico'), '<input type="email" id="ae" value="' + esc(d.pe) + '" autocomplete="email">', T('Offers and lottery results come by email.', 'Las ofertas y los resultados del sorteo llegan por correo.')) + fld('ap', T('Phone', 'Teléfono'), '<input type="tel" id="ap" value="' + esc(d.pp) + '" autocomplete="tel">', null, true) +
    fld('aa', T('Home address', 'Domicilio'), '<input type="text" id="aa" value="' + esc(d.pa) + '" autocomplete="street-address">') +
    fld('alg', T('Language for emails', 'Idioma de los correos'), '<select id="alg"><option value="en">English</option><option value="es"' + (d.plg === 'es' ? ' selected' : '') + '>Español</option></select>') +
    '<div class="acts"><button class="btn main" type="submit">' + T('Next: student', 'Siguiente: estudiante') + '</button></div>' + saveLine(d) + '</form>';
  if (step === 2) h += '<form class="panel" style="margin-top:12px" data-act="apply-2" novalidate><div class="two">' + fld('sf', T('First name', 'Nombre'), '<input type="text" id="sf" value="' + esc(d.first) + '" autocomplete="off">') + fld('sl', T('Last name', 'Apellido'), '<input type="text" id="sl" value="' + esc(d.last) + '" autocomplete="off">') + '</div>' +
    fld('sd', T('Date of birth', 'Fecha de nacimiento'), '<input type="date" id="sd" value="' + esc(d.dob) + '" data-act="gck" aria-describedby="sd-h">', T('We check the grade from this: 4 by September 1 for TK, 5 by June 1 for kindergarten, and so on.', 'Con esto revisamos el grado: 4 años al 1 de septiembre para TK, 5 años al 1 de junio para kínder, y así sucesivamente.')) +
    fld('sg', T('Grade in ', 'Grado en ') + esc(S.cfg.label), gradeSel('sg', d.grade, false, ' data-act="gck"')) + gcheck(d.dob, d.grade) +
    fld('sn', T('If the grade doesn’t match, tell us why', 'Si el grado no coincide, díganos por qué'), '<input type="text" id="sn" value="' + esc(d.gradeNote || '') + '">', null, true) +
    fld('ss', T('School now', 'Escuela actual'), '<input type="text" id="ss" value="' + esc(d.school) + '">', null, true) +
    '<div class="acts"><button class="btn main" type="submit">' + T('Next: priorities', 'Siguiente: prioridades') + '</button><a class="btn" href="#/f/apply/1">' + T('Back', 'Atrás') + '</a></div>' + saveLine(d) + '</form>' +
    '<p class="pri-note" style="margin-top:12px">' + T('Applying for more than one child? Each child has their own application; we link siblings for you.', '¿Solicita para más de un niño? Cada niño tiene su propia solicitud; nosotros vinculamos a los hermanos.') + '</p>';
  if (step === 3) { var cn = esc(d.first || T('your child', 'su hijo')); h += '<form class="panel" style="margin-top:12px" data-act="apply-3" novalidate><fieldset class="fld" style="border:0;padding:0;margin:14px 0 0"><legend>' + T('Do any of these apply to ', '¿Alguna de estas aplica a ') + cn + '?</legend><span class="hint">' + T('These decide the order in the lottery. We check each one before offers go out.', 'Determinan el orden en el sorteo. Revisamos cada una antes de enviar ofertas.') + '</span>' +
    '<label class="chk"><input type="checkbox" id="pstaff"' + (d.staff ? ' checked' : '') + '><span>' + T('A parent is a teacher, staff member or board member at Sycamore Creek', 'Uno de los padres es maestro, empleado o miembro de la mesa directiva de Sycamore Creek') + '</span></label>' +
    '<label class="chk"><input type="checkbox" id="psib"' + (d.sib ? ' checked' : '') + '><span>' + T('A brother or sister goes to Sycamore Creek now', 'Un hermano o hermana estudia ahora en Sycamore Creek') + '</span></label>' +
    '<div class="two" style="margin:0 0 6px 34px">' + fld('psn', T('Their name', 'Su nombre'), '<input type="text" id="psn" value="' + esc(d.sibName) + '">') + fld('psg', T('Grade now', 'Grado actual'), gradeSel('psg', d.sibGrade)) + '</div>' +
    '<label class="chk"><input type="checkbox" id="pcounty"' + (d.county ? ' checked' : '') + '><span>' + T('We live in Orange County', 'Vivimos en el condado de Orange') + '<small>' + T('Checked with two proofs of residency', 'Se revisa con dos comprobantes de domicilio') + '</small></span></label>' +
    '<label class="chk"><input type="checkbox" id="plocal"' + (d.local ? ' checked' : '') + '><span>' + T('Our child attends, or we live in the boundary of, the neighborhood public school', 'Nuestro hijo asiste a la escuela pública del vecindario, o vivimos dentro de sus límites') + '<small>' + T('Checked against your address', 'Se revisa con su domicilio') + '</small></span></label>' +
    '<label class="chk"><input type="checkbox" id="pnone"' + (d.none ? ' checked' : '') + '><span>' + T('None of these', 'Ninguna de estas') + '</span></label></fieldset>' +
    '<p class="pri-note">' + draft(T('Draft: from the school’s published enrollment policy, to confirm for 2027–28', 'Borrador: de la política de inscripción publicada por la escuela, por confirmar para 2027–28')) + '</p>' +
    '<div class="acts"><button class="btn main" type="submit">' + T('Next: check and send', 'Siguiente: revisar y enviar') + '</button><a class="btn" href="#/f/apply/2">' + T('Back', 'Atrás') + '</a></div>' + saveLine(d) + '</form>'; }
  if (step === 4) { var pr = [d.staff ? T('Staff or board child', 'Hijo de personal o mesa directiva') : '', d.sib ? T('sibling enrolled', 'hermano inscrito') : '', d.county ? T('Orange County', 'condado de Orange') : '', d.local ? T('neighborhood school', 'escuela del vecindario') : ''].filter(Boolean).join(' · ') || T('None', 'Ninguna');
    h += '<form class="panel" style="margin-top:12px" data-act="apply-4" novalidate><dl class="kv"><dt>' + T('Student', 'Estudiante') + '</dt><dd>' + esc(d.first + ' ' + d.last) + '</dd><dt>' + T('Born', 'Nació') + '</dt><dd>' + (d.dob ? fDate(d.dob) : '') + '</dd><dt>' + T('Grade', 'Grado') + '</dt><dd>' + gname(d.grade) + ' ' + esc(S.cfg.label) + '</dd><dt>' + T('Parent', 'Padre/madre') + '</dt><dd>' + esc(d.pf + ' ' + d.pl) + '</dd><dt>' + T('Priorities', 'Prioridades') + '</dt><dd>' + pr + '</dd></dl>' +
    '<label class="chk" style="border-top:1px solid var(--line);margin-top:6px"><input type="checkbox" id="aok"' + (d.ok ? ' checked' : '') + '><span>' + T('What I wrote is true. I understand a seat depends on the lottery.', 'Lo que escribí es verdad. Entiendo que un lugar depende del sorteo.') + '</span></label>' +
    '<div class="acts"><button class="btn main" type="submit">' + T('Send the application', 'Enviar la solicitud') + '</button><a class="btn" href="#/f/apply/3">' + T('Back', 'Atrás') + '</a></div></form>'; }
  return famShell(h);
};
F.applied = function () { var a = myApps().slice(-1)[0]; if (!a) { location.hash = '#/f/apply'; return ''; } var e = S.emails.filter(function (x) { return x.app === a.id && x.tpl === 'recv'; }).pop();
  return famShell(done(esc(a.child.first) + T('’s application is in', ': la solicitud está enviada'), T('Application number ', 'Número de solicitud ') + esc(a.id) + T('. We emailed this to you just now:', '. Se lo acabamos de enviar por correo:')) + (e ? emailCard(e, LANG) : '') + '<p class="pri-note">' + T('Sample: shown here, not sent.', 'Muestra: se ve aquí, no se envía.') + '</p><div class="acts"><a class="btn main" href="#/f/status">' + T('See my application', 'Ver mi solicitud') + '</a></div>'); };

// ----- my application -----
function stl(a) {
  var off = a.offer, L = [[T('Applied', 'Solicitud enviada'), fDay(a.at) + T(' · confirmation emailed', ' · confirmación enviada'), 'done']];
  var drawn = S.draws[a.child.grade];
  if (!a.inWindow) L.push([T('After the window', 'Después del plazo'), T('Goes to the end of the waitlist, by the time it came in', 'Va al final de la lista de espera, por la hora en que llegó'), drawn ? 'done' : 'now']);
  else L.push([T('Lottery', 'Sorteo'), drawn ? (drawn.lottery ? T('Held ', 'Se hizo el ') + fDay(drawn.at) : T('Not needed: room for everyone', 'No hizo falta: hay lugar para todos')) : fDTy(S.cfg.lottery) + T(', open to the public', ', abierto al público'), drawn ? 'done' : 'now']);
  if (a.status === 'offered') L.push([T('Seat offered', 'Lugar ofrecido'), T('Answer by ', 'Responda antes del ') + fDT(off.by), 'now']);
  else if (a.status === 'accepted' || a.status === 'registered') L.push([T('Seat accepted', 'Lugar aceptado'), fDay(a.decided), 'done']);
  else if (a.status === 'waitlist') L.push([T('Waitlist', 'Lista de espera'), '#' + a.wl, 'now']);
  else if (a.status === 'declined' || a.status === 'expired') L.push([a.status === 'declined' ? T('Seat declined', 'Lugar rechazado') : T('The offer ran out', 'La oferta venció'), fDay(a.decided), 'done']);
  else L.push([T('Offer or waitlist', 'Oferta o lista de espera'), T('By email, by ', 'Por correo, a más tardar el ') + fDay(S.cfg.offers), '']);
  return '<ol class="tl">' + L.map(function (x, i) { return '<li class="' + x[2] + '"><span class="dot">' + (x[2] === 'done' ? I('i-check') : (i + 1)) + '</span><div><b>' + x[0] + '</b><span>' + x[1] + '</span></div></li>'; }).join('') + '</ol>';
}
F.status = function () {
  var as = myApps(); if (!as.length) return F.apply();
  var a = as.filter(function (x) { return x.id === UI.appSel; })[0] || as[as.length - 1], h = '';
  if (as.length > 1) h += '<div class="chips" role="group" aria-label="' + T('Child', 'Niño') + '">' + as.map(function (x) { return '<button class="chip" type="button" data-act="app-sel" data-id="' + x.id + '" aria-pressed="' + (x === a) + '">' + esc(x.child.first) + '</button>'; }).join('') + '</div>';
  h += kick(T('My application · ', 'Mi solicitud · ') + esc(a.id)) + '<h1>' + esc(cname(a)) + '</h1><p class="lede" style="margin-bottom:8px">' + gname(a.child.grade) + ' ' + esc(S.cfg.label) + '</p>';
  if (a.status === 'offered') {
    var left = E.daysBetween(S.now, a.offer.by);
    h += '<section class="offer offer-card" aria-labelledby="oh"><h2 id="oh">' + T('A ', 'Un lugar en ') + gname(a.child.grade).toLowerCase() + T(' seat for ', ' para ') + esc(a.child.first) + '</h2><p style="margin:6px 0 0">' + (a.drawn && S.draws[a.child.grade].lottery ? esc(a.child.first) + T(' was drawn in the lottery on ', ' salió en el sorteo del ') + fDay(S.draws[a.child.grade].at) + '. ' : '') + T('The seat is ', 'El lugar es ') + T(a.child.first + '’s if you accept.', 'suyo si lo acepta.') + '</p>' +
      '<p class="deadline">' + I('i-clock') + '<span>' + T('Accept by', 'Acepte antes del') + ' <b>' + fDT(a.offer.by) + '</b> · ' + (left <= 0 ? T('today', 'hoy') : T(left + (left === 1 ? ' day left' : ' days left'), 'quedan ' + left + ' días')) + '</span></p>' +
      '<div class="acts"><button class="btn main" type="button" data-act="accept" data-id="' + a.id + '">' + T('Accept the seat', 'Aceptar el lugar') + '</button><button class="btn" type="button" data-act="decline" data-id="' + a.id + '">' + T('Decline', 'Rechazar') + '</button></div>' +
      '<p class="pri-note" style="position:relative;z-index:1">' + T('If we don’t hear from you by then, the seat goes to the next family on the waitlist.', 'Si no sabemos de usted para entonces, el lugar pasa a la siguiente familia en la lista de espera.') + '</p></section>';
  } else if (a.status === 'waitlist') {
    var g = a.child.grade, n = E.pool(S, g).length;
    h += '<div class="panel" style="display:grid;grid-template-columns:auto 1fr;gap:4px 16px;align-items:center;padding-top:14px"><span class="wl">#' + a.wl + '</span><span><b style="font-size:16.5px">' + T('on the ', 'en la lista de espera de ') + gname(g) + T(' waitlist', '') + '</b><br><span style="color:var(--ink-2);font-size:14.5px">' + gname(g) + T(' had ', ' tenía ') + S.cfg.seats[g] + T(' seats and ', ' lugares y ') + n + T(' applications.', ' solicitudes.') + '</span></span></div>' +
      '<h2>' + T('What happens now', 'Qué pasa ahora') + '</h2><p style="margin:0">' + T('When a seat opens, we offer it to the next family in order, by email, with a few days to answer. The waitlist stays open until the first day of school.', 'Cuando se abra un lugar, lo ofrecemos a la siguiente familia en orden, por correo, con unos días para responder. La lista de espera sigue abierta hasta el primer día de clases.') + draft() + '</p>';
  } else if (a.status === 'accepted' || a.status === 'registered') {
    var p = E.packetDone(a); h += alertBox('ok', a.status === 'registered' ? T('Registration is complete.', 'La inscripción está completa.') : T('You accepted the seat. ', 'Aceptó el lugar. '), a.status === 'registered' ? '' : p[0] + T(' of ', ' de ') + p[1] + T(' registration steps done.', ' pasos de inscripción listos.')) + '<div class="acts"><a class="btn main" href="#/f/packet">' + T('Registration packet', 'Paquete de inscripción') + '</a></div>';
  }
  h += '<div class="panel" style="margin-top:14px"><h2 style="margin-top:4px">' + T('Where things stand', 'Cómo va') + '</h2>' + stl(a) + '</div>';
  if (a.status === 'applied' || a.status === 'waitlist') h += '<div class="links"><a href="#/f/apply/1" data-act="sibling">' + I('i-plus') + T('Apply for a sibling', 'Solicitar para un hermano') + '</a><button type="button" class="lnk" data-act="withdraw" data-id="' + a.id + '">' + I('i-x') + (a.status === 'waitlist' ? T('Take ', 'Quitar a ') + esc(a.child.first) + T(' off the waitlist', ' de la lista de espera') : T('Withdraw', 'Retirar la solicitud')) + '</button></div>';
  var mine = S.emails.filter(function (e) { return e.fam === S.me; }).slice().reverse();
  h += '<h2>' + T('Emails we sent you', 'Correos que le enviamos') + '</h2><ul class="mails">' + mine.map(function (e) { return '<li><details><summary><b>' + esc(subj(e, LANG)) + '</b><span>' + fDT(e.at) + '</span></summary>' + emailCard(e, LANG) + '</details></li>'; }).join('') + '</ul><p class="pri-note">' + T('Sample: shown here, not sent.', 'Muestra: se ve aquí, no se envía.') + '</p>';
  return famShell(h);
};

// ----- the registration packet -----
F.packet = function () {
  var a = myApps().filter(function (x) { return x.packet; }).slice(-1)[0]; if (!a) return F.status();
  var p = E.packetDone(a), S2 = { opt: T('If any', 'Si tiene'), ok: T('Received', 'Recibido'), again: T('Please send another', 'Envíe otro, por favor'), wait: T('Checking', 'En revisión'), need: T('Needed', 'Falta') };
  var docs = '<ul class="docs">' + E.DOCS.map(function (dd) { var d = a.packet.docs[dd[0]], st = d.st;
    var sub = st === 'ok' ? T('Received ', 'Recibido el ') + fShort(d.checked || d.at) : st === 'wait' ? T('Sent ', 'Enviado el ') + fShort(d.at) + T(' · the office checks it', ' · la oficina lo revisa') : dd[0] === 'iep' ? T('Seen only by the director', 'Solo lo ve la directora') : dd[0].indexOf('res') === 0 ? T('A utility bill, lease or bank statement', 'Un recibo de luz o agua, contrato de renta o estado de cuenta') : '';
    return '<li class="doc"><b>' + (LANG === 'es' ? dd[2] : dd[1]) + '</b><span class="st ' + st + '">' + (st === 'ok' ? I('i-check', 's') : '') + S2[st] + '</span><small>' + sub + '</small>' + (st === 'again' && d.note ? '<p class="again-note" style="margin:4px 0 0">' + esc(d.note) + '</p>' : '') +
      (st === 'need' || st === 'again' || st === 'opt' ? '<label class="btn upbtn up">' + I('i-up', 's') + T('Upload or take a photo', 'Subir o tomar una foto') + '<input type="file" class="sr" accept="image/*,application/pdf" data-act="upload" data-id="' + a.id + '" data-doc="' + dd[0] + '"></label>' : '') + '</li>'; }).join('') + '</ul>';
  var forms = '<ul class="docs">' + E.FORMS.map(function (ff) { var x = a.packet.forms[ff[0]]; return '<li class="doc"><b>' + (LANG === 'es' ? ff[2] : ff[1]) + '</b><span class="st ' + (x.st === 'ok' ? 'ok' : 'need') + '">' + (x.st === 'ok' ? I('i-check', 's') + T('Signed', 'Firmado') : T('To sign', 'Por firmar')) + '</span><small>' + (x.st === 'ok' ? T('Signed ', 'Firmado el ') + fShort(x.at) : T('A few minutes', 'Unos minutos')) + '</small>' + (x.st !== 'ok' ? '<button class="btn upbtn up" type="button" data-act="sign" data-id="' + a.id + '" data-form="' + ff[0] + '">' + I('i-edit', 's') + T('Read and sign', 'Leer y firmar') + '</button>' : '') + '</li>'; }).join('') + '</ul>';
  return famShell(kick(T('Registration · ', 'Inscripción · ') + esc(cname(a)) + ' · ' + gname(a.child.grade)) + '<h1>' + T('Finish registering', 'Termine la inscripción') + '</h1>' +
    alertBox('ok', T('You accepted the seat on ', 'Aceptó el lugar el ') + fDay(a.decided) + '. ', T('Please finish these by ', 'Termine esto antes del ') + fDay(S.cfg.packetDue + 'T12:00') + '.' + draft()) +
    '<p style="margin:0;font-weight:700">' + p[0] + T(' of ', ' de ') + p[1] + T(' done', ' listos') + '</p><div class="bar" role="img" aria-label="' + p[0] + T(' of ', ' de ') + p[1] + T(' done', ' listos') + '"><i style="width:' + Math.round(p[0] / p[1] * 100) + '%"></i></div>' +
    '<h2>' + T('Documents', 'Documentos') + '</h2><div class="panel" style="padding-top:2px">' + docs + '</div><h2>' + T('Forms to sign', 'Formularios para firmar') + '</h2><div class="panel" style="padding-top:2px">' + forms + '</div>' +
    '<p class="pri-note" style="margin-top:12px">' + T('Files go only to the school. Birth certificates are seen by the office and enrollment staff; IEP and 504 plans only by the director.', 'Los archivos solo van a la escuela. Las actas las ven la oficina y el personal de inscripción; los planes IEP y 504, solo la directora.') + ' ' + T('In this demo, your file stays on your device: only its name is kept.', 'En esta demostración, su archivo se queda en su dispositivo: solo se guarda el nombre.') + '</p>');
};

// ----- a student here this year: one tap to keep their place -----
F.back = function (arg, q) { UI.plain = 1; try { return backPage(arg, q); } finally { UI.plain = 0; } };   // no Interest, Tours, Apply tabs: this family is already here
function backPage(arg, q) {
  var c = E.cur(S, (q && q.c) || ''), yr = esc(S.cfg.label);
  if (!c) return famShell('<h1>' + T('This link has expired', 'Este enlace ya no sirve') + '</h1><p class="lede">' + T('Please call the office and we will help.', 'Llame a la oficina y con gusto le ayudamos.') + '</p>');
  var g = gname(c.next), kid = esc(c.child.split(' ')[0]);
  if (c.back === 'yes') return famShell(done(T(kid + '’s place is saved', 'El lugar de ' + kid + ' está guardado'), T(g + ', ' + yr + '. There is nothing else to fill in now. We will write in the spring with next steps.', g + ', ' + yr + '. No hay nada más que llenar por ahora. Le escribiremos en la primavera con los siguientes pasos.')) + '<p class="back-chg"><button type="button" class="lnk" data-act="back-undo" data-id="' + c.id + '">' + T('Change my answer', 'Cambiar mi respuesta') + '</button></p>');
  if (c.back === 'no') return famShell('<h1>' + T('Thank you for telling us', 'Gracias por avisarnos') + '</h1><p class="lede">' + T('We have noted that ' + kid + ' is not coming back for ' + yr + '. We will miss you. If your plans change, call the office.', 'Anotamos que ' + kid + ' no regresará para ' + yr + '. Los vamos a extrañar. Si cambian sus planes, llame a la oficina.') + '</p><p class="back-chg"><button type="button" class="lnk" data-act="back-undo" data-id="' + c.id + '">' + T('Change my answer', 'Cambiar mi respuesta') + '</button></p>');
  return famShell(enrKick() + '<h1>' + T('Is ' + kid + ' coming back next year?', '¿' + kid + ' regresa el próximo año?') + '</h1><p class="lede">' + T(kid + ' has a place in ' + g + ' for ' + yr + '. Students who are here now are not in the lottery. One tap is all we need.', kid + ' tiene un lugar en ' + g + ' para ' + yr + '. Los estudiantes actuales no entran al sorteo. Solo necesitamos un toque.') + '</p>' +
    '<div class="back-btns"><button class="btn main" type="button" data-act="back-yes" data-id="' + c.id + '">' + I('i-check', 's') + T('Yes, save ' + kid + '’s place', 'Sí, guarden el lugar de ' + kid) + '</button><button class="btn" type="button" data-act="back-no" data-id="' + c.id + '">' + T('No, ' + kid + ' is not coming back', 'No, ' + kid + ' no regresa') + '</button></div>' +
    '<p class="hint">' + T('Not sure yet? You can answer later from the same link.', '¿Aún no sabe? Puede responder después con el mismo enlace.') + '</p>');
}

/* Office screens (English only): Today, Families, Tours, Window and lottery, Results, Emails, Hand-off, People and roles, Audit log. */
var O = {};
function waitingDocs() { var out = []; S.apps.forEach(function (a) { if (!a.packet) return; Object.keys(a.packet.docs).forEach(function (k) { if (a.packet.docs[k].st === 'wait' && (k !== 'iep' || E.can(ROLE, 'iep'))) out.push([a, k]); }); }); return out.sort(function (x, y) { return x[0].packet.docs[x[1]].at < y[0].packet.docs[y[1]].at ? 1 : -1; }); }
function famHref(fid) { return '#/o/family/' + encodeURIComponent(fid); }
function leftTxt(by) { var n = E.daysBetween(S.now, by); return n <= 0 ? 'today' : n === 1 ? '1 day' : n + ' days'; }

O.today = function () {
  var off = S.apps.filter(function (a) { return a.status === 'offered'; }).sort(function (a, b) { return a.offer.by < b.offer.by ? -1 : 1; });
  var docs = waitingDocs(), week = E.addDays(S.now, -7);
  var apps = S.apps.filter(function (a) { return a.at > week; }).sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  var ints = S.families.filter(function (f) { return f.joined > week; }).sort(function (a, b) { return a.joined < b.joined ? 1 : -1; });
  var tours = S.tours.filter(function (t) { return t.date >= E.day(S.now); }).slice(0, 3);
  var offers = sec('Seats offered, waiting for an answer', 'i-clock', off.length, off.length ? '<ul class="rows">' + off.slice(0, 4).map(function (a) { var f = E.fam(S, a.fam), lt = leftTxt(a.offer.by); return row(ini(cname(a)), esc(cname(a)) + ' · ' + gs(a.child.grade), esc(pname(f)) + ' · sent ' + fShort(a.offer.sent), '<span class="left-t' + (E.daysBetween(S.now, a.offer.by) <= 3 ? ' soon' : '') + '">' + fDay(a.offer.by) + ' · ' + lt + '</span>', famHref(f.id)); }).join('') + '</ul>' + (off.length > 4 ? '<div class="btnrow"><a class="lk" href="#/o/offers">All ' + off.length + ' seat offers and the waitlist ' + I('i-right', 's') + '</a></div>' : '') : empty('i-clock', 'None', S.draws.K ? 'Every offer has an answer.' : 'Offers go out after the lottery on ' + fDay(S.cfg.lottery) + '.'));
  var due = E.can(ROLE, 'tours') ? E.callsDue(S) : [];
  var csec = sec('Calls to make after a tour', 'i-users', due.length, due.length ? '<ul class="rows">' + due.slice(0, 5).map(function (b) { var f = E.fam(S, b.fam), t = E.tour(S, b.tour);
      return '<li class="row"><span class="av">' + ini(pname(f)) + '</span><span class="w"><a class="rl" href="' + famHref(f.id) + '"><b>' + esc(pname(f)) + '</b></a><span class="sub">' + (b.came ? 'Came' : 'Did not come') + ' · ' + fShort(E.at(t.date, t.start), 'en-US') + ' tour' + (f.parent.phone ? ' · <a href="tel:' + esc(f.parent.phone.replace(/[^0-9+]/g, '')) + '">' + esc(f.parent.phone) + '</a>' : '') + '</span></span><span class="r backacts"><button class="btn mini" type="button" data-act="call" data-id="' + b.id + '" data-v="spoke">Spoke</button><button class="btn mini" type="button" data-act="call" data-id="' + b.id + '" data-v="vm">Voicemail</button></span></li>'; }).join('') + '</ul>' +
      (due.length > 5 ? '<p class="when"><span>' + (due.length - 5) + ' more after these.</span></p>' : '') + lock('i-info', 'The emails send themselves. The call is the part a person does: one for each family after their tour, in the last ' + E.CALL_DAYS + ' days. What you tap goes on the family’s notes.')
    : empty('i-check', 'No calls to make', 'A family shows here the day after their tour.'), { hot: due.length ? 1 : 0, id: 'calls' });
  var dsec = sec('Documents to check', 'i-doc', docs.length, docs.length ? '<ul class="rows">' + docs.slice(0, 4).map(function (x) { var a = x[0], d = a.packet.docs[x[1]]; return row(ini(cname(a)), esc(cname(a)) + ' · ' + gs(a.child.grade), esc(E.docName(x[1])) + ' · ' + fDT(d.at, 'en-US'), '<span class="pill p-off">Check</span>', famHref(a.fam)); }).join('') + '</ul>' + (docs.length > 4 ? '<div class="btnrow"><a class="lk" href="#/o/families?stage=reg">See all ' + docs.length + ' ' + I('i-right', 's') + '</a></div>' : '') : empty('i-doc', 'Nothing to check', 'Documents families send show here.'), { hot: docs.length ? 1 : 0 });
  var asec = sec('New applications', 'i-app', apps.length, apps.length ? '<ul class="rows">' + apps.slice(0, 4).map(function (a) { var f = E.fam(S, a.fam); return row(ini(cname(a)), esc(cname(a)) + ' · ' + gs(a.child.grade), esc(pname(f)) + ' · ' + fDT(a.at, 'en-US') + (a.inWindow ? '' : ' · after the window'), a.inWindow ? '' : '<span class="pill p-wl">End of waitlist</span>', famHref(f.id)); }).join('') + '</ul>' : E.windowState(S) === 'before' ? empty('i-app', 'No applications yet', 'The window opens ' + fDTy(S.cfg.open, 'en-US') + '. ' + S.families.length + ' families on the interest list get the “Applications open” email that morning.', E.can(ROLE, 'emails') ? '<a class="btn" href="#/o/emails?t=open">Check that email</a>' : '') : empty('i-app', 'None this week', ''));
  var tsec = sec('Tours', 'i-cal', null, '<ul class="rows">' + (tours.length && tours[0].date === E.day(S.now) ? '' : row('', 'Today', 'No tours today', '', '')) + tours.map(function (t) { var b = E.booked(S, t.id); return row('', fDay(E.at(t.date, t.start), 'en-US') + ' · ' + fTime(E.at(t.date, t.start), 'en-US') + (t.lang ? ' · Spanish' : ''), b + (b === 1 ? ' family' : ' families') + ' booked · ' + t.cap + ' places' + (b >= t.cap ? ' · full, closed' : ''), '<span class="cap">' + b + '/' + t.cap + '</span><span class="capbar' + (b >= t.cap ? ' full' : '') + '"><i style="width:' + Math.min(100, Math.round(b / t.cap * 100)) + '%"></i></span>', '#/o/tours?t=' + t.id); }).join('') + '</ul>');
  var isec = sec('New interest sign-ups', 'i-heart', ints.length, ints.length ? '<ul class="rows">' + ints.slice(0, 4).map(function (f) { return row(ini(pname(f)), esc(pname(f)), '<span class="srcchip">' + srcIcon(f.source.kind) + esc(E.SOURCES[f.source.kind]) + '</span>' + (f.grade ? gs(f.grade) + ' · ' : '') + (f.lang === 'es' ? 'Spanish' : 'English') + ' · ' + fShort(f.joined, 'en-US'), '', famHref(f.id)); }).join('') + '</ul>' + (ints.length > 4 ? '<div class="btnrow"><a class="lk" href="#/o/families?stage=int">All ' + ints.length + ' ' + I('i-right', 's') + '</a></div>' : '') : empty('i-heart', 'None this week', ''));
  return offShell('today', 'Today', when() + '<div class="stats"><div class="stat"><b>' + off.length + '</b><span>seats offered, waiting for an answer</span></div><div class="stat"><b>' + docs.length + '</b><span>documents to check</span></div><div class="stat"><b>' + apps.length + '</b><span>new applications this week</span></div><div class="stat"><b>' + ints.length + '</b><span>new on the interest list this week</span></div></div>' +
    '<div class="ocols w3"><div>' + (E.can(ROLE, 'tours') ? csec : '') + offers + dsec + '</div><div>' + asec + tsec + isec + '</div></div>');
};

// ----- families -----
function famRows() {
  var q = UI.fams.q.toLowerCase().trim(), st = UI.fams.stage, g = UI.fams.grade, sk = UI.fams.src;
  var L = S.families.map(function (f) { var as = E.appsOf(S, f.id), a = as[as.length - 1]; return { f: f, a: a, st: E.stage(S, f), g: a ? a.child.grade : f.grade, act: lastAct(f, as) }; });
  var counts = { all: L.length }; L.forEach(function (x) { counts[x.st] = (counts[x.st] || 0) + 1; });
  L = L.filter(function (x) { if (st !== 'all' && x.st !== st) return false; if (g && x.g !== g) return false; if (sk && x.f.source.kind !== sk) return false;
    if (q) { var hay = (pname(x.f) + ' ' + x.f.parent.email + ' ' + (x.a ? cname(x.a) + ' ' + x.a.id : '')).toLowerCase(); if (hay.indexOf(q) < 0) return false; } return true; });
  L.sort(UI.fams.sort === 'name' ? function (a, b) { return pname(a.f).localeCompare(pname(b.f)); } : function (a, b) { return a.act < b.act ? 1 : -1; });
  return { L: L, counts: counts };
}
function lastAct(f, as) { var t = f.imported || f.joined; as.forEach(function (a) { [a.at, a.decided, a.offer && a.offer.sent].forEach(function (x) { if (x && x > t) t = x; }); }); return t; }
function appLine(a) {
  switch (a.status) {
    case 'offered': return 'Offer sent ' + fShort(a.offer.sent, 'en-US') + ' · ' + leftTxt(a.offer.by) + ' left';
    case 'waitlist': return 'Waitlist #' + a.wl;
    case 'accepted': return 'Packet ' + E.packetDone(a).join(' of ');
    case 'registered': return 'Registered' + (a.exported ? ' · exported ' + fShort(a.exported, 'en-US') : '');
    case 'declined': return 'Declined ' + fShort(a.decided, 'en-US');
    case 'expired': return 'Offer ran out ' + fShort(a.decided, 'en-US');
    case 'withdrawn': return 'Withdrawn';
    case 'toOffer': return 'Drawn: offer not sent yet';
    default: return 'Applied ' + fShort(a.at, 'en-US') + (a.inWindow ? '' : ', after the window');
  }
}
function famLine(x) { var f = x.f, a = x.a; var what = a ? appLine(a) : x.st === 'tour' ? 'Tour booked' : 'Joined the interest list ' + fShort(f.joined, 'en-US');
  return row(a ? ini(cname(a)) : ini(pname(f)), a ? esc(cname(a)) + ' · ' + gs(a.child.grade) : esc(pname(f)) + (f.grade ? ' · ' + gs(f.grade) : ''), '<span class="srcchip">' + srcIcon(f.source.kind) + esc(E.SOURCES[f.source.kind]) + '</span>' + (a ? esc(pname(f)) + ' · ' : '') + esc(what), pill(x.st) + (f.lang === 'es' ? ' <span class="pill p-int" title="Spanish">ES</span>' : ''), famHref(f.id)); }
function famList() {
  var R = famRows(), F2 = UI.fams, chips = [['all', 'All'], ['int', 'Interest'], ['tour', 'Tour'], ['app', 'Applied'], ['off', 'Offered'], ['wl', 'Waitlist'], ['reg', 'Registering'], ['done', 'Registered'], ['dec', 'Declined']];
  var h = '<label class="search">' + I('i-search') + '<span class="sr">Search families</span><input type="search" id="fq" data-act="fq" value="' + esc(F2.q) + '" placeholder="Search a parent, child, email or SC27 number"></label>' +
    '<div class="chips" role="group" aria-label="Stage">' + chips.map(function (c) { return '<button class="chip" type="button" data-act="fstage" data-v="' + c[0] + '" aria-pressed="' + (F2.stage === c[0]) + '">' + c[1] + ' <i>' + (R.counts[c[0]] || 0) + '</i></button>'; }).join('') + '</div>' +
    '<div class="filt"><label class="fl" for="fg">Grade</label><select id="fg" data-act="fgrade"><option value="">All grades</option>' + E.GRADES.map(function (g) { return '<option value="' + g + '"' + (F2.grade === g ? ' selected' : '') + '>' + gs(g) + '</option>'; }).join('') + '</select>' +
    '<label class="fl" for="fsrc">Source</label><select id="fsrc" data-act="fsrc"><option value="">All sources</option>' + Object.keys(E.SOURCES).map(function (k) { return '<option value="' + k + '"' + (F2.src === k ? ' selected' : '') + '>' + E.SOURCES[k] + '</option>'; }).join('') + '</select>' +
    '<label class="fl srt" for="fs">Sort</label><select id="fs" class="srt" data-act="fsort"><option value="act">Latest activity</option><option value="name"' + (F2.sort === 'name' ? ' selected' : '') + '>Name</option></select></div>';
  h += '<section class="sec"><h2 class="sr">Families</h2><p class="sr" role="status">' + R.L.length + ' families</p>' + (R.L.length ? '<ul class="rows">' + R.L.slice(0, F2.n).map(famLine).join('') + '</ul>' + (R.L.length > F2.n ? '<div class="btnrow"><button class="btn mini" type="button" data-act="fmore">Show ' + Math.min(40, R.L.length - F2.n) + ' more of ' + R.L.length + '</button></div>' : '') : empty('i-search', 'No families match', 'Try another stage, grade or source.')) + '</section>';
  return h;
}
O.families = function () { if (!E.can(ROLE, 'families')) return noRole(); return offShell('families', 'Families', famList()); };

O.family = function (fid) {
  if (!E.can(ROLE, 'families')) return noRole();
  var f = E.fam(S, decodeURIComponent(fid || '')); if (!f) return offShell('families', 'Family not found', empty('i-users', 'No family with that link', '<a href="#/o/families">Back to Families</a>'), { back: '#/o/families', parent: 'families' });
  var as = E.appsOf(S, f.id), a = as[as.length - 1], st = E.stage(S, f), nm = a ? cname(a) : pname(f);
  var head = '<div class="sec" style="padding:12px"><div style="display:flex;gap:12px;align-items:center"><span class="av" style="width:44px;height:44px;font-size:15px">' + ini(nm) + '</span><div style="flex:1;min-width:0"><b style="font-size:17px">' + esc(nm) + '</b> ' + pill(st) + '<div style="font-size:13.5px;color:var(--o-ink-2)">' + (a ? gname(a.child.grade, 'en') + ' ' + esc(S.cfg.label) + ' · born ' + fDate(a.child.dob, 'en-US') + ' · ' + esc(a.id) : 'Interest list' + (f.grade ? ' · ' + gname(f.grade, 'en') : '')) + '</div></div></div>' +
    '<dl class="proof" style="margin:10px -12px -12px;border-top:1px solid var(--o-line)"><dt>Parent</dt><dd>' + esc(pname(f)) + ' · ' + (f.lang === 'es' ? 'Spanish' : 'English') + '</dd><dt>Contact</dt><dd>' + esc(f.parent.email) + (f.parent.phone ? ' · ' + esc(f.parent.phone) : '') + '</dd>' +
    '<dt>Source</dt><dd>' + esc(srcName(f)) + (f.source.said && E.SOURCES[f.source.kind] !== saidName(f.source.said) ? ' <span style="font-weight:400;color:var(--o-ink-2)">· they said: “' + esc(saidName(f.source.said)) + '”</span>' : '') + (f.source.kind === 'fb_lead' ? ' <span class="pill p-tour">Lead form</span>' : '') + '</dd>' +
    (a && a.pri.sib ? '<dt>Sibling</dt><dd>' + esc(a.pri.sib.name) + ', ' + gname(a.pri.sib.grade, 'en').toLowerCase() + '</dd>' : '') + (a && a.child.gradeNote ? '<dt>Grade note</dt><dd>' + esc(a.child.gradeNote) + '</dd>' : '') + (a && a.packet ? '<dt>Packet</dt><dd>' + E.packetDone(a).join(' of ') + ' · due ' + fDay(S.cfg.packetDue + 'T12:00', 'en-US') + '</dd>' : '') + '</dl></div>';
  var body = head + '<div class="ocols" style="grid-template-columns:1fr">';
  if (a && a.packet) {
    var dl = '<ul class="rows">' + E.DOCS.map(function (dd) { var k = dd[0], d = a.packet.docs[k];
      if (k === 'iep' && !E.can(ROLE, 'iep')) return ''; var right = d.st === 'ok' ? '<span class="pill p-reg">Received</span>' : d.st === 'again' ? '<span class="pill p-off">Asked for another</span>' : d.st === 'wait' ? '<button class="btn mini" type="button" data-act="doc-open" data-id="' + a.id + '" data-doc="' + k + '">Open</button> <button class="btn mini" type="button" data-act="doc-again" data-id="' + a.id + '" data-doc="' + k + '">Ask for another</button> <button class="btn main mini" type="button" data-act="doc-ok" data-id="' + a.id + '" data-doc="' + k + '">Accept</button>' : d.st === 'opt' ? '<span class="pill p-int">If any</span>' : '<span class="pill p-int">Needed</span>';
      var sub = d.st === 'ok' ? 'Received ' + fShort(d.at, 'en-US') + (d.by ? ' · checked by ' + esc(d.by) : '') : d.st === 'wait' ? 'Sent ' + fDT(d.at, 'en-US') : d.st === 'again' ? '“' + esc(d.note) + '”' : 'Not sent yet';
      return row('', esc(dd[1]), sub, right); }).join('') + '</ul>' + (E.can(ROLE, 'iep') ? '' : lock('i-lock', 'IEP or 504 plan: only the director can see whether one was sent.'));
    body += sec('Documents', 'i-doc', waitingDocs().filter(function (x) { return x[0] === a; }).length || null, dl, { hot: 1 });
  }
  if (a && a.status === 'offered' && E.can(ROLE, 'offers')) body += sec('Seat offered: ' + E.gradeLong(a.child.grade) + ' ' + S.cfg.label, 'i-clock', null, '<div class="onote" style="border-top:0">' + offerWhy(a) + ' ' + esc(f.parent.first) + ' has until ' + fDT(a.offer.by, 'en-US') + ' (' + leftTxt(a.offer.by) + ' left) to accept or decline, or the seat goes to the next family on the waitlist.<small>Sent ' + fDT(a.offer.sent, 'en-US') + '. The family answers from their page. If they call, record it here.</small></div><div class="btnrow"><button class="btn mini" type="button" data-act="o-accept" data-id="' + a.id + '">They accepted by phone</button><button class="btn mini" type="button" data-act="o-decline" data-id="' + a.id + '">They declined by phone</button></div>');
  body += sec('Timeline', 'i-list', null, timeline(f)) + sec('Office notes', 'i-edit', null, S.notes.filter(function (n) { return n.fam === f.id; }).map(function (n) { return '<div class="onote">' + esc(n.text) + '<small>' + esc(n.by) + ' · ' + fShort(n.at, 'en-US') + '</small></div>'; }).join('') + '<form class="note" data-act="note" data-id="' + f.id + '"><label class="sr" for="nn">Add a note</label><textarea id="nn" placeholder="Add a note for the office"></textarea><button class="btn mini" type="submit">Save</button></form>') + '</div>';
  return offShell('family', esc(nm), '<div class="list-detail"><div class="detail-ph">' + famList() + '</div><div>' + body + '</div></div>', { back: '#/o/families', parent: 'families', acts: '<a class="ib" href="mailto:' + esc(f.parent.email) + '" aria-label="Email the family">' + I('i-mail') + '</a>' + (f.parent.phone ? '<a class="ib" href="tel:' + esc(f.parent.phone.replace(/[^0-9+]/g, '')) + '" aria-label="Call the family">' + I('i-phone') + '</a>' : '') });
};
function timeline(f) {
  var ev = [['i-heart', '', 'Joined the interest list', 'From ' + esc(srcName(f)) + (f.grade ? ' · ' + gname(f.grade, 'en') : '') + ' · ' + (f.lang === 'es' ? 'Spanish' : 'English'), f.joined]];
  S.emails.forEach(function (e) { if (e.fam === f.id) ev.push(['i-mail', 'm', 'Email: ' + esc(E.TPL[e.tpl].name) + (e.lang === 'es' ? ' (Spanish)' : ''), 'Shown on screen, not sent (sample)', e.at]); });
  S.bookings.forEach(function (b) { if (b.fam !== f.id) return; var t = E.tour(S, b.tour), tl = E.can(ROLE, 'tours') ? '#/o/tours?t=' + t.id : ''; ev.push(['i-cal', '', 'Tour booked: ' + fDay(E.at(t.date, t.start), 'en-US'), whoComes(b) + (b.status !== 'booked' ? ' · ' + b.status : ''), b.at, tl]); if (b.came !== null) ev.push(['i-cal', b.came ? '' : 'x', b.came ? 'Tour attended' : 'Didn’t come to the tour', fDay(E.at(t.date, t.start), 'en-US') + (b.by ? ' · checked in by ' + esc(b.by) : ''), E.at(t.date, '11:30'), tl]); });
  E.appsOf(S, f.id).forEach(function (a) { ev.push(['i-app', '', 'Application ' + esc(a.id), esc(cname(a)) + ' · ' + gname(a.child.grade, 'en') + (a.inWindow ? '' : ' · after the window'), a.at]);
    var d = S.draws[a.child.grade]; if (d && a.drawn) ev.push(['i-dice', 'x', 'Lottery: ' + gname(a.child.grade, 'en') + ', group ' + a.group, 'Drawn ' + a.drawn + (d.lottery ? '' : ' · no drawing needed'), d.at]);
    if (a.offer) ev.push(['i-dice', '', 'Seat offered', 'Accept by ' + fDT(a.offer.by, 'en-US'), a.offer.sent]);
    if (a.decided) ev.push(['i-check', a.status === 'declined' || a.status === 'expired' ? 'x' : '', { accepted: 'Offer accepted', registered: 'Offer accepted', declined: 'Offer declined', expired: 'Offer ran out' }[a.status] || 'Answered', '', a.decided]);
    if (a.packet) Object.keys(a.packet.docs).forEach(function (k) { var x = a.packet.docs[k]; if (k === 'iep' && !E.can(ROLE, 'iep')) return; if (x.checked) ev.push(['i-doc', x.st === 'again' ? 'x' : '', E.docName(k) + (x.st === 'again' ? ': asked for another' : ': received'), 'Checked by ' + esc(x.by), x.checked]); });
    if (a.registered) ev.push(['i-check', '', 'Registered', 'All documents and forms done', a.registered]); });
  ev.sort(function (a, b) { return a[4] < b[4] ? 1 : -1; });   // newest first (Erik, 8 Dec 2026)
  return '<ol class="otl">' + ev.map(function (e) { return '<li><span class="d ' + e[1] + '">' + I(e[0]) + '</span><span><b>' + (e[5] ? '<a href="' + e[5] + '">' + e[2] + '</a>' : e[2]) + '</b><span>' + e[3] + '</span></span><time>' + fShort(e[4], 'en-US') + '</time></li>'; }).join('') + '</ol>';
}

// ----- tours -----
O.tours = function (q) {
  if (!E.can(ROLE, 'tours')) return noRole();
  var sel = (q && q.t) || UI.tourSel; var past = S.tours.filter(function (t) { return t.date <= E.day(S.now); }), up = S.tours.filter(function (t) { return t.date > E.day(S.now); });
  if (!sel) sel = (past.length ? past[past.length - 1] : up[0] || {}).id; UI.tourSel = sel; var st = E.tour(S, sel);
  var dates = '<table class="t"><thead><tr><th>Date</th><th class="hide-s">Time</th><th class="n">Families</th><th class="n">Places</th><th></th></tr></thead><tbody>' + up.concat(past.slice(-2).reverse()).map(function (t) { var b = E.booked(S, t.id), full = b >= t.cap, gone = t.date <= E.day(S.now);
    return '<tr' + (t.id === sel ? ' style="background:#f6f3ea"' : '') + '><td><a href="#/o/tours?t=' + t.id + '"><b>' + fDay(E.at(t.date, t.start), 'en-US') + '</b></a>' + (t.lang ? ' <span class="pill p-tour">Spanish</span>' : '') + '<span class="sub" style="display:block;font-size:12.5px;color:var(--o-ink-2)">' + (gone ? 'Done' : full ? 'Full · closed to booking' : 'Open') + '</span></td><td class="hide-s">' + esc(t.time) + '</td><td class="n cap">' + b + '</td><td class="n">' + (gone ? t.cap : '<input type="number" min="' + b + '" max="60" value="' + t.cap + '" data-act="cap" data-id="' + t.id + '" aria-label="Places for ' + fDay(E.at(t.date, t.start), 'en-US') + '">') + '</td><td class="n">' + (gone ? '<span class="pill p-done">Done</span>' : full ? '<span class="pill p-bad">Full</span>' : '<span class="pill p-reg">Open</span>') + '</td></tr>'; }).join('') + '</tbody></table>' +
    '<div class="btnrow"><button class="btn mini" type="button" data-act="tour-add">' + I('i-plus', 's') + 'Add a tour date</button></div>';
  var ppl = st ? S.bookings.filter(function (b) { return b.tour === st.id && b.status === 'booked'; }) : [];
  var came = ppl.filter(function (b) { return b.came; }).length;
  var chk = !st ? empty('i-cal', 'No tour picked', '') : ppl.length ? '<ul class="rows">' + ppl.map(function (b) { var f = E.fam(S, b.fam); return '<li class="row"><input class="ochk" type="checkbox" id="ck' + b.id + '" data-act="checkin" data-id="' + b.id + '"' + (b.came ? ' checked' : '') + (st.date > E.day(S.now) ? ' disabled' : '') + '><label for="ck' + b.id + '" class="w" style="cursor:pointer"><b>' + esc(pname(f)) + '</b><span class="sub">' + whoComes(b) + (b.grade ? ' · ' + gs(b.grade) : '') + (f.lang === 'es' ? ' · Spanish' : '') + '</span></label>' + (b.came ? '<span class="pill p-reg">Came</span>' : b.came === false ? '<span class="pill p-dec">Didn’t come</span>' : '') + '</li>'; }).join('') + '</ul>' + lock('i-info', 'Families who came get the “Thanks for visiting” email the next morning. No-shows get a “Sorry we missed you” email.' + (st.date > E.day(S.now) ? ' Check-in opens on the day.' : '')) : empty('i-cal', 'Nobody booked', '');
  return offShell('tours', 'Tours', when() + '<div class="ocols"><div>' + sec('Tour dates and places', 'i-cal', null, dates) + '</div><div>' + sec('Check-in · ' + (st ? fDay(E.at(st.date, st.start), 'en-US') + ', ' + esc(st.time.split(' –')[0]) : ''), 'i-check', st ? came + ' of ' + ppl.length : null, chk) + '</div></div>', { acts: '<button class="btn main mini" type="button" data-act="tour-add" aria-label="Add a tour date">' + I('i-plus', 's') + '<span class="hide-s">Add date</span></button>' });
};

// ----- window and lottery -----
function lotSeg(which) { return '<div class="seg" role="group" aria-label="Window and lottery">' + [['window', 'Window'], ['lottery', 'Drawing'], ['offers', 'Seat offers']].map(function (s) { return '<a href="#/o/' + s[0] + '"' + (which === s[0] ? ' aria-current="page"' : '') + '>' + s[1] + '</a>'; }).join('') + '</div>'; }
function applied(g) { return S.apps.filter(function (a) { return a.child.grade === g && a.inWindow && a.status !== 'withdrawn'; }).length; }
O.window = function () {
  if (!E.can(ROLE, 'families')) return noRole(); var ed = E.can(ROLE, 'window'), ws = E.windowState(S);
  var win = '<dl class="proof" style="background:transparent"><dt>Applications open</dt><dd>' + fDTy(S.cfg.open, 'en-US') + '</dd><dt>Applications close</dt><dd>' + fDTy(S.cfg.close, 'en-US') + '</dd><dt>Public lottery</dt><dd>' + fDTy(S.cfg.lottery, 'en-US') + ' · multipurpose room</dd><dt>Offers sent</dt><dd>' + fDay(S.cfg.offers, 'en-US') + ' · by email</dd><dt>Time to accept</dt><dd>' + S.cfg.acceptDays + ' days, until 5:00 pm</dd></dl>' +
    '<div class="btnrow">' + (ed && ws === 'before' ? '<button class="btn mini" type="button" data-act="win-edit">' + I('i-edit', 's') + 'Change dates</button>' : '') + '<span style="font-size:12.5px;color:var(--o-ink-2);align-self:center">' + (ws === 'before' ? 'Locked once the window opens. Changes after that go in the audit log.' : 'Locked: the window ' + (ws === 'open' ? 'is open.' : 'has closed.')) + draft('Draft: dates to confirm') + '</span></div>';
  var seats = '<table class="t"><thead><tr><th>Grade</th><th class="n">Seats open</th><th class="n">Applied</th><th>In the window</th></tr></thead><tbody>' + E.GRADES.map(function (g) { var s = S.cfg.seats[g], n = applied(g), lot = n > s;
    return '<tr><td><b>' + gs(g) + '</b></td><td class="n">' + (ed && !S.draws[g] ? '<input type="number" min="0" max="99" value="' + s + '" data-act="seats" data-g="' + g + '" aria-label="Seats open in ' + gs(g) + '">' : s) + '</td><td class="n">' + n + '</td><td>' + (s === 0 ? '<span class="pill p-wl">Waitlist only</span>' : lot ? '<span class="pill p-off">Lottery</span>' : '<span class="pill p-reg">Room for all</span>') + '</td></tr>'; }).join('') + '</tbody></table>' + lock('i-info', 'Seats open = seats left after returning students. Returning students don’t enter the lottery.' + draft('Draft: seat numbers to confirm'));
  var p = S.cfg.priorities, pr = '<ol class="prio">' + p.map(function (x, i) { var lk = !(ed && ws === 'before'); return '<li><span class="num">' + (i + 1) + '</span><span class="w"><b>' + esc(x.en) + '</b><small>' + esc(x.how) + '</small></span>' + (lk ? '' : '<button class="ib" type="button" data-act="prio" data-i="' + i + '" data-d="-1" aria-label="Move ' + esc(x.en) + ' up"' + (i === 0 ? ' disabled' : '') + '>' + I('i-up2') + '</button><button class="ib" type="button" data-act="prio" data-i="' + i + '" data-d="1" aria-label="Move ' + esc(x.en) + ' down"' + (i === p.length - 1 ? ' disabled' : '') + '>' + I('i-down') + '</button>') + '</li>'; }).join('') + '<li class="last"><span class="num">' + (p.length + 1) + '</span><span class="w"><b>Everyone else</b><small>All other applications in the window</small></span></li></ol>' + lock('i-info', 'Drawn group by group: all of group 1 in random order, then group 2, and so on. Applications after the window go to the end, by the time they came in.' + draft('Draft: from the school’s published enrollment policy, to confirm for 2027–28'));
  return offShell('window', 'Window and lottery', lotSeg('window') + '<div class="ocols"><div>' + sec('Application window ' + esc(S.cfg.label), 'i-cal', null, win) + sec('Priority order', 'i-list', null, pr) + '</div><div>' + sec('Seats per grade', 'i-users', null, seats) + '</div></div>');
};
function drawStatus(g) { var d = S.draws[g], n = applied(g), s = S.cfg.seats[g]; if (d) return d.lottery ? (d.signed ? '<span class="pill p-done">Drawn · signed off</span>' : '<span class="pill p-off">Drawn · waiting for sign-off</span>') : '<span class="pill p-reg">No lottery: room for all</span>'; return n > s ? '<span class="pill p-int">Not run yet</span>' : '<span class="pill p-int">Not run · room for all</span>'; }
O.lottery = function (q) {
  if (!E.can(ROLE, 'families')) return noRole();
  var g = (q && q.g) || UI.drawG || 'K'; UI.drawG = g; var d = S.draws[g], ws = E.windowState(S), early = S.now < S.cfg.lottery;
  var grades = '<table class="t"><thead><tr><th>Grade</th><th class="n">Apps</th><th class="n">Seats</th><th>Drawing</th></tr></thead><tbody>' + E.GRADES.map(function (x) { return '<tr' + (x === g ? ' style="background:#f6f3ea"' : '') + '><td><a href="#/o/lottery?g=' + x + '"><b>' + gs(x) + '</b></a></td><td class="n">' + applied(x) + '</td><td class="n">' + S.cfg.seats[x] + '</td><td>' + drawStatus(x) + '</td></tr>'; }).join('') + '</tbody></table>';
  var left;
  if (!d) {
    var need = E.GRADES.filter(function (x) { return applied(x) > S.cfg.seats[x]; }).length;
    var canRun = E.can(ROLE, 'draw') && ws === 'closed' && !early;
    left = sec(gname(g, 'en') + ' drawing · ' + fDTy(S.cfg.lottery, 'en-US'), 'i-dice', null, empty('i-dice', 'The ' + gname(g, 'en') + ' drawing hasn’t been run yet', ws !== 'closed' ? 'It opens at ' + fTime(S.cfg.lottery, 'en-US') + ' on ' + fDay(S.cfg.lottery, 'en-US') + ', in public, in the multipurpose room. The list freezes when the window closes, ' + fDTy(S.cfg.close, 'en-US') + '.' : early ? 'It opens at ' + fTime(S.cfg.lottery, 'en-US') + ' on ' + fDay(S.cfg.lottery, 'en-US') + ', in public. ' + need + ' grades need a drawing.' : applied(g) + ' applications for ' + S.cfg.seats[g] + ' seats. ' + (applied(g) > S.cfg.seats[g] ? 'Run it in the room, with the seed on the screen.' : 'There’s room for everyone, so no drawing is needed: running it records that.'),
      '<button class="btn main" type="button" data-act="draw" data-g="' + g + '"' + (canRun ? '' : ' disabled') + '>' + (applied(g) > S.cfg.seats[g] ? 'Run the drawing' : 'Record: room for all') + (canRun ? '' : ws !== 'closed' || early ? ' · opens ' + fDay(S.cfg.lottery, 'en-US') + ', ' + fTime(S.cfg.lottery, 'en-US') : ' · enrollment or director') + '</button>') + (S.frozen ? lock('i-lock', 'The list was frozen at ' + fDTy(S.frozen.at, 'en-US') + ' · ' + S.frozen.n + ' applications · fingerprint <span class="seed">' + S.frozen.fp.slice(0, 4) + '…' + S.frozen.fp.slice(-4) + '</span>. Applications after that go to the end of the waitlist.') : lock('i-lock', 'The list freezes at ' + fDTy(S.cfg.close, 'en-US') + '. Applications after that go to the end of the waitlist.')));
  } else {
    var proof = '<dl class="proof"><dt>Run by</dt><dd>' + esc(d.by) + ' (' + esc(E.ROLES[d.role] || '') + ') · in public</dd><dt>When</dt><dd>' + fDTy(d.at, 'en-US') + '</dd>' + (d.lottery ? '<dt>Seed</dt><dd><span class="seed">' + esc(d.seed) + '</span></dd>' : '') + '<dt>List</dt><dd>' + d.n + ' applications · fingerprint <span class="seed">' + d.fp.slice(0, 4) + '…' + d.fp.slice(-4) + '</span></dd><dt>Signed off</dt><dd>' + (d.signed ? esc(d.signed.by) + ' (Director) · ' + fTime(d.signed.at, 'en-US') : d.lottery ? 'Not yet' : 'Not needed') + '</dd></dl>' +
      (d.lottery ? lock('i-info', 'The seed is shown on the screen in the room. Anyone with the seed and the list gets the same order again.') + '<div class="btnrow"><button class="btn mini" type="button" data-act="recheck" data-g="' + g + '">' + I('i-check', 's') + 'Check the order again</button><a class="btn mini" href="#/o/report?g=' + g + '">' + I('i-doc', 's') + 'Board report</a><a class="btn mini" href="#/o/report?g=all">All grades</a>' + (!d.signed && E.can(ROLE, 'signoff') ? '<button class="btn main mini" type="button" data-act="signoff" data-g="' + g + '">Sign off this drawing</button>' : '') + '</div>' + (!d.signed && !E.can(ROLE, 'signoff') ? lock('i-lock', 'Offers for this grade wait for the director’s sign-off.') : '') : '');
    left = sec(gname(g, 'en') + ' drawing', 'i-dice', null, proof);
  }
  var right = sec('Grades', 'i-users', null, grades);
  if (d) { var res = '<table class="t"><thead><tr><th>Drawn</th><th>Application</th><th>Group</th><th>Result</th></tr></thead><tbody>' + d.order.map(function (x, i) { var a = E.app(S, x); var rs = a.status === 'waitlist' ? '<span class="pill p-wl">Waitlist #' + a.wl + '</span>' : a.status === 'toOffer' ? '<span class="pill p-int">Seat · offer not sent</span>' : a.status === 'offered' ? '<span class="pill p-off">Offered</span>' : a.status === 'accepted' || a.status === 'registered' ? '<span class="pill p-reg">Accepted</span>' : '<span class="pill p-dec">' + ({ declined: 'Declined', expired: 'Ran out', withdrawn: 'Withdrawn' }[a.status] || a.status) + '</span>';
      return '<tr><td class="cap">' + (i + 1) + '</td><td><a href="' + famHref(a.fam) + '"><b>' + esc(cname(a)) + '</b></a><span style="display:block;font-size:12.5px;color:var(--o-ink-2)">' + esc(a.id) + '</span></td><td>' + a.group + ' · ' + esc(a.group <= S.cfg.priorities.length ? S.cfg.priorities[a.group - 1].en.split(' ')[0] === 'Brother' ? 'Sibling' : S.cfg.priorities[a.group - 1].k === 'staff' ? 'Staff' : 'District' : 'Everyone') + '</td><td>' + rs + '</td></tr>'; }).join('') + '</tbody></table><div class="btnrow"><button class="btn mini" type="button" data-act="public-list" data-g="' + g + '">' + I('i-out', 's') + 'Public list (numbers only)</button></div>';
    right = sec(gname(g, 'en') + ' results', 'i-list', S.cfg.seats[g] + ' seats', res) + right; }
  return offShell('window', 'Window and lottery', lotSeg('lottery') + '<div class="ocols"><div>' + left + '</div><div>' + right + '</div></div>');
};
O.offers = function () {
  if (!E.can(ROLE, 'families')) return noRole();
  var all = S.apps.filter(function (a) { return a.offer || a.status === 'toOffer'; });
  var wait = all.filter(function (a) { return a.status === 'offered'; }).sort(function (a, b) { return a.offer.by < b.offer.by ? -1 : 1; });
  var acc = all.filter(function (a) { return a.status === 'accepted' || a.status === 'registered'; }), dec = all.filter(function (a) { return a.status === 'declined' || a.status === 'expired'; }), toSend = S.apps.filter(function (a) { return a.status === 'toOffer' && (S.draws[a.child.grade].signed || !S.draws[a.child.grade].lottery); }).length, unsigned = S.apps.filter(function (a) { return a.status === 'toOffer'; }).length - toSend;
  var list = wait.concat(dec.slice().sort(function (a, b) { return a.decided < b.decided ? 1 : -1; }).slice(0, 6)).concat(acc.slice().sort(function (a, b) { return a.decided < b.decided ? 1 : -1; }).slice(0, 6));
  var rows = list.length ? '<ul class="rows">' + list.map(function (a) { var right = a.status === 'offered' ? '<span class="left-t' + (E.daysBetween(S.now, a.offer.by) <= 3 ? ' soon' : '') + '">' + fDay(a.offer.by, 'en-US') + ', 5 pm</span><span class="sub">' + leftTxt(a.offer.by) + ' left</span>' : a.status === 'declined' || a.status === 'expired' ? '<span class="pill p-dec">' + (a.status === 'declined' ? 'Declined' : 'Ran out') + '</span>' : '<span class="pill p-reg">Accepted</span>';
    return row(ini(cname(a)), esc(cname(a)) + ' · ' + gs(a.child.grade), a.status === 'offered' ? 'Sent ' + fShort(a.offer.sent, 'en-US') + (a.drawn && a.drawn > S.cfg.seats[a.child.grade] ? ' · from the waitlist' : '') : (a.status === 'declined' ? 'Declined ' : a.status === 'expired' ? 'Ran out ' : 'Accepted ') + fDT(a.decided, 'en-US'), right, famHref(a.fam)); }).join('') + '</ul>' : empty('i-clock', 'No offers yet', 'Offers go out after the lottery, once each drawing is signed off.');
  var send = E.can(ROLE, 'offers') && toSend ? '<div class="btnrow"><button class="btn main mini" type="button" data-act="send-offers">' + I('i-mail', 's') + 'Send ' + toSend + ' offer' + (toSend === 1 ? '' : 's') + ' and the waitlist emails</button></div>' : '';
  var today = S.audit.filter(function (x) { return x.kind === 'Offer' && E.day(x.at) === E.day(S.now); }).slice().reverse();
  return offShell('window', 'Window and lottery', lotSeg('offers') + '<div class="stats"><div class="stat"><b>' + (wait.length + acc.length + dec.length) + '</b><span>offers sent</span></div><div class="stat"><b>' + acc.length + '</b><span>accepted</span></div><div class="stat"><b>' + wait.length + '</b><span>waiting</span></div><div class="stat"><b>' + dec.length + '</b><span>declined or ran out</span></div></div>' +
    (unsigned ? lock('i-lock', unsigned + ' seat' + (unsigned === 1 ? '' : 's') + ' wait for the director to sign off a drawing.') : '') +
    '<div class="ocols"><div>' + sec('Seat offers', 'i-clock', null, send + rows) + '</div><div>' +
    sec('When a seat opens', 'i-dice', null, '<label class="toggle" style="border-top:0"><input type="checkbox" data-act="toggle" data-k="autoOffer"' + (S.cfg.autoOffer ? ' checked' : '') + (E.can(ROLE, 'offers') ? '' : ' disabled') + '><span class="w"><b>Offer it to the next family automatically</b><small>When a family declines or the time runs out, the next on that grade’s waitlist gets the offer email, with ' + S.cfg.acceptDays + ' days.</small></span></label><label class="toggle"><input type="checkbox" data-act="toggle" data-k="remind"' + (S.cfg.remind ? ' checked' : '') + (E.can(ROLE, 'offers') ? '' : ' disabled') + '><span class="w"><b>Remind families 2 days before the deadline</b><small>By email, in their language</small></span></label>') +
    sec('Today', 'i-list', null, today.length ? '<ol class="otl">' + today.map(function (x) { return '<li><span class="d">' + I('i-dice') + '</span><span><b>' + esc(x.text) + '</b><span>' + esc(x.who) + '</span></span><time>' + fTime(x.at, 'en-US') + '</time></li>'; }).join('') + '</ol>' : empty('i-list', 'Nothing yet today', '')) + '</div></div>');
};

// ----- results: counts only -----
function range() { var r = UI.range; if (r === 'window') return [S.cfg.open, S.cfg.close]; if (r === '30') return [E.addDays(S.now, -30), S.now]; if (r === 'custom' && UI.from && UI.to) return [UI.from + 'T00:00', UI.to + 'T23:59']; return ['2026-10-05T00:00', S.now]; }
function cell(n) { var s = E.shown(n); return s === 'under 5' ? '<span class="u">under 5</span>' : s; }
O.results = function () {
  if (!E.can(ROLE, 'results')) return noRole('Results are open to the office, the director and marketing.');
  var rg = range(), R = E.results(S, rg[0], rg[1]), SH = ['Sign-ups', 'Booked', 'Toured', 'Applied', 'Accepted', 'Registered'], mkt = ROLE === 'marketing';
  var chips = '<div class="chips" role="group" aria-label="Dates">' + [['window', 'This window · ' + fShort(S.cfg.open, 'en-US') + '–' + fShort(S.cfg.close, 'en-US')], ['30', 'Last 30 days'], ['season', 'This season · Oct 5–' + fShort(S.now, 'en-US')], ['custom', 'Custom…']].map(function (x) { return '<button class="chip" type="button" data-act="range" data-v="' + x[0] + '" aria-pressed="' + (UI.range === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
    (UI.range === 'custom' ? '<form class="filt" data-act="range-custom"><label class="fl" for="rf">From</label><input type="date" id="rf" value="' + esc(UI.from || '2026-10-05') + '"><label class="fl" for="rt">To</label><input type="date" id="rt" value="' + esc(UI.to || E.day(S.now)) + '"><button class="btn mini" type="submit">Show</button></form>' : '');
  var any = R.total[0] || R.total[1] || R.total[3];
  if (!any) return offShell('results', 'Results', chips + when() + '<div class="ocols"><div>' + sec('By source and campaign', 'i-ad', null, empty('i-ad', 'No sign-ups from ads yet', 'Counts show here once families arrive through a tagged ad link or a Facebook lead form.' + (mkt ? '' : ' Make a link on the right and give it to Bloomwell.'))) + '</div><div>' + (mkt ? '' : adLinks()) + '</div></div>');
  var funnel = '<div class="stats fun">' + E.STEPS.map(function (st, i) { return '<div class="stat"><b>' + cell(R.total[i]) + '</b><span>' + st + '</span><small>' + (i && E.rate(R.total[i - 1], R.total[i]) ? E.rate(R.total[i - 1], R.total[i]) + ' of the step before' : '&nbsp;') + '</small></div>'; }).join('') + '</div>';
  var th = '<thead><tr><th>%s</th>' + SH.map(function (x, i) { return '<th class="n" title="' + E.STEPS[i] + '">' + x + '</th>'; }).join('') + '</tr></thead>';
  var src = '<div class="tscroll" tabindex="0" role="region" aria-label="By source and campaign"><table class="t rt">' + th.replace('%s', 'Source · campaign') + '<tbody>' + R.rows.map(function (r) { return '<tr><th scope="row"><b>' + esc(r.name) + '</b>' + (r.campaign ? '<span class="sub2">' + esc(r.campaign) + '</span>' : r.kind === 'friend' || r.kind === 'event' ? '<span class="sub2">they said</span>' : r.kind === 'website' ? '<span class="sub2">no tag</span>' : '') + '</th>' + r.n.map(function (n, i) { return '<td class="n">' + cell(n) + (i && E.rate(r.n[i - 1], n) ? '<span class="sub2">' + E.rate(r.n[i - 1], n) + '</span>' : '') + '</td>'; }).join('') + '</tr>'; }).join('') + '<tr class="tot"><th scope="row">All sources</th>' + R.total.map(function (n, i) { return '<td class="n">' + cell(n) + (i ? '<span class="sub2">' + E.rate(R.total[i - 1], n) + '</span>' : '') + '</td>'; }).join('') + '</tr></tbody></table></div>';
  var mx = Math.max.apply(null, R.weeks.map(function (w) { return w.n[0]; }).concat([1]));
  var wk = '<div class="tscroll" tabindex="0" role="region" aria-label="By week"><table class="t rt">' + th.replace('%s', 'Week of') + '<tbody>' + R.weeks.map(function (w) { return '<tr><th scope="row">' + fShort(w.week + 'T12:00', 'en-US') + '</th>' + w.n.map(function (n, i) { return '<td class="n">' + (i === 0 ? '<span class="wbar"><i style="width:' + Math.round(n / mx * 100) + '%"></i></span>' : '') + cell(n) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  var note = lock('i-lock', 'Counts only. A count under 5 shows as “under 5”, so no number can point to one family. Each rate compares a step with the one before; rates show only when both counts are 5 or more. A family can apply without a tour, so a step can pass 100%.');
  var exp = '<button class="btn mini" type="button" data-act="results-csv">' + I('i-out', 's') + '<span class="hide-s">Export counts (CSV)</span><span class="sr">Export</span></button>';
  return offShell('results', 'Results', chips + '<p class="when"><span>' + fDate(rg[0], 'en-US') + ' – ' + fDate(rg[1] > S.now ? S.now : rg[1], 'en-US') + '</span><span class="sample">Sample data</span></p>' + funnel + (mkt ? '' : gradeBoard()) + sec('By source and campaign', 'i-ad', null, src + note, { more: exp }) + sec('By week', 'i-chart', null, wk) +
    '<div class="ocols"><div>' + (mkt ? sec('What you can see', 'i-eye', null, '<div class="onote" style="border-top:0">This screen only: counts by week, source and campaign. No names, contact details, children, applications or documents.<small>Marketing (Bloomwell) role · set by the director</small></div>') : adLinks()) + '</div><div></div></div>');
};
// every family once, by the grade they want and where they stand today; each number opens that list
function gradeBoard() {
  if (!E.can(ROLE, 'families')) return '';
  var B = E.byGrade(S), cols = B.stages.filter(function (k, i) { return B.total.n[i] > 0 || k === 'int' || k === 'tour' || k === 'app'; });
  function num(g, k, n) { return n ? '<button type="button" class="lnk gsn" data-act="gs" data-g="' + g + '" data-v="' + k + '" aria-label="' + n + ' ' + (g === 'all' ? 'in all grades' : g ? gs(g) : 'grade not chosen') + ', ' + STG[k][0] + '">' + n + '</button>' : '<span class="zero">·</span>'; }
  var body = B.rows.map(function (r) { return '<tr><th scope="row">' + (r.grade ? gs(r.grade) : 'Not sure yet') + '</th>' + cols.map(function (k) { return '<td class="n">' + num(r.grade, k, r.n[B.stages.indexOf(k)]) + '</td>'; }).join('') + '<td class="n"><b>' + r.all + '</b></td></tr>'; }).join('') +
    '<tr class="tot"><th scope="row">All grades</th>' + cols.map(function (k) { return '<td class="n">' + num('all', k, B.total.n[B.stages.indexOf(k)]) + '</td>'; }).join('') + '<td class="n"><b>' + B.total.all + '</b></td></tr>';
  return sec('By grade and stage', 'i-users', null, '<div class="tscroll" tabindex="0" role="region" aria-label="By grade and stage"><table class="t rt gst"><thead><tr><th>Grade for ' + esc(S.cfg.label) + '</th>' + cols.map(function (k) { return '<th class="n">' + STG[k][0] + '</th>'; }).join('') + '<th class="n">Families</th></tr></thead><tbody>' + body + '</tbody></table></div>' +
    lock('i-info', 'Where every family stands today, counted once each. Tap a number to open that list. Marketing does not see this table.'), { id: 'bygrade', more: '<button class="btn mini" type="button" data-act="grade-csv">' + I('i-out', 's') + '<span class="hide-s">Export (CSV)</span><span class="sr">Export by grade</span></button>' });
}
function adLinks() { var c = UI.al || { c: 'Spring tours', w: 'Facebook', p: 'tour' };
  var base = location.href.split('#')[0] + '#/f/';
  return sec('Ad links', 'i-link', null, '<form style="padding:4px 12px 12px" data-act="adlink"><div class="fld" style="margin-top:8px"><label for="alc" style="font-size:14px">Campaign name</label><input type="text" id="alc" value="' + esc(c.c) + '" data-act="adl" style="min-height:40px;font-size:15px"></div><div class="two"><div class="fld" style="margin-top:8px"><label for="als" style="font-size:14px">Where it runs</label><select id="als" data-act="adl" style="min-height:40px;font-size:15px">' + ['Facebook', 'Instagram', 'Google'].map(function (x) { return '<option' + (c.w === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div><div class="fld" style="margin-top:8px"><label for="alp" style="font-size:14px">Opens</label><select id="alp" data-act="adl" style="min-height:40px;font-size:15px"><option value="tour">Tour booking</option><option value="interest"' + (c.p === 'interest' ? ' selected' : '') + '>Interest list</option></select></div></div>' +
    '<p class="alink"><span class="seed" id="aln">' + esc(E.adLink(base, c.w, c.c, c.p)) + '</span></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn main mini" type="button" data-act="copy-link">' + I('i-link', 's') + 'Copy link</button><span style="font-size:12.5px;color:var(--o-ink-2);align-self:center">Give this to Bloomwell.' + draft('Draft: the address is a placeholder') + '</span></div></form>' + lock('i-info', 'No ad trackers on the application or registration pages. The tag only records the source on the family’s record.')); }

// ----- emails -----

// ----- hand-off -----
O.handoff = function () {
  if (!E.can(ROLE, 'handoff')) return noRole();
  var ready = E.exportRows(S), reg = S.apps.filter(function (a) { return a.status === 'accepted'; }).slice(0, 6), done = S.apps.filter(function (a) { return a.exported; }).slice(-4);
  var rows = '<ul class="rows">' + ready.map(function (a) { return '<li class="row"><input class="ochk" type="checkbox" checked id="h' + a.id + '" data-hid="' + a.id + '"><label class="w" for="h' + a.id + '" style="cursor:pointer"><b>' + esc(cname(a)) + ' · ' + gs(a.child.grade) + '</b><span class="sub">Ready</span></label><span class="pill p-reg">Ready</span></li>'; }).join('') +
    reg.map(function (a) { var p = E.packetDone(a); return '<li class="row"><span class="ochk" aria-hidden="true"></span><span class="w"><b>' + esc(cname(a)) + ' · ' + gs(a.child.grade) + '</b><span class="sub">Registering · ' + p[0] + ' of ' + p[1] + ' done</span></span><span class="pill p-int">Not ready</span></li>'; }).join('') +
    done.map(function (a) { return '<li class="row"><span class="ochk" aria-hidden="true"></span><span class="w"><b>' + esc(cname(a)) + ' · ' + gs(a.child.grade) + '</b><span class="sub">Exported ' + fShort(a.exported, 'en-US') + '</span></span><span class="pill p-done">Exported</span></li>'; }).join('') + '</ul>';
  if (!ready.length && !reg.length && !done.length) rows = empty('i-users', 'No one registered yet', 'Students show here once their family accepts a seat and finishes the packet.');
  var last = S.exports[S.exports.length - 1];
  return offShell('handoff', 'Hand-off', '<div class="ocols"><div>' + sec('Registered students', 'i-users', ready.length + ' ready', rows + (ready.length ? '<div class="btnrow"><button class="btn main mini" type="button" data-act="export">' + I('i-out', 's') + 'Export ' + ready.length + ' for the student system (CSV)</button></div>' : '')) + '</div><div>' +
    sec('What goes in the file', 'i-doc', null, '<ul class="rows">' + row('', 'Student', 'Name, birth date, grade, language at home', '') + row('', 'Parents', 'Names, email, phone, address', '') + row('', 'Enrollment', 'Start year, sibling link, application number', '') + '</ul>' + lock('i-lock', 'Documents stay here. They don’t go in the file. Attendance, grades and state reporting stay in the student system.')) +
    sec('Last export', 'i-list', null, last ? '<div class="onote" style="border-top:0">' + last.n + ' student' + (last.n === 1 ? '' : 's') + ' · ' + fDT(last.at, 'en-US') + ' · by ' + esc(last.by) + '<small>Marked as exported; a student can be sent again if their details change.</small></div>' : empty('i-list', 'Nothing exported yet', '')) + '</div></div>');
};

// ----- people and roles -----

// ----- audit log -----
O.audit = function () {
  if (!E.can(ROLE, 'audit')) return noRole();
  var kinds = ['All', 'Lottery', 'Offer', 'Window', 'Document', 'Application', 'Registration', 'Hand-off'], k = UI.audit;
  var L = S.audit.filter(function (e) { return k === 'All' || e.kind === k; }).slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  return offShell('audit', 'Audit log', '<div class="chips" role="group" aria-label="Show">' + kinds.map(function (c) { return '<button class="chip" type="button" data-act="audit-k" data-v="' + c + '" aria-pressed="' + (k === c) + '">' + c + '</button>'; }).join('') + '</div>' +
    sec('Everything, newest first', 'i-list', L.length, L.length ? '<ul class="rows audit">' + L.slice(0, 80).map(function (e) { return '<li class="row"><time>' + fShort(e.at, 'en-US') + ' · ' + fTime(e.at, 'en-US') + '</time><span class="w"><span class="kind">' + esc(e.kind) + '</span><br><b>' + esc(e.text) + '</b><span class="sub">' + esc(e.who) + '</span></span></li>'; }).join('') + '</ul>' + (L.length > 80 ? '<p class="when"><span>Showing the newest 80 of ' + L.length + '. The export has them all.</span></p>' : '') : empty('i-list', 'Nothing here yet', '')) + lock('i-lock', 'Entries can’t be changed or deleted, even by the director. Times are Pacific.'), { acts: '<button class="btn mini" type="button" data-act="audit-csv">' + I('i-out', 's') + '<span class="hide-s">Export for the Board</span><span class="sr">Export</span></button>' });
};
// Erik, 8 Dec 2026: "281 emails went to other families" had nowhere to be seen. Every email the app sent, newest first.
O.sent = function () {
  if (!E.can(ROLE, 'families')) return noRole();
  var L = S.emails.slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; }), wk = E.addDays(S.now, -7), week = L.filter(function (e) { return e.at >= wk; }).length;
  return offShell('sent', 'Emails sent', sec('Everything sent, newest first', 'i-mail', L.length, L.length ? '<ul class="rows audit">' + L.slice(0, 80).map(function (e) { var f = E.fam(S, e.fam), n = f ? f.parent.first + ' ' + f.parent.last : 'A family';
    return '<li class="row"><time>' + fShort(e.at, 'en-US') + ' · ' + fTime(e.at, 'en-US') + '</time><span class="w"><b>' + esc(E.TPL[e.tpl].name) + '</b>' + (e.lang === 'es' ? ' <span class="kind">Spanish</span>' : '') + '<span class="sub">to ' + (f ? '<a href="#/o/family/' + f.id + '">' + esc(n) + '</a>' : esc(n)) + '</span></span></li>'; }).join('') + '</ul>' +
    (L.length > 80 ? '<p class="when"><span>Showing the newest 80 of ' + L.length + '. Each family’s page has all of theirs.</span></p>' : '') : empty('i-mail', 'Nothing sent yet', '')) +
    lock('i-info', week + ' in the last 7 days. In this sample they are shown on screen, not sent.'));
};
O.returning = function () {
  if (!E.can(ROLE, 'families')) return noRole();
  var R = E.returning(S), t = R.total, f = UI.back || 'wait';
  var stats = '<div class="stats st4"><div class="stat"><b>' + t.all + '</b><span>Students here now</span><small>TK to 7th grade</small></div><div class="stat"><b>' + t.yes + '</b><span>Coming back</span><small>' + (t.all ? Math.round(t.yes / t.all * 100) + '% of students' : '&nbsp;') + '</small></div><div class="stat"><b>' + t.no + '</b><span>Not coming back</span><small>seats that open</small></div><div class="stat"><b>' + t.wait + '</b><span>No answer yet</span><small>' + (S.backAsked ? 'asked ' + fShort(S.backAsked, 'en-US') : '&nbsp;') + '</small></div></div>';
  var tbl = '<div class="tscroll" tabindex="0" role="region" aria-label="Returning students by grade"><table class="t rt"><thead><tr><th>Grade for ' + esc(S.cfg.label) + '</th><th class="n">Students</th><th class="n">Coming back</th><th class="n">Not coming back</th><th class="n">No answer yet</th></tr></thead><tbody>' +
    R.rows.map(function (r) { return '<tr><th scope="row">' + gs(r.grade) + '</th><td class="n">' + r.all + '</td><td class="n">' + r.yes + '</td><td class="n">' + (r.no || '<span class="zero">·</span>') + '</td><td class="n">' + (r.wait || '<span class="zero">·</span>') + '</td></tr>'; }).join('') +
    '<tr class="tot"><th scope="row">All grades</th><td class="n">' + t.all + '</td><td class="n">' + t.yes + '</td><td class="n">' + t.no + '</td><td class="n">' + t.wait + '</td></tr></tbody></table></div>';
  var L = S.current.filter(function (c) { return f === 'wait' ? !c.back : c.back === f; });
  var chips = '<div class="chips" role="group" aria-label="Show">' + [['wait', 'No answer yet', t.wait], ['yes', 'Coming back', t.yes], ['no', 'Not coming back', t.no]].map(function (c) { return '<button class="chip" type="button" data-act="backf" data-v="' + c[0] + '" aria-pressed="' + (f === c[0]) + '">' + c[1] + ' <i>' + c[2] + '</i></button>'; }).join('') + '</div>';
  var list = L.length ? '<ul class="rows">' + L.slice(0, 60).map(function (c) {
    var sub = gs(c.grade) + ' now · ' + gs(c.next) + ' next year · ' + esc(c.parent) + (c.back ? ' · answered ' + fShort(c.at, 'en-US') + (c.by !== 'family' ? ' (marked by ' + esc(c.by) + ')' : '') : c.reminded ? ' · reminded ' + fShort(c.reminded, 'en-US') : '');
    var acts = c.back ? '<button class="btn mini" type="button" data-act="o-back" data-id="' + c.id + '" data-v="' + (c.back === 'yes' ? 'no' : 'yes') + '">Change to ' + (c.back === 'yes' ? 'not coming back' : 'coming back') + '</button>' : '<button class="btn mini" type="button" data-act="o-back" data-id="' + c.id + '" data-v="yes">' + I('i-check', 's') + 'Coming back</button><a class="lnk sm" href="#/f/back?c=' + c.id + '">The family’s page</a>';
    return '<li class="row"><span class="av">' + ini(c.child) + '</span><span class="w"><b>' + esc(c.child) + '</b><span class="sub">' + sub + '</span></span><span class="r backacts">' + acts + '</span></li>'; }).join('') + '</ul>' + (L.length > 60 ? '<p class="when"><span>Showing 60 of ' + L.length + '.</span></p>' : '') : empty('i-check', f === 'wait' ? 'Everyone has answered' : 'No one here yet', '');
  var rem = t.wait ? '<button class="btn mini" type="button" data-act="back-remind">' + I('i-mail', 's') + 'Remind the ' + t.wait + ' who haven’t answered</button>' : '';
  return offShell('returning', 'Returning students', when() + stats + sec('By grade', 'i-users', null, tbl + lock('i-info', 'Students here now keep their place: they are not in the lottery and do not fill in the interest form. Each family gets one link and answers with one tap. A “not coming back” is a seat the school can offer.')) + sec('Students', 'i-check', L.length, chips + list, { more: rem }));
};
// a made-up sheet in the school's own column layout, with the mess a real one has: mixed yes/True, a repeat, a row with no email, one family already here
function leadsSample() {
  var known = S.families[0] ? S.families[0].parent : { first: 'Jordan', last: 'Ellis', email: 'jordan@example.com' };
  return ['Parent Name,LEAD DATE,SOURCE,NOTES,Email,Phone,Grade,Toured?',
    'Dana Whitfield,11/18/2026,Website Tour Form,,dana.whitfield@example.com,(562) 555-0111,TK - Transitional Kindergarten,YES',
    'Luis Carranza,11/19/2026,Meta Ads,"Asked about aftercare, call after 5",luis.carranza@example.com,(714) 555-0112,Kindergarten,',
    'Mina Okada,11/20/2026,Event RSVP Sheet,,mina.okada@example.com,(562) 555-0113,"Kindergarten, 1st Grade",True',
    'Peter Novak,11/21/2026,Meta Lead Ads,,peter.novak@example.com,(714) 555-0114,3rd Grade,False',
    'Renee Abbott,11/22/2026,Landing Page Tour Request,,renee.abbott@example.com,(562) 555-0115,6th Grade,yes',
    'Sam Idowu,11/24/2026,,Walked in,sam.idowu@example.com,(714) 555-0116,2nd Grade,?',
    'Luis Carranza,11/25/2026,Meta Ads,,luis.carranza@example.com,(714) 555-0112,Kindergarten,',
    'Tessa Marlow,11/30/2026,Website Tour Form,,,(562) 555-0117,5th Grade,',
    known.first + ' ' + known.last + ',12/01/2026,Website Tour Form,,' + known.email + ',,Kindergarten,',
    'Uma Castellanos,12/02/2026,Texting Lead,,uma.castellanos@example.com,(714) 555-0118,TK - Transitional Kindergarten,'].join('\n');
}
O.import = function () {
  if (!E.can(ROLE, 'families')) return noRole();
  var text = UI.leads == null ? leadsSample() : UI.leads, L = UI.leadsChecked ? E.readLeads(S, text) : null, res = '';
  if (L && L.err) res = alertBox('err', L.err === 'columns' ? 'This sheet needs a “Parent Name” and an “Email” column.' : 'Nothing to read yet.', L.err === 'columns' ? ' The first row must be the column names.' : ' Paste the rows, with the column names first.');
  else if (L) res = '<div class="stats st4"><div class="stat"><b>' + L.rows + '</b><span>rows read</span><small>' + L.cols.length + ' columns understood</small></div><div class="stat"><b>' + L.add.length + '</b><span>new families</span><small>ready to add</small></div><div class="stat"><b>' + (L.dup + L.twice) + '</b><span>already here</span><small>matched by email, skipped</small></div><div class="stat"><b>' + L.noEmail + '</b><span>no email</span><small>skipped: add one and try again</small></div></div>' +
    (L.add.length ? '<div class="tscroll" tabindex="0" role="region" aria-label="Families to add"><table class="t rt"><thead><tr><th>Parent</th><th>Grade</th><th>Source</th><th>Came in</th><th>Toured</th></tr></thead><tbody>' + L.add.slice(0, 12).map(function (d) { return '<tr><th scope="row">' + esc(d.first + ' ' + d.last) + '<span class="sub2">' + esc(d.email) + '</span></th><td>' + (d.grade ? gs(d.grade) : 'Not sure yet') + '</td><td>' + esc(E.SOURCES[d.kind]) + '</td><td>' + (d.joined ? fShort(d.joined + 'T12:00', 'en-US') : 'Today') + '</td><td>' + (d.toured ? 'Yes' : '<span class="zero">·</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>' + (L.add.length > 12 ? '<p class="when"><span>Showing 12 of ' + L.add.length + '.</span></p>' : '') +
      '<div class="btnrow"><button class="btn main mini" type="button" data-act="leads-add">' + I('i-check', 's') + 'Add ' + L.add.length + (L.add.length === 1 ? ' family' : ' families') + '</button></div>' : '') +
    lock('i-mail', 'Adding them sends no email. They join the list quietly, each with a note saying where they came from. “Yes”, “YES” and “True” all read as toured.' + (L.unknownSrc ? ' ' + L.unknownSrc + ' had a source the app doesn’t know: shown as “' + esc(E.SOURCES.unknown) + '”.' : ''));
  var form = '<form data-act="leads-check" style="padding:12px" novalidate>' + fld('lds', 'Rows from the sheet', '<textarea id="lds" rows="8" spellcheck="false" style="font-size:13px;white-space:pre;overflow:auto" aria-describedby="lds-h">' + esc(text) + '</textarea>', 'Copy the rows from the Leads tab with the column names on top, or choose a CSV file. The rows here are made up.') +
    '<div class="btnrow" style="padding:10px 0 0"><button class="btn main mini" type="submit">Check the sheet</button><label class="btn mini" for="ldf">' + I('i-doc', 's') + 'Choose a CSV file</label><input class="sr" type="file" id="ldf" accept=".csv,text/csv,text/plain" data-act="leads-file"></div></form>';
  return offShell('import', 'Bring in a leads sheet', when() + sec('1 · The sheet', 'i-doc', null, form) + (res ? sec('2 · What the app found', 'i-search', null, res, { id: 'leadsres' }) : ''), { parent: 'more', back: '#/o/more' });
};
O.more = function () { var M = [['results', 'Results', 'Counts by week, source and campaign', 'i-chart'], ['import', 'Bring in a leads sheet', 'Add families from the Google Sheet, without emailing them', 'i-out'], ['returning', 'Returning students', E.returning(S).total.wait + ' have not answered yet', 'i-check'], ['sent', 'Emails sent', S.emails.length + ' sent, newest first', 'i-mail'], ['emails', 'Email wording', Object.keys(E.TPL).length + ' templates, English and Spanish', 'i-mail'], ['handoff', 'Hand-off', E.exportRows(S).length + ' students ready to export', 'i-out'], ['roles', 'People and roles', 'Office, director, marketing', 'i-key'], ['audit', 'Audit log', 'Every action, kept for the Board', 'i-list']].filter(function (m) { return E.can(ROLE, { results: 'results', import: 'families', returning: 'families', sent: 'families', emails: 'emails', handoff: 'handoff', roles: 'audit', audit: 'audit' }[m[0]]); });
  return offShell('more', 'More', '<section class="sec more"><ul class="rows">' + M.map(function (m) { return row(I(m[3], 's'), m[1], m[2], '', '#/o/' + m[0]); }).join('') + '</ul></section><p class="when"><span>Signed in as ' + esc(E.STAFF[ROLE]) + ' · ' + esc(E.ROLES[ROLE]) + '</span><button class="btn mini" type="button" data-act="signout">Sign out</button></p>'); };

// ----- staff sign-in -----
O.signin = function () {
  var st = UI.signin || { step: 1, email: '' }, err = UI.err ? '<div class="alert err" role="alert">' + I('i-alert') + '<span>' + esc(UI.err) + '</span></div>' : '';
  var body = st.step === 1 ?
    '<form data-act="signin-1" novalidate><p style="margin:0">Staff only. We email you a 6-digit code; there’s no password to remember.</p>' + err + fld('se', 'Your school email', '<input type="email" id="se" autocomplete="email" value="' + esc(st.email) + '">') + '<div class="acts"><button class="btn main" type="submit">Email me a code</button></div></form>' +
      '<p class="pri-note" style="margin-top:12px">Sample people: jocelin@school.example (office), erin@ (enrollment), sarah@ (director), team@agency.example (marketing).</p>'
    : '<form data-act="signin-2" novalidate><p style="margin:0">If <b>' + esc(st.email) + '</b> is on the staff list, a code is on its way. It works for 10 minutes.</p>' + err +
      (st.demo ? '<div class="codebox">Sample: the code would arrive by email. Here it is: <span class="seed">' + esc(st.demo) + '</span></div>' : '') +
      fld('sc', '6-digit code', '<input type="text" id="sc" inputmode="numeric" autocomplete="one-time-code" maxlength="6">') + '<div class="acts"><button class="btn main" type="submit">Sign in</button><button class="btn" type="button" data-act="signin-back">Use another email</button></div></form>';
  return '<div class="signin"><main id="main" tabindex="-1"><div class="sec"><img src="img/logo-white.png" alt="Sycamore Creek" width="114" height="30" style="background:var(--green);padding:8px;border-radius:8px"><h1 style="margin-top:12px">Enrollment office · sign in</h1>' + body + '</div><p class="when"><span class="sample">Sample data</span></p></main></div>';
};

// ----- people and roles, managed by the director -----
O.roles = function () {
  if (!E.can(ROLE, 'audit')) return noRole();
  var ed = E.can(ROLE, 'people'), list = S.staff.filter(function (p) { return !p.removed; });
  var ppl = '<ul class="rows">' + list.map(function (p) {
    var desc = { office: 'Families, tours, emails, the lottery and offers', director: 'Signs off the lottery; sees everything', marketing: 'Sees the Results screen only: counts by week, source and campaign. No names, no families, no applications, no documents.' }[p.role];
    var right = ed && p.id !== S.session ? '<span class="people-ed"><label class="sr" for="role-' + p.id + '">Role for ' + esc(p.name) + '</label><select id="role-' + p.id + '" data-act="set-role" data-id="' + p.id + '">' + Object.keys(E.ROLES).map(function (k) { return '<option value="' + k + '"' + (p.role === k ? ' selected' : '') + '>' + esc(E.ROLES[k]) + '</option>'; }).join('') + '</select><button class="btn mini" type="button" data-act="remove-person" data-id="' + p.id + '" aria-label="Remove ' + esc(p.name) + '">Remove</button></span>'
      : '<span class="pill ' + (p.role === 'marketing' ? 'p-tour' : 'p-reg') + '">' + esc(E.ROLES[p.role]) + '</span>' + (p.id === S.session ? ' <span class="pill p-int">You</span>' : '');
    return row(ini(p.name), esc(p.name), esc(p.email) + ' · ' + desc + (p.invited ? ' · added ' + fShort(p.invited, 'en-US') : ''), right); }).join('') + '</ul>' +
    (ed ? '<form class="tpl-ed" data-act="invite" style="padding:4px 12px 12px" novalidate><div class="two">' + fld('inm', 'Name', '<input type="text" id="inm">') + fld('iem', 'Email', '<input type="email" id="iem">') + '</div>' + fld('irl', 'Role', '<select id="irl">' + Object.keys(E.ROLES).map(function (k) { return '<option value="' + k + '">' + esc(E.ROLES[k]) + '</option>'; }).join('') + '</select>') + '<div class="btnrow" style="padding:10px 0 0"><button class="btn main mini" type="submit">' + I('i-plus', 's') + 'Add this person</button></div></form>' + lock('i-info', 'They sign in with a code sent to that email. Removing someone ends their access at once. Every change is in the audit log.')
      : lock('i-lock', 'Only the director adds people or changes roles.'));
  var Y = '<span class="yes">' + I('i-check', 's') + '<span class="sr">Yes</span></span>', N = '<span class="no">–<span class="sr">No</span></span>';
  var L = [['results', 'See Results (counts only)'], ['families', 'See families and applications'], ['tours', 'Book and check in tours'], ['docs', 'Open birth certificates, immunizations, proofs of address'], ['iep', 'Open IEP and 504 plans'], ['window', 'Set the window, seats and priorities'], ['draw', 'Run the lottery'], ['signoff', 'Sign off the lottery'], ['offers', 'Send offers'], ['emails', 'Edit email wording'], ['handoff', 'Export to the student system'], ['people', 'Manage people and roles']];
  var mx = '<div class="tscroll" tabindex="0" role="region" aria-label="What each role can do"><table class="t mx"><thead><tr><th>Can</th><th>Office</th><th><span class="lg">Director</span><span class="sh" aria-hidden="true">Dir.</span></th><th><span class="lg">Marketing</span><span class="sh" aria-hidden="true">Mktg.</span></th></tr></thead><tbody>' +
    L.map(function (r) { return '<tr><td>' + r[1] + '</td>' + ['office', 'director', 'marketing'].map(function (k) { return '<td>' + (E.can(k, r[0]) ? Y : N) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' + lock('i-lock', 'Opening a family’s document is logged with who and when.' + draft('Draft: to confirm with the director'));
  return offShell('roles', 'People and roles', '<div class="ocols"><div>' + sec('People', 'i-users', list.length, ppl) + '</div><div>' + sec('What each role can do', 'i-key', null, mx) + '</div></div>');
};

// ----- email wording: edit, and a second person checks the Spanish -----
O.emails = function (q) {
  if (!E.can(ROLE, 'emails')) return noRole();
  var k = (q && q.t) || UI.tpl || 'offer'; if (!E.TPL[k]) k = 'offer'; UI.tpl = k; var t = E.TPL[k], me2 = E.STAFF[ROLE];
  var sample = UI.prev === 'fam' ? S.emails.filter(function (e) { return e.tpl === k; }).slice(-1)[0] : null;
  var vars = sample ? sample.vars : { parent: '{parent}', student: '{student}', grade: 'K', tour: '2027-02-23', n: '{n}', year: S.cfg.label, accept_by: E.addDays(S.now, S.cfg.acceptDays).slice(0, 11) + '17:00', dob: '2022-03-14' };
  function card(lang, text) { var e = { fam: sample ? sample.fam : null, tpl: k, at: S.now, vars: vars, lang: lang }; if (text) e.custom = text; return emailCard(e, lang); }
  var en = E.liveText(S, k, 'en'), es = E.liveText(S, k, 'es'), pend = E.pendingText(S, k), edited = en || es || pend;
  var list = '<ul class="rows">' + Object.keys(E.TPL).map(function (x) { var c = S.tplText && S.tplText[x], p = E.pendingText(S, x); return '<li class="row link"' + (x === k ? ' style="background:#eef3ea"' : '') + '><span class="w"><a class="rl" href="#/o/emails?t=' + x + '"' + (x === k ? ' aria-current="true"' : '') + '><b>' + esc(E.TPL[x].name) + '</b></a><span class="sub">' + esc(c && c.en && c.en.live ? c.en.live.subject : E.TPL[x].en) + '</span></span><span class="r">' + (p ? '<span class="pill p-off">Spanish to check</span> ' : '') + (c ? '<span class="pill p-tour">Edited</span> ' : '') + '<span class="pill p-reg">EN</span> <span class="pill p-reg">ES</span></span></li>'; }).join('') + '</ul>';
  var body;
  if (UI.editTpl) {
    var lg = UI.editTpl, cur = (lg === 'es' ? (pend || es) : en);
    var defSubj = lg === 'es' ? t.es : t.en, defBody = plainDefault(k, lg);
    body = '<form class="tpl-ed" data-act="tpl-save" data-tl="' + lg + '" style="padding:12px" novalidate><p style="margin:0;font-weight:700">' + (lg === 'es' ? 'Spanish' : 'English') + ' wording</p>' + (UI.err ? '<div class="alert err" role="alert">' + I('i-alert') + '<span>' + esc(UI.err) + '</span></div>' : '') +
      fld('tsub', 'Subject', '<input type="text" id="tsub" maxlength="200" value="' + esc(cur ? cur.subject : defSubj) + '">') + fld('tbody', 'Email', '<textarea id="tbody" maxlength="4000">' + esc(cur ? cur.body : defBody) + '</textarea>', 'A blank line starts a new paragraph.') +
      '<p style="margin:8px 0 0;font-size:13px">Fill-ins you can use:</p><div class="vars">' + E.VARS.map(function (v) { return '<code>{' + v + '}</code>'; }).join('') + '</div>' +
      (lg === 'es' ? lock('i-info', 'Saved Spanish waits for someone else to check it. Until then, Spanish-speaking families get the wording that was checked last.') : lock('i-info', 'Saved English is used from the next email on. Emails already sent keep their wording.')) +
      '<div class="btnrow" style="padding:10px 0 0"><button class="btn main mini" type="submit">Save</button><button class="btn mini" type="button" data-act="tpl-cancel">Cancel</button></div></form>';
  } else {
    body = '<div style="padding:12px"><div class="seg" role="group" aria-label="Preview with"><button type="button" data-act="prev" data-v="ph" aria-pressed="' + (UI.prev !== 'fam') + '">Fill-ins</button><button type="button" data-act="prev" data-v="fam" aria-pressed="' + (UI.prev === 'fam') + '"' + (S.emails.some(function (x) { return x.tpl === k; }) ? '' : ' disabled') + '>A sample family</button></div><div class="prev2">' + card('en', en) + card('es', es) + '</div></div>' +
      (pend ? '<div class="pend"><b>Spanish waiting for a check</b> · edited by ' + esc(pend.by) + ', ' + fDT(pend.at, 'en-US') + card('es', pend) + '<div class="btnrow" style="padding:8px 0 0">' + (pend.by === me2 ? '<span style="font-size:13px">Someone other than you checks it before it goes live.</span>' : '<button class="btn main mini" type="button" data-act="tpl-check">' + I('i-check', 's') + 'The Spanish is right: make it live</button>') + '</div></div>' : '') +
      '<div class="btnrow"><button class="btn mini" type="button" data-act="tpl-edit" data-tl="en">' + I('i-edit', 's') + 'Edit English</button><button class="btn mini" type="button" data-act="tpl-edit" data-tl="es">' + I('i-edit', 's') + 'Edit Spanish</button>' + (edited ? '<button class="btn mini" type="button" data-act="tpl-reset">Back to the original wording</button>' : '') + '</div>' +
      (es && es.checked ? lock('i-check', 'Spanish checked by ' + esc(es.checked) + ', ' + fShort(es.checkedAt, 'en-US') + '.') : lock('i-info', 'Each family gets the language they chose. A Spanish edit isn’t live until someone else checks it.')) + lock('i-mail', 'In this demo nothing is sent: every email shows on the family’s page and in their timeline.');
  }
  var sg = E.signer(S), named = sg !== E.OFFICE_NAME;
  var from = sec('Who the emails come from', 'i-users', null, '<form class="signer" data-act="signer" novalidate><div class="fld" style="margin-top:0"><label for="sgn2" style="font-size:14px">Name families see</label><span class="hint" id="sgn2-h">A person’s name, for example the enrollment coordinator. Leave it empty to sign as the office.</span><input type="text" id="sgn2" maxlength="40" value="' + esc(named ? sg : '') + '" placeholder="' + esc(E.OFFICE_NAME) + '" aria-describedby="sgn2-h" style="min-height:40px;font-size:15px"></div><button class="btn main mini" type="submit">Save</button></form>' +
    lock('i-mail', 'Now: <b>' + esc(sg) + '</b>, Sycamore Creek Community Charter School. A family’s reply goes to the office inbox, so a person answers it. Emails already sent keep the name they went out with.' + draft('Draft: the reply address is to confirm')));
  return offShell('emails', 'Email wording', from + '<div class="list-detail"><div>' + sec('Templates', 'i-mail', Object.keys(E.TPL).length, list) + '</div><div>' + sec(esc(t.name) + (UI.editTpl ? ' · edit' : ' · preview'), UI.editTpl ? 'i-edit' : 'i-eye', null, body) + '</div></div>');
};
// the built-in wording as plain text, so an edit starts from what families get today
function plainDefault(k, lg) {
  var e = { fam: null, tpl: k, lang: lg, at: S.now, vars: { parent: '{parent}', student: '{student}', grade: '{grade}', tour: '{tour}', n: '{n}', year: '{year}', accept_by: '{accept_by}', dob: '{dob}' } };
  var div = document.createElement('div'); div.innerHTML = emailBody(e, lg);
  [].forEach.call(div.querySelectorAll('dl'), function (dl) { var lines = []; var dts = dl.querySelectorAll('dt'); [].forEach.call(dts, function (dt) { lines.push(dt.textContent + ': ' + dt.nextElementSibling.textContent); }); var p = document.createElement('p'); p.textContent = lines.join('\n'); dl.replaceWith(p); });
  return [].map.call(div.querySelectorAll('p'), function (p) { return p.textContent; }).join('\n\n');
}

// ----- the Board's lottery report: printable, numbers only -----
O.report = function (q) {
  if (!E.can(ROLE, 'audit')) return noRole();
  var gs2 = q && q.g && q.g !== 'all' ? [q.g] : E.GRADES.filter(function (g) { return S.draws[g]; });
  var reps = gs2.map(function (g) { return E.report(S, g); }).filter(Boolean);
  var html = '<div class="report"><main id="main" tabindex="-1"><div class="report-acts"><a class="btn mini" href="#/o/lottery' + (q && q.g && q.g !== 'all' ? '?g=' + esc(q.g) : '') + '">' + I('i-left', 's') + 'Back</a><button class="btn main mini" type="button" data-act="print">' + I('i-doc', 's') + 'Print or save as PDF</button></div>';
  if (!reps.length) return html + empty('i-dice', 'No drawing yet', 'The report fills in once a grade is drawn.') + '</main></div>';
  html += '<p style="margin:0;font-weight:700">Sycamore Creek Community Charter School</p><h1>Public lottery for ' + esc(S.cfg.label) + (reps.length === 1 ? ': ' + gname(reps[0].grade, 'en') : '') + '</h1><p style="margin:0">Report for the Board of Trustees · printed ' + fDTy(S.now, 'en-US') + ' · <span class="sample">Sample data</span></p>' +
    '<h2>How the drawing works</h2><p style="margin:0">When a grade has more applications than seats, a public random drawing sets the order: all of priority group 1 in random order, then group 2, and so on. Applications after the window go to the end of the waitlist in the order they came in. Priority order used: ' + reps[0].priorities.map(function (p, i) { return (i + 1) + '. ' + esc(p); }).join('; ') + '; ' + (reps[0].priorities.length + 1) + '. Everyone else.' + draft('Draft: from the school’s published enrollment policy, to confirm for 2027–28') + '</p>' +
    '<p style="margin:8px 0 0">Application numbers only: names stay in the office. Anyone with the seed and the frozen list can run the drawing again and get the same order.</p>';
  reps.forEach(function (r) {
    html += '<section class="grade"><h2>' + gname(r.grade, 'en') + '</h2><dl><dt>Held</dt><dd>' + fDTy(r.at, 'en-US') + ', in public</dd><dt>Run by</dt><dd>' + esc(r.by) + (r.role ? ' (' + esc(E.ROLES[r.role]) + ')' : '') + '</dd><dt>Applications in the window</dt><dd>' + r.n + '</dd><dt>Seats open</dt><dd>' + r.seats + '</dd>' +
      (r.frozen ? '<dt>List frozen</dt><dd>' + fDTy(r.frozen.at, 'en-US') + '</dd>' : '') + '<dt>List fingerprint</dt><dd><span class="seed">' + esc(r.fp) + '</span></dd>' +
      (r.lottery ? '<dt>Seed</dt><dd><span class="seed">' + esc(r.seed) + '</span></dd><dt>Signed off</dt><dd>' + (r.signed ? esc(r.signed.by) + ' (Director), ' + fDTy(r.signed.at, 'en-US') : 'Not yet') + '</dd><dt>Checked again</dt><dd>' + (r.check ? '<span class="ok-mark">Same order</span> when run again from the seed, ' + fDTy(S.now, 'en-US') : '<b>The order doesn’t match. See the audit log.</b>') + '</dd>' : '<dt>Drawing</dt><dd>Not needed: room for every application</dd>') + '</dl>' +
      '<table><thead><tr><th>Drawn</th><th>Application</th><th>Priority group</th><th>Result</th></tr></thead><tbody>' + r.rows.map(function (x) { return '<tr><td>' + x.drawn + '</td><td>' + esc(x.id) + '</td><td>' + x.group + '</td><td>' + esc(x.result) + '</td></tr>'; }).join('') + '</tbody></table>' +
      (r.late.length ? '<p style="margin:10px 0 4px;font-weight:700">After the window, in the order they came in</p><p style="margin:0">' + r.late.map(function (x) { return esc(x.id) + ' (' + fShort(x.at, 'en-US') + ')'; }).join(', ') + '</p>' : '') + '</section>';
  });
  html += '<div class="sigline"><span>Director</span><span>Received by the Board · date</span></div></main></div>';
  return html;
};

// where a seat offer came from, in a sentence (Erik, 6 Dec 2026: "What does offer refer to?")
function offerWhy(a) {
  var d = S.draws[a.child.grade], on = d ? D(d.at).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) : '';
  if (!d) return 'Offered after the application window.';
  if (!d.lottery) return 'No lottery was needed for ' + E.gradeLong(a.child.grade) + ' (' + on + '): every applicant got a seat.';
  if (a.drawn && a.drawn > d.seats) return 'Drawn ' + a.drawn + ' in the ' + on + ' lottery; offered when a seat opened from the waitlist.';
  var pk = (S.cfg.priorities[(a.group || 0) - 1] || {}).k;
  return 'From the ' + on + ' lottery' + ({ sib: ' (sibling priority)', staff: ' (staff or board priority)', county: ' (Orange County priority)', local: ' (neighborhood school priority)' }[pk] || '') + '.';
}

/* Routing, the demo bar, saving between visits (this browser only), and what each button does. */
// Erik, 8 Dec 2026: a private link, index.html?season=tours, opens the sample in tour season (Dec 7, before applications
// open) for showing the interest list and tours. It keeps its own saved copy, so the usual link is untouched.
var TOURS_MODE = /[?&]season=tours(&|$)/.test(location.search), WANT = TOURS_MODE ? 'before' : 'offers';
var KEY = TOURS_MODE ? 'scc-enroll-demo-tours-v1' : 'scc-enroll-demo-v1';
function save() { try { localStorage.setItem(KEY, JSON.stringify({ S: S, LANG: LANG, ROLE: ROLE })); } catch (e) { /* private window: the demo still works, it just starts over next time */ } }
function load() { try { var x = JSON.parse(localStorage.getItem(KEY) || 'null'); if (x && x.S && x.S.v === 1 && x.S.sc === WANT && x.S.rv === 5) { S = x.S; if (!S.staff) { var b0 = E.blankState(S.now); S.staff = b0.staff; } S.tplText = S.tplText || {}; LANG = x.LANG || 'en'; ROLE = x.ROLE || 'family'; return true; } } catch (e) { } return false; }
function start(sc) { S = X.build(sc); S.sc = sc; S.rv = 5; /* sample version: calls after a tour (9 Dec 2026); grade board, returning students, email sender (9 Dec 2026); one Office role (8 Dec 2026); the school's published dates and preferences (7 Dec 2026) */ S.me = sc === 'offers' ? S.visitor : null; S.drafts = {}; UI.apply = null; save(); }

function parse() {
  var h = location.hash.replace(/^#\/?/, ''), q = {}, p = h.split('?');
  (p[1] || '').split('&').forEach(function (kv) { if (!kv) return; var i = kv.indexOf('='); q[decodeURIComponent(kv.slice(0, i < 0 ? kv.length : i))] = decodeURIComponent(i < 0 ? '' : kv.slice(i + 1)); });
  var parts = p[0].split('/'); return { side: parts[0] || 'f', page: parts[1] || '', arg: parts[2] || '', q: q };
}
function render() {
  var r = parse(), html;
  if (r.q.src) { UI.tag = { src: r.q.src, c: r.q.c || '' }; }
  if (r.side === 'o') {
    var person = S.session ? E.staffBy(S, 'id', S.session) : null;
    if (!person) { S.session = null; if (r.page !== 'signin') { location.replace('#/o/signin'); return; } }
    if (r.page === 'signin' && person) { location.replace(person.role === 'marketing' ? '#/o/results' : '#/o/today'); return; }
    ROLE = person ? person.role : 'office'; if (person) E.STAFF[ROLE] = person.name;
    if (ROLE === 'marketing' && r.page !== 'results' && r.page !== 'signin') { location.replace('#/o/results'); return; }
    var keep = LANG; LANG = 'en';
    var page = r.page || 'today'; html = (O[page] || O.today)(page === 'family' ? r.arg : r.q, r.q);
    LANG = keep; document.documentElement.lang = 'en';
  } else {
    if (ROLE !== 'family') ROLE = 'family';
    var pg = r.page || 'interest';
    if (pg === 'apply' && r.arg && UI.applyStep !== +r.arg) UI.err = '';
    UI.applyStep = +r.arg || 0;
    html = (F[pg] || F.interest)(r.arg, r.q);
    document.documentElement.lang = LANG;
  }
  if (html === '') return;
  document.getElementById('app').innerHTML = html;
  bar();
  document.title = (r.side === 'o' ? 'Enrollment office' : T('Enrollment', 'Inscripción')) + ' · Sycamore Creek';
}
function go(h) { if (location.hash === h) { render(); focusMain(); } else location.hash = h; }
function focusMain() { var m = document.getElementById('main'); if (m) { var h1 = m.querySelector('h1') || document.querySelector('.otop h1'); (h1 || m).setAttribute('tabindex', '-1'); (h1 || m).focus({ preventScroll: true }); } window.scrollTo(0, 0); }

// ---------- the demo bar ----------
function WHO() { return [['family', 'A family (Ana)']].concat(S.staff.filter(function (p) { return !p.removed; }).map(function (p) { var rl = { office: 'Office', enroll: 'Office', director: 'Director', marketing: 'Marketing' }[p.role]; return [p.id, p.name === rl ? rl : p.name + ' · ' + rl]; })).concat([['out', 'Office sign-in page']]); }
function whoNow() { return location.hash.indexOf('#/o/') === 0 ? (S.session || 'out') : 'family'; }
function jumps() { var c = S.cfg, L = [['', 'Jump to…']], add = function (t, n) { if (t > S.now) L.push([t, n]); };
  add(c.open, 'Applications open · ' + fDay(c.open, 'en-US') + ': families can apply'); add(c.close, 'Window closes · ' + fDay(c.close, 'en-US') + ': applications freeze'); add(c.lottery, 'Lottery · ' + fDay(c.lottery, 'en-US') + ', 4 pm: run the draw'); add(E.at(E.day(c.offers), '08:55'), 'Offer day · ' + fDay(c.offers, 'en-US') + ': offers go out');
  var by = S.apps.filter(function (a) { return a.status === 'offered'; }).map(function (a) { return a.offer.by; }).sort()[0]; if (by) add(E.addDays(by, 0).slice(0, 11) + '17:01', 'First offer deadline · ' + fDay(by, 'en-US') + ': unanswered offers pass on');
  return L; }
var WHAT = { family: 'Joins the list, books a tour, applies, answers an offer', office: 'Families, tours, emails, the lottery and offers', director: 'Signs off the lottery; sees everything', marketing: 'Counts only: no names, no families' };
function whoLabel() { var w = whoNow(); if (w === 'family') return 'A family (Ana)'; if (w === 'out') return 'Office sign-in'; var p = E.staffBy(S, 'id', w); var rl = p ? (E.ROLES[p.role] || 'Office').replace(' (Bloomwell)', '') : ''; return p ? (p.name === rl ? rl : p.name + ' · ' + rl) : ''; }
function bar() {
  var b = document.getElementById('demo');
  b.innerHTML = '<div class="db-in"><span class="db-t">Demo</span><span class="db-who">' + esc(whoLabel()) + '</span><span class="db-date">' + fDT(S.now, 'en-US') + '</span>' +
    '<button type="button" class="db-b" id="db-open" data-act="demo" aria-haspopup="dialog">Change</button></div>';
}
function demoSheet() {
  var cur = whoNow(), people = WHO().filter(function (w) { return w[0] !== 'out'; });
  var who = '<ul class="ds-list">' + people.map(function (w) { var p = w[0] === 'family' ? null : E.staffBy(S, 'id', w[0]), role = p ? p.role : 'family';
    return '<li><button type="button" class="ds-row" data-act="who" data-v="' + w[0] + '"' + (cur === w[0] ? ' aria-current="true"' : '') + '><span class="av">' + ini(p ? p.name : 'Ana R') + '</span><span class="w"><b>' + esc(w[1]) + '</b><small>' + esc(WHAT[role]) + '</small></span>' + (cur === w[0] ? I('i-check', 's') : '') + '</button></li>'; }).join('') +
    '<li><button type="button" class="ds-row" data-act="who" data-v="out"' + (cur === 'out' ? ' aria-current="true"' : '') + '><span class="av">' + I('i-lock', 's') + '</span><span class="w"><b>Office sign-in page</b><small>How staff sign in, with a code by email</small></span></button></li></ul>';
  var js = jumps().slice(1);
  var date = '<p class="ds-now">Today is <b>' + fDTy(S.now, 'en-US') + '</b></p>' + (js.length ? '<ul class="ds-jumps">' + js.map(function (j) { var k = j[1].split(': '); return '<li><button type="button" class="ds-row" data-act="jump" data-v="' + j[0] + '"><span class="w"><b>' + esc(k[0]) + '</b><small>' + esc(k[1] || '') + '</small></span>' + I('i-right', 's') + '</button></li>'; }).join('') + '</ul><p class="ds-note">After a jump you’ll see what happened in between: emails, new families, answers to offers.</p>' : '<p class="ds-note">This is the end of the sample season. Start over below to see it again.</p>');
  var moved = TOURS_MODE || S.now > X.SCENARIOS[WANT], start = moved ? '<p class="ds-note"><button type="button" class="lnk" data-act="start" data-v="' + WANT + '">Reset the sample to ' + (TOURS_MODE ? 'Dec 7' : 'Feb 19') + '</button></p>' : '';
  dialog('Demo controls', '<h3 class="ds-h">See it as</h3>' + who + '<h3 class="ds-h">Move the date</h3>' + date + start, '<button class="btn" type="button" data-act="close">Done</button>');
  document.querySelector('#dlg .modal').classList.add('ds');
}
function snap() { var st = {}; S.apps.forEach(function (a) { st[a.id] = a.status; }); return { fams: S.families.length, apps: S.apps.length, emails: S.emails.length, audit: S.audit.length, st: st }; }
function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
// what changed between two moments, as lines a visitor can follow: [text, who sees it, where]
function happened(b) {
  var L = [], mine = S.emails.slice(b.emails).filter(function (e) { return S.me && e.fam === S.me; }), f = me();
  var pn = f ? f.parent.first : 'Ana';
  myApps().forEach(function (a) { var was = b.st[a.id], k = a.child.first;
    if (was === a.status) return;
    var say = { offered: k + ' was offered a seat', expired: pn + ' didn’t answer in time, so ' + k + '’s offer ran out and went to the next family', accepted: pn + ' accepted ' + k + '’s seat', registered: k + ' is registered', waitlist: k + ' is on the waitlist' }[a.status];
    if (say) L.push([say, 'family', '#/f/status']); });
  mine.slice(-3).forEach(function (e) { L.push([pn + ' got an email: “' + subj(e, 'en') + '”' + (e.lang === 'es' ? ' (sent in Spanish)' : ''), 'family', '#/f/status']); });
  S.audit.slice(b.audit).filter(function (x) { return x.kind === 'Lottery' || x.kind === 'Window'; }).slice(-3).forEach(function (x) { L.push([x.text, 'office', x.kind === 'Lottery' ? '#/o/lottery' : '#/o/window']); });
  var nf = S.families.length - b.fams, na = S.apps.length - b.apps;
  if (nf > 0) L.push([plural(nf, 'new family joined', 'new families joined') + ' the interest list', 'office', '#/o/families']);
  if (na > 0) L.push([plural(na, 'application came', 'applications came') + ' in', 'office', '#/o/families']);
  var by = {}; S.apps.forEach(function (a) { if (b.st[a.id] !== a.status) by[a.status] = (by[a.status] || 0) + 1; });
  if (by.offered) L.push([plural(by.offered, 'family was', 'families were') + ' offered a seat', 'office', '#/o/offers']);
  if (by.accepted) L.push([plural(by.accepted, 'family', 'families') + ' accepted', 'office', '#/o/offers']);
  if (by.declined) L.push([plural(by.declined, 'family', 'families') + ' turned a seat down', 'office', '#/o/offers']);
  if (by.expired) L.push([plural(by.expired, 'offer', 'offers') + ' ran out unanswered and passed to the waitlist', 'office', '#/o/offers']);
  if (by.registered) L.push([plural(by.registered, 'student', 'students') + ' finished registering', 'office', '#/o/families']);
  var other = S.emails.length - b.emails - mine.length;
  if (other > 0) L.push([plural(other, 'email', 'emails') + ' went to other families', 'office', '#/o/sent']);
  return L;
}
function advance(to) {
  var keep = S.now, b = snap(); E.tick(S, to); save(); render();
  var L = happened(b), whoName = function (r) { if (r === 'family') return 'Ana'; var p = E.staffBy(S, 'role', r); return p ? (p.name === 'Office' ? 'the office' : p.name) : ''; };
  dialog('Moved to ' + fDTy(S.now, 'en-US'), L.length ? '<p class="ds-now">Since ' + fDTy(keep, 'en-US') + ':</p><ul class="hap">' + L.map(function (l) {
    return '<li><span>' + esc(l[0]) + '</span><button type="button" class="lnk" data-act="see" data-v="' + l[1] + '" data-to="' + l[2] + '">See it as ' + esc(whoName(l[1])) + '</button></li>'; }).join('') + '</ul>'
    : '<p>Nothing new for families in between. The next step is in the demo controls.</p>', '<button class="btn" type="button" data-act="close">OK</button>');
  return keep;
}

// ---------- actions ----------
function act(el, e) {
  var a = el.dataset.act, id = el.dataset.id, f;
  switch (a) {
    case 'demo': demoSheet(); return;
    case 'who': var wv = el.dataset.v || el.value; closeD();
      if (wv === 'family') { ROLE = 'family'; save(); go(myApps().length ? '#/f/status' : '#/f/interest'); return; }
      if (wv === 'out') { S.session = null; UI.signin = null; save(); go('#/o/signin'); return; }
      var wp = E.staffBy(S, 'id', wv); S.session = wp.id; save(); go(wp.role === 'marketing' ? '#/o/results' : '#/o/today'); return;
    case 'signin-1': e.preventDefault(); var em = val('se').trim(); if (!/^\S+@\S+\.\S+$/.test(em)) { UI.err = 'Please type your email address.'; render(); return; }
      var sc = E.signInCode(S, em); UI.signin = { step: 2, email: em, demo: sc.demoCode || '' }; UI.err = ''; save(); render(); var ci = document.getElementById('sc'); if (ci) ci.focus(); return;
    case 'signin-2': e.preventDefault(); var vr = E.verifyCode(S, UI.signin.email, val('sc'));
      if (vr.err) { UI.err = vr.err === 'expired' ? 'That code has run out. Ask for a new one.' : 'That code doesn’t match. Check the email and try again.'; if (vr.err === 'expired') UI.signin.step = 1; save(); render(); return; }
      S.session = vr.person.id; UI.signin = null; UI.err = ''; save(); go(vr.person.role === 'marketing' ? '#/o/results' : '#/o/today'); toast('Signed in as ' + vr.person.name + '.'); return;
    case 'signin-back': UI.signin = null; UI.err = ''; render(); return;
    case 'signout': E.log(S, E.STAFF[ROLE], 'Sign-in', E.STAFF[ROLE] + ' signed out'); S.session = null; UI.signin = null; save(); go('#/o/signin'); return;
    case 'set-role': var rr2 = E.setRole(S, id, el.value, ROLE); save(); render(); toast(rr2.err === 'last-director' ? 'The school always needs one director.' : rr2.err ? 'Only the director changes roles.' : 'Role changed, and logged.'); return;
    case 'remove-person': var pp = E.staffBy(S, 'id', id); dialog('Remove ' + esc(pp.name) + '?', '<p>Their access ends now. Everything they did stays in the audit log.</p>', '<button class="btn rust" type="button" data-act="remove-yes" data-id="' + id + '">Remove</button><button class="btn" type="button" data-act="close">Cancel</button>'); return;
    case 'remove-yes': var rm = E.removePerson(S, id, ROLE); closeD(); save(); render(); toast(rm.err === 'last-director' ? 'The school always needs one director.' : 'Removed.'); return;
    case 'invite': e.preventDefault(); var iv = E.invite(S, { name: val('inm'), email: val('iem'), role: val('irl') }, ROLE);
      if (iv.err) { toast(iv.err === 'exists' ? 'That email is already on the list.' : 'Add a name and an email address.'); return; } save(); render(); toast(iv.person.name + ' can sign in now with a code sent to ' + iv.person.email + '.'); return;
    case 'tpl-edit': UI.editTpl = el.dataset.tl; UI.err = ''; render(); var ts = document.getElementById('tsub'); if (ts) ts.focus(); return;
    case 'tpl-cancel': UI.editTpl = null; UI.err = ''; render(); return;
    case 'tpl-save': e.preventDefault(); var tr = E.editTemplate(S, UI.tpl, el.dataset.tl, val('tsub'), val('tbody'), E.STAFF[ROLE], ROLE);
      if (tr.err) { UI.err = tr.err === 'vars' ? 'These fill-ins don’t exist: ' + tr.vars.map(function (x) { return '{' + x + '}'; }).join(', ') + '.' : tr.err === 'empty' ? 'The subject and the email can’t be empty.' : 'Only enrollment and the director edit emails.'; render(); return; }
      UI.editTpl = null; UI.err = ''; save(); render(); toast(el.dataset.tl === 'es' ? 'Saved. It goes live once someone else checks the Spanish.' : 'Saved. Used from the next email on.'); return;
    case 'tpl-check': var ck = E.checkSpanish(S, UI.tpl, E.STAFF[ROLE], ROLE); save(); render(); toast(ck.err === 'same-person' ? 'Someone other than the editor checks it.' : 'The Spanish is live.'); return;
    case 'tpl-reset': dialog('Go back to the original wording?', '<p>Both languages go back to the wording the app started with. Emails already sent keep theirs.</p>', '<button class="btn main" type="button" data-act="tpl-reset-yes">Go back</button><button class="btn" type="button" data-act="close">Cancel</button>'); return;
    case 'tpl-reset-yes': E.resetTemplate(S, UI.tpl, ROLE); closeD(); save(); render(); return;
    case 'print': window.print(); return;
    case 'see': closeD(); if (el.dataset.v === 'family') { ROLE = 'family'; save(); go(el.dataset.to); return; }
      var sp = E.staffBy(S, 'role', el.dataset.v); if (sp) S.session = sp.id; save(); go(el.dataset.to); return;
    case 'jump': var jv = el.dataset.v || el.value; closeD(); if (jv) advance(jv); return;
    case 'start': var sc = el.dataset.v || el.value; if (!sc) return; dialog('Start over?', '<p>This puts the demo back to ' + { before: 'December 7, before applications open', open: 'January 6, with applications open', offers: 'February 19, the day after offers went out' }[sc] + '. What you did here is cleared.</p>', '<button class="btn main" type="button" data-act="start-yes" data-v="' + sc + '">Start over</button><button class="btn" type="button" data-act="close">Cancel</button>'); return;
    case 'start-yes': var keepRole = ROLE; start(el.dataset.v); if (keepRole !== 'family') { var kp = E.staffBy(S, 'role', keepRole); if (kp) S.session = kp.id; } closeD(); UI.err = ''; UI.full = null; go(ROLE === 'family' ? (myApps().length ? '#/f/status' : '#/f/interest') : ROLE === 'marketing' ? '#/o/results' : '#/o/today'); toast('Started over.'); return;
    case 'close': closeD(); return;
    case 'join': e.preventDefault(); UI.err = '';
      var r = E.joinInterest(S, { first: val('pf'), last: val('pl2'), email: val('pe'), phone: val('pp'), grade: val('pg'), lang: val('plg'), said: val('ph'), tag: UI.tag });
      if (r.err || !/\S+@\S+\.\S+/.test(val('pe'))) { if (r.fam) S.families.pop(); UI.err = 1; render(); return; }
      S.me = r.fam.id; save(); go('#/f/interest'); return;
    case 'book': e.preventDefault(); UI.err = ''; UI.full = null;
      var slot = document.querySelector('input[name=slot]:checked'); if (!slot) { UI.err = 1; render(); return; }
      if (!me()) { var rr = E.joinInterest(S, { first: val('tf'), last: val('tl2'), email: val('te'), grade: val('tg'), lang: LANG, tag: UI.tag }); if (rr.err || !/\S+@\S+\.\S+/.test(val('te'))) { if (rr.fam) S.families.pop(); UI.err = 1; render(); return; } S.me = rr.fam.id; }
      var bk = E.bookTour(S, S.me, slot.value, +val('ta'), val('tg'), +val('tk'));
      if (bk.err === 'full') { UI.full = slot.value; UI.tourPick = null; save(); render(); focusMain(); return; }
      UI.changeTour = false; UI.tourPick = null; save(); render(); focusMain(); return;
    case 'tour-change': UI.changeTour = true; render(); return;
    case 'tour-keep': UI.changeTour = false; render(); return;
    case 'tour-cancel': dialog(T('Cancel your tour?', '¿Cancelar su visita?'), '<p>' + T('Your place goes back for another family. You can book another date any time.', 'Su lugar queda libre para otra familia. Puede reservar otra fecha cuando quiera.') + '</p>', '<button class="btn rust" type="button" data-act="tour-cancel-yes" data-id="' + id + '">' + T('Yes, cancel', 'Sí, cancelar') + '</button><button class="btn" type="button" data-act="close">' + T('Keep it', 'Conservarla') + '</button>'); return;
    case 'tour-cancel-yes': E.cancelBooking(S, id); closeD(); save(); render(); toast(T('Tour cancelled.', 'Visita cancelada.')); return;
    case 'ics': var b = S.bookings.filter(function (x) { return x.id === id; })[0], t = E.tour(S, b.tour), st = t.date.replace(/-/g, '') + 'T' + t.start.replace(':', '') + '00';
      download('sycamore-creek-tour.ics', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Sycamore Creek//Enrollment//EN\r\nBEGIN:VEVENT\r\nUID:' + b.id + '@enroll.sample\r\nDTSTAMP:20261201T000000Z\r\nDTSTART;TZID=America/Los_Angeles:' + st + '\r\nDURATION:PT1H15M\r\nSUMMARY:' + T('Sycamore Creek tour', 'Visita a Sycamore Creek') + '\r\nLOCATION:Sycamore Creek front office\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', 'text/calendar'); return;
    case 'apply-1': e.preventDefault(); var d = draftApp(); d.pf = val('af'); d.pl = val('al'); d.pe = val('ae'); d.pp = val('ap'); d.pa = val('aa'); d.plg = val('alg');
      if (!d.pf || !d.pl || !/\S+@\S+\.\S+/.test(d.pe) || !d.pa) { UI.err = T('Please fill in your name, email and home address.', 'Complete su nombre, correo y domicilio, por favor.'); render(); return; }
      d.step = Math.max(d.step, 2); d.saved = S.now; UI.err = ''; save(); go('#/f/apply/2'); return;
    case 'apply-2': e.preventDefault(); d = draftApp(); d.first = val('sf'); d.last = val('sl'); d.dob = val('sd'); d.grade = val('sg'); d.school = val('ss'); d.gradeNote = val('sn');
      var fit = E.gradeFor(d.dob, S.cfg.year);
      if (!d.first || !d.last || !d.dob) { UI.err = T('Please fill in the student’s name and date of birth.', 'Complete el nombre y la fecha de nacimiento del estudiante, por favor.'); render(); return; }
      if (!fit) { UI.err = T('This birth date doesn’t fit TK to 8th grade. Please check it.', 'Esta fecha no corresponde de TK a 8.º grado. Revísela, por favor.'); render(); return; }
      if (fit !== d.grade && !d.gradeNote) { UI.err = T('The grade doesn’t match the birth date. Use the suggested grade, or tell us why.', 'El grado no coincide con la fecha de nacimiento. Use el grado sugerido o díganos por qué.'); render(); return; }
      d.step = Math.max(d.step, 3); d.saved = S.now; UI.err = ''; save(); go('#/f/apply/3'); return;
    case 'apply-3': e.preventDefault(); d = draftApp(); d.sib = checked('psib'); d.sibName = val('psn'); d.sibGrade = val('psg'); d.staff = checked('pstaff'); d.county = checked('pcounty'); d.local = checked('plocal'); d.none = checked('pnone');
      if (d.sib && !d.sibName.trim()) { UI.err = T('Please add the brother or sister’s name.', 'Agregue el nombre del hermano o hermana, por favor.'); render(); return; }
      if (d.none && (d.sib || d.staff || d.county || d.local)) { UI.err = T('You picked “None of these” and a priority. Please pick one or the other.', 'Marcó “Ninguna de estas” y una prioridad. Elija una u otra, por favor.'); render(); return; }
      if (!d.none && !d.sib && !d.staff && !d.county && !d.local) { UI.err = T('Pick any that apply, or “None of these”.', 'Marque las que apliquen, o “Ninguna de estas”.'); render(); return; }
      d.step = 4; d.saved = S.now; UI.err = ''; save(); go('#/f/apply/4'); return;
    case 'apply-4': e.preventDefault(); d = draftApp(); d.ok = checked('aok');
      if (!d.ok) { UI.err = T('Please check the box to say what you wrote is true.', 'Marque la casilla para confirmar que lo que escribió es verdad.'); render(); return; }
      if (!me()) { var jr = E.joinInterest(S, { first: d.pf, last: d.pl, email: d.pe, phone: d.pp, addr: d.pa, lang: d.plg, grade: d.grade, tag: UI.tag }); S.me = jr.fam.id; S.drafts[S.me] = d; delete S.drafts['new']; }
      f = me(); f.parent.addr = d.pa; f.parent.phone = d.pp; f.lang = d.plg;
      var ap = E.apply(S, f.id, { first: d.first, last: d.last, dob: d.dob, grade: d.grade, school: d.school, gradeNote: d.gradeNote, sib: d.sib ? { name: d.sibName, grade: d.sibGrade } : null, staff: d.staff, county: d.county, local: d.local });
      if (ap.err) { UI.err = ap.err === 'not-open' ? T('Applications aren’t open yet.', 'Las solicitudes aún no están abiertas.') : T('Something is missing. Please go back and check.', 'Falta algo. Regrese y revise, por favor.'); render(); return; }
      delete S.drafts[S.me]; UI.appSel = ap.app.id; save(); go('#/f/applied'); return;
    case 'apply-later': d = draftApp(); d.saved = S.now; save(); toast(T('Saved. Come back to this page any time to finish.', 'Guardado. Vuelva a esta página cuando quiera para terminar.')); return;
    case 'use-grade': document.getElementById('sg').value = el.dataset.g; ckG(); return;
    case 'gck': ckG(); return;
    case 'sibling': d = draftApp(); return;
    case 'app-sel': UI.appSel = id; render(); return;
    case 'accept': f = E.app(S, id); dialog(T('Accept ', 'Aceptar el lugar de ') + esc(f.child.first) + T('’s seat?', '?'), '<p>' + T('Next comes the registration packet: a few documents and forms.', 'Después sigue el paquete de inscripción: algunos documentos y formularios.') + '</p>', '<button class="btn main" type="button" data-act="accept-yes" data-id="' + id + '">' + T('Yes, accept', 'Sí, aceptar') + '</button><button class="btn" type="button" data-act="close">' + T('Not yet', 'Todavía no') + '</button>'); return;
    case 'accept-yes': E.respond(S, id, true); closeD(); save(); go('#/f/packet'); return;
    case 'decline': f = E.app(S, id); dialog(T('Decline ', '¿Rechazar el lugar de ') + esc(f.child.first) + T('’s seat?', '?'), '<p>' + T('The seat goes to the next family on the waitlist. You can’t undo this.', 'El lugar pasa a la siguiente familia en la lista de espera. No se puede deshacer.') + '</p>', '<button class="btn rust" type="button" data-act="decline-yes" data-id="' + id + '">' + T('Yes, decline', 'Sí, rechazar') + '</button><button class="btn" type="button" data-act="close">' + T('Keep the seat', 'Conservar el lugar') + '</button>'); return;
    case 'decline-yes': var rd = E.respond(S, id, false); closeD(); save(); render(); focusMain(); if (rd.next) toast(T('Declined. The seat went to the next family on the waitlist.', 'Rechazado. El lugar pasó a la siguiente familia en la lista de espera.')); return;
    case 'withdraw': f = E.app(S, id); dialog(T('Withdraw ', '¿Retirar la solicitud de ') + esc(f.child.first) + T('’s application?', '?'), '<p>' + T('You can’t undo this. You can apply again, but it goes to the end of the waitlist.', 'No se puede deshacer. Puede volver a solicitar, pero irá al final de la lista de espera.') + '</p>', '<button class="btn rust" type="button" data-act="withdraw-yes" data-id="' + id + '">' + T('Yes, withdraw', 'Sí, retirar') + '</button><button class="btn" type="button" data-act="close">' + T('Keep it', 'Conservarla') + '</button>'); return;
    case 'withdraw-yes': E.withdraw(S, id); closeD(); save(); render(); return;
    case 'upload': if (!el.files || !el.files[0]) return; E.upload(S, id, el.dataset.doc, { name: el.files[0].name, size: el.files[0].size }); el.value = ''; save(); render(); toast(T('Sent. The office checks it, usually the next school day.', 'Enviado. La oficina lo revisa, normalmente el siguiente día de clases.')); return;
    case 'sign': f = E.app(S, id); var fm = E.FORMS.filter(function (x) { return x[0] === el.dataset.form; })[0];
      dialog(LANG === 'es' ? fm[2] : fm[1], '<p>' + T('The full form is here in the real app. In this demo, type your name to sign.', 'El formulario completo aparece aquí en la aplicación real. En esta demostración, escriba su nombre para firmar.') + '</p>' + fld('sgn', T('Your full name', 'Su nombre completo'), '<input type="text" id="sgn" autocomplete="name">'), '<button class="btn main" type="button" data-act="sign-yes" data-id="' + id + '" data-form="' + fm[0] + '">' + T('Sign', 'Firmar') + '</button><button class="btn" type="button" data-act="close">' + T('Not now', 'Ahora no') + '</button>'); return;
    case 'sign-yes': if (!val('sgn').trim()) { document.getElementById('sgn').setAttribute('aria-invalid', 'true'); document.getElementById('sgn').focus(); return; } E.sign(S, id, el.dataset.form, val('sgn')); closeD(); save(); render(); return;
    // ----- office -----
    case 'fq': UI.fams.q = el.value; UI.fams.n = 40; var pos = el.selectionStart; render(); var q = document.getElementById('fq'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) { } } return;
    case 'call': var cl = E.logCall(S, id, el.dataset.v, ROLE); save(); render(); if (cl.ok) toast(el.dataset.v === 'vm' ? 'Voicemail noted on the family.' : 'Call noted on the family.'); return;
    case 'leads-check': e.preventDefault(); UI.leads = val('lds'); UI.leadsChecked = 1; render(); var lr = document.getElementById('leadsres'); if (lr) lr.scrollIntoView({ block: 'nearest' }); return;
    case 'leads-file': if (!el.files || !el.files[0]) return; var fr = new FileReader(); fr.onload = function () { UI.leads = String(fr.result).slice(0, 400000); UI.leadsChecked = 1; render(); }; fr.readAsText(el.files[0]); return;
    case 'leads-add': var li = E.importLeads(S, UI.leads == null ? leadsSample() : UI.leads, ROLE); if (li.err) { toast('This role can’t add families.'); return; } UI.leads = null; UI.leadsChecked = 0; UI.fams = { q: '', stage: 'all', grade: '', src: '', sort: 'act', n: 40 }; save(); go('#/o/families'); toast('Added ' + li.n + ' families. No emails were sent.'); return;
    case 'gs': UI.fams = { q: '', stage: el.dataset.v, grade: el.dataset.g === 'all' ? '' : el.dataset.g, src: '', sort: 'act', n: 40 }; go('#/o/families'); return;
    case 'grade-csv': var GB = E.byGrade(S); download('families-by-grade.csv', E.csv([['grade'].concat(GB.stages.map(function (k) { return STG[k][0]; })).concat(['families'])].concat(GB.rows.concat([GB.total]).map(function (x) { return [x.grade === 'all' ? 'All grades' : x.grade || 'Not sure yet'].concat(x.n).concat([x.all]); })))); E.log(S, E.STAFF[ROLE], 'Export', 'Exported families by grade and stage'); save(); return;
    case 'backf': UI.back = el.dataset.v; render(); return;
    case 'o-back': E.answerBack(S, id, el.dataset.v === 'yes', ROLE); save(); render(); toast('Saved.'); return;
    case 'back-remind': var rb = E.remindBack(S, ROLE); save(); render(); if (rb.ok) toast('Reminder sent to ' + rb.n + ' families. In this demo nothing is sent.'); return;
    case 'back-yes': case 'back-no': E.answerBack(S, id, a === 'back-yes'); save(); render(); focusMain(); return;
    case 'back-undo': var cb = E.cur(S, id); if (cb) { cb.back = null; cb.at = null; } save(); render(); focusMain(); return;
    case 'signer': e.preventDefault(); var sr = E.setSigner(S, val('sgn2'), ROLE); if (sr.err) { toast(sr.err === 'name' ? 'Please use a name only: letters and spaces.' : 'This role can’t change that.'); return; } save(); render(); toast('Emails now come from ' + sr.name + '.'); return;
    case 'fstage': UI.fams.stage = el.dataset.v; UI.fams.n = 40; render(); return;
    case 'fgrade': UI.fams.grade = el.value; render(); document.getElementById('fg').focus(); return;
    case 'fsrc': UI.fams.src = el.value; render(); document.getElementById('fsrc').focus(); return;
    case 'fsort': UI.fams.sort = el.value; render(); document.getElementById('fs').focus(); return;
    case 'fmore': UI.fams.n += 40; render(); return;
    case 'doc-open': var ap2 = E.app(S, id), dk = el.dataset.doc; E.openDoc(S, id, dk, ROLE); save(); dialog(esc(E.docName(dk)) + ' · ' + esc(cname(ap2)), '<div class="docprev">' + I('i-doc') + '<p><b>' + esc(ap2.packet.docs[dk].file ? ap2.packet.docs[dk].file.name : 'photo.jpg') + '</b><br>Sample: no real document is kept in this demo.</p></div><p class="pri-note">Opening it was logged: ' + esc(E.STAFF[ROLE]) + ', ' + fDT(S.now, 'en-US') + '.</p>', '<button class="btn" type="button" data-act="close">Close</button>'); return;
    case 'doc-ok': E.reviewDoc(S, id, el.dataset.doc, true, '', ROLE); save(); render(); toast('Accepted. The family sees it as received.'); return;
    case 'doc-again': dialog('Ask for another ' + esc(E.docName(el.dataset.doc).toLowerCase()) + '?', fld('dn', 'What to fix (the family sees this)', '<textarea id="dn">The second page is cut off. Please send a photo of the whole page.</textarea>'), '<button class="btn main" type="button" data-act="doc-again-yes" data-id="' + id + '" data-doc="' + el.dataset.doc + '">Ask the family</button><button class="btn" type="button" data-act="close">Cancel</button>'); return;
    case 'doc-again-yes': E.reviewDoc(S, id, el.dataset.doc, false, val('dn'), ROLE); closeD(); save(); render(); return;
    case 'o-accept': case 'o-decline': var or = E.respond(S, id, a === 'o-accept', E.STAFF[ROLE] + ' (by phone)'); save(); render(); if (or.next) toast('The seat went to ' + cname(or.next) + ', next on the waitlist.'); return;
    case 'note': e.preventDefault(); if (E.addNote(S, id, val('nn'), ROLE).note) { save(); render(); } return;
    case 'cap': var t2 = E.tour(S, id), v = Math.max(E.booked(S, id), Math.min(60, parseInt(el.value, 10) || 0)); t2.cap = v; save(); render(); toast('Places saved: ' + v + '.'); return;
    case 'tour-add': dialog('Add a tour date', fld('nd', 'Date', '<input type="date" id="nd" min="' + E.day(E.addDays(S.now, 1)) + '" value="' + E.day(E.addDays(S.now, 14)) + '">') + '<div class="two">' + fld('nt', 'Time', '<select id="nt"><option value="09:00">9:00 am</option><option value="10:00">10:00 am</option><option value="17:30">5:30 pm</option></select>') + fld('nc', 'Places (families)', '<input type="number" id="nc" value="8" min="1" max="60">') + '</div><label class="chk"><input type="checkbox" id="nl"><span>In Spanish</span></label>', '<button class="btn main" type="button" data-act="tour-add-yes">Add date</button><button class="btn" type="button" data-act="close">Cancel</button>'); return;
    case 'tour-add-yes': var nd = val('nd'), nt = val('nt'); if (!nd || nd <= E.day(S.now)) { document.getElementById('nd').setAttribute('aria-invalid', 'true'); return; }
      var lbl = { '09:00': '9:00 – 10:15 am', '10:00': '10:00 – 11:15 am', '17:30': '5:30 – 6:45 pm' }[nt]; S.tours.push({ id: 't' + (S.seq++), date: nd, start: nt, time: lbl, lang: checked('nl') ? 'es' : '', cap: Math.max(1, Math.min(60, parseInt(val('nc'), 10) || 12)) }); S.tours.sort(function (a, b) { return a.date < b.date ? -1 : 1; }); closeD(); save(); render(); toast('Tour date added. Families see it right away.'); return;
    case 'checkin': E.checkIn(S, id, el.checked, ROLE); save(); render(); return;
    case 'win-edit': dialog('Change the window dates', fld('wo', 'Applications open', '<input type="datetime-local" id="wo" value="' + S.cfg.open + '">') + fld('wc', 'Applications close', '<input type="datetime-local" id="wc" value="' + S.cfg.close + '">') + fld('wl', 'Public lottery', '<input type="datetime-local" id="wl" value="' + S.cfg.lottery + '">'), '<button class="btn main" type="button" data-act="win-yes">Save dates</button><button class="btn" type="button" data-act="close">Cancel</button>'); return;
    case 'win-yes': var o = val('wo'), c = val('wc'), l = val('wl'); if (!(o > S.now && c > o && l > c)) { toast('The dates must be in order, after today: open, close, lottery.'); return; } S.cfg.open = o; S.cfg.close = c; S.cfg.lottery = l; S.cfg.offers = E.at(E.day(E.addDays(l, 1)), '09:00'); E.log(S, E.STAFF[ROLE], 'Window', 'Set the window: opens ' + fDTy(o, 'en-US') + ', closes ' + fDTy(c, 'en-US') + ', lottery ' + fDTy(l, 'en-US')); closeD(); save(); render(); return;
    case 'seats': var sr = E.setSeats(S, el.dataset.g, el.value, ROLE); save(); render(); if (!sr.err) toast('Seats saved, and logged.'); return;
    case 'prio': E.movePriority(S, +el.dataset.i, +el.dataset.d, ROLE); save(); render(); return;
    case 'draw': var g = el.dataset.g, n = E.pool(S, g).length, seats = S.cfg.seats[g];
      if (n <= seats) { E.runDraw(S, g, ROLE); save(); render(); toast('Recorded: room for everyone in ' + gname(g, 'en') + '.'); return; }
      var seed = E.newSeed(); UI.seed = seed;
      dialog('Run the ' + gname(g, 'en') + ' drawing', '<p>' + n + ' applications for ' + seats + ' seats. Show this seed on the screen in the room before you press Run:</p><p class="alink" style="text-align:center"><span class="seed" style="font-size:20px">' + seed + '</span></p><p class="pri-note">Anyone with the seed and the frozen list can run it again and get the same order.</p>', '<button class="btn main" type="button" data-act="draw-yes" data-g="' + g + '">Run it</button><button class="btn" type="button" data-act="close">Not yet</button>'); return;
    case 'draw-yes': var dr = E.runDraw(S, el.dataset.g, ROLE, UI.seed); closeD(); save(); render(); if (!dr.err) toast('Drawn. ' + (E.can(ROLE, 'signoff') ? 'Sign it off to release the offers.' : 'Sarah signs it off next.')); return;
    case 'signoff': E.signOff(S, el.dataset.g, ROLE); save(); render(); toast('Signed off. The offers can go out.'); return;
    case 'recheck': var dd = S.draws[el.dataset.g], again = E.drawOrder(S, el.dataset.g, dd.seed); toast(again.order.join() === dd.order.join() && again.fp === dd.fp ? 'Same seed, same list: the same order. Checked.' : 'The order doesn’t match. Something changed: look at the audit log.'); return;
    case 'public-list': var d2 = S.draws[el.dataset.g]; download('lottery-' + el.dataset.g + '-public.csv', E.csv([['drawn', 'application', 'result']].concat(d2.order.map(function (x, i) { var a3 = E.app(S, x); return [i + 1, x, i < d2.seats ? 'seat' : 'waitlist ' + (i - d2.seats + 1)]; }))) ); return;
    case 'send-offers': var so = E.sendOffers(S, ROLE); save(); render(); toast(so.offers + ' offers and ' + so.waitlist + ' waitlist emails are on the families’ pages (sample: not sent).'); return;
    case 'toggle': E.setToggle(S, el.dataset.k, el.checked, ROLE); save(); render(); return;
    case 'range': UI.range = el.dataset.v; render(); return;
    case 'range-custom': e.preventDefault(); UI.from = val('rf'); UI.to = val('rt'); render(); return;
    case 'results-csv': var rg = range(); download('enrollment-results-counts.csv', E.resultsCsv(E.results(S, rg[0], rg[1]))); return;
    case 'adl': UI.al = { c: val('alc'), w: val('als'), p: val('alp') }; var ln = document.getElementById('aln'); if (ln) ln.textContent = E.adLink(location.href.split('#')[0] + '#/f/', UI.al.w, UI.al.c, UI.al.p); return;
    case 'copy-link': var txt = document.getElementById('aln').textContent; try { navigator.clipboard.writeText(txt).then(function () { toast('Copied.'); }, function () { toast('Select the link and copy it.'); }); } catch (x) { toast('Select the link and copy it.'); } return;
    case 'prev': UI.prev = el.dataset.v; render(); return;
    case 'export': var ids = [].slice.call(document.querySelectorAll('[data-hid]:checked')).map(function (x) { return x.dataset.hid; }); var ex = E.exportCsv(S, ids, ROLE); if (ex.n) { download('students-for-the-student-system.csv', ex.csv); save(); render(); toast('Exported ' + ex.n + '. Documents stay here.'); } else toast('Pick at least one student.'); return;
    case 'audit-k': UI.audit = el.dataset.v; render(); return;
    case 'audit-csv': download('audit-log.csv', E.csv([['when', 'who', 'kind', 'what']].concat(S.audit.slice().sort(function (x, y) { return x.at < y.at ? -1 : 1; }).map(function (x) { return [x.at.replace('T', ' '), x.who, x.kind, x.text]; })))); E.log(S, E.STAFF[ROLE], 'Hand-off', 'Exported the audit log'); save(); return;
  }
}
function ckG() { var d = document.getElementById('sd'), s = document.getElementById('sg'); if (!d || !s) return; document.getElementById('gck').outerHTML = gcheck(d.value, s.value); }

document.addEventListener('click', function (e) {
  var l = e.target.closest('.lang [data-lang]'); if (l) { LANG = l.dataset.lang; save(); render(); var b = document.querySelector('[data-lang="' + LANG + '"]'); if (b) b.focus(); return; }
  var el = e.target.closest('[data-act]'); if (!el) return;
  if (el.tagName === 'SELECT' || el.tagName === 'FORM' || (el.tagName === 'INPUT' && el.type !== 'button') || el.tagName === 'TEXTAREA') return;
  if (el.dataset.act === 'sibling') { if (S.drafts) delete S.drafts[S.me]; return; }
  e.preventDefault(); act(el, e);
});
document.addEventListener('change', function (e) { var el = e.target.closest('[data-act]'); if (el && (el.tagName === 'SELECT' || el.tagName === 'INPUT')) { if (el.type === 'search' || el.id === 'alc') return; act(el, e); } });
document.addEventListener('input', function (e) { var el = e.target; if (el.dataset && (el.dataset.act === 'fq' || el.id === 'alc')) { clearTimeout(UI.qt); UI.qt = setTimeout(function () { act(el, e); }, el.id === 'alc' ? 0 : 180); } });
document.addEventListener('submit', function (e) { var el = e.target.closest('[data-act]'); if (el) act(el, e); });
document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.querySelector('#dlg .modal')) closeD(); });
window.addEventListener('hashchange', function () { UI.err = ''; UI.full = null; UI.changeTour = false; render(); focusMain(); });

// Erik, 6 Dec 2026: the demo opens as Sarah, the director, on Today; links into a family page still open as the family
function director() { var p0 = E.staffBy(S, 'role', 'director'); return p0 ? p0.id : null; }
function office() { var p1 = E.staffBy(S, 'role', 'office'); return p1 ? p1.id : null; }
function first() { return TOURS_MODE ? office() : director(); }   // tour season is the office's time of year
if (!load()) { start(WANT); S.session = first(); save(); }
if (!/^#\/[fo]\//.test(location.hash)) { if (!S.session) S.session = first(); save(); location.replace(TOURS_MODE ? '#/f/interest' : '#/o/today'); }
if (location.hash.indexOf('#/o/') === 0 && !S.session) { if (!/signin/.test(location.hash)) S.session = first(); }
render();
