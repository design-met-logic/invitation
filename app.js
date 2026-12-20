{
  const cfg = window.WEDDING_CONFIG || {};
  const $ = id => document.getElementById(id);
  const opening = $("opening"), film = $("film"), video = $("video"), rsvp = $("rsvp");
  const music = $("music"), form = $("form"), sheet = $("sheet");
  const params = new URLSearchParams(location.search);
  const DEMO = params.has("demo") || cfg.demo === true; // ?demo shows the confirmation without saving
  const MUSIC_VOLUME = 0.55;                    // RSVP music sits a little under the film's level

  /* ---------------- music (Web Audio so fades also work on iPhone) ---------------- */
  let ctx = null, gain = null;
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC || ctx) return;
      ctx = new AC();
      gain = ctx.createGain();
      gain.gain.value = 0;
      ctx.createMediaElementSource(music).connect(gain).connect(ctx.destination);
      // play silently once inside the tap so the browser allows it later
      music.play().then(() => { music.pause(); music.currentTime = 0; }).catch(() => {});
    } catch (e) { ctx = null; }
  }
  function startMusic() {
    if (!ctx) return;
    musicStarted = true;
    ctx.resume && ctx.resume();
    music.currentTime = 0;
    music.play().catch(() => {});
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(MUSIC_VOLUME, t + 2.5);
  }
  // when the track finishes, it begins again softly so the page is never silent
  // (unless the guest has paused it)
  music.addEventListener("ended", () => { if (ctx && !rsvp.hidden && !userPaused) startMusic(); });

  /* ---------------- pause / play: a tap anywhere (film first, then the RSVP music) ---------------- */
  const flash = $("ppFlash"), ppStatus = $("ppStatus");
  let userPaused = false, musicStarted = false, flashTimer = 0;
  function setPP(paused) {
    userPaused = paused;
    // show a soft pause / play mark in the middle, then let it fade away
    flash.classList.toggle("is-paused", paused);
    flash.classList.remove("on"); void flash.offsetWidth; flash.classList.add("on");
    clearTimeout(flashTimer); flashTimer = setTimeout(() => flash.classList.remove("on"), 900);
    ppStatus.textContent = paused ? "Paused" : "Playing";
  }
  function togglePlayback() {
    if (!rsvpShown) {                           // the film is on screen
      if (video.paused) { video.play().catch(() => {}); setPP(false); }
      else { video.pause(); setPP(true); }
    } else if (ctx) {                           // the RSVP music
      if (userPaused) {
        setPP(false);
        if (!musicStarted || music.ended) startMusic();
        else { ctx.resume && ctx.resume(); music.play().catch(() => {}); }
      } else { music.pause(); setPP(true); }
    }
  }
  // film: any tap except "Skip to RSVP"
  film.addEventListener("click", e => { if (!e.target.closest("button")) togglePlayback(); });
  // RSVP: taps on the open paper only, never on the form or the thank-you note
  rsvp.addEventListener("click", e => {
    if (e.target.closest("form, .thanks, a, button, input, select, textarea, label")) return;
    if (window.getSelection && String(window.getSelection())) return;   // selecting text, not tapping
    togglePlayback();
  });
  // keyboard: the space bar does the same, unless typing in the form
  document.addEventListener("keydown", e => {
    if (e.key !== " " || (!opening.hidden && !opening.classList.contains("leaving"))) return;
    if (e.target.closest && e.target.closest("form, button, a, input, select, textarea")) return;
    e.preventDefault(); togglePlayback();
  });

  /* ---------------- flow: opening -> film -> RSVP ---------------- */
  function playFilm() {
    unlockAudio();
    opening.classList.add("leaving");
    film.hidden = false;
    video.muted = false;
    video.play().then(() => film.classList.add("playing")).catch(() => {
      // sound blocked: play muted rather than not at all
      video.muted = true;
      video.play().then(() => film.classList.add("playing")).catch(showRsvp);
    });
    setTimeout(() => (opening.hidden = true), 1300);
  }

  let rsvpShown = false;
  function showRsvp(fromFilm) {
    if (rsvpShown) return;
    rsvpShown = true;
    opening.hidden = true;
    rsvp.hidden = false;
    if (fromFilm !== true && !video.paused) {
      // skipped: fade the film's sound out under the dissolve
      const v0 = video.volume, t0 = performance.now();
      const step = now => {
        const k = Math.min(1, (now - t0) / 1500);
        video.volume = v0 * (1 - k);
        if (k < 1) requestAnimationFrame(step); else video.pause();
      };
      requestAnimationFrame(step);
    }
    if (ctx && !userPaused) startMusic();     // stays quiet if the guest paused the film
    requestAnimationFrame(() => requestAnimationFrame(() => rsvp.classList.add("shown")));
    setTimeout(() => { film.hidden = true; }, 2200);
  }

  $("openBtn").addEventListener("click", playFilm);
  $("skipBtn").addEventListener("click", () => showRsvp(false));
  // start the dissolve on the held Dress Code frame, just before the film ends
  video.addEventListener("timeupdate", () => {
    if (video.duration && video.currentTime >= video.duration - 0.35) showRsvp(true);
  });
  video.addEventListener("ended", () => showRsvp(true));

  // a direct link (…/#rsvp) opens straight on the RSVP page
  if (location.hash === "#rsvp" || params.has("rsvp")) {
    opening.hidden = true;
    rsvpShown = true;
    rsvp.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => rsvp.classList.add("shown")));
  }

  /* ---------------- the form ---------------- */
  const guests = $("guests");
  const max = Math.max(1, Math.min(20, cfg.maxGuests || 6));
  for (let i = 1; i <= max; i++) {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = i === 1 ? "1 (just me)" : String(i);
    guests.appendChild(o);
  }

  const acceptOnly = $("acceptOnly");
  const attending = () => (form.attending.value === "yes" ? true : form.attending.value === "no" ? false : null);
  form.addEventListener("change", e => {
    if (e.target.name === "attending") {
      acceptOnly.classList.toggle("closed", attending() === false);
      setErr("errAttend", false);
    }
    if (e.target === guests) setErr("errGuests", false, guests);
  });
  $("fullName").addEventListener("input", () => setErr("errName", false, $("fullName")));

  function setErr(id, on, el) {
    $(id).hidden = !on;
    const f = (el || $(id)).closest(".field");
    if (f) f.classList.toggle("invalid", on);
  }

  const sendBtn = $("sendBtn"), errSend = $("errSend");
  let sending = false;

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (sending) return;
    errSend.hidden = true;

    const name = $("fullName").value.trim().replace(/\s+/g, " ");
    const att = attending();
    const count = parseInt(guests.value, 10);
    let firstBad = null;
    if (!name) { setErr("errName", true, $("fullName")); firstBad = firstBad || $("fullName"); }
    if (att === null) { setErr("errAttend", true); firstBad = firstBad || $("attYes"); }
    if (att === true && !(count >= 1 && count <= max)) { setErr("errGuests", true, guests); firstBad = firstBad || guests; }
    if (firstBad) { firstBad.focus({ preventScroll: true }); firstBad.scrollIntoView({ block: "center", behavior: "smooth" }); return; }

    if ($("website").value) { showThanks(att); return; } // a bot: pretend, save nothing

    const row = {
      full_name: name,
      attending: att,
      guest_count: att ? count : 0,                       // includes the person replying
      dietary_requirements: att ? ($("dietary").value.trim() || null) : null,
      message: $("note").value.trim() || null
    };

    sending = true;
    sendBtn.disabled = true;
    sendBtn.textContent = "Sending…";
    try {
      if (!DEMO) await save(row);
      showThanks(att);
    } catch (err) {
      errSend.textContent = err && err.userMessage ||
        "We couldn’t send your reply just now. Please check your connection and try again.";
      errSend.hidden = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Send RSVP";
    } finally {
      sending = false;
    }
  });

  async function save(row) {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      const e = new Error("not configured");
      e.userMessage = "Replies aren’t open just yet. Please try again a little later.";
      throw e;
    }
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/rest/v1/" + encodeURIComponent(cfg.table || "rsvps"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.supabaseAnonKey,
        Authorization: "Bearer " + cfg.supabaseAnonKey,
        Prefer: "return=minimal"   // guests can add a reply but never read any back
      },
      body: JSON.stringify(row)
    });
    if (!res.ok) throw new Error("save failed " + res.status);
  }

  function showThanks(att) {
    form.classList.add("form-done");
    setTimeout(() => {
      form.hidden = true;
      $("thanksText").textContent = att
        ? "Your reply has been received. We look forward to celebrating with you."
        : "Your reply has been received. You will be dearly missed, and we thank you for letting us know.";
      $("thanks").hidden = false;
      sheet.scrollTo({ top: 0, behavior: "smooth" });
      $("thanks").focus({ preventScroll: true });
      form.reset();
    }, 800);
  }
}
