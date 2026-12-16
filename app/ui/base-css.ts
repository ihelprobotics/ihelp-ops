// The shell every screen shares: tokens, page frame, headings, lists, controls.
//
// No CSS framework. Plain CSS in one place, because two copies of a row style
// drift into two slightly different versions of the same product.
//
// The look is deliberately quiet. This is a tool people open twenty times a day
// to answer one question — where is the work — and a screen that decorates that
// answer gets in its way. So: a paper-white ground, white cards, hairline
// separators, one accent, and type doing the hierarchy.
//
// The structure borrows from iOS grouped lists, and not for fashion. That
// pattern is the most-practised reading surface most people own: a large title
// telling you where you are, sections with a plain-language header, rows of a
// consistent height with the label left and the value right, and a separator
// that starts where the text starts. Nobody has to learn it.
//
// Three rules hold throughout:
//
//   Anything you can touch is at least 44px tall. Below that, phones and
//   trackpads both start missing.
//
//   Every colour comes from a token. A literal in a component is a colour that
//   cannot be changed anywhere.
//
//   Motion is 150ms and only on things you pressed, and it stops entirely when
//   the reader has asked for less of it.
//
// The palette commits to light. This product had a dark terminal look; the
// team asked for the opposite, so it is one well-made theme rather than two
// half-made ones — every surface and every colour is painted explicitly.

