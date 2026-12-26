
(() => {
  'use strict';

  // =========================================================================
  // Musical Theory & Constants
  // =========================================================================
  const DURATIONS = {
    whole:     { beats: 4,    name: 'Целая',        flag: 0 },
    half:      { beats: 2,    name: 'Половинная',   flag: 0 },
    quarter:   { beats: 1,    name: 'Четвертная',   flag: 0 },
    eighth:    { beats: 0.5,  name: 'Восьмая',      flag: 1 },
    sixteenth: { beats: 0.25, name: 'Шестнадцатая', flag: 2 },
  };

  const TIME_SIGS = {
    '4/4': { top: 4, bottom: 4, beatsPerMeasure: 4, beamUnit: 1 },
    '3/4': { top: 3, bottom: 4, beatsPerMeasure: 3, beamUnit: 1 },
    '2/4': { top: 2, bottom: 4, beatsPerMeasure: 2, beamUnit: 1 },
    '6/8': { top: 6, bottom: 8, beatsPerMeasure: 3, beamUnit: 1.5 },
  };

  // Key signatures on Treble Clef (diatonic step positions: 0=C4, 1=D4, ..., 6=B4, 7=C5, 8=D5, 9=E5, 10=F5, 11=G5, 12=A5)
  // Знаки при ключе строятся по квинтовому кругу: >0 — диезы, <0 — бемоли
  const KEY_SIGS = Object.fromEntries([
    ['C', 0, 0, 'До мажор / ля минор'], ['G', 1, 7, 'Соль мажор / ми минор'], ['D', 2, 2, 'Ре мажор / си минор'],
    ['A', 3, 9, 'Ля мажор / фа♯ минор'], ['E', 4, 4, 'Ми мажор / до♯ минор'], ['B', 5, 11, 'Си мажор / соль♯ минор'],
    ['F#', 6, 6, 'Фа♯ мажор / ре♯ минор'], ['F', -1, 5, 'Фа мажор / ре минор'], ['Bb', -2, 10, 'Си♭ мажор / соль минор'],
    ['Eb', -3, 3, 'Ми♭ мажор / до минор'], ['Ab', -4, 8, 'Ля♭ мажор / фа минор'], ['Db', -5, 1, 'Ре♭ мажор / си♭ минор'],
    ['Gb', -6, 6, 'Соль♭ мажор / ми♭ минор'],
  ].map(([id, n, tonic, label]) => {
    const count = Math.abs(n);
    const sharp = n > 0;
    const map = {};
    (sharp ? 'FCGDAEB' : 'BEADGCF').slice(0, count).split('').forEach(l => { map[l] = sharp ? 1 : -1; });
    const acc = (sharp ? [10, 7, 11, 8, 5, 9, 6] : [6, 9, 5, 8, 4, 7, 3]).slice(0, count);
    return [id, { label, tonic, acc, type: n ? (sharp ? 'sharp' : 'flat') : null, map }];
  }));

  const DYN_VELOCITY = {
    pp: 0.28,
    p:  0.42,
    mp: 0.56,
    mf: 0.72,
    f:  0.86,
    ff: 1.0,
  };

  // Diatonic scale mapping: step 0 = C4 (middle C), step 2 = E4 (bottom line of treble staff), step 10 = F5 (top line)
  const STEP_NAMES_LAT = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const STEP_NAMES_RU  = ['До', 'Ре', 'Ми', 'Фа', 'Соль', 'Ля', 'Си'];
  const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11]; // C, D, E, F, G, A, B

  const MIN_STEP = -5; // E3
  const MAX_STEP = 16; // E6

  function stepToPitchInfo(step) {
    const oct = 4 + Math.floor(step / 7);
    const idx = ((step % 7) + 7) % 7;
    return {
      step,
      octave: oct,
      letter: STEP_NAMES_LAT[idx],
      ru: STEP_NAMES_RU[idx],
      baseSemi: (oct + 1) * 12 + STEP_SEMITONES[idx],
    };
  }

  function getAllSteps(ev) {
    if (!ev || ev.type === 'rest') return [];
    const arr = [ev.step];
    if (Array.isArray(ev.extraSteps)) {
      for (const st of ev.extraSteps) {
        if (typeof st === 'number' && !arr.includes(st)) arr.push(st);
      }
    }
    arr.sort((a, b) => a - b);
    return arr;
  }

  function getMeasureClef(measureIdx) {
    const ranges = getSystemRanges();
    const r = ranges.find(rg => measureIdx >= rg.start && measureIdx < rg.end);
    const startIdx = r ? r.start : 0;
    return (state.measures[startIdx] && state.measures[startIdx].clef === 'bass') ? 'bass' : 'treble';
  }

  function effectiveStep(step, clef = 'treble') {
    return clef === 'bass' ? step - 12 : step;
  }

  function stepToMidi(step, ev, keySig, measureAccState, clef = 'treble') {
    const p = stepToPitchInfo(effectiveStep(step, clef));
    let alter = 0;
    if (step === ev.step && ev.acc) {
      alter = ev.acc === 'sharp' ? 1 : ev.acc === 'flat' ? -1 : 0;
      measureAccState[step] = alter;
    } else if (measureAccState[step] !== undefined) {
      alter = measureAccState[step];
    } else {
      alter = KEY_SIGS[keySig].map[p.letter] || 0;
    }
    return p.baseSemi + alter;
  }

  function eventBeats(ev) {
    const base = DURATIONS[ev.dur].beats;
    return ev.dotted ? base * 1.5 : base;
  }

  function formatNoteLabel(ev, keySig, clef = 'treble') {
    if (ev.type === 'rest') {
      return `Пауза · ${DURATIONS[ev.dur].name.toLowerCase()}${ev.dotted ? ' с точкой' : ''}`;
    }
    const p = stepToPitchInfo(effectiveStep(ev.step, clef));
    let accStr = '';
    if (ev.acc === 'sharp') accStr = '♯';
    else if (ev.acc === 'flat') accStr = '♭';
    else if (ev.acc === 'natural') accStr = '♮';
    const extra = [];
    if (ev.dotted) extra.push('с точкой');
    if (ev.articulation === 'staccato') extra.push('стаккато');
    if (ev.articulation === 'accent') extra.push('акцент');
    if (ev.articulation === 'tenuto') extra.push('тенуто');
    if (ev.articulation === 'fermata') extra.push('фермата');
    if (ev.tie) extra.push('лига');
    if (ev.dyn) extra.push(ev.dyn);
    return `${p.ru}${accStr} (${p.letter}${accStr}${p.octave}) · ${DURATIONS[ev.dur].name.toLowerCase()}${extra.length ? ' · ' + extra.join(', ') : ''}`;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  let uidCounter = 1;
  function makeId() {
    return 'n' + (uidCounter++);
  }
  function ensureUniqueIds() {
    const seen = new Set();
    for (const m of state.measures) {
      if (!Array.isArray(m.events)) continue;
      for (const ev of m.events) {
        if (!ev.id || seen.has(ev.id)) {
          ev.id = makeId();
        }
        seen.add(ev.id);
      }
    }
  }

  // =========================================================================
  // Application State
  // =========================================================================
  function createSampleScore() {
    // Первая строчка «Корњача и пуж» (Стјепан Гргић), G major (1♯), 4/4, Весело (120 BPM)
    return [
      {
        events: [
          { id: makeId(), type: 'note', step: 2, dur: 'quarter', dotted: false, acc: null, articulation: null, tie: false, dyn: 'mf' },
          { id: makeId(), type: 'note', step: 2, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 2, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 3, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 2, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 1, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'rest', step: 6, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
        ]
      },
      {
        events: [
          { id: makeId(), type: 'rest', step: 6, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 4, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 3, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 4, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 5, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 4, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 3, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
          { id: makeId(), type: 'note', step: 2, dur: 'eighth',  dotted: false, acc: null, articulation: null, tie: false, dyn: null },
        ]
      }
    ];
  }

  const state = {
    title: 'Корњача и пуж',
    composer: 'Стјепан Гргић',
    bpm: 120,
    instrument: 'piano',
    timeSig: '4/4',
    keySig: 'G',
    loop: false,
    metronome: false,
    pulse: false,
    hintsEnabled: false,
    brackets: [], // array of { start, end } staff index ranges
    // Tool state
    tool: 'note',         // 'note' | 'rest' | 'select' | 'erase'
    duration: 'quarter',  // 'whole' | 'half' | 'quarter' | 'eighth' | 'sixteenth'
    dotted: false,
    accidental: null,     // null | 'sharp' | 'flat' | 'natural'
    articulation: null,   // null | 'staccato' | 'accent' | 'tenuto' | 'fermata'
    selectedId: null,     // selected note/rest id
    playingIds: new Set(),      // currently sounding note ids
    explicitSelect: false,      // нота выбрана кликом/стрелками (а не только что поставлена)
    accomp: 'held',             // аккомпанемент по аккордам
    drums: 'off',
    volume: 0.75,
    isPlaying: false,
    // Hover preview
    hover: null,          // { measureIdx, step, x, y }
    // Score data
    measures: createSampleScore(),
    // History
    history: [],
    future: [],
  };

  function snapshot() {
    return JSON.stringify({
      measures: state.measures, brackets: state.brackets,
      timeSig: state.timeSig, keySig: state.keySig, bpm: state.bpm,
      instrument: state.instrument, title: state.title, composer: state.composer,
    });
  }

  function pushHistory(snap = snapshot()) {
    state.history.push(snap);
    if (state.history.length > 100) state.history.shift();
    state.future = [];
    updateHistoryButtons();
  }

  function travel(from, to, message) {
    if (!from.length) return;
    to.push(snapshot());
    Object.assign(state, JSON.parse(from.pop()));
    ensureUniqueIds();
    state.selectedId = null;
    closeDurationPopover();
    document.getElementById('scoreTitle').value = state.title;
    document.getElementById('scoreComposer').value = state.composer;
    document.getElementById('selectInstrument').value = state.instrument;
    syncControls();
    render();
    restartIfPlaying();
    showToast(message);
  }

  const undo = () => travel(state.history, state.future, 'Действие отменено');
  const redo = () => travel(state.future, state.history, 'Действие возвращено');

  function findEvent(id) {
    for (let mi = 0; mi < state.measures.length; mi++) {
      const evs = state.measures[mi].events;
      for (let ei = 0; ei < evs.length; ei++) {
        if (evs[ei].id === id) return { measureIdx: mi, eventIdx: ei, event: evs[ei] };
      }
    }
    return null;
  }

  function updateHistoryButtons() {
    document.getElementById('btnUndo').disabled = state.history.length === 0;
    document.getElementById('btnRedo').disabled = state.future.length === 0;
  }

  // =========================================================================
  // Звук: один синтезатор для живого воспроизведения и офлайн-экспорта
  // =========================================================================
  // partials: [волна, множитель частоты, громкость]; env: атака, спад, уровень сустейна, затухание
  const INSTRUMENTS = {
    piano:   { name: 'Фортепиано',    midi: 0,  level: 1.0,  partials: [['triangle',1,.78],['sine',2,.28],['sawtooth',1,.14]], env: [.012,.22,.42,.22], fade: true,  cutoff: f => [Math.min(5200, f*7.5), Math.max(520, f*2.1)] },
    epiano:  { name: 'Электропиано',  midi: 4,  level: .95,  partials: [['sine',1,.85],['sine',3,.2],['triangle',2,.18]],     env: [.01,.3,.5,.28],    fade: true,  cutoff: () => [3200] },
    guitar:  { name: 'Гитара',        midi: 24, level: .9,   partials: [['sawtooth',1,.42],['triangle',2,.3],['sine',3,.12]], env: [.004,.18,.28,.18], fade: true,  cutoff: f => [Math.min(4200, f*9), Math.max(300, f*1.4)] },
    bass:    { name: 'Бас',           midi: 33, level: 1.15, partials: [['triangle',1,.9],['sine',.5,.3],['sawtooth',1,.1]],  env: [.008,.15,.55,.12], fade: true,  cutoff: f => [Math.min(1400, f*8), Math.max(220, f*2)] },
    bells:   { name: 'Колокольчики',  midi: 14, level: .7,   partials: [['sine',1,.8],['sine',2.76,.3],['sine',5.4,.12]],     env: [.003,.4,.3,.9],    fade: true,  cutoff: () => [9000] },
    flute:   { name: 'Флейта',        midi: 73, level: .72,  partials: [['sine',1,.95],['triangle',2,.09]],                   env: [.06,.1,.94,.08],   fade: false, cutoff: () => [2800] },
    strings: { name: 'Струнные',      midi: 48, level: .55,  partials: [['sawtooth',1,.4],['sawtooth',1.005,.35],['sine',2,.2]], env: [.14,.2,.9,.25], fade: false, cutoff: () => [2400] },
    organ:   { name: 'Орган',         midi: 19, level: .65,  partials: [['sine',1,.62],['sine',2,.28],['sine',3,.16]],        env: [.025,.05,1,.06],   fade: false, cutoff: () => [3600] },
  };

  function synthTone(ctx, dest, freq, t0, durSec, velocity, instrument) {
    const def = INSTRUMENTS[instrument] || INSTRUMENTS.piano;
    const dur = Math.max(0.09, durSec);
    const vol = Math.min(1, Math.max(0.08, velocity)) * 0.34 * def.level;
    const [attack, decay, sustain, release] = def.env;
    const amp = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const [cutStart, cutEnd] = def.cutoff(freq);
    filter.frequency.setValueAtTime(cutStart, t0);
    if (cutEnd) filter.frequency.exponentialRampToValueAtTime(cutEnd, t0 + Math.min(dur, 1.4));
    filter.connect(amp).connect(dest);

    // Точки огибающей строго по возрастанию времени, даже для очень коротких нот
    const a = Math.min(attack, dur * 0.5);
    const d = Math.min(a + decay, dur * 0.9);
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.linearRampToValueAtTime(vol, t0 + a);
    amp.gain.exponentialRampToValueAtTime(vol * sustain, t0 + Math.max(d, a + 0.005));
    amp.gain.exponentialRampToValueAtTime(vol * sustain * (def.fade ? 0.35 : 1), t0 + Math.max(dur, a + 0.01));
    amp.gain.exponentialRampToValueAtTime(0.0008, t0 + dur + release);

    for (const [type, mult, gain] of def.partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, t0);
      g.gain.value = gain;
      osc.connect(g).connect(filter);
      osc.start(t0);
      osc.stop(t0 + dur + release + 0.05);
    }
  }

  const noiseCache = new WeakMap();
  function noiseBuffer(ctx) {
    let buf = noiseCache.get(ctx);
    if (!buf) {
      buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.4), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      noiseCache.set(ctx, buf);
    }
    return buf;
  }

  function synthHit(ctx, dest, type, t0, vel) {
    const g = ctx.createGain();
    g.connect(dest);
    const tone = (wave, from, to, len, peak) => {
      const osc = ctx.createOscillator();
      osc.type = wave;
      osc.frequency.setValueAtTime(from, t0);
      osc.frequency.exponentialRampToValueAtTime(to, t0 + len);
      g.gain.setValueAtTime(peak * vel, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + len + 0.01);
      osc.connect(g);
      osc.start(t0);
      osc.stop(t0 + len + 0.03);
    };
    const noise = (freq, len, peak) => {
      const src = ctx.createBufferSource();
      const hp = ctx.createBiquadFilter();
      src.buffer = noiseBuffer(ctx);
      hp.type = 'highpass';
      hp.frequency.value = freq;
      g.gain.setValueAtTime(peak * vel, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      src.connect(hp).connect(g);
      src.start(t0);
      src.stop(t0 + len + 0.02);
    };
    if (type === 'kick') tone('sine', 150, 48, 0.14, 0.7);
    else if (type === 'snare') noise(1400, 0.14, 0.28);
    else if (type === 'hat') noise(7000, 0.04, 0.12);
    else tone('triangle', type === 'click1' ? 1040 : 720, type === 'click1' ? 520 : 380, 0.035, type === 'click1' ? 0.3 : 0.17);
  }

  // Общий мастер-тракт (компрессор + реверберация) для любого AudioContext
  function createMaster(ctx, volume) {
    const input = ctx.createGain();
    input.gain.value = volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    const irLen = Math.floor(ctx.sampleRate * 1.1);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3.2) * 0.24;
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.15;
    input.connect(comp);
    input.connect(reverb).connect(wet).connect(comp);
    return input;
  }

  let audioCtx = null;
  let masterGain = null;
  let session = null;   // текущее воспроизведение

  function ensureAudio() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = createMaster(audioCtx, state.volume);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }

  function previewMidi(midis, instrument, velocity = 0.68) {
    ensureAudio();
    const scale = midis.length > 1 ? 0.7 : 1;
    midis.forEach(m => synthTone(audioCtx, masterGain, midiToFreq(m), audioCtx.currentTime, 0.38, velocity * scale, instrument));
  }

  // Свойство стана (ключ, инструмент) хранится в первом такте стана
  function staffHead(measureIdx) {
    const r = getSystemRanges().find(rg => measureIdx >= rg.start && measureIdx < rg.end);
    return state.measures[r ? r.start : 0] || {};
  }
  const staffInstrument = head => INSTRUMENTS[head.instrument] ? head.instrument : state.instrument;

  // Прослушать ноту с учётом ключа, знаков такта и инструмента стана
  function previewEvent(ev, measureIdx) {
    if (!ev || ev.type !== 'note') return;
    const clef = getMeasureClef(measureIdx);
    const accState = {};
    for (const other of (state.measures[measureIdx]?.events || [])) {
      if (other === ev) break;
      if (other.type === 'note') getAllSteps(other).forEach(st => stepToMidi(st, other, state.keySig, accState, clef));
    }
    previewMidi(getAllSteps(ev).map(st => stepToMidi(st, ev, state.keySig, accState, clef)),
      staffInstrument(staffHead(measureIdx)), ev.dyn ? DYN_VELOCITY[ev.dyn] : 0.68);
  }

  // =========================================================================
  // Партитура -> список звуков (единый источник для плеера, аудио и MIDI)
  // =========================================================================
  // Секции: соседние станы без скобки играются подряд, станы под скобкой — одновременно
  function buildSections() {
    const ranges = getSystemRanges();
    normalizeBrackets(ranges.length);
    const indices = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
    const sections = [];
    let plain = null;
    for (let i = 0; i < ranges.length; i++) {
      const br = state.brackets.find(b => b.start === i);
      if (br) {
        sections.push(ranges.slice(br.start, br.end + 1).map((r, k) => ({ staff: i + k, measures: indices(r.start, r.end) })));
        i = br.end;
        plain = null;
      } else if (plain) {
        plain[0].measures.push(...indices(ranges[i].start, ranges[i].end));
      } else {
        plain = [{ staff: i, measures: indices(ranges[i].start, ranges[i].end) }];
        sections.push(plain);
      }
    }
    return sections;
  }

  function repeatOrder(columns, hasFlag) {
    const order = [];
    let from = 0;
    for (let i = 0; i < columns; i++) {
      if (hasFlag(i, 'repeatStart')) from = i;
      order.push(i);
      if (hasFlag(i, 'repeatEnd')) {
        for (let r = from; r <= i; r++) order.push(r);
        from = i + 1;
      }
    }
    return order;
  }

  function buildScore() {
    const barBeats = TIME_SIGS[state.timeSig].beatsPerMeasure;
    const notes = [];    // { beat, dur, midi, vel, inst, track }
    const spans = [];    // подсветка: { id, beat, len }
    const bars = [];     // { beat, len }
    const chords = [];   // { beat, sym, vel, bar }
    const lanesState = new Map();
    let cursor = 0;
    let lastSound = 0;

    for (const lanes of buildSections()) {
      const columns = Math.max(...lanes.map(l => l.measures.length));
      const at = (lane, i) => state.measures[lane.measures[i]];
      for (const col of repeatOrder(columns, (i, flag) => lanes.some(l => at(l, i)?.[flag]))) {
        let barLen = 0;
        const bar = bars.length;
        for (const lane of lanes) {
          const m = at(lane, col);
          if (!m) continue;
          const mi = lane.measures[col];
          const head = staffHead(mi);
          const clef = head.clef === 'bass' ? 'bass' : 'treble';
          let ls = lanesState.get(lane.staff);
          if (!ls) lanesState.set(lane.staff, ls = { vel: DYN_VELOCITY.mf, tied: null });
          const accState = {};
          let pos = 0;
          for (const ev of m.events) {
            if (ev.dyn) ls.vel = DYN_VELOCITY[ev.dyn];
            const len = eventBeats(ev) * (ev.articulation === 'fermata' ? 1.65 : 1);
            const beat = cursor + pos;
            spans.push({ id: ev.id, measureIdx: mi, beat, len });
            if (ev.chord) chords.push({ beat, sym: ev.chord, vel: ls.vel, bar, len });
            if (ev.type === 'note') {
              const steps = getAllSteps(ev);
              const key = steps.join();
              if (ev.tie && ls.tied && ls.tied.key === key && Math.abs(ls.tied.end - beat) < 0.001) {
                ls.tied.notes.forEach(n => { n.dur += len; });
                ls.tied.end = beat + len;
              } else {
                const art = ev.articulation;
                const gate = art === 'staccato' ? 0.46 : art === 'tenuto' ? 1.02 : ev.tie ? 1 : 0.94;
                const vel = art === 'accent' ? Math.min(1, ls.vel + 0.18) : ls.vel;
                const added = steps.map(st => ({
                  beat, dur: len * gate, midi: stepToMidi(st, ev, state.keySig, accState, clef),
                  vel: vel * (steps.length > 1 ? 0.78 : 1), inst: staffInstrument(head), track: lane.staff,
                }));
                notes.push(...added);
                ls.tied = { key, notes: added, end: beat + len };
              }
              lastSound = Math.max(lastSound, beat + len);
            } else {
              ls.tied = null;
              if (ev.chord) lastSound = Math.max(lastSound, beat + len);
            }
            pos += len;
          }
          barLen = Math.max(barLen, pos);
        }
        // Неполный такт дополняется паузой; первый (затакт) остаётся как есть
        barLen = bars.length === 0 && barLen ? barLen : Math.max(barLen, barBeats);
        bars.push({ beat: cursor, len: barLen });
        cursor += barLen;
      }
    }
    // Пустые такты в самом конце не играем
    while (bars.length && bars[bars.length - 1].beat >= lastSound - 0.001) bars.pop();
    const totalBeats = bars.length ? bars[bars.length - 1].beat + bars[bars.length - 1].len : 0;
    chords.sort((a, b) => a.beat - b.beat);

    addAccompaniment(notes, chords, bars, totalBeats);
    if (state.pulse) addPulse(notes, chords, spans, totalBeats);
    return { notes, hits: drumHits(bars), spans, bars, totalBeats };
  }

  function addAccompaniment(notes, chords, bars, totalBeats) {
    if (state.accomp === 'off') return;
    const push = (beat, dur, midi, vel, inst) => notes.push({ beat, dur, midi, vel, inst, track: 'chords' });
    chords.forEach((c, i) => {
      const tones = chordSymbolToMidi(c.sym);
      if (!tones.length) return;
      // Аккорд звучит до следующего аккорда
      const next = chords.slice(i + 1).find(x => x.beat > c.beat + 0.001);
      const end = next ? next.beat : totalBeats;
      const bar = bars[c.bar];
      if (state.accomp === 'held') {
        const len = Math.min(end, bar ? bar.beat + bar.len : end) - c.beat;
        tones.forEach(t => push(c.beat, len, t, c.vel * 0.34, 'piano'));
        return;
      }
      for (let b = c.beat, k = 0; b < end - 0.001; k++) {
        const step = state.accomp === 'arpeggio' ? 0.5 : 1;
        const len = Math.min(step, end - b);
        if (state.accomp === 'arpeggio') {
          push(b, len * 1.4, tones[[0, 1, 2, 1][k % 4]] + 12, c.vel * 0.36, 'piano');
        } else if (state.accomp === 'beat') {
          tones.forEach(t => push(b, len * 0.7, t, c.vel * 0.3, 'piano'));
        } else { // bass: бас на сильную долю, аккорд на остальные
          if (k % 2 === 0) push(b, len * 0.9, tones[k % 4 === 2 ? 2 : 0] - 12, c.vel * 0.6, 'bass');
          else tones.forEach(t => push(b, len * 0.45, t + 12, c.vel * 0.25, 'guitar'));
        }
        b += step;
      }
    });
  }

  // Мягкое «покачивание» тоника–квинта в паузах
  function addPulse(notes, chords, spans, totalBeats) {
    const events = new Map(state.measures.flatMap(m => m.events).map(e => [e.id, e]));
    const root = 48 + KEY_SIGS[state.keySig].tonic;
    for (let i = 0; i * 0.5 < totalBeats; i++) {
      const b = i * 0.5;
      const active = spans.filter(s => b >= s.beat - 0.01 && b < s.beat + s.len - 0.01).map(s => events.get(s.id));
      if (!active.length || active.some(e => e.type === 'note')) continue;
      const chord = [...chords].reverse().find(c => c.beat <= b + 0.01);
      const tones = chord ? chordSymbolToMidi(chord.sym) : [];
      const pair = tones.length ? [tones[0], tones[2]] : [root, root + 7];
      notes.push({ beat: b, dur: 0.48, midi: pair[i % 2], vel: 0.56, inst: state.instrument, track: 'chords' });
    }
  }

  function drumHits(bars) {
    const hits = [];
    if (state.drums === 'off') return hits;
    const compound = state.timeSig === '6/8';
    for (const bar of bars) {
      const add = (b, type, vel) => { if (b < bar.len - 0.001) hits.push({ beat: bar.beat + b, type, vel }); };
      const step = state.drums === 'hats' ? 0.25 : 0.5;
      for (let b = 0; b < bar.len; b += step) add(b, 'hat', b % 1 === 0 ? 1 : 0.6);
      add(0, 'kick', 1);
      if (compound) add(1.5, 'snare', 0.9);
      else if (state.timeSig === '3/4') { add(1, 'snare', 0.6); add(2, 'snare', 0.6); }
      else {
        add(1, 'snare', 0.9);
        if (state.timeSig === '4/4') { add(2, 'kick', 1); add(3, 'snare', 0.9); if (state.drums === 'rock') add(2.5, 'kick', 0.8); }
      }
    }
    return hits;
  }

  function metronomeHits(bars) {
    const step = state.timeSig === '6/8' ? 0.5 : 1;
    return bars.flatMap(bar => {
      const list = [];
      for (let b = 0; b < bar.len - 0.001; b += step) {
        list.push({ beat: bar.beat + b, type: b === 0 ? 'click1' : 'click', vel: 1 });
      }
      return list;
    });
  }

  // =========================================================================
  // Плеер с планированием «на полторы секунды вперёд»
  // =========================================================================
  function startPlayback(fromBeat = 0) {
    ensureAudio();
    stopPlayback(false);
    const score = buildScore();
    if (!score.totalBeats) {
      showToast('Добавьте хотя бы одну ноту для воспроизведения');
      return;
    }
    const spb = 60 / state.bpm;
    const bus = audioCtx.createGain();
    bus.connect(masterGain);
    const queue = [
      ...score.notes.map(n => ({ beat: n.beat, play: t => synthTone(audioCtx, bus, midiToFreq(n.midi), t, n.dur * spb, n.vel, n.inst) })),
      ...score.hits.concat(state.metronome ? metronomeHits(score.bars) : [])
        .map(h => ({ beat: h.beat, play: t => synthHit(audioCtx, bus, h.type, t, h.vel) })),
    ].filter(e => e.beat >= fromBeat - 0.001).sort((a, b) => a.beat - b.beat);

    const run = { bus, spb, score, next: 0, t0: audioCtx.currentTime + 0.06 - fromBeat * spb };
    const pump = () => {
      const horizon = audioCtx.currentTime + 1.5;
      while (run.next < queue.length && run.t0 + queue[run.next].beat * spb < horizon) {
        const e = queue[run.next++];
        e.play(Math.max(audioCtx.currentTime, run.t0 + e.beat * spb));
      }
    };
    const frame = () => {
      const beat = (audioCtx.currentTime - run.t0) / spb;
      setPlaying(score.spans.filter(s => beat >= s.beat && beat < s.beat + s.len).map(s => s.id));
      if (beat < score.totalBeats + 0.1) run.raf = requestAnimationFrame(frame);
    };
    // Таймер (а не только rAF), чтобы звук не замирал в фоновой вкладке
    run.timer = setInterval(() => {
      pump();
      if ((audioCtx.currentTime - run.t0) / spb >= score.totalBeats + 0.1) {
        if (state.loop) startPlayback();
        else stopPlayback(true);
      }
    }, 60);
    session = run;
    state.isPlaying = true;
    pump();
    frame();
    drawOverlay();
    updatePlayButton();
  }

  function currentBeat() {
    return session ? Math.max(0, (audioCtx.currentTime - session.t0) / session.spb) : 0;
  }

  // Перезапуск с того же места после смены темпа, инструмента и т.п.
  function restartIfPlaying() {
    if (state.isPlaying) startPlayback(currentBeat());
  }

  function playFromSelection() {
    const beat = state.selectedId && buildScore().spans.find(s => s.id === state.selectedId)?.beat;
    startPlayback(beat || 0);
  }

  function setPlaying(ids) {
    const next = new Set(ids);
    if (next.size === state.playingIds.size && ids.every(id => state.playingIds.has(id))) return;
    state.playingIds = next;
    applyPlayingClasses();
  }

  function applyPlayingClasses() {
    document.querySelectorAll('#scoreSvg .note-hit').forEach(g => {
      g.classList.toggle('is-playing', state.playingIds.has(g.dataset.id));
    });
  }

  function stopPlayback(resetVisual = true) {
    state.isPlaying = false;
    if (session) {
      clearInterval(session.timer);
      cancelAnimationFrame(session.raf);
      const bus = session.bus;
      bus.gain.setTargetAtTime(0, audioCtx.currentTime, 0.015);
      setTimeout(() => bus.disconnect(), 120);
      session = null;
    }
    if (resetVisual) setPlaying([]);
    updatePlayButton();
  }

  function updatePlayButton() {
    const btn = document.getElementById('btnPlay');
    btn.classList.toggle('playing', state.isPlaying);
    btn.classList.toggle('primary', !state.isPlaying);
    document.getElementById('playIcon').innerHTML = state.isPlaying
      ? '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>'
      : '<path d="M7 4.5l12 7.5-12 7.5V4.5z"/>';
    document.getElementById('playText').textContent = state.isPlaying ? 'Стоп' : 'Играть';
  }

  // =========================================================================
  // Authentic SVG Music Engraving Engine
  // =========================================================================
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs = {}, parent = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  // Engraving geometry constants
  const LINE_SPACE = 11;       // distance between two staff lines (authentic crisp scale)
  const HALF_SPACE = LINE_SPACE / 2; // 5.5px per diatonic step!
  const STAFF_HEIGHT = LINE_SPACE * 4; // 44px
  const SYSTEM_HEIGHT = 156;   // vertical distance between systems
  const PAGE_WIDTH = 920;
  const LEFT_MARGIN = 24;
  const RIGHT_MARGIN = 24;
  const TOP_OFFSET = 60;

  // Step 2 (E4) is the bottom line (y = staffTop + 4 * LINE_SPACE)
  // Step 10 (F5) is the top line (y = staffTop)
  function stepToY(step, staffTop) {
    return staffTop + STAFF_HEIGHT - (step - 2) * HALF_SPACE;
  }

  function yToStep(y, staffTop) {
    const raw = 2 + (staffTop + STAFF_HEIGHT - y) / HALF_SPACE;
    return Math.max(MIN_STEP, Math.min(MAX_STEP, Math.round(raw)));
  }

  // Authentic hand-tuned Treble Clef (G-clef) SVG path
  // Centered so the inner spiral wraps tightly around G4 (step 4 -> staffTop + 3*LINE_SPACE)
  function drawTrebleClef(parent, x, staffTop, color = '#171a21') {
    const g = el('g', {
      transform: `translate(${x}, ${staffTop - 14.5}) scale(0.92)`
    }, parent);
    // Classical engraving G-clef path
    el('path', {
      d: `M21.4 69.2
          C18.5 72.3 14.0 73.1 10.6 71.1
          C7.5 69.3 6.3 65.5 7.9 62.6
          C9.2 60.2 12.2 59.5 14.4 61.1
          C16.2 62.4 16.5 65.0 15.0 66.7
          C14.1 67.7 12.6 68.1 11.4 67.7
          C12.2 69.4 14.6 70.1 16.6 69.2
          C19.3 68.0 20.6 64.9 19.9 60.9
          L17.9 49.4
          C11.4 48.8 6.4 43.3 6.7 36.2
          C7.0 29.8 11.7 25.0 16.4 20.2
          C19.5 17.0 22.3 13.7 22.7 9.1
          C23.0 5.6 21.6 3.0 19.7 2.8
          C17.4 2.6 15.4 6.2 15.1 11.2
          C14.9 15.0 15.5 18.8 16.3 23.4
          L19.0 38.9
          C23.4 39.2 26.8 42.6 26.9 47.0
          C27.0 51.3 23.9 54.6 19.7 55.2
          L21.3 64.2
          C21.8 66.8 22.1 68.4 21.4 69.2 Z
          M19.8 39.3
          L18.2 30.0
          C14.2 33.8 10.6 37.8 10.4 42.5
          C10.2 46.8 13.2 49.7 17.5 49.6
          L17.7 49.6
          L19.8 39.3 Z
          M20.2 41.3
          L18.7 49.4
          C21.9 48.9 23.9 46.8 23.8 44.3
          C23.7 42.4 22.3 41.3 20.2 41.3 Z
          M16.9 19.2
          C16.3 15.4 16.0 12.1 16.3 9.2
          C16.7 5.5 18.1 3.7 19.6 3.9
          C20.9 4.0 21.6 5.9 21.4 8.5
          C21.1 12.4 19.1 16.2 16.9 19.2 Z`,
      fill: color,
      'fill-rule': 'evenodd',
    }, g);
    // Clean round finial dot on the tail curl for authentic look
    el('circle', { cx: 11.7, cy: 64.2, r: 3.1, fill: color }, g);
    // Crisp thin adjustment around G-clef center stem so it always aligns cleanly on G4
    el('path', {
      d: 'M17.2 48.6 C14.6 46.8 13.5 43.3 15.2 40.5 C16.6 38.2 19.7 37.5 22.2 38.8',
      fill: 'none',
      stroke: color,
      'stroke-width': '1.6',
      'stroke-linecap': 'round'
    }, g);
  }

  // Authentic hand-tuned Bass Clef (F-clef / 𝄢) wrapped around the 4th line (F3)
  function drawBassClef(parent, x, staffTop, color = '#171a21') {
    const g = el('g', { transform: `translate(${x + 2}, ${staffTop - 1})` }, parent);
    // Main curved F-clef stroke starting on line 4 (y = LINE_SPACE = 11)
    el('path', {
      d: `M6.5 ${LINE_SPACE + 1.5}
          C6.5 ${LINE_SPACE - 8.5} 18.5 ${LINE_SPACE - 11.5} 23.5 ${LINE_SPACE - 4.0}
          C28.0 ${LINE_SPACE + 2.8} 24.5 ${LINE_SPACE + 17.5} 5.2 ${LINE_SPACE + 28.0}`,
      fill: 'none',
      stroke: color,
      'stroke-width': '3.5',
      'stroke-linecap': 'round'
    }, g);
    // Tapered thickness on upper right curve
    el('path', {
      d: `M19.2 ${LINE_SPACE - 7.8}
          C26.2 ${LINE_SPACE - 5.2} 27.6 ${LINE_SPACE + 8.5} 18.0 ${LINE_SPACE + 19.2}
          C13.5 ${LINE_SPACE + 24.2} 8.0 ${LINE_SPACE + 26.8} 4.8 ${LINE_SPACE + 28.2}
          C11.0 ${LINE_SPACE + 23.5} 19.2 ${LINE_SPACE + 15.0} 20.5 ${LINE_SPACE + 3.5}
          C21.2 ${LINE_SPACE - 2.0} 19.8 ${LINE_SPACE - 5.6} 16.5 ${LINE_SPACE - 7.2} Z`,
      fill: color
    }, g);
    // Round starting dot on the F3 line (line 4)
    el('circle', { cx: 8.8, cy: LINE_SPACE + 1.2, r: 4.3, fill: color }, g);
    // The two signature F-clef dots flanking the 4th line (spaces 3 & 4)
    el('circle', { cx: 30.2, cy: LINE_SPACE * 0.55, r: 2.35, fill: color }, g);
    el('circle', { cx: 30.2, cy: LINE_SPACE * 1.55, r: 2.35, fill: color }, g);
  }

  function drawSharp(parent, x, y, color = '#171a21', scale = 1) {
    const g = el('g', { transform: `translate(${x}, ${y}) scale(${scale})` }, parent);
    el('line', { x1: -2.4, y1: -8.5, x2: -2.4, y2: 8.5, stroke: color, 'stroke-width': 1.25 }, g);
    el('line', { x1:  2.4, y1: -9.5, x2:  2.4, y2: 7.5, stroke: color, 'stroke-width': 1.25 }, g);
    el('line', { x1: -5.2, y1: -1.8, x2:  5.2, y2: -4.2, stroke: color, 'stroke-width': 2.5 }, g);
    el('line', { x1: -5.2, y1:  4.2, x2:  5.2, y2:  1.8, stroke: color, 'stroke-width': 2.5 }, g);
  }

  function drawFlat(parent, x, y, color = '#171a21', scale = 1) {
    const g = el('g', { transform: `translate(${x}, ${y}) scale(${scale})` }, parent);
    el('path', {
      d: 'M-2.2 -13.5 L-2.2 5.2 C1.4 3.4 4.2 1.2 4.2 -1.2 C4.2 -3.3 2.5 -4.4 0.3 -3.5 C-0.8 -3.0 -1.6 -2.2 -2.2 -1.4',
      fill: 'none',
      stroke: color,
      'stroke-width': 1.55,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    }, g);
    el('path', {
      d: 'M-2.2 -1.1 C0.2 -3.8 3.2 -3.5 3.3 -1.2 C3.4 0.9 1.2 2.8 -2.2 4.8 Z',
      fill: color,
      opacity: 0.14
    }, g);
    el('path', {
      d: 'M2.3 -3.2 C4.2 -2.3 4.3 0.2 1.8 2.4 C0.4 3.6 -1.0 4.6 -2.2 5.2',
      fill: 'none',
      stroke: color,
      'stroke-width': 2.05,
      'stroke-linecap': 'round'
    }, g);
  }

  function drawNatural(parent, x, y, color = '#171a21', scale = 1) {
    const g = el('g', { transform: `translate(${x}, ${y}) scale(${scale})` }, parent);
    el('line', { x1: -2.4, y1: -10.5, x2: -2.4, y2: 4.5, stroke: color, 'stroke-width': 1.25 }, g);
    el('line', { x1:  2.4, y1:  -4.5, x2:  2.4, y2: 10.5, stroke: color, 'stroke-width': 1.25 }, g);
    el('line', { x1: -2.4, y1: -2.6,  x2:  2.4, y2: -4.4, stroke: color, 'stroke-width': 2.4 }, g);
    el('line', { x1: -2.4, y1:  4.4,  x2:  2.4, y2:  2.6, stroke: color, 'stroke-width': 2.4 }, g);
  }

  function drawAccidental(parent, acc, x, y, color, scale = 1) {
    if (acc === 'sharp') drawSharp(parent, x, y, color, scale);
    else if (acc === 'flat') drawFlat(parent, x, y, color, scale);
    else if (acc === 'natural') drawNatural(parent, x, y, color, scale);
  }

  function drawTimeSig(parent, x, staffTop, ts) {
    const g = el('g', { fill: '#171a21' }, parent);
    el('text', {
      x, y: staffTop + LINE_SPACE * 1.92,
      'font-family': 'Georgia, "Times New Roman", serif',
      'font-weight': '700',
      'font-size': '25',
      'text-anchor': 'middle',
    }, g).textContent = ts.top;
    el('text', {
      x, y: staffTop + LINE_SPACE * 3.92,
      'font-family': 'Georgia, "Times New Roman", serif',
      'font-weight': '700',
      'font-size': '25',
      'text-anchor': 'middle',
    }, g).textContent = ts.bottom;
  }

  function drawNotehead(parent, x, y, dur, color = '#171a21') {
    if (dur === 'whole') {
      // Wide upright oval with steeply angled hollow cutout
      const g = el('g', { transform: `translate(${x}, ${y})` }, parent);
      el('ellipse', { cx: 0, cy: 0, rx: 8.1, ry: 5.5, fill: color }, g);
      el('ellipse', { cx: 0, cy: 0, rx: 3.9, ry: 3.4, transform: 'rotate(46)', fill: '#ffffff' }, g);
    } else if (dur === 'half') {
      // Tilted oval with authentic thick-thin hollow center
      const g = el('g', { transform: `translate(${x}, ${y}) rotate(-22)` }, parent);
      el('ellipse', { cx: 0, cy: 0, rx: 6.7, ry: 4.9, fill: color }, g);
      el('ellipse', { cx: 0, cy: 0, rx: 4.5, ry: 2.35, fill: '#ffffff' }, g);
    } else {
      // Solid tilted oval for quarter / eighth / sixteenth
      el('ellipse', {
        cx: x, cy: y, rx: 6.5, ry: 4.55,
        transform: `rotate(-20 ${x} ${y})`,
        fill: color,
      }, parent);
    }
  }

  function drawLedgerLines(parent, x, step, staffTop, color = '#222630') {
    const w = 10.5;
    if (step < 2) {
      for (let s = 0; s >= step; s -= 2) {
        const ly = stepToY(s, staffTop);
        el('line', { x1: x - w, y1: ly, x2: x + w, y2: ly, stroke: color, 'stroke-width': 1.15 }, parent);
      }
    } else if (step > 10) {
      for (let s = 12; s <= step; s += 2) {
        const ly = stepToY(s, staffTop);
        el('line', { x1: x - w, y1: ly, x2: x + w, y2: ly, stroke: color, 'stroke-width': 1.15 }, parent);
      }
    }
  }

  function drawFlag(parent, stemX, stemTipY, dir, count, color = '#171a21') {
    for (let i = 0; i < count; i++) {
      const oy = i * (dir === -1 ? 6.8 : -6.8);
      if (dir === -1) {
        // Stem goes UP, flag curves down-right
        el('path', {
          d: `M${stemX} ${stemTipY + oy}
              C${stemX + 3.2} ${stemTipY + oy + 4.8} ${stemX + 10.8} ${stemTipY + oy + 7.2} ${stemX + 9.2} ${stemTipY + oy + 16.5}
              C${stemX + 9.0} ${stemTipY + oy + 11.0} ${stemX + 5.2} ${stemTipY + oy + 8.0} ${stemX} ${stemTipY + oy + 6.4} Z`,
          fill: color,
        }, parent);
      } else {
        // Stem goes DOWN, flag curves up-right
        el('path', {
          d: `M${stemX} ${stemTipY + oy}
              C${stemX + 3.2} ${stemTipY + oy - 4.8} ${stemX + 10.8} ${stemTipY + oy - 7.2} ${stemX + 9.2} ${stemTipY + oy - 16.5}
              C${stemX + 9.0} ${stemTipY + oy - 11.0} ${stemX + 5.2} ${stemTipY + oy - 8.0} ${stemX} ${stemTipY + oy - 6.4} Z`,
          fill: color,
        }, parent);
      }
    }
  }

  function drawRest(parent, x, staffTop, dur, color = '#171a21') {
    const line3 = staffTop + LINE_SPACE * 2;
    const line4 = staffTop + LINE_SPACE;

    if (dur === 'whole') {
      // Whole rest hangs beneath line 4 (2nd line from top)
      el('rect', { x: x - 6.5, y: line4, width: 13, height: 5.5, fill: color }, parent);
    } else if (dur === 'half') {
      // Half rest sits on top of line 3 (middle line)
      el('rect', { x: x - 6.5, y: line3 - 5.5, width: 13, height: 5.5, fill: color }, parent);
    } else if (dur === 'quarter') {
      // Authentic calligraphic quarter rest
      el('path', {
        d: `M${x - 2.6} ${staffTop + 6.2}
            L${x + 4.4} ${staffTop + 14.5}
            C${x + 1.4} ${staffTop + 17.5} ${x - 0.5} ${staffTop + 18.8} ${x - 1.6} ${staffTop + 21.5}
            L${x + 4.8} ${staffTop + 29.0}
            C${x + 1.5} ${staffTop + 27.6} ${x - 1.6} ${staffTop + 28.4} ${x - 2.1} ${staffTop + 31.8}
            C${x - 0.9} ${staffTop + 33.4} ${x + 0.6} ${staffTop + 34.4} ${x + 2.0} ${staffTop + 35.4}
            C${x - 1.8} ${staffTop + 34.8} ${x - 4.7} ${staffTop + 31.8} ${x - 4.3} ${staffTop + 28.6}
            C${x - 3.9} ${staffTop + 26.0} ${x - 1.6} ${staffTop + 25.0} ${x + 0.7} ${staffTop + 25.8}
            L${x - 4.6} ${staffTop + 19.6}
            C${x - 1.8} ${staffTop + 16.5} ${x + 0.2} ${staffTop + 15.2} ${x + 1.0} ${staffTop + 12.6}
            L${x - 3.6} ${staffTop + 7.2} Z`,
        fill: color,
      }, parent);
    } else if (dur === 'eighth') {
      const y = staffTop + LINE_SPACE * 1.45;
      el('circle', { cx: x - 2.6, cy: y, r: 2.9, fill: color }, parent);
      el('path', {
        d: `M${x - 1.8} ${y + 2.0} C${x + 1.2} ${y + 3.0} ${x + 3.6} ${y + 1.0} ${x + 4.8} ${y - 2.2} L${x - 0.6} ${y + 18.2}`,
        fill: 'none', stroke: color, 'stroke-width': 1.75, 'stroke-linecap': 'round'
      }, parent);
    } else if (dur === 'sixteenth') {
      const y = staffTop + LINE_SPACE * 1.0;
      el('circle', { cx: x - 2.0, cy: y, r: 2.6, fill: color }, parent);
      el('circle', { cx: x - 4.1, cy: y + 9.2, r: 2.6, fill: color }, parent);
      el('path', {
        d: `M${x - 1.2} ${y + 1.8} C${x + 1.5} ${y + 2.6} ${x + 3.6} ${y + 0.8} ${x + 4.8} ${y - 2.0} L${x - 2.4} ${y + 26.2}`,
        fill: 'none', stroke: color, 'stroke-width': 1.65, 'stroke-linecap': 'round'
      }, parent);
      el('path', {
        d: `M${x - 3.3} ${y + 11.0} C${x - 0.8} ${y + 11.8} ${x + 1.2} ${y + 10.2} ${x + 2.4} ${y + 7.6}`,
        fill: 'none', stroke: color, 'stroke-width': 1.65, 'stroke-linecap': 'round'
      }, parent);
    }
  }

  function drawArticulation(parent, art, x, noteY, stemDir, staffTop, color = '#171a21') {
    const opp = -stemDir; // draw away from stem when possible
    let y = noteY + opp * 13;
    // Keep articulation clear of staff lines
    if (opp === -1 && y > staffTop - 7 && y < staffTop + STAFF_HEIGHT + 7) {
      y -= 4;
    } else if (opp === 1 && y > staffTop - 7 && y < staffTop + STAFF_HEIGHT + 7) {
      y += 4;
    }

    if (art === 'staccato') {
      el('circle', { cx: x, cy: y, r: 2.1, fill: color }, parent);
    } else if (art === 'tenuto') {
      el('line', { x1: x - 6, y1: y, x2: x + 6, y2: y, stroke: color, 'stroke-width': 1.9, 'stroke-linecap': 'round' }, parent);
    } else if (art === 'accent') {
      const ay = opp === -1 ? Math.min(y, staffTop - 10) : Math.max(y, staffTop + STAFF_HEIGHT + 11);
      el('path', {
        d: `M${x - 6} ${ay - 3.6} L${x + 6} ${ay} L${x - 6} ${ay + 3.6}`,
        fill: 'none', stroke: color, 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }, parent);
    } else if (art === 'fermata') {
      const fy = Math.min(noteY - 18, staffTop - 10);
      el('path', {
        d: `M${x - 10.5} ${fy + 3} C${x - 9.2} ${fy - 8.5} ${x + 9.2} ${fy - 8.5} ${x + 10.5} ${fy + 3}`,
        fill: 'none', stroke: color, 'stroke-width': 1.8, 'stroke-linecap': 'round'
      }, parent);
      el('circle', { cx: x, cy: fy + 1.4, r: 1.9, fill: color }, parent);
    }
  }

  // Layout cache for hit-testing mouse interactions accurately
  let layoutSystems = [];
  let layoutNotes = [];

  function computeBeamsForMeasure(measureEvs, layouts) {
    // Group consecutive beamable notes:
    // In 4/4, pure eighth-note runs beam in groups of 4 (half-measure, beats 1-2 / 3-4).
    // Groups containing 16th notes split per beat (ts.beamUnit) for standard readability.
    const ts = TIME_SIGS[state.timeSig];
    const allowHalfMeasureEighths = state.timeSig === '4/4';
    const rawRuns = [];
    let current = [];
    let beatPos = 0;

    for (let i = 0; i < measureEvs.length; i++) {
      const ev = measureEvs[i];
      const b = eventBeats(ev);
      const beamable = ev.type === 'note' && (ev.dur === 'eighth' || ev.dur === 'sixteenth');
      const halfIndex = Math.floor((beatPos + 0.0001) / (allowHalfMeasureEighths ? 2 : ts.beamUnit));
      const beatIndex = Math.floor((beatPos + 0.0001) / ts.beamUnit);

      if (beamable) {
        if (current.length && current[0].halfIndex !== halfIndex) {
          rawRuns.push(current);
          current = [];
        }
        current.push({ idx: i, ev, layout: layouts[i], halfIndex, beatIndex });
      } else {
        if (current.length) {
          rawRuns.push(current);
          current = [];
        }
      }
      beatPos += b;
    }
    if (current.length) rawRuns.push(current);

    const groups = [];
    for (const run of rawRuns) {
      const hasSixteenth = run.some(item => item.ev.dur === 'sixteenth');
      if (!hasSixteenth && allowHalfMeasureEighths) {
        if (run.length >= 2) groups.push(run);
      } else {
        let sub = [];
        for (const item of run) {
          if (sub.length && sub[0].beatIndex !== item.beatIndex) {
            if (sub.length >= 2) groups.push(sub);
            sub = [];
          }
          sub.push(item);
        }
        if (sub.length >= 2) groups.push(sub);
      }
    }
    return groups;
  }

  function render() {
    const svg = document.getElementById('scoreSvg');
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    layoutSystems = [];
    layoutNotes = [];

    const ts = TIME_SIGS[state.timeSig];
    const ks = KEY_SIGS[state.keySig];

    // Group measures into explicit staff lines using m.newStaff markers
    const usableW = PAGE_WIDTH - LEFT_MARGIN - RIGHT_MARGIN;
    const systemRanges = getSystemRanges();
    const numSystems = Math.max(1, systemRanges.length);
    const totalH = TOP_OFFSET + numSystems * SYSTEM_HEIGHT + (numSystems === 1 ? 26 : 14);

    svg.setAttribute('viewBox', `0 0 ${PAGE_WIDTH} ${totalH}`);

    // Track previous note position for ties across notes
    let prevNoteRendered = null;
    const systemMeasuresInfo = [];
    const systemRightX = [];

    for (let sysIdx = 0; sysIdx < numSystems; sysIdx++) {
      const staffTop = TOP_OFFSET + sysIdx * SYSTEM_HEIGHT;
      const { start: startM, end: endM } = systemRanges[sysIdx];
      const mCount = endM - startM;

      // 1. Draw the 5 crisp staff lines
      const staffX1 = (state.brackets.length > 0 && numSystems >= 2) ? LEFT_MARGIN + 8 : LEFT_MARGIN;
      const staffX2 = LEFT_MARGIN + usableW;
      systemMeasuresInfo[sysIdx] = [];
      systemRightX[sysIdx] = staffX2;
      for (let i = 0; i < 5; i++) {
        const y = staffTop + i * LINE_SPACE;
        el('line', {
          x1: staffX1, y1: y, x2: staffX2, y2: y,
          stroke: '#363b47', 'stroke-width': 1.05
        }, svg);
      }

      // Opening barline at left edge
      el('line', {
        x1: staffX1, y1: staffTop, x2: staffX1, y2: staffTop + STAFF_HEIGHT,
        stroke: '#171a21', 'stroke-width': 1.5
      }, svg);

      // 2. Clickable Clef (Treble 𝄞 / Bass 𝄢)
      const sysClef = (state.measures[startM] && state.measures[startM].clef === 'bass') ? 'bass' : 'treble';
      const clefGroup = el('g', {
        class: 'clef-hit',
        'data-staff-start': String(startM),
        title: sysClef === 'bass' ? 'Басовый ключ (нажмите для скрипичного)' : 'Скрипичный ключ (нажмите для басового)',
      }, svg);
      el('title', {}, clefGroup).textContent = sysClef === 'bass' ? 'Басовый ключ (нажмите для скрипичного)' : 'Скрипичный ключ (нажмите для басового)';
      el('rect', { x: staffX1 + 2, y: staffTop - 10, width: 38, height: STAFF_HEIGHT + 20, fill: 'transparent' }, clefGroup);
      if (sysClef === 'bass') {
        drawBassClef(clefGroup, staffX1 + 4, staffTop, '#171a21');
      } else {
        drawTrebleClef(clefGroup, staffX1 + 6, staffTop, '#171a21');
      }
      // Subtle staff reorder arrows (↑ / ↓) right beside the staff when there are 2+ staves
      if (numSystems >= 2) {
        if (sysIdx > 0) {
          const upG = el('g', { class: 'staff-move-btn', 'data-move-staff': String(sysIdx), 'data-move-dir': '-1', title: 'Переместить стан вверх' }, svg);
          el('rect', { x: staffX2 + 4, y: staffTop + 4, width: 16, height: 16, rx: 3, fill: '#f3f5f8', stroke: '#cbd3df', 'stroke-width': 0.9 }, upG);
          el('path', { d: `M${staffX2 + 8.5} ${staffTop + 14} L${staffX2 + 12} ${staffTop + 9.5} L${staffX2 + 15.5} ${staffTop + 14}`, fill: 'none', stroke: '#265c91', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, upG);
        }
        if (sysIdx < numSystems - 1) {
          const dnG = el('g', { class: 'staff-move-btn', 'data-move-staff': String(sysIdx), 'data-move-dir': '1', title: 'Переместить стан вниз' }, svg);
          el('rect', { x: staffX2 + 4, y: staffTop + 24, width: 16, height: 16, rx: 3, fill: '#f3f5f8', stroke: '#cbd3df', 'stroke-width': 0.9 }, dnG);
          el('path', { d: `M${staffX2 + 8.5} ${staffTop + 30} L${staffX2 + 12} ${staffTop + 34.5} L${staffX2 + 15.5} ${staffTop + 30}`, fill: 'none', stroke: '#265c91', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, dnG);
        }
      }

      let cursorX = staffX1 + 42;

      // 3. Key signature accidentals (shifted down 2 steps on Bass Clef per real engraving!)
      if (ks.acc.length) {
        for (let k = 0; k < ks.acc.length; k++) {
          const accStep = sysClef === 'bass' ? ks.acc[k] - 2 : ks.acc[k];
          const ky = stepToY(accStep, staffTop);
          drawAccidental(svg, ks.type, cursorX + k * 10, ky, '#171a21', 0.92);
        }
        cursorX += ks.acc.length * 10 + 8;
      }

      // 4. Time signature (on first system only, just like real sheet music)
      if (sysIdx === 0) {
        drawTimeSig(svg, cursorX + 10, staffTop, ts);
        cursorX += 28;
      } else {
        cursorX += 8;
      }

      const measuresZoneW = staffX2 - cursorX;
      const measureW = measuresZoneW / mCount;

      for (let localM = 0; localM < mCount; localM++) {
        const mi = startM + localM;
        const m = state.measures[mi];
        const mx1 = cursorX + localM * measureW;
        const mx2 = mx1 + measureW;
        const isLastMeasure = mi === state.measures.length - 1;

        // Subtle measure number above first line
        if (localM === 0 || mi > 0) {
          el('text', {
            x: mx1 + 2, y: staffTop - 13,
            'font-family': 'Georgia, serif',
            'font-style': 'italic',
            'font-size': '11',
            fill: '#8994a6',
          }, svg).textContent = mi + 1;
        }

        // Smart Hint: highlight measure beat balance if it doesn't match time signature
        if (state.hintsEnabled) {
          const mSum = Math.round(m.events.reduce((acc, e) => acc + eventBeats(e), 0) * 100) / 100;
          if (Math.abs(mSum - ts.beatsPerMeasure) > 0.01 && m.events.length > 0) {
            const label = `${mSum}/${ts.beatsPerMeasure}`;
            const isOver = mSum > ts.beatsPerMeasure;
            el('rect', {
              x: mx2 - 44, y: staffTop - 26, width: 42, height: 15, rx: 7,
              fill: isOver ? '#fdecec' : '#fff4d6',
              stroke: isOver ? '#d96b6b' : '#d89b1c',
              'stroke-width': 0.9,
            }, svg);
            el('text', {
              x: mx2 - 23, y: staffTop - 15.2,
              'font-family': '-apple-system, sans-serif',
              'font-size': '10',
              'font-weight': '700',
              'text-anchor': 'middle',
              fill: isOver ? '#a82828' : '#8a5a00',
            }, svg).textContent = label;
          }
        }

        systemMeasuresInfo[sysIdx].push({ mi, mx1, mx2, m, isLastMeasure, staffTop });

        // Save system hit zone for pointer interaction
        layoutSystems.push({
          measureIdx: mi,
          x1: mx1,
          x2: mx2,
          y1: staffTop - 28,
          y2: staffTop + STAFF_HEIGHT + 28,
          staffTop,
        });

        // Compute horizontal layout inside measure proportionally to beats
        const innerPadL = m.repeatStart ? 30 : 22;
        const innerPadR = (isLastMeasure || m.repeatEnd) ? 30 : 18;
        const innerW = Math.max(40, measureW - innerPadL - innerPadR);

        const totalMeasureBeats = m.events.reduce((s, e) => s + eventBeats(e), 0);
        const denom = Math.max(ts.beatsPerMeasure, totalMeasureBeats);

        let beatOffset = 0;
        const noteLayouts = m.events.map((ev) => {
          const b = eventBeats(ev);
          const accExtra = ev.acc ? 5.5 : 0;
          const useStableLayout = !!(lockedPopAnchor && durPopover.classList.contains('open'));
          const x = useStableLayout
            ? mx1 + innerPadL + (m.events.indexOf(ev) / Math.max(1, m.events.length)) * innerW + accExtra
            : mx1 + innerPadL + (beatOffset / denom) * innerW + (b / denom) * innerW * 0.22 + accExtra;
          const y = ev.type === 'rest' ? staffTop + STAFF_HEIGHT / 2 : stepToY(ev.step, staffTop);
          const stemDir = ev.step >= 6 ? 1 : -1; // B4 (6) and above -> stems DOWN
          // Behind Bars: standard stem = 1 octave (3.5 spaces = 38.5px); extend to middle line (B4) on far ledger lines
          const middleY = stepToY(6, staffTop);
          let stemTipY = y + stemDir * 36;
          if (ev.step < 0 && stemTipY > middleY) stemTipY = middleY;
          if (ev.step > 12 && stemTipY < middleY) stemTipY = middleY;
          beatOffset += b;
          return { x, y, stemDir, stemTipY };
        });

        // Compute beams before drawing individual notes
        const beamGroups = computeBeamsForMeasure(m.events, noteLayouts);
        const beamedIdx = new Set();
        for (const grp of beamGroups) {
          // Choose shared stem direction based on furthest note from middle line (step 6)
          let maxDist = -1;
          let sharedDir = -1;
          for (const item of grp) {
            const dist = Math.abs(item.ev.step - 6);
            if (dist >= maxDist) {
              maxDist = dist;
              sharedDir = item.ev.step >= 6 ? 1 : -1;
            }
          }
          const first = grp[0].layout;
          const last = grp[grp.length - 1].layout;
          const rawSlope = Math.abs(last.y - first.y) < 0.5 ? 0 : (last.y - first.y) / Math.max(1, last.x - first.x);
          const clampedSlope = Math.max(-0.26, Math.min(0.26, rawSlope));

          // Compute base beam line so every note has at least 30px stem
          let baseY = first.y + sharedDir * 35;
          for (const item of grp) {
            const projected = baseY + clampedSlope * (item.layout.x - first.x);
            const stemLen = sharedDir * (projected - item.layout.y);
            if (stemLen < 30) {
              baseY += sharedDir * (30 - stemLen);
            }
          }

          for (const item of grp) {
            item.layout.stemDir = sharedDir;
            item.layout.stemTipY = baseY + clampedSlope * (item.layout.x - first.x);
            beamedIdx.add(item.idx);
          }

          const allStacked = grp.every(item => item.ev.type === 'note' && getAllSteps(item.ev).length >= 2);
          const stemOff = sharedDir === -1 ? 5.9 : -5.9;
          const beamColor = '#171a21';

          if (allStacked) {
            // UPPER VOICE beam (always strictly stems UP, right side, beam cleanly caps top!)
            const fHighY = stepToY(getAllSteps(grp[0].ev)[getAllSteps(grp[0].ev).length - 1], staffTop);
            const lHighY = stepToY(getAllSteps(grp[grp.length - 1].ev)[getAllSteps(grp[grp.length - 1].ev).length - 1], staffTop);
            const upSlope = Math.max(-0.24, Math.min(0.24, (lHighY - fHighY) / Math.max(1, last.x - first.x)));
            let upBaseY = fHighY - 33;
            for (const item of grp) {
              const hy = stepToY(getAllSteps(item.ev)[getAllSteps(item.ev).length - 1], staffTop);
              const proj = upBaseY + upSlope * (item.layout.x - first.x);
              if (hy - proj < 28) upBaseY -= 28 - (hy - proj);
            }
            const ux1 = first.x + 5.9;
            const ux2 = last.x + 5.9;
            const uy1 = upBaseY;
            const uy2 = upBaseY + upSlope * (last.x - first.x);
            el('polygon', {
              points: `${ux1},${uy1} ${ux2},${uy2} ${ux2},${uy2 + 4.6} ${ux1},${uy1 + 4.6}`,
              fill: beamColor,
            }, svg);

            // LOWER VOICE beam (always strictly stems DOWN, left side, beam cleanly caps bottom!)
            const fLowY = stepToY(getAllSteps(grp[0].ev)[0], staffTop);
            const lLowY = stepToY(getAllSteps(grp[grp.length - 1].ev)[0], staffTop);
            const lowSlope = Math.max(-0.24, Math.min(0.24, (lLowY - fLowY) / Math.max(1, last.x - first.x)));
            let lowBaseY = fLowY + 33;
            for (const item of grp) {
              const ly = stepToY(getAllSteps(item.ev)[0], staffTop);
              const proj = lowBaseY + lowSlope * (item.layout.x - first.x);
              if (proj - ly < 28) lowBaseY += 28 - (proj - ly);
            }
            const lx1 = first.x - 5.9;
            const lx2 = last.x - 5.9;
            const ly1 = lowBaseY;
            const ly2 = lowBaseY + lowSlope * (last.x - first.x);
            el('polygon', {
              points: `${lx1},${ly1} ${lx2},${ly2} ${lx2},${ly2 - 4.6} ${lx1},${ly1 - 4.6}`,
              fill: beamColor,
            }, svg);

            // Secondary beams (sixteenths) for BOTH upper and lower voices
            for (let gIdx = 0; gIdx < grp.length; gIdx++) {
              const curr = grp[gIdx];
              if (curr.ev.dur !== 'sixteenth') continue;
              const prev16 = gIdx > 0 && grp[gIdx - 1].ev.dur === 'sixteenth';
              const next16 = gIdx < grp.length - 1 && grp[gIdx + 1].ev.dur === 'sixteenth';
              const dx = curr.layout.x - first.x;
              const ucx = curr.layout.x + 5.9;
              const ucy = upBaseY + upSlope * dx + 7.2;
              const lcx = curr.layout.x - 5.9;
              const lcy = lowBaseY + lowSlope * dx - 7.2;
              if (next16) {
                const ndx = grp[gIdx + 1].layout.x - first.x;
                const unx = grp[gIdx + 1].layout.x + 5.9;
                const uny = upBaseY + upSlope * ndx + 7.2;
                const lnx = grp[gIdx + 1].layout.x - 5.9;
                const lny = lowBaseY + lowSlope * ndx - 7.2;
                el('polygon', { points: `${ucx},${ucy} ${unx},${uny} ${unx},${uny + 4.0} ${ucx},${ucy + 4.0}`, fill: beamColor }, svg);
                el('polygon', { points: `${lcx},${lcy} ${lnx},${lny} ${lnx},${lny - 4.0} ${lcx},${lcy - 4.0}`, fill: beamColor }, svg);
              } else if (!prev16) {
                const dirHook = gIdx === grp.length - 1 ? -1 : 1;
                const uhx = ucx + dirHook * 10;
                const uhy = ucy + upSlope * (dirHook * 10);
                const lhx = lcx + dirHook * 10;
                const lhy = lcy + lowSlope * (dirHook * 10);
                el('polygon', { points: `${ucx},${ucy} ${uhx},${uhy} ${uhx},${uhy + 4.0} ${ucx},${ucy + 4.0}`, fill: beamColor }, svg);
                el('polygon', { points: `${lcx},${lcy} ${lhx},${lhy} ${lhx},${lhy - 4.0} ${lcx},${lcy - 4.0}`, fill: beamColor }, svg);
              }
            }

            for (const item of grp) {
              const dx = item.layout.x - first.x;
              item.layout.upperBeamTipY = upBaseY + upSlope * dx + 0.5;
              item.layout.lowerBeamTipY = lowBaseY + lowSlope * dx - 0.5;
              item.layout.stemDir = -1;
            }
          } else {
            const xStart = first.x + stemOff;
            const xEnd = last.x + stemOff;
            const yStart = first.stemTipY;
            const yEnd = last.stemTipY;

            // Primary beam (eighth)
            el('polygon', {
              points: `${xStart},${yStart} ${xEnd},${yEnd} ${xEnd},${yEnd - sharedDir * 4.6} ${xStart},${yStart - sharedDir * 4.6}`,
              fill: beamColor,
            }, svg);
          }

          // Secondary beams for sixteenth notes (single-voice only; stacked handled above)
          for (let gIdx = 0; !allStacked && gIdx < grp.length; gIdx++) {
            const curr = grp[gIdx];
            if (curr.ev.dur !== 'sixteenth') continue;
            const prev16 = gIdx > 0 && grp[gIdx - 1].ev.dur === 'sixteenth';
            const next16 = gIdx < grp.length - 1 && grp[gIdx + 1].ev.dur === 'sixteenth';
            const syOff = -sharedDir * 7.2;
            const cx1 = curr.layout.x + stemOff;
            const cy1 = curr.layout.stemTipY + syOff;
            if (next16) {
              const nx = grp[gIdx + 1].layout.x + stemOff;
              const ny = grp[gIdx + 1].layout.stemTipY + syOff;
              el('polygon', {
                points: `${cx1},${cy1} ${nx},${ny} ${nx},${ny - sharedDir * 4.0} ${cx1},${cy1 - sharedDir * 4.0}`,
                fill: beamColor,
              }, svg);
            } else if (!prev16) {
              const dirHook = gIdx === grp.length - 1 ? -1 : 1;
              const hx = cx1 + dirHook * 10;
              const hy = cy1 + clampedSlope * (dirHook * 10);
              el('polygon', {
                points: `${cx1},${cy1} ${hx},${hy} ${hx},${hy - sharedDir * 4.0} ${cx1},${cy1 - sharedDir * 4.0}`,
                fill: beamColor,
              }, svg);
            }
          }
        }

        // Draw each event (note / rest)
        for (let ei = 0; ei < m.events.length; ei++) {
          const ev = m.events[ei];
          const L = noteLayouts[ei];
          const isSelected = ev.id === state.selectedId;
          const color = isSelected ? '#265c91' : '#171a21';
          const group = el('g', { class: 'note-hit', 'data-id': ev.id }, svg);
          el('rect', { class: 'play-column', x: L.x - 13, y: staffTop - 16, width: 26, height: STAFF_HEIGHT + 32, rx: 6 }, group);

          // Soft selection / playback vertical highlight column
          if (isSelected) {
            el('rect', {
              x: L.x - 13,
              y: staffTop - 16,
              width: 26,
              height: STAFF_HEIGHT + 32,
              rx: 6,
              fill: 'rgba(38, 92, 145, 0.10)',
            }, group);
          }

          // Subtle hover halo
          el('circle', {
            cx: L.x, cy: L.y, r: 14,
            fill: 'rgba(38, 92, 145, 0.08)',
            class: 'note-hover-halo',
          }, group);

          if (ev.type === 'rest') {
            drawRest(group, L.x, staffTop, ev.dur, color);
            if (ev.dotted) {
              el('circle', { cx: L.x + 11, cy: staffTop + LINE_SPACE * 1.5, r: 2.1, fill: color }, group);
            }
          } else {
            const allSteps = getAllSteps(ev);
            const lowStep = allSteps[0];
            const highStep = allSteps[allSteps.length - 1];
            const lowY = stepToY(lowStep, staffTop);
            const highY = stepToY(highStep, staffTop);

            // Ledger lines for both lowest and highest stacked notes
            drawLedgerLines(group, L.x, lowStep, staffTop, color);
            if (highStep !== lowStep) drawLedgerLines(group, L.x, highStep, staffTop, color);

            // Accidental (on primary notehead)
            if (ev.acc) {
              drawAccidental(group, ev.acc, L.x - 14.0, L.y, color, 0.88);
            }

            // Draw all stacked noteheads (offsetting adjacent seconds slightly right so they never collide)
            let prevSt = -999;
            let shiftedPrev = false;
            for (const st of allSteps) {
              const ny = stepToY(st, staffTop);
              const isSecond = (st - prevSt) === 1 && !shiftedPrev;
              const nx = isSecond ? L.x + 11.2 : L.x;
              shiftedPrev = isSecond;
              prevSt = st;
              drawNotehead(group, nx, ny, ev.dur, color);
              if (ev.dotted) {
                const onLine = st % 2 === 0;
                const dotY = onLine ? ny - HALF_SPACE : ny;
                const dotX = (isSecond ? nx : L.x) + (ev.dur === 'whole' ? 12.5 : 10.5);
                el('circle', { cx: dotX, cy: dotY, r: 2.15, fill: color }, group);
              }
            }

            // Stems & flags: two-voice split stems when stacked (upper UP, lower DOWN), single stem otherwise
            if (ev.dur !== 'whole') {
              if (allSteps.length >= 2) {
                // Upper voice: stem UP on right side
                const upX = L.x + 5.9;
                const upEndY = typeof L.upperBeamTipY === 'number' ? L.upperBeamTipY : highY - 33;
                el('line', { x1: upX, y1: highY - 1.4, x2: upX, y2: upEndY, stroke: color, 'stroke-width': 1.35 }, group);
                if (typeof L.upperBeamTipY !== 'number' && DURATIONS[ev.dur].flag > 0) {
                  drawFlag(group, upX, upEndY, -1, DURATIONS[ev.dur].flag, color);
                }
                // Lower voice: stem DOWN on left side
                const dnX = L.x - 5.9;
                const dnEndY = typeof L.lowerBeamTipY === 'number' ? L.lowerBeamTipY : lowY + 33;
                el('line', { x1: dnX, y1: lowY + 1.4, x2: dnX, y2: dnEndY, stroke: color, 'stroke-width': 1.35 }, group);
                if (typeof L.lowerBeamTipY !== 'number' && DURATIONS[ev.dur].flag > 0) {
                  drawFlag(group, dnX, dnEndY, 1, DURATIONS[ev.dur].flag, color);
                }
              } else {
                const stemX = L.x + (L.stemDir === -1 ? 5.9 : -5.9);
                const stemStartY = L.stemDir === -1 ? lowY - 1.4 : highY + 1.4;
                const stemEndY = L.stemDir === -1
                  ? Math.min(L.stemTipY, highY - 30)
                  : Math.max(L.stemTipY, lowY + 30);
                el('line', {
                  x1: stemX, y1: stemStartY,
                  x2: stemX, y2: stemEndY,
                  stroke: color, 'stroke-width': 1.35,
                }, group);

                if (!beamedIdx.has(ei) && DURATIONS[ev.dur].flag > 0) {
                  drawFlag(group, stemX, stemEndY, L.stemDir, DURATIONS[ev.dur].flag, color);
                }
              }
            }

            // Articulation / Fermata
            if (ev.articulation) {
              drawArticulation(group, ev.articulation, L.x, L.y, L.stemDir, staffTop, color);
            }

            // Tie / Slur curving from previous note if ev.tie is true
            // If stacked (2 voices), draw graceful curved tie arcs BOTH above AND below!
            if (ev.tie && prevNoteRendered && prevNoteRendered.sysIdx === sysIdx) {
              const px = prevNoteRendered.x + 3;
              const nx = L.x - 3;
              const midX = (px + nx) / 2;
              const drawArc = (y1, y2, dir, depth) => {
                const sy = y1 + dir * 7;
                const ey = y2 + dir * 7;
                const my = (sy + ey) / 2 + dir * depth;
                el('path', {
                  d: `M${px} ${sy} Q${midX} ${my} ${nx} ${ey}`,
                  fill: 'none', stroke: color, 'stroke-width': 1.85, 'stroke-linecap': 'round'
                }, group);
                el('path', {
                  d: `M${px} ${sy} Q${midX} ${my + dir * 2.1} ${nx} ${ey}`,
                  fill: 'none', stroke: color, 'stroke-width': 0.85, 'stroke-linecap': 'round', opacity: 0.68
                }, group);
              };

              if (allSteps.length >= 2 || prevNoteRendered.isStacked) {
                const pHighY = prevNoteRendered.highY !== undefined ? prevNoteRendered.highY : prevNoteRendered.y;
                const pLowY  = prevNoteRendered.lowY  !== undefined ? prevNoteRendered.lowY  : prevNoteRendered.y;
                const sameHigh = prevNoteRendered.highStep === highStep;
                const sameLow  = prevNoteRendered.lowStep === lowStep;
                const isBeamedGroup = typeof L.upperBeamTipY === 'number' || prevNoteRendered.isBeamed;
                if (sameHigh && sameLow && !isBeamedGroup) {
                  // True sustained TIE (like half -> quarter across barline in «Чобан тера овчице»):
                  // graceful arcs hugging BOTH noteheads above and below!
                  drawArc(pHighY, highY, -1, 12);
                  drawArc(pLowY,  lowY,   1, 14);
                } else {
                  // Slur over beamed eighths/sixteenths OR different pitches:
                  // always arc cleanly ABOVE all stems and beams (like «чи-це» / «да-не»)!
                  const pTop = prevNoteRendered.topStemY !== undefined ? prevNoteRendered.topStemY : pHighY - 34;
                  const cTop = Math.min(typeof L.upperBeamTipY === 'number' ? L.upperBeamTipY : highY - 33, highY - 33);
                  const topLine = Math.min(pTop, cTop) - 2;
                  drawArc(topLine, topLine, -1, 16);
                }
              } else {
                const isSamePitch = prevNoteRendered.step === ev.step;
                if (isSamePitch) {
                  const curveDir = L.stemDir === -1 ? 1 : -1;
                  drawArc(prevNoteRendered.y, L.y, curveDir, 18);
                } else {
                  // Melodic slur: sweep cleanly above stems when stems point up
                  const pTop = L.stemDir === -1 ? prevNoteRendered.y - 34 : prevNoteRendered.y;
                  const cTop = L.stemDir === -1 ? L.y - 34 : L.y;
                  drawArc(pTop, cTop, -1, 18);
                }
              }
            }

            const topStemY = allSteps.length >= 2
              ? (typeof L.upperBeamTipY === 'number' ? L.upperBeamTipY : highY - 33)
              : (L.stemDir === -1 ? L.stemTipY : L.y);
            prevNoteRendered = { x: L.x, y: L.y, highY, lowY, highStep, lowStep, topStemY, isBeamed: typeof L.upperBeamTipY === 'number', isStacked: allSteps.length >= 2, sysIdx, step: ev.step };
          }

          // Fingering number (1-5) above the note (e.g., piano «5» over D5 in Megalovania)
          if (ev.fingering) {
            const fy = ev.type === 'note'
              ? Math.min(staffTop - 9, stepToY(getAllSteps(ev)[getAllSteps(ev).length - 1], staffTop) - (L.stemDir === -1 ? 42 : 12))
              : staffTop - 9;
            el('text', {
              x: L.x,
              y: fy,
              'font-family': 'Georgia, "Times New Roman", serif',
              'font-size': '11.5',
              'font-weight': '600',
              'text-anchor': 'middle',
              fill: '#2c3442',
            }, group).textContent = String(ev.fingering);
          }

          // Chord symbol above the staff (e.g., G, C, D, Am, D7)
          if (ev.chord) {
            el('text', {
              x: L.x,
              y: staffTop - 22,
              'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
              'font-weight': '700',
              'font-size': '14',
              'text-anchor': 'middle',
              fill: '#1b2738',
            }, group).textContent = ev.chord;
          }

          // Dynamic marking beneath the staff
          if (ev.dyn) {
            el('text', {
              x: L.x,
              y: staffTop + STAFF_HEIGHT + 28,
              'font-family': 'Georgia, "Times New Roman", serif',
              'font-style': 'italic',
              'font-weight': '700',
              'font-size': '15.5',
              'text-anchor': 'middle',
              fill: '#1f2937',
            }, group).textContent = ev.dyn;
          }

          // Clickable hit target
          el('rect', {
            x: L.x - 14,
            y: staffTop - 16,
            width: 28,
            height: STAFF_HEIGHT + 34,
            fill: 'transparent',
          }, group);

          layoutNotes.push({ id: ev.id, measureIdx: mi, eventIdx: ei, x: L.x, y: L.y });
        }

        // Opening repeat barline ||:
        if (m.repeatStart) {
          el('line', { x1: mx1 + 1.5, y1: staffTop, x2: mx1 + 1.5, y2: staffTop + STAFF_HEIGHT, stroke: '#171a21', 'stroke-width': 3.2 }, svg);
          el('line', { x1: mx1 + 6, y1: staffTop, x2: mx1 + 6, y2: staffTop + STAFF_HEIGHT, stroke: '#171a21', 'stroke-width': 1.2 }, svg);
          el('circle', { cx: mx1 + 11.5, cy: staffTop + LINE_SPACE * 1.5, r: 2.2, fill: '#171a21' }, svg);
          el('circle', { cx: mx1 + 11.5, cy: staffTop + LINE_SPACE * 2.5, r: 2.2, fill: '#171a21' }, svg);
        }

        // Closing barlines (:|| repeat end, final thick-thin barline, or normal single barline)
        if (m.repeatEnd) {
          el('circle', { cx: mx2 - 11.5, cy: staffTop + LINE_SPACE * 1.5, r: 2.2, fill: '#171a21' }, svg);
          el('circle', { cx: mx2 - 11.5, cy: staffTop + LINE_SPACE * 2.5, r: 2.2, fill: '#171a21' }, svg);
          el('line', { x1: mx2 - 6, y1: staffTop, x2: mx2 - 6, y2: staffTop + STAFF_HEIGHT, stroke: '#171a21', 'stroke-width': 1.2 }, svg);
          el('line', { x1: mx2 - 1.5, y1: staffTop, x2: mx2 - 1.5, y2: staffTop + STAFF_HEIGHT, stroke: '#171a21', 'stroke-width': 3.2 }, svg);
        } else if (isLastMeasure) {
          el('line', { x1: mx2 - 6, y1: staffTop, x2: mx2 - 6, y2: staffTop + STAFF_HEIGHT, stroke: '#171a21', 'stroke-width': 1.2 }, svg);
          el('line', { x1: mx2 - 1.5, y1: staffTop, x2: mx2 - 1.5, y2: staffTop + STAFF_HEIGHT, stroke: '#171a21', 'stroke-width': 3.2 }, svg);
        } else {
          el('line', { x1: mx2, y1: staffTop, x2: mx2, y2: staffTop + STAFF_HEIGHT, stroke: '#2c313d', 'stroke-width': 1.15 }, svg);
        }
      }
    }

    // Draw ALL left-side engraved brackets (прямые акколады)
    normalizeBrackets(numSystems);
    if (state.brackets.length > 0 && numSystems >= 2) {
      const bx = LEFT_MARGIN - 2;
      for (const b of state.brackets) {
        const bs = b.start;
        const be = b.end;
        const topY = TOP_OFFSET + bs * SYSTEM_HEIGHT - 3;
        const botY = TOP_OFFSET + be * SYSTEM_HEIGHT + STAFF_HEIGHT + 3;
        el('line', { x1: bx, y1: topY, x2: bx, y2: botY, stroke: '#171a21', 'stroke-width': 3.1, 'stroke-linecap': 'square' }, svg);
        el('path', {
          d: `M${bx - 1.5} ${topY} C${bx + 4} ${topY} ${bx + 8} ${topY - 2} ${bx + 12} ${topY - 5.5} C${bx + 9.5} ${topY + 0.5} ${bx + 5} ${topY + 3} ${bx} ${topY + 3} Z`,
          fill: '#171a21'
        }, svg);
        el('path', {
          d: `M${bx - 1.5} ${botY} C${bx + 4} ${botY} ${bx + 8} ${botY + 2} ${bx + 12} ${botY + 5.5} C${bx + 9.5} ${botY - 0.5} ${bx + 5} ${botY - 3} ${bx} ${botY - 3} Z`,
          fill: '#171a21'
        }, svg);
        const topSysY = TOP_OFFSET + bs * SYSTEM_HEIGHT;
        const botSysY = TOP_OFFSET + be * SYSTEM_HEIGHT + STAFF_HEIGHT;
        el('line', {
          x1: bx + 10, y1: topSysY, x2: bx + 10, y2: botSysY,
          stroke: '#171a21', 'stroke-width': 1.4
        }, svg);

        // Unified grand-staff barlines, repeats (||: / :||), and final thick-thin barline across bracketed staves
        const refList = systemMeasuresInfo[bs] || [];
        const rightEdgeX = systemRightX[bs] || (PAGE_WIDTH - RIGHT_MARGIN);
        let anyEndIsRepeat = false;
        let anyEndIsFinal = false;
        for (let s = bs; s <= be; s++) {
          const sList = systemMeasuresInfo[s] || [];
          const last = sList[sList.length - 1];
          if (last) {
            if (last.m.repeatEnd) anyEndIsRepeat = true;
            if (last.isLastMeasure) anyEndIsFinal = true;
          }
        }

        // Draw continuous right-edge closing barline (repeat end, final thick-thin, or single barline)
        if (anyEndIsRepeat || anyEndIsFinal) {
          el('line', { x1: rightEdgeX - 6, y1: topSysY, x2: rightEdgeX - 6, y2: botSysY, stroke: '#171a21', 'stroke-width': 1.2 }, svg);
          el('line', { x1: rightEdgeX - 1.5, y1: topSysY, x2: rightEdgeX - 1.5, y2: botSysY, stroke: '#171a21', 'stroke-width': 3.2 }, svg);
          if (anyEndIsRepeat) {
            // Ensure matching repeat dots on all bracketed staves at the right edge
            for (let s = bs; s <= be; s++) {
              const sList = systemMeasuresInfo[s] || [];
              const last = sList[sList.length - 1];
              if (last && !last.m.repeatEnd) {
                el('circle', { cx: rightEdgeX - 11.5, cy: last.staffTop + LINE_SPACE * 1.5, r: 2.2, fill: '#171a21' }, svg);
                el('circle', { cx: rightEdgeX - 11.5, cy: last.staffTop + LINE_SPACE * 2.5, r: 2.2, fill: '#171a21' }, svg);
              }
            }
          }
        } else {
          el('line', { x1: rightEdgeX, y1: topSysY, x2: rightEdgeX, y2: botSysY, stroke: '#2c313d', 'stroke-width': 1.15 }, svg);
        }

        // Draw continuous internal barlines and repeat barlines across aligned columns in the bracket
        for (let localM = 0; localM < refList.length; localM++) {
          const ref = refList[localM];
          let allAligned = true;
          let anyStartRep = false;
          let anyEndRep = false;
          for (let s = bs; s <= be; s++) {
            const sList = systemMeasuresInfo[s] || [];
            const item = sList[localM];
            if (!item || Math.abs(item.mx1 - ref.mx1) > 2 || Math.abs(item.mx2 - ref.mx2) > 2) {
              allAligned = false;
              break;
            }
            if (item.m.repeatStart) anyStartRep = true;
            if (item.m.repeatEnd) anyEndRep = true;
          }
          if (!allAligned) continue;

          if (anyStartRep) {
            el('line', { x1: ref.mx1 + 1.5, y1: topSysY, x2: ref.mx1 + 1.5, y2: botSysY, stroke: '#171a21', 'stroke-width': 3.2 }, svg);
            el('line', { x1: ref.mx1 + 6, y1: topSysY, x2: ref.mx1 + 6, y2: botSysY, stroke: '#171a21', 'stroke-width': 1.2 }, svg);
            for (let s = bs; s <= be; s++) {
              const item = systemMeasuresInfo[s][localM];
              if (!item.m.repeatStart) {
                el('circle', { cx: ref.mx1 + 11.5, cy: item.staffTop + LINE_SPACE * 1.5, r: 2.2, fill: '#171a21' }, svg);
                el('circle', { cx: ref.mx1 + 11.5, cy: item.staffTop + LINE_SPACE * 2.5, r: 2.2, fill: '#171a21' }, svg);
              }
            }
          }

          if (localM < refList.length - 1) {
            if (anyEndRep) {
              el('line', { x1: ref.mx2 - 6, y1: topSysY, x2: ref.mx2 - 6, y2: botSysY, stroke: '#171a21', 'stroke-width': 1.2 }, svg);
              el('line', { x1: ref.mx2 - 1.5, y1: topSysY, x2: ref.mx2 - 1.5, y2: botSysY, stroke: '#171a21', 'stroke-width': 3.2 }, svg);
              for (let s = bs; s <= be; s++) {
                const item = systemMeasuresInfo[s][localM];
                if (!item.m.repeatEnd) {
                  el('circle', { cx: ref.mx2 - 11.5, cy: item.staffTop + LINE_SPACE * 1.5, r: 2.2, fill: '#171a21' }, svg);
                  el('circle', { cx: ref.mx2 - 11.5, cy: item.staffTop + LINE_SPACE * 2.5, r: 2.2, fill: '#171a21' }, svg);
                }
              }
            } else {
              // Avoid doubling over a neighbor repeatStart thick line
              const nextStartsRep = refList[localM + 1] && (() => {
                for (let s = bs; s <= be; s++) {
                  const nx = systemMeasuresInfo[s][localM + 1];
                  if (nx && nx.m.repeatStart) return true;
                }
                return false;
              })();
              if (!nextStartsRep) {
                el('line', { x1: ref.mx2, y1: topSysY, x2: ref.mx2, y2: botSysY, stroke: '#2c313d', 'stroke-width': 1.15 }, svg);
              }
            }
          }
        }
      }
    }

    drawOverlay();
    applyPlayingClasses();
    updateStatus();
    scheduleAutosave();
  }

  // Призрачная нота и подсветка цели перетаскивания — отдельный слой,
  // чтобы движение мыши не перерисовывало всю партитуру
  function drawOverlay() {
    const svg = document.getElementById('scoreSvg');
    svg.querySelector('#overlayLayer')?.remove();
    const layer = el('g', { id: 'overlayLayer', 'pointer-events': 'none' }, svg);

    if (dragState && dragState.kind === 'palette' && dragState.dropTarget) {
      const dt = dragState.dropTarget;
      if (dt.type === 'note') {
        const sys = layoutSystems.find(sy => sy.measureIdx === dt.note.measureIdx);
        const topY = sys ? sys.staffTop - 16 : dt.note.y - 32;
        el('rect', { x: dt.note.x - 16, y: topY, width: 32, height: STAFF_HEIGHT + 32, rx: 7,
          fill: 'rgba(38, 92, 145, 0.14)', stroke: '#265c91', 'stroke-width': 1.4, 'stroke-dasharray': '3,2' }, layer);
      } else {
        const x = dragState.payload.key === 'repeatStart' ? dt.sys.x1 + 3 : dt.sys.x2 - 3;
        el('line', { x1: x, y1: dt.sys.staffTop - 6, x2: x, y2: dt.sys.staffTop + STAFF_HEIGHT + 6,
          stroke: '#265c91', 'stroke-width': 4, 'stroke-linecap': 'round' }, layer);
      }
    }

    const h = state.hover;
    if (!h || state.isPlaying || (state.tool !== 'note' && state.tool !== 'rest')) return;
    const g = el('g', { opacity: 0.42 }, layer);
    if (state.tool === 'rest') {
      drawRest(g, h.x, h.staffTop, state.duration, '#265c91');
      return;
    }
    const hy = stepToY(h.step, h.staffTop);
    drawLedgerLines(g, h.x, h.step, h.staffTop, '#265c91');
    if (state.accidental) drawAccidental(g, state.accidental, h.x - 15, hy, '#265c91', 0.9);
    drawNotehead(g, h.x, hy, state.duration, '#265c91');
    if (state.duration !== 'whole') {
      const dir = h.step >= 6 ? 1 : -1;
      const sx = h.x + (dir === -1 ? 5.9 : -5.9);
      el('line', { x1: sx, y1: hy, x2: sx, y2: hy + dir * 35, stroke: '#265c91', 'stroke-width': 1.3 }, g);
      if (DURATIONS[state.duration].flag) drawFlag(g, sx, hy + dir * 35, dir, DURATIONS[state.duration].flag, '#265c91');
    }
    if (state.dotted) el('circle', { cx: h.x + 10.5, cy: h.step % 2 === 0 ? hy - HALF_SPACE : hy, r: 2.15, fill: '#265c91' }, g);
    const p = stepToPitchInfo(effectiveStep(h.step, getMeasureClef(h.measureIdx)));
    el('rect', { x: h.x + 16, y: hy - 12, width: 70, height: 18, rx: 4, fill: '#265c91' }, g);
    el('text', { x: h.x + 51, y: hy + 1, 'font-size': '10.5', 'font-weight': '600',
      'font-family': '-apple-system, sans-serif', 'text-anchor': 'middle', fill: '#fff' }, g).textContent = `${p.ru} (${p.letter}${p.octave})`;
  }

  // =========================================================================
  // Pointer Interaction on the SVG Staff
  // =========================================================================
  const scoreSvg = document.getElementById('scoreSvg');

  function svgPoint(evt) {
    const pt = scoreSvg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = scoreSvg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    return pt.matrixTransform(ctm.inverse());
  }

  function findSystemAt(x, y) {
    for (const sys of layoutSystems) {
      if (x >= sys.x1 && x <= sys.x2 && y >= sys.y1 && y <= sys.y2) return sys;
    }
    return null;
  }

  function insertIndexForX(measureIdx, x) {
    const candidates = layoutNotes.filter(n => n.measureIdx === measureIdx);
    for (let i = 0; i < candidates.length; i++) {
      if (x < candidates[i].x) return i;
    }
    return candidates.length;
  }

  scoreSvg.addEventListener('pointermove', (evt) => {
    if (state.tool !== 'note' && state.tool !== 'rest') {
      if (state.hover) { state.hover = null; drawOverlay(); }
      return;
    }
    const p = svgPoint(evt);
    const sys = findSystemAt(p.x, p.y);
    if (!sys) {
      if (state.hover) { state.hover = null; drawOverlay(); }
      return;
    }
    const step = yToStep(p.y, sys.staffTop);
    const clampedX = Math.max(sys.x1 + 18, Math.min(sys.x2 - 20, p.x));
    if (!state.hover || state.hover.step !== step || Math.abs(state.hover.x - clampedX) > 6 || state.hover.measureIdx !== sys.measureIdx) {
      state.hover = { measureIdx: sys.measureIdx, step, x: clampedX, staffTop: sys.staffTop };
      drawOverlay();
    }
  });

  scoreSvg.addEventListener('pointerleave', () => {
    if (state.hover) {
      state.hover = null;
      drawOverlay();
    }
  });

  // =========================================================================
  // Unified Drag & Drop: Palette Signs -> Staff, and Finger Tool Dragging
  // =========================================================================
  const dragGhost = document.getElementById('dragGhost');
  let dragState = null;
  let suppressNextClick = false;
  let suppressPaletteClick = false;

  function findNearestNoteAt(svgPt, maxDist = 36) {
    let best = null;
    let bestD = maxDist;
    for (const n of layoutNotes) {
      const dx = svgPt.x - n.x;
      const dy = svgPt.y - n.y;
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  function svgPointFromClient(clientX, clientY) {
    const pt = scoreSvg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = scoreSvg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    return pt.matrixTransform(ctm.inverse());
  }

  function showDragGhost(html, clientX, clientY) {
    dragGhost.innerHTML = html;
    dragGhost.style.left = clientX + 'px';
    dragGhost.style.top = clientY + 'px';
    dragGhost.classList.add('open');
  }

  function hideDragGhost() {
    dragGhost.classList.remove('open');
  }

  function applyPalettePayloadToTarget(payload, target) {
    if (!target) return false;
    if (payload.type === 'repeat') {
      const mi = target.type === 'measure' && target.sys ? target.sys.measureIdx :
                 target.type === 'note' && target.note ? target.note.measureIdx : null;
      if (mi === null) return false;
      const m = state.measures[mi];
      if (!m) return false;
      pushHistory();
      if (payload.key === 'repeatStart') {
        m.repeatStart = !m.repeatStart;
        showToast(m.repeatStart ? `Реприза ||: в начале такта ${mi + 1}` : 'Реприза ||: снята');
      } else {
        m.repeatEnd = !m.repeatEnd;
        showToast(m.repeatEnd ? `Реприза :|| в конце такта ${mi + 1}` : 'Реприза :|| снята');
      }
      syncPaletteToSelection();
      render();
      return true;
    }

    if (target.type !== 'note' || !target.note) return false;
    const found = findEvent(target.note.id);
    if (!found) return false;
    const ev = found.event;

    if (payload.type === 'acc') {
      if (ev.type !== 'note') {
        showToast('Знак альтерации можно поставить только на ноту');
        return false;
      }
      pushHistory();
      ev.acc = ev.acc === payload.key ? null : payload.key;
      state.selectedId = ev.id;
      previewEvent(ev, found.measureIdx);
    } else if (payload.type === 'tie') {
      if (ev.type !== 'note') {
        showToast('Лигу можно поставить только на ноту');
        return false;
      }
      pushHistory();
      ev.tie = !ev.tie;
      state.selectedId = ev.id;
    } else if (payload.type === 'art') {
      if (ev.type !== 'note') {
        showToast('Штрих можно поставить только на ноту');
        return false;
      }
      pushHistory();
      ev.articulation = ev.articulation === payload.key ? null : payload.key;
      state.selectedId = ev.id;
    } else if (payload.type === 'dyn') {
      pushHistory();
      ev.dyn = ev.dyn === payload.key ? null : payload.key;
      state.selectedId = ev.id;
    }
    syncPaletteToSelection();
    render();
    return true;
  }

  function makePaletteDraggable(btn, payload, ghostHtml) {
    btn.addEventListener('pointerdown', (evt) => {
      if (evt.button !== 0 && evt.pointerType === 'mouse') return;
      dragState = {
        kind: 'palette',
        payload,
        btn,
        ghostHtml,
        startX: evt.clientX,
        startY: evt.clientY,
        active: false,
        dropTarget: null,
      };
    });
  }

  // Register all draggable palette items from the 3 groups
  document.querySelectorAll('[data-acc]').forEach(btn => {
    const k = btn.dataset.acc;
    const sym = k === 'sharp' ? '♯' : k === 'flat' ? '♭' : '♮';
    makePaletteDraggable(btn, { type: 'acc', key: k }, sym);
  });
  document.querySelectorAll('[data-art]').forEach(btn => {
    const k = btn.dataset.art;
    makePaletteDraggable(btn, { type: 'art', key: k }, btn.innerHTML);
  });
  document.querySelectorAll('[data-dyn]').forEach(btn => {
    const k = btn.dataset.dyn;
    makePaletteDraggable(btn, { type: 'dyn', key: k }, `<i>${k}</i>`);
  });
  makePaletteDraggable(document.getElementById('btnTie'), { type: 'tie', key: 'tie' }, document.getElementById('btnTie').innerHTML);
  makePaletteDraggable(document.getElementById('btnRepeatStart'), { type: 'repeat', key: 'repeatStart' }, document.getElementById('btnRepeatStart').innerHTML);
  makePaletteDraggable(document.getElementById('btnRepeatEnd'), { type: 'repeat', key: 'repeatEnd' }, document.getElementById('btnRepeatEnd').innerHTML);

  // Prevent regular click firing after a completed palette drag
  document.querySelectorAll('[data-acc],[data-art],[data-dyn],#btnTie,#btnRepeatStart,#btnRepeatEnd').forEach(btn => {
    btn.addEventListener('click', (evt) => {
      if (suppressPaletteClick) {
        evt.stopImmediatePropagation();
        evt.preventDefault();
        suppressPaletteClick = false;
      }
    }, true);
  });

  // Start dragging any existing note/rest directly on the staff with Finger tool
  scoreSvg.addEventListener('pointerdown', (evt) => {
    if (evt.button !== 0 && evt.pointerType === 'mouse') return;
    const moveHit = evt.target.closest('.staff-move-btn');
    if (moveHit) {
      const sIdx = parseInt(moveHit.getAttribute('data-move-staff'), 10);
      const dir = parseInt(moveHit.getAttribute('data-move-dir'), 10);
      if (!isNaN(sIdx) && !isNaN(dir)) moveStaff(sIdx, dir);
      return;
    }

    const clefHit = evt.target.closest('.clef-hit');
    if (clefHit) {
      const startIdx = parseInt(clefHit.getAttribute('data-staff-start'), 10);
      if (!isNaN(startIdx) && state.measures[startIdx]) {
        pushHistory();
        const cur = state.measures[startIdx].clef === 'bass' ? 'bass' : 'treble';
        state.measures[startIdx].clef = cur === 'bass' ? 'treble' : 'bass';
        render();
        showToast(state.measures[startIdx].clef === 'bass' ? 'Басовый ключ (𝄢)' : 'Скрипичный ключ (𝄞)');
      }
      return;
    }

    const hitGroup = evt.target.closest('.note-hit');
    if (!hitGroup) return;
    if (state.tool !== 'select') return;
    const id = hitGroup.getAttribute('data-id');
    const found = findEvent(id);
    if (!found) return;

    dragState = {
      kind: 'note',
      id,
      startX: evt.clientX,
      startY: evt.clientY,
      active: false,
      historySaved: false,
    };
  });

  window.addEventListener('pointermove', (evt) => {
    if (!dragState) return;
    const dist = Math.hypot(evt.clientX - dragState.startX, evt.clientY - dragState.startY);

    if (!dragState.active) {
      if (dist < 6) return;
      dragState.active = true;
      closeDurationPopover();
      if (dragState.kind === 'palette') {
        dragState.btn.classList.add('dragging-src');
        showDragGhost(dragState.ghostHtml, evt.clientX, evt.clientY);
      } else if (dragState.kind === 'note') {
        state.selectedId = dragState.id;
      }
    }

    if (dragState.kind === 'palette') {
      dragGhost.style.left = evt.clientX + 'px';
      dragGhost.style.top = evt.clientY + 'px';
      const svgPt = svgPointFromClient(evt.clientX, evt.clientY);
      const isRepeat = dragState.payload.type === 'repeat';
      if (isRepeat) {
        const sys = findSystemAt(svgPt.x, svgPt.y);
        dragState.dropTarget = sys ? { type: 'measure', sys } : null;
      } else {
        const n = findNearestNoteAt(svgPt, 42);
        dragState.dropTarget = n ? { type: 'note', note: n } : null;
      }
      drawOverlay();
    } else if (dragState.kind === 'note') {
      evt.preventDefault();
      const found = findEvent(dragState.id);
      if (!found) return;
      const svgPt = svgPointFromClient(evt.clientX, evt.clientY);
      const sys = findSystemAt(svgPt.x, svgPt.y);
      if (!sys) return;

      const before = dragState.historySaved ? null : snapshot();
      const ev = found.event;
      let changed = false;

      // Vertical pitch change (for notes)
      if (ev.type === 'note') {
        const nextStep = yToStep(svgPt.y, sys.staffTop);
        if (nextStep !== ev.step && shiftPitch(ev, nextStep - ev.step)) {
          changed = true;
          previewEvent(ev, found.measureIdx);
        }
      }

      // Horizontal reordering / moving across measures & staves
      const targetMeasureIdx = sys.measureIdx;
      const otherNotes = layoutNotes.filter(n => n.measureIdx === targetMeasureIdx && n.id !== dragState.id);
      let newIdx = otherNotes.length;
      for (let i = 0; i < otherNotes.length; i++) {
        if (svgPt.x < otherNotes[i].x) {
          newIdx = i;
          break;
        }
      }

      if (targetMeasureIdx !== found.measureIdx || newIdx !== found.eventIdx) {
        state.measures[found.measureIdx].events.splice(found.eventIdx, 1);
        state.measures[targetMeasureIdx].events.splice(newIdx, 0, ev);
        changed = true;
      }

      if (changed) {
        if (before) { pushHistory(before); dragState.historySaved = true; }
        syncPaletteToSelection();
        render();
      }
    }
  }, { passive: false });

  window.addEventListener('pointerup', () => {
    if (!dragState) return;
    const ds = dragState;
    dragState = null;

    if (ds.kind === 'palette') {
      ds.btn.classList.remove('dragging-src');
      hideDragGhost();
      if (ds.active) {
        suppressPaletteClick = true;
        setTimeout(() => { suppressPaletteClick = false; }, 120);
        if (ds.dropTarget) {
          applyPalettePayloadToTarget(ds.payload, ds.dropTarget);
        } else {
          render();
        }
      }
    } else if (ds.kind === 'note') {
      if (ds.active) {
        suppressNextClick = true;
        setTimeout(() => { suppressNextClick = false; }, 120);
        render();
      }
    }
  });

  window.addEventListener('pointercancel', () => {
    if (!dragState) return;
    if (dragState.kind === 'palette') {
      dragState.btn.classList.remove('dragging-src');
      hideDragGhost();
    }
    dragState = null;
    render();
  });

  scoreSvg.addEventListener('click', (evt) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const hitGroup = evt.target.closest('.note-hit');
    if (hitGroup) {
      const id = hitGroup.getAttribute('data-id');
      const found = findEvent(id);
      if (!found) return;

      if (state.tool === 'erase') {
        pushHistory();
        state.measures[found.measureIdx].events.splice(found.eventIdx, 1);
        if (state.selectedId === id) {
          state.selectedId = null;
          closeDurationPopover();
        }
        render();
        return;
      }

      // In 'note' mode: clicking above/below an existing notehead stacks a note on the same stem!
      if (state.tool === 'note' && found.event.type === 'note') {
        const pt = svgPoint(evt);
        const sys = findSystemAt(pt.x, pt.y);
        if (sys) {
          const clickedStep = yToStep(pt.y, sys.staffTop);
          const ev = found.event;
          if (clickedStep !== ev.step) {
            pushHistory();
            if (!Array.isArray(ev.extraSteps)) ev.extraSteps = [];
            const idx = ev.extraSteps.indexOf(clickedStep);
            if (idx >= 0) {
              ev.extraSteps.splice(idx, 1);
            } else {
              ev.extraSteps.push(clickedStep);
            }
            state.selectedId = id;
            state.explicitSelect = false;
            previewEvent(ev, found.measureIdx);
            syncPaletteToSelection();
            render();
            return;
          }
        }
      }

      // Select note/rest, audition it, and open duration slider popover!
      state.selectedId = id;
      state.explicitSelect = true;
      previewEvent(found.event, found.measureIdx);
      syncPaletteToSelection();
      render();
      openDurationPopover(id);
      return;
    }

    // Clicked on empty staff area -> place new note or rest
    if (state.tool === 'note' || state.tool === 'rest') {
      const p = svgPoint(evt);
      const sys = findSystemAt(p.x, p.y);
      if (!sys) return;

      const step = yToStep(p.y, sys.staffTop);
      const m = state.measures[sys.measureIdx];
      const ts = TIME_SIGS[state.timeSig];
      const curBeats = m.events.reduce((s, e) => s + eventBeats(e), 0);
      pushHistory();
      const newEv = newEvent(state.tool, step);
      const newBeats = eventBeats(newEv);

      const insertAt = insertIndexForX(sys.measureIdx, p.x);
      m.events.splice(insertAt, 0, newEv);
      state.selectedId = newEv.id;
      state.explicitSelect = false;

      // Auto-warn gently if measure exceeds time signature
      if (curBeats + newBeats > ts.beatsPerMeasure + 0.001) {
        showToast(`Такт ${sys.measureIdx + 1}: больше долей, чем в ${state.timeSig}`);
      }

      previewEvent(newEv, sys.measureIdx);
      closeDurationPopover();
      render();
    } else if (state.tool === 'select') {
      state.selectedId = null;
      closeDurationPopover();
      render();
    }
  });

  // =========================================================================
  // UI Controls & Sync
  // =========================================================================
  function syncPaletteToSelection() {
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    const ev = found ? found.event : null;
    document.querySelectorAll('[data-acc]').forEach(btn => {
      const a = btn.dataset.acc;
      const active = ev ? ev.acc === a : state.accidental === a;
      btn.classList.toggle('active', active);
    });
    document.querySelectorAll('[data-art]').forEach(btn => {
      const a = btn.dataset.art;
      const active = ev ? ev.articulation === a : state.articulation === a;
      btn.classList.toggle('active', active);
    });
    document.getElementById('btnTie').classList.toggle('active', ev ? !!ev.tie : false);
    const selMeasureIdx = found ? found.measureIdx : null;
    const rsIdx = selMeasureIdx !== null ? selMeasureIdx : 0;
    const reIdx = selMeasureIdx !== null ? selMeasureIdx : Math.max(0, state.measures.length - 1);
    const brs = document.getElementById('btnRepeatStart');
    const bre = document.getElementById('btnRepeatEnd');
    if (brs) brs.classList.toggle('active', !!(state.measures[rsIdx] && state.measures[rsIdx].repeatStart));
    if (bre) bre.classList.toggle('active', !!(state.measures[reIdx] && state.measures[reIdx].repeatEnd));
    document.querySelectorAll('[data-dyn]').forEach(btn => {
      btn.classList.toggle('active', ev ? ev.dyn === btn.dataset.dyn : false);
    });
  }

  function syncControls() {
    document.querySelectorAll('[data-tool]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tool === state.tool);
    });
    document.querySelectorAll('[data-dur]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.dur === state.duration);
    });
    document.getElementById('selectTimeSig').value = state.timeSig;
    document.getElementById('selectKeySig').value = state.keySig;
    document.getElementById('selectAccomp').value = state.accomp;
    document.getElementById('selectDrums').value = state.drums;
    document.getElementById('inputVolume').value = Math.round(state.volume * 100);
    document.getElementById('btnDot').classList.toggle('active', state.dotted);
    document.getElementById('keyLabel').textContent = KEY_SIGS[state.keySig].label;
    document.getElementById('tempoDisplay').textContent = state.bpm;
    document.getElementById('inputBpm').value = state.bpm;
    updateTempoName(state.bpm);
    document.getElementById('btnLoop').classList.toggle('active', state.loop);
    document.getElementById('btnMetronome').classList.toggle('active', state.metronome);
    document.getElementById('btnPulse').classList.toggle('active', state.pulse);
    scoreSvg.className.baseVal = state.tool === 'select' ? 'staff-hit-area cursor-finger' :
                                 state.tool === 'erase'  ? 'staff-hit-area cursor-erase' :
                                                           'staff-hit-area';
    syncPaletteToSelection();
    updateHistoryButtons();
  }

  function updateHintsStrip() {
    const btnH = document.getElementById('btnHints');
    const strip = document.getElementById('hintsStrip');
    const textEl = document.getElementById('hintsText');
    const chordsEl = document.getElementById('hintsChords');
    if (!btnH || !strip) return;

    btnH.classList.toggle('active', state.hintsEnabled);
    strip.classList.toggle('open', state.hintsEnabled);
    if (!state.hintsEnabled) return;

    const ts = TIME_SIGS[state.timeSig];
    const issues = [];
    state.measures.forEach((m, idx) => {
      if (!m.events.length) return;
      const sum = Math.round(m.events.reduce((acc, e) => acc + eventBeats(e), 0) * 100) / 100;
      const diff = Math.round((sum - ts.beatsPerMeasure) * 100) / 100;
      if (Math.abs(diff) > 0.01) {
        issues.push(diff > 0
          ? `Такт ${idx + 1}: лишние ${diff} доли (${sum}/${ts.beatsPerMeasure})`
          : `Такт ${idx + 1}: не хватает ${Math.abs(diff)} доли (${sum}/${ts.beatsPerMeasure})`);
      }
    });

    strip.classList.toggle('has-issue', issues.length > 0);
    if (issues.length > 0) {
      textEl.innerHTML = `<strong>Подсказка по ритму:</strong> ${issues.slice(0, 2).join(' · ')}${issues.length > 2 ? ` · и ещё ${issues.length - 2}` : ''}`;
    } else {
      textEl.innerHTML = `<strong>Всё ровно:</strong> все заполненные такты идеально сходятся в <strong>${state.timeSig}</strong>.`;
    }

    // Chord suggestions for the currently selected note
    chordsEl.innerHTML = '';
    if (state.selectedId) {
      const found = findEvent(state.selectedId);
      if (found && found.event.type === 'note') {
        const p = stepToPitchInfo(effectiveStep(found.event.step, getMeasureClef(found.measureIdx)));
        const pc = stepToMidi(found.event.step, found.event, state.keySig, {}, getMeasureClef(found.measureIdx)) % 12;
        const suggestions = diatonicChords(state.keySig).filter(c => c.pcs.includes(pc)).map(c => c.name).slice(0, 3);
        if (suggestions.length) {
          const lbl = document.createElement('span');
          lbl.style.fontSize = '11.5px';
          lbl.style.opacity = '0.8';
          lbl.style.marginRight = '2px';
          lbl.textContent = `Аккорды к ${p.ru}:`;
          chordsEl.appendChild(lbl);
          suggestions.forEach(ch => {
            const btn = document.createElement('button');
            btn.className = 'hint-chip';
            btn.style.cursor = 'pointer';
            btn.textContent = ch;
            btn.title = `Поставить аккорд ${ch} над выбранной нотой`;
            btn.onclick = () => {
              pushHistory();
              found.event.chord = ch;
              render();
              showToast(`Поставлен аккорд ${ch}`);
            };
            chordsEl.appendChild(btn);
          });
        }
      }
    }
  }

  function updateStatus() {
    const modeNames = { note: 'Нота', rest: 'Пауза', select: 'Палец', erase: 'Ластик' };
    document.getElementById('statusMode').textContent = `Режим: ${modeNames[state.tool]}`;

    const detail = document.getElementById('statusDetail');
    const selected = state.selectedId ? findEvent(state.selectedId) : null;
    if (selected) {
      const found = selected;
      if (found) {
        detail.innerHTML = `<span class="selection-chip">Такт ${found.measureIdx + 1}:</span> ${formatNoteLabel(found.event, state.keySig, getMeasureClef(found.measureIdx))}`;
      }
    } else if (state.tool === 'erase') {
      detail.textContent = 'Нажмите на ноту или паузу, чтобы удалить';
    } else if (state.tool === 'select') {
      detail.textContent = 'Нажмите на ноту или паузу, чтобы изменить длину ползунком';
    } else if (state.tool === 'rest') {
      detail.textContent = `Нажмите на стан, чтобы вставить паузу (${DURATIONS[state.duration].name.toLowerCase()})`;
    } else {
      detail.textContent = `Нажмите на стан или клавиши A–G, чтобы поставить ноту (${DURATIONS[state.duration].name.toLowerCase()}${state.dotted ? ' с точкой' : ''})`;
    }

    const mc = state.measures.length;
    const sc = getSystemRanges().length;
    const plural = (n, one, few, many) => n % 10 === 1 && n % 100 !== 11 ? one
      : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many;
    document.getElementById('measureCountLabel').textContent =
      `${sc} ${plural(sc, 'стан', 'стана', 'станов')} · ${mc} ${plural(mc, 'такт', 'такта', 'тактов')}`;
    renderMixer();
    const btnRemStaff = document.getElementById('btnRemoveStaff');
    if (btnRemStaff) btnRemStaff.disabled = sc <= 1;
    const btnBr = document.getElementById('btnToggleBracket');
    updateHintsStrip();
    if (btnBr) {
      btnBr.disabled = sc < 2;
      btnBr.classList.toggle('active', state.brackets.length > 0 && sc >= 2);
    }
    const bList = document.getElementById('bracketsList');
    if (bList) {
      normalizeBrackets(sc);
      bList.innerHTML = '';
      state.brackets.forEach((b, bi) => {
        const chip = document.createElement('div');
        chip.className = 'bracket-controls open';
        chip.innerHTML = `<span>${b.start + 1}–${b.end + 1}</span>`
          + `<button class="br-mini-btn" data-bi="${bi}" data-act="tu" title="Верх вверх"${b.start <= 0 ? ' disabled' : ''}>↖</button>`
          + `<button class="br-mini-btn" data-bi="${bi}" data-act="td" title="Верх вниз"${b.start >= b.end - 1 ? ' disabled' : ''}>↙</button>`
          + `<button class="br-mini-btn" data-bi="${bi}" data-act="bu" title="Низ вверх"${b.end <= b.start + 1 ? ' disabled' : ''}>−</button>`
          + `<button class="br-mini-btn" data-bi="${bi}" data-act="bd" title="Низ вниз"${b.end >= sc - 1 ? ' disabled' : ''}>+</button>`
          + `<button class="br-mini-btn" data-bi="${bi}" data-act="del" title="Удалить скобу">×</button>`;
        bList.appendChild(chip);
      });
    }
  }

  // Tool mode buttons
  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tool = btn.dataset.tool;
      state.hover = null;
      if (state.tool !== 'select') closeDurationPopover();
      if (state.tool === 'note' || state.tool === 'rest') state.explicitSelect = false;
      syncControls();
      render();
    });
  });



  // Accidentals
  document.querySelectorAll('[data-acc]').forEach(btn => {
    btn.addEventListener('click', () => {
      const a = btn.dataset.acc;
      if (state.selectedId) {
        const found = findEvent(state.selectedId);
        if (found && found.event.type === 'note') {
          pushHistory();
          found.event.acc = found.event.acc === a ? null : a;
          previewEvent(found.event, found.measureIdx);
          syncPaletteToSelection();
          render();
          return;
        }
      }
      state.accidental = state.accidental === a ? null : a;
      syncPaletteToSelection();
    });
  });

  // Articulations
  document.querySelectorAll('[data-art]').forEach(btn => {
    btn.addEventListener('click', () => {
      const a = btn.dataset.art;
      if (state.selectedId) {
        const found = findEvent(state.selectedId);
        if (found && found.event.type === 'note') {
          pushHistory();
          found.event.articulation = found.event.articulation === a ? null : a;
          syncPaletteToSelection();
          render();
          return;
        }
      }
      state.articulation = state.articulation === a ? null : a;
      syncPaletteToSelection();
    });
  });

  // Tie toggle
  document.getElementById('btnTie').addEventListener('click', () => {
    if (!state.selectedId) {
      showToast('Сначала выберите ноту, чтобы поставить лигу');
      return;
    }
    const found = findEvent(state.selectedId);
    if (found && found.event.type === 'note') {
      pushHistory();
      found.event.tie = !found.event.tie;
      syncPaletteToSelection();
      render();
    }
  });

  // Dynamics
  document.querySelectorAll('[data-dyn]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!state.selectedId) {
        showToast('Выберите ноту, чтобы поставить динамику (' + btn.dataset.dyn + ')');
        return;
      }
      const found = findEvent(state.selectedId);
      if (found) {
        pushHistory();
        found.event.dyn = found.event.dyn === btn.dataset.dyn ? null : btn.dataset.dyn;
        syncPaletteToSelection();
        render();
      }
    });
  });

  // Transport controls
  document.getElementById('btnPlay').addEventListener('click', () => {
    if (state.isPlaying) stopPlayback(true);
    else startPlayback();
  });

  document.getElementById('btnStop').addEventListener('click', () => stopPlayback(true));

  document.getElementById('btnLoop').addEventListener('click', () => {
    state.loop = !state.loop;
    syncControls();
    scheduleAutosave();
  });

  document.getElementById('btnMetronome').addEventListener('click', () => {
    state.metronome = !state.metronome;
    syncControls();
    scheduleAutosave();
    restartIfPlaying();
    showToast(state.metronome ? 'Метроном включён' : 'Метроном выключен');
  });

  document.getElementById('btnPulse').addEventListener('click', () => {
    state.pulse = !state.pulse;
    syncControls();
    scheduleAutosave();
    restartIfPlaying();
    showToast(state.pulse ? 'Фоновый аккомпанемент (пульс) включён' : 'Фоновый аккомпанемент выключен');
  });

  const TEMPO_PRESETS = [
    { name: 'Larghissimo', bpm: 32,  max: 36 },
    { name: 'Grave',       bpm: 40,  max: 44 },
    { name: 'Largo',       bpm: 48,  max: 52 },
    { name: 'Lento',       bpm: 56,  max: 59 },
    { name: 'Larghetto',   bpm: 62,  max: 66 },
    { name: 'Adagio',      bpm: 70,  max: 73 },
    { name: 'Adagietto',   bpm: 76,  max: 80 },
    { name: 'Andante',     bpm: 84,  max: 88 },
    { name: 'Andantino',   bpm: 92,  max: 96 },
    { name: 'Marcia',      bpm: 100, max: 104 },
    { name: 'Moderato',    bpm: 108, max: 114 },
    { name: 'Allegretto',  bpm: 120, max: 123 },
    { name: 'Animato',     bpm: 126, max: 132 },
    { name: 'Allegro',     bpm: 138, max: 145 },
    { name: 'Vivace',      bpm: 152, max: 162 },
    { name: 'Presto',      bpm: 172, max: 186 },
    { name: 'Prestissimo', bpm: 200, max: 999 },
  ];

  function updateTempoName(bpm) {
    const preset = TEMPO_PRESETS.find(p => bpm <= p.max) || TEMPO_PRESETS[TEMPO_PRESETS.length - 1];
    const tn = document.getElementById('tempoNameDisplay');
    if (tn) tn.textContent = preset.name;
    const sel = document.getElementById('selectTempoPreset');
    if (sel) sel.value = String(preset.bpm);
  }

  // Интервалы аккордов по суффиксу
  const CHORD_TYPES = {
    '': [0,4,7], 'maj': [0,4,7], 'm': [0,3,7], 'min': [0,3,7], '-': [0,3,7],
    '7': [0,4,7,10], 'maj7': [0,4,7,11], 'M7': [0,4,7,11], 'm7': [0,3,7,10], 'mmaj7': [0,3,7,11],
    'dim': [0,3,6], 'dim7': [0,3,6,9], 'm7b5': [0,3,6,10], 'aug': [0,4,8], '+': [0,4,8],
    'sus2': [0,2,7], 'sus': [0,5,7], 'sus4': [0,5,7], '7sus4': [0,5,7,10],
    '6': [0,4,7,9], 'm6': [0,3,7,9], '9': [0,4,7,10,14], 'm9': [0,3,7,10,14], 'add9': [0,4,7,14], '5': [0,7,12],
  };

  function chordSymbolToMidi(sym) {
    if (typeof sym !== 'string') return [];
    const m = sym.trim().match(/^([A-Ha-h])([#♯b♭]?)([^/]*)(?:\/([A-Ha-h])([#♯b♭]?))?$/);
    if (!m) return [];
    const pc = (letter, acc) => {
      const semi = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 }[letter.toUpperCase()];
      return (semi + (acc === '#' || acc === '♯' ? 1 : acc ? -1 : 0) + 12) % 12;
    };
    const shape = CHORD_TYPES[m[3].trim()];
    if (!shape) return [];
    const base = 48 + pc(m[1], m[2]); // малая октава
    const notes = shape.map(i => base + i);
    if (m[4]) notes.unshift(36 + pc(m[4], m[5])); // бас после «/»
    return notes;
  }

  // Диатонические аккорды тональности (мажорный звукоряд: I ii iii IV V vi)
  function diatonicChords(keySig) {
    const tonic = KEY_SIGS[keySig].tonic;
    const flats = KEY_SIGS[keySig].type === 'flat';
    const names = flats
      ? ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B']
      : ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
    return [[0,''],[7,''],[5,''],[9,'m'],[2,'m'],[4,'m']].map(([semi, q]) => {
      const root = (tonic + semi) % 12;
      return { name: names[root] + q, pcs: (q ? [0,3,7] : [0,4,7]).map(i => (root + i) % 12) };
    });
  }

  // Подобрать по аккорду на каждый такт, где его ещё нет
  function autoHarmonize() {
    const chords = diatonicChords(state.keySig);
    const picks = [];
    state.measures.forEach((m, mi) => {
      if (m.events.some(e => e.chord)) return;
      const clef = getMeasureClef(mi);
      const accState = {};
      const weight = new Array(12).fill(0);
      let beat = 0;
      let first = null;
      for (const ev of m.events) {
        if (ev.type === 'note') {
          first = first || ev;
          for (const st of getAllSteps(ev)) {
            weight[stepToMidi(st, ev, state.keySig, accState, clef) % 12] += eventBeats(ev) * (beat % 1 ? 0.5 : beat === 0 ? 2 : 1);
          }
        }
        beat += eventBeats(ev);
      }
      if (!first) return;
      const last = mi === state.measures.length - 1;
      const score = (c, i) => c.pcs.reduce((s, p) => s + weight[p], 0) - i * 0.01 + (i === 0 && (mi === 0 || last) ? 1.5 : 0);
      const best = chords.map((c, i) => [score(c, i), c.name]).sort((a, b) => b[0] - a[0])[0];
      picks.push([first, best[1]]);
    });
    if (!picks.length) {
      showToast('Нет тактов без аккордов');
      return;
    }
    pushHistory();
    picks.forEach(([ev, name]) => { ev.chord = name; });
    render();
    showToast(`Подобраны аккорды: ${picks.length} такт.`);
  }

  function setTempo(value) {
    const bpm = Math.max(24, Math.min(240, parseInt(value, 10) || 120));
    if (bpm !== state.bpm) {
      pushHistory();
      // позицию считаем по старому темпу
      const beat = currentBeat();
      state.bpm = bpm;
      if (state.isPlaying) startPlayback(beat);
    }
    syncControls();
    scheduleAutosave();
  }

  document.getElementById('selectTempoPreset').addEventListener('change', (e) => {
    setTempo(e.target.value);
    showToast(`Темп: ${e.target.options[e.target.selectedIndex].text} (${state.bpm} BPM)`);
  });
  document.getElementById('inputBpm').addEventListener('change', (e) => setTempo(e.target.value));

  document.getElementById('selectInstrument').addEventListener('change', (e) => {
    pushHistory();
    state.instrument = e.target.value;
    scheduleAutosave();
    if (state.isPlaying) restartIfPlaying();
    else previewMidi([67], state.instrument);
  });

  for (const [id, key] of [['selectAccomp', 'accomp'], ['selectDrums', 'drums']]) {
    document.getElementById(id).addEventListener('change', (e) => {
      state[key] = e.target.value;
      e.target.blur();
      scheduleAutosave();
      restartIfPlaying();
    });
  }
  document.getElementById('inputVolume').addEventListener('input', (e) => {
    state.volume = e.target.value / 100;
    if (masterGain) masterGain.gain.value = state.volume;
    scheduleAutosave();
  });

  // Длительность: меняет явно выбранную ноту, иначе задаёт длину для следующих
  function applyDuration(change) {
    const found = state.selectedId && (state.explicitSelect || state.tool === 'select') ? findEvent(state.selectedId) : null;
    if (found) {
      pushHistory();
      change(found.event);
      state.duration = found.event.dur;
      state.dotted = !!found.event.dotted;
    } else {
      change(state, true);
    }
    closeDurationPopover();
    syncControls();
    render();
  }
  const setDuration = dur => applyDuration((t, isTool) => { if (isTool) t.duration = dur; else t.dur = dur; });
  const toggleDot = () => applyDuration(t => { t.dotted = !t.dotted; });
  document.querySelectorAll('[data-dur]').forEach(btn => btn.addEventListener('click', () => setDuration(btn.dataset.dur)));
  document.getElementById('btnDot').addEventListener('click', toggleDot);
  document.getElementById('btnHarmonize').addEventListener('click', autoHarmonize);

  // Инструмент для каждого стана (когда станов больше одного)
  function renderMixer() {
    const box = document.getElementById('mixerStrip');
    const ranges = getSystemRanges();
    box.innerHTML = '';
    if (ranges.length < 2) return;
    ranges.forEach((r, i) => {
      const label = document.createElement('label');
      label.className = 'control-pill';
      label.append(`Стан ${i + 1}`);
      const sel = document.createElement('select');
      sel.add(new Option('Общий инструмент', ''));
      Object.entries(INSTRUMENTS).forEach(([k, v]) => sel.add(new Option(v.name, k)));
      sel.value = state.measures[r.start].instrument || '';
      sel.addEventListener('change', () => {
        pushHistory();
        state.measures[r.start].instrument = sel.value || null;
        render();
        restartIfPlaying();
      });
      label.append(sel);
      box.append(label);
    });
  }

  document.getElementById('selectTimeSig').addEventListener('change', (e) => {
    pushHistory();
    state.timeSig = e.target.value;
    render();
    restartIfPlaying();
  });

  document.getElementById('selectKeySig').addEventListener('change', (e) => {
    pushHistory();
    state.keySig = e.target.value;
    syncControls();
    render();
    restartIfPlaying();
  });

  document.getElementById('btnUndo').addEventListener('click', undo);
  document.getElementById('btnRedo').addEventListener('click', redo);

  document.getElementById('btnHints').addEventListener('click', () => {
    state.hintsEnabled = !state.hintsEnabled;
    render();
    showToast(state.hintsEnabled ? 'Умные подсказки включены' : 'Умные подсказки выключены');
  });

  document.getElementById('btnClear').addEventListener('click', () => {
    stopPlayback(true);
    pushHistory();
    state.measures = [{ events: [] }, { events: [] }, { events: [] }, { events: [] }];
    state.selectedId = null;
    closeDurationPopover();
    render();
    showToast('Лист очищен');
  });

  function normalizeBrackets(numSystems) {
    if (numSystems < 2) {
      state.brackets = [];
      return;
    }
    state.brackets = state.brackets
      .map(b => ({
        start: Math.max(0, Math.min(numSystems - 2, b.start)),
        end: Math.max(0, Math.min(numSystems - 1, b.end)),
      }))
      .filter(b => b.end > b.start)
      .sort((a, b) => a.start - b.start)
      .filter((b, i, all) => i === 0 || b.start > all[i - 1].end); // без пересечений
  }

  function moveStaff(sysIdx, dir) {
    const ranges = getSystemRanges();
    const targetIdx = sysIdx + dir;
    if (targetIdx < 0 || targetIdx >= ranges.length) return;
    pushHistory();
    // Slice measures grouped by staff
    const staffChunks = ranges.map(r => {
      const chunk = state.measures.slice(r.start, r.end).map(m => ({ ...m }));
      return chunk;
    });
    // Swap the two staves
    const tmp = staffChunks[sysIdx];
    staffChunks[sysIdx] = staffChunks[targetIdx];
    staffChunks[targetIdx] = tmp;
    // Rebuild flat state.measures with crisp newStaff markers
    const rebuilt = [];
    staffChunks.forEach((chunk, idx) => {
      chunk.forEach((m, mi) => {
        rebuilt.push({ ...m, newStaff: idx > 0 && mi === 0 });
      });
    });
    state.measures = rebuilt;
    closeDurationPopover();
    render();
    showToast(`Стан ${sysIdx + 1} перемещён ${dir < 0 ? 'вверх' : 'вниз'}`);
  }

  function getSystemRanges() {
    if (!state.measures.length) return [];
    const ranges = [];
    let start = 0;
    for (let i = 1; i < state.measures.length; i++) {
      if (state.measures[i].newStaff) {
        ranges.push({ start, end: i });
        start = i;
      }
    }
    ranges.push({ start, end: state.measures.length });
    return ranges;
  }

  // Duration Slider Popover Logic
  const DUR_ORDER = ['sixteenth', 'eighth', 'quarter', 'half', 'whole'];
  const durPopover = document.getElementById('durPopover');
  const popDurSlider = document.getElementById('popDurSlider');
  const popDurName = document.getElementById('popDurName');
  const popTitle = document.getElementById('popTitle');
  const popDot = document.getElementById('popDot');
  const popUp = document.getElementById('popUp');
  const popDown = document.getElementById('popDown');

  let lockedPopAnchor = null;

  function closeDurationPopover() {
    durPopover.classList.remove('open');
    lockedPopAnchor = null;
  }

  function positionDurationPopover(id) {
    const notePos = layoutNotes.find(n => n.id === id);
    const found = findEvent(id);
    const page = document.querySelector('.sheet-page');
    if (!notePos || !found || !page) {
      closeDurationPopover();
      return;
    }
    const vb = scoreSvg.viewBox.baseVal;
    const svgRect = scoreSvg.getBoundingClientRect();
    const pageRect = page.getBoundingClientRect();
    if (!vb.width || !svgRect.width) return;

    const scaleX = svgRect.width / vb.width;
    const scaleY = svgRect.height / vb.height;

    const rawPx = (svgRect.left - pageRect.left) + notePos.x * scaleX;
    const rawPy = (svgRect.top - pageRect.top) + notePos.y * scaleY;
    const px = lockedPopAnchor && lockedPopAnchor.id === id ? lockedPopAnchor.px : rawPx;
    const py = lockedPopAnchor && lockedPopAnchor.id === id ? lockedPopAnchor.py : rawPy;

    // Staff vertical bounds for the note's measure
    const sys = layoutSystems.find(sy => sy.measureIdx === notePos.measureIdx);
    const staffTopPx = sys ? (svgRect.top - pageRect.top) + sys.staffTop * scaleY : py - 22;
    const staffBotPx = sys ? staffTopPx + STAFF_HEIGHT * scaleY : py + 22;

    const popW = durPopover.offsetWidth || 186;
    const popH = durPopover.offsetHeight || 104;

    const clampedX = Math.max(popW / 2 + 10, Math.min(page.clientWidth - popW / 2 - 10, px));
    const arrowOffset = Math.max(14, Math.min(popW - 14, popW / 2 + (px - clampedX)));
    durPopover.style.setProperty('--arrow-left', `${arrowOffset}px`);

    const ev = found.event;
    // Rule: low note (step < 6, below B4) -> ABOVE; high note (step >= 6) -> BELOW
    const placeBelow = ev.type === 'note' ? ev.step >= 6 : false;

    const gap = 14;
    if (placeBelow) {
      durPopover.classList.add('below');
      // Stay clear below both the staff bottom line and any downward stem/dynamic
      const anchorBottom = Math.max(staffBotPx + (ev.dyn ? 26 * scaleY : 6), py + 36 * scaleY);
      durPopover.style.left = `${clampedX}px`;
      durPopover.style.top = `${anchorBottom + gap}px`;
    } else {
      durPopover.classList.remove('below');
      // Stay clear above both the staff top line and any upward stem/fermata
      const anchorTop = Math.min(staffTopPx - (ev.articulation === 'fermata' ? 16 * scaleY : 4), py - 34 * scaleY);
      durPopover.style.left = `${clampedX}px`;
      durPopover.style.top = `${Math.max(8, anchorTop - popH - gap)}px`;
    }
  }

  function openDurationPopover(id) {
    const found = findEvent(id);
    if (!found) {
      closeDurationPopover();
      return;
    }
    const ev = found.event;
    const idx = Math.max(0, DUR_ORDER.indexOf(ev.dur));
    popDurSlider.value = String(idx);
    popDurName.textContent = DURATIONS[ev.dur].name + (ev.dotted ? ' с точкой' : '');
    if (ev.type === 'rest') {
      popTitle.textContent = `Пауза · такт ${found.measureIdx + 1}`;
      popUp.style.display = 'none';
      popDown.style.display = 'none';
    } else {
      const allSt = getAllSteps(ev);
      const names = allSt.map(st => stepToPitchInfo(effectiveStep(st, getMeasureClef(found.measureIdx))).ru).join('+');
      popTitle.textContent = `${names} · такт ${found.measureIdx + 1}`;
      popUp.style.display = 'inline-flex';
      popDown.style.display = 'inline-flex';
    }
    popDot.classList.toggle('active', !!ev.dotted);
    document.querySelectorAll('#popTicks span').forEach(sp => {
      sp.classList.toggle('active', parseInt(sp.dataset.idx, 10) === idx);
    });
    document.querySelectorAll('.chord-btn[data-chord]').forEach(cb => {
      cb.classList.toggle('active', ev.chord === cb.dataset.chord);
    });
    document.querySelectorAll('.chord-btn[data-finger]').forEach(fb => {
      fb.classList.toggle('active', String(ev.fingering || '') === fb.dataset.finger);
    });
    const ci = document.getElementById('popChordInput');
    if (ci) ci.value = ev.chord || '';
    durPopover.classList.add('open');
    lockedPopAnchor = null;
    positionDurationPopover(id);
    // Lock current screen coordinates so adjusting duration slider never shifts the popover under your cursor!
    const notePosNow = layoutNotes.find(n => n.id === id);
    const pageNow = document.querySelector('.sheet-page');
    if (notePosNow && pageNow) {
      const vbNow = scoreSvg.viewBox.baseVal;
      const svgR = scoreSvg.getBoundingClientRect();
      const pR = pageNow.getBoundingClientRect();
      if (vbNow.width && svgR.width) {
        lockedPopAnchor = {
          id,
          px: (svgR.left - pR.left) + notePosNow.x * (svgR.width / vbNow.width),
          py: (svgR.top - pR.top) + notePosNow.y * (svgR.height / vbNow.height),
        };
      }
    }
  }

  document.querySelectorAll('.chord-btn[data-chord]').forEach(cb => {
    cb.addEventListener('click', () => {
      if (!state.selectedId) return;
      const found = findEvent(state.selectedId);
      if (!found) return;
      pushHistory();
      const val = cb.dataset.chord;
      found.event.chord = found.event.chord === val ? null : val;
      if (found.event.chord) {
        previewMidi(chordSymbolToMidi(found.event.chord), 'piano', 0.45);
      }
      render();
      openDurationPopover(state.selectedId);
    });
  });

  document.querySelectorAll('.chord-btn[data-finger]').forEach(fb => {
    fb.addEventListener('click', () => {
      if (!state.selectedId) return;
      const found = findEvent(state.selectedId);
      if (!found || found.event.type !== 'note') return;
      pushHistory();
      const val = parseInt(fb.dataset.finger, 10);
      found.event.fingering = found.event.fingering === val ? null : val;
      render();
      openDurationPopover(state.selectedId);
    });
  });

  let chordHistorySaved = false;
  document.getElementById('popChordInput').addEventListener('focus', () => { chordHistorySaved = false; });
  document.getElementById('popChordInput').addEventListener('change', (e) => {
    const val = e.target.value.trim();
    if (val && !chordSymbolToMidi(val).length) showToast(`Аккорд «${val}» не распознан — он не будет звучать`);
  });
  document.getElementById('popChordInput').addEventListener('input', (e) => {
    if (!state.selectedId) return;
    const found = findEvent(state.selectedId);
    if (!found) return;
    const val = e.target.value.trim();
    if (!chordHistorySaved) { pushHistory(); chordHistorySaved = true; }
    found.event.chord = val ? val.slice(0, 8) : null;
    document.querySelectorAll('.chord-btn').forEach(cb => {
      cb.classList.toggle('active', found.event.chord === cb.dataset.chord);
    });
    render();
  });

  popDurSlider.addEventListener('input', () => {
    if (!state.selectedId) return;
    const found = findEvent(state.selectedId);
    if (!found) return;
    const idx = parseInt(popDurSlider.value, 10);
    const nextDur = DUR_ORDER[idx] || 'quarter';
    if (found.event.dur !== nextDur) {
      pushHistory();
      found.event.dur = nextDur;
      popDurName.textContent = DURATIONS[nextDur].name + (found.event.dotted ? ' с точкой' : '');
      document.querySelectorAll('#popTicks span').forEach(sp => {
        sp.classList.toggle('active', parseInt(sp.dataset.idx, 10) === idx);
      });
      render();
      positionDurationPopover(state.selectedId);
    }
  });

  popDot.addEventListener('click', () => {
    if (!state.selectedId) return;
    const found = findEvent(state.selectedId);
    if (!found) return;
    pushHistory();
    found.event.dotted = !found.event.dotted;
    popDot.classList.toggle('active', !!found.event.dotted);
    popDurName.textContent = DURATIONS[found.event.dur].name + (found.event.dotted ? ' с точкой' : '');
    render();
    positionDurationPopover(state.selectedId);
  });

  popUp.addEventListener('click', () => {
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    if (!found || found.event.type !== 'note') return;
    const before = snapshot();
    if (shiftPitch(found.event, 1)) {
      pushHistory(before);
      previewEvent(found.event, found.measureIdx);
      render();
      openDurationPopover(state.selectedId);
    }
  });

  popDown.addEventListener('click', () => {
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    if (!found || found.event.type !== 'note') return;
    const before = snapshot();
    if (shiftPitch(found.event, -1)) {
      pushHistory(before);
      previewEvent(found.event, found.measureIdx);
      render();
      openDurationPopover(state.selectedId);
    }
  });

  document.getElementById('popDelete').addEventListener('click', () => {
    if (!state.selectedId) return;
    const found = findEvent(state.selectedId);
    if (!found) return;
    pushHistory();
    state.measures[found.measureIdx].events.splice(found.eventIdx, 1);
    state.selectedId = null;
    closeDurationPopover();
    render();
  });

  document.getElementById('popClose').addEventListener('click', () => {
    closeDurationPopover();
    render();
  });

  document.getElementById('btnRepeatStart').addEventListener('click', () => {
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    const mi = found ? found.measureIdx : 0;
    const m = state.measures[mi];
    if (!m) return;
    pushHistory();
    m.repeatStart = !m.repeatStart;
    syncPaletteToSelection();
    render();
    showToast(m.repeatStart ? `Реприза ||: в начале такта ${mi + 1}` : `Реприза ||: снята`);
  });

  document.getElementById('btnRepeatEnd').addEventListener('click', () => {
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    const mi = found ? found.measureIdx : state.measures.length - 1;
    const m = state.measures[mi];
    if (!m) return;
    pushHistory();
    m.repeatEnd = !m.repeatEnd;
    syncPaletteToSelection();
    render();
    showToast(m.repeatEnd ? `Реприза :|| в конце такта ${mi + 1}` : `Реприза :|| снята`);
  });

  document.getElementById('btnToggleBracket').addEventListener('click', () => {
    const sc = getSystemRanges().length;
    if (sc < 2) {
      showToast('Сначала добавьте второй нотный стан');
      return;
    }
    // Find the first unbracketed consecutive pair of staves (e.g., 1-2, then 3-4, then 5-6)
    const used = new Set();
    for (const b of state.brackets) {
      for (let j = b.start; j <= b.end; j++) used.add(j);
    }
    let added = null;
    for (let i = 0; i < sc - 1; i++) {
      if (!used.has(i) && !used.has(i + 1)) {
        added = { start: i, end: i + 1 };
        break;
      }
    }
    if (!added) {
      showToast('Нет свободной пары станов (добавьте ещё станы или измените текущую скобу)');
      return;
    }
    pushHistory();
    state.brackets.push(added);
    render();
    showToast(`Добавлена скоба на станах ${added.start + 1}–${added.end + 1}`);
  });

  document.getElementById('bracketsList').addEventListener('click', (evt) => {
    const btn = evt.target.closest('.br-mini-btn');
    if (!btn) return;
    const bi = parseInt(btn.dataset.bi, 10);
    const act = btn.dataset.act;
    const b = state.brackets[bi];
    const sc = getSystemRanges().length;
    if (!b) return;
    pushHistory();
    if (act === 'tu' && b.start > 0) b.start--;
    else if (act === 'td' && b.start < b.end - 1) b.start++;
    else if (act === 'bu' && b.end > b.start + 1) b.end--;
    else if (act === 'bd' && b.end < sc - 1) b.end++;
    else if (act === 'del') state.brackets.splice(bi, 1);
    render();
  });

  document.getElementById('btnAddStaff').addEventListener('click', () => {
    const ranges = getSystemRanges();
    if (ranges.length >= 32 || state.measures.length >= MAX_MEASURES) {
      showToast('Максимум 32 нотных станов на одном листе');
      return;
    }
    // Preserve exact measure count of the last staff (never reset 2 -> 4!)
    const lastRange = ranges[ranges.length - 1];
    const countToAdd = lastRange ? Math.max(1, lastRange.end - lastRange.start) : 2;
    pushHistory();
    for (let i = 0; i < countToAdd; i++) {
      state.measures.push({ events: [], newStaff: i === 0 });
    }
    closeDurationPopover();
    render();
    showToast(`Добавлен новый нотный стан (${countToAdd} такт.)`);
  });

  document.getElementById('btnRemoveStaff').addEventListener('click', () => {
    const ranges = getSystemRanges();
    if (ranges.length <= 1) return;
    const lastRange = ranges[ranges.length - 1];
    pushHistory();
    state.measures.splice(lastRange.start, lastRange.end - lastRange.start);
    state.selectedId = null;
    closeDurationPopover();
    render();
  });

  const MAX_MEASURES = 128;
  const MEASURES_PER_LINE = 4;

  // Новый такт; станы под скобкой растут вместе, длинная строка переносится
  function appendMeasure() {
    const ranges = getSystemRanges();
    const last = ranges.length - 1;
    const br = state.brackets.find(b => b.end === last);
    if (br) {
      for (let s = br.end; s >= br.start; s--) state.measures.splice(ranges[s].end, 0, { events: [] });
    } else {
      const wrap = ranges[last] && ranges[last].end - ranges[last].start >= MEASURES_PER_LINE;
      const head = wrap ? state.measures[ranges[last].start] : null;
      state.measures.push(wrap ? { events: [], newStaff: true, clef: head.clef, instrument: head.instrument } : { events: [] });
    }
  }

  document.getElementById('btnAddMeasure').addEventListener('click', () => {
    if (state.measures.length >= MAX_MEASURES) {
      showToast(`Максимум ${MAX_MEASURES} тактов на одном листе`);
      return;
    }
    pushHistory();
    appendMeasure();
    render();
  });

  document.getElementById('btnRemoveMeasure').addEventListener('click', () => {
    if (state.measures.length <= 1) return;
    const ranges = getSystemRanges();
    const br = state.brackets.find(b => b.end === ranges.length - 1);
    pushHistory();
    if (br) {
      for (let s = br.end; s >= br.start; s--) {
        if (ranges[s].end - ranges[s].start > 1) state.measures.splice(ranges[s].end - 1, 1);
      }
    } else {
      state.measures.pop();
    }
    state.selectedId = null;
    closeDurationPopover();
    render();
  });

  document.getElementById('btnCopyMeasure').addEventListener('click', () => {
    if (state.measures.length >= MAX_MEASURES) return;
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    let mi = found ? found.measureIdx : state.measures.length - 1;
    while (!found && mi > 0 && !state.measures[mi].events.length) mi--;
    pushHistory();
    const events = state.measures[mi].events.map(e => ({ ...e, extraSteps: [...(e.extraSteps || [])], id: makeId() }));
    const next = state.measures[mi + 1];
    if (next && !next.events.length && !next.newStaff) next.events = events;
    else state.measures.splice(mi + 1, 0, { events });
    state.selectedId = events.length ? events[events.length - 1].id : null;
    state.explicitSelect = false;
    closeDurationPopover();
    render();
    showToast(`Такт ${mi + 1} повторён`);
  });

  document.getElementById('btnSampleMelody').addEventListener('click', () => {
    stopPlayback(true);
    pushHistory();
    state.timeSig = '4/4';
    state.keySig = 'G';
    state.bpm = 120;
    state.measures = createSampleScore();
    state.selectedId = null;
    closeDurationPopover();
    syncControls();
    render();
    showToast('Загружена примерная мелодия');
  });

  // =========================================================================
  // Клавиатура: горячие клавиши и ввод нот буквами
  // =========================================================================
  const allEvents = () => state.measures.flatMap((m, mi) => m.events.map(ev => ({ ev, mi })));
  let clipboard = null;

  function selectEvent(id, explicit = true) {
    state.selectedId = id;
    state.explicitSelect = explicit;
    closeDurationPopover();
    render();
  }

  function deleteSelected() {
    const found = findEvent(state.selectedId);
    if (!found) return;
    pushHistory();
    state.measures[found.measureIdx].events.splice(found.eventIdx, 1);
    state.selectedId = null;
    closeDurationPopover();
    render();
  }

  // Сдвигает всю ноту (вместе с созвучием), не выходя за диапазон
  function shiftPitch(ev, delta) {
    const steps = getAllSteps(ev);
    const d = Math.max(MIN_STEP - steps[0], Math.min(MAX_STEP - steps[steps.length - 1], delta));
    if (!d) return false;
    ev.step += d;
    if (ev.extraSteps) ev.extraSteps = ev.extraSteps.map(s => s + d);
    return true;
  }

  function newEvent(type, step) {
    return {
      id: makeId(), type, step: type === 'rest' ? 6 : step, extraSteps: [],
      dur: state.duration, dotted: state.dotted,
      acc: type === 'note' ? state.accidental : null,
      articulation: type === 'note' ? state.articulation : null,
      tie: false, dyn: null, chord: null, fingering: null,
    };
  }

  // Вставка после выделенной ноты (или в конец); полный такт -> следующий
  function insertAfterSelection(ev) {
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    let mi, at;
    if (found) {
      mi = found.measureIdx;
      at = found.eventIdx + 1;
    } else {
      mi = state.measures.length - 1;
      while (mi > 0 && !state.measures[mi].events.length) mi--;
      at = state.measures[mi].events.length;
    }
    const full = TIME_SIGS[state.timeSig].beatsPerMeasure;
    const used = state.measures[mi].events.reduce((s, e) => s + eventBeats(e), 0);
    pushHistory();
    if (at === state.measures[mi].events.length && used + eventBeats(ev) > full + 0.001) {
      if (mi === state.measures.length - 1) appendMeasure();
      mi = Math.min(mi + 1, state.measures.length - 1);
      at = 0;
    }
    state.measures[mi].events.splice(at, 0, ev);
    state.selectedId = ev.id;
    state.explicitSelect = false;
    closeDurationPopover();
    render();
    previewEvent(ev, mi);
  }

  function typeNote(letterIdx) {
    // ближайшая октава к предыдущей ноте
    const found = state.selectedId ? findEvent(state.selectedId) : null;
    const notes = allEvents().filter(x => x.ev.type === 'note');
    const ref = found && found.event.type === 'note' ? found.event.step : notes.length ? notes[notes.length - 1].ev.step : 4;
    const mi = found ? found.measureIdx : state.measures.length - 1;
    const shift = getMeasureClef(mi) === 'bass' ? 12 : 0; // в басовом ключе та же строка — другая буква
    let step = letterIdx + shift;
    step += 7 * Math.round((ref - step) / 7);
    step = Math.max(MIN_STEP, Math.min(MAX_STEP, step));
    insertAfterSelection(newEvent('note', step));
  }

  window.addEventListener('keydown', (e) => {
    if (document.body.classList.contains('page-melodies')) return;
    const t = e.target;
    const isRange = t.type === 'range';
    if (t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !isRange)) return;
    const mod = e.ctrlKey || e.metaKey;
    const code = e.code; // физическая клавиша: работает и на русской раскладке
    const sel = state.selectedId ? findEvent(state.selectedId) : null;
    const handled = () => e.preventDefault();

    if (mod) {
      if (code === 'KeyZ') { handled(); e.shiftKey ? redo() : undo(); }
      else if (code === 'KeyY') { handled(); redo(); }
      else if (code === 'KeyS') { handled(); saveCurrentMelody(document.getElementById('scoreTitle').value); }
      else if ((code === 'KeyC' || code === 'KeyX') && sel) {
        handled();
        clipboard = JSON.stringify(sel.event);
        if (code === 'KeyX') deleteSelected(); else showToast('Скопировано');
      } else if (code === 'KeyV' && clipboard) {
        handled();
        insertAfterSelection({ ...JSON.parse(clipboard), id: makeId() });
      }
      return;
    }
    if (e.altKey) return;

    if (code === 'Escape') {
      fileDropdown.classList.remove('open');
      selectEvent(null);
      return;
    }
    if (code === 'Space') {
      handled();
      if (state.isPlaying) stopPlayback(true);
      else if (e.shiftKey) playFromSelection();
      else startPlayback();
      return;
    }

    const durKeys = { Digit1: 'whole', Digit2: 'half', Digit3: 'quarter', Digit4: 'eighth', Digit5: 'sixteenth' };
    const durCode = code.replace('Numpad', 'Digit');
    if (durKeys[durCode]) { setDuration(durKeys[durCode]); return; }
    if (code === 'Period') { toggleDot(); return; }

    const letters = { KeyC: 0, KeyD: 1, KeyE: 2, KeyF: 3, KeyG: 4, KeyA: 5, KeyB: 6 };
    if (letters[code] !== undefined) { handled(); typeNote(letters[code]); return; }
    if (code === 'KeyR') { handled(); insertAfterSelection(newEvent('rest', 6)); return; }

    if (isRange && code.startsWith('Arrow')) return;
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      const list = allEvents();
      if (!list.length) return;
      handled();
      const i = list.findIndex(x => x.ev.id === state.selectedId);
      const next = i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + (code === 'ArrowRight' ? 1 : -1)));
      selectEvent(list[next].ev.id);
      previewEvent(list[next].ev, list[next].mi);
      return;
    }
    if (!sel) return;
    if (code === 'Delete' || code === 'Backspace') { handled(); deleteSelected(); return; }
    if ((code === 'ArrowUp' || code === 'ArrowDown') && sel.event.type === 'note') {
      handled();
      const before = snapshot();
      if (shiftPitch(sel.event, (code === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 7 : 1))) {
        pushHistory(before);
        closeDurationPopover();
        render();
        previewEvent(sel.event, sel.measureIdx);
      }
    }
  });

  // Toast helper
  let toastTimer = null;
  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // Responsive re-layout
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { render(); if (durPopover.classList.contains('open') && state.selectedId) positionDurationPopover(state.selectedId); }, 120);
  });

  // Expose minimal clean API on window for future Step 2 (Smart Hints / Analysis)
  window.NotaListAPI = {
    getScoreState: () => ({
      title: state.title,
      bpm: state.bpm,
      timeSig: state.timeSig,
      keySig: state.keySig,
      measures: JSON.parse(JSON.stringify(state.measures)),
    }),
    getSelectedEvent: () => state.selectedId ? findEvent(state.selectedId) : null,
  };

  // =========================================================================
  // Export / Import System (.notes & .mp3 via OfflineAudioContext + lamejs)
  // =========================================================================
  const btnFileMenu = document.getElementById('btnFileMenu');
  const fileDropdown = document.getElementById('fileDropdown');
  const inputImportNotes = document.getElementById('inputImportNotes');
  const btnExportMp3 = document.getElementById('btnExportMp3');

  for (const [id, key] of [['scoreTitle', 'title'], ['scoreComposer', 'composer']]) {
    const input = document.getElementById(id);
    let saved = false;
    input.addEventListener('focus', () => { saved = false; });
    input.addEventListener('input', () => {
      if (!saved) { pushHistory(); saved = true; }
      state[key] = input.value;
      scheduleAutosave();
    });
  }

  const tabEditor = document.getElementById('tabEditor');
  const tabMelodies = document.getElementById('tabMelodies');
  const btnQuickSaveLib = document.getElementById('btnQuickSaveLib');
  const melodiesCount = document.getElementById('melodiesCount');
  const mpSaveName = document.getElementById('mpSaveName');
  const mpBtnSaveCurrent = document.getElementById('mpBtnSaveCurrent');
  const mpSearch = document.getElementById('mpSearch');
  const mpGridWrap = document.getElementById('mpGridWrap');
  const mpBtnNew = document.getElementById('mpBtnNew');
  const mpBtnImport = document.getElementById('mpBtnImport');
  const MELODIES_STORAGE_KEY = 'notalist_my_melodies_v1';
  let activeMelodyId = null;

  function switchPage(page) {
    const isMelodies = page === 'melodies';
    fileDropdown.classList.remove('open');
    closeDurationPopover();
    if (isMelodies) {
      stopPlayback(true);
      document.body.classList.add('page-melodies');
      tabEditor.classList.remove('active');
      tabEditor.setAttribute('aria-selected', 'false');
      tabMelodies.classList.add('active');
      tabMelodies.setAttribute('aria-selected', 'true');
      btnQuickSaveLib.style.display = 'none';
      mpSaveName.value = (document.getElementById('scoreTitle').value || state.title || '').trim();
      renderMelodiesPage();
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else {
      document.body.classList.remove('page-melodies');
      tabMelodies.classList.remove('active');
      tabMelodies.setAttribute('aria-selected', 'false');
      tabEditor.classList.add('active');
      tabEditor.setAttribute('aria-selected', 'true');
      btnQuickSaveLib.style.display = '';
      render();
    }
  }

  tabEditor.addEventListener('click', () => switchPage('editor'));
  tabMelodies.addEventListener('click', () => switchPage('melodies'));

  btnFileMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    fileDropdown.classList.toggle('open');
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.file-menu-wrap')) {
      fileDropdown.classList.remove('open');
    }
  });

  function safeFilename(name, ext) {
    const clean = (name || 'melody').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ');
    return (clean || 'melody') + ext;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  function buildScorePayload(overrideTitle) {
    return {
      format: 'notalist-v1',
      title: overrideTitle !== undefined ? overrideTitle : (document.getElementById('scoreTitle').value || state.title),
      composer: document.getElementById('scoreComposer').value,
      bpm: state.bpm,
      instrument: state.instrument,
      timeSig: state.timeSig,
      keySig: state.keySig,
      brackets: state.brackets,
      measures: state.measures,
      pulse: state.pulse,
      accomp: state.accomp,
      drums: state.drums,
      volume: state.volume,
    };
  }

  function loadScoreData(data, toastMsg) {
    const isObj = x => !!x && typeof x === 'object';
    if (!data || !Array.isArray(data.measures) || data.measures.length === 0 || !data.measures.every(isObj)) {
      showToast('Неверный формат мелодии');
      return false;
    }
    stopPlayback(true);
    pushHistory();
    state.title = typeof data.title === 'string' ? data.title : 'Без названия';
    state.composer = typeof data.composer === 'string' ? data.composer : '';
    state.bpm = Math.max(24, Math.min(240, parseInt(data.bpm, 10) || 120));
    state.instrument = INSTRUMENTS[data.instrument] ? data.instrument : 'piano';
    state.timeSig = TIME_SIGS[data.timeSig] ? data.timeSig : '4/4';
    state.keySig = KEY_SIGS[data.keySig] ? data.keySig : 'C';
    if (Array.isArray(data.brackets)) {
      state.brackets = data.brackets.filter(b => b && Number.isInteger(b.start) && Number.isInteger(b.end));
    } else if (data.bracketJoined) {
      state.brackets = [{ start: Number.isInteger(data.bracketStart) ? data.bracketStart : 0, end: Number.isInteger(data.bracketEnd) ? data.bracketEnd : 1 }];
    } else {
      state.brackets = [];
    }
    state.accomp = ['off', 'held', 'beat', 'arpeggio', 'bass'].includes(data.accomp) ? data.accomp : 'held';
    state.drums = ['off', 'pop', 'rock', 'hats'].includes(data.drums) ? data.drums : 'off';
    state.pulse = !!data.pulse;
    if (typeof data.volume === 'number') state.volume = Math.max(0, Math.min(1, data.volume));
    if (masterGain) masterGain.gain.value = state.volume;
    const clampStep = v => Math.max(MIN_STEP, Math.min(MAX_STEP, Math.round(v)));
    state.measures = data.measures.slice(0, MAX_MEASURES).map(m => ({
      instrument: INSTRUMENTS[m.instrument] ? m.instrument : null,
      newStaff: !!m.newStaff,
      clef: m.clef === 'bass' ? 'bass' : 'treble',
      repeatStart: !!m.repeatStart,
      repeatEnd: !!m.repeatEnd,
      events: Array.isArray(m.events) ? m.events.filter(isObj).slice(0, 64).map(ev => ({
        id: makeId(),
        type: ev.type === 'rest' ? 'rest' : 'note',
        step: Number.isFinite(ev.step) ? clampStep(ev.step) : 4,
        extraSteps: Array.isArray(ev.extraSteps) ? [...new Set(ev.extraSteps.filter(Number.isFinite).map(clampStep))] : [],
        dur: DURATIONS[ev.dur] ? ev.dur : 'quarter',
        dotted: !!ev.dotted,
        acc: ['sharp', 'flat', 'natural'].includes(ev.acc) ? ev.acc : null,
        articulation: ['staccato', 'accent', 'tenuto', 'fermata'].includes(ev.articulation) ? ev.articulation : null,
        tie: !!ev.tie,
        dyn: DYN_VELOCITY[ev.dyn] !== undefined ? ev.dyn : null,
        chord: typeof ev.chord === 'string' && ev.chord.trim() ? ev.chord.trim().slice(0, 8) : null,
        fingering: [1,2,3,4,5].includes(ev.fingering) ? ev.fingering : null,
      })) : [],
    }));
    ensureUniqueIds();
    state.selectedId = null;
    closeDurationPopover();
    document.getElementById('scoreTitle').value = state.title;
    document.getElementById('scoreComposer').value = state.composer;
    document.getElementById('selectInstrument').value = state.instrument;
    syncControls();
    render();
    if (toastMsg) showToast(toastMsg);
    return true;
  }

  // ---- My Melodies (localStorage library) ----
  function readSavedMelodies() {
    try {
      const raw = localStorage.getItem(MELODIES_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function writeSavedMelodies(list) {
    try {
      localStorage.setItem(MELODIES_STORAGE_KEY, JSON.stringify(list));
      updateMelodiesBadge(list.length);
      return true;
    } catch (_) {
      showToast('Не хватает памяти браузера');
      return false;
    }
  }

  function updateMelodiesBadge(count) {
    const n = typeof count === 'number' ? count : readSavedMelodies().length;
    melodiesCount.textContent = String(n);
    melodiesCount.style.display = n > 0 ? 'inline-block' : 'none';
  }

  function formatShortDate(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
    } catch (_) {
      return '';
    }
  }

  function renderMelodiesPage() {
    const all = readSavedMelodies();
    updateMelodiesBadge(all.length);
    const q = (mpSearch.value || '').trim().toLowerCase();
    const list = q ? all.filter(x => (x.title || '').toLowerCase().includes(q) || ((x.data && x.data.composer) || '').toLowerCase().includes(q)) : all;
    mpGridWrap.innerHTML = '';

    if (all.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.innerHTML = `
        <div class="mp-empty-title">Библиотека пока пуста</div>
        <div class="mp-empty-sub">Нажмите «Сохранить текущую», чтобы сохранить открытую мелодию прямо в браузере, или импортируйте готовый файл .notes.</div>
      `;
      mpGridWrap.appendChild(empty);
      return;
    }

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.innerHTML = `<div class="mp-empty-title">Ничего не найдено</div><div class="mp-empty-sub">Попробуйте другой запрос поиска.</div>`;
      mpGridWrap.appendChild(empty);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'mp-grid';

    list.forEach(item => {
      const card = document.createElement('article');
      card.className = 'mp-card' + (item.id === activeMelodyId ? ' active' : '');
      const d = item.data || {};
      const mCount = Array.isArray(d.measures) ? d.measures.length : 0;
      const sCount = Array.isArray(d.measures) ? Math.max(1, d.measures.filter((m, idx) => idx === 0 || m.newStaff).length) : 1;

      const top = document.createElement('div');
      top.className = 'mp-card-top';
      const titleBox = document.createElement('div');
      titleBox.style.minWidth = '0';
      const h = document.createElement('h3');
      h.className = 'mp-card-title';
      h.textContent = item.title || 'Без названия';
      titleBox.appendChild(h);
      if (d.composer && String(d.composer).trim()) {
        const comp = document.createElement('div');
        comp.className = 'mp-card-composer';
        comp.textContent = d.composer;
        titleBox.appendChild(comp);
      }
      top.appendChild(titleBox);
      if (item.id === activeMelodyId) {
        const badge = document.createElement('span');
        badge.className = 'mp-badge-open';
        badge.textContent = 'Открыта';
        top.appendChild(badge);
      }

      const meta = document.createElement('div');
      meta.className = 'mp-card-meta';
      [d.timeSig || '4/4', d.keySig || 'C', `${d.bpm || 120} BPM`, `${mCount} т.`, `${sCount} ст.`].forEach(txt => {
        const chip = document.createElement('span');
        chip.className = 'mp-chip';
        chip.textContent = txt;
        meta.appendChild(chip);
      });

      const dateEl = document.createElement('div');
      dateEl.className = 'mp-card-date';
      const dateStr = formatShortDate(item.updatedAt);
      dateEl.textContent = dateStr ? `Обновлено: ${dateStr}` : '';

      const actions = document.createElement('div');
      actions.className = 'mp-card-actions';

      const btnOpen = document.createElement('button');
      btnOpen.type = 'button';
      btnOpen.className = 'btn primary btn-open';
      btnOpen.textContent = 'Открыть';
      btnOpen.addEventListener('click', () => {
        if (loadScoreData(item.data, `Открыто: ${item.title || 'Без названия'}`)) {
          activeMelodyId = item.id;
          switchPage('editor');
        }
      });

      const btnUpd = document.createElement('button');
      btnUpd.type = 'button';
      btnUpd.className = 'btn icon-only';
      btnUpd.title = 'Перезаписать текущей партитурой из редактора';
      btnUpd.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';
      btnUpd.addEventListener('click', () => {
        if (!window.confirm(`Перезаписать «${item.title}» тем, что сейчас открыто в редакторе?`)) return;
        const cur = readSavedMelodies();
        const idx = cur.findIndex(x => x.id === item.id);
        if (idx === -1) return;
        cur[idx].data = buildScorePayload(item.title);
        cur[idx].updatedAt = Date.now();
        if (writeSavedMelodies(cur)) {
          activeMelodyId = item.id;
          renderMelodiesPage();
          showToast(`Обновлено: ${item.title}`);
        }
      });

      const btnRen = document.createElement('button');
      btnRen.type = 'button';
      btnRen.className = 'btn icon-only';
      btnRen.title = 'Переименовать';
      btnRen.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
      btnRen.addEventListener('click', () => {
        const nextName = window.prompt('Новое название мелодии:', item.title || 'Без названия');
        if (nextName === null) return;
        const clean = nextName.trim();
        if (!clean) return;
        const cur = readSavedMelodies();
        const idx = cur.findIndex(x => x.id === item.id);
        if (idx === -1) return;
        cur[idx].title = clean.slice(0, 60);
        if (cur[idx].data) cur[idx].data.title = cur[idx].title;
        cur[idx].updatedAt = Date.now();
        if (activeMelodyId === item.id) {
          state.title = cur[idx].title;
          document.getElementById('scoreTitle').value = state.title;
        }
        if (writeSavedMelodies(cur)) {
          renderMelodiesPage();
          showToast('Название обновлено');
        }
      });

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn icon-only danger';
      btnDel.title = 'Удалить';
      btnDel.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
      btnDel.addEventListener('click', () => {
        if (!window.confirm(`Удалить «${item.title}»? Отменить это нельзя.`)) return;
        const cur = readSavedMelodies().filter(x => x.id !== item.id);
        if (writeSavedMelodies(cur)) {
          if (activeMelodyId === item.id) activeMelodyId = null;
          renderMelodiesPage();
          showToast(`Удалено: ${item.title}`);
        }
      });

      actions.appendChild(btnOpen);
      actions.appendChild(btnUpd);
      actions.appendChild(btnRen);
      actions.appendChild(btnDel);

      card.appendChild(top);
      card.appendChild(meta);
      if (dateStr) card.appendChild(dateEl);
      card.appendChild(actions);
      grid.appendChild(card);
    });

    mpGridWrap.appendChild(grid);
  }

  function saveCurrentMelody(overrideName) {
    const rawName = (overrideName !== undefined ? overrideName : mpSaveName.value).trim()
      || (document.getElementById('scoreTitle').value || state.title || 'Без названия').trim();
    const title = (rawName || 'Без названия').slice(0, 60);
    const list = readSavedMelodies();
    const payload = buildScorePayload(title);
    const existingIdx = list.findIndex(x => (x.title || '').toLowerCase() === title.toLowerCase());
    if (existingIdx !== -1) {
      if (list[existingIdx].id !== activeMelodyId && !window.confirm(`Мелодия «${title}» уже есть. Заменить её?`)) return;
      list[existingIdx].title = title;
      list[existingIdx].data = payload;
      list[existingIdx].updatedAt = Date.now();
      activeMelodyId = list[existingIdx].id;
      const item = list.splice(existingIdx, 1)[0];
      list.unshift(item);
      if (writeSavedMelodies(list)) {
        state.title = title;
        document.getElementById('scoreTitle').value = title;
        if (document.body.classList.contains('page-melodies')) renderMelodiesPage();
        showToast(`Обновлено в «Мои мелодии»: ${title}`);
      }
      return;
    }
    const newItem = {
      id: 'mel_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title,
      updatedAt: Date.now(),
      data: payload,
    };
    list.unshift(newItem);
    if (writeSavedMelodies(list)) {
      activeMelodyId = newItem.id;
      state.title = title;
      document.getElementById('scoreTitle').value = title;
      if (document.body.classList.contains('page-melodies')) renderMelodiesPage();
      showToast(`Сохранено в «Мои мелодии»: ${title}`);
    }
  }

  mpBtnSaveCurrent.addEventListener('click', () => saveCurrentMelody());
  mpSaveName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveCurrentMelody();
    }
  });
  btnQuickSaveLib.addEventListener('click', () => saveCurrentMelody(document.getElementById('scoreTitle').value || state.title || 'Без названия'));
  mpSearch.addEventListener('input', renderMelodiesPage);
  mpBtnImport.addEventListener('click', () => {
    inputImportNotes.value = '';
    inputImportNotes.click();
  });
  mpBtnNew.addEventListener('click', () => {
    activeMelodyId = null;
    loadScoreData({
      title: 'Новая мелодия',
      composer: '',
      bpm: 120,
      instrument: 'piano',
      timeSig: '4/4',
      keySig: 'C',
      brackets: [],
      measures: [
        { newStaff: true, clef: 'treble', repeatStart: false, repeatEnd: false, events: [] },
        { newStaff: false, clef: 'treble', repeatStart: false, repeatEnd: false, events: [] },
      ],
    }, 'Создан чистый лист');
    switchPage('editor');
  });
  updateMelodiesBadge();

  // Export .notes
  document.getElementById('btnExportNotes').addEventListener('click', () => {
    fileDropdown.classList.remove('open');
    const payload = buildScorePayload();
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerDownload(blob, safeFilename(payload.title, '.notes'));
    showToast('Сохранено в .notes');
  });

  // Import .notes
  document.getElementById('btnImportNotes').addEventListener('click', () => {
    fileDropdown.classList.remove('open');
    inputImportNotes.value = '';
    inputImportNotes.click();
  });

  inputImportNotes.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || ''));
        if (loadScoreData(data, `Открыт файл: ${file.name}`)) {
          activeMelodyId = null;
          if (document.body.classList.contains('page-melodies')) {
            saveCurrentMelody(data.title || file.name.replace(/\.(notes|json)$/i, ''));
            renderMelodiesPage();
          }
        }
      } catch (_) {
        showToast('Не удалось прочитать файл .notes');
      }
    };
    reader.readAsText(file, 'utf-8');
  });

  function encodeWavFromAudioBuffer(buffer) {
    const numCh = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const len = buffer.length;
    const bytesPerSample = 2;
    const dataSize = len * numCh * bytesPerSample;
    const ab = new ArrayBuffer(44 + dataSize);
    const view = new DataView(ab);
    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numCh * bytesPerSample, true);
    view.setUint16(32, numCh * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);
    let offset = 44;
    const chData = [];
    for (let c = 0; c < numCh; c++) chData.push(buffer.getChannelData(c));
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-1, Math.min(1, chData[c][i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  function encodeMp3FromAudioBuffer(buffer) {
    const sampleRate = buffer.sampleRate;
    const leftF = buffer.getChannelData(0);
    const rightF = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : leftF;
    const toInt16 = (arr) => {
      const out = new Int16Array(arr.length);
      for (let i = 0; i < arr.length; i++) {
        const v = Math.max(-1, Math.min(1, arr[i]));
        out[i] = v < 0 ? v * 0x8000 : v * 0x7FFF;
      }
      return out;
    };
    const left = toInt16(leftF);
    const right = toInt16(rightF);
    const encoder = new window.lamejs.Mp3Encoder(2, sampleRate, 128);
    const mp3Chunks = [];
    const blockSize = 1152;
    for (let i = 0; i < left.length; i += blockSize) {
      const lChunk = left.subarray(i, i + blockSize);
      const rChunk = right.subarray(i, i + blockSize);
      const buf = encoder.encodeBuffer(lChunk, rChunk);
      if (buf.length > 0) mp3Chunks.push(buf);
    }
    const endBuf = encoder.flush();
    if (endBuf.length > 0) mp3Chunks.push(endBuf);
    return new Blob(mp3Chunks, { type: 'audio/mpeg' });
  }

  // =========================================================================
  // Экспорт: MP3 / WAV (офлайн-рендер тем же синтезатором) и MIDI
  // =========================================================================
  async function renderAudio(score) {
    const sampleRate = 44100;
    const spb = 60 / state.bpm;
    const frames = Math.ceil((score.totalBeats * spb + 1.4) * sampleRate);
    const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, frames, sampleRate);
    const master = createMaster(ctx, state.volume);
    score.notes.forEach(n => synthTone(ctx, master, midiToFreq(n.midi), 0.05 + n.beat * spb, n.dur * spb, n.vel, n.inst));
    score.hits.forEach(h => synthHit(ctx, master, h.type, 0.05 + h.beat * spb, h.vel));
    return ctx.startRendering();
  }

  async function exportAudio(format, button) {
    fileDropdown.classList.remove('open');
    const score = buildScore();
    if (!score.totalBeats) {
      showToast('Добавьте хотя бы одну ноту для экспорта');
      return;
    }
    button.disabled = true;
    showToast('Подготовка аудио…');
    try {
      const rendered = await renderAudio(score);
      const title = document.getElementById('scoreTitle').value || state.title;
      const mp3 = format === 'mp3' && window.lamejs && window.lamejs.Mp3Encoder;
      const blob = mp3 ? encodeMp3FromAudioBuffer(rendered) : encodeWavFromAudioBuffer(rendered);
      triggerDownload(blob, safeFilename(title, mp3 ? '.mp3' : '.wav'));
      showToast(format === 'mp3' && !mp3 ? 'Кодировщик MP3 недоступен — сохранено как .wav' : `Аудио сохранено в .${mp3 ? 'mp3' : 'wav'}`);
    } catch (err) {
      console.error(err);
      showToast('Не удалось создать аудиофайл');
    } finally {
      button.disabled = false;
    }
  }

  function encodeMidi(score) {
    const TPB = 480;
    const varLen = v => {
      const out = [v & 0x7f];
      while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80);
      return out;
    };
    const u32 = v => [v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255];
    const chunk = events => {
      events.sort((a, b) => a.tick - b.tick || a.order - b.order);
      let last = 0;
      const body = [];
      for (const e of events) { body.push(...varLen(e.tick - last), ...e.data); last = e.tick; }
      body.push(0, 0xff, 0x2f, 0);
      return [0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body];
    };
    const usPerQuarter = Math.round(60e6 / state.bpm);
    const ts = TIME_SIGS[state.timeSig];
    const tracks = [chunk([
      { tick: 0, order: 0, data: [0xff, 0x51, 3, usPerQuarter >> 16 & 255, usPerQuarter >> 8 & 255, usPerQuarter & 255] },
      { tick: 0, order: 0, data: [0xff, 0x58, 4, ts.top, Math.log2(ts.bottom), 24, 8] },
    ])];

    const groups = new Map();
    for (const n of score.notes) {
      const key = `${n.track}|${n.inst}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(n);
    }
    let channel = 0;
    const note = (ch, beat, dur, midi, vel) => [
      { tick: Math.round(beat * TPB), order: 2, data: [0x90 | ch, midi, Math.max(1, Math.min(127, Math.round(vel * 127)))] },
      { tick: Math.round((beat + dur) * TPB), order: 1, data: [0x80 | ch, midi, 0] },
    ];
    for (const list of groups.values()) {
      const ch = channel % 15 >= 9 ? channel % 15 + 1 : channel % 15; // 10-й канал — ударные
      channel++;
      tracks.push(chunk([
        { tick: 0, order: 0, data: [0xc0 | ch, INSTRUMENTS[list[0].inst].midi] },
        ...list.flatMap(n => note(ch, n.beat, n.dur, n.midi, n.vel)),
      ]));
    }
    if (score.hits.length) {
      const DRUM = { kick: 36, snare: 38, hat: 42 };
      tracks.push(chunk(score.hits.flatMap(h => note(9, h.beat, 0.2, DRUM[h.type], h.vel * 0.8))));
    }
    const header = [0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 1, 0, tracks.length, TPB >> 8, TPB & 255];
    return new Blob([new Uint8Array(header.concat(...tracks))], { type: 'audio/midi' });
  }

  btnExportMp3.addEventListener('click', () => exportAudio('mp3', btnExportMp3));
  const btnExportWav = document.getElementById('btnExportWav');
  btnExportWav.addEventListener('click', () => exportAudio('wav', btnExportWav));
  document.getElementById('btnExportMidi').addEventListener('click', () => {
    fileDropdown.classList.remove('open');
    const score = buildScore();
    if (!score.totalBeats) {
      showToast('Добавьте хотя бы одну ноту для экспорта');
      return;
    }
    triggerDownload(encodeMidi(score), safeFilename(document.getElementById('scoreTitle').value || state.title, '.mid'));
    showToast('Сохранено в .mid');
  });
  document.getElementById('btnPrint').addEventListener('click', () => {
    fileDropdown.classList.remove('open');
    state.selectedId = null;
    state.hover = null;
    closeDurationPopover();
    render();
    window.print();
  });

  // =========================================================================
  // Автосохранение черновика
  // =========================================================================
  const AUTOSAVE_KEY = 'notalist_autosave_v1';
  let autosaveTimer = null;
  let autosaveReady = false;

  function flushAutosave() {
    clearTimeout(autosaveTimer);
    if (!autosaveReady) return;
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ melodyId: activeMelodyId, loop: state.loop, metronome: state.metronome, data: buildScorePayload() }));
    } catch (_) { /* хранилище недоступно — редактор работает и без него */ }
  }

  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(flushAutosave, 400);
  }

  function restoreAutosave() {
    try {
      const saved = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) || 'null');
      if (!saved || !loadScoreData(saved.data, null)) return;
      activeMelodyId = saved.melodyId || null;
      state.loop = !!saved.loop;
      state.metronome = !!saved.metronome;
      state.history = [];
      updateHistoryButtons();
    } catch (_) { /* повреждённый черновик игнорируем */ }
  }

  window.addEventListener('pagehide', flushAutosave);

  // Initial render
  restoreAutosave();
  autosaveReady = true;
  syncControls();
  render();
})();
