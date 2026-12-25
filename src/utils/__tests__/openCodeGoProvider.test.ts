// The real base class pulls in the database; these tests only exercise OpenCode Go
// preset defaults, request headers, chat model filtering, and context windows.
jest.mock('@/utils/AiProviders/baseOpenAILikeProvider', () => ({
  __esModule: true,
  default: class {
    async contextWindow() {
      return null;
    }
  },
}));
jest.mock('@/utils/streamingFetch', () => ({
  getStreamingFetch: () => (...args: any[]) => (global.fetch as any)(...args),
  readSSEDataLines: jest.fn(),
}));
jest.mock('@/utils/device', () => ({ safeParseJSON: (text: string) => JSON.parse(text) }));
jest.mock('react-native-device-info', () => ({
  __esModule: true,
  default: {
    getVersion: () => '1.4.0',
  },
}));

import OpenCodeGoProvider from '@/utils/AiProviders/OpenCodeGoProvider';
import {
  OPENCODE_GO_BASE_URL,
  createOpenCodeGoDefaultHeaders,
} from '@/utils/AiProviders/OpenCodeGoProvider/defaults';
import {
  defaultConfigForProvider,
  findProviderDefinition,
  validateProviderConnection,
} from '@/utils/llmproviders';
import { parseCustomHeadersStrict } from '@/utils/customHeaders';

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as any;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

function mockModelsResponse(data: any[]) {
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ object: 'list', data }),
    json: async () => ({ object: 'list', data }),
  });
}

describe('OpenCode Go provider preset', () => {
  it('registers OpenCode Go with pre-filled Go base URL and session/user-agent headers', () => {
    const def = findProviderDefinition('opencode-go');
    expect(def).toBeDefined();
    expect(def?.fields).toEqual({
      apiKey: 'required',
      baseUrl: true,
      customHeaders: true,
    });

    const configA = defaultConfigForProvider('opencode-go');
    const configB = defaultConfigForProvider('opencode-go');
    expect(configA.baseUrl).toBe(OPENCODE_GO_BASE_URL);

    const parsedA = parseCustomHeadersStrict(configA.customHeaders);
    const parsedB = parseCustomHeadersStrict(configB.customHeaders);
    expect(parsedA.ok).toBe(true);
    expect(parsedB.ok).toBe(true);
    if (parsedA.ok && parsedB.ok) {
      expect(parsedA.headers['x-opencode-session']).toMatch(/^ses_[a-f0-9]+$/);
      expect(parsedA.headers['User-Agent']).toBe('anythingllm-mobile/1.4.0');
      expect(parsedA.headers['x-opencode-session']).not.toBe(parsedB.headers['x-opencode-session']);
    }
  });

  it('requires an API key and valid customHeaders in validateProviderConnection', () => {
    const defaults = defaultConfigForProvider('opencode-go');
    expect(validateProviderConnection('opencode-go', defaults)).toBeTruthy();
    expect(
      validateProviderConnection('opencode-go', { ...defaults, apiKey: 'oc_sk_test' }),
    ).toBeNull();
    expect(
      validateProviderConnection('opencode-go', {
        ...defaults,
        apiKey: 'oc_sk_test',
        customHeaders: '[]',
      }),
    ).toBeTruthy();
  });

  it('sends default Go headers when omitted and filters non-chat models', async () => {
    mockModelsResponse([
      { id: 'kimi-k3', object: 'model', owned_by: 'opencode', type: 'chat', limit: { context: 262144 } },
      { id: 'jev-1.14', object: 'model', owned_by: 'opencode', type: 'decision' },
      { id: 'text-embedding-3-small', object: 'model', owned_by: 'opencode', type: 'embedding' },
    ]);

    const provider = new OpenCodeGoProvider({
      provider: 'opencode-go',
      config: { apiKey: 'oc_sk_test', model: 'kimi-k3' },
    });

    const models = await provider.availableModels();
    expect(models.map(m => m.id)).toEqual(['kimi-k3']);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${OPENCODE_GO_BASE_URL}/models`);
    expect(init.headers['x-opencode-session']).toMatch(/^ses_[a-f0-9]+$/);
    expect(init.headers['User-Agent']).toBe('anythingllm-mobile/1.4.0');
    expect(init.headers.Authorization).toBe('Bearer oc_sk_test');

    expect(await provider.contextWindow()).toBe(262144);
  });

  it('honors user-edited customHeaders JSON on OpenCode Go', async () => {
    mockModelsResponse([{ id: 'glm-5.3', object: 'model', owned_by: 'opencode', type: 'chat' }]);

    const provider = new OpenCodeGoProvider({
      provider: 'opencode-go',
      config: {
        apiKey: 'oc_sk_test',
        model: 'glm-5.3',
        customHeaders: JSON.stringify({
          ...createOpenCodeGoDefaultHeaders(),
          'x-opencode-session': 'ses_user_fixed',
          'X-Extra': 'yes',
        }),
      },
    });

    await provider.availableModels();
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['x-opencode-session']).toBe('ses_user_fixed');
    expect(init.headers['X-Extra']).toBe('yes');
  });
});
