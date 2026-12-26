import type {
  PluginActivationContext,
  PluginCommand,
  PluginDisposable,
  PluginEditorDecoration,
  PluginNetworkRequest,
  PluginNetworkResponse,
  PluginNoteEvent,
  PluginSidebarView,
  PluginStatusItem,
  PluginUserActionContext,
} from "@denote/plugin-sdk";

export type FakeServer = (
  request: PluginNetworkRequest,
) => PluginNetworkResponse | Promise<PluginNetworkResponse>;

export interface FakeHost {
  context: PluginActivationContext;
  /** What a command receives. Delete a capability to act as a host that did not grant it. */
  action: PluginUserActionContext;
  files: Map<string, string>;
  commands: Map<string, PluginCommand>;
  sidebar: Map<string, PluginSidebarView>;
  status: Map<string, PluginStatusItem>;
  decorations: Map<string, PluginEditorDecoration>;
  /** Every decoration the plugin registered, in order, also the replaced ones. */
  decorationCalls: PluginEditorDecoration[];
  /** Every request a command made, in order. Nothing leaves the test process. */
  requests: PluginNetworkRequest[];
  logs: string[];
  /** Replaces the fake LanguageTool server. Without one, every request fails. */
  serve: (server: FakeServer) => void;
  emit: (event: PluginNoteEvent) => Promise<void>;
  run: (commandId: string) => Promise<void>;
  dispose: () => Promise<void>;
}

function version(content: string): string {
  let hash = 0;
  for (let index = 0; index < content.length; index += 1) {
    hash = (Math.imul(hash, 31) + content.charCodeAt(index)) | 0;
  }
  return `v${hash}`;
}

function registry<T extends { id: string }>(): {
  items: Map<string, T>;
  register: (item: T) => PluginDisposable;
} {
  const items = new Map<string, T>();
  return {
    items,
    register: (item) => {
      items.set(item.id, item);
      return { dispose: () => void items.delete(item.id) };
    },
  };
}

/** An in-memory stand-in for the Denote plugin host, with a fake network. */
export function createFakeHost(
  settings: Record<string, unknown> = {},
  files: Record<string, string> = {},
): FakeHost {
  const vault = new Map(Object.entries(files));
  const commands = new Map<string, PluginCommand>();
  const sidebar = registry<PluginSidebarView>();
  const status = registry<PluginStatusItem>();
  const decorations = registry<PluginEditorDecoration>();
  const listeners = new Set<(event: PluginNoteEvent) => void | Promise<void>>();
  const disposables: PluginDisposable[] = [];
  const requests: PluginNetworkRequest[] = [];
  const decorationCalls: PluginEditorDecoration[] = [];
  const logs: string[] = [];
  const log = (level: string) => (text: string) => {
    logs.push(`${level}: ${text}`);
  };
  let server: FakeServer = () => {
    throw new Error("No fake server is set up.");
  };

  const readText = async (path: string) => {
    const content = vault.get(path);
    if (content === undefined) {
      throw new Error(`${path} does not exist`);
    }
    return { content, version: version(content) };
  };
  const action: PluginUserActionContext = {
    capabilities: {
      workspaceWrite: {
        readText,
        writeText: async (path, content, expected) => {
          const current = await readText(path);
          if (current.version !== expected) {
            throw new Error(`${path} changed on disk.`);
          }
          vault.set(path, content);
        },
      },
      network: {
        request: async (request) => {
          requests.push(request);
          return server(request);
        },
      },
    },
  };

  const context: PluginActivationContext = {
    pluginId: "denote.proofreading",
    logger: {
      debug: log("debug"),
      info: log("info"),
      warn: log("warn"),
      error: log("error"),
    },
    storage: {
      get: async () => null,
      set: async () => undefined,
      delete: async () => undefined,
      clear: async () => undefined,
    },
    settings: { getAll: async () => settings },
    capabilities: {
      commands: {
        register: (command) => {
          if (commands.has(command.id)) {
            throw new Error(`Duplicate command ${command.id}`);
          }
          commands.set(command.id, command);
          return { dispose: () => void commands.delete(command.id) };
        },
      },
      sidebar: { register: sidebar.register },
      status: { register: status.register },
      editorDecoration: {
        register: (decoration) => {
          decorationCalls.push(decoration);
          return decorations.register(decoration);
        },
      },
      noteEvents: {
        subscribe: (listener) => {
          listeners.add(listener);
          return { dispose: () => void listeners.delete(listener) };
        },
      },
    },
    subscriptions: { add: (disposable) => void disposables.push(disposable) },
  };

  return {
    context,
    action,
    files: vault,
    commands,
    sidebar: sidebar.items,
    status: status.items,
    decorations: decorations.items,
    decorationCalls,
    requests,
    logs,
    serve: (next) => {
      server = next;
    },
    emit: async (event) => {
      for (const listener of listeners) {
        await listener(event);
      }
    },
    run: async (commandId) => {
      const command = commands.get(commandId);
      if (!command) {
        throw new Error(`Unknown command ${commandId}`);
      }
      await command.run(action);
    },
    dispose: async () => {
      for (const disposable of disposables.reverse()) {
        await disposable.dispose();
      }
    },
  };
}
