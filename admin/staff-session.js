/* How long a staff sign-in lasts, and "Sign out everywhere".

   The browser keeps a long-lived pass (Firebase's refresh token) so staff
   stay signed in. It never runs out by itself, and it carries the "used the
   6-digit code" mark with it: a copy stolen from a device would open the
   records with no password and no code. So the database and photo rules
   (isAdmin() in firestore.rules and storage.rules) only count a sign-in
   when the password and code were typed

     1. less than SESSION_HOURS ago, and
     2. after the last "Sign out everywhere" (/staffSecurity/sessions).

   The rules are the lock. This file is the manners: it signs the page out
   on the same two conditions and says why, instead of leaving a dashboard
   full of "permission denied". Every staff page loads it and calls
   StaffSession.start(auth, db) once Firebase is set up.

   SESSION_HOURS must match the 12 in both rules files. */
(function () {
    'use strict';

    const SESSION_HOURS = 12;
    const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;
    const WARN_MS = 15 * 60 * 1000;
    const NOTE_KEY = 'staffSessionEnded';
    const CUTOFF_DOC = 'staffSecurity/sessions';

    const MESSAGES = {
        expired: 'For safety, the dashboard asks for a fresh sign-in every ' + SESSION_HOURS +
            ' hours. Sign in again with your password and 6-digit code.',
        everywhere: 'Every device was signed out with "Sign out everywhere". Sign in again with your password and 6-digit code.'
    };

    let auth = null;
    let db = null;
    let onWarn = null;
    let signedInAtMs = null;   // when the password and code were last typed
    let watchedUid = null;
    let stopCutoff = null;
    let endTimer = null;
    let warnTimer = null;
    let ending = false;

    function clearTimers() {
        clearTimeout(endTimer);
        clearTimeout(warnTimer);
        endTimer = warnTimer = null;
    }

    function stopWatching() {
        clearTimers();
        if (stopCutoff) stopCutoff();
        stopCutoff = null;
        watchedUid = null;
        signedInAtMs = null;
    }

    function endsAt() {
        return signedInAtMs === null ? null : signedInAtMs + SESSION_MS;
    }

    function clock(ms) {
        return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    }

    /* Sign out, then reload: the reload clears the customer details the page
       still holds in memory (see logout() in dashboard.js), and the note left
       in sessionStorage is shown by showNote() on the page that comes back. */
    function end(reason) {
        if (ending) return;
        ending = true;
        stopWatching();
        try { sessionStorage.setItem(NOTE_KEY, reason); } catch (_) {}
        auth.signOut().catch(() => {}).finally(() => window.location.reload());
    }

    // setTimeout tops out near 24.8 days and sleeps with the iPad, so the
    // timers are only a convenience: check() runs again whenever the page
    // comes back into view.
    function check() {
        if (ending || signedInAtMs === null) return;
        clearTimers();
        const left = endsAt() - Date.now();
        if (left <= 0) {
            end('expired');
            return;
        }
        endTimer = setTimeout(check, Math.min(left, 60 * 60 * 1000));
        if (left > WARN_MS) {
            warnTimer = setTimeout(warn, left - WARN_MS);
        }
    }

    function warn() {
        if (ending || signedInAtMs === null || !onWarn) return;
        onWarn('This sign-in runs out at ' + clock(endsAt()) +
            '. Finish what you are doing, then log out and sign in again.');
    }

    function watchCutoff(uid) {
        if (watchedUid === uid && stopCutoff) return;
        if (stopCutoff) stopCutoff();
        watchedUid = uid;
        stopCutoff = db.doc(CUTOFF_DOC).onSnapshot((snap) => {
            // A pending local write has no server time yet; the confirmed
            // snapshot follows.
            const validAfter = snap.exists ? snap.get('validAfter') : null;
            if (!validAfter || typeof validAfter.toMillis !== 'function') return;
            if (signedInAtMs !== null && validAfter.toMillis() > signedInAtMs) end('everywhere');
        }, () => {
            // Refused for an account without the staff claims or the code.
            // Those see no records anyway, so there is nothing to cut off.
        });
    }

    // Runs at sign-in, at each hourly renewal, and after the password is
    // typed again (which moves auth_time forward, as it should).
    async function onToken(user) {
        if (ending) return;
        if (!user) {
            stopWatching();
            return;
        }
        let authTime;
        try {
            const token = await user.getIdTokenResult();
            authTime = Number(token.claims && token.claims.auth_time);
        } catch (error) {
            console.warn('Could not read the sign-in time:', error);
            return;
        }
        if (!auth.currentUser || auth.currentUser.uid !== user.uid) return;
        if (!authTime) return;
        signedInAtMs = authTime * 1000;
        check();
        if (signedInAtMs !== null && !ending) watchCutoff(user.uid);
    }

    function start(firebaseAuth, firestore, options) {
        if (auth) return;
        auth = firebaseAuth;
        db = firestore;
        onWarn = (options && options.onWarn) || null;
        auth.onIdTokenChanged(onToken);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) check();
        });
        window.addEventListener('focus', check);
    }

    /* Cut off every device now, this one included. The rules accept only
       the server's own "now" here, so it can never be moved back. */
    async function signOutEverywhere() {
        if (!auth || !auth.currentUser) throw new Error('Not signed in.');
        await db.doc(CUTOFF_DOC).set({
            validAfter: firebase.firestore.FieldValue.serverTimestamp()
        });
        end('everywhere');
    }

    // After the reload: say why the page is back at the sign-in screen.
    function showNote() {
        let reason = null;
        try {
            reason = sessionStorage.getItem(NOTE_KEY);
            sessionStorage.removeItem(NOTE_KEY);
        } catch (_) {}
        const message = reason && MESSAGES[reason];
        if (!message) return;

        const loginError = document.getElementById('login-error');
        if (loginError) {
            loginError.textContent = message;
            loginError.classList.remove('hidden');
            return;
        }
        // The intake, label and text pages have a "sign in first" panel.
        const gate = document.querySelector('.gate');
        if (gate) {
            const note = document.createElement('p');
            note.className = 'step__lede';
            note.style.marginInline = 'auto';
            note.style.fontWeight = '600';
            note.textContent = message;
            const button = gate.querySelector('a.btn');
            gate.insertBefore(note, button);
        }
    }

    window.StaffSession = { SESSION_HOURS, start, signOutEverywhere, endsAt };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showNote);
    else showNote();
})();
