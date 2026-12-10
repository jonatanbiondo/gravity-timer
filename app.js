// Gravity Timer: el acelerómetro detecta en qué cara está el celu y arranca el tiempo de esa cara.

const FACES = [
  { id: 'zp', label: 'Pantalla arriba', minutes: 5 },
  { id: 'zn', label: 'Pantalla abajo', minutes: 10 },
  { id: 'xp', label: 'Borde derecho', minutes: 15 },
  { id: 'xn', label: 'Borde izquierdo', minutes: 25 },
  { id: 'yp', label: 'Borde superior', minutes: 45 },
  { id: 'yn', label: 'Borde inferior', minutes: 0 }, // 0 = pausa
];

const GRAVITY_MIN = 7.5;   // m/s²: por debajo, el celu está en movimiento o de canto
const STABLE_MS = 400;     // cuánto tiempo debe quedarse en una cara para contar

const $ = (id) => document.getElementById(id);
const els = {
  time: $('time'), status: $('status'), pause: $('pause-btn'), reset: $('reset-btn'),
  list: $('face-list'), testView: $('test-view'), detected: $('detected'), raw: $('raw'),
  sensors: $('sensors-btn'), menu: $('menu-btn'), menuDialog: $('menu-dialog'),
  menuConfigure: $('menu-configure'), menuTest: $('menu-test'),
  dialog: $('settings-dialog'), fields: $('settings-fields'), form: $('settings-form'),
  cancel: $('settings-cancel'),
};

// ---------- Configuración ----------
function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem('gt-config') || 'null');
    if (saved) FACES.forEach((f) => { if (Number.isFinite(saved[f.id])) f.minutes = saved[f.id]; });
  } catch (_) { /* config dañada: usar valores por defecto */ }
}
function saveConfig() {
  const cfg = {};
  FACES.forEach((f) => { cfg[f.id] = f.minutes; });
  localStorage.setItem('gt-config', JSON.stringify(cfg));
}

// ---------- Detección de cara ----------
function classify(x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const m = Math.max(ax, ay, az);
  if (m < GRAVITY_MIN) return null;
  if (m === az) return z >= 0 ? 'zp' : 'zn';
  if (m === ax) return x >= 0 ? 'xp' : 'xn';
  return y >= 0 ? 'yp' : 'yn';
}

let candidate = null;
let candidateSince = 0;
let currentFace = null;

function onFace(faceId) {
  currentFace = faceId;
  renderList();
  const face = FACES.find((f) => f.id === faceId);
  if (!face) return;
  if (face.minutes > 0) startTimer(face.minutes * 60);
  else pauseTimer();
}

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g) return;
  const x = g.x || 0, y = g.y || 0, z = g.z || 0;
  els.raw.textContent = `x: ${x.toFixed(1)}  y: ${y.toFixed(1)}  z: ${z.toFixed(1)}`;

  const face = classify(x, y, z);
  els.detected.textContent = face ? FACES.find((f) => f.id === face).label : 'en movimiento';

  const now = Date.now();
  if (face !== candidate) {
    candidate = face;
    candidateSince = now;
    return;
  }
  if (face && face !== currentFace && now - candidateSince >= STABLE_MS) onFace(face);
}

// ---------- Timer ----------
let remaining = 0;     // segundos, cuando está pausado
let endAt = 0;         // timestamp de fin, cuando está corriendo
let running = false;
let tickId = null;
let audioCtx = null;
let wakeLock = null;

function startTimer(seconds) {
  remaining = seconds;
  resumeTimer();
}

function resumeTimer() {
  if (remaining <= 0) return;
  endAt = Date.now() + remaining * 1000;
  running = true;
  clearInterval(tickId);
  tickId = setInterval(update, 250);
  requestWakeLock();
  update();
}

function pauseTimer() {
  if (!running) return;
  remaining = Math.max(0, (endAt - Date.now()) / 1000);
  running = false;
  clearInterval(tickId);
  releaseWakeLock();
  update();
}

