import BaseOpenAILikeProvider, { IAvailableModel } from "../baseOpenAILikeProvider";
import OpenAILite from "@/utils/openai";
import { mergeHeaders, parseCustomHeaders } from "@/utils/customHeaders";
import { MODEL_LIST_TTL, cachedContextWindow, withTimeout } from "../contextWindows";
import { OPENCODE_GO_BASE_URL, createOpenCodeGoDefaultHeaders } from "./defaults";

export interface OpenCodeGoProviderConfig {
  provider: string;
  config?: {
    baseURL?: string;
    apiKey?: string;
    model?: string;
    customHeaders?: string | Record<string, string>;
    defaultHeaders?: Record<string, string>;
  };
}

export interface OpenCodeGoAPIModel extends IAvailableModel {
  name?: string;
  type?: string;
  limit?: {
    context?: number;
    output?: number;
  };
}

/**
 * OpenCode Go - hosted OpenAI-compatible inference gateway with pre-configured
 * `x-opencode-session` and `User-Agent` headers.
 */
class OpenCodeGoProvider extends BaseOpenAILikeProvider {
  public isExternalProvider: boolean = true;
  private baseURL: string = OPENCODE_GO_BASE_URL;
  private apiKey: string | null = null;

  public model: string;
  private connectionProvider: string;
  protected client: OpenAILite;
  protected isOTypeModel: boolean = false;

  constructor({ provider = 'opencode-go', config = {} }: OpenCodeGoProviderConfig) {
    super({ provider, config });

    if (config.baseURL) this.baseURL = config.baseURL;
    if (config.apiKey) this.apiKey = config.apiKey;
    this.model = config.model || 'Unknown Model';
    this.connectionProvider = provider;

    // When customHeaders was explicitly supplied (from the UI form), honor it as-is
    // so the user can edit or clear any header; when omitted, fall back to Go's defaults.
    const resolvedCustomHeaders = config.customHeaders === undefined
      ? createOpenCodeGoDefaultHeaders()
      : parseCustomHeaders(config.customHeaders);
    const defaultHeaders = mergeHeaders(config.defaultHeaders, resolvedCustomHeaders);

    this.client = new OpenAILite({
      apiKey: this.apiKey,
      baseURL: this.baseURL,
      ...(Object.keys(defaultHeaders).length > 0 ? { defaultHeaders } : {}),
    });
    this.log(`${this.connectionProvider} initialized with model ${this.model}`);
  }

  protected log = (text: string, ...args: any[]) => {
    console.log(`\x1b[36m[${this.constructor.name}]\x1b[0m ${text}`, ...args);
  };

  override async availableModels(): Promise<IAvailableModel[]> {
    return await this.client.models.list()
      .then((models) =>
        (models.data as OpenCodeGoAPIModel[])
          // OpenCode Go lists chat, decision, and embedding models together; only chat models work here.
          .filter((model) => !model.type || model.type === 'chat')
          .map((model) => model),
      )
      .catch((error) => {
        this.log(`Error fetching models: ${error}`);
        return [];
      });
  }

  /**
   * Reads `limit.context` from OpenCode Go's model list and caches it for an hour.
   */
  override async contextWindow(): Promise<number | null> {
    return cachedContextWindow('opencode-go', `${this.baseURL}|${this.apiKey ?? ''}`, this.model, () => ({
      ttl: MODEL_LIST_TTL,
      fetchAll: async () => {
        const list = await withTimeout<{ data: OpenCodeGoAPIModel[] }>(this.client.models.list());
        const limits: Record<string, number> = {};
        for (const model of list?.data ?? []) {
          const limit = Number(model?.limit?.context);
          if (model?.id && limit > 0) limits[model.id] = limit;
        }
        return limits;
      },
    }));
  }

  async loadNewModel(model: string) {
    this.model = model;
  }

  /**
   * This is a stub method for compliance with the base class.
   * We don't need to unload the model here since that is not supported by this provider.
   */
  async unloadModel() {
    return;
  }
}

export default OpenCodeGoProvider;
