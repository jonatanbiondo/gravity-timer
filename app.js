// Gravity Timer: el acelerómetro detecta en qué cara está el celu y arranca el tiempo asignado a esa cara.

const FACES = [
  { id: 'zp', label: 'Pantalla arriba', seconds: 300 },
  { id: 'zn', label: 'Pantalla abajo', seconds: 600 },
  { id: 'xp', label: 'Borde derecho', seconds: 900 },
  { id: 'xn', label: 'Borde izquierdo', seconds: 1500 },
  { id: 'yp', label: 'Borde superior', seconds: 2700 },
  { id: 'yn', label: 'Borde inferior', seconds: 0 }, // 0 = pausa
];

const FONTS = [
  { id: 'digital', label: 'Digital', sample: '12:34' },
  { id: 'sans', label: 'Moderna', sample: '12:34' },
  { id: 'serif', label: 'Clásica', sample: '12:34' },
];

const MAX_SECONDS = 4 * 3600;
const GRAVITY_MIN = 7.5;   // m/s²: por debajo, el celu está en movimiento o de canto
const STABLE_MS = 400;     // cuánto tiempo debe quedarse en una cara para contar
const RING_LEN = 600;      // largo del borde del hexágono (pathLength)

const $ = (id) => document.getElementById(id);
// En el APK el timer corre en un servicio nativo (sigue con la pantalla bloqueada).
const Native = (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()
  && window.Capacitor.Plugins && window.Capacitor.Plugins.GravityTimer) || null;
const els = {
  time: $('time'), faceName: $('face-name'), inner: $('hex-inner'), status: $('status'),
  pause: $('pause-btn'), reset: $('reset-btn'), addMin: $('add-min-btn'), addSec: $('add-sec-btn'),
  ring: $('hex-progress'), list: $('face-list'), testView: $('test-view'),
  detected: $('detected'), raw: $('raw'), sensors: $('sensors-btn'), menu: $('menu-btn'),
  menuDialog: $('menu-dialog'), menuConfigure: $('menu-configure'), menuTest: $('menu-test'),
  dialog: $('settings-dialog'), fields: $('settings-fields'), fontOptions: $('font-options'),
  form: $('settings-form'), cancel: $('settings-cancel'),
};

// ---------- Configuración ----------
let font = 'digital';

function fmt(sec) {
  const t = Math.max(0, Math.ceil(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return h > 0 ? `${h}:${mmss}` : mmss;
}

function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem('gt-config-v2') || 'null');
    if (saved && saved.faces) {
      FACES.forEach((f) => {
        const v = saved.faces[f.id];
        if (Number.isFinite(v)) f.seconds = Math.min(MAX_SECONDS, Math.max(0, v));
      });
    }
    if (saved && FONTS.some((f) => f.id === saved.font)) font = saved.font;
  } catch (_) { /* config dañada: usar valores por defecto */ }
  applyFont();
}

function saveConfig() {
  const faces = {};
  FACES.forEach((f) => { faces[f.id] = f.seconds; });
  localStorage.setItem('gt-config-v2', JSON.stringify({ faces, font }));
}

function applyFont() {
  document.body.className = `font-${font}`;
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
  if (face.seconds > 0) startTimer(face.seconds);
  else pauseTimer();
}

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g) return;
  const x = g.x || 0, y = g.y || 0, z = g.z || 0;
  levelNumbers(x, y);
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

// ---------- Números a nivel (siguen la gravedad, el resto gira con el celu) ----------
let gSmoothX = 0, gSmoothY = 9.8;
function levelNumbers(x, y) {
  gSmoothX = gSmoothX * 0.8 + x * 0.2;
  gSmoothY = gSmoothY * 0.8 + y * 0.2;
  // Con el celu casi plano no hay dirección "abajo" clara: no movemos nada.
  if (Math.hypot(gSmoothX, gSmoothY) < 3) return;
  const screenAngle = (screen.orientation && screen.orientation.angle) || 0;
  const deg = Math.atan2(gSmoothX, gSmoothY) * 180 / Math.PI - screenAngle;
  els.inner.style.transform = `rotate(${deg.toFixed(1)}deg)`;
}

// ---------- Timer ----------
let total = 0;         // duración de la vuelta actual, en segundos (para el borde)
let remaining = 0;     // segundos restantes cuando está pausado
let endAt = 0;         // fin, cuando está corriendo
let running = false;
let tickId = null;
let audioCtx = null;
let wakeLock = null;

function startTimer(seconds) {
  total = seconds;
  remaining = seconds;
  resumeTimer();
}