function finish() {
  running = false;
  remaining = 0;
  clearInterval(tickId);
  releaseWakeLock();
  alarm();
  update();
}

function update() {
  const secs = running ? Math.max(0, (endAt - Date.now()) / 1000) : remaining;
  const total = Math.ceil(secs);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  els.time.textContent = `${mm}:${ss}`;
  els.pause.textContent = running ? 'Pausar' : 'Seguir';
  if (running && secs <= 0) finish();
  else if (!running && remaining <= 0 && currentFace) els.status.textContent = 'Terminó. Girá el celu para elegir otro tiempo';
  else els.status.textContent = running ? 'Corriendo' : (remaining > 0 ? 'En pausa' : 'Girá el celu para elegir un tiempo');
}

// ---------- Alarma ----------
function alarm() {
  if (navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 400]);
  if (!audioCtx) return;
  for (let i = 0; i < 3; i++) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.3;
    osc.connect(gain).connect(audioCtx.destination);
    const t = audioCtx.currentTime + i * 0.5;
    osc.start(t);
    osc.stop(t + 0.3);
  }
}

// ---------- Pantalla siempre encendida ----------
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (_) { /* no disponible: el timer sigue igual */ }
}
function releaseWakeLock() {
  if (wakeLock) { wakeLock.release(); wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && running) requestWakeLock();
});

// ---------- UI ----------
function renderList() {
  els.list.innerHTML = '';
  FACES.forEach((f) => {
    const li = document.createElement('li');
    if (f.id === currentFace) li.classList.add('active');
    const name = document.createElement('span');
    name.textContent = f.label;
    const mins = document.createElement('span');
    mins.textContent = f.minutes > 0 ? `${f.minutes} min` : 'pausa';
    li.append(name, mins);
    els.list.append(li);
  });
}

async function enableSensors() {
  // iOS exige pedir permiso desde un toque del usuario.
  if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
    const res = await DeviceMotionEvent.requestPermission();
    if (res !== 'granted') { els.status.textContent = 'Sin permiso de sensores'; return; }
  }
  // Desbloquea el audio de la alarma con el mismo toque.
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  window.addEventListener('devicemotion', onMotion);
  els.sensors.disabled = true;
  els.sensors.textContent = 'Sensores activos';
  els.status.textContent = 'Girá el celu para elegir un tiempo';
}

els.sensors.addEventListener('click', enableSensors);

els.pause.addEventListener('click', () => {
  if (running) pauseTimer();
  else resumeTimer();
});

els.reset.addEventListener('click', () => {
  pauseTimer();
  remaining = 0;
  currentFace = null;
  renderList();
  update();
});

els.menu.addEventListener('click', () => {
  renderList();
  els.menuDialog.showModal();
});

els.menuTest.addEventListener('click', () => {
  els.testView.hidden = !els.testView.hidden;
});

els.menuConfigure.addEventListener('click', () => {
  els.menuDialog.close();
  openSettings();
});

function openSettings() {
  els.fields.innerHTML = '';
  FACES.forEach((f) => {
    const row = document.createElement('label');
    row.className = 'field';
    const name = document.createElement('span');
    name.textContent = f.label;
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = '240';
    input.value = String(f.minutes);
    input.dataset.id = f.id;
    row.append(name, input);
    els.fields.append(row);
  });
  els.dialog.showModal();
}

els.form.addEventListener('submit', (e) => {
  if (e.submitter && e.submitter.value === 'save') {
    els.fields.querySelectorAll('input').forEach((input) => {
      const face = FACES.find((f) => f.id === input.dataset.id);
      const n = Math.max(0, Math.min(240, parseInt(input.value, 10) || 0));
      face.minutes = n;
    });
    saveConfig();
    renderList();
  }
});
els.cancel.addEventListener('click', () => els.dialog.close());

// ---------- Arranque ----------
loadConfig();
renderList();
update();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