export const BASE_CSS = `
  :root {
    --ground:     #F5F5F7;
    --surface:    #FFFFFF;
    --sunken:     #FAFAFA;
    --line:       #E4E4E9;
    --line-soft:  #EFEFF3;

    --ink:        #1D1D1F;
    --ink-2:      #6E6E73;
    --ink-3:      #A0A0A6;

    /* Deep teal. The dark product was teal; this is the same idea grown up —
       enough contrast to sit on white as a link, quiet enough not to shout. */
    --accent:     #12736C;
    --accent-ink: #0B534E;
    --accent-bg:  #EAF4F2;
    --evergreen: #173b37;
    --evergreen-deep: #0d2b28;
    --mint: #cbeadd;

    --amber:      #8A5A12;
    --amber-bg:   #FDF4E6;
    --danger:     #B3261E;
    --danger-bg:  #FCEEED;

    --radius:     12px;
    --radius-sm:  9px;
    --shadow:     0 1px 2px rgba(0,0,0,.04), 0 1px 1px rgba(0,0,0,.03);

    --font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto,
            "Helvetica Neue", Arial, sans-serif;
    --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  }

  * { box-sizing: border-box; }

  html { -webkit-text-size-adjust: 100%; }

  body {
    margin: 0;
    background: var(--ground);
    color: var(--ink);
    font-family: var(--font);
    font-size: 15px;
    line-height: 1.47;
    letter-spacing: -.01em;
    -webkit-font-smoothing: antialiased;
    -webkit-tap-highlight-color: transparent;
  }

  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }

  /* ---- page frame -------------------------------------------------- */
  .wrap { max-width: 760px; margin: 0 auto; padding: 28px 20px 72px; }

  .top { display: flex; align-items: flex-start; gap: 16px; margin-bottom: 22px; }
  .top > div:first-child { min-width: 0; }

  h1 {
    font-size: 30px; line-height: 1.12; font-weight: 700; letter-spacing: -.028em;
    margin: 0 0 2px; text-wrap: balance;
  }
  .sub { color: var(--ink-2); margin: 0; font-size: 13px; }

  /* Section headers: plain language, not shouted. */
  h2 {
    font-size: 13px; font-weight: 600; color: var(--ink-2);
    letter-spacing: -.005em; margin: 26px 0 8px; padding: 0 4px;
  }

  .who { margin-left: auto; text-align: right; font-size: 13px; flex: none; }
  .who b { display: block; font-weight: 600; }
  .who span { color: var(--ink-2); font-size: 12px; }
  .warn { color: var(--amber); font-style: normal; }

  /* Shared dashboard header and navigation. */
  .wrap.portal-page { max-width: 1260px; padding: 22px 28px 72px; }
  .portal-header { margin-bottom: 24px; }
  .portal-site-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    position: relative; align-items: center;
    gap: 20px; margin-bottom: 18px; min-height: 44px; }
  .portal-wordmark { color: var(--evergreen); font-size: 19px; font-weight: 750;
    letter-spacing: -.035em; white-space: nowrap; }
  .portal-hero { display: flex; align-items: center; justify-content: space-between; gap: 20px;
    padding: 28px 32px; border-radius: 16px;
    background: linear-gradient(108deg, var(--evergreen), var(--evergreen-deep)); color: var(--surface); }
  .portal-heading { min-width: 0; overflow-wrap: anywhere; }
  .portal-hero h1 { font-size: clamp(29px, 4vw, 42px); line-height: 1.12; margin: 0; }
  .portal-hero .portal-description { margin: 8px 0 0; color: var(--mint); }
  .portal-back { display: inline-flex; align-items: center; min-height: 44px; color: var(--mint); }
  .portal-hero :focus-visible { outline-color: var(--mint); }
  .portal-hero-badge { display: inline-block; background: #ffffff18; color: var(--mint);
    border-radius: var(--radius-sm); padding: 8px 12px; }
  .portal-page .card { border-radius: 14px; border: 1px solid var(--line); }
  .attention-reviews { margin-top: 12px; border-top: 1px solid var(--line-soft); }
  .attention-reviews summary { cursor: pointer; min-height: 44px; padding-block: 10px; color: var(--accent-ink); font-weight: 650; }
  .attention-reviews a { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 3px 8px;
    min-height: 44px; overflow-wrap: anywhere; }
  .attention-reviews small { color: var(--ink-2); }
  .nav-with-account { display: contents; }
  .portal-site-row > .account-menu, .nav-with-account > .account-menu { grid-column: 3; justify-self: end; }
  .portal-desktop-nav { display: flex; align-items: center; gap: 2px; padding: 4px;
    background: #e9edec; border-radius: 12px; }
  .portal-desktop-nav a, .mobile-nav-links a { display: flex; align-items: center; min-height: 44px;
    padding: 6px 10px; border-radius: 8px; color: var(--evergreen); font-size: 13px; font-weight: 600; }
  .portal-desktop-nav a { white-space: nowrap; }
  .portal-desktop-nav a:hover, .mobile-nav-links a:hover { background: var(--surface); text-decoration: none; }
  .portal-desktop-nav a[aria-current], .mobile-nav-links a[aria-current] { background: var(--accent-bg);
    color: var(--accent-ink); box-shadow: inset 0 0 0 1px #c3dad5; }
  .portal-menu-trigger { display: flex; align-items: center; gap: 8px; min-height: 44px;
    padding: 6px 10px; list-style: none; cursor: pointer; border: 1px solid var(--line);
    border-radius: 10px; background: var(--surface); color: var(--evergreen); font-size: 13px; font-weight: 650; }
  .portal-menu-trigger::-webkit-details-marker { display: none; }
  .portal-menu-trigger:hover, details[open] > .portal-menu-trigger { background: var(--accent-bg); }
  .menu-chevron { width: 7px; height: 7px; border: solid currentColor; border-width: 0 1.5px 1.5px 0;
    transform: translateY(-2px) rotate(45deg); }
  details[open] > .portal-menu-trigger .menu-chevron { transform: translateY(2px) rotate(225deg); }
  .account-menu { position: relative; flex: none; font-size: 13px; }
  .account-avatar { display: inline-grid; place-items: center; width: 26px; height: 26px;
    border-radius: 50%; background: var(--mint); color: var(--evergreen-deep); }
  .account-content, .mobile-nav-links { position: absolute; z-index: 10; inset-block-start: calc(100% + 8px);
    inset-inline-end: 0; padding: 12px; border: 1px solid var(--line); border-radius: 14px;
    background: var(--surface); color: var(--ink); box-shadow: 0 12px 28px #0d2b2826; }
  .account-content { width: max-content; min-width: 220px; max-width: min(290px, calc(100vw - 28px)); }
  .account-identity { display: grid; justify-items: start; gap: 6px; padding: 4px 3px 12px;
    overflow-wrap: anywhere; border-bottom: 1px solid var(--line); }
  .account-role { border-radius: 99px; padding: 2px 8px; color: var(--accent-ink);
    background: var(--accent-bg); font-size: 12px; }
  .account-content form { margin: 8px 0 0; }
  .account-menu .account-sign-out { display: flex; align-items: center; justify-content: space-between; gap: 8px;
    width: 100%; min-height: 44px; padding: 8px 10px; border: 1px solid var(--accent-bg);
    border-radius: 8px; color: var(--accent-ink); background: var(--accent-bg); font: inherit;
    font-weight: 650; cursor: pointer; }
  .account-menu .account-sign-out:hover { border-color: var(--accent); }
  .mobile-navigation { display: none; }
  .menu-lines { width: 14px; height: 11px; border-block: 1.5px solid currentColor; display: grid; align-items: center; }
  .menu-lines::before { content: ""; border-top: 1.5px solid currentColor; }
  @media (max-width: 1020px) {
    .portal-site-row { grid-template-columns: minmax(0, 1fr) auto auto; }
    .portal-desktop-nav { display: none; }
    .mobile-navigation { display: block; grid-column: 2; }
    .mobile-nav-links { z-index: 11; width: min(320px, 100%); display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; }
    .mobile-nav-links p { grid-column: 1 / -1; margin: 0 0 5px; padding: 4px 8px 8px;
      border-bottom: 1px solid var(--line); color: var(--ink-2); font-size: 13px; }
  }
  @media (max-width: 640px) {
    .wrap.portal-page { padding: 16px 14px 60px; }
    .portal-site-row { gap: 8px; margin-bottom: 14px; }
    .portal-hero { align-items: flex-start; flex-direction: column; gap: 12px; padding: 22px 18px; }
    .portal-menu-trigger { gap: 6px; padding-inline: 8px; }
    .account-avatar { width: 22px; height: 22px; }
    .top { flex-wrap: wrap; }
  }

  /* ---- grouped list cards ------------------------------------------ */
  .card {
    background: var(--surface); border-radius: var(--radius);
    box-shadow: var(--shadow); padding: 14px 16px; overflow: hidden;
  }
  .card + .card { margin-top: 10px; }

  /* A row inside a card. The separator starts where the text does, which is
     what stops a list of rows reading as a table. */
  .row {
    display: flex; gap: 12px; align-items: baseline;
    padding: 11px 0; min-height: 44px; border-top: 1px solid var(--line-soft);
    font-size: 15px;
  }
  .row:first-child { border-top: 0; }
  .row .when { flex: 0 0 150px; color: var(--ink-2); font-size: 13px; }
  .row .what { flex: 1; min-width: 0; }
  .row .st { flex: 0 0 auto; font-size: 13px; font-weight: 500; }
  .st.approved, .st.success { color: var(--accent); }
  .st.pending { color: var(--amber); }
  .st.rejected, .st.cancelled { color: var(--ink-3); }

  /* ---- type helpers ------------------------------------------------ */
  .muted { color: var(--ink-2); }
  .small { font-size: 13px; }
  .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .body { white-space: pre-wrap; font-size: 15px; color: var(--ink); margin: 6px 0 0; }

  /* ---- numbers ----------------------------------------------------- */
  .nums { display: flex; gap: 30px; flex-wrap: wrap; }
  .num b {
    display: block; font-size: 26px; font-weight: 600; letter-spacing: -.02em;
    font-variant-numeric: tabular-nums; color: var(--ink);
  }
  .num span { font-size: 12px; color: var(--ink-2); }
  .pct { color: var(--accent); }
  .amber { color: var(--amber); }

  /* ---- progress ---------------------------------------------------- */
  .bar {
    height: 6px; background: var(--line); border-radius: 3px;
    margin: 8px 0 6px; overflow: hidden;
  }
  .bar i { display: block; height: 100%; background: var(--accent); border-radius: 3px; }

  /* ---- badges ------------------------------------------------------ */
  .tag {
    display: inline-block; font-size: 12px; font-weight: 500; color: var(--ink-2);
    background: rgba(118,118,128,.09); border-radius: 100px; padding: 2px 9px;
    white-space: nowrap;
  }
  .tag.on { background: var(--accent-bg); color: var(--accent); }
  .tag.away { background: var(--amber-bg); color: var(--amber); }

  /* ---- controls ---------------------------------------------------- */
  button { font-family: inherit; }

  .go {
    background: var(--accent); color: #fff; border: 0; border-radius: var(--radius-sm);
    padding: 10px 18px; min-height: 40px; font-size: 15px; font-weight: 600;
    cursor: pointer; letter-spacing: -.01em; transition: background .15s ease, transform .1s ease;
  }
  .go:hover:not(:disabled) { background: var(--accent-ink); }
  .go:active:not(:disabled) { transform: scale(.98); }
  .go:disabled { opacity: .4; cursor: not-allowed; }

  .flat {
    background: var(--surface); color: var(--accent); border: 1px solid var(--line);
    border-radius: var(--radius-sm); padding: 9px 15px; min-height: 40px;
    font-size: 15px; font-weight: 500; cursor: pointer;
    transition: background .15s ease, border-color .15s ease, transform .1s ease;
  }
  .flat:hover:not(:disabled) { background: var(--sunken); border-color: var(--ink-3); }
  .flat:active:not(:disabled) { transform: scale(.98); }
  .flat:disabled { opacity: .4; cursor: not-allowed; }

  input, select, textarea {
    font-family: inherit; font-size: 15px; color: var(--ink);
    background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--radius-sm); padding: 9px 11px; min-height: 40px;
    transition: border-color .15s ease, box-shadow .15s ease;
  }
  input:focus, select:focus, textarea:focus {
    outline: 0; border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-bg);
  }
  textarea { resize: vertical; min-height: 74px; width: 100%; line-height: 1.5; }
  input[type="checkbox"] { min-height: 0; accent-color: var(--accent); }

  .fields { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
  .task-templates { display: flex; flex-wrap: wrap; gap: 8px; }
  .task-templates .flat { min-height: 44px; font-size: 13px; }
  .field { display: flex; flex-direction: column; gap: 5px; }
  .field label { font-size: 12px; font-weight: 500; color: var(--ink-2); }

  /* ---- messages ---------------------------------------------------- */
  .notice, .error, .ok {
    border-radius: var(--radius); padding: 12px 15px; margin: 14px 0;
    font-size: 14px; line-height: 1.5;
  }
  .notice { background: var(--amber-bg); color: var(--amber); }
  .error  { background: var(--danger-bg); color: var(--danger); }
  .ok     { background: var(--accent-bg); color: var(--accent-ink); }
  .notice code, .error code { font-family: var(--mono); font-size: 13px; }

  code {
    font-family: var(--mono); font-size: .89em;
    background: rgba(118,118,128,.10); border-radius: 5px; padding: .1em .4em;
  }

  /* ---- focus and motion -------------------------------------------- */
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }

  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; animation: none !important; }
  }

  @media (max-width: 640px) {
    .wrap { padding: 20px 16px 60px; }
    h1 { font-size: 26px; }
    .row { flex-wrap: wrap; gap: 4px 10px; }
    .row .when { flex-basis: 100%; }
    .nums { gap: 22px; }
  }

  /* ---- talking to an agent ------------------------------------------
     A conversation reads as a conversation: the two sides sit on opposite
     edges, yours on the accent, theirs on the sunken ground, so a glance
     tells you who said what without reading a name. The message list has a
     fixed height and scrolls inside itself — otherwise a long exchange pushes
     the evidence below it off the bottom of the world. */
  .chat { display: flex; flex-direction: column; gap: 12px; }

  .chat-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .chat-top select { min-width: 160px; }
  .chat-archive { min-height: 44px; margin-inline-start: auto; }
  .chat-archive-status { border-radius: var(--radius-sm); color: var(--accent-ink); background: var(--accent-bg);
    margin: 0; padding: 10px 12px; font-size: 13px; }
  .archived-chats summary { padding: 10px 0; min-height: 44px; cursor: pointer; color: var(--accent-ink); font-weight: 650; }
  .archived-chats a { min-height: 44px; display: inline-flex; align-items: center; overflow-wrap: anywhere; }

  .msgs {
    display: flex; flex-direction: column; gap: 14px;
    max-height: 460px; overflow-y: auto; padding: 2px;
    scroll-behavior: smooth;
  }

  .msg { display: flex; flex-direction: column; gap: 4px; max-width: 86%; }
  .msg.user      { align-self: flex-end;   align-items: flex-end; }
  .msg.assistant { align-self: flex-start; align-items: flex-start; }
  /* A dispatch receipt. Centred and full width because it is neither side of
     the conversation — it is the moment the conversation turned into work that
     leaves this page. */
  .msg.run { align-self: stretch; align-items: stretch; max-width: 100%; }

  .msg .from {
    font-size: 11px; font-weight: 600; letter-spacing: .04em;
    text-transform: uppercase; color: var(--ink-3);
  }
  .msg .body {
    margin: 0; padding: 10px 14px; border-radius: 16px;
    font-size: 15px; line-height: 1.55; white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  /* Inline code inside a bubble. The global rule tints it grey, which on the
     accent-coloured side of the conversation disappears entirely. */
  .msg .body code { font-size: .88em; }
  .msg.user .body code { background: rgba(255,255,255,.22); color: #fff; }
  .msg.assistant .body code { background: rgba(118,118,128,.13); }
  .msg .body strong { font-weight: 600; }

  .msg.user .body {
    background: var(--accent); color: #fff; border-bottom-right-radius: 5px;
  }
  .msg.assistant .body {
    background: var(--sunken); color: var(--ink); border-bottom-left-radius: 5px;
    /* A hairline, because the sunken grey sits close to the card it is on and
       without it the agent's side of the conversation loses its edges. */
    box-shadow: inset 0 0 0 1px var(--line-soft);
  }
  .msg.run .body {
    background: var(--accent-bg); color: var(--accent-ink);
    border-radius: var(--radius-sm); font-size: 13.5px;
    box-shadow: inset 0 0 0 1px var(--line-soft);
  }

  /* Dispatching from the conversation. */
  .dispatch { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .dispatch-why { margin: 0; }
  .dispatch-box {
    display: flex; flex-direction: column; gap: 10px;
    padding: 14px; border-radius: var(--radius-sm);
    background: var(--sunken); box-shadow: inset 0 0 0 1px var(--line);
  }
  .dispatch-box textarea { width: 100%; }
  .dispatch-box .warn { margin: 0; color: var(--amber); }
  .dispatch-box .warn strong { color: var(--amber); }
  .dispatch-box p { margin: 0; }
  .dispatch-foot {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
  }
  .dispatch-foot .row { display: flex; gap: 8px; }
  .dispatch-foot .over { color: var(--danger); font-weight: 600; }

  /* The model's working-out while you wait for the answer. Dimmed and
     italic because it is not the answer — and it disappears the moment the
     answer starts, so nobody is left reading the notes instead of the reply. */
  .msg .thinking {
    margin: 0; padding: 8px 14px; border-radius: 14px;
    border-bottom-left-radius: 5px;
    background: transparent; box-shadow: inset 0 0 0 1px var(--line-soft);
    color: var(--ink-3); font-size: 13.5px; line-height: 1.5;
    font-style: italic; white-space: pre-wrap; overflow-wrap: anywhere;
  }

  .ask { display: flex; gap: 10px; align-items: flex-end; }
  .ask textarea { min-height: 46px; }
  .ask .go { flex: 0 0 auto; }

  @media (max-width: 640px) {
    .msg { max-width: 94%; }
    .msgs { max-height: 60vh; }
  }
`;
