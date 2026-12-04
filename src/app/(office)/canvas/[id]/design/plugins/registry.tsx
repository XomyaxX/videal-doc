"use client";

import type { ComponentType } from "react";
import type { PluginContext } from "@/lib/canvas-design/plugins/api";
import { PLUGIN_META, type PluginMeta } from "@/lib/canvas-design/plugins/catalog";
import { ContentPanel } from "./content/Panel";
import { ContrastPanel } from "./contrast/Panel";
import { IconsPanel } from "./icons/Panel";
import { AutoflowPanel } from "./autoflow/Panel";
import { PalettePanel } from "./palette/Panel";
import { RenamePanel } from "./rename/Panel";
import { SimilarPanel } from "./similar/Panel";
import { FindPanel } from "./find/Panel";
import { ArcPanel } from "./arc/Panel";
import { BlobPanel } from "./blob/Panel";
import { MockupPanel } from "./mockup/Panel";
import { CleanPanel } from "./clean/Panel";
import { PhotoPanel } from "./photo/Panel";
import { TidyPanel } from "./tidy/Panel";
import { TemplatesPanel } from "./templates/Panel"; // волна 5, п.52

/** Манифест плагина: либо панель, либо мгновенный run. */
export type PluginManifest = PluginMeta & {
  Panel?: ComponentType<{ host: PluginContext }>;
  run?: (host: PluginContext) => void;
};

const PANELS: Record<string, ComponentType<{ host: PluginContext }>> = {
  icons: IconsPanel,
  content: ContentPanel,
  contrast: ContrastPanel,
  palette: PalettePanel,
  autoflow: AutoflowPanel,
  rename: RenamePanel,
  similar: SimilarPanel,
  find: FindPanel,
  arc: ArcPanel,
  blob: BlobPanel,
  mockup: MockupPanel,
  clean: CleanPanel,
  photo: PhotoPanel,
  tidy: TidyPanel,
  templates: TemplatesPanel,
};

export const PLUGINS: PluginManifest[] = PLUGIN_META.map((meta) => ({
  ...meta,
  Panel: PANELS[meta.id],
}));
