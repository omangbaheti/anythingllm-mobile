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

import {
  formatCustomHeaders,
  mergeHeaders,
  parseCustomHeaders,
  parseCustomHeadersStrict,
} from '@/utils/customHeaders';
import OpenAICompatible from '@/utils/AiProviders/openAICompatible';
import { validateProviderConnection } from '@/utils/llmproviders';

describe('customHeaders utilities', () => {
  describe('parseCustomHeadersStrict', () => {
    it('treats empty, whitespace, null, and undefined as valid empty headers', () => {
      expect(parseCustomHeadersStrict(undefined)).toEqual({ ok: true, headers: {} });
      expect(parseCustomHeadersStrict(null)).toEqual({ ok: true, headers: {} });
      expect(parseCustomHeadersStrict('')).toEqual({ ok: true, headers: {} });
      expect(parseCustomHeadersStrict('   \n\t  ')).toEqual({ ok: true, headers: {} });
      expect(parseCustomHeadersStrict('{}')).toEqual({ ok: true, headers: {} });
    });

    it('parses valid JSON object headers and object records', () => {
      expect(
        parseCustomHeadersStrict('{"x-opencode-session": "ses_123", "User-Agent": "anythingllm-mobile/1.4.0"}'),
      ).toEqual({
        ok: true,
        headers: {
          'x-opencode-session': 'ses_123',
          'User-Agent': 'anythingllm-mobile/1.4.0',
        },
      });

      expect(parseCustomHeadersStrict({ 'X-Custom': 'abc' })).toEqual({
        ok: true,
        headers: { 'X-Custom': 'abc' },
      });
    });

    it('deduplicates header names case-insensitively keeping the last value', () => {
      expect(parseCustomHeadersStrict('{"x-session": "old", "X-Session": "new"}')).toEqual({
        ok: true,
        headers: { 'X-Session': 'new' },
      });
    });

    it('rejects malformed JSON', () => {
      expect(parseCustomHeadersStrict('{bad json')).toEqual({ ok: false, error: 'invalid_json' });
    });

    it('rejects non-object JSON values', () => {
      expect(parseCustomHeadersStrict('[]')).toEqual({ ok: false, error: 'not_object' });
      expect(parseCustomHeadersStrict('null')).toEqual({ ok: false, error: 'not_object' });
      expect(parseCustomHeadersStrict('"hello"')).toEqual({ ok: false, error: 'not_object' });
      expect(parseCustomHeadersStrict('42')).toEqual({ ok: false, error: 'not_object' });
    });

    it('rejects invalid HTTP header names', () => {
      expect(parseCustomHeadersStrict('{"": "value"}')).toEqual({ ok: false, error: 'invalid_name' });
      expect(parseCustomHeadersStrict('{"Bad Header": "value"}')).toEqual({ ok: false, error: 'invalid_name' });
      expect(parseCustomHeadersStrict('{"x-foo:bar": "value"}')).toEqual({ ok: false, error: 'invalid_name' });
    });

    it('rejects non-string values and values with CR/LF', () => {
      expect(parseCustomHeadersStrict('{"x-num": 123}')).toEqual({ ok: false, error: 'invalid_value' });
      expect(parseCustomHeadersStrict('{"x-obj": {}}')).toEqual({ ok: false, error: 'invalid_value' });
      expect(parseCustomHeadersStrict('{"x-crlf": "line1\\r\\nInjected: true"}')).toEqual({
        ok: false,
        error: 'invalid_value',
      });
    });
  });

  describe('parseCustomHeaders', () => {
    it('returns parsed headers when valid and empty object on invalid input', () => {
      expect(parseCustomHeaders('{"x-opencode-session": "ses_abc"}')).toEqual({
        'x-opencode-session': 'ses_abc',
      });
      expect(parseCustomHeaders('{invalid')).toEqual({});
    });
  });

  describe('formatCustomHeaders', () => {
    it('formats records as pretty JSON and returns empty string for empty inputs', () => {
      expect(formatCustomHeaders(null)).toBe('');
      expect(formatCustomHeaders({})).toBe('');
      expect(formatCustomHeaders({ 'x-opencode-session': 'ses_1' })).toBe(
        '{\n  "x-opencode-session": "ses_1"\n}',
      );
      expect(formatCustomHeaders('raw')).toBe('raw');
    });
  });

  describe('mergeHeaders', () => {
    it('overrides earlier keys case-insensitively without leaving duplicate casing variants', () => {
      const merged = mergeHeaders(
        {
          'Content-Type': 'application/json',
          Authorization: 'Bearer default',
          'X-Keep': '1',
        },
        {
          authorization: 'Custom override',
          'x-opencode-session': 'ses_xyz',
        },
      );
      expect(merged).toEqual({
        'Content-Type': 'application/json',
        'X-Keep': '1',
        authorization: 'Custom override',
        'x-opencode-session': 'ses_xyz',
      });
    });
  });

  describe('Generic OpenAI provider integration', () => {
    const fetchMock = jest.fn();

    beforeEach(() => {
      fetchMock.mockReset();
      global.fetch = fetchMock as any;
      jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => jest.restoreAllMocks());

    it('attaches parsed customHeaders JSON to outgoing requests and allows case-insensitive overrides', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ object: 'list', data: [{ id: 'my-model', object: 'model', owned_by: 'custom' }] }),
      });

      const provider = new OpenAICompatible({
        provider: 'generic-openai',
        config: {
          baseURL: 'https://proxy.example.com/v1',
          apiKey: 'sk-base',
          model: 'my-model',
          customHeaders: JSON.stringify({
            'x-session': 'ses_custom',
            'X-Tenant': 'acme',
            authorization: 'Bearer sk-override',
          }),
        },
      });

      const models = await provider.availableModels();
      expect(models.map(m => m.id)).toEqual(['my-model']);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://proxy.example.com/v1/models');
      expect(init.headers).toMatchObject({
        'Content-Type': 'application/json',
        'x-session': 'ses_custom',
        'X-Tenant': 'acme',
        authorization: 'Bearer sk-override',
      });
      expect(init.headers.Authorization).toBeUndefined();
    });

    it('validates customHeaders JSON in validateProviderConnection', () => {
      expect(
        validateProviderConnection('generic-openai', {
          baseUrl: 'https://proxy.example.com/v1',
          customHeaders: '{not-valid',
        }),
      ).toBeTruthy();

      expect(
        validateProviderConnection('generic-openai', {
          baseUrl: 'https://proxy.example.com/v1',
          customHeaders: '{"X-Custom-Header": "value"}',
        }),
      ).toBeNull();
    });
  });
});
