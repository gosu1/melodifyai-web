const byId = (id) => document.getElementById(id);
const upload = byId("upload");
const dropZone = byId("drop-zone");
const sample = byId("sample");
const shift = byId("shift");
const convert = byId("convert");
const notice = byId("notice");
const audio = byId("audio");
const canvas = byId("waveform");
const play = byId("play");
const download = byId("download");
const result = byId("result-description");
const pitches = byId("pitches");
const maxBytes = 4_000_000;
const pitchNames = ["도", "도♯", "레", "레♯", "미", "파", "파♯", "솔", "솔♯", "라", "라♯", "시"];
const defaultResult = "변환 후 MusicXML 파일을 내려받을 수 있습니다.";
let selectedFile;
let fileSelection = 0;
let audioUrl;
let resultUrl;
let controller;
let peaks = [];

function setNotice(message = "", isError = false) {
  notice.textContent = message;
  notice.dataset.error = String(isError);
}

function clearConversion() {
  controller?.abort();
  controller = undefined;
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = undefined;
  pitches.replaceChildren();
  download.removeAttribute("href");
  download.hidden = true;
  result.textContent = defaultResult;
  convert.disabled = !selectedFile;
  convert.textContent = "악보로 변환";
  setNotice();
}

function updateShift() {
  const value = Number(shift.value);
  byId("shift-value").value = value > 0 ? `+${value}` : String(value);
  byId("shift-caption").textContent = value === 0
    ? "원래 음높이 유지"
    : `${Math.abs(value)}반음 ${value > 0 ? "높임" : "낮춤"}`;
  byId("down").disabled = value === Number(shift.min);
  byId("up").disabled = value === Number(shift.max);
  clearConversion();
}

function drawWaveform() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  const palette = getComputedStyle(canvas);
  const played = palette.getPropertyValue("--ink").trim();
  const unplayed = palette.getPropertyValue("--wave").trim();
  context.fillStyle = palette.getPropertyValue("--wave-axis").trim();
  context.fillRect(0, Math.floor(height / 2), width, 1);
  for (let index = 0; index < 5; index++) {
    context.fillRect(Math.round(index * (width - 1) / 4), 0, 1, height);
  }
  const bars = Math.max(16, Math.floor(width / 4));
  const progress = audio.duration > 0 ? audio.currentTime / audio.duration : 0;
  for (let index = 0; index < bars; index++) {
    const fraction = index / bars;
    const amplitude = peaks[Math.floor(fraction * peaks.length)] || 0;
    const length = Math.max(2, amplitude * (height - 9));
    context.fillStyle = fraction < progress ? played : unplayed;
    context.fillRect(Math.round(fraction * width), (height - length) / 2, 1, length);
  }
}

async function readWaveform(file) {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (selectedFile !== file) return;
    const channel = decoded.getChannelData(0);
    const blocks = 180;
    const amplitudes = Array.from({ length: blocks }, (_, index) => {
      const start = Math.floor(index * channel.length / blocks);
      const end = Math.floor((index + 1) * channel.length / blocks);
      let peak = 0;
      for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(channel[i]));
      return peak;
    });
    const max = Math.max(...amplitudes, 0.01);
    peaks = amplitudes.map((value) => Math.sqrt(value / max) * 0.88);
  } catch {
    // Let the audio element handle playback when waveform decoding is unavailable.
  } finally {
    await context.close();
    drawWaveform();
  }
}

function selectFile(file) {
  fileSelection++;
  if (!file) return;
  if (!/\.wav$/i.test(file.name)) {
    setNotice("WAV 파일을 선택해 주세요.", true);
    return;
  }
  if (!file.size || file.size > maxBytes) {
    setNotice("내용이 있는 4 MB 이하의 WAV 파일을 선택해 주세요.", true);
    return;
  }

  selectedFile = file;
  clearConversion();
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(file);
  audio.src = audioUrl;
  peaks = [];
  byId("file-label").textContent = file.name;
  byId("audio-name").textContent = file.name;
  byId("duration").textContent = "0:00";
  byId("preview-empty").hidden = true;
  byId("wave-view").hidden = false;
  byId("transport").hidden = false;
  drawWaveform();
  void readWaveform(file);
}

