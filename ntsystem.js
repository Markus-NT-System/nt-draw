'use strict';
/* ===== Publicering till NT System (Ritningsbanken) =====
   NT Draw pratar direkt med NT Systems databas (Supabase) med den inloggade användarens eget konto.
   Ingen tjänstenyckel finns i programmet: databasen avgör själv vem som får publicera (bara admin).

   Flöde:
   1. Logga in med e-post och lösenord (samma konto som i NT System). Lösenordet sparas aldrig.
      Bara inloggningens förnyelsenyckel sparas, krypterad med Windows (safeStorage), så att man slipper logga in varje gång.
   2. planer_drawing_publicera_forbered(nr) visar vad som kommer att hända: ny ritning eller ny version, nästa versionsnummer,
      ändrad benämning/dimension och öppna ändringsförslag.
   3. PDF, PNG och JSON laddas upp till {mapp}/v{nästa}.pdf|png|json i den privata lagringen planer-drawings.
   4. planer_drawing_publicera_ntdraw(...) sparar versionen i en enda transaktion.
      Misslyckas det tas de uppladdade filerna bort igen, så att samma versionsnummer kan användas nästa gång. */

const { safeStorage } = require('electron');

// NT Systems databas. Den publika nyckeln (anon) är inte hemlig: den finns i NT Systems webbapp och ger inga rättigheter utan inloggning.
const NT_URL = 'https://ttyrgjjlvldcunaglket.supabase.co';
const NT_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR0eXJnampsdmxkY3VuYWdsa2V0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAwNzY3ODMsImV4cCI6MjA3NTY1Mjc4M30.fbSGoYJw20RTDmj1KZ_GVi6HtW0_5-nCuJZ5Mx3Azd0';
const BUCKET = 'planer-drawings';

