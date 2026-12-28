const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Kokoro's voice files (assets/voices).
config.resolver.assetExts.push('bin');

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // react-native-audio-api's AudioControls component imports
  // react-native-gesture-handler without declaring the dependency. Buddy never
  // renders AudioControls (we only use AudioContext/AudioManager for TTS
  // playback), so stub the module out rather than shipping an unused native
  // dependency in the dev build.
  if (moduleName === 'react-native-gesture-handler') {
    return { type: 'empty' };
  }
  return defaultResolveRequest
    ? defaultResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
