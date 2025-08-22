const ids = ["local", "peerA", "peerB", "peerC"];
const surfaces = new Map();

for (const id of ids) {
  const canvas = document.getElementById(id);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  surfaces.set(id, { canvas, ctx });
}

const controls = {
  color: document.getElementById("color"),
  size: document.getElementById("size"),
  latency: document.getElementById("latency"),
  jitter: document.getElementById("jitter"),
  loss: document.getElementById("loss")
};

const labels = {
  size: document.getElementById("sizeVal"),
  latency: document.getElementById("latencyVal"),
  jitter: document.getElementById("jitterVal"),
  loss: document.getElementById("lossVal")
};

const metricEls = {
  sent: document.getElementById("sent"),
  delivered: document.getElementById("delivered"),
  dropped: document.getElementById("dropped"),
  avgDelay: document.getElementById("avgDelay"),
  inflight: document.getElementById("inflight")
};

const logEl = document.getElementById("log");

const state = {
  drawing: false,
  lastPoint: null,
  seq: 1,
  queue: [],
  sent: 0,
  delivered: 0,
  dropped: 0,
  totalDelay: 0
};

function syncLabels() {
  labels.size.textContent = controls.size.value;
  labels.latency.textContent = controls.latency.value;
  labels.jitter.textContent = controls.jitter.value;
  labels.loss.textContent = `${Math.round(Number(controls.loss.value) * 100)}%`;
}

function logLine(text) {
  const time = new Date().toLocaleTimeString();
  logEl.textContent = `[${time}] ${text}\n` + logEl.textContent;
  logEl.textContent = logEl.textContent.slice(0, 4500);
}

function drawSegment(surfaceId, x1, y1, x2, y2, color, size) {
  const { ctx } = surfaces.get(surfaceId);
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function clearSurface(surfaceId) {
  const { canvas, ctx } = surfaces.get(surfaceId);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function broadcast(message) {
  const now = performance.now();
  const latency = Number(controls.latency.value);
  const jitter = Number(controls.jitter.value);
  const loss = Number(controls.loss.value);

  for (const peer of ["peerA", "peerB", "peerC"]) {
    state.sent += 1;

    if (Math.random() < loss) {
      state.dropped += 1;
      logLine(`DROP seq=${message.seq} to ${peer}`);
      continue;
    }

    const delay = latency + (Math.random() * 2 - 1) * jitter;
    let payload = { ...message };
    if (payload.normalized) {
      const c = surfaces.get(peer).canvas;
      payload = {
        ...payload,
        x1: payload.x1 * c.width,
        y1: payload.y1 * c.height,
        x2: payload.x2 * c.width,
        y2: payload.y2 * c.height
      };
      delete payload.normalized;
    }

    state.queue.push({
      target: peer,
      payload,
      deliverAt: now + Math.max(0, delay),
      sentAt: now
    });
  }
}

function processQueue() {
  const now = performance.now();
  const ready = [];

  state.queue = state.queue.filter((packet) => {
    if (packet.deliverAt <= now) {
      ready.push(packet);
      return false;
    }
    return true;
  });

  for (const packet of ready) {
    if (packet.payload.type === "segment") {
      drawSegment(
        packet.target,
        packet.payload.x1,
        packet.payload.y1,
        packet.payload.x2,
        packet.payload.y2,
        packet.payload.color,
        packet.payload.size
      );
    } else if (packet.payload.type === "clear") {
      clearSurface(packet.target);
    }

    state.delivered += 1;
    const delay = now - packet.sentAt;
    state.totalDelay += delay;
    logLine(`DELIVER seq=${packet.payload.seq} to ${packet.target} (${Math.round(delay)}ms)`);
  }
}

function updateMetrics() {
  metricEls.sent.textContent = String(state.sent);
  metricEls.delivered.textContent = String(state.delivered);
  metricEls.dropped.textContent = String(state.dropped);
  metricEls.avgDelay.textContent = state.delivered ? (state.totalDelay / state.delivered).toFixed(1) : "0";
  metricEls.inflight.textContent = String(state.queue.length);
}

function loop() {
  processQueue();
  updateMetrics();
  requestAnimationFrame(loop);
}

const localCanvas = surfaces.get("local").canvas;

function pointerPos(event) {
  const rect = localCanvas.getBoundingClientRect();
  const scaleX = localCanvas.width / rect.width;
  const scaleY = localCanvas.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY
  };
}

localCanvas.addEventListener("pointerdown", (event) => {
  state.drawing = true;
  state.lastPoint = pointerPos(event);
});

localCanvas.addEventListener("pointermove", (event) => {
  if (!state.drawing || !state.lastPoint) return;

  const p = pointerPos(event);
  const color = controls.color.value;
  const size = Number(controls.size.value);

  drawSegment("local", state.lastPoint.x, state.lastPoint.y, p.x, p.y, color, size);

  broadcast({
    type: "segment",
    seq: state.seq++,
    x1: state.lastPoint.x / localCanvas.width,
    y1: state.lastPoint.y / localCanvas.height,
    x2: p.x / localCanvas.width,
    y2: p.y / localCanvas.height,
    color,
    color,
    size,
    normalized: true
  });

  state.lastPoint = p;
});

window.addEventListener("pointerup", () => {
  state.drawing = false;
  state.lastPoint = null;
});

document.getElementById("clear").addEventListener("click", () => {
  for (const id of ids) clearSurface(id);

  broadcast({ type: "clear", seq: state.seq++ });
  logLine("Local clear requested");
});

for (const control of Object.values(controls)) {
  control.addEventListener("input", syncLabels);
}

syncLabels();
logLine("Network ready");
loop();
