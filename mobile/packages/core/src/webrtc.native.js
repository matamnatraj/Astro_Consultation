// react-native-webrtc needs a development or store build; Expo Go does not include it.
// Loading is guarded so the rest of the app keeps working in Expo Go.
let mod = null;
try {
  // eslint-disable-next-line global-require
  mod = require('react-native-webrtc');
  if (!mod?.RTCPeerConnection || !mod?.mediaDevices) mod = null;
} catch {
  mod = null;
}

export const webrtc = mod ? { RTCPeerConnection: mod.RTCPeerConnection, mediaDevices: mod.mediaDevices, attachRemote: () => {} } : null;
export const webrtcUnavailableReason = 'Voice calls need the full app build. In Expo Go you can chat; install the development or store build to call.';
