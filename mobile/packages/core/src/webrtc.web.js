// Browser WebRTC (Expo web / react-native-web).
const ok = typeof window !== 'undefined' && window.RTCPeerConnection && navigator.mediaDevices?.getUserMedia;
let audio = null;
export const webrtc = ok ? {
  RTCPeerConnection: window.RTCPeerConnection,
  mediaDevices: navigator.mediaDevices,
  // Remote audio has to be played through a media element in the browser.
  attachRemote: (stream) => {
    if (!audio) { audio = new Audio(); audio.autoplay = true; }
    audio.srcObject = stream;
    audio.play?.().catch(() => {});
  },
} : null;
export const webrtcUnavailableReason = 'This browser cannot make calls. Please use a recent Chrome, Edge, Safari or Firefox.';
