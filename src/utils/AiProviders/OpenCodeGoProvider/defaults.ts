/** Official OpenAI-compatible Chat Completions base URL for OpenCode Go. */
export const OPENCODE_GO_BASE_URL = 'https://opencode.ai/inference/go/openai/v1';

/**
 * Generates a unique session ID in OpenCode's `ses_...` format.
 * OpenCode Go requires a stable `x-opencode-session` header on inference requests.
 * Uses `crypto.getRandomValues` (polyfilled in RN by `react-native-get-random-values`
 * and built into Node) so importing `llmproviders` stays lightweight in tests.
 */
export function generateOpenCodeSessionId(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `ses_${hex}`;
}

/**
 * Builds an app-specific User-Agent per OpenCode Go's client guidelines
 * (identifying the app rather than a generic HTTP library).
 */
export function getOpenCodeUserAgent(): string {
  try {
    const DeviceInfo = require('react-native-device-info').default;
    const version = DeviceInfo?.getVersion?.();
    if (version) return `anythingllm-mobile/${version}`;
  } catch {
    // Native DeviceInfo module is unavailable in pure JS test environments.
  }
  return 'anythingllm-mobile/1.0';
}

/**
 * Default headers pre-filled for the OpenCode Go preset.
 */
export function createOpenCodeGoDefaultHeaders(): Record<string, string> {
  return {
    'x-opencode-session': generateOpenCodeSessionId(),
    'User-Agent': getOpenCodeUserAgent(),
  };
}
