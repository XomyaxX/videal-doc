import { test } from "node:test";
import assert from "node:assert/strict";
import { PLUGIN_META } from "./catalog";
import {
  commandIdsOk,
  installPluginCommands,
  pluginActions,
  pluginResources,
  pluginToolbarItems,
} from "./commands";

test("команды плагинов: прибрать, дуга в меню текста, без id ядра", () => {
  const actions = pluginActions(() => {});
  const resources = pluginResources(() => {});
  const bar = pluginToolbarItems(() => {});
  assert.deepEqual(actions.map((item) => item.id), PLUGIN_META.map((plugin) => plugin.id));
  assert.deepEqual(resources.map((item) => item.id), PLUGIN_META.map((plugin) => plugin.id));
  const tidy = actions.find((item) => item.id === "tidy");
  assert.ok(tidy);
  assert.equal(tidy.group, "Плагины");
  assert.equal(tidy.keywords?.includes("tidy"), true);
  assert.equal(actions.every((item) => item.group === "Плагины"), true);
  assert.equal(resources.every((item) => item.tab === "plugins"), true);
  assert.equal(resources.find((item) => item.id === "tidy")?.label, "Прибрать");
  assert.equal(bar.length, 1);
  const arc = bar[0];
  assert.equal(arc.id, "text-arc");
  assert.equal(arc.group, "text");
  assert.equal(arc.menu, "text");
  assert.equal(arc.icon, "textArc");
  assert.equal(arc.kind, "tool");
  assert.equal(arc.editOnly, true);
  assert.equal(arc.hotkey, undefined);
  const ids = [...actions.map((item) => item.id), ...resources.map((item) => item.id), ...bar.map((item) => item.id)];
  assert.equal(commandIdsOk(ids), true);
  assert.equal(commandIdsOk(["resources"]), false);
  assert.equal(ids.includes("resources") || ids.includes("actions") || ids.includes("text") || ids.includes("image"), false);
});

test("регистрация снимается и открывает нужный плагин", () => {
  const toolbar: string[] = [];
  const actions: string[] = [];
  const resources: string[] = [];
  const opened: string[] = [];
  const stop = installPluginCommands({
    registerToolbarItem: (item) => {
      toolbar.push(item.id);
      return () => {
        const at = toolbar.indexOf(item.id);
        if (at >= 0) toolbar.splice(at, 1);
      };
    },
    registerAction: (item) => {
      actions.push(item.id);
      return () => {
        const at = actions.indexOf(item.id);
        if (at >= 0) actions.splice(at, 1);
      };
    },
    registerResource: (item) => {
      resources.push(item.id);
      return () => {
        const at = resources.indexOf(item.id);
        if (at >= 0) resources.splice(at, 1);
      };
    },
    openPlugin: (id) => opened.push(id),
  });
  assert.deepEqual(toolbar, ["text-arc"]);
  assert.equal(actions.includes("tidy"), true);
  assert.equal(actions.includes("arc"), true);
  assert.equal(resources.includes("tidy"), true);
  assert.equal(resources.includes("photo"), true);
  pluginToolbarItems((id) => opened.push(id))[0].run?.();
  assert.deepEqual(opened, ["arc"]);
  pluginActions((id) => opened.push(id)).find((item) => item.id === "tidy")?.run?.();
  assert.equal(opened[opened.length - 1], "tidy");
  pluginResources((id) => opened.push(id)).find((item) => item.id === "photo")?.run?.();
  assert.equal(opened[opened.length - 1], "photo");
  stop();
  assert.deepEqual(toolbar, []);
  assert.deepEqual(actions, []);
  assert.deepEqual(resources, []);
});
