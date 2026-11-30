const audio = document.querySelector('#player');
const status = document.querySelector('#player-status');
const currentText = document.querySelector('#player-text');
let selected;
let lastPlay;

function updateStatus(message) {
  status.textContent = selected ? `${selected.dataset.variant} · ${message}` : message;
  selected?.setAttribute('aria-pressed', String(!audio.paused && !audio.ended));
}

document.querySelector('main').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-src]');
  if (!button) return;

  if (selected === button && !audio.paused && !audio.ended) {
    audio.pause();
    return;
  }
  if (selected !== button) {
    selected?.setAttribute('aria-pressed', 'false');
    selected = button;
    currentText.textContent = button.dataset.text;
    audio.src = button.dataset.src;
  }
  updateStatus('加载音频');
  const play = audio.play();
  lastPlay = play;
  try {
    await play;
  } catch (error) {
    if (lastPlay === play && error.name !== 'AbortError') updateStatus('播放失败，可再次点击试听');
  }
});

audio.addEventListener('playing', () => updateStatus('正在播放'));
audio.addEventListener('pause', () => updateStatus(audio.ended ? '播放完毕' : '已暂停'));
audio.addEventListener('ended', () => updateStatus('播放完毕'));
audio.addEventListener('error', () => updateStatus('音频加载失败'));