function resumeTimer() {
  if (remaining <= 0) return;
  if (Native) Native.resume({ seconds: Math.ceil(remaining) }).catch(() => {});
  endAt = Date.now() + remaining * 1000;
  running = true;
  clearInterval(tickId);
  tickId = setInterval(update, 250);
  requestWakeLock();
  update();
}

function pauseTimer() {
  if (!running) return;
  if (Native) Native.pause().catch(() => {});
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
  if (!Native) alarm(); // en el APK la alarma la da el servicio nativo
  update();
}

function addTime(sec) {
  if (Native) Native.add({ seconds: sec }).catch(() => {});
  if (running) {
    endAt += sec * 1000;
  } else {
    remaining += sec;
  }
  total = Math.max(total, running ? (endAt - Date.now()) / 1000 : remaining);
  if (!running && remaining > 0 && currentFace) els.status.textContent = 'En pausa. Tocá Seguir';
  update();
}

function secondsLeft() {
  return running ? Math.max(0, (endAt - Date.now()) / 1000) : remaining;
}

function update() {
  const secs = secondsLeft();
  els.time.textContent = fmt(secs);
  const frac = total > 0 ? Math.min(1, secs / total) : 0;
  els.ring.style.strokeDashoffset = `${RING_LEN * (1 - frac)}`;
  els.pause.textContent = running ? 'Pausar' : 'Seguir';
  els.addMin.disabled = els.addSec.disabled = !(running || remaining > 0 || currentFace);

  if (running && secs <= 0) return finish();
  if (running) els.status.textContent = 'Corriendo';
  else if (remaining > 0) els.status.textContent = 'En pausa';
  else if (currentFace) els.status.textContent = 'Terminó. Girá el celu para elegir otro tiempo';
  else els.status.textContent = 'Girá el celu para elegir un tiempo';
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
    const val = document.createElement('span');
    val.textContent = f.seconds > 0 ? fmt(f.seconds) : 'pausa';
    li.append(name, val);
    els.list.append(li);
  });
  const cur = FACES.find((f) => f.id === currentFace);
  els.faceName.textContent = cur ? cur.label : '';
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
  if (Native) Native.stop().catch(() => {});
  pauseTimer();
  remaining = 0;
  total = 0;
  currentFace = null;
  renderList();
  update();
});

els.addMin.addEventListener('click', () => addTime(60));
els.addSec.addEventListener('click', () => addTime(10));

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

// Borrador de la configuración: solo se aplica al tocar Guardar.
let draft = null;

function drawSettings() {
  // fuentes
  els.fontOptions.innerHTML = '';
  FONTS.forEach((f) => {
    const label = document.createElement('label');
    label.className = draft.font === f.id ? 'active' : '';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'font';
    input.value = f.id;
    input.checked = draft.font === f.id;
    input.addEventListener('change', () => { draft.font = f.id; drawSettings(); });
    const sample = document.createElement('span');
    sample.className = `sample ${f.id}`;
    sample.textContent = f.sample;
    const name = document.createElement('small');
    name.textContent = f.label;
    label.append(input, sample, name);
    els.fontOptions.append(label);
  });

  // tiempos
  els.fields.innerHTML = '';
  FACES.forEach((f) => {
    const row = document.createElement('div');
    row.className = 'field';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = f.label;

    const stepper = document.createElement('div');
    stepper.className = 'stepper';
    const steps = [[-60, '−1 m'], [-10, '−10 s']];
    const plus = [[10, '+10 s'], [60, '+1 m']];
    const make = (delta, text) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => {
        draft.faces[f.id] = Math.min(MAX_SECONDS, Math.max(0, draft.faces[f.id] + delta));
        drawSettings();
      });
      return b;
    };
    const val = document.createElement('span');
    val.className = 'val';
    val.textContent = draft.faces[f.id] > 0 ? fmt(draft.faces[f.id]) : 'pausa';
    stepper.append(...steps.map(([d, t]) => make(d, t)), val, ...plus.map(([d, t]) => make(d, t)));

    row.append(name, stepper);
    els.fields.append(row);
  });
}

function openSettings() {
  draft = { font, faces: Object.fromEntries(FACES.map((f) => [f.id, f.seconds])) };
  drawSettings();
  els.dialog.showModal();
}

els.form.addEventListener('submit', (e) => {
  if (e.submitter && e.submitter.value === 'save' && draft) {
    FACES.forEach((f) => { f.seconds = draft.faces[f.id]; });
    font = draft.font;
    applyFont();
    saveConfig();
    renderList();
    update();
  }
  draft = null;
});
els.cancel.addEventListener('click', () => { draft = null; els.dialog.close(); });

// ---------- Arranque ----------
loadConfig();
renderList();
update();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