function createNtSystem({ readSettings, writeSettings }) {
  let ses = null; // { access, refresh, expiresAt, email }

  const configured = () => !!NT_ANON_KEY;

  // ---- Inloggningen sparas krypterad per Windows-användare ----
  function persist() {
    const s = readSettings();
    if (ses && ses.refresh && safeStorage.isEncryptionAvailable()) {
      s.ntSystem = { email: ses.email, refresh: safeStorage.encryptString(ses.refresh).toString('base64') };
    } else {
      delete s.ntSystem;
    }
    writeSettings(s);
  }
  function restore() {
    if (ses) return;
    const s = readSettings().ntSystem;
    if (!s || !s.refresh || !safeStorage.isEncryptionAvailable()) return;
    try { ses = { access: null, refresh: safeStorage.decryptString(Buffer.from(s.refresh, 'base64')), expiresAt: 0, email: s.email || '' }; }
    catch (e) { ses = null; }
  }

  async function auth(grant, body) {
    const r = await fetch(NT_URL + '/auth/v1/token?grant_type=' + grant, {
      method: 'POST', headers: { apikey: NT_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      const msg = j.error_description || j.msg || j.message || ('HTTP ' + r.status);
      const e = new Error(/invalid login|invalid_grant|credentials/i.test(msg) ? 'Fel e-post eller lösenord.' : 'Inloggningen misslyckades: ' + msg);
      e.needLogin = true; throw e;
    }
    ses = { access: j.access_token, refresh: j.refresh_token, expiresAt: Date.now() + (j.expires_in || 3600) * 1000, email: (j.user && j.user.email) || (ses && ses.email) || '' };
    persist();
  }

  async function token() {
    restore();
    if (!ses) { const e = new Error('Logga in i NT System först.'); e.needLogin = true; throw e; }
    if (ses.access && ses.expiresAt - Date.now() > 60000) return ses.access;
    try { await auth('refresh_token', { refresh_token: ses.refresh }); }
    catch (e) { ses = null; persist(); const x = new Error('Inloggningen har gått ut. Logga in igen.'); x.needLogin = true; throw x; }
    return ses.access;
  }

  // PostgREST- och lagringsfel har { message, code }. Behörighetsfel (42501) blir ett begripligt meddelande.
  async function fel(r) {
    const j = await r.json().catch(() => ({}));
    const msg = j.message || j.error || j.msg || ('HTTP ' + r.status);
    if (j.code === '42501' || r.status === 401) return new Error('NT System nekade: bara admin får publicera ritningar (' + msg + ').');
    if (/already exists/i.test(msg)) return new Error('Filen finns redan i NT System. Någon har troligen publicerat samtidigt. Försök igen.');
    return new Error(msg);
  }

  async function rpc(name, args) {
    const r = await fetch(NT_URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: NT_ANON_KEY, Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' },
      body: JSON.stringify(args)
    });
    if (!r.ok) throw await fel(r);
    return r.json();
  }

  async function upload(p, buf, type) {
    const r = await fetch(NT_URL + '/storage/v1/object/' + BUCKET + '/' + p.split('/').map(encodeURIComponent).join('/'), {
      method: 'POST',
      headers: { apikey: NT_ANON_KEY, Authorization: 'Bearer ' + await token(), 'Content-Type': type, 'x-upsert': 'false' },
      body: buf
    });
    if (!r.ok) throw await fel(r);
  }

  async function remove(paths) {
    if (!paths.length) return;
    try {
      await fetch(NT_URL + '/storage/v1/object/' + BUCKET, {
        method: 'DELETE',
        headers: { apikey: NT_ANON_KEY, Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: paths })
      });
    } catch (e) { /* städningen är bara ett försök; databasen pekar ändå inte på filerna */ }
  }

  return {
    configured,
    status() { restore(); return { configured: configured(), loggedIn: !!ses, email: ses ? ses.email : '' }; },
    async login(email, password) {
      if (!configured()) throw new Error('Kopplingen till NT System är inte inställd i den här versionen av NT Draw.');
      await auth('password', { email: String(email || '').trim(), password: String(password || '') });
      return { email: ses.email };
    },
    async logout() {
      restore();
      if (ses && ses.access) {
        try { await fetch(NT_URL + '/auth/v1/logout', { method: 'POST', headers: { apikey: NT_ANON_KEY, Authorization: 'Bearer ' + ses.access } }); } catch (e) { /* utan nät */ }
      }
      ses = null; persist();
    },
    prepare: (nr) => rpc('planer_drawing_publicera_forbered', { p_drawing_number: nr }),

    /* Laddar upp filerna och sparar versionen. f = svaret från prepare (hämtas på nytt här, så att versionsnumret är aktuellt).
       expectedVersion = det nummer användaren såg i dialogen. Har någon annan hunnit före avbryts det. */
    async publish({ nr, profil, benamning, dimension, ntdrawId, rev, kommentar, forslag, expectedVersion, pdf, png, json }) {
      const f = await rpc('planer_drawing_publicera_forbered', { p_drawing_number: nr });
      if (expectedVersion != null && f.nasta_version !== expectedVersion) {
        throw new Error('Ritningen har ändrats i NT System medan dialogen var öppen (nu v' + f.current_version + '). Försök igen.');
      }
      const base = f.mapp + '/v' + f.nasta_version;
      const paths = { pdf: base + '.pdf', png: base + '.png', json: base + '.json' };
      const uppladdade = [];
      try {
        await upload(paths.pdf, pdf, 'application/pdf'); uppladdade.push(paths.pdf);
        await upload(paths.png, png, 'image/png'); uppladdade.push(paths.png);
        await upload(paths.json, json, 'application/json'); uppladdade.push(paths.json);
        return await rpc('planer_drawing_publicera_ntdraw', {
          p_drawing_number: nr, p_profil: profil || null, p_benamning: benamning || null, p_dimension: dimension || null,
          p_ntdraw_id: ntdrawId, p_ntdraw_rev: rev,
          p_pdf_path: paths.pdf, p_preview_path: paths.png, p_json_path: paths.json,
          p_kommentar: kommentar || null, p_forslag: forslag && forslag.length ? forslag : null
        });
      } catch (e) {
        await remove(uppladdade);
        throw e;
      }
    }
  };
}

module.exports = { createNtSystem };
