import BaseOpenAILikeProvider from "../baseOpenAILikeProvider";
import OpenAILite from "@/utils/openai";
import { mergeHeaders, parseCustomHeaders } from "@/utils/customHeaders";

export interface OpenAICompatibleConfig {
  provider: string;
  config?: {
    baseURL?: string;
    apiKey?: string;
    model?: string;
    isOTypeModel?: boolean;
    customHeaders?: string | Record<string, string>;
    defaultHeaders?: Record<string, string>;
  }
}

export interface OpenAICompatibleModel {
  id: string;
  object: string;
  owned_by: string;
}

class OpenAICompatible extends BaseOpenAILikeProvider {
  private baseURL: string = 'https://api.openai.com/v1';
  private apiKey: string | null = null;
  public isExternalProvider: boolean = true;

  public model: string;
  private connectionProvider: string;
  protected client;
  protected isOTypeModel: boolean = false;

  constructor({ provider = 'OpenAICompatible', config = {} }: OpenAICompatibleConfig) {
    super({ provider, config });

    // Random other properties we may or may not need
    for (const key in config) {
      if (config.hasOwnProperty(key)) {
        this[key] = config[key];
      }
    }

    if (config.baseURL) this.baseURL = config.baseURL;
    if (config.apiKey) this.apiKey = config.apiKey;
    this.model = config.model || 'Unknown Model';
    this.connectionProvider = provider;

    const defaultHeaders = mergeHeaders(
      config.defaultHeaders,
      parseCustomHeaders(config.customHeaders),
    );

    this.client = new OpenAILite({
      apiKey: this.apiKey,
      baseURL: this.baseURL,
      ...(Object.keys(defaultHeaders).length > 0 ? { defaultHeaders } : {}),
    });
    this.log(`${this.connectionProvider} initialized with model ${this.model}`);
  }

  /**
   * Arbitrary OpenAI-compatible servers can reject `stream_options` (desktop gates it behind
   * GENERIC_OPEN_AI_REPORT_USAGE for the same reason) - never ask for stream usage.
   * OpenAI itself uses `OpenAIProvider` (Responses API), which always reports usage.
   */
  protected override supportsStreamUsage(): boolean {
    return false;
  }

  protected log = (text: string, ...args: any[]) => {
    console.log(`\x1b[36m[${this.constructor.name}]\x1b[0m ${text}`, ...args);
  }

  override async availableModels(): Promise<OpenAICompatibleModel[]> {
    return await this.client.models.list()
      .then((models) => models.data.map((model: OpenAICompatibleModel) => model))
      .catch((error) => {
        this.log(`Error fetching models: ${error}`);
        return [];
      });
  }

  /**
   * The desktop server only knows the window from a limit the user sets (GENERIC_OPEN_AI_MODEL_TOKEN_LIMIT)
   * and the app has no such setting, so it is unknown.
   */
  override async contextWindow(): Promise<number | null> {
    return null;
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

export default OpenAICompatible;