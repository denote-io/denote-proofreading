import { parsePluginManifest, type DenotePlugin } from "@denote/plugin-sdk";
import manifestJson from "../plugin.json";
import { activateProofreading } from "./plugin";

const plugin: DenotePlugin = {
  manifest: parsePluginManifest(manifestJson),
  activate: (context) => activateProofreading(context),
};

export default plugin;