function updateAudio() {
  const seconds = Math.floor(Number.isFinite(audio.duration) ? audio.duration : 0);
  byId("duration").textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  play.dataset.playing = String(!audio.paused);
  play.setAttribute("aria-label", audio.paused ? "원본 음원 재생" : "원본 음원 일시정지");
  drawWaveform();
}

function showNotes(response) {
  const values = (response.headers.get("X-Midi-Pitches") || "").split(",").filter(Boolean).map(Number);
  for (const number of values.slice(0, 12)) {
    const item = document.createElement("li");
    item.textContent = `${pitchNames[number % 12]}${Math.floor(number / 12) - 1}`;
    pitches.append(item);
  }
  if (values.length > 12) {
    const extra = document.createElement("li");
    extra.textContent = `외 ${values.length - 12}개`;
    pitches.append(extra);
  }
  const count = response.headers.get("X-Note-Count");
  result.textContent = count ? `음표 ${count}개 · MusicXML` : "MusicXML 파일이 준비됐습니다.";
}

async function convertFile() {
  if (!selectedFile || controller) return;
  clearConversion();
  const activeRequest = new AbortController();
  controller = activeRequest;
  const file = selectedFile;
  const semitones = shift.value;
  convert.disabled = true;
  convert.textContent = "변환 중";
  setNotice("음표를 찾고 악보를 만들고 있습니다.");
  try {
    const response = await fetch(`/api/convert?semitones=${semitones}`, {
      method: "POST",
      headers: { "Content-Type": "audio/wav" },
      body: file,
      signal: activeRequest.signal,
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.error || "변환하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
    const musicxml = await response.blob();
    if (controller !== activeRequest) return;
    resultUrl = URL.createObjectURL(musicxml);
    download.href = resultUrl;
    download.download = `${file.name.replace(/\.wav$/i, "")}-${semitones}st.musicxml`;
    download.hidden = false;
    showNotes(response);
    setNotice();
  } catch (error) {
    if (controller === activeRequest) setNotice(error.message, true);
  } finally {
    if (controller === activeRequest) {
      controller = undefined;
      convert.disabled = false;
      convert.textContent = "악보로 변환";
    }
  }
}

upload.addEventListener("change", () => selectFile(upload.files[0]));
dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("dragging");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragging"));
dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragging");
  selectFile(event.dataTransfer.files[0]);
});
sample.addEventListener("click", async () => {
  const attempt = ++fileSelection;
  sample.disabled = true;
  try {
    const response = await fetch("/piano-c-major.wav");
    if (!response.ok) throw new Error("예제 음원을 불러올 수 없습니다.");
    const data = await response.blob();
    if (attempt === fileSelection) selectFile(new File([data], "piano-c-major.wav", { type: "audio/wav" }));
  } catch (error) {
    if (attempt === fileSelection) setNotice(error.message, true);
  } finally {
    sample.disabled = false;
  }
});
shift.addEventListener("input", updateShift);
byId("down").addEventListener("click", () => { shift.stepDown(); updateShift(); });
byId("up").addEventListener("click", () => { shift.stepUp(); updateShift(); });
convert.addEventListener("click", convertFile);
play.addEventListener("click", async () => {
  if (!audio.paused) return audio.pause();
  try {
    await audio.play();
  } catch {
    setNotice("이 브라우저에서는 WAV를 미리 들을 수 없습니다.", true);
  }
});
for (const event of ["loadedmetadata", "timeupdate", "play", "pause", "ended"]) {
  audio.addEventListener(event, updateAudio);
}
new ResizeObserver(drawWaveform).observe(canvas);
updateShift();
