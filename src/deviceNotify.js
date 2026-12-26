// Native browser/device pop-up notifications + gentle Web Audio chime.
// Works across Windows, macOS, Linux, and Android Chrome whenever VIT Find is open
// (including minimized or background tabs), with zero extra paid services.

let swRegistration = null;
let audioCtx = null;

export function isNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission() {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    return swRegistration;
  } catch (err) {
    console.warn('Service worker registration skipped:', err?.message || err);
    return null;
  }
}

export async function requestDeviceNotificationPermission() {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    const perm = await Notification.requestPermission();
    return perm;
  } catch {
    return getNotificationPermission();
  }
}

export function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    const notes = [
      { freq: 659.25, start: 0, dur: 0.13 },   // E5
      { freq: 880.0, start: 0.11, dur: 0.22 }, // A5
    ];

    for (const n of notes) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.11, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
  } catch {
    // Audio playback may be blocked before user gesture; fail silently
  }
}

export async function showDeviceNotification({
  title,
  body,
  tag = 'vit-find-alert',
  matchId = null,
  target = 'chat',
  onClickFallback = null,
}) {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const options = {
    body,
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag,
    renotify: true,
    requireInteraction: false,
    vibrate: [150, 80, 150],
    data: { matchId, target },
  };

  try {
    const reg =
      swRegistration ||
      (navigator.serviceWorker ? await navigator.serviceWorker.getRegistration('/sw.js') : null);
    if (reg && reg.active && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, options);
      return true;
    }
  } catch {
    // Fall back to direct Notification constructor below
  }

  try {
    const notif = new Notification(title, options);
    notif.onclick = () => {
      window.focus();
      notif.close();
      if (onClickFallback) onClickFallback({ matchId, target });
    };
    return true;
  } catch {
    return false;
  }
}
